//! Kadr core: own implementations of the image operations used by the editor.
//!
//! All modules work on [`image::Image`] (RGBA8) and are plain Rust, unit-tested natively.
//! `wasm` exposes them to JavaScript.

pub mod blur;
pub mod color;
pub mod curves;
pub mod geometry;
pub mod histogram;
pub mod image;
pub mod levels;
pub mod pipeline;
pub mod resize;
pub mod sharpen;
pub mod vignette;
pub mod wasm;
