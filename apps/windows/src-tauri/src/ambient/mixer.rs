use super::config::{EngineConfig, Target};

pub struct Frame {
    pub width: usize,
    pub height: usize,
    pub pixels: Vec<u32>,
}

const SAMPLES: usize = 16;
const DARK: u32 = 24;
const STABLE: std::time::Duration = std::time::Duration::from_secs(1);

#[derive(Default)]
pub struct ContentBounds {
    pub top: usize,
    pub left: usize,
    candidate: (usize, usize),
    since: Option<std::time::Instant>,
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

    pub fn update(&mut self, frame: &Frame, now: std::time::Instant) {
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
        self.top = self.top.min(rows);
        self.left = self.left.min(columns);
        if (rows, columns) != self.candidate || self.since.is_none() {
            self.candidate = (rows, columns);
            self.since = Some(now);
        } else if self.since.is_some_and(|since| now - since >= STABLE) {
            (self.top, self.left) = (rows, columns);
        }
    }
}

const SCENE_CHANGE: f32 = 48.;
const HOLD: f32 = 0.6;
const GAMMA: f32 = 2.2;

fn linear(level: f32) -> f32 {
    255. * (level / 255.).powf(GAMMA)
}

fn encoded(light: f32) -> f32 {
    255. * (light / 255.).powf(GAMMA.recip())
}

