//! The edit pipeline: one function that turns (source, parameters) into an output image.
//!
//! Order: flip -> rotate -> crop -> resize -> colour (LUT + matrix) -> blur -> sharpen -> vignette.
//! Spatial radii are expressed in per-mille of the output's long edge, so the screen-resolution
//! preview and the full-resolution export look the same.

use crate::blur::gaussian_blur;
use crate::color::{apply_color, ColorParams, Mono};
use crate::curves::Curves;
use crate::geometry::{crop_norm, flip_h, flip_v, rotate90};
use crate::image::Image;
use crate::levels::levels;
use crate::resize::resize_to_width;
use crate::sharpen::unsharp_mask;
use crate::vignette::vignette;

/// Number of floats expected by [`Params::from_slice`].
pub const PARAM_COUNT: usize = 22;

/// Number of floats expected by [`Params::from_slice`] when levels are included.
pub const PARAM_COUNT_V2: usize = 25;

#[derive(Clone, Debug, PartialEq)]
pub struct Params {
    pub rotate: u8,
    pub flip_h: bool,
    pub flip_v: bool,
    /// Normalised crop rectangle (x, y, w, h) in the oriented image.
    pub crop: [f32; 4],
    pub color: ColorParams,
    pub sharpen_amount: f32,
    /// Sharpen radius in per-mille of the long edge.
    pub sharpen_radius: f32,
    /// Coring threshold in 8-bit levels.
    pub sharpen_threshold: f32,
    /// Blur sigma in per-mille of the long edge.
    pub blur: f32,
    pub vignette_amount: f32,
    pub vignette_midpoint: f32,
    pub vignette_feather: f32,
    /// Output width in pixels; 0 keeps the cropped size.
    pub resize_width: u32,
    /// Levels black point (input level mapped to 0).
    pub levels_black: u8,
    /// Levels white point (input level mapped to 255).
    pub levels_white: u8,
    /// Levels output gamma (1.0 = linear).
    pub levels_gamma: f32,
}

impl Default for Params {
    fn default() -> Self {
        Self {
            rotate: 0,
            flip_h: false,
            flip_v: false,
            crop: [0.0, 0.0, 1.0, 1.0],
            color: ColorParams::default(),
            sharpen_amount: 0.0,
            sharpen_radius: 2.0,
            sharpen_threshold: 0.0,
            blur: 0.0,
            vignette_amount: 0.0,
            vignette_midpoint: 0.5,
            vignette_feather: 0.5,
            resize_width: 0,
            levels_black: 0,
            levels_white: 255,
            levels_gamma: 1.0,
        }
    }
}

impl Params {
    /// Parses the flat layout shared with the TypeScript side:
    /// `[rotate, flipH, flipV, cropX, cropY, cropW, cropH, exposure, contrast, saturation,
    ///  temperature, tint, monoMode, monoAmount, sharpenAmount, sharpenRadius, sharpenThreshold,
    ///  blur, vignetteAmount, vignetteMidpoint, vignetteFeather, resizeWidth]`.
    ///
    /// A 25-element slice appends `levelsBlack`, `levelsWhite`, `levelsGamma`.
    pub fn from_slice(s: &[f32]) -> Result<Self, String> {
        let len = s.len();
        if len != PARAM_COUNT && len != PARAM_COUNT_V2 {
            return Err(format!(
                "expected {PARAM_COUNT} or {PARAM_COUNT_V2} params, got {len}"
            ));
        }
        let f = |i: usize| if s[i].is_finite() { s[i] } else { 0.0 };
        let (levels_black, levels_white, levels_gamma) = if len == PARAM_COUNT_V2 {
            let b = s[22];
            let w = s[23];
            let g = s[24];
            let black = if b.is_finite() {
                b.clamp(0.0, 255.0) as u8
            } else {
                0
            };
            let white = if w.is_finite() {
                w.clamp(0.0, 255.0) as u8
            } else {
                255
            };
            let gamma = if g.is_finite() {
                g.clamp(0.1, 10.0)
            } else {
                1.0
            };
            (black, white, gamma)
        } else {
            (0, 255, 1.0)
        };
        Ok(Self {
            rotate: (f(0).round() as i64).rem_euclid(4) as u8,
            flip_h: f(1) >= 0.5,
            flip_v: f(2) >= 0.5,
            crop: [f(3), f(4), f(5), f(6)],
            color: ColorParams {
                exposure: f(7),
                contrast: f(8),
                saturation: f(9),
                temperature: f(10),
                tint: f(11),
                mono: match f(12).round() as i32 {
                    1 => Mono::Grayscale,
                    2 => Mono::Sepia,
                    _ => Mono::None,
                },
                mono_amount: f(13),
            },
            sharpen_amount: f(14),
            sharpen_radius: f(15),
            sharpen_threshold: f(16),
            blur: f(17),
            vignette_amount: f(18),
            vignette_midpoint: f(19),
            vignette_feather: f(20),
            resize_width: f(21).max(0.0) as u32,
            levels_black,
            levels_white,
            levels_gamma,
        })
    }
}

/// Orients (flip, then clockwise rotation) and crops the source.
fn geometry(src: &Image, p: &Params) -> Image {
    let mut img = if p.flip_h || p.flip_v {
        let mut t = src.clone();
        if p.flip_h {
            flip_h(&mut t);
        }
        if p.flip_v {
            flip_v(&mut t);
        }
        t
    } else {
        src.clone()
    };
    if !p.rotate.is_multiple_of(4) {
        img = rotate90(&img, p.rotate);
    }
    if p.crop != [0.0, 0.0, 1.0, 1.0] {
        img = crop_norm(&img, p.crop);
    }
    img
}

