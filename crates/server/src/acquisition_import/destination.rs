use super::{
    files::InspectedFile,
    identity::Match,
    naming::{self, FileQuality, TitleIdentity},
};
use crate::{
    AppState, integrations::indexer::release_name::ReleaseTraits, metadata::providers::Patch,
};
use anyhow::{Context, Result};
use serde_json::Value;
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
};
use uuid::Uuid;

pub(super) struct SelectedRelease {
    pub verified: bool,
    pub season: Option<u32>,
    pub episode: Option<u32>,
    pub traits: ReleaseTraits,
}

impl SelectedRelease {
    pub fn read(release: &Value, assessment: &Value) -> Self {
        let number = |value: &Value| value.as_u64().and_then(|value| u32::try_from(value).ok());
        Self {
            verified: assessment["eligible"] == true && assessment["review_required"] == false,
            season: number(&release["season"]),
            episode: number(&release["episode"]),
            traits: serde_json::from_value(assessment["traits"].clone()).unwrap_or_default(),
        }
    }
}

pub(super) struct Plan {
    pub directory: PathBuf,
    pub names: HashMap<usize, String>,
    pub renamed: bool,
}

fn identity(title: &str, source: Option<&Patch>) -> TitleIdentity {
    let Some(source) = source else {
        return TitleIdentity {
            title: title.to_owned(),
            year: None,
            tmdb: None,
            imdb: None,
        };
    };
    TitleIdentity {
        title: source.fields["title"].as_str().unwrap_or(title).to_owned(),
        year: source.fields["year"].as_u64(),
        tmdb: (source.provider == "tmdb").then(|| source.reference.id.clone()),
        imdb: source.external_ids[format!("imdb:{}", source.reference.entity)]["id"]
            .as_str()
            .map(str::to_owned),
    }
}

pub(super) struct Selection<'a> {
    pub files: &'a [InspectedFile],
    pub matches: &'a [Match],
    pub manifest: &'a [Value],
    pub release: Option<&'a SelectedRelease>,
}

pub(super) async fn plan(
    state: &AppState,
    request: Uuid,
    root: &Path,
    source_root: &Path,
    selection: Selection<'_>,
) -> Result<Plan> {
    let Selection {
        files,
        matches,
        manifest,
        release,
    } = selection;
    let (title, kind, source): (String, String, Value) = sqlx::query_as(
        "SELECT title,kind,coalesce(source_metadata,'null'::jsonb) FROM requests WHERE id=$1",
    )
    .bind(request)
    .fetch_one(&state.db)
    .await?;
    let mut names = HashMap::new();
    let source: Option<Patch> = serde_json::from_value(source)?;
    if !matches!(kind.as_str(), "movie" | "series" | "anime") || source.is_none() {
        let directory = root.join(
            source_root
                .file_name()
                .context("Invalid download directory")?,
        );
        for entry in matches {
            let relative = files[entry.file_index].path.strip_prefix(source_root)?;
            names.insert(
                entry.file_index,
                relative
                    .to_str()
                    .context("Unsupported media filename")?
                    .to_owned(),
            );
        }
        return Ok(Plan {
            directory,
            names,
            renamed: false,
        });
    }
    let absolute = source
        .as_ref()
        .is_some_and(|source| source.provider == "anilist");
    let identity = identity(&title, source.as_ref());
    let scheme = crate::naming::load(&mut *state.db.acquire().await?, &kind).await?;
    let folder = match &identity.tmdb {
        Some(tmdb) => naming::existing_folder(root, tmdb).await?,
        None => None,
    }
    .unwrap_or_else(|| {
        scheme.folder.folder(&naming::values(
            &identity,
            &FileQuality::default(),
            &[],
            false,
        ))
    });
    let episode_titles: HashMap<(u32, u32), String> =
        sqlx::query_as::<_, (i32, i32, Option<String>)>(
            "SELECT season,episode,title FROM request_episodes WHERE request_id=$1",
        )
        .bind(request)
        .fetch_all(&state.db)
        .await?
        .into_iter()
        .filter_map(|(season, episode, title)| Some(((season as u32, episode as u32), title?)))
        .collect();
    for entry in matches {
        let file = &files[entry.file_index];
        let extension = file
            .path
            .extension()
            .and_then(|extension| extension.to_str())
            .context("Media extension required")?
            .to_ascii_lowercase();
        let parsed = file
            .path
            .file_name()
            .and_then(|name| name.to_str())
            .map(crate::integrations::indexer::release_name::parse)
            .unwrap_or_default();
        let traits = merged_traits(&parsed, release.map(|release| &release.traits));
        let quality = FileQuality::describe(&traits, &file.probe);
        let episodes: Vec<(u32, u32, Option<String>)> = entry
            .episodes
            .iter()
            .map(|(season, episode)| {
                (
                    *season,
                    *episode,
                    episode_titles.get(&(*season, *episode)).cloned(),
                )
            })
            .collect();
        let name = scheme.file.file(
            &naming::values(&identity, &quality, &episodes, absolute),
            &extension,
        );
        let name = available_name(
            &root.join(&folder),
            name,
            manifest[entry.file_index]["fingerprint"]
                .as_str()
                .unwrap_or_default(),
            &names,
        )
        .await?;
        names.insert(entry.file_index, name);
    }
    Ok(Plan {
        directory: root.join(folder),
        names,
        renamed: true,
    })
}

pub(crate) async fn available_name(
    directory: &Path,
    name: String,
    fingerprint: &str,
    taken: &HashMap<usize, String>,
) -> Result<String> {
    let path = Path::new(&name);
    let parent = path.parent().unwrap_or(Path::new("")).to_path_buf();
    let stem = path
        .file_stem()
        .and_then(|stem| stem.to_str())
        .context("Media name required")?
        .to_owned();
    let extension = path
        .extension()
        .and_then(|extension| extension.to_str())
        .context("Media extension required")?
        .to_owned();
    for copy in 1..=20 {
        let candidate = if copy == 1 {
            name.clone()
        } else {
            parent
                .join(format!("{stem} ({copy}).{extension}"))
                .to_str()
                .context("Unsupported media filename")?
                .to_owned()
        };
        if taken.values().any(|used| *used == candidate) {
            continue;
        }
        let existing = directory.join(&candidate);
        if !tokio::fs::try_exists(&existing).await?
            || crate::jobs::fingerprint(&existing).await? == fingerprint
        {
            return Ok(candidate);
        }
    }
    anyhow::bail!("Too many versions of this file")
}

fn merged_traits(file: &ReleaseTraits, release: Option<&ReleaseTraits>) -> ReleaseTraits {
    let Some(release) = release else {
        return file.clone();
    };
    let mut merged = release.clone();
    merged.group = release.group.clone().or_else(|| file.group.clone());
    merged.service = release.service.clone().or_else(|| file.service.clone());
    merged
}
