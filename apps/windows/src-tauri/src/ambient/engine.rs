use super::{
    config::EngineConfig,
    mixer::Run,
    monitor::{Monitor, Stats},
    session::Session,
};
use std::{
    net::UdpSocket,
    sync::{Arc, Mutex},
    thread::{self, JoinHandle},
    time::{Duration, Instant},
};
use windows::Win32::System::Threading::{
    GetCurrentThread, SetThreadPriority, THREAD_PRIORITY_HIGHEST,
};

const IDLE: Duration = Duration::from_millis(250);
const PAINT: Duration = Duration::from_secs(30);
const UNAVAILABLE: &str = "Ambient light is unavailable.";

pub struct Paint {
    pub controller: String,
    pub runs: Vec<Run>,
    until: Instant,
}

#[derive(Default)]
struct Shared {
    config: Option<Arc<EngineConfig>>,
    paint: Option<Arc<Paint>>,
    stopped: bool,
}

pub struct Engine {
    shared: Arc<Mutex<Shared>>,
    monitor: Arc<Mutex<Monitor>>,
    worker: Option<JoinHandle<()>>,
}

impl Engine {
    pub fn new(window: isize) -> Self {
        let shared = Arc::new(Mutex::new(Shared::default()));
        let monitor = Arc::new(Mutex::new(Monitor::default()));
        let (orders, measured) = (shared.clone(), monitor.clone());
        let worker = thread::Builder::new()
            .name("ambient".into())
            .spawn(move || run(&orders, &measured, window))
            .expect("Ambient light thread could not start");
        Self {
            shared,
            monitor,
            worker: Some(worker),
        }
    }

    pub fn configure(&self, config: EngineConfig) -> Result<(), String> {
        self.order(|shared| shared.config = Some(Arc::new(config)))
    }

    pub fn paint(&self, controller: String, runs: Vec<Run>) -> Result<(), String> {
        self.order(|shared| {
            shared.paint = (!runs.is_empty()).then(|| {
                Arc::new(Paint {
                    controller,
                    runs,
                    until: Instant::now() + PAINT,
                })
            });
        })
    }

    pub fn stats(&self) -> Result<Stats, String> {
        Ok(self.monitor.lock().map_err(|_| UNAVAILABLE)?.stats())
    }

    fn order(&self, change: impl FnOnce(&mut Shared)) -> Result<(), String> {
        change(&mut *self.shared.lock().map_err(|_| UNAVAILABLE)?);
        if let Some(worker) = &self.worker {
            worker.thread().unpark();
        }
        Ok(())
    }
}

impl Drop for Engine {
    fn drop(&mut self) {
        if self.order(|shared| shared.stopped = true).is_err() {
            return;
        }
        if self
            .worker
            .take()
            .is_some_and(|worker| worker.join().is_err())
        {
            eprintln!("Ambient light thread stopped unexpectedly");
        }
    }
}

fn run(shared: &Mutex<Shared>, monitor: &Mutex<Monitor>, window: isize) {
    if let Err(error) = unsafe { SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_HIGHEST) } {
        eprintln!("Ambient light runs at normal priority: {error}");
    }
    let Ok(socket) = UdpSocket::bind("0.0.0.0:0") else {
        eprintln!("Ambient light socket could not open");
        return;
    };
    let mut session = Session::new(socket, window, monitor);
    loop {
        let (config, paint) = {
            let Ok(mut orders) = shared.lock() else {
                return;
            };
            if orders.stopped {
                return;
            }
            orders.paint = orders
                .paint
                .take()
                .filter(|paint| Instant::now() < paint.until);
            (orders.config.clone(), orders.paint.clone())
        };
        let rest = match config {
            Some(config) if !config.targets.is_empty() => {
                session.advance(&config, paint.as_deref())
            }
            _ => {
                session.clear();
                IDLE
            }
        };
        thread::park_timeout(rest);
    }
}
