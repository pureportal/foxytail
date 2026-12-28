use crate::{
    AppState, auth, catalog,
    error::{ApiError, ApiResult},
    languages,
    segments::{self, Segment},
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use uuid::Uuid;

#[derive(Serialize, utoipa::ToSchema)]
pub struct ItemTracks {
    pub files: Vec<FileTracks>,
}

#[derive(Clone, Serialize, Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct Track {
    pub index: u32,
    pub kind: String,
    pub codec: String,
    pub language: Option<String>,
    pub title: Option<String>,
    pub channels: Option<u32>,
    pub width: Option<u64>,
    pub height: Option<u64>,
    pub frame_rate: Option<f64>,
    pub pixel_format: Option<String>,
    pub color_transfer: Option<String>,
    pub profile: Option<String>,
    pub dolby_vision: bool,
    pub default: bool,
    pub forced: bool,
    pub hearing_impaired: bool,
    pub visual_impaired: bool,
    pub commentary: bool,
    pub selectable: bool,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct FileTracks {
    pub file_id: Uuid,
    pub fingerprint: String,
    pub container: String,
    pub bitrate: u64,
    pub tracks: Vec<Track>,
    pub sidecars: Vec<SidecarSubtitle>,
    pub chapters: Vec<crate::api::models::Chapter>,
    pub chapter_error: Option<String>,
    pub segments: Vec<Segment>,
    pub segments_corrected: bool,
}

#[derive(Serialize, Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct SidecarSubtitle {
    pub id: Uuid,
    pub codec: String,
    pub language: Option<String>,
    pub title: String,
    pub default: bool,
    pub forced: bool,
    pub hearing_impaired: bool,
    pub selectable: bool,
}

pub fn basic_subtitle(codec: &str) -> bool {
    matches!(
        codec,
        "subrip" | "webvtt" | "mov_text" | "text" | "ass" | "ssa"
    )
}

pub fn bitmap_subtitle(codec: &str) -> bool {
    matches!(
        codec,
        "hdmv_pgs_subtitle" | "dvd_subtitle" | "dvb_subtitle" | "xsub"
    )
}

#[derive(Default)]
struct TitleRole {
    forced: bool,
    hearing_impaired: bool,
    visual_impaired: bool,
    commentary: bool,
}

const FORCED_WORDS: [&str; 5] = ["forced", "erzwungen", "foreign", "signs", "songs"];
const HEARING_WORDS: [&str; 7] = [
    "sdh",
    "cc",
    "hi",
    "hoh",
    "hearing",
    "hörgeschädigte",
    "gehörlose",
];
const DESCRIPTION_WORDS: [&str; 6] = [
    "ad",
    "description",
    "descriptive",
    "described",
    "audiodeskription",
    "hörfilm",
];
const COMMENTARY_WORDS: [&str; 6] = [
    "commentary",
    "comment",
    "comments",
    "kommentar",
    "audiokommentar",
    "commentaire",
];

impl TitleRole {
    fn of(kind: &str, title: &str) -> Self {
        let title = title.to_lowercase();
        let words: Vec<&str> = title.split(|c: char| !c.is_alphanumeric()).collect();
        let any = |list: &[&str]| words.iter().any(|word| list.contains(word));
        let subtitle = kind == "subtitle";
        Self {
            forced: subtitle && any(&FORCED_WORDS),
            hearing_impaired: subtitle && any(&HEARING_WORDS),
            visual_impaired: kind == "audio" && any(&DESCRIPTION_WORDS),
            commentary: any(&COMMENTARY_WORDS),
        }
    }
}

