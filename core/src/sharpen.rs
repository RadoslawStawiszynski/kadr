//! Unsharp mask on luma.
//!
//! `L' = L + amount * coring(L - blur(L), threshold)`; the same delta is added to R, G and
//! B so chroma is unchanged and colour fringes are avoided. Differences smaller than the
//! threshold are cored out (soft threshold) to avoid amplifying sensor noise.

use crate::blur::{blur_plane, negligible};
use crate::image::Image;

pub fn unsharp_mask(img: &mut Image, amount: f32, sigma: f32, threshold: f32) {
    if amount.abs() < 1e-4 || negligible(sigma) {
        return;
    }
    let (w, h) = (img.width, img.height);
    // Q8 luma, coefficients sum to 256.
    let luma: Vec<u16> = img
        .data
        .as_chunks::<4>()
        .0
        .iter()
        .map(|p| (54 * p[0] as u32 + 183 * p[1] as u32 + 19 * p[2] as u32) as u16)
        .collect();
    let mut blurred = luma.clone();
    let mut tmp = vec![0u16; w * h];
    blur_plane(&mut blurred, &mut tmp, w, h, sigma);
    drop(tmp);
    let thr = threshold.max(0.0) * 256.0;
    for ((px, &l), &b) in img
        .data
        .as_chunks_mut::<4>()
        .0
        .iter_mut()
        .zip(&luma)
        .zip(&blurred)
    {
        let d = l as f32 - b as f32;
        let cored = d.signum() * (d.abs() - thr).max(0.0);
        if cored == 0.0 {
            continue;
        }
        let add = amount * cored / 256.0;
        for c in &mut px[..3] {
            *c = (*c as f32 + add + 0.5).clamp(0.0, 255.0) as u8;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::image::testutil::noise;

    fn edge(w: usize) -> Image {
        let mut img = Image::filled(w, 8, [60, 60, 60, 255]);
        for y in 0..8 {
            for x in w / 2..w {
                let i = (y * w + x) * 4;
                img.data[i..i + 3].copy_from_slice(&[180, 180, 180]);
            }
        }
        img
    }

    #[test]
    fn zero_amount_is_identity() {
        let src = noise(30, 20, 1);
        let mut img = src.clone();
        unsharp_mask(&mut img, 0.0, 2.0, 0.0);
        assert_eq!(img, src);
    }

    #[test]
    fn flat_regions_unchanged() {
        let src = Image::filled(20, 20, [90, 120, 30, 200]);
        let mut img = src.clone();
        unsharp_mask(&mut img, 2.0, 3.0, 0.0);
        assert_eq!(img, src);
    }

    #[test]
    fn edge_gets_overshoot_on_both_sides() {
        let mut img = edge(60);
        unsharp_mask(&mut img, 1.5, 3.0, 0.0);
        let dark_side = img.px(27, 4)[0];
        let bright_side = img.px(32, 4)[0];
        assert!(dark_side < 60, "dark side {dark_side}");
        assert!(bright_side > 180, "bright side {bright_side}");
        assert_eq!(img.px(2, 4)[0], 60);
        assert_eq!(img.px(57, 4)[0], 180);
    }

    #[test]
    fn threshold_suppresses_small_differences() {
        let mut soft = edge(60);
        for p in soft.data.as_chunks_mut::<4>().0.iter_mut() {
            p[0] = if p[0] == 180 { 64 } else { 60 };
            p[1] = p[0];
            p[2] = p[0];
        }
        let src = soft.clone();
        unsharp_mask(&mut soft, 2.0, 3.0, 8.0);
        assert_eq!(soft, src);
    }

    #[test]
    fn negative_amount_softens() {
        let mut img = edge(60);
        unsharp_mask(&mut img, -0.8, 3.0, 0.0);
        assert!(img.px(27, 4)[0] > 60);
    }

    #[test]
    fn alpha_preserved_and_no_overflow() {
        let src = noise(50, 40, 7);
        let mut img = src.clone();
        unsharp_mask(&mut img, 5.0, 2.5, 0.0);
        for (a, b) in src.data.chunks(4).zip(img.data.chunks(4)) {
            assert_eq!(a[3], b[3]);
        }
    }
}
