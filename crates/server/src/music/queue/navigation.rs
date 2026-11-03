use super::{MusicQueue, Navigation};
use crate::error::{ApiError, ApiResult};
use axum::http::StatusCode;
use rand::{Rng, seq::SliceRandom};
use uuid::Uuid;

pub(super) fn apply(
    queue: &mut MusicQueue,
    action: &Navigation,
    random: &mut impl Rng,
) -> ApiResult<Option<Uuid>> {
    match action {
        Navigation::Advance { direction, ended } => {
            if !matches!(direction, -1 | 1) || (*ended && *direction != 1) {
                return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_queue_action"));
            }
            if queue.items.is_empty() {
                return Ok(None);
            }
            let mut position = queue.position + direction;
            if *ended && queue.repeat_mode == "one" {
                position = queue.position;
            }
            if position < 0 || position as usize >= queue.items.len() {
                if queue.repeat_mode != "all" {
                    return Ok(None);
                }
                position = position.rem_euclid(queue.items.len() as i32);
            }
            queue.position = position;
        }
        Navigation::Select { position } => {
            if *position < 0 || *position as usize >= queue.items.len() {
                return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_queue_position"));
            }
            queue.position = *position;
        }
        Navigation::Repeat { mode } => {
            if !matches!(mode.as_str(), "off" | "all" | "one") {
                return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_queue_action"));
            }
            queue.repeat_mode = mode.clone();
        }
        Navigation::Shuffle { enabled } => {
            if *enabled && !queue.shuffle && queue.items.len() > 1 {
                let current = queue.items.remove(queue.position as usize);
                queue.items.shuffle(random);
                queue.items.insert(0, current);
                queue.position = 0;
            }
            queue.shuffle = *enabled;
        }
    }
    Ok(queue.items.get(queue.position as usize).copied())
}

#[cfg(test)]
mod tests {
    use super::*;
    use rand::{SeedableRng, rngs::StdRng};
    fn queue() -> MusicQueue {
        MusicQueue {
            revision: 0,
            items: (1..=3).map(Uuid::from_u128).collect(),
            position: 0,
            repeat_mode: "off".into(),
            shuffle: false,
            updated_at: None,
        }
    }
    #[test]
    fn repeat_and_manual_navigation_preserve_completion_semantics() {
        let mut queue = queue();
        let mut random = StdRng::seed_from_u64(1);
        assert_eq!(
            apply(
                &mut queue,
                &Navigation::Advance {
                    direction: 1,
                    ended: true
                },
                &mut random
            )
            .unwrap(),
            Some(Uuid::from_u128(2))
        );
        apply(
            &mut queue,
            &Navigation::Repeat { mode: "one".into() },
            &mut random,
        )
        .unwrap();
        assert_eq!(
            apply(
                &mut queue,
                &Navigation::Advance {
                    direction: 1,
                    ended: true
                },
                &mut random
            )
            .unwrap(),
            Some(Uuid::from_u128(2))
        );
        assert_eq!(
            apply(
                &mut queue,
                &Navigation::Advance {
                    direction: 1,
                    ended: false
                },
                &mut random
            )
            .unwrap(),
            Some(Uuid::from_u128(3))
        );
        apply(
            &mut queue,
            &Navigation::Repeat { mode: "off".into() },
            &mut random,
        )
        .unwrap();
        assert_eq!(
            apply(
                &mut queue,
                &Navigation::Advance {
                    direction: 1,
                    ended: true
                },
                &mut random
            )
            .unwrap(),
            None
        );
        apply(
            &mut queue,
            &Navigation::Repeat { mode: "all".into() },
            &mut random,
        )
        .unwrap();
        assert_eq!(
            apply(
                &mut queue,
                &Navigation::Advance {
                    direction: 1,
                    ended: true
                },
                &mut random
            )
            .unwrap(),
            Some(Uuid::from_u128(1))
        );
        assert_eq!(
            apply(
                &mut queue,
                &Navigation::Advance {
                    direction: -1,
                    ended: false
                },
                &mut random
            )
            .unwrap(),
            Some(Uuid::from_u128(3))
        );
    }
    #[test]
    fn shuffle_preserves_the_current_track_and_every_occurrence() {
        let mut queue = queue();
        queue.items.push(Uuid::from_u128(2));
        queue.position = 1;
        let mut random = StdRng::seed_from_u64(42);
        let before = queue.items.clone();
        apply(
            &mut queue,
            &Navigation::Shuffle { enabled: true },
            &mut random,
        )
        .unwrap();
        assert_eq!(queue.items[0], Uuid::from_u128(2));
        assert_eq!(queue.position, 0);
        let mut expected = before;
        expected.sort();
        let mut actual = queue.items.clone();
        actual.sort();
        assert_eq!(actual, expected);
        let before = queue.items.clone();
        apply(
            &mut queue,
            &Navigation::Shuffle { enabled: true },
            &mut random,
        )
        .unwrap();
        assert_eq!(queue.items, before);
    }
}
