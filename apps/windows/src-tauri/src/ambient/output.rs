use super::{
    bounds::ContentBounds,
    config::{EngineConfig, Target},
    ddp::DdpOutput,
    mixer::{Frame, Mixer, Run},
    pace::SendPace,
    power::WledPower,
};
use std::{
    net::UdpSocket,
    time::{Duration, Instant},
};

const KEEPALIVE: Duration = Duration::from_millis(500);
const MAX_STEP: Duration = Duration::from_millis(40);
const REPEATS: u32 = 3;

pub struct Output {
    pub mixer: Mixer,
    pub power: WledPower,
    pub due: Instant,
    pub rendered_at: Instant,
    pace: SendPace,
    ddp: DdpOutput,
    sent: Vec<u8>,
    sent_at: Instant,
    repeats: u32,
}

impl Output {
    pub fn new(target: &Target) -> Self {
        let now = Instant::now();
        Self {
            mixer: Mixer::new(target),
            power: WledPower::new(target.host.clone()),
            due: now,
            rendered_at: now,
            pace: SendPace::new(target.led_count()),
            ddp: DdpOutput::new(target.host.clone()),
            sent: Vec::new(),
            sent_at: now,
            repeats: REPEATS,
        }
    }

    pub fn reshape(self, target: &Target) -> Self {
        Self {
            mixer: Mixer::new(target),
            pace: SendPace::new(target.led_count()),
            sent: Vec::new(),
            ..self
        }
    }

    pub fn aim(
        &mut self,
        target: &Target,
        frame: Option<&Frame>,
        bounds: &ContentBounds,
        delay: Duration,
    ) {
        self.mixer.aim(target, frame, bounds, delay);
        if frame.is_some() {
            self.pace.add_picture(Instant::now() + delay);
        }
        self.due = match self.mixer.held() {
            Some(held) => self.pace.next(self.rendered_at, Some(held)),
            None => self.pace.soonest(self.rendered_at),
        };
    }

    pub fn render(
        &mut self,
        socket: &UdpSocket,
        target: &Target,
        config: &EngineConfig,
        paint: Option<&[Run]>,
    ) -> bool {
        let now = Instant::now();
        let elapsed = (now - self.rendered_at).min(MAX_STEP);
        self.rendered_at = now;
        let colors = match paint {
            Some(runs) => self.mixer.paint(runs),
            None => self.mixer.step(elapsed.as_secs_f32(), config),
        };
        let changed = colors != self.sent;
        if changed {
            self.sent.clear();
            self.sent.extend_from_slice(colors);
        }
        self.due = self.pace.next(now, self.mixer.held());
        if !changed && self.repeats == 0 && now - self.sent_at < KEEPALIVE {
            return false;
        }
        self.repeats = if changed {
            REPEATS
        } else {
            self.repeats.saturating_sub(1)
        };
        self.power.hold();
        self.ddp.send(socket, &self.sent, target.rgbw);
        self.sent_at = now;
        true
    }

    pub fn resting(&self) -> bool {
        self.repeats == 0 && self.mixer.settled()
    }
}