/// Runs the full pipeline.
pub fn render(src: &Image, p: &Params, curves: &Curves) -> Image {
    let mut img = geometry(src, p);
    if p.resize_width > 0 && p.resize_width as usize != img.width {
        img = resize_to_width(&img, p.resize_width as usize);
    }
    apply_color(&mut img, &p.color, curves);
    levels(&mut img, p.levels_black, p.levels_white, p.levels_gamma);
    let long = img.max_dim() as f32;
    gaussian_blur(&mut img, p.blur / 1000.0 * long);
    unsharp_mask(
        &mut img,
        p.sharpen_amount,
        p.sharpen_radius / 1000.0 * long,
        p.sharpen_threshold,
    );
    vignette(
        &mut img,
        p.vignette_amount,
        p.vignette_midpoint,
        p.vignette_feather,
    );
    img
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::image::testutil::noise;

    fn neutral() -> Vec<f32> {
        vec![
            0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 1.0, // geometry
            0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0, // colour
            0.0, 2.0, 0.0, 0.0, // sharpen, blur
            0.0, 0.5, 0.5, // vignette
            0.0, // resize
        ]
    }

    #[test]
    fn neutral_params_are_default() {
        assert_eq!(Params::from_slice(&neutral()).unwrap(), Params::default());
    }

    #[test]
    fn from_slice_accepts_22_and_25() {
        let p22 = Params::from_slice(&neutral()).unwrap();
        assert_eq!(
            (p22.levels_black, p22.levels_white, p22.levels_gamma),
            (0, 255, 1.0)
        );

        let mut v = neutral();
        v.extend_from_slice(&[10.0, 200.0, 2.0]);
        let p25 = Params::from_slice(&v).unwrap();
        assert_eq!(
            (p25.levels_black, p25.levels_white, p25.levels_gamma),
            (10, 200, 2.0)
        );

        let mut v = neutral();
        v.extend_from_slice(&[-5.0, 300.0, f32::NAN]);
        let p = Params::from_slice(&v).unwrap();
        assert_eq!(
            (p.levels_black, p.levels_white, p.levels_gamma),
            (0, 255, 1.0)
        );

        assert!(Params::from_slice(&[0.0; 24]).is_err());
    }

    #[test]
    fn levels_in_pipeline_change_pixels() {
        let src = Image::filled(3, 1, [50, 125, 200, 255]);
        let p = Params {
            levels_black: 50,
            levels_white: 200,
            ..Default::default()
        };
        let out = render(&src, &p, &Curves::default());
        assert_eq!(out.px(0, 0), [0, 128, 255, 255]);
        assert_ne!(out.data, src.data);
    }

    #[test]
    fn neutral_pipeline_is_pixel_identity() {
        let src = noise(40, 30, 12);
        let out = render(&src, &Params::default(), &Curves::default());
        assert_eq!(out, src);
    }

    #[test]
    fn rejects_wrong_param_count_and_survives_nan() {
        assert!(Params::from_slice(&[0.0; 3]).is_err());
        let mut v = neutral();
        v[7] = f32::NAN;
        v[0] = 5.0;
        let p = Params::from_slice(&v).unwrap();
        assert_eq!(p.color.exposure, 0.0);
        assert_eq!(p.rotate, 1);
    }

    #[test]
    fn geometry_chain_changes_size_as_expected() {
        let src = noise(40, 20, 1);
        let p = Params {
            rotate: 1,
            crop: [0.0, 0.0, 1.0, 0.5],
            resize_width: 10,
            ..Default::default()
        };
        // rotated: 20x40; crop top half: 20x20; resize to width 10: 10x10
        let out = render(&src, &p, &Curves::default());
        assert_eq!((out.width, out.height), (10, 10));
    }

    #[test]
    fn full_stack_runs_and_keeps_alpha() {
        let src = noise(120, 80, 33);
        let p = Params {
            flip_h: true,
            color: ColorParams {
                exposure: 0.4,
                contrast: 0.2,
                saturation: 0.3,
                temperature: 0.2,
                ..Default::default()
            },
            sharpen_amount: 1.0,
            blur: 3.0,
            vignette_amount: -0.5,
            ..Default::default()
        };
        let out = render(&src, &p, &Curves::default());
        assert_eq!((out.width, out.height), (120, 80));
        assert_ne!(out.data, src.data);
        let mut flipped = src.clone();
        flip_h(&mut flipped);
        for (a, b) in flipped.data.chunks(4).zip(out.data.chunks(4)) {
            assert_eq!(a[3], b[3]);
        }
    }

    #[test]
    fn radii_scale_with_image_size() {
        // Same relative blur on a small and a large version of one scene gives similar results.
        let mut big = Image::filled(400, 100, [0, 0, 0, 255]);
        for y in 0..100 {
            for x in 200..400 {
                let i = (y * 400 + x) * 4;
                big.data[i..i + 3].copy_from_slice(&[255, 255, 255]);
            }
        }
        let small = crate::resize::resize(&big, 100, 25);
        let p = Params {
            blur: 20.0,
            ..Default::default()
        };
        let a = render(&big, &p, &Curves::default());
        let b = render(&small, &p, &Curves::default());
        // Compare the blurred transition at the same relative position.
        let va = a.px(200 - 8, 50)[0] as i32;
        let vb = b.px(50 - 2, 12)[0] as i32;
        assert!((va - vb).abs() < 30, "{va} vs {vb}");
    }
}
