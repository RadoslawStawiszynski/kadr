//! Separable Gaussian blur.
//!
//! Channels are processed one plane at a time as 16-bit fixed point (value * 256), so
//! intermediate passes lose no precision and memory stays at two planes.
//!
//! * `sigma < 2`: exact separable kernel (radius `ceil(3 sigma)`), edge-clamped.
//! * `sigma >= 2`: three successive box blurs whose widths are chosen so the combined
//!   variance equals `sigma^2` (Kovesi / Kutskir "boxes for Gauss"). Cost is O(1) per pixel
//!   regardless of radius, and the result is within about 3 % of the true Gaussian.

use crate::image::Image;

const BOX_THRESHOLD: f32 = 2.0;
const MAX_SIGMA: f32 = 1000.0;

/// True when a blur of this sigma would not change anything (or sigma is NaN).
pub fn negligible(sigma: f32) -> bool {
    sigma.is_nan() || sigma <= 0.05
}

/// Copies one 8-bit channel into a Q8 plane.
fn extract(img: &Image, ch: usize) -> Vec<u16> {
    img.data
        .as_chunks::<4>()
        .0
        .iter()
        .map(|p| (p[ch] as u16) << 8)
        .collect()
}

fn store(img: &mut Image, ch: usize, plane: &[u16]) {
    for (px, &v) in img.data.as_chunks_mut::<4>().0.iter_mut().zip(plane) {
        px[ch] = ((v as u32 + 128) >> 8).min(255) as u8;
    }
}

fn kernel(sigma: f32) -> Vec<f32> {
    let r = (3.0 * sigma).ceil().max(1.0) as isize;
    let mut k: Vec<f32> = (-r..=r)
        .map(|i| (-(i * i) as f32 / (2.0 * sigma * sigma)).exp())
        .collect();
    let sum: f32 = k.iter().sum();
    k.iter_mut().for_each(|v| *v /= sum);
    k
}

/// Exact separable Gaussian on a Q8 plane. `data` is blurred in place, `tmp` is scratch.
pub(crate) fn blur_exact(data: &mut [u16], tmp: &mut [u16], w: usize, h: usize, sigma: f32) {
    let k = kernel(sigma);
    let r = (k.len() / 2) as isize;
    // Horizontal: data -> tmp.
    for (src, dst) in data.chunks_exact(w).zip(tmp.chunks_exact_mut(w)) {
        for (x, out) in dst.iter_mut().enumerate() {
            let mut acc = 0.0f32;
            for (j, &kw) in k.iter().enumerate() {
                let i = (x as isize + j as isize - r).clamp(0, w as isize - 1) as usize;
                acc += kw * src[i] as f32;
            }
            *out = (acc + 0.5) as u16;
        }
    }
    // Vertical: tmp -> data, accumulating whole rows (cache friendly).
    let mut acc = vec![0.0f32; w];
    for y in 0..h {
        acc.iter_mut().for_each(|v| *v = 0.0);
        for (j, &kw) in k.iter().enumerate() {
            let yy = (y as isize + j as isize - r).clamp(0, h as isize - 1) as usize;
            let row = &tmp[yy * w..(yy + 1) * w];
            for (a, &v) in acc.iter_mut().zip(row) {
                *a += kw * v as f32;
            }
        }
        for (o, &a) in data[y * w..(y + 1) * w].iter_mut().zip(&acc) {
            *o = (a + 0.5) as u16;
        }
    }
}

