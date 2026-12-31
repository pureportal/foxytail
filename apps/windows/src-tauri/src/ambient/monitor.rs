use serde::Serialize;
use std::{
    collections::{HashMap, VecDeque},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

const WINDOW: Duration = Duration::from_secs(1);
const HISTORY: usize = 90;
const BRIGHT: f32 = 150.;
const DARK: f32 = 70.;

pub struct Timing {
    pub capture: Duration,
    pub colors: Duration,
    pub total: Duration,
    pub missed: u32,
}

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
struct Flash {
    bright: bool,
    seen_at: f64,
    sent_at: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stats {
    captured: usize,
    sent: usize,
    missed: u32,
    capture_ms: f32,
    colors_ms: f32,
    latency_ms: f32,
    slowest_ms: f32,
    history: Vec<f32>,
    flash: Option<Flash>,
    strips: HashMap<String, Vec<u8>>,
}

#[derive(Default)]
pub struct Monitor {
    timings: VecDeque<(Instant, Timing)>,
    sent: VecDeque<Instant>,
    history: VecDeque<f32>,
    flash: Option<Flash>,
    pending: Option<(bool, f64)>,
    strips: HashMap<String, Vec<u8>>,
}

fn clock() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0., |elapsed| elapsed.as_secs_f64() * 1000.)
}

fn milliseconds(duration: Duration) -> f32 {
    duration.as_secs_f32() * 1000.
}

fn median(mut values: Vec<f32>) -> f32 {
    values.sort_by(f32::total_cmp);
    values.get(values.len() / 2).copied().unwrap_or_default()
}

impl Monitor {
    pub fn seen(&mut self, level: f32) {
        let bright = self.flash.is_some_and(|flash| flash.bright);
        if (!bright && level > BRIGHT) || (bright && level < DARK) {
            self.pending = Some((!bright, clock()));
        }
    }

    pub fn sent(&mut self, controller: &str, colors: impl Iterator<Item = u8>) {
        self.sent.push_back(Instant::now());
        let strip = self.strips.entry(controller.to_owned()).or_default();
        strip.clear();
        strip.extend(colors);
        if let Some((bright, seen_at)) = self.pending.take() {
            self.flash = Some(Flash {
                bright,
                seen_at,
                sent_at: clock(),
            });
        }
    }

    pub fn timed(&mut self, timing: Timing) {
        if self.history.len() == HISTORY {
            self.history.pop_front();
        }
        self.history.push_back(milliseconds(timing.total));
        self.timings.push_back((Instant::now(), timing));
        self.trim();
    }

    fn trim(&mut self) {
        let recent = |at: &Instant| at.elapsed() < WINDOW;
        while self.timings.front().is_some_and(|(at, _)| !recent(at)) {
            self.timings.pop_front();
        }
        while self.sent.front().is_some_and(|at| !recent(at)) {
            self.sent.pop_front();
        }
    }

    pub fn stats(&mut self) -> Stats {
        self.trim();
        let of = |pick: fn(&Timing) -> Duration| {
            self.timings
                .iter()
                .map(|(_, timing)| milliseconds(pick(timing)))
                .collect::<Vec<_>>()
        };
        let totals = of(|timing| timing.total);
        Stats {
            captured: self.timings.len(),
            sent: self.sent.len(),
            missed: self.timings.iter().map(|(_, timing)| timing.missed).sum(),
            capture_ms: median(of(|timing| timing.capture)),
            colors_ms: median(of(|timing| timing.colors)),
            slowest_ms: totals.iter().copied().fold(0., f32::max),
            latency_ms: median(totals),
            history: self.history.iter().copied().collect(),
            flash: self.flash,
            strips: self.strips.clone(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn timing(total: u64) -> Timing {
        Timing {
            capture: Duration::from_millis(2),
            colors: Duration::from_millis(1),
            total: Duration::from_millis(total),
            missed: 1,
        }
    }

    #[test]
    fn stats_cover_the_last_second() {
        let mut monitor = Monitor::default();
        for total in [4, 6, 20] {
            monitor.timed(timing(total));
            monitor.sent("strip", [1, 2, 3].into_iter());
        }
        let stats = monitor.stats();
        assert_eq!((stats.captured, stats.sent, stats.missed), (3, 3, 3));
        assert_eq!(stats.latency_ms.round(), 6.);
        assert_eq!(stats.slowest_ms.round(), 20.);
        assert_eq!(stats.strips["strip"], [1, 2, 3]);
    }

    #[test]
    fn a_flash_is_reported_once_its_colors_are_sent() {
        let mut monitor = Monitor::default();
        monitor.seen(255.);
        assert!(monitor.stats().flash.is_none());
        monitor.sent("strip", std::iter::empty());
        let flash = monitor.stats().flash.unwrap();
        assert!(flash.bright && flash.sent_at >= flash.seen_at);
        monitor.seen(200.);
        monitor.sent("strip", std::iter::empty());
        assert_eq!(monitor.stats().flash.unwrap().seen_at, flash.seen_at);
    }
}
