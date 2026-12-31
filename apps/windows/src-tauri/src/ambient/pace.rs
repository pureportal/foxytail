use std::time::{Duration, Instant};

const CONTROLLER_REFRESH: Duration = Duration::from_millis(16);
const LED_REFRESH: Duration = Duration::from_micros(35);
const SHORTEST: Duration = Duration::from_millis(4);
const GRACE: Duration = Duration::from_millis(4);
const SLOWEST: Duration = Duration::from_millis(100);
const FOLLOW: f32 = 0.2;

pub struct SendPace {
    glide: Duration,
    shortest: Duration,
    picture_due: Option<Instant>,
    period: Option<Duration>,
}

impl SendPace {
    pub fn new(leds: usize) -> Self {
        let refresh = LED_REFRESH * leds as u32;
        Self {
            glide: CONTROLLER_REFRESH.max(refresh),
            shortest: SHORTEST.max(refresh),
            picture_due: None,
            period: None,
        }
    }

    pub fn add_picture(&mut self, due: Instant) {
        let gap = self
            .picture_due
            .replace(due)
            .map(|previous| due.saturating_duration_since(previous))
            .filter(|gap| *gap <= SLOWEST);
        self.period = match (gap, self.period) {
            (Some(gap), Some(period)) => Some(period.mul_f32(1. - FOLLOW) + gap.mul_f32(FOLLOW)),
            (gap, _) => gap,
        };
    }

    pub fn soonest(&self, rendered: Instant) -> Instant {
        rendered + self.shortest
    }

    pub fn next(&self, rendered: Instant, held: Option<Instant>) -> Instant {
        let step = rendered + self.glide;
        let expected = self
            .picture_due
            .zip(self.period)
            .map(|(due, period)| due + period);
        match (held, expected) {
            (Some(picture), _) | (None, Some(picture)) if step + self.glide <= picture => step,
            (Some(held), _) => held.max(self.soonest(rendered)),
            (None, Some(expected)) => step.max(expected + GRACE),
            (None, None) => step,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const fn ms(milliseconds: u64) -> Duration {
        Duration::from_millis(milliseconds)
    }

    fn paced(period: Duration) -> (SendPace, Instant) {
        let mut pace = SendPace::new(150);
        let start = Instant::now();
        let last = start + period * 20;
        for picture in 0..=20 {
            pace.add_picture(start + period * picture);
        }
        (pace, last)
    }

    #[test]
    fn glides_keep_the_controllers_pace_without_pictures() {
        let now = Instant::now();
        assert_eq!(SendPace::new(60).next(now, None), now + ms(16));
        assert_eq!(SendPace::new(1000).next(now, None), now + ms(35));
    }

    #[test]
    fn the_controller_is_ready_when_the_next_picture_arrives() {
        let (pace, last) = paced(ms(17));
        let next = pace.next(last, None) - last;
        assert!(next > ms(20) && next < ms(22));
    }

    #[test]
    fn slow_video_glides_once_between_pictures() {
        let (pace, last) = paced(ms(42));
        assert_eq!(pace.next(last, None), last + ms(16));
        assert!(pace.next(last + ms(16), None) > last + ms(45));
    }

    #[test]
    fn glides_go_on_when_pictures_stop() {
        let (pace, last) = paced(ms(17));
        assert_eq!(pace.next(last + ms(22), None), last + ms(38));
    }

    #[test]
    fn held_pictures_are_sent_on_time() {
        let (pace, now) = paced(ms(17));
        assert_eq!(pace.next(now, Some(now + ms(9))), now + ms(9));
        assert_eq!(pace.next(now, Some(now + ms(40))), now + ms(16));
        assert_eq!(pace.next(now, Some(now)), pace.soonest(now));
    }
}