/// Box widths (odd) for three passes approximating a Gaussian of the given sigma.
///
/// A box of width `s` has variance `(s^2 - 1) / 12` and variances add, so we search the odd
/// widths around the ideal one for the triple whose summed variance is closest to `sigma^2`
/// (preferring similar widths, which look more Gaussian).
pub(crate) fn box_sizes(sigma: f32) -> [usize; 3] {
    let ideal = (4.0 * sigma * sigma + 1.0).sqrt();
    let mid = (ideal as isize) | 1;
    let cand: Vec<usize> = (-4..=4)
        .map(|k| mid + 2 * k)
        .filter(|&s| s >= 1)
        .map(|s| s as usize)
        .collect();
    let target = sigma * sigma;
    let mut best = ([1usize; 3], f32::MAX);
    for &a in &cand {
        for &b in cand.iter().filter(|&&b| b >= a) {
            for &c in cand.iter().filter(|&&c| c >= b) {
                let var: f32 = [a, b, c]
                    .iter()
                    .map(|&s| ((s * s) as f32 - 1.0) / 12.0)
                    .sum();
                let cost = (var - target).abs() / target + 0.002 * (c - a) as f32 / ideal;
                if cost < best.1 {
                    best = ([a, b, c], cost);
                }
            }
        }
    }
    best.0
}

fn recip(size: usize) -> u64 {
    (1u64 << 32) / size as u64 + 1
}

fn box_h(src: &[u16], dst: &mut [u16], w: usize, r: usize) {
    let size = 2 * r + 1;
    let rc = recip(size);
    let half = (size / 2) as u64;
    for (s, d) in src.chunks_exact(w).zip(dst.chunks_exact_mut(w)) {
        let mut sum: u32 = (0..=2 * r)
            .map(|i| s[i.saturating_sub(r).min(w - 1)] as u32)
            .sum();
        for x in 0..w {
            d[x] = ((((sum as u64) + half) * rc) >> 32) as u16;
            let add = s[(x + r + 1).min(w - 1)] as u32;
            let sub = s[x.saturating_sub(r)] as u32;
            sum = sum + add - sub;
        }
    }
}

fn box_v(src: &[u16], dst: &mut [u16], w: usize, h: usize, r: usize) {
    let size = 2 * r + 1;
    let rc = recip(size);
    let half = (size / 2) as u64;
    let mut acc = vec![0u32; w];
    for i in 0..=2 * r {
        let row = &src[i.saturating_sub(r).min(h - 1) * w..][..w];
        for (a, &v) in acc.iter_mut().zip(row) {
            *a += v as u32;
        }
    }
    for y in 0..h {
        for (o, &a) in dst[y * w..(y + 1) * w].iter_mut().zip(&acc) {
            *o = (((a as u64 + half) * rc) >> 32) as u16;
        }
        let add = &src[(y + r + 1).min(h - 1) * w..][..w];
        let sub = &src[y.saturating_sub(r) * w..][..w];
        for ((a, &p), &m) in acc.iter_mut().zip(add).zip(sub) {
            *a = *a + p as u32 - m as u32;
        }
    }
}

/// Three-pass box approximation. Result ends up in `data`.
pub(crate) fn blur_boxes(data: &mut [u16], tmp: &mut [u16], w: usize, h: usize, sigma: f32) {
    for size in box_sizes(sigma) {
        let r = size / 2;
        box_h(data, tmp, w, r);
        box_v(tmp, data, w, h, r);
    }
}

/// Blurs a Q8 plane, choosing the algorithm from sigma.
pub fn blur_plane(data: &mut [u16], tmp: &mut [u16], w: usize, h: usize, sigma: f32) {
    let sigma = sigma.min(MAX_SIGMA);
    if negligible(sigma) {
        return;
    }
    if sigma < BOX_THRESHOLD {
        blur_exact(data, tmp, w, h, sigma);
    } else {
        blur_boxes(data, tmp, w, h, sigma);
    }
}

