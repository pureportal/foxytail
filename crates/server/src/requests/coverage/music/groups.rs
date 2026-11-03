use crate::{
    error::{ApiError, ApiResult},
    metadata::providers::Patch,
    music::metadata,
    requests::coverage::Coverage,
};
use axum::http::StatusCode;
use futures_util::TryStreamExt;
use serde_json::Value;
use std::collections::{BTreeMap, HashMap, HashSet};
use uuid::Uuid;

mod receipts;
#[cfg(test)]
mod tests;

#[derive(sqlx::FromRow)]
struct Track {
    release: Uuid,
    item: Uuid,
    recording: Option<Uuid>,
    disc: Option<i32>,
    position: Option<i32>,
    metadata: Value,
    external_ids: Value,
}

struct Disc {
    total: u32,
    tracks: HashSet<u32>,
}

#[derive(Default)]
struct Edition {
    items: Vec<Uuid>,
    disc_total: Option<u32>,
    discs: BTreeMap<u32, Disc>,
    recordings: HashMap<(i32, i32), Uuid>,
    conflict: bool,
}

impl Edition {
    fn include(&mut self, track: Track, group: Uuid) {
        let (release, release_review) = metadata::reference(
            &track.metadata,
            &track.external_ids,
            "musicbrainz_releaseid",
            "release",
        );
        let (claimed_group, group_review) = metadata::reference(
            &track.metadata,
            &track.external_ids,
            "musicbrainz_releasegroupid",
            "release-group",
        );
        if release_review
            || group_review
            || release != Some(track.release)
            || claimed_group.is_some_and(|value| value != group)
        {
            return;
        }
        self.items.push(track.item);
        if let (Some(disc), Some(position), Some(recording)) =
            (track.disc, track.position, track.recording)
            && self
                .recordings
                .insert((disc, position), recording)
                .is_some_and(|previous| previous != recording)
        {
            self.conflict = true;
        }
        let (Some((disc, discs)), Some((position, total))) = (
            metadata::counted_position(track.metadata["disc"].as_str()),
            metadata::counted_position(track.metadata["track"].as_str()),
        ) else {
            return;
        };
        if track.disc != Some(disc as i32) || track.position != Some(position as i32) {
            self.conflict = true;
            return;
        }
        if self.disc_total.is_some_and(|previous| previous != discs) {
            self.conflict = true;
        }
        self.disc_total = Some(discs);
        let coverage = self.discs.entry(disc).or_insert_with(|| Disc {
            total,
            tracks: HashSet::new(),
        });
        if coverage.total != total {
            self.conflict = true;
        }
        coverage.tracks.insert(position);
    }

    fn complete(&self) -> bool {
        !self.conflict
            && self.disc_total == Some(self.discs.len() as u32)
            && self
                .discs
                .values()
                .all(|disc| disc.total as usize == disc.tracks.len())
    }

    fn positions(&self) -> usize {
        self.discs.values().map(|disc| disc.tracks.len()).sum()
    }
}

pub(super) async fn discover(
    connection: &mut sqlx::PgConnection,
    request: Uuid,
    source: &Patch,
) -> ApiResult<Option<Coverage>> {
    let group = Uuid::parse_str(&source.reference.id)
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "invalid_request_source"))?;
    let imported = receipts::discover(connection, request, group).await?;
    if imported.complete {
        return Ok(Some(imported));
    }
    let mut rows = sqlx::query_as::<_,Track>(r#"
        SELECT r.external_id AS release,t.item_id AS item,recording.external_id AS recording,
               d.number AS disc,t.number AS position,i.metadata,i.external_ids
        FROM music_release_groups g JOIN music_releases r ON r.group_id=g.id AND r.library_id=g.library_id
        JOIN music_tracks t ON t.release_id=r.id JOIN music_discs d ON d.id=t.disc_id
        JOIN music_recordings recording ON recording.id=t.recording_id
        JOIN items i ON i.id=t.item_id JOIN libraries l ON l.id=i.library_id
        WHERE g.external_id=$1 AND r.external_id IS NOT NULL AND i.kind='music'
          AND l.available AND NOT l.protected AND NOT recording.identity_review
          AND EXISTS(SELECT 1 FROM media_files f WHERE f.item_id=i.id AND f.available)
        ORDER BY r.external_id,t.item_id FOR SHARE OF l
    "#).bind(group).fetch(connection);
    let mut release = None;
    let mut edition = Edition::default();
    let mut best = Edition::default();
    while let Some(track) = rows.try_next().await? {
        if release.is_some_and(|previous| previous != track.release) {
            if edition.complete() {
                return Ok(Some(Coverage {
                    items: edition.items,
                    episodes: Vec::new(),
                    complete: true,
                }));
            }
            if edition.positions() > best.positions() || best.items.is_empty() {
                best = edition;
            }
            edition = Edition::default();
        }
        release = Some(track.release);
        edition.include(track, group);
    }
    let complete = edition.complete();
    if complete || edition.positions() > best.positions() || best.items.is_empty() {
        best = edition;
    }
    let mut items = best.items;
    if !complete {
        items.extend(imported.items);
        items.sort_unstable();
        items.dedup();
    }
    Ok(Some(Coverage {
        items,
        episodes: Vec::new(),
        complete,
    }))
}