pub fn inspect(probe: &Value) -> Vec<Track> {
    probe["streams"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|stream| {
            let kind = stream["codec_type"].as_str()?;
            if !matches!(kind, "video" | "audio" | "subtitle")
                || stream["disposition"]["attached_pic"] == 1
            {
                return None;
            }
            let index = u32::try_from(stream["index"].as_u64()?).ok()?;
            let codec = stream["codec_name"].as_str().unwrap_or("");
            let flag = |name: &str| stream["disposition"][name] == 1;
            let title = stream["tags"]["title"].as_str();
            let role = title
                .map(|title| TitleRole::of(kind, title))
                .unwrap_or_default();
            Some(Track {
                index,
                kind: kind.into(),
                codec: codec.into(),
                language: stream["tags"]["language"]
                    .as_str()
                    .and_then(languages::language_tag)
                    .or_else(|| title.and_then(languages::named_language).map(str::to_owned)),
                title: title.map(str::to_owned),
                channels: stream["channels"]
                    .as_u64()
                    .and_then(|value| u32::try_from(value).ok()),
                width: stream["width"].as_u64(),
                height: stream["height"].as_u64(),
                frame_rate: stream["avg_frame_rate"].as_str().and_then(|rate| {
                    let (numerator, denominator) = rate.split_once('/')?;
                    let value = numerator.parse::<f64>().ok()? / denominator.parse::<f64>().ok()?;
                    (value.is_finite() && value > 0.).then_some(value)
                }),
                pixel_format: stream["pix_fmt"].as_str().map(str::to_owned),
                color_transfer: stream["color_transfer"].as_str().map(str::to_owned),
                profile: stream["profile"]
                    .as_str()
                    .filter(|profile| !profile.is_empty() && profile.len() <= 100)
                    .map(str::to_owned),
                dolby_vision: matches!(
                    stream["codec_tag_string"].as_str(),
                    Some("dvh1" | "dvhe" | "dav1" | "dva1" | "dvav")
                ) || stream["side_data_list"].as_array().is_some_and(|list| {
                    list.iter().any(|data| {
                        data["side_data_type"]
                            .as_str()
                            .is_some_and(|kind| kind.starts_with("DOVI"))
                    })
                }),
                default: flag("default"),
                forced: flag("forced") || role.forced,
                hearing_impaired: flag("hearing_impaired") || role.hearing_impaired,
                visual_impaired: flag("visual_impaired") || role.visual_impaired,
                commentary: flag("comment") || role.commentary,
                selectable: kind != "subtitle" || basic_subtitle(codec) || bitmap_subtitle(codec),
            })
        })
        .collect()
}

pub fn select<'a>(
    probe: &'a Value,
    kind: &str,
    index: Option<u32>,
) -> ApiResult<Option<&'a Value>> {
    let streams = probe["streams"]
        .as_array()
        .map(Vec::as_slice)
        .unwrap_or(&[]);
    if let Some(index) = index {
        return streams
            .iter()
            .find(|stream| {
                stream["codec_type"] == kind
                    && stream["index"] == index
                    && stream["disposition"]["attached_pic"] != 1
            })
            .map(Some)
            .ok_or(ApiError(StatusCode::BAD_REQUEST, "invalid_track"));
    }
    if kind == "subtitle" {
        return Ok(None);
    }
    let eligible = |stream: &&Value| {
        stream["codec_type"] == kind && stream["disposition"]["attached_pic"] != 1
    };
    Ok(streams
        .iter()
        .filter(eligible)
        .find(|stream| stream["disposition"]["default"] == 1)
        .or_else(|| streams.iter().find(eligible)))
}

pub(crate) async fn sidecars(
    state: &AppState,
    files: &[Uuid],
) -> ApiResult<HashMap<Uuid, Vec<SidecarSubtitle>>> {
    let subtitles: Vec<crate::media::subtitles::Record>=sqlx::query_as("SELECT id,file_id,path,size,file_revision,fingerprint,codec,metadata FROM media_subtitles WHERE file_id=ANY($1) AND available ORDER BY path,id").bind(files).fetch_all(&state.db).await?;
    let mut sidecars: HashMap<Uuid, Vec<SidecarSubtitle>> = HashMap::new();
    for row in subtitles {
        let mut value = row.metadata;
        value["id"] = serde_json::json!(row.id);
        value["codec"] = serde_json::json!(row.codec);
        let mut track: SidecarSubtitle = serde_json::from_value(value).map_err(|_| {
            ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "response_contract_failure",
            )
        })?;
        track.language = track.language.as_deref().and_then(languages::language_tag);
        sidecars.entry(row.file_id).or_default().push(track);
    }
    Ok(sidecars)
}

