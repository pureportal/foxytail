use super::config::{EngineConfig, Target};

pub struct Frame {
    pub width: usize,
    pub height: usize,
    pub pixels: Vec<u32>,
}

const SAMPLES: usize = 16;
const DARK: u32 = 24;
const STABLE_FRAMES: u32 = 15;

#[derive(Default)]
pub struct ContentBounds {
    pub top: usize,
    pub left: usize,
    candidate: (usize, usize),
    stable: u32,
}

fn luma(color: u32) -> u32 {
    ((color >> 16 & 0xFF) * 3 + (color >> 8 & 0xFF) * 6 + (color & 0xFF)) / 10
}

fn dark_lines(limit: usize, pixel: impl Fn(usize, usize) -> u32) -> usize {
    (0..limit)
        .find(|&line| (0..SAMPLES).any(|step| luma(pixel(line, step)) > DARK))
        .unwrap_or(limit)
}

impl ContentBounds {
    pub fn reset(&mut self) {
        *self = Self::default();
    }

    pub fn update(&mut self, frame: &Frame) {
        let (width, height) = (frame.width, frame.height);
        let rows = dark_lines(height / 3, |line, step| {
            frame.pixels[line * width + step * width / SAMPLES]
        });
        let columns = dark_lines(width / 3, |line, step| {
            frame.pixels[step * height / SAMPLES * width + line]
        });
        if rows == height / 3 && columns == width / 3 {
            return;
        }
        if (rows, columns) != self.candidate {
            self.candidate = (rows, columns);
            self.stable = 0;
            return;
        }
        self.stable += 1;
        if self.stable >= STABLE_FRAMES {
            (self.top, self.left) = (rows, columns);
        }
    }
}

pub struct Mixer {
    smoothed: Vec<f32>,
    output: Vec<u8>,
    channels: usize,
}

impl Mixer {
    pub fn new(target: &Target) -> Self {
        let channels = if target.rgbw { 4 } else { 3 };
        Self {
            smoothed: vec![0.; target.led_count() * 3],
            output: vec![0; target.led_count() * channels],
            channels,
        }
    }

    pub fn dark(&self) -> bool {
        self.smoothed.iter().all(|value| *value < 0.5)
    }

    pub fn mix(
        &mut self,
        target: &Target,
        frame: Option<&Frame>,
        bounds: &ContentBounds,
        config: &EngineConfig,
    ) -> &[u8] {
        let keep = config.smoothing;
        for (led, zone) in target.zones.as_chunks::<4>().0.iter().enumerate() {
            let color = frame
                .filter(|_| zone[2] > 0.)
                .map(|frame| average(frame, zone, bounds))
                .unwrap_or([0.; 3]);
            for (value, target) in self.smoothed[led * 3..led * 3 + 3].iter_mut().zip(color) {
                *value = *value * keep + target * (1. - keep);
            }
        }
        self.encode(config.brightness)
    }

    pub fn highlight(&mut self, start: usize, count: usize) -> &[u8] {
        self.smoothed.fill(0.);
        self.output.fill(0);
        let leds = self.smoothed.len() / 3;
        for led in start..(start + count).min(leds) {
            let color = if led == start {
                [255, 0, 0]
            } else if led == start + count - 1 {
                [0, 0, 255]
            } else {
                [90, 90, 90]
            };
            self.output[led * self.channels..led * self.channels + 3].copy_from_slice(&color);
        }
        &self.output
    }

    fn encode(&mut self, brightness: f32) -> &[u8] {
        for (led, color) in self.smoothed.as_chunks::<3>().0.iter().enumerate() {
            let mut scaled = [
                color[0] * brightness,
                color[1] * brightness,
                color[2] * brightness,
            ];
            let slot = &mut self.output[led * self.channels..(led + 1) * self.channels];
            if self.channels == 4 {
                let white = scaled[0].min(scaled[1]).min(scaled[2]);
                scaled.iter_mut().for_each(|value| *value -= white);
                slot[3] = white.clamp(0., 255.) as u8;
            }
            for channel in 0..3 {
                slot[channel] = scaled[channel].clamp(0., 255.) as u8;
            }
        }
        &self.output
    }
}

fn average(frame: &Frame, zone: &[f32], bounds: &ContentBounds) -> [f32; 3] {
    let width = frame.width - bounds.left * 2;
    let height = frame.height - bounds.top * 2;
    let x0 = bounds.left + ((zone[0] * width as f32) as usize).min(width - 1);
    let y0 = bounds.top + ((zone[1] * height as f32) as usize).min(height - 1);
    let x1 = (bounds.left + ((zone[0] + zone[2]) * width as f32) as usize)
        .clamp(x0 + 1, bounds.left + width);
    let y1 = (bounds.top + ((zone[1] + zone[3]) * height as f32) as usize)
        .clamp(y0 + 1, bounds.top + height);
    let mut sum = [0u32; 3];
    for y in y0..y1 {
        for &color in &frame.pixels[y * frame.width + x0..y * frame.width + x1] {
            sum[0] += color >> 16 & 0xFF;
            sum[1] += color >> 8 & 0xFF;
            sum[2] += color & 0xFF;
        }
    }
    let area = ((x1 - x0) * (y1 - y0)) as f32;
    [
        sum[0] as f32 / area,
        sum[1] as f32 / area,
        sum[2] as f32 / area,
    ]
}
