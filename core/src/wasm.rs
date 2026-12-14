//! WebAssembly bindings. Kept thin: all logic lives in the plain-Rust modules.

use wasm_bindgen::prelude::*;

use crate::curves::Curves;
use crate::geometry::rotate_any;
use crate::histogram::histogram;
use crate::image::Image;
use crate::levels::auto_levels;
use crate::pipeline::{render, Params, PARAM_COUNT};
use crate::resize::fit_within;

/// A rendered image living in WASM memory.
#[wasm_bindgen]
pub struct Frame {
    img: Image,
}

#[wasm_bindgen]
impl Frame {
    #[wasm_bindgen(getter)]
    pub fn width(&self) -> u32 {
        self.img.width as u32
    }

    #[wasm_bindgen(getter)]
    pub fn height(&self) -> u32 {
        self.img.height as u32
    }

    /// Copies the RGBA pixels out to JavaScript.
    pub fn rgba(&self) -> Vec<u8> {
        self.img.data.clone()
    }

    /// Composites over white and drops transparency (for JPEG export).
    pub fn flatten_on_white(&mut self) {
        self.img.flatten_on_white();
    }

    /// 1024 bins: R, G, B, luma (256 each).
    pub fn histogram(&self) -> Vec<u32> {
        histogram(&self.img)
    }
}

/// Holds a source image and renders edits of it.
#[wasm_bindgen]
pub struct Engine {
    src: Image,
}

#[wasm_bindgen]
impl Engine {
    #[wasm_bindgen(constructor)]
    pub fn new(width: u32, height: u32, rgba: Vec<u8>) -> Result<Engine, JsError> {
        let src =
            Image::new(width as usize, height as usize, rgba).map_err(|e| JsError::new(&e))?;
        Ok(Engine { src })
    }

    #[wasm_bindgen(getter)]
    pub fn width(&self) -> u32 {
        self.src.width as u32
    }

    #[wasm_bindgen(getter)]
    pub fn height(&self) -> u32 {
        self.src.height as u32
    }

    /// A new engine holding a Lanczos-downscaled copy (long edge at most `max_dim`).
    pub fn proxy(&self, max_dim: u32) -> Engine {
        Engine {
            src: fit_within(&self.src, max_dim.max(1) as usize),
        }
    }

    /// Applies the edit described by `params` (see `Params::from_slice`) and `curves`.
    pub fn render(&self, params: &[f32], curves: &[f32]) -> Result<Frame, JsError> {
        let p = Params::from_slice(params).map_err(|e| JsError::new(&e))?;
        Ok(Frame {
            img: render(&self.src, &p, &Curves::from_slice(curves)),
        })
    }

    /// Computes automatic black/white points from the source image's luma histogram.
    ///
    /// Returns a two-element array `[black, white]` (each 0–255).
    #[wasm_bindgen(js_name = autoLevels)]
    pub fn auto_levels(&self, clip: f32) -> Vec<u8> {
        let (b, w) = auto_levels(&self.src, clip);
        vec![b, w]
    }
}

#[wasm_bindgen]
pub fn param_count() -> u32 {
    PARAM_COUNT as u32
}

/// Rotates an RGBA image clockwise by `degrees` around its centre, enlarging the
/// canvas so the entire rotated image fits. Pixels outside the source are filled
/// with transparent black `[0, 0, 0, 0]`.
///
/// Returns a `JsError` if `rgba` does not contain exactly `width * height * 4` bytes.
#[wasm_bindgen(js_name = rotateAny)]
pub fn rotate_any_rgba(
    width: u32,
    height: u32,
    rgba: Vec<u8>,
    degrees: f32,
) -> Result<Frame, JsError> {
    let img = Image::new(width as usize, height as usize, rgba).map_err(|e| JsError::new(&e))?;
    Ok(Frame {
        img: rotate_any(&img, degrees, [0, 0, 0, 0]),
    })
}