/// Gaussian-blurs the RGB channels in place; alpha is left untouched.
pub fn gaussian_blur(img: &mut Image, sigma: f32) {
    if negligible(sigma) {
        return;
    }
    let (w, h) = (img.width, img.height);
    let mut tmp = vec![0u16; w * h];
    for ch in 0..3 {
        let mut plane = extract(img, ch);
        blur_plane(&mut plane, &mut tmp, w, h, sigma);
        store(img, ch, &plane);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::image::testutil::{gradient, noise};

    #[test]
    fn zero_sigma_is_identity() {
        let src = noise(20, 10, 4);
        let mut img = src.clone();
        gaussian_blur(&mut img, 0.0);
        assert_eq!(img, src);
    }

    #[test]
    fn flat_image_stays_flat_in_both_paths() {
        for sigma in [1.0, 5.0, 40.0] {
            let src = Image::filled(31, 17, [100, 150, 200, 99]);
            let mut img = src.clone();
            gaussian_blur(&mut img, sigma);
            assert_eq!(img, src, "sigma {sigma}");
        }
    }

    #[test]
    fn alpha_untouched() {
        let src = noise(40, 30, 8);
        for sigma in [1.0, 6.0] {
            let mut img = src.clone();
            gaussian_blur(&mut img, sigma);
            for (a, b) in src.data.chunks(4).zip(img.data.chunks(4)) {
                assert_eq!(a[3], b[3]);
            }
        }
    }

    #[test]
    fn impulse_is_symmetric_and_conserves_energy() {
        let (w, h) = (41, 41);
        let mut img = Image::filled(w, h, [0, 0, 0, 255]);
        let c = (20 * w + 20) * 4;
        img.data[c] = 255;
        gaussian_blur(&mut img, 1.5);
        let at = |x: usize, y: usize| img.px(x, y)[0] as i32;
        assert_eq!(at(18, 20), at(22, 20));
        assert_eq!(at(20, 18), at(20, 22));
        assert!(at(20, 20) > at(19, 20) && at(19, 20) > at(17, 20));
        let sum: i32 = (0..h)
            .flat_map(|y| (0..w).map(move |x| (x, y)))
            .map(|(x, y)| at(x, y))
            .sum();
        assert!((sum - 255).abs() <= 25, "energy {sum}");
    }

    #[test]
    fn box_path_tracks_exact_gaussian_on_a_step_edge() {
        let (w, h, sigma) = (160usize, 8usize, 6.0f32);
        let mut a: Vec<u16> = (0..w * h)
            .map(|i| if i % w < w / 2 { 0 } else { 65280 })
            .collect();
        let mut b = a.clone();
        let mut t = vec![0u16; w * h];
        blur_exact(&mut a, &mut t, w, h, sigma);
        blur_boxes(&mut b, &mut t, w, h, sigma);
        let worst = a
            .iter()
            .zip(&b)
            .map(|(x, y)| (*x as i32 - *y as i32).abs())
            .max()
            .unwrap();
        assert!(worst < (0.03 * 65280.0) as i32, "worst diff {worst}");
    }

    #[test]
    fn box_sizes_match_target_variance() {
        for sigma in [2.0f32, 3.5, 10.0, 77.0] {
            let var: f32 = box_sizes(sigma)
                .iter()
                .map(|&s| ((s * s) as f32 - 1.0) / 12.0)
                .sum();
            assert!(
                (var.sqrt() - sigma).abs() / sigma < 0.05,
                "sigma {sigma} var {var}"
            );
        }
    }

    #[test]
    fn tiny_images_and_huge_sigma_do_not_panic() {
        for (w, h) in [(1, 1), (2, 3), (3, 1)] {
            let mut img = noise(w, h, 2);
            gaussian_blur(&mut img, 50.0);
            gaussian_blur(&mut img, 1.0);
        }
    }

    #[test]
    fn blur_reduces_gradient_extremes_only_slightly() {
        let src = gradient(64, 64);
        let mut img = src.clone();
        gaussian_blur(&mut img, 3.0);
        // Linear ramps are preserved away from the clamped borders.
        let (a, b) = (src.px(32, 32)[0] as i32, img.px(32, 32)[0] as i32);
        assert!((a - b).abs() <= 2);
    }
}
