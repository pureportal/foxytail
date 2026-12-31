use super::mixer::Frame;
use std::time::{Duration, Instant};

const SAMPLES: usize = 16;
const DARK: u32 = 24;
const STABLE: Duration = Duration::from_secs(1);

#[derive(Default)]
pub struct ContentBounds {
    pub top: usize,
    pub left: usize,
    candidate: (usize, usize),
    since: Option<Instant>,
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

    pub fn update(&mut self, frame: &Frame, now: Instant) {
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

#[cfg(test)]
mod tests {
    use super::*;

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
        let start = Instant::now();
        let mut bounds = ContentBounds::default();
        bounds.update(&letterboxed(4, 0x80_80_80), start);
        bounds.update(
            &letterboxed(4, 0x80_80_80),
            start + Duration::from_millis(500),
        );
        assert_eq!(bounds.top, 0);
        bounds.update(
            &letterboxed(4, 0x80_80_80),
            start + Duration::from_millis(1000),
        );
        assert_eq!(bounds.top, 4);
    }

    #[test]
    fn content_inside_bars_is_used_at_once() {
        let start = Instant::now();
        let mut bounds = ContentBounds::default();
        bounds.update(&letterboxed(8, 0x80_80_80), start);
        bounds.update(&letterboxed(8, 0x80_80_80), start + Duration::from_secs(1));
        assert_eq!(bounds.top, 8);
        bounds.update(
            &letterboxed(2, 0x80_80_80),
            start + Duration::from_millis(1033),
        );
        assert_eq!(bounds.top, 2);
    }
}
