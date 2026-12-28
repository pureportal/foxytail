use crate::segments::{Segment, SegmentKind};
use sqlx::PgConnection;
use uuid::Uuid;

const WATCHED_SHARE: f64 = 0.9;
const CREDITS_EARLIEST_SHARE: f64 = 0.7;

fn watched_from(duration: f64, segments: &[Segment]) -> f64 {
    let fallback = duration * WATCHED_SHARE;
    segments
        .iter()
        .find(|segment| {
            segment.kind == SegmentKind::Credits
                && segment.start >= duration * CREDITS_EARLIEST_SHARE
        })
        .map_or(fallback, |segment| segment.start.min(fallback))
}

pub(super) fn finished(position: f64, duration: f64, segments: &[Segment]) -> bool {
    duration > 0. && position >= watched_from(duration, segments)
}

pub(super) async fn video_completed(
    connection: &mut PgConnection,
    item_id: Uuid,
    finished: bool,
) -> sqlx::Result<bool> {
    if !finished {
        return Ok(false);
    }
    sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM movie_items WHERE item_id=$1) OR EXISTS(SELECT 1 FROM tv_episode_items WHERE item_id=$1)")
        .bind(item_id)
        .fetch_one(connection)
        .await
}

pub(super) async fn mark_party_watched(
    connection: &mut PgConnection,
    session_id: Uuid,
    item_id: Uuid,
) -> sqlx::Result<()> {
    sqlx::query("INSERT INTO progress(profile_id,item_id,watched) SELECT p.id,$2,true FROM session_party sp JOIN profiles p ON p.account_id=sp.account_id WHERE sp.session_id=$1 ON CONFLICT(profile_id,item_id) DO UPDATE SET watched=true,position=0,revision=progress.revision+1,updated_at=now() WHERE NOT progress.watched")
        .bind(session_id)
        .bind(item_id)
        .execute(connection)
        .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn segment(kind: SegmentKind, start: f64) -> Segment {
        Segment {
            kind,
            start,
            end: start + 1.,
        }
    }

    #[test]
    fn titles_count_as_watched_once_the_last_tenth_is_reached() {
        assert_eq!(watched_from(6000., &[]), 5400.);
    }

    #[test]
    fn titles_count_as_watched_when_the_end_credits_start() {
        let credits = segment(SegmentKind::Credits, 5100.);
        assert_eq!(watched_from(6000., &[credits]), 5100.);
    }

    #[test]
    fn early_or_late_credits_and_other_parts_do_not_move_the_finish() {
        for (kind, start) in [
            (SegmentKind::Credits, 600.),
            (SegmentKind::Credits, 5900.),
            (SegmentKind::Intro, 5100.),
        ] {
            assert_eq!(watched_from(6000., &[segment(kind, start)]), 5400.);
        }
    }
}
