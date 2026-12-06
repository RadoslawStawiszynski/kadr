//! Basic RGBA8 image container shared by all filters.

/// An 8-bit RGBA image, row-major, straight (non-premultiplied) alpha.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Image {
    pub width: usize,
    pub height: usize,
    pub data: Vec<u8>,
}

impl Image {
    /// Creates an image, validating that `data` holds exactly `width * height * 4` bytes.
    pub fn new(width: usize, height: usize, data: Vec<u8>) -> Result<Self, String> {
        if width == 0 || height == 0 {
            return Err("image dimensions must be non-zero".into());
        }
        let expected = width
            .checked_mul(height)
            .and_then(|n| n.checked_mul(4))
            .ok_or_else(|| "image too large".to_string())?;
        if data.len() != expected {
            return Err(format!(
                "buffer length {} does not match {}x{} RGBA ({} bytes)",
                data.len(),
                width,
                height,
                expected
            ));
        }
        Ok(Self {
            width,
            height,
            data,
        })
    }

    /// Image filled with a single RGBA colour.
    pub fn filled(width: usize, height: usize, px: [u8; 4]) -> Self {
        let mut data = Vec::with_capacity(width * height * 4);
        for _ in 0..width * height {
            data.extend_from_slice(&px);
        }
        Self {
            width,
            height,
            data,
        }
    }

    /// Returns the pixel at (x, y).
    pub fn px(&self, x: usize, y: usize) -> [u8; 4] {
        let i = (y * self.width + x) * 4;
        [
            self.data[i],
            self.data[i + 1],
            self.data[i + 2],
            self.data[i + 3],
        ]
    }

    /// Composites over opaque white and makes the image fully opaque (used for JPEG export).
    pub fn flatten_on_white(&mut self) {
        for p in self.data.as_chunks_mut::<4>().0.iter_mut() {
            let a = p[3] as u32;
            if a == 255 {
                continue;
            }
            for c in &mut p[..3] {
                *c = ((*c as u32 * a + 255 * (255 - a) + 127) / 255) as u8;
            }
            p[3] = 255;
        }
    }

    /// Longest side in pixels.
    pub fn max_dim(&self) -> usize {
        self.width.max(self.height)
    }
}

/// Rec. 709 luma weights (applied to gamma-encoded values, i.e. "luma", not "luminance").
pub const LUMA: [f32; 3] = [0.2126, 0.7152, 0.0722];

#[cfg(test)]
pub mod testutil {
    use super::Image;

    /// Deterministic pseudo-random image (xorshift) with varied alpha.
    pub fn noise(width: usize, height: usize, seed: u32) -> Image {
        let mut s = seed.max(1);
        let mut data = Vec::with_capacity(width * height * 4);
        for _ in 0..width * height * 4 {
            s ^= s << 13;
            s ^= s >> 17;
            s ^= s << 5;
            data.push((s >> 8) as u8);
        }
        Image::new(width, height, data).unwrap()
    }

    /// Smooth gradient, useful for blur/sharpen checks.
    pub fn gradient(width: usize, height: usize) -> Image {
        let mut data = Vec::new();
        for y in 0..height {
            for x in 0..width {
                data.push((x * 255 / (width - 1).max(1)) as u8);
                data.push((y * 255 / (height - 1).max(1)) as u8);
                data.push(128);
                data.push(255);
            }
        }
        Image::new(width, height, data).unwrap()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn flatten_on_white_composites() {
        let mut img =
            Image::new(3, 1, vec![10, 20, 30, 255, 0, 0, 0, 0, 100, 100, 100, 128]).unwrap();
        img.flatten_on_white();
        assert_eq!(img.px(0, 0), [10, 20, 30, 255]);
        assert_eq!(img.px(1, 0), [255, 255, 255, 255]);
        assert_eq!(img.px(2, 0), [177, 177, 177, 255]);
    }

    #[test]
    fn rejects_bad_buffer() {
        assert!(Image::new(2, 2, vec![0; 15]).is_err());
        assert!(Image::new(0, 2, vec![]).is_err());
        assert!(Image::new(2, 2, vec![0; 16]).is_ok());
    }
}
