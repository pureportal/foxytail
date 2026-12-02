use super::Coverage;
use crate::{
    error::{ApiError, ApiResult},
    metadata::providers::Patch,
};
use axum::http::StatusCode;
use serde::Deserialize;
use std::collections::HashSet;
use uuid::Uuid;

mod groups;

#[derive(Deserialize)]
struct Track {
    disc: i32,
    position: i32,
    recording_id: Uuid,
}

pub(super) async fn discover(
    connection: &mut sqlx::PgConnection,
    request: Uuid,
    source: &Patch,
    protected: bool,
) -> ApiResult<Option<Coverage>> {
    if source.provider != "musicbrainz" {
        return Ok(None);
    }
    if source.reference.entity == "release-group" {
        return groups::discover(connection, request, source).await;
    }
    if source.reference.entity != "release" {
        return Ok(None);
    }
    let Some(tracklist) = source
        .fields
        .get("tracklist")
        .filter(|value| value.is_array())
    else {
        return Ok(None);
    };
    let tracks: Vec<Track> = serde_json::from_value(tracklist.clone())
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "invalid_request_source"))?;
    if tracks.is_empty() {
        return Ok(None);
    }
    let release = Uuid::parse_str(&source.reference.id)
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "invalid_request_source"))?;
    let expected = tracks
        .iter()
        .map(|track| (track.disc, track.position))
        .collect::<HashSet<_>>();
    if expected.len() != tracks.len() {
        return Err(ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "invalid_request_source",
        ));
    }
    let discs = tracks.iter().map(|track| track.disc).collect::<Vec<_>>();
    let positions = tracks
        .iter()
        .map(|track| track.position)
        .collect::<Vec<_>>();
    let recordings = tracks
        .iter()
        .map(|track| track.recording_id)
        .collect::<Vec<_>>();
    let group = source.external_ids["musicbrainz:release-group"]["id"]
        .as_str()
        .map(Uuid::parse_str)
        .transpose()
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "invalid_request_source"))?;
    let rows:Vec<(Uuid,i32,i32)>=sqlx::query_as(r#"
        WITH wanted(disc,position,recording) AS (SELECT * FROM unnest($2::integer[],$3::integer[],$4::uuid[]))
        SELECT t.item_id,d.number,t.number FROM music_releases r JOIN music_release_groups g ON g.id=r.group_id JOIN music_tracks t ON t.release_id=r.id
        JOIN music_discs d ON d.id=t.disc_id JOIN music_recordings recording ON recording.id=t.recording_id
        JOIN wanted ON wanted.disc=d.number AND wanted.position=t.number
        JOIN items i ON i.id=t.item_id JOIN libraries l ON l.id=i.library_id
        WHERE r.external_id=$1 AND i.kind='music' AND l.available AND (NOT l.protected OR $6)
          AND ($5::uuid IS NULL OR g.external_id IS NULL OR g.external_id=$5)
          AND NOT recording.identity_review AND (recording.external_id IS NULL OR recording.external_id=wanted.recording)
          AND EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=i.id AND f.available)
        ORDER BY d.number,t.number,t.item_id FOR SHARE OF l
    "#).bind(release).bind(discs).bind(positions).bind(recordings).bind(group).bind(protected).fetch_all(connection).await?;
    let found = rows
        .iter()
        .map(|(_, disc, position)| (*disc, *position))
        .collect::<HashSet<_>>();
    Ok(Some(Coverage {
        complete: found == expected,
        items: rows.into_iter().map(|(item, _, _)| item).collect(),
        episodes: Vec::new(),
    }))
}