#[utoipa::path(
    get,
    path = "/items/{id}/tracks",
    operation_id = "get_item_tracks",
    tag = "playback",
    summary = "List audio and subtitle tracks",
    description = "Lists the audio and subtitle tracks of each file of a library item, with languages and formats.",
    params(("id" = Uuid, Path)),
    responses((status = 200, description = "OK", body = crate::playback::tracks::ItemTracks)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "playback", "synonyms": ["languages", "subtitles", "audio", "dub"]})))
)]
pub async fn list(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<ItemTracks>> {
    let identity = auth::authenticate(&state, &headers).await?;
    catalog::authorize_item(&state, &identity, id).await?;
    let files: Vec<(Uuid,String, Value)> = sqlx::query_as(
        "SELECT id,fingerprint,probe FROM media_files WHERE item_id=$1 AND available ORDER BY size DESC,id",
    )
    .bind(id)
    .fetch_all(&state.db)
    .await?;
    let ids: Vec<_> = files.iter().map(|(id, _, _)| *id).collect();
    let mut sidecars = sidecars(&state, &ids).await?;
    let detected = segments::detected(&state.db, &ids).await?;
    Ok(Json(ItemTracks {
        files: files
            .into_iter()
            .map(|(file_id, fingerprint, probe)| {
                let (chapters, chapter_error) = match crate::media::chapters::inspect(&probe) {
                    Ok(chapters) => (chapters, None),
                    Err(_) => (Vec::new(), Some("chapter_metadata_invalid".into())),
                };
                let detected = detected.get(&file_id).copied().unwrap_or_default();
                FileTracks {
                    file_id,
                    fingerprint,
                    container: probe["format"]["format_name"]
                        .as_str()
                        .unwrap_or("")
                        .to_owned(),
                    bitrate: probe["format"]["bit_rate"]
                        .as_str()
                        .and_then(|rate| rate.parse().ok())
                        .unwrap_or(0),
                    tracks: inspect(&probe),
                    sidecars: sidecars.remove(&file_id).unwrap_or_default(),
                    segments: segments::of_file(&chapters, detected),
                    segments_corrected: detected.corrected,
                    chapters,
                    chapter_error,
                }
            })
            .collect(),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn selections_use_stream_indices_and_defaults() {
        let probe = json!({"streams":[
            {"index":0,"codec_type":"video","disposition":{"attached_pic":1}},
            {"index":4,"codec_type":"video"},
            {"index":5,"codec_type":"audio","codec_name":"aac"},
            {"index":8,"codec_type":"audio","codec_name":"flac","disposition":{"default":1}},
            {"index":11,"codec_type":"subtitle","codec_name":"eia_608"}
        ]});
        assert_eq!(select(&probe, "video", None).unwrap().unwrap()["index"], 4);
        assert_eq!(select(&probe, "audio", None).unwrap().unwrap()["index"], 8);
        assert_eq!(
            select(&probe, "audio", Some(5)).unwrap().unwrap()["index"],
            5
        );
        assert!(select(&probe, "audio", Some(11)).is_err());
        assert!(select(&probe, "video", Some(0)).is_err());
        assert!(select(&probe, "audio", Some(u32::MAX)).is_err());
        assert!(select(&probe, "subtitle", None).unwrap().is_none());
        assert!(!inspect(&probe).last().unwrap().selectable);
    }

    #[test]
    fn video_and_audio_formats_are_reported() {
        let tracks = inspect(&json!({"streams":[
            {"index":0,"codec_type":"video","codec_name":"hevc","side_data_list":[{"side_data_type":"DOVI configuration record"}]},
            {"index":1,"codec_type":"audio","codec_name":"eac3","profile":"Dolby Digital Plus + Dolby Atmos","channels":6}
        ]}));
        assert!(tracks[0].dolby_vision);
        assert_eq!(
            tracks[1].profile.as_deref(),
            Some("Dolby Digital Plus + Dolby Atmos")
        );
    }

    #[test]
    fn track_titles_fill_in_language_and_role() {
        let tracks = inspect(&json!({"streams":[
            {"index":1,"codec_type":"audio","codec_name":"ac3","tags":{"title":"Deutsch DD 5.1"}},
            {"index":2,"codec_type":"audio","codec_name":"aac","tags":{"language":"eng","title":"Director's Commentary"}},
            {"index":3,"codec_type":"audio","codec_name":"aac","tags":{"language":"ger","title":"Audiodeskription"}},
            {"index":4,"codec_type":"subtitle","codec_name":"ass","tags":{"language":"eng","title":"Signs & Songs"}},
            {"index":5,"codec_type":"subtitle","codec_name":"subrip","tags":{"language":"und","title":"English SDH"}},
            {"index":6,"codec_type":"subtitle","codec_name":"subrip","tags":{"language":"jpn","title":"HI"}}
        ]}));
        assert_eq!(tracks[0].language.as_deref(), Some("de"));
        assert!(!tracks[0].commentary && !tracks[0].visual_impaired);
        assert!(tracks[1].commentary);
        assert!(tracks[2].visual_impaired && tracks[2].language.as_deref() == Some("de"));
        assert!(tracks[3].forced && !tracks[3].hearing_impaired);
        assert_eq!(tracks[4].language.as_deref(), Some("en"));
        assert!(tracks[4].hearing_impaired && !tracks[4].forced);
        assert_eq!(tracks[5].language.as_deref(), Some("ja"));
        assert!(tracks[5].hearing_impaired);
    }

    #[test]
    fn track_metadata_keeps_language_and_accessibility_flags() {
        let tracks = inspect(
            &json!({"streams":[{"index":7,"codec_type":"subtitle","codec_name":"subrip","tags":{"language":"eng","title":"English SDH"},"disposition":{"default":1,"forced":1,"hearing_impaired":1}}]}),
        );
        assert_eq!(tracks.len(), 1);
        assert_eq!(tracks[0].language.as_deref(), Some("en"));
        assert!(!tracks[0].dolby_vision);
        assert!(
            tracks[0].default
                && tracks[0].forced
                && tracks[0].hearing_impaired
                && tracks[0].selectable
        );
    }
}
