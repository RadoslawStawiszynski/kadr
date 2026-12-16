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

/// Rotates the image clockwise by `degrees` around its centre, enlarging the canvas
/// so the entire rotated image fits (`ceil(|w·cos| + |h·sin|)` × `ceil(|w·sin| + |h·cos|)`).
/// Uses bilinear sampling; pixels outside the source are filled with `fill`.
/// If `degrees` is infinite/NaN or a multiple of 360 (tolerance 1e-4), returns a copy.
pub fn rotate_any(img: &Image, degrees: f32, fill: [u8; 4]) -> Image {
    if degrees.is_nan() || degrees.is_infinite() {
        return img.clone();
    }
    let m = degrees % 360.0;
    if m.abs() < 1e-4 || (360.0 - m.abs()).abs() < 1e-4 {
        return img.clone();
    }

    let rad = degrees.to_radians();
    let c = rad.cos();
    let s = rad.sin();
    // Snap to exact 0 to avoid floating-point drift at axis-aligned angles.
    let c = if c.abs() < 1e-6 { 0.0 } else { c };
    let s = if s.abs() < 1e-6 { 0.0 } else { s };
    let (w, h) = (img.width as f32, img.height as f32);

    let new_w = (w * c.abs() + h * s.abs()).ceil() as usize;
    let new_h = (w * s.abs() + h * c.abs()).ceil() as usize;

    let sw = (img.width as f32 - 1.0) / 2.0;
    let sh = (img.height as f32 - 1.0) / 2.0;
    let dw = (new_w as f32 - 1.0) / 2.0;
    let dh = (new_h as f32 - 1.0) / 2.0;

    let mut data = vec![0u8; new_w * new_h * 4];

    for py in 0..new_h {
        for px in 0..new_w {
            let ox = px as f32 - dw;
            let oy = py as f32 - dh;
            // Inverse (counter-clockwise) rotation to map back to source coords.
            let sx = ox * c + oy * s + sw;
            let sy = -ox * s + oy * c + sh;

            let x0 = sx.floor() as i32;
            let y0 = sy.floor() as i32;
            let fx = sx - x0 as f32;
            let fy = sy - y0 as f32;

            // Interpolate in premultiplied alpha, so a transparent `fill` does not
            // bleed its colour into the edge (no dark halo around the rotated image).
            let corners = [
                (sample_px(img, x0, y0, fill), (1.0 - fx) * (1.0 - fy)),
                (sample_px(img, x0 + 1, y0, fill), fx * (1.0 - fy)),
                (sample_px(img, x0, y0 + 1, fill), (1.0 - fx) * fy),
                (sample_px(img, x0 + 1, y0 + 1, fill), fx * fy),
            ];
            let mut acc = [0.0f32; 4];
            for (p, wgt) in corners {
                let a = p[3] as f32 / 255.0;
                for ch in 0..3 {
                    acc[ch] += p[ch] as f32 * a * wgt;
                }
                acc[3] += a * wgt;
            }
            let i = (py * new_w + px) * 4;
            if acc[3] > 0.0 {
                for ch in 0..3 {
                    data[i + ch] = (acc[ch] / acc[3] + 0.5).min(255.0) as u8;
                }
            } else {
                data[i..i + 3].copy_from_slice(&fill[..3]);
            }
            data[i + 3] = (acc[3] * 255.0 + 0.5).min(255.0) as u8;
        }
    }

    Image {
        width: new_w,
        height: new_h,
        data,
    }
}

/// Bilinear sample helper: returns the pixel at integer (x, y), or `fill` if out of bounds.
fn sample_px(img: &Image, x: i32, y: i32, fill: [u8; 4]) -> [u8; 4] {
    if x < 0 || y < 0 || x as usize >= img.width || y as usize >= img.height {
        fill
    } else {
        img.px(x as usize, y as usize)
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

    #[test]
    fn rotate_any_zero_is_identity() {
        let src = noise(20, 15, 42);
        let result = rotate_any(&src, 0.0, [0, 0, 0, 255]);
        assert_eq!(result, src);
    }

    #[test]
    fn rotate_any_dimensions() {
        let src = Image::filled(100, 50, [10, 20, 30, 255]);
        let r90 = rotate_any(&src, 90.0, [0, 0, 0, 255]);
        assert_eq!((r90.width, r90.height), (50, 100));
        let r45 = rotate_any(&src, 45.0, [0, 0, 0, 255]);
        assert_eq!((r45.width, r45.height), (107, 107));
    }

    #[test]
    fn rotate_any_90_matches_rotate90_in_center() {
        let src = noise(31, 21, 7);
        let r_any = rotate_any(&src, 90.0, [0, 0, 0, 255]);
        let r90 = rotate90(&src, 1);
        assert_eq!((r_any.width, r_any.height), (r90.width, r90.height));
        let cx = r90.width / 2;
        let cy = r90.height / 2;
        for dy in -2i32..=2 {
            for dx in -2i32..=2 {
                let x = (cx as i32 + dx) as usize;
                let y = (cy as i32 + dy) as usize;
                let a = r_any.px(x, y);
                let b = r90.px(x, y);
                // A fully transparent pixel has no meaningful colour after
                // premultiplied interpolation: compare only its alpha.
                let chans = if b[3] == 0 { 3..4 } else { 0..4 };
                for c in chans {
                    assert!(
                        (a[c] as i32 - b[c] as i32).abs() <= 1,
                        "pixel ({},{}) ch{}: {} vs {}",
                        x,
                        y,
                        c,
                        a[c],
                        b[c]
                    );
                }
            }
        }
    }

    #[test]
    fn rotate_any_transparent_fill_has_no_dark_halo() {
        let src = Image::filled(20, 20, [255, 255, 255, 255]);
        let r = rotate_any(&src, 30.0, [0, 0, 0, 0]);
        for p in r.data.chunks(4) {
            if p[3] > 0 {
                assert_eq!(&p[..3], &[255, 255, 255], "edge pixel {p:?}");
            }
        }
        assert!(r.data.chunks(4).any(|p| p[3] > 0 && p[3] < 255));
    }

    #[test]
    fn rotate_any_fills_corners() {
        let src = Image::filled(10, 10, [255, 0, 0, 255]);
        let fill = [0, 255, 0, 255];
        let r = rotate_any(&src, 45.0, fill);
        assert_eq!(r.px(0, 0), fill);
        assert_eq!(r.px(r.width - 1, 0), fill);
        assert_eq!(r.px(0, r.height - 1), fill);
        assert_eq!(r.px(r.width - 1, r.height - 1), fill);
    }
}
