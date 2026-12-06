//! Native benchmark of the pipeline on a 24 MP (6000x4000) buffer.
//! Run: `cargo run --release --example bench -p kadr-core`
//! Every row includes one 96 MB copy of the source (the pipeline never mutates its input),
//! so subtract the "copy only" row to get the cost of the filter itself.

use kadr_core::color::{ColorParams, Mono};
use kadr_core::curves::{Curve, Curves};
use kadr_core::image::Image;
use kadr_core::pipeline::{render, Params};
use std::time::Instant;

fn synthetic(w: usize, h: usize) -> Image {
    let mut data = Vec::with_capacity(w * h * 4);
    let mut s = 0x1234_5678u32;
    for y in 0..h {
        for x in 0..w {
            s ^= s << 13;
            s ^= s >> 17;
            s ^= s << 5;
            let n = (s & 15) as usize;
            data.push(((x * 255 / w) + n).min(255) as u8);
            data.push(((y * 255 / h) + n).min(255) as u8);
            data.push((((x + y) * 255 / (w + h)) + n).min(255) as u8);
            data.push(255);
        }
    }
    Image::new(w, h, data).unwrap()
}

fn median_ms(src: &Image, p: &Params, c: &Curves, runs: usize) -> f64 {
    let mut t: Vec<f64> = (0..runs)
        .map(|_| {
            let t0 = Instant::now();
            let out = render(src, p, c);
            std::hint::black_box(&out);
            t0.elapsed().as_secs_f64() * 1000.0
        })
        .collect();
    t.sort_by(|a, b| a.total_cmp(b));
    t[t.len() / 2]
}

fn main() {
    let src = synthetic(6000, 4000);
    let none = Curves::default();
    let color = |c: ColorParams| Params {
        color: c,
        ..Default::default()
    };
    let cases: Vec<(&str, Params, Curves)> = vec![
        ("copy only (baseline)", Params::default(), none.clone()),
        (
            "exposure + contrast (LUT)",
            color(ColorParams {
                exposure: 0.5,
                contrast: 0.3,
                ..Default::default()
            }),
            none.clone(),
        ),
        (
            "saturation + temperature (LUT + matrix)",
            color(ColorParams {
                saturation: 0.4,
                temperature: 0.3,
                ..Default::default()
            }),
            none.clone(),
        ),
        (
            "sepia",
            color(ColorParams {
                mono: Mono::Sepia,
                ..Default::default()
            }),
            none.clone(),
        ),
        (
            "curves (master S-curve)",
            Params::default(),
            Curves {
                master: Curve::new(&[(0.0, 0.0), (0.25, 0.18), (0.75, 0.84), (1.0, 1.0)]),
                ..Default::default()
            },
        ),
        (
            "sharpen (unsharp mask, r=2 per-mille)",
            Params {
                sharpen_amount: 1.0,
                ..Default::default()
            },
            none.clone(),
        ),
        (
            "gaussian blur sigma=1.5 px (exact kernel)",
            Params {
                blur: 1.5 / 6000.0 * 1000.0,
                ..Default::default()
            },
            none.clone(),
        ),
        (
            "gaussian blur sigma=12 px (3x box)",
            Params {
                blur: 12.0 / 6000.0 * 1000.0,
                ..Default::default()
            },
            none.clone(),
        ),
        (
            "gaussian blur sigma=60 px (3x box)",
            Params {
                blur: 60.0 / 6000.0 * 1000.0,
                ..Default::default()
            },
            none.clone(),
        ),
        (
            "vignette",
            Params {
                vignette_amount: -0.6,
                ..Default::default()
            },
            none.clone(),
        ),
        (
            "rotate 90 + flip",
            Params {
                rotate: 1,
                flip_h: true,
                ..Default::default()
            },
            none.clone(),
        ),
        (
            "crop 50 %",
            Params {
                crop: [0.25, 0.25, 0.5, 0.5],
                ..Default::default()
            },
            none.clone(),
        ),
        (
            "Lanczos-3 resize 6000 -> 1800 px wide (preview proxy)",
            Params {
                resize_width: 1800,
                ..Default::default()
            },
            none.clone(),
        ),
        (
            "Lanczos-3 resize 6000 -> 3000 px wide",
            Params {
                resize_width: 3000,
                ..Default::default()
            },
            none.clone(),
        ),
        (
            "full stack at 24 MP (all of the above, no resize)",
            Params {
                rotate: 1,
                color: ColorParams {
                    exposure: 0.3,
                    contrast: 0.2,
                    saturation: 0.3,
                    temperature: 0.2,
                    ..Default::default()
                },
                sharpen_amount: 0.8,
                blur: 0.5,
                vignette_amount: -0.4,
                ..Default::default()
            },
            Curves {
                master: Curve::new(&[(0.0, 0.0), (0.5, 0.55), (1.0, 1.0)]),
                ..Default::default()
            },
        ),
    ];
    println!("| operation (6000x4000 RGBA) | median of 5 runs |");
    println!("|---|---|");
    for (name, p, c) in &cases {
        let _ = render(&src, p, c); // warm-up
        println!("| {name} | {:.0} ms |", median_ms(&src, p, c, 5));
    }
}
