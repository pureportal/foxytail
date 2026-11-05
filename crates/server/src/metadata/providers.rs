use anyhow::{Result, ensure};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use uuid::Uuid;

pub fn user_agent(options: &Value) -> Result<String> {
    let contact = options["contact"]
        .as_str()
        .ok_or_else(|| anyhow::anyhow!("Contact required"))?;
    ensure!(
        !contact.is_empty()
            && contact.len() <= 254
            && contact.bytes().all(|b| b.is_ascii_graphic()),
        "Invalid contact"
    );
    let email = contact.split_once('@').is_some_and(|(local, domain)| {
        !local.is_empty()
            && !domain.is_empty()
            && domain.contains('.')
            && !domain.contains('@')
            && !contact.contains(['(', ')', '<', '>', '/', '\\'])
    });
    let website = url::Url::parse(contact).is_ok_and(|url| {
        url.scheme() == "https"
            && url.host_str().is_some()
            && url.username().is_empty()
            && url.password().is_none()
    });
    ensure!(email || website, "Invalid contact");
    Ok(format!("Foxytail/0.1 ({contact})"))
}

#[derive(Serialize, utoipa::ToSchema)]
pub struct Manifest {
    pub provider: String,
    pub version: String,
    pub search: bool,
    pub fetch_entities: Vec<String>,
    pub artwork: bool,
    pub artwork_entities: Vec<String>,
    pub episode_orders: bool,
    pub terms_url: String,
    pub attribution: String,
}

pub fn manifests() -> Vec<Manifest> {
    [
        (
            "tmdb",
            vec!["movie", "tv"],
            "https://www.themoviedb.org/api-terms-of-use",
            "This product uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.",
        ),
        (
            "musicbrainz",
            vec!["artist", "release-group", "release", "recording"],
            "https://musicbrainz.org/doc/About/Data_License",
            "MusicBrainz",
        ),
        (
            "anilist",
            vec!["media"],
            "https://docs.anilist.co/guide/terms-of-use",
            "AniList",
        ),
    ]
    .into_iter()
    .map(|(provider, entities, terms, attribution)| Manifest {
        provider: provider.into(),
        version: "1".into(),
        search: true,
        fetch_entities: entities.into_iter().map(str::to_owned).collect(),
        artwork: true,
        artwork_entities: match provider {
            "tmdb" => vec!["movie".into(), "tv".into()],
            "anilist" => vec!["media".into()],
            _ => vec!["release".into(), "release-group".into()],
        },
        episode_orders: false,
        terms_url: terms.into(),
        attribution: attribution.into(),
    })
    .chain(std::iter::once(Manifest {
        provider: "omdb".into(),
        version: "1".into(),
        search: false,
        fetch_entities: vec![],
        artwork: false,
        artwork_entities: vec![],
        episode_orders: false,
        terms_url: "https://www.omdbapi.com/legal.htm".into(),
        attribution: "Ratings supplied by OMDb (CC BY-NC 4.0). OMDb is not affiliated with IMDb.".into(),
    }))
    .collect()
}

pub fn validate_locale(locale: &str) -> Result<()> {
    ensure!(
        (2..=35).contains(&locale.len())
            && locale.split('-').all(|part| !part.is_empty()
                && part.len() <= 8
                && part.bytes().all(|b| b.is_ascii_alphanumeric())),
        "Invalid locale"
    );
    Ok(())
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(deny_unknown_fields)]
pub struct Reference {
    pub entity: String,
    pub id: String,
    pub locale: String,
}

impl Reference {
    pub fn validate(&self, provider: &str) -> Result<()> {
        let manifest = manifests()
            .into_iter()
            .find(|m| m.provider == provider)
            .ok_or_else(|| anyhow::anyhow!("Unsupported provider"))?;
        ensure!(
            manifest.fetch_entities.contains(&self.entity),
            "Unsupported entity"
        );
        validate_locale(&self.locale)?;
        if provider == "musicbrainz" {
            let id = Uuid::parse_str(&self.id)?;
            ensure!(
                id.to_string() == self.id && !id.is_nil(),
                "Invalid identity"
            );
        } else {
            ensure!(
                self.id.len() <= 10
                    && self
                        .id
                        .parse::<i32>()
                        .is_ok_and(|id| id > 0 && id.to_string() == self.id),
                "Invalid identity"
            );
        }
        Ok(())
    }

