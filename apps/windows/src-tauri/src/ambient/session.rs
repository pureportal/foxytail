use super::{
    bounds::ContentBounds,
    capture::{Capture, Update},
    config::EngineConfig,
    engine::Paint,
    monitor::{Monitor, Timing},
    output::Output,
};
use std::{
    collections::{HashMap, VecDeque},
    net::UdpSocket,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use windows::Win32::{
    Foundation::{HWND, RECT},
    UI::WindowsAndMessaging::{GetWindowRect, IsIconic, IsWindowVisible},
};

const PATIENCE: Duration = Duration::from_millis(100);
const IDLE: Duration = Duration::from_millis(250);
const REOPEN: Duration = Duration::from_secs(2);
const RELEASE: Duration = Duration::from_secs(3);

struct Picture {
    due: Instant,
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
    waiting: VecDeque<Picture>,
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
            waiting: VecDeque::new(),
            lit: false,
            last_active: now,
        }
    }

    pub fn clear(&mut self) {
        self.config = None;
        self.outputs.clear();
        self.capture = None;
        self.waiting.clear();
        self.lit = false;
    }

    pub fn advance(&mut self, config: &Arc<EngineConfig>, paint: Option<&Paint>) -> Duration {
        self.adopt(config);
        let looked = if !config.enabled || paint.is_some() {
            self.darken(config);
            false
        } else {
            self.look(config)
        };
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
        if looked {
            return Duration::ZERO;
        }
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
        for (index, (output, target)) in self.outputs.iter_mut().zip(&config.targets).enumerate() {
            if output.due > now {
                continue;
            }
            let runs = paint.map(|paint| {
                if paint.controller == target.id {
                    paint.runs.as_slice()
                } else {
                    &[]
                }
            });
            let sent = output.render(&self.socket, target, config, runs);
            if index == 0 {
                monitor.seen(output.mixer.level());
            }
            if sent {
                monitor.sent(&target.id, output.mixer.colors());
            }
        }
        let rendered = self.outputs.iter().map(|output| output.rendered_at).min();
        while let Some(picture) = self
            .waiting
            .pop_front_if(|picture| rendered.is_some_and(|rendered| rendered >= picture.due))
        {
            let handled = picture.acquired.elapsed().saturating_sub(config.delay);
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

    fn look(&mut self, config: &EngineConfig) -> bool {
        let area = if config.screen {
            None
        } else {
            match self.window_area() {
                Some(area) => Some(area),
                None => {
                    self.darken(config);
                    return false;
                }
            }
        };
        let point = area.map_or((0, 0), |area| {
            ((area.left + area.right) / 2, (area.top + area.bottom) / 2)
        });
        self.open(point);
        let wait = self.patience();
        let Some(capture) = &mut self.capture else {
            self.darken(config);
            return false;
        };
        match capture.update(area.unwrap_or(capture.bounds), wait) {
            Ok(Update::Fresh {
                acquired,
                age,
                missed,
            }) => {
                let capture = acquired.elapsed();
                let due = Instant::now() + config.delay;
                self.aim(config);
                self.waiting.retain(|picture| picture.due <= due);
                self.waiting.push_back(Picture {
                    due,
                    acquired,
                    age,
                    capture,
                    missed,
                });
                true
            }
            Ok(Update::Unchanged) => {
                if !self.lit {
                    self.aim(config);
                }
                true
            }
            Ok(Update::Outside) => {
                self.darken(config);
                false
            }
            Err(_) => {
                self.capture = None;
                false
            }
        }
    }

    fn patience(&self) -> Duration {
        if self.outputs.iter().all(Output::resting) {
            return PATIENCE;
        }
        let now = Instant::now();
        self.outputs
            .iter()
            .map(|output| output.due.saturating_duration_since(now))
            .min()
            .unwrap_or(PATIENCE)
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
            output.aim(target, Some(frame), &self.bounds, config.delay);
        }
        self.lit = true;
    }

    fn darken(&mut self, config: &EngineConfig) {
        if !std::mem::take(&mut self.lit) {
            return;
        }
        self.waiting.clear();
        for (output, target) in self.outputs.iter_mut().zip(&config.targets) {
            output.aim(target, None, &self.bounds, Duration::ZERO);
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
