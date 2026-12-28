use std::f32::consts::PI;

pub(super) const SAMPLE_RATE: usize = 5_120;
pub(super) const FRAMES_PER_SECOND: f64 = SAMPLE_RATE as f64 / HOP as f64;
const HOP: usize = 512;
const WINDOW: usize = 4_096;
const BANDS: usize = 33;
const LOWEST_HZ: f32 = 300.;
const HIGHEST_HZ: f32 = 2_000.;
const SILENCE: f32 = 0.003;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct Frame {
    pub bits: u32,
    pub silent: bool,
}

pub(super) fn frames(samples: &[i16]) -> Vec<Frame> {
    let transform = Transform::new();
    let edges = band_edges();
    let mut previous = [0f32; BANDS];
    samples
        .windows(WINDOW)
        .step_by(HOP)
        .enumerate()
        .map(|(index, window)| {
            let energies = transform.band_energies(window, &edges);
            let bits = if index == 0 {
                0
            } else {
                sign_bits(&energies, &previous)
            };
            previous = energies;
            Frame {
                bits,
                silent: loudness(window) < SILENCE,
            }
        })
        .collect()
}

fn sign_bits(energies: &[f32; BANDS], previous: &[f32; BANDS]) -> u32 {
    (0..BANDS - 1).fold(0, |bits, band| {
        let slope = energies[band] - energies[band + 1];
        let previous_slope = previous[band] - previous[band + 1];
        bits << 1 | u32::from(slope > previous_slope)
    })
}

fn loudness(window: &[i16]) -> f32 {
    let energy: f32 = window
        .iter()
        .map(|sample| (f32::from(*sample) / 32_768.).powi(2))
        .sum();
    (energy / window.len() as f32).sqrt()
}

fn band_edges() -> [usize; BANDS + 1] {
    std::array::from_fn(|edge| {
        let hertz = LOWEST_HZ * (HIGHEST_HZ / LOWEST_HZ).powf(edge as f32 / BANDS as f32);
        (hertz * WINDOW as f32 / SAMPLE_RATE as f32).round() as usize
    })
}

struct Transform {
    taper: Vec<f32>,
    twiddles: Vec<(f32, f32)>,
}

impl Transform {
    fn new() -> Self {
        Self {
            taper: (0..WINDOW)
                .map(|index| 0.5 - 0.5 * (2. * PI * index as f32 / WINDOW as f32).cos())
                .collect(),
            twiddles: (0..WINDOW / 2)
                .map(|index| (-2. * PI * index as f32 / WINDOW as f32).sin_cos())
                .map(|(sine, cosine)| (cosine, sine))
                .collect(),
        }
    }

    fn band_energies(&self, window: &[i16], edges: &[usize; BANDS + 1]) -> [f32; BANDS] {
        let mut real = vec![0f32; WINDOW];
        let mut imaginary = vec![0f32; WINDOW];
        let shift = usize::BITS - WINDOW.trailing_zeros();
        for (index, sample) in window.iter().enumerate() {
            real[index.reverse_bits() >> shift] = f32::from(*sample) / 32_768. * self.taper[index];
        }
        let mut size = 2;
        while size <= WINDOW {
            let half = size / 2;
            let stride = WINDOW / size;
            for start in (0..WINDOW).step_by(size) {
                for offset in 0..half {
                    let (cosine, sine) = self.twiddles[offset * stride];
                    let (low, high) = (start + offset, start + offset + half);
                    let turned_real = real[high] * cosine - imaginary[high] * sine;
                    let turned_imaginary = real[high] * sine + imaginary[high] * cosine;
                    real[high] = real[low] - turned_real;
                    imaginary[high] = imaginary[low] - turned_imaginary;
                    real[low] += turned_real;
                    imaginary[low] += turned_imaginary;
                }
            }
            size *= 2;
        }
        std::array::from_fn(|band| {
            (edges[band]..edges[band + 1])
                .map(|bin| real[bin].powi(2) + imaginary[bin].powi(2))
                .sum()
        })
    }
}
