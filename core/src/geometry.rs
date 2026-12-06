//! Crop, rotate and flip. All operations are lossless pixel moves.

use crate::image::Image;

/// Mirrors the image left-right.
pub fn flip_h(img: &mut Image) {
    let w = img.width;
    for row in img.data.chunks_exact_mut(w * 4) {
        for x in 0..w / 2 {
            let (a, b) = (x * 4, (w - 1 - x) * 4);
            for c in 0..4 {
                row.swap(a + c, b + c);
            }
        }
    }
}

/// Mirrors the image top-bottom.
pub fn flip_v(img: &mut Image) {
    let stride = img.width * 4;
    let h = img.height;
    for y in 0..h / 2 {
        let (top, bottom) = img.data.split_at_mut((h - 1 - y) * stride);
        top[y * stride..(y + 1) * stride].swap_with_slice(&mut bottom[..stride]);
    }
}

/// Rotates clockwise by `quarters * 90` degrees.
pub fn rotate90(img: &Image, quarters: u8) -> Image {
    let (w, h) = (img.width, img.height);
    match quarters % 4 {
        0 => img.clone(),
        2 => {
            let mut out = img.clone();
            flip_h(&mut out);
            flip_v(&mut out);
            out
        }
        q => {
            let mut out = vec![0u8; w * h * 4];
            // New image is h wide, w tall.
            for y in 0..h {
                for x in 0..w {
                    let (nx, ny) = if q == 1 {
                        (h - 1 - y, x)
                    } else {
                        (y, w - 1 - x)
                    };
                    let s = (y * w + x) * 4;
                    let d = (ny * h + nx) * 4;
                    out[d..d + 4].copy_from_slice(&img.data[s..s + 4]);
                }
            }
            Image {
                width: h,
                height: w,
                data: out,
            }
        }
    }
}

/// Crops a pixel rectangle; the rectangle is clamped to the image and kept at least 1x1.
pub fn crop(img: &Image, x: usize, y: usize, w: usize, h: usize) -> Image {
    let x = x.min(img.width - 1);
    let y = y.min(img.height - 1);
    let w = w.clamp(1, img.width - x);
    let h = h.clamp(1, img.height - y);
    let mut data = Vec::with_capacity(w * h * 4);
    for row in y..y + h {
        let s = (row * img.width + x) * 4;
        data.extend_from_slice(&img.data[s..s + w * 4]);
    }
    Image {
        width: w,
        height: h,
        data,
    }
}

/// Crops with a normalised rectangle (0..1 of width/height).
pub fn crop_norm(img: &Image, rect: [f32; 4]) -> Image {
    let (iw, ih) = (img.width as f32, img.height as f32);
    let x0 = (rect[0].clamp(0.0, 1.0) * iw).round();
    let y0 = (rect[1].clamp(0.0, 1.0) * ih).round();
    let x1 = ((rect[0] + rect[2]).clamp(0.0, 1.0) * iw).round();
    let y1 = ((rect[1] + rect[3]).clamp(0.0, 1.0) * ih).round();
    crop(
        img,
        x0 as usize,
        y0 as usize,
        (x1 - x0).max(1.0) as usize,
        (y1 - y0).max(1.0) as usize,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::image::testutil::noise;

    /// 3x2 image where each pixel's R channel is its index.
    fn indexed() -> Image {
        let mut d = Vec::new();
        for i in 0..6u8 {
            d.extend_from_slice(&[i, 0, 0, 200 + i]);
        }
        Image::new(3, 2, d).unwrap()
    }

    fn reds(img: &Image) -> Vec<u8> {
        img.data.chunks(4).map(|p| p[0]).collect()
    }

    #[test]
    fn flips_known_result() {
        let mut a = indexed();
        flip_h(&mut a);
        assert_eq!(reds(&a), vec![2, 1, 0, 5, 4, 3]);
        let mut b = indexed();
        flip_v(&mut b);
        assert_eq!(reds(&b), vec![3, 4, 5, 0, 1, 2]);
    }

    #[test]
    fn flips_are_involutions_and_keep_alpha() {
        let src = noise(7, 5, 3);
        let mut a = src.clone();
        flip_h(&mut a);
        flip_h(&mut a);
        flip_v(&mut a);
        flip_v(&mut a);
        assert_eq!(a, src);
    }

    #[test]
    fn rotate_clockwise_known_result() {
        // 0 1 2      3 0
        // 3 4 5  ->  4 1
        //            5 2
        let r = rotate90(&indexed(), 1);
        assert_eq!((r.width, r.height), (2, 3));
        assert_eq!(reds(&r), vec![3, 0, 4, 1, 5, 2]);
        let l = rotate90(&indexed(), 3);
        assert_eq!(reds(&l), vec![2, 5, 1, 4, 0, 3]);
        let u = rotate90(&indexed(), 2);
        assert_eq!(reds(&u), vec![5, 4, 3, 2, 1, 0]);
    }

    #[test]
    fn four_rotations_are_identity() {
        let src = noise(9, 4, 11);
        let mut r = src.clone();
        for _ in 0..4 {
            r = rotate90(&r, 1);
        }
        assert_eq!(r, src);
        assert_eq!(rotate90(&src, 4), src);
    }

    #[test]
    fn crop_known_result_and_clamping() {
        let c = crop(&indexed(), 1, 0, 2, 2);
        assert_eq!(reds(&c), vec![1, 2, 4, 5]);
        let clamped = crop(&indexed(), 2, 1, 50, 50);
        assert_eq!((clamped.width, clamped.height), (1, 1));
        assert_eq!(clamped.px(0, 0), [5, 0, 0, 205]);
    }

    #[test]
    fn crop_norm_full_is_identity() {
        let src = noise(10, 6, 5);
        assert_eq!(crop_norm(&src, [0.0, 0.0, 1.0, 1.0]), src);
        let half = crop_norm(&src, [0.5, 0.0, 0.5, 1.0]);
        assert_eq!((half.width, half.height), (5, 6));
    }
}
