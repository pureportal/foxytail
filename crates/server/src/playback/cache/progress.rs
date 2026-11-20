use crate::AppState;
use tokio::io::{AsyncBufReadExt, AsyncRead, BufReader};
use uuid::Uuid;

#[derive(Default, Debug, PartialEq)]
struct EncodeProgress {
    speed: Option<f32>,
    fps: Option<f32>,
    seconds: Option<f64>,
}

impl EncodeProgress {
    fn read(&mut self, line: &str) -> bool {
        let Some((key, value)) = line.trim().split_once('=') else {
            return false;
        };
        match key {
            "speed" => self.speed = value.trim_end_matches('x').trim().parse().ok(),
            "fps" => self.fps = value.parse().ok(),
            "out_time_us" => {
                self.seconds = value
                    .parse::<i64>()
                    .ok()
                    .filter(|micros| *micros >= 0)
                    .map(|micros| micros as f64 / 1_000_000.)
            }
            "progress" => return true,
            _ => {}
        }
        false
    }
}

pub(super) async fn follow(
    state: AppState,
    artifact: Uuid,
    generation: Uuid,
    output: impl AsyncRead + Unpin,
) {
    let mut lines = BufReader::new(output).lines();
    let mut progress = EncodeProgress::default();
    loop {
        let line = match lines.next_line().await {
            Ok(Some(line)) => line,
            Ok(None) => return,
            Err(error) => {
                tracing::warn!(artifact_id=%artifact, cause=%error, "Encoder progress unreadable");
                return;
            }
        };
        if !progress.read(&line) {
            continue;
        }
        if let Err(error) = sqlx::query("UPDATE playback_artifacts SET encode_speed=$3,encode_fps=$4,encoded_seconds=COALESCE($5,encoded_seconds),encode_progress_at=now() WHERE id=$1 AND generation=$2")
            .bind(artifact)
            .bind(generation)
            .bind(progress.speed)
            .bind(progress.fps)
            .bind(progress.seconds)
            .execute(&state.db)
            .await
        {
            tracing::warn!(artifact_id=%artifact, cause=%error, "Encoder progress not saved");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn progress_blocks_carry_speed_frame_rate_and_position() {
        let mut progress = EncodeProgress::default();
        for line in [
            "frame=240",
            "fps=47.9",
            "out_time_us=10010000",
            "speed=1.92x",
        ] {
            assert!(!progress.read(line));
        }
        assert!(progress.read("progress=continue"));
        assert_eq!(
            progress,
            EncodeProgress {
                speed: Some(1.92),
                fps: Some(47.9),
                seconds: Some(10.01),
            }
        );
        progress.read("speed=N/A");
        progress.read("out_time_us=N/A");
        assert_eq!(progress.speed, None);
        assert_eq!(progress.seconds, None);
    }
}
