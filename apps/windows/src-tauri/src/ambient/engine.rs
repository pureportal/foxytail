use super::{
    capture::Capture,
    config::EngineConfig,
    ddp::DdpOutput,
    mixer::{ContentBounds, Frame, Mixer},
    power::WledPower,
};
use std::{
    collections::HashMap,
    net::UdpSocket,
    sync::{Arc, Mutex},
    thread::{self, JoinHandle},
    time::{Duration, Instant},
};
use windows::Win32::{
    Foundation::{HWND, RECT},
    UI::WindowsAndMessaging::{GetWindowRect, IsIconic, IsWindowVisible},
};

const FRAME: Duration = Duration::from_millis(33);
const MAX_STEP: Duration = Duration::from_millis(100);
const IDLE: Duration = Duration::from_millis(250);
const KEEPALIVE: Duration = Duration::from_secs(1);
const REOPEN: Duration = Duration::from_secs(2);
const HIGHLIGHT: Duration = Duration::from_secs(30);
const RELEASE: Duration = Duration::from_secs(3);

pub struct Highlight {
    pub controller: String,
    pub start: usize,
    pub count: usize,
    pub until: Instant,
}

impl Highlight {
    pub fn new(controller: String, start: usize, count: usize) -> Option<Self> {
        (count > 0).then(|| Self {
            controller,
            start,
            count,
            until: Instant::now() + HIGHLIGHT,
        })
    }
}

#[derive(Default)]
pub struct Shared {
    pub config: Option<Arc<EngineConfig>>,
    pub highlight: Option<Highlight>,
    stopped: bool,
}

pub struct Engine {
    shared: Arc<Mutex<Shared>>,
    worker: Option<JoinHandle<()>>,
}

struct Window(isize);

impl Window {
    fn area(&self) -> Option<RECT> {
        let handle = HWND(self.0 as *mut _);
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

impl Engine {
    pub fn new(window: isize) -> Self {
        let shared = Arc::new(Mutex::new(Shared::default()));
        let state = shared.clone();
        let worker = thread::Builder::new()
            .name("ambient".into())
            .spawn(move || run(&state, &Window(window)))
            .expect("Ambient light thread could not start");
        Self {
            shared,
            worker: Some(worker),
        }
    }

    pub fn shared(&self) -> &Arc<Mutex<Shared>> {
        &self.shared
    }
}

impl Drop for Engine {
    fn drop(&mut self) {
        if let Ok(mut shared) = self.shared.lock() {
            shared.stopped = true;
        }
        if let Some(worker) = self.worker.take() {
            worker.thread().unpark();
            if worker.join().is_err() {
                eprintln!("Ambient light thread stopped unexpectedly");
            }
        }
    }
}

struct Output {
    host: String,
    rgbw: bool,
    zones: Vec<f32>,
    ddp: DdpOutput,
    mixer: Mixer,
    power: WledPower,
}

fn run(shared: &Mutex<Shared>, window: &Window) {
    let Ok(socket) = UdpSocket::bind("0.0.0.0:0") else {
        eprintln!("Ambient light socket could not open");
        return;
    };
    let mut current: Option<Arc<EngineConfig>> = None;
    let mut outputs: Vec<Output> = Vec::new();
    let mut capture: Option<Capture> = None;
    let mut reopen_at = Instant::now();
    let mut bounds = ContentBounds::default();
    let mut last_sent = Instant::now() - KEEPALIVE;
    let mut last_active = Instant::now() - RELEASE;
    let mut rendered_at = Instant::now();
    loop {
        let started = Instant::now();
        let (config, highlight) = {
            let Ok(mut state) = shared.lock() else { return };
            if state.stopped {
                return;
            }
            state.highlight = state.highlight.take().filter(|mark| started < mark.until);
            let highlight = state
                .highlight
                .as_ref()
                .map(|mark| (mark.controller.clone(), mark.start, mark.count));
            (state.config.clone(), highlight)
        };
        let Some(config) = config else {
            if current.take().is_some() {
                outputs.clear();
                capture = None;
            }
            thread::park_timeout(IDLE);
            continue;
        };
        if !current
            .as_ref()
            .is_some_and(|active| Arc::ptr_eq(active, &config))
        {
            let mut previous: HashMap<String, Output> = outputs
                .drain(..)
                .map(|output| (output.host.clone(), output))
                .collect();
            outputs = config
                .targets
                .iter()
                .map(|target| match previous.remove(&target.host) {
                    Some(kept) if kept.rgbw == target.rgbw && kept.zones == target.zones => kept,
                    Some(kept) => Output {
                        mixer: Mixer::new(target),
                        rgbw: target.rgbw,
                        zones: target.zones.clone(),
                        ..kept
                    },
                    None => Output {
                        host: target.host.clone(),
                        rgbw: target.rgbw,
                        zones: target.zones.clone(),
                        ddp: DdpOutput::new(target.host.clone()),
                        mixer: Mixer::new(target),
                        power: WledPower::new(target.host.clone()),
                    },
                })
                .collect();
            current = Some(config.clone());
        }
        let frame = if config.screen {
            grab(&mut capture, &mut reopen_at, None)
        } else {
            window
                .area()
                .and_then(|area| grab(&mut capture, &mut reopen_at, Some(area)))
        };
        if !config.black_bars {
            bounds.reset();
        } else if let Some(frame) = &frame {
            bounds.update(frame, Instant::now());
        }
        for (output, target) in outputs.iter_mut().zip(&config.targets) {
            output.mixer.aim(target, frame.as_ref(), &bounds);
        }
        let seconds = rendered_at.elapsed().min(MAX_STEP).as_secs_f32();
        rendered_at = Instant::now();
        let marked = highlight.is_some();
        let idle = frame.is_none() && !marked && outputs.iter().all(|output| output.mixer.dark());
        if !idle {
            last_active = Instant::now();
        }
        let released = idle && last_active.elapsed() >= RELEASE;
        let send = !released && (!idle || last_sent.elapsed() >= KEEPALIVE);
        for (output, target) in outputs.iter_mut().zip(&config.targets) {
            let colors = match &highlight {
                Some((controller, start, count)) if *controller == target.id => {
                    output.mixer.highlight(*start, *count)
                }
                _ => output.mixer.step(seconds, &config),
            };
            if released {
                output.power.release();
            } else if send {
                output.power.hold();
                output.ddp.send(&socket, colors, target.rgbw);
            }
        }
        if send {
            last_sent = Instant::now();
        }
        thread::park_timeout(if idle {
            IDLE
        } else {
            FRAME.saturating_sub(started.elapsed())
        });
    }
}

fn grab(
    capture: &mut Option<Capture>,
    reopen_at: &mut Instant,
    area: Option<RECT>,
) -> Option<Frame> {
    let point = area.map_or((0, 0), |area| {
        ((area.left + area.right) / 2, (area.top + area.bottom) / 2)
    });
    if capture.as_ref().is_some_and(|active| !active.covers(point)) {
        *capture = None;
    }
    if capture.is_none() && Instant::now() >= *reopen_at {
        *capture = Capture::open(point).ok();
        *reopen_at = Instant::now() + REOPEN;
    }
    let active = capture.as_mut()?;
    let area = area.unwrap_or(active.bounds);
    match active.frame(area) {
        Ok(frame) => frame.map(copy),
        Err(_) => {
            *capture = None;
            None
        }
    }
}

fn copy(frame: &Frame) -> Frame {
    Frame {
        width: frame.width,
        height: frame.height,
        pixels: frame.pixels.clone(),
    }
}
