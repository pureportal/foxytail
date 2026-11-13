use uuid::Uuid;

const FAST_ATTEMPTS: i32 = 5;
const SLOW_BASE_SECONDS: f64 = 15.0 * 60.0;
const SLOW_LIMIT_SECONDS: f64 = 12.0 * 3600.0;

pub(super) const TERMINAL_KINDS: [&str; 4] = [
    "provider_operation",
    "download_submit",
    "automatic_acquire",
    "transcode",
];

pub(super) fn terminal_list() -> String {
    TERMINAL_KINDS
        .iter()
        .map(|kind| format!("'{kind}'"))
        .collect::<Vec<_>>()
        .join(",")
}

pub(super) fn gives_up(kind: &str, attempts: i32) -> bool {
    attempts >= FAST_ATTEMPTS && TERMINAL_KINDS.contains(&kind)
}

fn jitter(limit: u128) -> f64 {
    (Uuid::new_v4().as_u128() % limit) as f64
}

pub(super) fn delay_seconds(attempts: i32) -> f64 {
    if attempts < FAST_ATTEMPTS {
        return (2u64.pow(attempts.max(0) as u32) * 10).min(300) as f64 + jitter(11);
    }
    let slow = SLOW_BASE_SECONDS * 2f64.powi(attempts - FAST_ATTEMPTS);
    slow.min(SLOW_LIMIT_SECONDS) + jitter(61)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_terminal_kinds_give_up_after_the_fast_attempts() {
        assert!(!gives_up("download_submit", 4));
        assert!(gives_up("download_submit", 5));
        assert!(!gives_up("release_search", 10));
        assert!(!gives_up("acquisition_import", 9));
        assert_eq!(
            terminal_list(),
            "'provider_operation','download_submit','automatic_acquire','transcode'"
        );
    }

    #[test]
    fn retries_slow_down_after_the_fast_attempts_and_stay_bounded() {
        assert!((20.0..31.0).contains(&delay_seconds(1)));
        assert!((160.0..171.0).contains(&delay_seconds(4)));
        assert!((900.0..961.0).contains(&delay_seconds(5)));
        assert!((3600.0..3661.0).contains(&delay_seconds(7)));
        assert!((28_800.0..28_861.0).contains(&delay_seconds(10)));
        assert!(delay_seconds(30) <= 12.0 * 3600.0 + 60.0);
    }
}
