//! Lanczos-3 resampling, separable (horizontal pass, then vertical).
//!
//! When shrinking, the kernel is stretched by the scale factor so it also acts as the
//! anti-aliasing filter. Taps that fall outside the image are dropped and the remaining
//! weights renormalised. Colour is weighted by alpha, so transparent pixels do not bleed
//! their (meaningless) colour into visible neighbours. Fully opaque images take a faster
//! path that skips the alpha arithmetic.

use crate::image::Image;
use std::f32::consts::PI;

const A: f32 = 3.0;

fn lanczos(x: f32) -> f32 {
    let x = x.abs();
    if x < 1e-6 {
        1.0
    } else if x >= A {
        0.0
    } else {
        let px = PI * x;
        A * px.sin() * (px / A).sin() / (px * px)
    }
}

struct Taps {
    start: Vec<usize>,
    len: Vec<usize>,
    stride: usize,
    coef: Vec<f32>,
}

fn taps(src: usize, dst: usize) -> Taps {
    let scale = src as f32 / dst as f32;
    let fscale = scale.max(1.0);
    let support = A * fscale;
    let stride = (2.0 * support).ceil() as usize + 2;
    let mut t = Taps {
        start: Vec::with_capacity(dst),
        len: Vec::with_capacity(dst),
        stride,
        coef: vec![0.0; dst * stride],
    };
    for i in 0..dst {
        let center = (i as f32 + 0.5) * scale;
        let lo = ((center - support - 0.5).ceil().max(0.0)) as usize;
        let hi = (((center + support - 0.5).floor()) as isize)
            .min(src as isize - 1)
            .max(lo as isize) as usize;
        let n = hi - lo + 1;
        let row = &mut t.coef[i * stride..i * stride + n];
        let mut sum = 0.0;
        for (k, c) in row.iter_mut().enumerate() {
            *c = lanczos(((lo + k) as f32 + 0.5 - center) / fscale);
            sum += *c;
        }
        if sum.abs() > 1e-8 {
            row.iter_mut().for_each(|c| *c /= sum);
        } else {
            row.iter_mut().for_each(|c| *c = 0.0);
            row[(n / 2).min(n - 1)] = 1.0;
        }
        t.start.push(lo);
        t.len.push(n);
    }
    t
}

#[inline]
fn to_u8(v: f32) -> u8 {
    (v + 0.5).clamp(0.0, 255.0) as u8
}

/// Resizes to `dw` x `dh` with Lanczos-3.
pub fn resize(img: &Image, dw: usize, dh: usize) -> Image {
    let dw = dw.max(1);
    let dh = dh.max(1);
    if dw == img.width && dh == img.height {
        return img.clone();
    }
    let opaque = img.data.as_chunks::<4>().0.iter().all(|p| p[3] == 255);
    let (sw, sh) = (img.width, img.height);

    // Horizontal pass: sw x sh -> dw x sh.
    let tx = taps(sw, dw);
    let mut mid = vec![0u8; dw * sh * 4];
    for (src, dst) in img
        .data
        .chunks_exact(sw * 4)
        .zip(mid.chunks_exact_mut(dw * 4))
    {
        for x in 0..dw {
            let (s, n) = (tx.start[x], tx.len[x]);
            let c = &tx.coef[x * tx.stride..x * tx.stride + n];
            let px = &src[s * 4..(s + n) * 4];
            let out = &mut dst[x * 4..x * 4 + 4];
            let (mut r, mut g, mut b, mut a) = (0.0f32, 0.0f32, 0.0f32, 0.0f32);
            if opaque {
                for (w, p) in c.iter().zip(px.as_chunks::<4>().0.iter()) {
                    r += w * p[0] as f32;
                    g += w * p[1] as f32;
                    b += w * p[2] as f32;
                }
                out.copy_from_slice(&[to_u8(r), to_u8(g), to_u8(b), 255]);
            } else {
                for (w, p) in c.iter().zip(px.as_chunks::<4>().0.iter()) {
                    let wa = w * p[3] as f32;
                    r += wa * p[0] as f32;
                    g += wa * p[1] as f32;
                    b += wa * p[2] as f32;
                    a += wa;
                }
                if a > 1e-3 {
                    out.copy_from_slice(&[to_u8(r / a), to_u8(g / a), to_u8(b / a), to_u8(a)]);
                } else {
                    out.copy_from_slice(&[0, 0, 0, 0]);
                }
            }
        }
    }

    // Vertical pass: dw x sh -> dw x dh, accumulating whole rows.
    let ty = taps(sh, dh);
    let mut out = vec![0u8; dw * dh * 4];
    let mut acc = vec![0.0f32; dw * 4];
    for y in 0..dh {
        acc.iter_mut().for_each(|v| *v = 0.0);
        let (s, n) = (ty.start[y], ty.len[y]);
        let c = &ty.coef[y * ty.stride..y * ty.stride + n];
        for (k, &w) in c.iter().enumerate() {
            let row = &mid[(s + k) * dw * 4..(s + k + 1) * dw * 4];
            if opaque {
                for (a, p) in acc
                    .as_chunks_mut::<4>()
                    .0
                    .iter_mut()
                    .zip(row.as_chunks::<4>().0.iter())
                {
                    a[0] += w * p[0] as f32;
                    a[1] += w * p[1] as f32;
                    a[2] += w * p[2] as f32;
                }
            } else {
                for (a, p) in acc
                    .as_chunks_mut::<4>()
                    .0
                    .iter_mut()
                    .zip(row.as_chunks::<4>().0.iter())
                {
                    let wa = w * p[3] as f32;
                    a[0] += wa * p[0] as f32;
                    a[1] += wa * p[1] as f32;
                    a[2] += wa * p[2] as f32;
                    a[3] += wa;
                }
            }
        }
        let dst = &mut out[y * dw * 4..(y + 1) * dw * 4];
        for (d, a) in dst
            .as_chunks_mut::<4>()
            .0
            .iter_mut()
            .zip(acc.as_chunks::<4>().0.iter())
        {
            if opaque {
                d.copy_from_slice(&[to_u8(a[0]), to_u8(a[1]), to_u8(a[2]), 255]);
            } else if a[3] > 1e-3 {
                d.copy_from_slice(&[
                    to_u8(a[0] / a[3]),
                    to_u8(a[1] / a[3]),
                    to_u8(a[2] / a[3]),
                    to_u8(a[3]),
                ]);
            } else {
                d.copy_from_slice(&[0, 0, 0, 0]);
            }
        }
    }
    Image {
        width: dw,
        height: dh,
        data: out,
    }
}