pub struct Mixer {
    goal: Vec<f32>,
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
            smoothed: vec![0.; target.led_count() * 3],
            shown: vec![0; target.led_count() * 3],
            output: vec![0; target.led_count() * channels],
            channels,
        }
    }

    pub fn dark(&self) -> bool {
        self.smoothed
            .iter()
            .chain(&self.goal)
            .all(|value| *value < 0.5)
    }

    pub fn aim(&mut self, target: &Target, frame: Option<&Frame>, bounds: &ContentBounds) {
        for (goal, zone) in self
            .goal
            .as_chunks_mut::<3>()
            .0
            .iter_mut()
            .zip(target.zones.as_chunks::<4>().0)
        {
            *goal = frame
                .filter(|_| zone[2] > 0.)
                .map(|frame| average(frame, zone, bounds))
                .unwrap_or([0.; 3]);
        }
    }

    pub fn step(&mut self, seconds: f32, config: &EngineConfig) -> &[u8] {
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
                1. - (-seconds * (1. + (change / SCENE_CHANGE).powi(2)) / config.smoothing).exp();
            for channel in 0..3 {
                smoothed[channel] += (goal[channel] - smoothed[channel]) * follow;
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
            let mut scaled = color.map(|level| linear(level) * brightness);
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

fn average(frame: &Frame, zone: &[f32], bounds: &ContentBounds) -> [f32; 3] {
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

static LINEAR: std::sync::LazyLock<[f32; 256]> =
    std::sync::LazyLock::new(|| std::array::from_fn(|level| linear(level as f32)));

#[cfg(test)]
mod tests {
    use super::{super::config::EngineConfig, *};

    const TICK: f32 = 1. / 30.;

    fn setup() -> (Target, EngineConfig) {
        let target = Target {
            id: "strip".into(),
            host: "strip".into(),
            rgbw: false,
            zones: vec![0., 0., 1., 1.],
        };
        let config = EngineConfig {
            screen: false,
            brightness: 1.,
            smoothing: 0.12,
            black_bars: false,
            targets: Vec::new(),
        };
        (target, config)
    }

    fn frame(level: u32) -> Frame {
        Frame {
            width: 1,
            height: 1,
            pixels: vec![level << 16 | level << 8 | level],
        }
    }

    fn settle(mixer: &mut Mixer, target: &Target, config: &EngineConfig, level: u32) {
        mixer.aim(target, Some(&frame(level)), &ContentBounds::default());
        for _ in 0..120 {
            mixer.step(TICK, config);
        }
    }

    #[test]
    fn small_changes_glide_without_steps() {
        let (target, config) = setup();
        let mut mixer = Mixer::new(&target);
        settle(&mut mixer, &target, &config, 100);
        mixer.aim(&target, Some(&frame(124)), &ContentBounds::default());
        let start = linear(100.).round() as i32;
        let end = linear(124.).round() as i32;
        let mut previous = start;
        let mut reached = None;
        for tick in 1..=30 {
            let shown = mixer.step(TICK, &config)[0] as i32;
            assert!(shown >= previous - 1 && shown - previous <= 6);
            if reached.is_none() && shown >= end - 2 {
                reached = Some(tick);
            }
            previous = shown;
        }
        assert!(reached.is_some_and(|tick| tick <= 9));
    }

    #[test]
    fn dark_content_stays_dark() {
        let (target, config) = setup();
        let mut mixer = Mixer::new(&target);
        settle(&mut mixer, &target, &config, 44);
        assert!(mixer.step(TICK, &config)[0] <= 6);
    }

    #[test]
    fn zones_mix_in_linear_light() {
        let (target, config) = setup();
        let mut mixer = Mixer::new(&target);
        let split = Frame {
            width: 2,
            height: 1,
            pixels: vec![0xFF_FF_FF, 0],
        };
        mixer.aim(&target, Some(&split), &ContentBounds::default());
        for _ in 0..120 {
            mixer.step(TICK, &config);
        }
        assert!((126..=129).contains(&mixer.step(TICK, &config)[0]));
    }

    #[test]
    fn scene_cuts_follow_quickly() {
        let (target, config) = setup();
        let mut mixer = Mixer::new(&target);
        settle(&mut mixer, &target, &config, 0);
        mixer.aim(&target, Some(&frame(255)), &ContentBounds::default());
        let shown: Vec<u8> = (0..3).map(|_| mixer.step(TICK, &config)[0]).collect();
        assert!(shown[2] >= 240);
    }

    #[test]
    fn static_images_hold_a_steady_level() {
        let (target, mut config) = setup();
        config.brightness = 0.1;
        let mut mixer = Mixer::new(&target);
        settle(&mut mixer, &target, &config, 104);
        let shown: Vec<u8> = (0..100).map(|_| mixer.step(TICK, &config)[0]).collect();
        assert!(shown.iter().all(|level| *level == shown[0]));
        assert!((shown[0] as f32 - linear(104.) * 0.1).abs() <= 0.6);
    }

    #[test]
    fn black_turns_the_light_off() {
        let (target, config) = setup();
        let mut mixer = Mixer::new(&target);
        settle(&mut mixer, &target, &config, 60);
        settle(&mut mixer, &target, &config, 0);
        assert_eq!(mixer.step(TICK, &config)[0], 0);
    }

    fn letterboxed(bars: usize, content: u32) -> Frame {
        let (width, height) = (64, 36);
        let pixels = (0..width * height)
            .map(|index| {
                let row = index / width;
                if row < bars || row >= height - bars {
                    0
                } else {
                    content
                }
            })
            .collect();
        Frame {
            width,
            height,
            pixels,
        }
    }

    #[test]
    fn bars_grow_only_after_holding_steady() {
        let start = std::time::Instant::now();
        let mut bounds = ContentBounds::default();
        bounds.update(&letterboxed(4, 0x80_80_80), start);
        bounds.update(
            &letterboxed(4, 0x80_80_80),
            start + std::time::Duration::from_millis(500),
        );
        assert_eq!(bounds.top, 0);
        bounds.update(
            &letterboxed(4, 0x80_80_80),
            start + std::time::Duration::from_millis(1000),
        );
        assert_eq!(bounds.top, 4);
    }

    #[test]
    fn content_inside_bars_is_used_at_once() {
        let start = std::time::Instant::now();
        let mut bounds = ContentBounds::default();
        bounds.update(&letterboxed(8, 0x80_80_80), start);
        bounds.update(
            &letterboxed(8, 0x80_80_80),
            start + std::time::Duration::from_secs(1),
        );
        assert_eq!(bounds.top, 8);
        bounds.update(
            &letterboxed(2, 0x80_80_80),
            start + std::time::Duration::from_millis(1033),
        );
        assert_eq!(bounds.top, 2);
    }
}
