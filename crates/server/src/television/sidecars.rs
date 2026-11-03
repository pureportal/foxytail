mod documents;
mod episodes;

use crate::{
    metadata::local,
    television::{
        filename,
        numbering::{self, EpisodeCoordinates},
    },
};
use anyhow::{Result, ensure};
pub(crate) use episodes::{EpisodeMetadata, validate as validate_metadata};
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    path::{Path, PathBuf},
};

#[derive(Clone)]
pub(crate) struct MetadataFile {
    pub path: PathBuf,
    pub fingerprint: String,
}

pub(crate) struct Inspection {
    pub patch: Option<Value>,
    pub files: Vec<MetadataFile>,
}

pub(crate) fn is_episode_sidecar(media: &Path, sidecar: &Path) -> bool {
    let (Some(media_stem), Some(sidecar_stem)) = (
        media.file_stem().and_then(|stem| stem.to_str()),
        sidecar.file_stem().and_then(|stem| stem.to_str()),
    ) else {
        return false;
    };
    media.parent() == sidecar.parent()
        && sidecar
            .extension()
            .and_then(|extension| extension.to_str())
            .is_some_and(|extension| extension.eq_ignore_ascii_case("nfo"))
        && sidecar_stem
            .to_ascii_lowercase()
            .strip_prefix(&format!("{}-", media_stem.to_ascii_lowercase()))
            .and_then(documents::episode_suffix)
            .is_some()
}

#[derive(Default)]
pub(crate) struct Cache {
    documents: documents::Documents,
}

fn merge_ids(target: &mut Value, source: &Value, episode_ids: bool) -> Result<()> {
    for (namespace, value) in source
        .as_object()
        .ok_or_else(|| anyhow::anyhow!("Invalid NFO identities"))?
    {
        let entity = value["entity"].as_str().unwrap_or("");
        ensure!(
            matches!(entity, "tv" | "anime" | "episode"),
            "Invalid television NFO identity"
        );
        if entity == "episode" && !episode_ids {
            continue;
        }
        if let Some(existing) = target.get(namespace) {
            ensure!(existing == value, "Conflicting NFO identity")
        }
        target[namespace] = value.clone();
    }
    Ok(())
}

fn refers_to(expected: &EpisodeCoordinates, supplied: &EpisodeCoordinates) -> bool {
    if let Some(number) = expected.number {
        supplied.season == expected.season
            && supplied.number == Some(number)
            && expected
                .absolute_number
                .zip(supplied.absolute_number)
                .is_none_or(|(a, b)| a == b)
    } else {
        expected.absolute_number.is_some() && expected.absolute_number == supplied.absolute_number
    }
}