    pub fn matches_item(&self, provider: &str, kind: &str) -> bool {
        matches!(
            (provider, self.entity.as_str(), kind),
            ("tmdb", "movie", "movie")
                | ("tmdb", "tv", "series" | "anime")
                | ("musicbrainz", "recording", "music")
                | ("anilist", "media", "anime")
        )
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, utoipa::ToSchema)]
pub struct Patch {
    pub provider: String,
    pub reference: Reference,
    #[schema(value_type = std::collections::BTreeMap<String, Value>)]
    pub fields: Value,
    #[schema(value_type = std::collections::BTreeMap<String, Value>)]
    pub external_ids: Value,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub aliases: Vec<String>,
    pub fetched_at: chrono::DateTime<chrono::Utc>,
    pub attribution: String,
}

fn tmdb_aliases(value: &Value) -> Vec<String> {
    let alternative = value["alternative_titles"]["titles"]
        .as_array()
        .or_else(|| value["alternative_titles"]["results"].as_array())
        .into_iter()
        .flatten()
        .filter_map(|entry| entry["title"].as_str());
    let translated = value["translations"]["translations"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|entry| {
            entry["data"]["title"]
                .as_str()
                .or_else(|| entry["data"]["name"].as_str())
        });
    let mut seen = std::collections::HashSet::new();
    translated
        .chain(alternative)
        .map(str::trim)
        .filter(|name| !name.is_empty() && name.len() <= 300 && !name.chars().any(char::is_control))
        .filter(|name| seen.insert(name.to_lowercase()))
        .take(100)
        .map(str::to_owned)
        .collect()
}

fn text(value: &Value, max: usize) -> Result<Option<String>> {
    if value.is_null() {
        return Ok(None);
    }
    let text = value
        .as_str()
        .ok_or_else(|| anyhow::anyhow!("Invalid text"))?;
    ensure!(
        text.len() <= max
            && !text
                .chars()
                .any(|c| c.is_control() && c != '\n' && c != '\r' && c != '\t'),
        "Invalid text"
    );
    Ok((!text.trim().is_empty()).then(|| text.trim().to_owned()))
}

fn insert(fields: &mut Map<String, Value>, field: &str, value: &Value, max: usize) -> Result<()> {
    if let Some(value) = text(value, max)? {
        fields.insert(field.into(), json!(value));
    }
    Ok(())
}

