use crate::{api::models::Chapter, media::chapters};
use serde_json::Value;
use sqlx::PgConnection;
use uuid::Uuid;

const WATCHED_SHARE: f64 = 0.9;
const CREDITS_EARLIEST_SHARE: f64 = 0.7;
const CREDITS_TITLES: [&str; 5] = ["credits", "abspann", "générique", "generique", "outro"];

fn credits(title: &str) -> bool {
    let title = title.to_lowercase();
    CREDITS_TITLES.iter().any(|word| title.contains(word))
}

fn watched_from(duration: f64, chapters: &[Chapter]) -> f64 {
    let fallback = duration * WATCHED_SHARE;
    chapters
        .iter()
        .filter(|chapter| chapter.start >= duration * CREDITS_EARLIEST_SHARE)
        .find(|chapter| chapter.title.as_deref().is_some_and(credits))
        .map_or(fallback, |chapter| chapter.start.min(fallback))
}

pub(super) fn finished(position: f64, duration: f64, probe: &Value) -> bool {
    duration > 0.
        && position >= watched_from(duration, &chapters::inspect(probe).unwrap_or_default())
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

    fn chapter(start: f64, title: &str) -> Chapter {
        Chapter {
            index: 0,
            title: Some(title.into()),
            start,
            end: start + 1.,
        }
    }

    #[test]
    fn titles_count_as_watched_once_the_last_tenth_is_reached() {
        assert_eq!(watched_from(6000., &[]), 5400.);
    }

    #[test]
    fn end_credits_chapters_count_as_watched_when_they_start() {
        assert_eq!(watched_from(6000., &[chapter(5100., "End Credits")]), 5100.);
        assert_eq!(watched_from(6000., &[chapter(5000., "Abspann")]), 5000.);
    }

    #[test]
    fn early_or_late_credit_chapters_do_not_move_the_finish() {
        assert_eq!(
            watched_from(6000., &[chapter(600., "Opening credits")]),
            5400.
        );
        assert_eq!(
            watched_from(6000., &[chapter(5900., "Post-credits scene")]),
            5400.
        );
        assert_eq!(watched_from(6000., &[chapter(5100., "Finale")]), 5400.);
    }
}