impl Cache {
    pub(crate) async fn inspect(
        &mut self,
        root: &Path,
        media: &Path,
        kind: &str,
    ) -> Result<Inspection> {
        ensure!(
            matches!(kind, "series" | "anime"),
            "Television metadata requires a television library"
        );
        let adjacent = self.documents.adjacent(root, media).await?;
        let mut payload = json!({"fields":{},"external_ids":{}});
        let mut files = BTreeMap::new();
        let mut bytes = 0;
        if let Some((path, document)) = adjacent
            && !(document.root == "tvshow"
                && path
                    .file_name()
                    .and_then(|name| name.to_str())
                    .is_some_and(|name| name.eq_ignore_ascii_case("tvshow.nfo")))
        {
            ensure!(
                document.root == "episodedetails",
                "Episode NFO root required"
            );
            payload = document.payload;
            bytes += document.bytes;
            files.insert(path, document.fingerprint);
        }
        let declared = numbering::partial(&payload["fields"])?;
        let declared_members = if declared.episodes.is_empty() || declared.season.is_some() {
            declared.members()
        } else {
            Vec::new()
        };
        ensure!(
            declared_members.len() <= 1
                || !payload["external_ids"]
                    .as_object()
                    .unwrap()
                    .values()
                    .any(|value| value["entity"] == "episode"),
            "A combined file needs separate episode identities"
        );
        let reference = if !declared_members.is_empty() {
            Some(declared_members.clone())
        } else if !numbering::has_explicit_numbering(&payload["fields"]) {
            filename::parse(media, kind).map(|numbering| numbering.members())
        } else {
            None
        };
        let candidates = self.documents.episodes(media).await?;
        let mut details = Vec::with_capacity(candidates.len());
        for (path, season, number) in candidates {
            let Some(document) = local::document(root, &path).await? else {
                continue;
            };
            ensure!(
                document.root == "episodedetails",
                "Episode NFO root required"
            );
            bytes += document.bytes;
            ensure!(bytes <= 2 * 1024 * 1024, "Combined NFO size exceeded");
            let mut episode = episodes::from_nfo(&document.payload, season, number)?;
            ensure!(
                declared
                    .season
                    .is_none_or(|declared| declared == season as i32),
                "Conflicting NFO season"
            );
            ensure!(
                declared.episodes.is_empty() || declared.episodes.contains(&(number as i32)),
                "Conflicting NFO episode"
            );
            if let Some(reference) = &reference {
                let matching = reference
                    .iter()
                    .find(|expected| refers_to(expected, &episode.coordinates()))
                    .ok_or_else(|| anyhow::anyhow!("Episode NFO is outside the video numbering"))?;
                if episode.absolute_number.is_none() {
                    episode.absolute_number = matching.absolute_number;
                }
            }
            merge_ids(&mut payload["external_ids"], &episode.external_ids, false)?;
            if let Some(title) = document.payload["fields"]["series_title"].as_str() {
                if let Some(existing) = payload["fields"]["series_title"].as_str() {
                    ensure!(existing == title, "Conflicting NFO series title")
                }
                payload["fields"]["series_title"] = json!(title);
            }
            details.push(episode);
            files.insert(path, document.fingerprint);
        }
        if !details.is_empty() {
            validate_metadata(&details)?;
            let complete = reference
                .as_ref()
                .is_none_or(|reference| reference.len() == details.len())
                && (declared.episodes.is_empty() || declared.episodes.len() == details.len());
            if complete {
                let members = details
                    .iter()
                    .map(EpisodeMetadata::coordinates)
                    .collect::<Vec<_>>();
                payload["fields"]
                    .as_object_mut()
                    .unwrap()
                    .extend(numbering::fields(&members)?.as_object().unwrap().clone());
            }
            ensure!(
                details.len() == 1
                    || !payload["external_ids"]
                        .as_object()
                        .unwrap()
                        .values()
                        .any(|value| value["entity"] == "episode"),
                "A combined file needs separate episode identities"
            );
        } else if declared_members.len() == 1 {
            details.push(episodes::from_fields(
                &payload,
                declared_members[0].clone(),
            )?);
        }
        if !details.is_empty() {
            payload["fields"]["episode_details"] = json!(details);
        }
        if let Some((path, document)) = self.documents.series(root, media).await? {
            ensure!(document.root == "tvshow", "Series NFO root required");
            let title = document.payload["fields"]["title"]
                .as_str()
                .ok_or_else(|| anyhow::anyhow!("Series NFO title required"))?;
            payload["fields"]["series_title"] = json!(title);
            let series_fields = &document.payload["fields"];
            if payload["fields"].get("genres").is_none()
                && let Some(genres) = series_fields.get("genres")
            {
                payload["fields"]["genres"] = genres.clone();
            }
            if let Some(overview) = series_fields.get("overview") {
                payload["fields"]["series_overview"] = overview.clone();
            }
            ensure!(
                document.payload["external_ids"]
                    .as_object()
                    .unwrap()
                    .values()
                    .all(|value| matches!(value["entity"].as_str(), Some("tv" | "anime"))),
                "Invalid series NFO identity"
            );
            merge_ids(
                &mut payload["external_ids"],
                &document.payload["external_ids"],
                false,
            )?;
            payload["catalog"] = json!({"series_anchor":crate::security::digest(&path.parent().unwrap().to_string_lossy())});
            bytes += document.bytes;
            files.insert(path, document.fingerprint);
        }
        ensure!(
            bytes <= 2 * 1024 * 1024 && payload.to_string().len() <= 1024 * 1024,
            "Combined NFO size exceeded"
        );
        let populated = !payload["fields"].as_object().unwrap().is_empty()
            || !payload["external_ids"].as_object().unwrap().is_empty();
        Ok(Inspection {
            patch: populated.then_some(payload),
            files: files
                .into_iter()
                .map(|(path, fingerprint)| MetadataFile { path, fingerprint })
                .collect(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use sha2::{Digest, Sha256};

    async fn directory() -> (tempfile::TempDir, PathBuf) {
        let directory = tempfile::tempdir().unwrap();
        let root = tokio::fs::canonicalize(directory.path()).await.unwrap();
        tokio::fs::write(
            root.join("tvshow.nfo"),
            "<tvshow><title>Sidecar series</title><uniqueid type='tmdb'>7001</uniqueid></tvshow>",
        )
        .await
        .unwrap();
        (directory, root)
    }

    #[tokio::test]
    async fn episode_documents_preserve_individual_fields_identities_and_exact_bytes() {
        let (_directory, root) = directory().await;
        let video = root.join("Show.S01E01E02.mkv");
        tokio::fs::write(&video, []).await.unwrap();
        let first = "<episodedetails><title>First orbit</title><plot>First plot</plot><aired>2026-10-01</aired><uniqueid type='tmdb'>101</uniqueid></episodedetails>";
        tokio::fs::write(root.join("Show.S01E01E02-S01E01.nfo"), first)
            .await
            .unwrap();
        tokio::fs::write(root.join("Show.S01E01E02-S01E02.NFO"),"<episodedetails><title>Second orbit</title><season>1</season><episode>2</episode><originaltitle>Orbit two</originaltitle><uniqueid type='tmdb'>102</uniqueid></episodedetails>").await.unwrap();
        let result = Cache::default()
            .inspect(&root, &video, "series")
            .await
            .unwrap();
        assert_eq!(result.files.len(), 3);
        let patch = result.patch.unwrap();
        assert_eq!(patch["fields"]["series_title"], "Sidecar series");
        assert_eq!(patch["fields"]["episode_numbers"], json!([1, 2]));
        assert!(patch["external_ids"].get("tmdb:episode").is_none());
        assert_eq!(
            patch["fields"]["episode_details"][0]["external_ids"]["tmdb:episode"]["id"],
            "101"
        );
        assert_eq!(
            patch["fields"]["episode_details"][1]["external_ids"]["tmdb:episode"]["id"],
            "102"
        );
        assert_eq!(
            patch["fields"]["episode_details"][0]["air_date"],
            "2026-10-01"
        );
        assert!(
            patch["fields"]["episode_details"][1]["aliases"]
                .as_array()
                .unwrap()
                .contains(&json!("Orbit two"))
        );
        let first_file = result
            .files
            .iter()
            .find(|file| file.path.file_name().unwrap() == "Show.S01E01E02-S01E01.nfo")
            .unwrap();
        assert_eq!(
            first_file.fingerprint,
            format!("{:x}", Sha256::digest(first.as_bytes()))
        );
    }

    #[tokio::test]
    async fn series_documents_contribute_genres_and_overview() {
        let directory = tempfile::tempdir().unwrap();
        let root = tokio::fs::canonicalize(directory.path()).await.unwrap();
        tokio::fs::write(
            root.join("tvshow.nfo"),
            "<tvshow><title>Genre series</title><plot>Series plot</plot><genre>Drama</genre><genre>Mystery</genre></tvshow>",
        )
        .await
        .unwrap();
        let video = root.join("Genre series S01E01.mkv");
        tokio::fs::write(&video, []).await.unwrap();
        tokio::fs::write(
            root.join("Genre series S01E01.nfo"),
            "<episodedetails><title>Pilot</title><plot>Episode plot</plot><season>1</season><episode>1</episode></episodedetails>",
        )
        .await
        .unwrap();
        let patch = Cache::default()
            .inspect(&root, &video, "series")
            .await
            .unwrap()
            .patch
            .unwrap();
        assert_eq!(patch["fields"]["genres"], json!(["Drama", "Mystery"]));
        assert_eq!(patch["fields"]["series_overview"], "Series plot");
        assert_eq!(patch["fields"]["overview"], "Episode plot");
    }

    #[tokio::test]
    async fn scene_notes_named_like_metadata_are_ignored_instead_of_stopping_an_import() {
        let (_directory, root) = directory().await;
        let video = root.join("show.103.dvdrip.xvid-grp.avi");
        let notes = "  ___\n /_ _\\ Release notes\n";
        tokio::fs::write(root.join("show.103.dvdrip.xvid-grp.nfo"), notes)
            .await
            .unwrap();
        tokio::fs::write(root.join("show.103.dvdrip.xvid-grp-S01E03.nfo"), notes)
            .await
            .unwrap();
        tokio::fs::write(root.join("tvshow.nfo"), notes)
            .await
            .unwrap();
        let result = Cache::default()
            .inspect(&root, &video, "series")
            .await
            .unwrap();
        assert!(result.files.is_empty());
        assert!(
            result
                .patch
                .as_ref()
                .is_none_or(|patch| !numbering::has_explicit_numbering(&patch["fields"]))
        );
    }

    #[tokio::test]
    async fn partial_sidecars_do_not_authorize_unclaimed_filename_coverage() {
        let (_directory, root) = directory().await;
        let video = root.join("Show.S01E01E02.mkv");
        tokio::fs::write(
            root.join("Show.S01E01E02-S01E01.nfo"),
            "<episodedetails><title>First orbit</title></episodedetails>",
        )
        .await
        .unwrap();
        let result = Cache::default()
            .inspect(&root, &video, "series")
            .await
            .unwrap();
        let fields = &result.patch.as_ref().unwrap()["fields"];
        assert!(!numbering::has_explicit_numbering(fields));
        assert_eq!(fields["episode_details"].as_array().unwrap().len(), 1);
    }

    #[tokio::test]
    async fn separate_documents_support_cross_season_combined_files_and_absolute_aliases() {
        let (_directory, root) = directory().await;
        let video = root.join("Combined.mkv");
        for (season, number, absolute) in [(1, 12, 12), (2, 1, 13)] {
            tokio::fs::write(root.join(format!("Combined-S{season:02}E{number:02}.nfo")),format!("<episodedetails><title>Part {absolute}</title><absolute_episode>{absolute}</absolute_episode></episodedetails>")).await.unwrap();
        }
        let result = Cache::default()
            .inspect(&root, &video, "anime")
            .await
            .unwrap();
        let members = numbering::members(&result.patch.unwrap()["fields"]).unwrap();
        assert_eq!(
            members
                .iter()
                .map(|member| (member.season, member.number, member.absolute_number))
                .collect::<Vec<_>>(),
            vec![(Some(1), Some(12), Some(12)), (Some(2), Some(1), Some(13))]
        );
    }

    #[tokio::test]
    async fn ambiguous_coordinates_conflicting_identity_and_invalid_xml_are_rejected() {
        for documents in [
            vec![(
                "S01E01",
                "<episodedetails><title>First</title><episode>2</episode></episodedetails>",
            )],
            vec![
                (
                    "S01E01",
                    "<episodedetails><title>First</title></episodedetails>",
                ),
                (
                    "S001E001",
                    "<episodedetails><title>Duplicate</title></episodedetails>",
                ),
            ],
            vec![(
                "S01E01",
                "<!DOCTYPE episodedetails [<!ENTITY leak SYSTEM 'file:///secret'>]><episodedetails><title>&leak;</title></episodedetails>",
            )],
            vec![(
                "S01E01",
                "<episodedetails><title>First</title><uniqueid type='tmdb' entity='tv'>7002</uniqueid></episodedetails>",
            )],
            vec![(
                "S02E01",
                "<episodedetails><title>Other season</title></episodedetails>",
            )],
        ] {
            let (_directory, root) = directory().await;
            for (suffix, text) in documents {
                tokio::fs::write(root.join(format!("Show.S01E01E02-{suffix}.nfo")), text)
                    .await
                    .unwrap();
            }
            assert!(
                Cache::default()
                    .inspect(&root, &root.join("Show.S01E01E02.mkv"), "series")
                    .await
                    .is_err()
            );
        }
    }
}
