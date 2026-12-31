use super::{
    config::{EngineConfig, Target},
    ddp::DdpOutput,
    mixer::{Mixer, Run},
    power::WledPower,
};
use std::{
    net::UdpSocket,
    time::{Duration, Instant},
};

const FASTEST: Duration = Duration::from_millis(12);
const LED_REFRESH: Duration = Duration::from_micros(35);
const KEEPALIVE: Duration = Duration::from_millis(500);
const MAX_STEP: Duration = Duration::from_millis(40);
const REPEATS: u32 = 3;

pub struct Output {
    pub mixer: Mixer,
    pub power: WledPower,
    pub due: Instant,
    ddp: DdpOutput,
    sent: Vec<u8>,
    sent_at: Instant,
    rendered_at: Instant,
    repeats: u32,
}

impl Output {
    pub fn new(target: &Target) -> Self {
        let now = Instant::now();
        Self {
            mixer: Mixer::new(target),
            power: WledPower::new(target.host.clone()),
            due: now,
            ddp: DdpOutput::new(target.host.clone()),
            sent: Vec::new(),
            sent_at: now,
            rendered_at: now,
            repeats: REPEATS,
        }
    }

    pub fn reshape(self, target: &Target) -> Self {
        Self {
            mixer: Mixer::new(target),
            sent: Vec::new(),
            ..self
        }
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
        self.due = now + interval(target.led_count());
        let colors = match paint {
            Some(runs) => self.mixer.paint(runs),
            None => self.mixer.step(elapsed.as_secs_f32(), config),
        };
        if colors == self.sent {
            if self.repeats == 0 && now - self.sent_at < KEEPALIVE {
                return false;
            }
            self.repeats = self.repeats.saturating_sub(1);
        } else {
            self.sent.clear();
            self.sent.extend_from_slice(colors);
            self.repeats = REPEATS;
        }
        self.power.hold();
        self.ddp.send(socket, &self.sent, target.rgbw);
        self.sent_at = now;
        true
    }

    pub fn resting(&self) -> bool {
        self.repeats == 0 && self.mixer.settled()
    }
}

fn interval(leds: usize) -> Duration {
    FASTEST.max(LED_REFRESH * leds as u32)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn long_strips_get_time_to_refresh() {
        assert_eq!(interval(60), FASTEST);
        assert_eq!(interval(1000), Duration::from_millis(35));
    }
}
