//! Levels adjustment: remaps the tonal range and applies gamma correction.
//!
//! For each channel the LUT is built as:
//! `t = clamp((v - black) / (white - black), 0, 1)`, then `t = t.powf(1.0 / gamma)`,
//! output = `round(t * 255)`.

use crate::histogram;
use crate::image::Image;

/// Applies a levels (black/white point + gamma) adjustment to the RGB channels in place.
///
/// `black` and `white` define the input range to stretch to 0–255; `gamma` is the
/// output gamma (1.0 = linear). Alpha is left untouched.
///
/// Does nothing if `black >= white` or `gamma` is not finite or `<= 0`.
pub fn levels(img: &mut Image, black: u8, white: u8, gamma: f32) {
    if black >= white || !gamma.is_finite() || gamma <= 0.0 {
        return;
    }
    let range = (white - black) as f32;
    let inv_gamma = 1.0 / gamma;
    let mut lut = [0u8; 256];
    for v in 0..=255u8 {
        let t = ((v as f32 - black as f32) / range).clamp(0.0, 1.0);
        lut[v as usize] = (t.powf(inv_gamma) * 255.0).round() as u8;
    }
    for px in img.data.as_chunks_mut::<4>().0.iter_mut() {
        px[0] = lut[px[0] as usize];
        px[1] = lut[px[1] as usize];
        px[2] = lut[px[2] as usize];
    }
}

/// Computes automatic black/white points from the luma channel.
///
/// Uses percentiles of the luma histogram at `clip` and `1 - clip` (clamped to
/// 0.0–0.2). Returns `(0, 255)` if the result does not satisfy `black < white`
/// (e.g. a solid-colour image).
pub fn auto_levels(img: &Image, clip: f32) -> (u8, u8) {
    let clip = clip.clamp(0.0, 0.2);
    let hist = histogram::histogram(img);
    let black = histogram::percentile(&hist, 3, clip);
    let white = histogram::percentile(&hist, 3, 1.0 - clip);
    if black < white {
        (black, white)
    } else {
        (0, 255)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::image::testutil::noise;

    #[test]
    fn levels_identity_is_exact() {
        let src = noise(32, 16, 42);
        let mut img = src.clone();
        levels(&mut img, 0, 255, 1.0);
        assert_eq!(img, src);
    }

    #[test]
    fn levels_known_values() {
        let mut img = Image::filled(3, 1, [50, 125, 200, 255]);
        levels(&mut img, 50, 200, 1.0);
        assert_eq!(img.px(0, 0), [0, 128, 255, 255]);
    }

    #[test]
    fn levels_invalid_args_do_nothing() {
        let src = noise(16, 8, 7);
        for (b, w, g) in [
            (100u8, 100u8, 1.0f32),
            (200u8, 100u8, 1.0f32),
            (0u8, 255u8, 0.0f32),
            (0u8, 255u8, -1.0f32),
            (0u8, 255u8, f32::NAN),
            (0u8, 255u8, f32::INFINITY),
        ] {
            let mut img = src.clone();
            levels(&mut img, b, w, g);
            assert_eq!(img, src, "black={b} white={w} gamma={g}");
        }
    }

    #[test]
    fn levels_keep_alpha() {
        let mut img = Image::filled(4, 3, [100, 150, 200, 77]);
        levels(&mut img, 20, 230, 1.5);
        assert!(img.data.chunks(4).all(|p| p[3] == 77));
    }

    #[test]
    fn auto_levels_on_low_contrast() {
        // 51 grayscale pixels with values 100..=150 (luma == value for gray)
        let w = 51;
        let mut data = Vec::with_capacity(w * 4);
        for v in 100..=150u8 {
            data.extend_from_slice(&[v, v, v, 255]);
        }
        let img = Image::new(w, 1, data).unwrap();
        let (black, white) = auto_levels(&img, 0.05);
        assert!((black as i32 - 100).unsigned_abs() <= 5, "black={black}");
        assert!((white as i32 - 150).unsigned_abs() <= 5, "white={white}");
        assert!(black < white);

        // After stretching, luma should span nearly the full 0..255 range
        let mut img2 = img.clone();
        levels(&mut img2, black, white, 1.0);
        let h = histogram::histogram(&img2);
        let luma = &h[768..1024];
        let min_luma = luma.iter().position(|&c| c > 0).unwrap();
        let max_luma = luma.iter().rposition(|&c| c > 0).unwrap();
        assert!(min_luma <= 5, "min_luma={min_luma}");
        assert!(max_luma >= 250, "max_luma={max_luma}");
    }

    #[test]
    fn auto_levels_on_solid_image_is_neutral() {
        let img = Image::filled(10, 10, [128, 128, 128, 255]);
        let (black, white) = auto_levels(&img, 0.05);
        assert_eq!((black, white), (0, 255));
    }
}
