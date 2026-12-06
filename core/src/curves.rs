//! Tone curves: monotone cubic Hermite interpolation (Fritsch-Carlson).

/// A curve defined by control points in the unit square.
#[derive(Clone, Debug, PartialEq)]
pub struct Curve {
    pts: Vec<(f32, f32)>,
}

impl Default for Curve {
    fn default() -> Self {
        Self::identity()
    }
}

impl Curve {
    pub fn identity() -> Self {
        Self {
            pts: vec![(0.0, 0.0), (1.0, 1.0)],
        }
    }

    /// Builds a curve from points; sorts by x, clamps to 0..1 and drops points that
    /// share an x with a previous one. Fewer than two points yields the identity.
    pub fn new(points: &[(f32, f32)]) -> Self {
        let mut pts: Vec<(f32, f32)> = points
            .iter()
            .filter(|(x, y)| x.is_finite() && y.is_finite())
            .map(|&(x, y)| (x.clamp(0.0, 1.0), y.clamp(0.0, 1.0)))
            .collect();
        pts.sort_by(|a, b| a.0.total_cmp(&b.0));
        pts.dedup_by(|b, a| (b.0 - a.0).abs() < 1e-4);
        if pts.len() < 2 {
            return Self::identity();
        }
        Self { pts }
    }

    /// Evaluates the curve at `x` in 0..1.
    pub fn eval(&self, x: f32, tangents: &[f32]) -> f32 {
        let p = &self.pts;
        let n = p.len();
        if x <= p[0].0 {
            return p[0].1;
        }
        if x >= p[n - 1].0 {
            return p[n - 1].1;
        }
        let i = p.partition_point(|q| q.0 <= x) - 1;
        let h = p[i + 1].0 - p[i].0;
        let t = (x - p[i].0) / h;
        let (t2, t3) = (t * t, t * t * t);
        let h00 = 2.0 * t3 - 3.0 * t2 + 1.0;
        let h10 = t3 - 2.0 * t2 + t;
        let h01 = -2.0 * t3 + 3.0 * t2;
        let h11 = t3 - t2;
        (h00 * p[i].1 + h10 * h * tangents[i] + h01 * p[i + 1].1 + h11 * h * tangents[i + 1])
            .clamp(0.0, 1.0)
    }

    /// Fritsch-Carlson tangents guaranteeing monotonicity between points.
    fn tangents(&self) -> Vec<f32> {
        let p = &self.pts;
        let n = p.len();
        let delta: Vec<f32> = (0..n - 1)
            .map(|i| (p[i + 1].1 - p[i].1) / (p[i + 1].0 - p[i].0))
            .collect();
        let mut m = vec![0.0f32; n];
        m[0] = delta[0];
        m[n - 1] = delta[n - 2];
        for i in 1..n - 1 {
            m[i] = if delta[i - 1] * delta[i] <= 0.0 {
                0.0
            } else {
                (delta[i - 1] + delta[i]) / 2.0
            };
        }
        for i in 0..n - 1 {
            if delta[i] == 0.0 {
                m[i] = 0.0;
                m[i + 1] = 0.0;
                continue;
            }
            let a = m[i] / delta[i];
            let b = m[i + 1] / delta[i];
            let s = a * a + b * b;
            if s > 9.0 {
                let tau = 3.0 / s.sqrt();
                m[i] = tau * a * delta[i];
                m[i + 1] = tau * b * delta[i];
            }
        }
        m
    }

    /// Samples the curve into a 256-entry table of values in 0..1.
    pub fn to_table(&self) -> [f32; 256] {
        let m = self.tangents();
        let mut t = [0.0f32; 256];
        for (i, v) in t.iter_mut().enumerate() {
            *v = self.eval(i as f32 / 255.0, &m);
        }
        t
    }
}

/// Master + per-channel curves.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Curves {
    pub master: Curve,
    pub r: Curve,
    pub g: Curve,
    pub b: Curve,
}

impl Curves {
    /// Parses `[n, x0, y0, ..., n, x0, y0, ...]` for master, R, G, B in that order.
    /// Malformed input degrades to identity curves rather than failing.
    pub fn from_slice(s: &[f32]) -> Self {
        let mut out = Self::default();
        let mut pos = 0usize;
        for slot in 0..4 {
            let Some(&n) = s.get(pos) else { break };
            let n = if n.is_finite() && n >= 0.0 {
                n as usize
            } else {
                0
            };
            let end = pos + 1 + n * 2;
            if end > s.len() {
                break;
            }
            let pts: Vec<(f32, f32)> = s[pos + 1..end]
                .as_chunks::<2>()
                .0
                .iter()
                .map(|c| (c[0], c[1]))
                .collect();
            let curve = Curve::new(&pts);
            match slot {
                0 => out.master = curve,
                1 => out.r = curve,
                2 => out.g = curve,
                _ => out.b = curve,
            }
            pos = end;
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn identity_table_is_linear() {
        let t = Curve::identity().to_table();
        for (i, v) in t.iter().enumerate() {
            assert!((v - i as f32 / 255.0).abs() < 1e-5, "i={i} v={v}");
        }
    }

    #[test]
    fn passes_through_control_points() {
        let c = Curve::new(&[(0.0, 0.0), (0.25, 0.15), (0.75, 0.9), (1.0, 1.0)]);
        let m = c.tangents();
        assert!((c.eval(0.25, &m) - 0.15).abs() < 1e-5);
        assert!((c.eval(0.75, &m) - 0.9).abs() < 1e-5);
    }

    #[test]
    fn monotone_points_give_monotone_table() {
        let c = Curve::new(&[(0.0, 0.0), (0.1, 0.5), (0.5, 0.52), (0.9, 0.55), (1.0, 1.0)]);
        let t = c.to_table();
        for w in t.windows(2) {
            assert!(w[1] >= w[0] - 1e-6, "{} -> {}", w[0], w[1]);
        }
        assert!(t.iter().all(|v| (0.0..=1.0).contains(v)));
    }

    #[test]
    fn flat_outside_end_points() {
        let c = Curve::new(&[(0.2, 0.3), (0.8, 0.7)]);
        let t = c.to_table();
        assert!((t[0] - 0.3).abs() < 1e-6);
        assert!((t[255] - 0.7).abs() < 1e-6);
    }

    #[test]
    fn bad_input_falls_back_to_identity() {
        assert_eq!(Curve::new(&[(0.5, 0.5)]), Curve::identity());
        assert_eq!(
            Curve::new(&[(f32::NAN, 0.1), (0.3, f32::INFINITY)]),
            Curve::identity()
        );
        assert_eq!(Curves::from_slice(&[]), Curves::default());
        assert_eq!(Curves::from_slice(&[5.0, 0.0, 0.0]), Curves::default());
    }

    #[test]
    fn parses_flat_layout() {
        let c = Curves::from_slice(&[3.0, 0.0, 0.0, 0.5, 0.7, 1.0, 1.0, 2.0, 0.0, 0.0, 1.0, 1.0]);
        assert_eq!(c.master.pts.len(), 3);
        assert_eq!(c.r, Curve::identity());
    }
}
