use super::{
    bounds::ContentBounds,
    capture::{Capture, Update},
    config::EngineConfig,
    engine::Paint,
    monitor::{Monitor, Timing},
    output::Output,
};
use std::{
    collections::HashMap,
    net::UdpSocket,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use windows::Win32::{
    Foundation::{HWND, RECT},
    UI::WindowsAndMessaging::{GetWindowRect, IsIconic, IsWindowVisible},
};

const GLIDE: Duration = Duration::from_millis(4);
const PATIENCE: Duration = Duration::from_millis(100);
const IDLE: Duration = Duration::from_millis(250);
const REOPEN: Duration = Duration::from_secs(2);
const RELEASE: Duration = Duration::from_secs(3);

struct Picture {
    acquired: Instant,
    age: Duration,
    capture: Duration,
    missed: u32,
}

pub struct Session<'a> {
    socket: UdpSocket,
    window: isize,
    monitor: &'a Mutex<Monitor>,
    config: Option<Arc<EngineConfig>>,
    outputs: Vec<Output>,
    capture: Option<Capture>,
    reopen_at: Instant,
    bounds: ContentBounds,
    waiting: Option<Picture>,
    lit: bool,
    last_active: Instant,
}

impl<'a> Session<'a> {
    pub fn new(socket: UdpSocket, window: isize, monitor: &'a Mutex<Monitor>) -> Self {
        let now = Instant::now();
        Self {
            socket,
            window,
            monitor,
            config: None,
            outputs: Vec::new(),
            capture: None,
            reopen_at: now,
            bounds: ContentBounds::default(),
            waiting: None,
            lit: false,
            last_active: now,
        }
    }

    pub fn clear(&mut self) {
        self.config = None;
        self.outputs.clear();
        self.capture = None;
        self.waiting = None;
        self.lit = false;
    }

    pub fn advance(&mut self, config: &Arc<EngineConfig>, paint: Option<&Paint>) -> Duration {
        self.adopt(config);
        if !config.enabled || paint.is_some() {
            self.darken(config);
        } else if let Some(picture) = self.look(config) {
            self.waiting = Some(picture);
        }
        let dark = self.outputs.iter().all(|output| output.mixer.dark());
        let idle = !self.lit && paint.is_none() && dark;
        if !idle {
            self.last_active = Instant::now();
        } else if self.last_active.elapsed() >= RELEASE {
            self.outputs
                .iter_mut()
                .for_each(|output| output.power.release());
            return IDLE;
        }
        self.send(config, paint);
        if self.outputs.iter().all(Output::resting) && !self.lit {
            return PATIENCE;
        }
        let due = self.outputs.iter().map(|output| output.due).min();
        due.map_or(IDLE, |due| due.saturating_duration_since(Instant::now()))
    }

    fn send(&mut self, config: &EngineConfig, paint: Option<&Paint>) {
        let Ok(mut monitor) = self.monitor.lock() else {
            return;
        };
        let now = Instant::now();
        let mut held = false;
        for (output, target) in self.outputs.iter_mut().zip(&config.targets) {
            if output.due > now {
                held = true;
                continue;
            }
            let runs = paint.map(|paint| {
                if paint.controller == target.id {
                    paint.runs.as_slice()
                } else {
                    &[]
                }
            });
            if output.render(&self.socket, target, config, runs) {
                monitor.sent(&target.id, output.mixer.colors());
            }
        }
        if held {
            return;
        }
        if let Some(picture) = self.waiting.take() {
            let handled = picture.acquired.elapsed();
            monitor.timed(Timing {
                capture: picture.capture,
                colors: handled.saturating_sub(picture.capture),
                total: picture.age + handled,
                missed: picture.missed,
            });
        }
    }

    fn adopt(&mut self, config: &Arc<EngineConfig>) {
        if self
            .config
            .as_ref()
            .is_some_and(|active| Arc::ptr_eq(active, config))
        {
            return;
        }
        let known = self.config.replace(config.clone());
        let mut previous: HashMap<&str, (bool, &[f32], Output)> = known
            .iter()
            .flat_map(|known| &known.targets)
            .zip(self.outputs.drain(..))
            .map(|(target, output)| {
                (
                    target.host.as_str(),
                    (target.rgbw, target.zones.as_slice(), output),
                )
            })
            .collect();
        self.outputs = config
            .targets
            .iter()
            .map(|target| match previous.remove(target.host.as_str()) {
                Some((rgbw, zones, output)) if rgbw == target.rgbw && zones == target.zones => {
                    output
                }
                Some((_, _, output)) => output.reshape(target),
                None => Output::new(target),
            })
            .collect();
        self.lit = false;
    }

    fn look(&mut self, config: &EngineConfig) -> Option<Picture> {
        let area = if config.screen {
            None
        } else {
            match self.window_area() {
                Some(area) => Some(area),
                None => {
                    self.darken(config);
                    return None;
                }
            }
        };
        let point = area.map_or((0, 0), |area| {
            ((area.left + area.right) / 2, (area.top + area.bottom) / 2)
        });
        self.open(point);
        let Some(capture) = &mut self.capture else {
            self.darken(config);
            return None;
        };
        let wait = if self.outputs.iter().all(Output::resting) {
            PATIENCE
        } else {
            GLIDE
        };
        match capture.update(area.unwrap_or(capture.bounds), wait) {
            Ok(Update::Fresh {
                acquired,
                age,
                missed,
            }) => {
                let capture = acquired.elapsed();
                self.aim(config);
                Some(Picture {
                    acquired,
                    age,
                    capture,
                    missed,
                })
            }
            Ok(Update::Unchanged) => {
                if !self.lit {
                    self.aim(config);
                }
                None
            }
            Ok(Update::Outside) => {
                self.darken(config);
                None
            }
            Err(_) => {
                self.capture = None;
                None
            }
        }
    }

    fn aim(&mut self, config: &EngineConfig) {
        let Some(frame) = self
            .capture
            .as_ref()
            .map(Capture::frame)
            .filter(|frame| !frame.pixels.is_empty())
        else {
            return;
        };
        if config.black_bars {
            self.bounds.update(frame, Instant::now());
        } else {
            self.bounds.reset();
        }
        for (output, target) in self.outputs.iter_mut().zip(&config.targets) {
            output
                .mixer
                .aim(target, Some(frame), &self.bounds, config.delay);
        }
        self.lit = true;
        if let (Some(output), Ok(mut monitor)) = (self.outputs.first(), self.monitor.lock()) {
            monitor.seen(output.mixer.level());
        }
    }

    fn darken(&mut self, config: &EngineConfig) {
        if !std::mem::take(&mut self.lit) {
            return;
        }
        for (output, target) in self.outputs.iter_mut().zip(&config.targets) {
            output.mixer.aim(target, None, &self.bounds, Duration::ZERO);
        }
    }

    fn open(&mut self, point: (i32, i32)) {
        if self
            .capture
            .as_ref()
            .is_some_and(|active| !active.covers(point))
        {
            self.capture = None;
        }
        if self.capture.is_none() && Instant::now() >= self.reopen_at {
            self.capture = Capture::open(point).ok();
            self.reopen_at = Instant::now() + REOPEN;
        }
    }

    fn window_area(&self) -> Option<RECT> {
        let handle = HWND(self.window as *mut _);
        let mut area = RECT::default();
        unsafe {
            if IsIconic(handle).as_bool() || !IsWindowVisible(handle).as_bool() {
                return None;
            }
            GetWindowRect(handle, &mut area).ok()?;
        }
        Some(area)
    }
}