pub fn decode(provider: &str, reference: &Reference, response: Value) -> Result<Patch> {
    reference.validate(provider)?;
    let mut fields = Map::new();
    let value = if provider == "anilist" {
        ensure!(response.get("errors").is_none(), "Provider errors");
        response["data"]["Media"].clone()
    } else {
        response
    };
    ensure!(value.is_object(), "Invalid provider response");
    let response_id = if provider == "musicbrainz" {
        value["id"].as_str().map(str::to_owned)
    } else {
        value["id"].as_i64().map(|id| id.to_string())
    };
    ensure!(
        response_id.as_deref() == Some(&reference.id),
        "Provider identity mismatch"
    );
    let mut ids = json!({format!("{provider}:{}", reference.entity):{"entity":reference.entity,"id":reference.id}});
    match provider {
        "tmdb" => {
            ensure!(value["adult"] == false, "Restricted provider result");
            let tv = reference.entity == "tv";
            insert(
                &mut fields,
                "title",
                &value[if tv { "name" } else { "title" }],
                300,
            )?;
            insert(
                &mut fields,
                "original_title",
                &value[if tv {
                    "original_name"
                } else {
                    "original_title"
                }],
                300,
            )?;
            insert(&mut fields, "overview", &value["overview"], 16000)?;
            if let Some(poster) = value["poster_path"]
                .as_str()
                .and_then(|path| path.strip_prefix('/'))
                .filter(|name| {
                    name.len() <= 90
                        && name.bytes().all(|byte| {
                            byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-' | b'.')
                        })
                })
            {
                fields.insert("poster_file".into(), json!(poster));
            }
            insert(
                &mut fields,
                "original_language",
                &value["original_language"],
                16,
            )?;
            let runtime = if tv {
                value["episode_run_time"][0]
                    .as_u64()
                    .or_else(|| value["last_episode_to_air"]["runtime"].as_u64())
            } else {
                value["runtime"].as_u64()
            };
            if let Some(runtime) = runtime.filter(|minutes| (1..=1000).contains(minutes)) {
                fields.insert("runtime".into(), json!(runtime));
            }
            if let Some(date) = text(
                &value[if tv { "first_air_date" } else { "release_date" }],
                10,
            )? {
                let year = date.split('-').next().unwrap().parse::<u16>()?;
                ensure!((1..=9999).contains(&year), "Invalid year");
                fields.insert("year".into(), json!(year));
            }
            if tv {
                if let Some(seasons) = value["seasons"].as_array() {
                    ensure!(seasons.len() <= 100, "Too many seasons");
                    let mut normalized = Vec::new();
                    let mut numbers = std::collections::HashSet::new();
                    for season in seasons {
                        let number = season["season_number"]
                            .as_u64()
                            .filter(|n| *n <= 1000)
                            .ok_or_else(|| anyhow::anyhow!("Invalid season number"))?;
                        ensure!(numbers.insert(number), "Duplicate season");
                        normalized.push(json!({"number":number}));
                    }
                    fields.insert("seasons".into(), json!(normalized));
                }
                if let Some(id) = value["external_ids"]["tvdb_id"].as_u64() {
                    ensure!(id > 0 && id <= i32::MAX as u64, "Invalid TVDB identity");
                    ids["tvdb:tv"] = json!({"entity":"tv","id":id.to_string()});
                }
            }
            let imdb = &value["external_ids"]["imdb_id"];
            if let Some(imdb) = text(imdb, 20)? {
                ensure!(
                    imdb.starts_with("tt")
                        && imdb.len() >= 3
                        && imdb[2..].bytes().all(|b| b.is_ascii_digit()),
                    "Invalid IMDb identity"
                );
                ids[format!("imdb:{}", reference.entity)] =
                    json!({"entity":reference.entity,"id":imdb});
            }
        }
        "musicbrainz" => {
            insert(
                &mut fields,
                "title",
                &value[if reference.entity == "artist" {
                    "name"
                } else {
                    "title"
                }],
                300,
            )?;
            if reference.entity == "recording" {
                fields.insert("recording_title".into(), fields["title"].clone());
            }
            if let Some(credits) = value["artist-credit"].as_array() {
                ensure!(credits.len() <= 100, "Too many credits");
                let mut artist = String::new();
                let mut normalized = Vec::new();
                for credit in credits {
                    let name = text(&credit["name"], 300)?
                        .ok_or_else(|| anyhow::anyhow!("Missing artist credit"))?;
                    artist.push_str(&name);
                    text(&credit["joinphrase"], 30)?;
                    let join = credit["joinphrase"].as_str().unwrap_or("");
                    artist.push_str(join);
                    let id = text(&credit["artist"]["id"], 36)?;
                    if let Some(id) = &id {
                        ensure!(
                            Uuid::parse_str(id)?.to_string() == *id,
                            "Invalid artist identity"
                        );
                    }
                    let canonical_name = text(&credit["artist"]["name"], 300)?;
                    normalized.push(json!({"name":name,"joinphrase":join,"artist_id":id,"canonical_name":canonical_name}));
                }
                ensure!(artist.len() <= 300, "Artist credit too long");
                fields.insert("artist".into(), json!(artist));
                fields.insert("artist_credits".into(), json!(normalized));
            }
            if reference.entity == "release" {
                if let Some(media) = value["media"].as_array() {
                    ensure!(media.len() <= 100, "Too many discs");
                    let mut tracklist = Vec::new();
                    for disc in media {
                        let number = disc["position"]
                            .as_u64()
                            .filter(|n| (1..=1000).contains(n))
                            .ok_or_else(|| anyhow::anyhow!("Invalid disc position"))?;
                        let tracks = disc["tracks"]
                            .as_array()
                            .ok_or_else(|| anyhow::anyhow!("Missing release tracks"))?;
                        ensure!(tracks.len() <= 1000, "Too many tracks");
                        for track in tracks {
                            let position = track["position"]
                                .as_u64()
                                .filter(|n| (1..=10000).contains(n))
                                .ok_or_else(|| anyhow::anyhow!("Invalid track position"))?;
                            let recording = text(&track["recording"]["id"], 36)?
                                .ok_or_else(|| anyhow::anyhow!("Missing recording identity"))?;
                            ensure!(
                                Uuid::parse_str(&recording)?.to_string() == recording
                                    && !Uuid::parse_str(&recording)?.is_nil(),
                                "Invalid recording identity"
                            );
                            let label = text(&track["number"], 32)?
                                .ok_or_else(|| anyhow::anyhow!("Missing track number"))?;
                            tracklist.push(json!({"disc":number,"position":position,"number":label,"recording_id":recording}));
                        }
                    }
                    ensure!(tracklist.len() <= 10000, "Release track limit exceeded");
                    fields.insert("tracklist".into(), json!(tracklist));
                }
                if let Some(group) = text(&value["release-group"]["id"], 36)? {
                    ensure!(
                        Uuid::parse_str(&group)?.to_string() == group
                            && !Uuid::parse_str(&group)?.is_nil(),
                        "Invalid release-group identity"
                    );
                    ids["musicbrainz:release-group"] = json!({"entity":"release-group","id":group});
                }
            }
            if let Some(date) = text(&value["first-release-date"], 10)? {
                let year = date.split('-').next().unwrap().parse::<u16>()?;
                ensure!((1..=9999).contains(&year), "Invalid year");
                fields.insert("year".into(), json!(year));
            }
            insert(
                &mut fields,
                "disambiguation",
                &value["disambiguation"],
                1000,
            )?;
        }
        "anilist" => {
            ensure!(
                value["isAdult"] == false && value["type"] == "ANIME",
                "Restricted provider result"
            );
            let title = [
                &value["title"]["english"],
                &value["title"]["romaji"],
                &value["title"]["native"],
            ]
            .into_iter()
            .find(|v| v.as_str().is_some_and(|s| !s.trim().is_empty()))
            .ok_or_else(|| anyhow::anyhow!("Missing title"))?;
            insert(&mut fields, "title", title, 300)?;
            insert(
                &mut fields,
                "original_title",
                &value["title"]["native"],
                300,
            )?;
            insert(&mut fields, "overview", &value["description"], 16000)?;
            if let Some(episodes) = value["episodes"].as_u64() {
                ensure!((1..=10000).contains(&episodes), "Invalid episode count");
                fields.insert("episode_count".into(), json!(episodes));
            }
            if let Some(year) = value["seasonYear"].as_u64() {
                ensure!((1..=9999).contains(&year), "Invalid year");
                fields.insert("year".into(), json!(year));
            }
        }
        _ => anyhow::bail!("Unsupported provider"),
    }
    ensure!(fields.contains_key("title"), "Missing title");
    if let Some(genres) = value["genres"].as_array() {
        ensure!(genres.len() <= 100, "Too many genres");
        let genres = genres
            .iter()
            .map(|g| {
                text(if g.is_object() { &g["name"] } else { g }, 128)?
                    .ok_or_else(|| anyhow::anyhow!("Invalid genre"))
            })
            .collect::<Result<Vec<_>>>()?;
        fields.insert("genres".into(), json!(genres));
    }
    Ok(Patch {
        provider: provider.into(),
        reference: reference.clone(),
        fields: json!(fields),
        external_ids: ids,
        aliases: if provider == "tmdb" {
            tmdb_aliases(&value)
        } else {
            Vec::new()
        },
        fetched_at: chrono::Utc::now(),
        attribution: manifests()
            .into_iter()
            .find(|m| m.provider == provider)
            .unwrap()
            .attribution,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn provider_identity_and_restricted_results_are_validated() {
        let reference = Reference {
            entity: "movie".into(),
            id: "42".into(),
            locale: "en-US".into(),
        };
        let patch = decode("tmdb", &reference, json!({"id":42,"adult":false,"title":"Movie","release_date":"2026-01-01","genres":[{"name":"Drama"}],"external_ids":{"imdb_id":"tt123"}})).unwrap();
        assert_eq!(patch.fields["year"], 2026);
        assert_eq!(patch.external_ids["tmdb:movie"]["id"], "42");
        assert!(decode("tmdb", &reference, json!({"id":43,"title":"Wrong"})).is_err());
        assert!(
            decode(
                "tmdb",
                &reference,
                json!({"id":42,"adult":true,"title":"Restricted"})
            )
            .is_err()
        );
        for id in ["../42", "042", "0", "42?key=secret"] {
            assert!(
                Reference {
                    id: id.into(),
                    ..reference.clone()
                }
                .validate("tmdb")
                .is_err()
            );
        }
    }

    #[test]
    fn music_and_anime_patches_keep_typed_identities() {
        let reference = Reference {
            entity: "recording".into(),
            id: Uuid::new_v4().to_string(),
            locale: "en".into(),
        };
        let patch = decode("musicbrainz", &reference, json!({"id":reference.id,"title":"Song","artist-credit":[{"name":"Artist A","joinphrase":" & "},{"name":"Artist B"}],"genres":[{"name":"jazz"}]})).unwrap();
        assert_eq!(patch.fields["artist"], "Artist A & Artist B");
        let anime = Reference {
            entity: "media".into(),
            id: "1".into(),
            locale: "ja".into(),
        };
        assert!(decode("anilist", &anime, json!({"data":{"Media":{"id":1,"type":"ANIME","isAdult":false,"title":{"romaji":"Series"},"seasonYear":2020}}})).is_ok());
        assert!(decode("anilist", &anime, json!({"data":{"Media":{"id":1,"type":"ANIME","isAdult":true,"title":{"romaji":"Series"}}}})).is_err());
        assert!(!reference.matches_item("musicbrainz", "adult"));
    }
}
