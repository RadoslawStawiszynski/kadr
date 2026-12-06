//! Per-pixel colour adjustments: exposure, contrast, temperature/tint, curves,
//! saturation, grayscale and sepia.
//!
//! Everything that acts on a single channel independently (exposure, white balance gains,
//! contrast, curves) is folded into three 256-entry lookup tables. The cross-channel
//! parts (saturation, grayscale, sepia) are folded into one 3x3 matrix. The image is
//! then processed in a single pass, whatever the number of adjustments.

use crate::curves::Curves;
use crate::image::{Image, LUMA};

/// Tone treatment applied after saturation.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum Mono {
    #[default]
    None,
    Grayscale,
    Sepia,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ColorParams {
    /// Exposure in EV stops, applied in linear light (-4..4).
    pub exposure: f32,
    /// -1..1, linear slope around mid grey in gamma space.
    pub contrast: f32,
    /// -1..1, -1 = grayscale, 0 = unchanged, 1 = double chroma.
    pub saturation: f32,
    /// -1 (cool) .. 1 (warm).
    pub temperature: f32,
    /// -1 (green) .. 1 (magenta).
    pub tint: f32,
    pub mono: Mono,
    /// 0..1 blend towards the mono treatment.
    pub mono_amount: f32,
}

impl Default for ColorParams {
    fn default() -> Self {
        Self {
            exposure: 0.0,
            contrast: 0.0,
            saturation: 0.0,
            temperature: 0.0,
            tint: 0.0,
            mono: Mono::None,
            mono_amount: 1.0,
        }
    }
}

pub fn srgb_to_linear(v: f32) -> f32 {
    if v <= 0.04045 {
        v / 12.92
    } else {
        ((v + 0.055) / 1.055).powf(2.4)
    }
}

pub fn linear_to_srgb(v: f32) -> f32 {
    let v = v.clamp(0.0, 1.0);
    if v <= 0.003_130_8 {
        v * 12.92
    } else {
        1.055 * v.powf(1.0 / 2.4) - 0.055
    }
}

/// Per-channel linear-light gains for temperature and tint, normalised to keep luma stable.
fn white_balance_gains(temperature: f32, tint: f32) -> [f32; 3] {
    let t = temperature.clamp(-1.0, 1.0);
    let n = tint.clamp(-1.0, 1.0);
    let r = (0.45 * t + 0.10 * n).exp2();
    let g = (-0.25 * n).exp2();
    let b = (-0.45 * t + 0.10 * n).exp2();
    let norm = LUMA[0] * r + LUMA[1] * g + LUMA[2] * b;
    [r / norm, g / norm, b / norm]
}

fn contrast_fn(v: f32, c: f32) -> f32 {
    let c = c.clamp(-1.0, 1.0);
    let k = if c >= 0.0 { 1.0 + 2.0 * c } else { 1.0 + c };
    ((v - 0.5) * k + 0.5).clamp(0.0, 1.0)
}

/// Builds the three per-channel lookup tables.
pub fn build_luts(p: &ColorParams, curves: &Curves) -> [[u8; 256]; 3] {
    let gain = p.exposure.clamp(-4.0, 4.0).exp2();
    let wb = white_balance_gains(p.temperature, p.tint);
    let master = curves.master.to_table();
    let per = [
        curves.r.to_table(),
        curves.g.to_table(),
        curves.b.to_table(),
    ];
    let mut luts = [[0u8; 256]; 3];
    for (ch, lut) in luts.iter_mut().enumerate() {
        for (i, out) in lut.iter_mut().enumerate() {
            let mut v = i as f32 / 255.0;
            let g = gain * wb[ch];
            if (g - 1.0).abs() > 1e-6 {
                v = linear_to_srgb(srgb_to_linear(v) * g);
            }
            if p.contrast != 0.0 {
                v = contrast_fn(v, p.contrast);
            }
            // Curves are sampled at the (quantised) input level; table lookup keeps this cheap.
            let q = (v * 255.0).round().clamp(0.0, 255.0) as usize;
            let mv = master[q];
            v = per[ch][(mv * 255.0).round() as usize];
            *out = (v * 255.0).round().clamp(0.0, 255.0) as u8;
        }
    }
    luts
}

type Mat3 = [[f32; 3]; 3];

const IDENTITY: Mat3 = [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]];
const SEPIA_TINT: [f32; 3] = [1.06, 0.90, 0.70];

/// Combined saturation + mono matrix.
pub fn build_matrix(p: &ColorParams) -> Mat3 {
    let f = 1.0 + p.saturation.clamp(-1.0, 1.0);
    let mut sat = IDENTITY;
    for (i, row) in sat.iter_mut().enumerate() {
        for (j, v) in row.iter_mut().enumerate() {
            *v = (1.0 - f) * LUMA[j] + if i == j { f } else { 0.0 };
        }
    }
    let a = p.mono_amount.clamp(0.0, 1.0);
    if p.mono == Mono::None || a == 0.0 {
        return sat;
    }
    let tint = match p.mono {
        Mono::Sepia => SEPIA_TINT,
        _ => [1.0, 1.0, 1.0],
    };
    let mut m = sat;
    for (i, row) in m.iter_mut().enumerate() {
        for (j, v) in row.iter_mut().enumerate() {
            *v = (1.0 - a) * *v + a * tint[i] * LUMA[j];
        }
    }
    m
}

