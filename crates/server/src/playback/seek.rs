use super::{Decision, Source, cache};
use crate::{
    AppState, auth,
    error::{ApiError, ApiResult},
};
use axum::http::StatusCode;
use std::{path::Path, process::Stdio, time::Duration};

const KEYFRAME_SEARCH_SECONDS: [f64; 2] = [30., 300.];

pub(super) async fn start_position(
    state: &AppState,
    owner: &auth::Identity,
    source: &Source,
    plan: &Decision,
    requested: f64,
) -> ApiResult<f64> {
    if plan.mode == "direct" || requested < 1. {
        return Ok(0.);
    }
    let target = requested.min((plan.duration - 1.).max(0.));
    if target < 1. {
        return Ok(0.);
    }
    if let Some(start) = cache::prepared_start(state, owner, source, plan, target).await? {
        return Ok(start);
    }
    match plan.video_track {
        Some(track) if plan.mode != "video-transcode" => Ok(input_seek(
            previous_keyframe(state, source, track, target).await?,
        )),
        _ => Ok(input_seek(target)),
    }
}

fn input_seek(keyframe: f64) -> f64 {
    if keyframe <= 0.001 {
        return 0.;
    }
    ((keyframe * 1000.).round() - 1.) / 1000.
}

async fn previous_keyframe(
    state: &AppState,
    source: &Source,
    track: u32,
    target: f64,
) -> ApiResult<f64> {
    let path = crate::catalog::roots::resolve_library(&state.config, Path::new(&source.path))
        .await
        .map_err(|_| ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    let origin = source.probe["format"]["start_time"]
        .as_str()
        .and_then(|value| value.parse::<f64>().ok())
        .unwrap_or(0.);
    let unavailable = |_| ApiError(StatusCode::SERVICE_UNAVAILABLE, "media_preparing");
    for span in KEYFRAME_SEARCH_SECONDS {
        let from = (target - span).max(0.) + origin;
        let until = target + origin + 0.1;
        let output = tokio::time::timeout(
            Duration::from_secs(20),
            tokio::process::Command::new(&state.config.ffprobe)
                .kill_on_drop(true)
                .args(["-v", "error"])
                .args(crate::media::input::ARGUMENTS)
                .args(["-select_streams", &track.to_string()])
                .args(["-read_intervals", &format!("{from:.3}%{until:.3}")])
                .args(["-show_entries", "packet=pts_time,flags"])
                .args(["-of", "csv=p=0"])
                .arg(&path)
                .stdin(Stdio::null())
                .stderr(Stdio::null())
                .output(),
        )
        .await
        .map_err(|_| ApiError(StatusCode::SERVICE_UNAVAILABLE, "media_preparing"))?
        .map_err(unavailable)?;
        let keyframe = latest_keyframe(&String::from_utf8_lossy(&output.stdout), target + origin);
        if let Some(keyframe) = keyframe {
            return Ok((keyframe - origin).max(0.));
        }
    }
    Ok(0.)
}

fn latest_keyframe(packets: &str, target: f64) -> Option<f64> {
    packets
        .lines()
        .filter_map(|line| {
            let (time, flags) = line.trim().split_once(',')?;
            let time = time.parse::<f64>().ok()?;
            (flags.starts_with('K') && time <= target).then_some(time)
        })
        .max_by(f64::total_cmp)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keyframe_search_ignores_later_and_non_key_packets() {
        let packets = "10.000,K__\n12.500,___\n20.000,K__\n25.000,___\n40.000,K__\nN/A,K__\n";
        assert_eq!(latest_keyframe(packets, 30.), Some(20.));
        assert_eq!(latest_keyframe(packets, 5.), None);
    }

    #[test]
    fn input_seek_lands_just_before_the_keyframe() {
        for keyframe in [12.345, 12.3450004, 0.041708, 3599.999999, 1.0] {
            let seek = input_seek(keyframe);
            assert!(seek < keyframe, "{seek} >= {keyframe}");
            assert!(keyframe - seek <= 0.002, "{seek} drifts from {keyframe}");
        }
        assert_eq!(input_seek(0.), 0.);
    }
}
