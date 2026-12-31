use super::{
    bounds::ContentBounds,
    config::{EngineConfig, Target},
};
use std::{
    collections::VecDeque,
    sync::LazyLock,
    time::{Duration, Instant},
};

#[derive(Default)]
pub struct Frame {
    pub width: usize,
    pub height: usize,
    pub pixels: Vec<u32>,
}

#[derive(Clone, Copy)]
pub struct Run {
    pub start: usize,
    pub count: usize,
    pub color: u32,
}

const QUICK_CHANGE: f32 = 20.;
const SETTLED: f32 = 0.4;
const HOLD: f32 = 0.6;
const GAMMA: f32 = 2.2;
const LIGHT_STEPS: f32 = 16.;

fn linear(level: f32) -> f32 {
    255. * (level / 255.).powf(GAMMA)
}

fn encoded(light: f32) -> f32 {
    255. * (light / 255.).powf(GAMMA.recip())
}

static LINEAR: LazyLock<[f32; 256]> =
    LazyLock::new(|| std::array::from_fn(|level| linear(level as f32)));

static LIGHT: LazyLock<Vec<f32>> = LazyLock::new(|| {
    (0..=(255. * LIGHT_STEPS) as usize)
        .map(|step| linear(step as f32 / LIGHT_STEPS))
        .collect()
});

pub struct Mixer {
    goal: Vec<f32>,
    delayed: VecDeque<(Instant, Vec<f32>)>,
    smoothed: Vec<f32>,
    shown: Vec<u8>,
    output: Vec<u8>,
    channels: usize,
}

impl Mixer {
    pub fn new(target: &Target) -> Self {
        let channels = if target.rgbw { 4 } else { 3 };
        Self {
            goal: vec![0.; target.led_count() * 3],
            delayed: VecDeque::new(),
            smoothed: vec![0.; target.led_count() * 3],
            shown: vec![0; target.led_count() * 3],
            output: vec![0; target.led_count() * channels],
            channels,
        }
    }

    pub fn dark(&self) -> bool {
        self.delayed.is_empty()
            && self
                .smoothed
                .iter()
                .chain(&self.goal)
                .all(|value| *value < 0.5)
    }

    pub fn settled(&self) -> bool {
        self.delayed.is_empty()
            && self
                .smoothed
                .iter()
                .zip(&self.goal)
                .all(|(smoothed, goal)| (smoothed - goal).abs() < SETTLED)
    }

    pub fn held(&self) -> Option<Instant> {
        self.delayed.front().map(|(due, _)| *due)
    }

    pub fn level(&self) -> f32 {
        self.goal.iter().sum::<f32>() / self.goal.len().max(1) as f32
    }

    pub fn colors(&self) -> impl Iterator<Item = u8> + '_ {
        self.smoothed.iter().map(|level| level.round() as u8)
    }

    pub fn aim(
        &mut self,
        target: &Target,
        frame: Option<&Frame>,
        bounds: &ContentBounds,
        delay: Duration,
    ) {
        let colors = target
            .zones
            .as_chunks::<4>()
            .0
            .iter()
            .flat_map(|zone| match frame {
                Some(frame) if zone[2] > 0. => average(frame, zone, bounds),
                _ => [0.; 3],
            });
        if delay.is_zero() {
            self.delayed.clear();
            self.goal.clear();
            self.goal.extend(colors);
        } else {
            self.delayed
                .push_back((Instant::now() + delay, colors.collect()));
        }
    }

    pub fn step(&mut self, seconds: f32, config: &EngineConfig) -> &[u8] {
        let now = Instant::now();
        while self.delayed.front().is_some_and(|(due, _)| *due <= now) {
            if let Some((_, goal)) = self.delayed.pop_front() {
                self.goal = goal;
            }
        }
        for (smoothed, goal) in self
            .smoothed
            .as_chunks_mut::<3>()
            .0
            .iter_mut()
            .zip(self.goal.as_chunks::<3>().0)
        {
            if config.smoothing <= 0. {
                *smoothed = *goal;
                continue;
            }
            let change = (0..3)
                .map(|channel| (goal[channel] - smoothed[channel]).abs())
                .fold(0., f32::max);
            let follow =
                1. - (-seconds * (1. + (change / QUICK_CHANGE).powi(2)) / config.smoothing).exp();
            for channel in 0..3 {
                smoothed[channel] += (goal[channel] - smoothed[channel]) * follow;
            }
        }
        self.encode(config.brightness)
    }

    pub fn paint(&mut self, runs: &[Run]) -> &[u8] {
        if let Some((_, newest)) = self.delayed.pop_back() {
            self.goal = newest;
            self.delayed.clear();
        }
        self.smoothed.fill(0.);
        for run in runs {
            let end = (run.start + run.count).min(self.smoothed.len() / 3);
            for led in run.start..end {
                self.smoothed[led * 3] = (run.color >> 16 & 0xFF) as f32;
                self.smoothed[led * 3 + 1] = (run.color >> 8 & 0xFF) as f32;
                self.smoothed[led * 3 + 2] = (run.color & 0xFF) as f32;
            }
        }
        self.encode(1.)
    }

    fn encode(&mut self, brightness: f32) -> &[u8] {
        let light = &*LIGHT;
        for (led, color) in self.smoothed.as_chunks::<3>().0.iter().enumerate() {
            let mut scaled = color.map(|level| {
                let step = (level * LIGHT_STEPS).round() as usize;
                light[step.min(light.len() - 1)] * brightness
            });
            let slot = &mut self.output[led * self.channels..(led + 1) * self.channels];
            if self.channels == 4 {
                let white = scaled[0].min(scaled[1]).min(scaled[2]);
                scaled.iter_mut().for_each(|value| *value -= white);
                slot[3] = white.round().clamp(0., 255.) as u8;
            }
            for channel in 0..3 {
                let shown = &mut self.shown[led * 3 + channel];
                if (scaled[channel] - *shown as f32).abs() > HOLD {
                    *shown = scaled[channel].round().clamp(0., 255.) as u8;
                }
                slot[channel] = *shown;
            }
        }
        &self.output
    }
}

fn average(frame: &Frame, zone: &[f32; 4], bounds: &ContentBounds) -> [f32; 3] {
    let width = frame.width - bounds.left * 2;
    let height = frame.height - bounds.top * 2;
    let x0 = bounds.left + ((zone[0] * width as f32) as usize).min(width - 1);
    let y0 = bounds.top + ((zone[1] * height as f32) as usize).min(height - 1);
    let x1 = (bounds.left + ((zone[0] + zone[2]) * width as f32) as usize)
        .clamp(x0 + 1, bounds.left + width);
    let y1 = (bounds.top + ((zone[1] + zone[3]) * height as f32) as usize)
        .clamp(y0 + 1, bounds.top + height);
    let light = &*LINEAR;
    let mut sum = [0f32; 3];
    for y in y0..y1 {
        for &color in &frame.pixels[y * frame.width + x0..y * frame.width + x1] {
            sum[0] += light[(color >> 16 & 0xFF) as usize];
            sum[1] += light[(color >> 8 & 0xFF) as usize];
            sum[2] += light[(color & 0xFF) as usize];
        }
    }
    let area = ((x1 - x0) * (y1 - y0)) as f32;
    sum.map(|total| encoded(total / area))
}

#[cfg(test)]
mod tests;
