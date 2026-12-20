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
#[schema(rename_all = "camelCase")]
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
            vec!["media", "manga"],
            "https://docs.anilist.co/guide/terms-of-use",
            "AniList",
        ),
        (
            "openlibrary",
            vec!["work"],
            "https://openlibrary.org/developers/licensing",
            "Open Library",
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
            "anilist" => vec!["media".into(), "manga".into()],
            "openlibrary" => vec!["work".into()],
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
    .chain(std::iter::once(Manifest {
        provider: "mdblist".into(),
        version: "1".into(),
        search: false,
        fetch_entities: vec![],
        artwork: false,
        artwork_entities: vec![],
        episode_orders: false,
        terms_url: "https://mdblist.com/".into(),
        attribution: "Ratings supplied by MDBList.".into(),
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
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct Reference {
    #[schema(max_length = 40)]
    pub entity: String,
    #[schema(max_length = 100)]
    pub id: String,
    #[schema(max_length = 35)]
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
        if provider == "openlibrary" {
            ensure!(
                self.id.len() <= 14
                    && self.id.starts_with("OL")
                    && self.id.ends_with('W')
                    && self.id.len() > 3
                    && self.id[2..self.id.len() - 1]
                        .bytes()
                        .all(|b| b.is_ascii_digit()),
                "Invalid identity"
            );
        } else if provider == "musicbrainz" {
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
                | ("anilist", "manga", "manga" | "comic")
                | (
                    "openlibrary",
                    "work",
                    "book" | "children" | "comic" | "manga"
                )
        )
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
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

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ContentScope {
    General,
    Protected,
}

pub(crate) const ANILIST_COVERS: &str =
    "https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/";
pub(crate) const ANILIST_BANNERS: &str =
    "https://s4.anilist.co/file/anilistcdn/media/manga/banner/";

fn anilist_authors(value: &Value) -> Result<Vec<String>> {
    let mut authors = Vec::new();
    for edge in value["staff"]["edges"]
        .as_array()
        .into_iter()
        .flatten()
        .take(20)
    {
        let role = edge["role"]
            .as_str()
            .unwrap_or_default()
            .to_ascii_lowercase();
        if !(role.starts_with("story") || role.starts_with("original creator")) {
            continue;
        }
        if let Some(name) = text(&edge["node"]["name"]["full"], 300)?
            && !authors.contains(&name)
        {
            authors.push(name);
        }
    }
    Ok(authors)
}

pub fn adult(provider: &str, response: &Value) -> bool {
    provider == "tmdb" && response["adult"] == true
}

pub fn decode(
    provider: &str,
    reference: &Reference,
    response: Value,
    scope: ContentScope,
) -> Result<Patch> {
    reference.validate(provider)?;
    let mut fields = Map::new();
    let value = if provider == "anilist" {
        ensure!(response.get("errors").is_none(), "Provider errors");
        response["data"]["Media"].clone()
    } else if provider == "openlibrary" {
        response["docs"]
            .as_array()
            .and_then(|docs| {
                docs.iter()
                    .find(|doc| doc["key"] == format!("/works/{}", reference.id))
            })
            .cloned()
            .unwrap_or(Value::Null)
    } else {
        response
    };
    ensure!(value.is_object(), "Invalid provider response");
    let response_id = if provider == "musicbrainz" {
        value["id"].as_str().map(str::to_owned)
    } else if provider == "openlibrary" {
        value["key"]
            .as_str()
            .and_then(|key| key.strip_prefix("/works/"))
            .map(str::to_owned)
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
            ensure!(
                value["adult"] == false
                    || scope == ContentScope::Protected && value["adult"] == true,
                "Restricted provider result"
            );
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
        "anilist" if reference.entity == "manga" => {
            ensure!(
                value["isAdult"] == false && value["type"] == "MANGA",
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
            if let Some(overview) = text(&value["description"], 16000)? {
                fields.insert(
                    "overview".into(),
                    json!(crate::books::inspect::clean(&overview)),
                );
            }
            if let Some(volumes) = value["volumes"].as_u64() {
                ensure!((1..=10000).contains(&volumes), "Invalid volume count");
                fields.insert("volume_count".into(), json!(volumes));
            }
            if let Some(year) = value["startDate"]["year"].as_u64() {
                ensure!((1..=9999).contains(&year), "Invalid year");
                fields.insert("year".into(), json!(year));
            }
            let authors = anilist_authors(&value)?;
            if let Some(author) = authors.first() {
                fields.insert("author".into(), json!(author));
                fields.insert("authors".into(), json!(authors));
            }
            if let Some(file) = text(&value["coverImage"]["extraLarge"], 500)?
                .as_deref()
                .and_then(|url| url.strip_prefix(ANILIST_COVERS))
                .map(|name| format!("anilist-{name}"))
                .filter(|file| crate::metadata::discover::images::valid_image_file(file))
            {
                fields.insert("poster_file".into(), json!(file));
            }
        }
        "openlibrary" => {
            let title =
                text(&value["title"], 300)?.ok_or_else(|| anyhow::anyhow!("Missing title"))?;
            fields.insert("title".into(), json!(title));
            insert(&mut fields, "subtitle", &value["subtitle"], 300)?;
            let authors = value["author_name"]
                .as_array()
                .into_iter()
                .flatten()
                .take(10)
                .map(|name| text(name, 300))
                .collect::<Result<Vec<_>>>()?
                .into_iter()
                .flatten()
                .collect::<Vec<_>>();
            if let Some(author) = authors.first() {
                fields.insert("author".into(), json!(author));
                fields.insert("authors".into(), json!(authors));
            }
            if let Some(year) = value["first_publish_year"].as_u64() {
                ensure!((1..=9999).contains(&year), "Invalid year");
                fields.insert("year".into(), json!(year));
            }
            if let Some(cover) = value["cover_i"].as_i64().filter(|id| *id > 0) {
                fields.insert(
                    "poster_file".into(),
                    json!(format!("openlibrary-{cover}.jpg")),
                );
            }
            let mut languages: Vec<&str> = Vec::new();
            for code in value["language"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .filter_map(crate::languages::language_code)
            {
                if !languages.contains(&code) {
                    languages.push(code);
                }
            }
            if !languages.is_empty() {
                fields.insert("languages".into(), json!(languages));
            }
            if let Some(pages) = value["number_of_pages_median"]
                .as_u64()
                .filter(|pages| (1..=100000).contains(pages))
            {
                fields.insert("pages".into(), json!(pages));
            }
            if let Some(sentence) = value["first_sentence"]
                .as_array()
                .and_then(|sentences| sentences.first())
            {
                insert(&mut fields, "overview", sentence, 2000)?;
            }
            if let Some(isbn) = value["isbn"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .find(|isbn| isbn.len() == 13 && isbn.bytes().all(|b| b.is_ascii_digit()))
            {
                fields.insert("isbn".into(), json!(isbn));
                ids["isbn:book"] = json!({"entity":"book","id":isbn});
            }
            if let Some(subjects) = value["subject"].as_array() {
                let genres = subjects
                    .iter()
                    .filter_map(Value::as_str)
                    .filter(|subject| {
                        subject.len() <= 60
                            && !subject.contains(':')
                            && !subject.chars().any(char::is_control)
                    })
                    .take(8)
                    .collect::<Vec<_>>();
                if !genres.is_empty() {
                    fields.insert("genres".into(), json!(genres));
                }
            }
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
        let patch = decode("tmdb", &reference, json!({"id":42,"adult":false,"title":"Movie","release_date":"2026-01-01","genres":[{"name":"Drama"}],"external_ids":{"imdb_id":"tt123"}}), ContentScope::General).unwrap();
        assert_eq!(patch.fields["year"], 2026);
        assert_eq!(patch.external_ids["tmdb:movie"]["id"], "42");
        assert!(
            decode(
                "tmdb",
                &reference,
                json!({"id":43,"title":"Wrong"}),
                ContentScope::General
            )
            .is_err()
        );
        assert!(
            decode(
                "tmdb",
                &reference,
                json!({"id":42,"adult":true,"title":"Restricted"}),
                ContentScope::General
            )
            .is_err()
        );
        let restricted = json!({"id":42,"adult":true,"title":"Restricted"});
        assert!(adult("tmdb", &restricted));
        assert_eq!(
            decode("tmdb", &reference, restricted, ContentScope::Protected)
                .unwrap()
                .fields["title"],
            "Restricted"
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
        let patch = decode("musicbrainz", &reference, json!({"id":reference.id,"title":"Song","artist-credit":[{"name":"Artist A","joinphrase":" & "},{"name":"Artist B"}],"genres":[{"name":"jazz"}]}), ContentScope::General).unwrap();
        assert_eq!(patch.fields["artist"], "Artist A & Artist B");
        let anime = Reference {
            entity: "media".into(),
            id: "1".into(),
            locale: "ja".into(),
        };
        assert!(decode("anilist", &anime, json!({"data":{"Media":{"id":1,"type":"ANIME","isAdult":false,"title":{"romaji":"Series"},"seasonYear":2020}}}), ContentScope::General).is_ok());
        assert!(decode("anilist", &anime, json!({"data":{"Media":{"id":1,"type":"ANIME","isAdult":true,"title":{"romaji":"Series"}}}}), ContentScope::General).is_err());
        assert!(!reference.matches_item("musicbrainz", "adult"));
    }

    #[test]
    fn book_works_and_manga_series_keep_authors_covers_and_volumes() {
        let work = Reference {
            entity: "work".into(),
            id: "OL893415W".into(),
            locale: "en".into(),
        };
        let patch = decode("openlibrary", &work, json!({"numFound":1,"docs":[{"key":"/works/OL893415W","title":"Dune","author_name":["Frank Herbert"],"first_publish_year":1965,"cover_i":11481354,"isbn":["0441172717","9780441172719"],"subject":["Science fiction","Fiction, science fiction, general","Dune (Imaginary place)"]}]}), ContentScope::General).unwrap();
        assert_eq!(patch.fields["author"], "Frank Herbert");
        assert_eq!(patch.fields["year"], 1965);
        assert_eq!(patch.fields["poster_file"], "openlibrary-11481354.jpg");
        assert_eq!(patch.fields["isbn"], "9780441172719");
        assert_eq!(
            patch.fields["genres"],
            json!([
                "Science fiction",
                "Fiction, science fiction, general",
                "Dune (Imaginary place)"
            ])
        );
        assert!(
            decode(
                "openlibrary",
                &work,
                json!({"docs":[{"key":"/works/OL1W","title":"Other"}]}),
                ContentScope::General
            )
            .is_err()
        );
        for id in ["OL893415M", "893415", "OLW", "OL12a4W"] {
            assert!(
                Reference {
                    id: id.into(),
                    ..work.clone()
                }
                .validate("openlibrary")
                .is_err()
            );
        }
        assert!(work.matches_item("openlibrary", "children"));
        let manga = Reference {
            entity: "manga".into(),
            id: "30664".into(),
            locale: "en".into(),
        };
        let patch = decode("anilist", &manga, json!({"data":{"Media":{"id":30664,"type":"MANGA","isAdult":false,"title":{"romaji":"AKIRA","native":"アキラ"},"description":"Neo-Tokyo<br>2019.","startDate":{"year":1982},"volumes":6,"coverImage":{"extraLarge":"https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/bx30664-abc.jpg"},"staff":{"edges":[{"role":"Story & Art","node":{"name":{"full":"Katsuhiro Otomo"}}},{"role":"Translator (English)","node":{"name":{"full":"Someone Else"}}}]}}}}), ContentScope::General).unwrap();
        assert_eq!(patch.fields["title"], "AKIRA");
        assert_eq!(patch.fields["overview"], "Neo-Tokyo 2019.");
        assert_eq!(patch.fields["volume_count"], 6);
        assert_eq!(patch.fields["authors"], json!(["Katsuhiro Otomo"]));
        assert_eq!(patch.fields["poster_file"], "anilist-bx30664-abc.jpg");
        assert!(decode("anilist", &manga, json!({"data":{"Media":{"id":30664,"type":"ANIME","isAdult":false,"title":{"romaji":"AKIRA"}}}}), ContentScope::General).is_err());
    }
}