fn is_identity_matrix(m: &Mat3) -> bool {
    m.iter()
        .zip(IDENTITY.iter())
        .all(|(r, s)| r.iter().zip(s.iter()).all(|(a, b)| (a - b).abs() < 1e-6))
}

fn is_identity_lut(l: &[u8; 256]) -> bool {
    l.iter().enumerate().all(|(i, &v)| v as usize == i)
}

/// Applies all colour adjustments in a single pass. Alpha is never touched.
pub fn apply_color(img: &mut Image, p: &ColorParams, curves: &Curves) {
    let luts = build_luts(p, curves);
    let m = build_matrix(p);
    let lut_id = luts.iter().all(is_identity_lut);
    let mat_id = is_identity_matrix(&m);
    match (lut_id, mat_id) {
        (true, true) => {}
        (false, true) => {
            for px in img.data.as_chunks_mut::<4>().0.iter_mut() {
                px[0] = luts[0][px[0] as usize];
                px[1] = luts[1][px[1] as usize];
                px[2] = luts[2][px[2] as usize];
            }
        }
        _ => {
            for px in img.data.as_chunks_mut::<4>().0.iter_mut() {
                let r = luts[0][px[0] as usize] as f32;
                let g = luts[1][px[1] as usize] as f32;
                let b = luts[2][px[2] as usize] as f32;
                px[0] = (m[0][0] * r + m[0][1] * g + m[0][2] * b + 0.5).clamp(0.0, 255.0) as u8;
                px[1] = (m[1][0] * r + m[1][1] * g + m[1][2] * b + 0.5).clamp(0.0, 255.0) as u8;
                px[2] = (m[2][0] * r + m[2][1] * g + m[2][2] * b + 0.5).clamp(0.0, 255.0) as u8;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::curves::Curve;
    use crate::image::testutil::noise;

    fn one(px: [u8; 4], p: &ColorParams) -> [u8; 4] {
        let mut img = Image::new(1, 1, px.to_vec()).unwrap();
        apply_color(&mut img, p, &Curves::default());
        img.px(0, 0)
    }

    #[test]
    fn defaults_are_exact_identity() {
        let src = noise(33, 17, 9);
        let mut img = src.clone();
        apply_color(&mut img, &ColorParams::default(), &Curves::default());
        assert_eq!(img, src);
    }

    #[test]
    fn exposure_plus_one_ev_doubles_linear_light() {
        // sRGB 128 -> linear 0.2159; x2 = 0.4318 -> sRGB 0.6885 -> 176
        let p = ColorParams {
            exposure: 1.0,
            ..Default::default()
        };
        let out = one([128, 128, 128, 77], &p);
        assert!((out[0] as i32 - 176).abs() <= 1, "{out:?}");
        assert_eq!(out[3], 77);
        let down = one(
            [128, 128, 128, 255],
            &ColorParams {
                exposure: -1.0,
                ..Default::default()
            },
        );
        assert!(down[0] < 128);
    }

    #[test]
    fn exposure_keeps_black_and_clips_white() {
        let p = ColorParams {
            exposure: 2.0,
            ..Default::default()
        };
        assert_eq!(one([0, 0, 0, 255], &p), [0, 0, 0, 255]);
        assert_eq!(one([255, 255, 255, 255], &p), [255, 255, 255, 255]);
    }

    #[test]
    fn contrast_pivots_on_mid_grey() {
        let hi = ColorParams {
            contrast: 0.5,
            ..Default::default()
        };
        // k = 2: 64 -> (0.251-0.5)*2+0.5 = 0.002 -> ~0; 192 -> 1.0
        assert_eq!(one([64, 64, 64, 255], &hi)[0], 1);
        assert_eq!(one([192, 192, 192, 255], &hi)[0], 255);
        let mid = one([128, 128, 128, 255], &hi)[0];
        assert!((127..=129).contains(&mid));
        let lo = ColorParams {
            contrast: -1.0,
            ..Default::default()
        };
        assert_eq!(one([0, 0, 0, 255], &lo)[0], 128);
    }

    #[test]
    fn saturation_minus_one_is_grayscale_and_keeps_grays() {
        let p = ColorParams {
            saturation: -1.0,
            ..Default::default()
        };
        let out = one([200, 50, 20, 255], &p);
        assert!(out[0] == out[1] && out[1] == out[2], "{out:?}");
        // luma = .2126*200 + .7152*50 + .0722*20 = 79.7
        assert!((out[0] as i32 - 80).abs() <= 1);
        let g = ColorParams {
            saturation: 0.7,
            ..Default::default()
        };
        let gray = one([90, 90, 90, 255], &g);
        assert!((gray[0] as i32 - 90).abs() <= 1 && (gray[2] as i32 - 90).abs() <= 1);
    }

    #[test]
    fn saturation_boost_increases_chroma() {
        let p = ColorParams {
            saturation: 0.5,
            ..Default::default()
        };
        let out = one([180, 100, 100, 255], &p);
        assert!(out[0] > 180 && out[1] < 100);
    }

    #[test]
    fn temperature_warms_and_cools() {
        let warm = one(
            [128, 128, 128, 255],
            &ColorParams {
                temperature: 0.8,
                ..Default::default()
            },
        );
        assert!(warm[0] > warm[1] && warm[1] > warm[2], "{warm:?}");
        let cool = one(
            [128, 128, 128, 255],
            &ColorParams {
                temperature: -0.8,
                ..Default::default()
            },
        );
        assert!(cool[2] > cool[1] && cool[1] > cool[0], "{cool:?}");
    }

    #[test]
    fn tint_moves_green_axis() {
        let magenta = one(
            [128, 128, 128, 255],
            &ColorParams {
                tint: 1.0,
                ..Default::default()
            },
        );
        assert!(
            magenta[1] < magenta[0] && magenta[1] < magenta[2],
            "{magenta:?}"
        );
        let green = one(
            [128, 128, 128, 255],
            &ColorParams {
                tint: -1.0,
                ..Default::default()
            },
        );
        assert!(green[1] > green[0] && green[1] > green[2]);
    }

    #[test]
    fn grayscale_known_pixel() {
        let p = ColorParams {
            mono: Mono::Grayscale,
            ..Default::default()
        };
        // pure red -> luma 0.2126*255 = 54.2
        assert_eq!(one([255, 0, 0, 10], &p), [54, 54, 54, 10]);
        assert_eq!(one([0, 255, 0, 255], &p)[0], 182);
    }

    #[test]
    fn sepia_tones_grey() {
        let p = ColorParams {
            mono: Mono::Sepia,
            ..Default::default()
        };
        let out = one([128, 128, 128, 255], &p);
        assert!((out[0] as i32 - 136).abs() <= 1, "{out:?}");
        assert!((out[1] as i32 - 115).abs() <= 1);
        assert!((out[2] as i32 - 90).abs() <= 1);
        assert_eq!(one([0, 0, 0, 255], &p), [0, 0, 0, 255]);
    }

    #[test]
    fn mono_amount_blends() {
        let full = one(
            [200, 40, 40, 255],
            &ColorParams {
                mono: Mono::Grayscale,
                ..Default::default()
            },
        );
        let half = one(
            [200, 40, 40, 255],
            &ColorParams {
                mono: Mono::Grayscale,
                mono_amount: 0.5,
                ..Default::default()
            },
        );
        assert!(half[0] < 200 && half[0] > full[0]);
        let zero = one(
            [200, 40, 40, 255],
            &ColorParams {
                mono: Mono::Sepia,
                mono_amount: 0.0,
                ..Default::default()
            },
        );
        assert_eq!(zero, [200, 40, 40, 255]);
    }

    #[test]
    fn curves_apply_master_and_channel() {
        let mut c = Curves {
            master: Curve::new(&[(0.0, 0.0), (0.5, 0.75), (1.0, 1.0)]),
            ..Default::default()
        };
        let mut img = Image::new(1, 1, vec![128, 128, 128, 255]).unwrap();
        apply_color(&mut img, &ColorParams::default(), &c);
        assert!(
            (img.px(0, 0)[0] as i32 - 191).abs() <= 2,
            "{:?}",
            img.px(0, 0)
        );
        c.master = Curve::identity();
        c.r = Curve::new(&[(0.0, 0.0), (1.0, 0.5)]);
        let mut img = Image::new(1, 1, vec![255, 255, 255, 255]).unwrap();
        apply_color(&mut img, &ColorParams::default(), &c);
        assert_eq!(img.px(0, 0), [128, 255, 255, 255]);
    }

    #[test]
    fn alpha_is_preserved_and_no_overflow_on_extremes() {
        let src = noise(64, 64, 21);
        let mut img = src.clone();
        let p = ColorParams {
            exposure: 4.0,
            contrast: 1.0,
            saturation: 1.0,
            temperature: 1.0,
            tint: -1.0,
            mono: Mono::Sepia,
            mono_amount: 0.6,
        };
        apply_color(&mut img, &p, &Curves::default());
        for (a, b) in src.data.chunks(4).zip(img.data.chunks(4)) {
            assert_eq!(a[3], b[3]);
        }
        let p2 = ColorParams {
            exposure: -4.0,
            contrast: -1.0,
            saturation: -1.0,
            ..Default::default()
        };
        apply_color(&mut img, &p2, &Curves::default());
    }
}
