//! RGB + luma histogram.

use crate::image::Image;

/// 4 x 256 bins laid out as `[R(256), G(256), B(256), luma(256)]`.
pub fn histogram(img: &Image) -> Vec<u32> {
    let mut h = vec![0u32; 1024];
    for p in img.data.as_chunks::<4>().0.iter() {
        h[p[0] as usize] += 1;
        h[256 + p[1] as usize] += 1;
        h[512 + p[2] as usize] += 1;
        let l = (54 * p[0] as u32 + 183 * p[1] as u32 + 19 * p[2] as u32) >> 8;
        h[768 + l as usize] += 1;
    }
    h
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::image::testutil::noise;

    #[test]
    fn counts_sum_to_pixel_count_per_channel() {
        let img = noise(37, 11, 3);
        let h = histogram(&img);
        for c in 0..4 {
            let s: u32 = h[c * 256..(c + 1) * 256].iter().sum();
            assert_eq!(s as usize, 37 * 11);
        }
    }

    #[test]
    fn known_pixels() {
        let img = Image::new(2, 1, vec![255, 0, 0, 255, 255, 255, 255, 255]).unwrap();
        let h = histogram(&img);
        assert_eq!(h[255], 2); // both pixels have R = 255
        assert_eq!(h[0], 0);
        assert_eq!(h[256], 1); // G = 0 once
        assert_eq!(h[256 + 255], 1);
        assert_eq!(h[768 + 255], 1);
        assert_eq!(h[768 + 53], 1);
    }
}
