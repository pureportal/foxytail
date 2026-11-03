use super::{
    claims::FileClaims,
    identity::{IdentityIssue, Match},
};
use serde_json::Value;

pub(super) fn verify(manifest: &[Value], files: &[Match], confirmed: bool) -> anyhow::Result<()> {
    let mut releases = std::collections::HashSet::new();
    let mut discs = std::collections::BTreeMap::new();
    let mut disc_total = None;
    let mut unknown_positions = false;
    for file in files {
        let claims: FileClaims =
            serde_json::from_value(manifest[file.file_index]["claims"].clone())?;
        if let Some(id) = claims.external_ids["musicbrainz:release"]["id"].as_str() {
            releases.insert(id.to_owned());
        }
        let (Some((disc, total_discs)), Some((track, total_tracks))) = (
            crate::music::metadata::counted_position(claims.disc.as_deref()),
            crate::music::metadata::counted_position(claims.track.as_deref()),
        ) else {
            if confirmed {
                unknown_positions = true;
                continue;
            }
            return Err(anyhow::Error::new(IdentityIssue(
                "import_album_coverage_review",
            )));
        };
        if disc_total.is_some_and(|value| value != total_discs) {
            return Err(anyhow::Error::new(IdentityIssue("import_album_coverage")));
        }
        disc_total = Some(total_discs);
        let (total, positions) = discs
            .entry(disc)
            .or_insert_with(|| (total_tracks, std::collections::HashSet::new()));
        if *total != total_tracks || !positions.insert(track) {
            return Err(anyhow::Error::new(IdentityIssue("import_album_coverage")));
        }
    }
    if releases.len() > 1 {
        return Err(anyhow::Error::new(IdentityIssue("import_album_coverage")));
    }
    let minimum_tracks: u32 = discs.values().map(|(total, _)| *total).sum();
    if minimum_tracks > files.len() as u32
        || disc_total.is_some_and(|total| total > files.len() as u32)
    {
        return Err(anyhow::Error::new(IdentityIssue("import_album_coverage")));
    }
    if !unknown_positions
        && (disc_total != Some(discs.len() as u32)
            || discs
                .values()
                .any(|(total, positions)| *total != positions.len() as u32))
    {
        return Err(anyhow::Error::new(IdentityIssue("import_album_coverage")));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn verify_tracks(tracks: &[(&str, &str)], confirmed: bool) -> anyhow::Result<()> {
        let manifest: Vec<Value> = tracks.iter().map(|(disc, track)| json!({"claims": {"title":null,"external_ids":{},"season":null,"episodes":[],"absolute_episodes":[],"disc":disc,"track":track,"duration":1.0}})).collect();
        let files: Vec<Match> = (0..manifest.len())
            .map(|file_index| Match {
                file_index,
                episodes: Vec::new(),
                members: Vec::new(),
                reviewed: false,
            })
            .collect();
        verify(&manifest, &files, confirmed)
    }

    #[test]
    fn album_requires_complete_disc_and_track_coverage() {
        assert!(verify_tracks(&[("1/2", "1/2"), ("1/2", "2/2"), ("2/2", "1/1")], false).is_ok());
        for confirmed in [false, true] {
            assert!(verify_tracks(&[("1/1", "1/2")], confirmed).is_err());
            assert!(verify_tracks(&[("1/2", "1/1")], confirmed).is_err());
            assert!(verify_tracks(&[("1/1", "1/2"), ("1/1", "1/2")], confirmed).is_err());
            assert!(verify_tracks(&[("1/1", "1/2"), ("1/1", "2/3")], confirmed).is_err());
        }
    }

    #[test]
    fn unknown_album_positions_require_review_without_overriding_known_counts() {
        assert!(verify_tracks(&[("", "")], false).is_err());
        assert!(verify_tracks(&[("", "")], true).is_ok());
        assert!(verify_tracks(&[("1/1", "1/3"), ("", "")], true).is_err());
        assert!(verify_tracks(&[("1/1", "1/2"), ("", "")], true).is_ok());
    }
}
