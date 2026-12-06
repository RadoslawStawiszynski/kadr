//! Radial vignette.
//!
//! With `r` the elliptical distance from the centre (0 in the middle, 1 at the corners),
//! the mask is `t = smoothstep(lo, hi, r)` where `lo = midpoint - feather/2` and
//! `hi = midpoint + feather/2`. Negative `amount` darkens: `v * (1 + amount * t)`;
//! positive lightens towards white: `v + (1 - v) * amount * t`.

use crate::image::Image;

fn smoothstep(lo: f32, hi: f32, x: f32) -> f32 {
    let t = ((x - lo) / (hi - lo)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

pub fn vignette(img: &mut Image, amount: f32, midpoint: f32, feather: f32) {
    let amount = amount.clamp(-1.0, 1.0);
    if amount.abs() < 1e-4 {
        return;
    }
    let lo = (midpoint - feather * 0.5).clamp(0.0, 0.99);
    let hi = (midpoint + feather * 0.5).clamp(lo + 0.01, 1.5);
    let (w, h) = (img.width, img.height);
    let (hw, hh) = (w as f32 * 0.5, h as f32 * 0.5);
    let inv_diag = std::f32::consts::FRAC_1_SQRT_2;
    let dx2: Vec<f32> = (0..w)
        .map(|x| {
            let d = (x as f32 + 0.5 - hw) / hw;
            d * d
        })
        .collect();
    for (y, row) in img.data.chunks_exact_mut(w * 4).enumerate() {
        let dy = (y as f32 + 0.5 - hh) / hh;
        let dy2 = dy * dy;
        for (px, &dx2) in row.as_chunks_mut::<4>().0.iter_mut().zip(&dx2) {
            let r = (dx2 + dy2).sqrt() * inv_diag;
            if r <= lo {
                continue;
            }
            let t = smoothstep(lo, hi, r) * amount.abs();
            if amount < 0.0 {
                let g = 1.0 - t;
                for c in &mut px[..3] {
                    *c = (*c as f32 * g + 0.5) as u8;
                }
            } else {
                for c in &mut px[..3] {
                    let v = *c as f32;
                    *c = (v + (255.0 - v) * t + 0.5).min(255.0) as u8;
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::image::testutil::noise;

    #[test]
    fn zero_amount_is_identity() {
        let src = noise(21, 13, 6);
        let mut img = src.clone();
        vignette(&mut img, 0.0, 0.5, 0.5);
        assert_eq!(img, src);
    }

    #[test]
    fn darkens_corners_not_centre() {
        let mut img = Image::filled(101, 101, [200, 200, 200, 255]);
        vignette(&mut img, -0.8, 0.5, 0.5);
        assert_eq!(img.px(50, 50), [200, 200, 200, 255]);
        let corner = img.px(0, 0)[0];
        assert!(corner < 60, "corner {corner}");
        // Monotone falloff along the diagonal.
        let mut last = 255;
        for i in (50..101).step_by(5) {
            let v = img.px(i, i)[0];
            assert!(v <= last);
            last = v;
        }
    }

    #[test]
    fn positive_amount_lightens_corners() {
        let mut img = Image::filled(64, 64, [100, 100, 100, 255]);
        vignette(&mut img, 1.0, 0.4, 0.4);
        assert!(img.px(0, 0)[0] > 240);
        assert_eq!(img.px(32, 32)[0], 100);
    }

    #[test]
    fn symmetric_and_alpha_preserved() {
        let mut img = Image::filled(40, 30, [150, 150, 150, 123]);
        vignette(&mut img, -1.0, 0.3, 0.6);
        assert_eq!(img.px(0, 0), img.px(39, 29));
        assert_eq!(img.px(0, 29), img.px(39, 0));
        assert!(img.data.chunks(4).all(|p| p[3] == 123));
    }
}
