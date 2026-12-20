use crate::music;
use anyhow::{Result, ensure};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

#[derive(Clone, Debug, Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct FileClaims {
    pub title: Option<String>,
    pub external_ids: Value,
    pub season: Option<u32>,
    pub episodes: Vec<u32>,
    pub absolute_episodes: Vec<u32>,
    pub disc: Option<String>,
    pub track: Option<String>,
    pub duration: f64,
}

pub(super) struct NameContext<'a> {
    pub kind: &'a str,
    pub pack_season: Option<u32>,
    pub only_file_of: Option<&'a super::destination::SelectedRelease>,
}

pub(super) fn fill_from_names(
    claims: &mut FileClaims,
    relative: &std::path::Path,
    context: &NameContext<'_>,
) {
    let number = |value: i32| u32::try_from(value).ok();
    let found = super::pack_numbering::from_path(relative, context.kind, context.pack_season);
    let seasonal = found
        .as_ref()
        .is_some_and(|found| !found.episodes.is_empty());
    if let Some(found) = found {
        claims.season = found.season.and_then(number);
        claims.episodes = found.episodes.into_iter().filter_map(number).collect();
        claims.absolute_episodes = found.absolute.into_iter().filter_map(number).collect();
    }
    if !seasonal
        && let Some(release) = context.only_file_of
        && let (Some(season), Some(episode)) = (release.season, release.episode)
    {
        claims.season = Some(season);
        claims.episodes = vec![episode];
    }
}

fn number(value: &Value) -> Option<u32> {
    value.as_u64().and_then(|n| u32::try_from(n).ok())
}

pub(super) fn streams(probe: &Value) -> Value {
    let of = |kind: &'static str| {
        probe["streams"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(move |stream| {
                stream["codec_type"] == kind && stream["disposition"]["attached_pic"] != 1
            })
    };
    json!({
        "video": of("video").map(|stream| json!({
            "width": stream["width"],
            "height": stream["height"],
            "codec": stream["codec_name"],
        })).collect::<Vec<_>>(),
        "audio": of("audio").map(|stream| json!({
            "language": stream["tags"]["language"],
            "title": stream["tags"]["title"],
            "codec": stream["codec_name"],
            "channels": stream["channels"],
        })).collect::<Vec<_>>(),
        "subtitles": of("subtitle").map(|stream| json!({
            "language": stream["tags"]["language"],
            "forced": stream["disposition"]["forced"] == 1,
        })).collect::<Vec<_>>(),
    })
}

pub(super) fn read(nfo: Option<&Value>, probe: &Value) -> Result<FileClaims> {
    let duration = probe["format"]["duration"]
        .as_str()
        .ok_or_else(|| anyhow::anyhow!("Missing duration"))?
        .parse::<f64>()?;
    ensure!(
        duration.is_finite() && duration > 0.0,
        "Invalid media duration"
    );
    let fields = music::tags::fields(&probe["format"]["tags"], &probe["format"]["duration"]);
    let mut ids = json!({});
    for (field, entity) in [
        ("musicbrainz_recordingid", "recording"),
        ("musicbrainz_releaseid", "release"),
        ("musicbrainz_releasegroupid", "release-group"),
    ] {
        if let Some(value) = fields[field].as_str() {
            let id = uuid::Uuid::parse_str(value)?;
            ensure!(!id.is_nil(), "Invalid media identity");
            ids[format!("musicbrainz:{entity}")] = json!({"entity":entity,"id":id.to_string()});
        }
    }
    let nfo_fields = nfo.map(|nfo| &nfo["fields"]);
    if let Some(nfo) = nfo {
        for (key, value) in nfo["external_ids"].as_object().unwrap() {
            ids[key] = value.clone();
        }
    }
    let season = nfo_fields.and_then(|f| number(&f["season"]));
    let episodes = nfo_fields
        .and_then(|f| f["episode_numbers"].as_array())
        .into_iter()
        .flatten()
        .filter_map(number)
        .collect();
    let absolute_episodes = nfo_fields
        .and_then(|f| f["absolute_episode_numbers"].as_array())
        .into_iter()
        .flatten()
        .filter_map(number)
        .collect();
    Ok(FileClaims {
        title: nfo_fields
            .and_then(|f| f["title"].as_str())
            .or_else(|| fields["title"].as_str())
            .map(str::to_owned),
        external_ids: ids,
        season,
        episodes,
        absolute_episodes,
        disc: fields["disc"].as_str().map(str::to_owned),
        track: fields["track"].as_str().map(str::to_owned),
        duration,
    })
}