/// Resizes to a target width, keeping the aspect ratio.
pub fn resize_to_width(img: &Image, dw: usize) -> Image {
    let dw = dw.max(1);
    let dh = ((img.height as f64 * dw as f64 / img.width as f64).round() as usize).max(1);
    resize(img, dw, dh)
}

/// Resizes so the longest side is at most `max_dim` (never upscales).
pub fn fit_within(img: &Image, max_dim: usize) -> Image {
    if img.max_dim() <= max_dim {
        return img.clone();
    }
    let s = max_dim as f64 / img.max_dim() as f64;
    resize(
        img,
        ((img.width as f64 * s).round() as usize).max(1),
        ((img.height as f64 * s).round() as usize).max(1),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::image::testutil::{gradient, noise};

    #[test]
    fn same_size_is_identity() {
        let src = noise(13, 9, 2);
        assert_eq!(resize(&src, 13, 9), src);
    }

    #[test]
    fn constant_image_stays_constant_up_and_down() {
        let src = Image::filled(20, 12, [10, 120, 250, 255]);
        for (w, h) in [(7, 5), (40, 31), (1, 1)] {
            let out = resize(&src, w, h);
            assert_eq!((out.width, out.height), (w, h));
            assert!(
                out.data.chunks(4).all(|p| p == [10, 120, 250, 255]),
                "{w}x{h}"
            );
        }
    }

    #[test]
    fn downscaling_checkerboard_gives_mid_grey() {
        let mut img = Image::filled(32, 32, [0, 0, 0, 255]);
        for y in 0..32 {
            for x in 0..32 {
                if (x + y) % 2 == 0 {
                    let i = (y * 32 + x) * 4;
                    img.data[i..i + 3].copy_from_slice(&[255, 255, 255]);
                }
            }
        }
        let out = resize(&img, 8, 8);
        let v = out.px(4, 4)[0] as i32;
        assert!((v - 128).abs() <= 6, "centre {v}");
    }

    #[test]
    fn gradient_survives_downscale() {
        let src = gradient(100, 100);
        let out = resize(&src, 50, 50);
        // R ramps with x: output pixel 25 samples source ~51 -> ~130.
        let v = out.px(25, 25)[0] as i32;
        assert!((v - 130).abs() <= 4, "{v}");
        for x in 1..50 {
            assert!(out.px(x, 10)[0] >= out.px(x - 1, 10)[0].saturating_sub(1));
        }
    }

    #[test]
    fn alpha_is_preserved_for_constant_alpha() {
        let src = Image::filled(16, 16, [200, 100, 50, 128]);
        let out = resize(&src, 5, 9);
        assert!(
            out.data.chunks(4).all(|p| p == [200, 100, 50, 128]),
            "{:?}",
            &out.data[..4]
        );
    }

    #[test]
    fn transparent_pixels_do_not_bleed_colour() {
        // Left half opaque red, right half fully transparent black.
        let mut img = Image::filled(16, 4, [0, 0, 0, 0]);
        for y in 0..4 {
            for x in 0..8 {
                let i = (y * 16 + x) * 4;
                img.data[i..i + 4].copy_from_slice(&[255, 0, 0, 255]);
            }
        }
        let out = resize(&img, 8, 2);
        let edge = out.px(3, 0);
        assert!(edge[3] > 200 && edge[0] > 240, "{edge:?}");
        let far = out.px(7, 0);
        assert_eq!(far[3], 0);
    }

    #[test]
    fn extreme_noise_does_not_overflow_and_dims_are_exact() {
        let src = noise(97, 61, 5);
        for (w, h) in [(300, 200), (10, 7), (97, 1), (1, 61)] {
            let out = resize(&src, w, h);
            assert_eq!(out.data.len(), w * h * 4);
        }
    }

    #[test]
    fn helpers_keep_aspect() {
        let src = Image::filled(200, 100, [1, 2, 3, 255]);
        let a = resize_to_width(&src, 50);
        assert_eq!((a.width, a.height), (50, 25));
        let b = fit_within(&src, 100);
        assert_eq!((b.width, b.height), (100, 50));
        assert_eq!(fit_within(&src, 500), src);
    }
}
