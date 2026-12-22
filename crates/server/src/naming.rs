pub(crate) mod template;

use crate::{
    AppState,
    acquisition_import::naming::{FileQuality, TitleIdentity},
    auth,
    error::{ApiError, ApiResult},
    integrations::indexer::release_name::parse,
};
use axum::{
    Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};
use serde_json::json;
use template::{Problem, Template};

pub(crate) const STANDARD_FOLDER: &str = "{title}< ({year})>< [tmdbid={tmdb}]>< [imdbid={imdb}]>";
pub(crate) const STANDARD_MOVIE_FILE: &str = "{title}< ({year})>< [tmdbid={tmdb}]>< [imdbid={imdb}]>< - {quality}>< - <{edition}>< {hdr_short}>>< - <{codec}>< {audio}>><-{group}>";
pub(crate) const STANDARD_EPISODE_FILE: &str = "{title}< ({year})> - {episodes}< - {episode_title}>< <[{service}]><[{quality}]><[{audio}< {channels}>]><[{hdr}]><[{codec}]>><-{group}>";

fn episodic(kind: &str) -> bool {
    kind != "movie"
}

fn standard_file(kind: &str) -> &'static str {
    if episodic(kind) {
        STANDARD_EPISODE_FILE
    } else {
        STANDARD_MOVIE_FILE
    }
}

fn known_kind(kind: &str) -> ApiResult<()> {
    if matches!(kind, "movie" | "series" | "anime") {
        Ok(())
    } else {
        Err(ApiError(StatusCode::NOT_FOUND, "unavailable"))
    }
}

pub(crate) struct Scheme {
    pub folder: Template,
    pub file: Template,
}

impl Scheme {
    pub(crate) fn standard(kind: &str) -> Self {
        Self::parse(kind, STANDARD_FOLDER, standard_file(kind))
            .expect("Standard naming templates are valid")
    }

    fn parse(kind: &str, folder: &str, file: &str) -> Result<Self, NamingProblem> {
        let wrap = |field: &'static str| move |problem: Problem| NamingProblem::new(field, problem);
        let episodic = episodic(kind);
        let folder = Template::parse(folder, episodic).map_err(wrap("folder"))?;
        folder.require_folder().map_err(wrap("folder"))?;
        let file = Template::parse(file, episodic).map_err(wrap("file"))?;
        file.require_file(episodic).map_err(wrap("file"))?;
        Ok(Self { folder, file })
    }
}

pub(crate) async fn load(
    connection: &mut sqlx::PgConnection,
    kind: &str,
) -> anyhow::Result<Scheme> {
    let saved: Option<(String, String)> =
        sqlx::query_as("SELECT folder,file FROM naming_schemes WHERE kind=$1")
            .bind(kind)
            .fetch_optional(connection)
            .await?;
    Ok(match saved {
        Some((folder, file)) => Scheme::parse(kind, &folder, &file)
            .map_err(|problem| anyhow::anyhow!("Invalid saved naming scheme: {}", problem.code))?,
        None => Scheme::standard(kind),
    })
}

#[derive(Debug, Deserialize, Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct NamingProblem {
    pub field: String,
    pub code: String,
    pub detail: Option<String>,
}

impl NamingProblem {
    fn new(field: &str, problem: Problem) -> Self {
        let (code, detail) = match problem {
            Problem::UnknownToken(token) => ("unknown_token", Some(token)),
            Problem::UnclosedToken => ("unclosed_token", None),
            Problem::UnbalancedSection => ("unbalanced_section", None),
            Problem::IllegalCharacter(character) => {
                ("illegal_character", Some(character.to_string()))
            }
            Problem::InvalidPadding(padding) => ("invalid_padding", Some(padding)),
            Problem::MissingToken(token) => ("missing_token", Some(token.to_owned())),
            Problem::PathSeparator => ("path_separator", None),
        };
        Self {
            field: field.to_owned(),
            code: code.to_owned(),
            detail,
        }
    }
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct NamingToken {
    pub name: String,
    pub episodic: bool,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct NamingScheme {
    pub kind: String,
    pub folder: String,
    pub file: String,
    pub standard_folder: String,
    pub standard_file: String,
    pub customized: bool,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct NamingSettings {
    pub schemes: Vec<NamingScheme>,
    pub tokens: Vec<NamingToken>,
}

#[derive(Deserialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct NamingInput {
    #[schema(max_length = 500)]
    pub folder: String,
    #[schema(max_length = 500)]
    pub file: String,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct NamingSample {
    pub path: String,
}

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct NamingPreview {
    pub samples: Vec<NamingSample>,
    pub problem: Option<NamingProblem>,
}

fn tokens() -> Vec<NamingToken> {
    template::MOVIE_TOKENS
        .iter()
        .map(|(name, _)| NamingToken {
            name: (*name).to_owned(),
            episodic: false,
        })
        .chain(
            template::EPISODE_TOKENS
                .iter()
                .map(|(name, _)| NamingToken {
                    name: (*name).to_owned(),
                    episodic: true,
                }),
        )
        .collect()
}

#[utoipa::path(
    get,
    path = "/settings/naming",
    operation_id = "get_naming_settings",
    tag = "settings",
    summary = "Get file naming schemes",
    description = "Returns the folder and file name templates used when importing each kind of media, with the tokens they may use.",
    responses((status = 200, description = "OK", body = NamingSettings)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "downloads", "synonyms": ["rename files", "file names", "templates"]})))
)]
pub async fn inspect(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<NamingSettings>> {
    auth::authenticate(&state, &headers)
        .await?
        .require_admin()?;
    let saved: Vec<(String, String, String)> =
        sqlx::query_as("SELECT kind,folder,file FROM naming_schemes")
            .fetch_all(&state.db)
            .await?;
    let schemes = ["movie", "series", "anime"]
        .into_iter()
        .map(|kind| {
            let custom = saved.iter().find(|(known, _, _)| known == kind);
            NamingScheme {
                kind: kind.to_owned(),
                folder: custom
                    .map_or(STANDARD_FOLDER, |(_, folder, _)| folder)
                    .to_owned(),
                file: custom
                    .map_or(standard_file(kind), |(_, _, file)| file)
                    .to_owned(),
                standard_folder: STANDARD_FOLDER.to_owned(),
                standard_file: standard_file(kind).to_owned(),
                customized: custom.is_some(),
            }
        })
        .collect();
    Ok(Json(NamingSettings {
        schemes,
        tokens: tokens(),
    }))
}

#[utoipa::path(
    patch,
    path = "/naming-schemes/{kind}",
    operation_id = "update_naming_scheme",
    tag = "settings",
    summary = "Change a file naming scheme",
    description = "Sets the folder and file name templates for one kind of media. Preview them first with `preview_naming_scheme`. Administrators with approved settings access only.",
    params(("kind" = String, Path, max_length = 40)),
    request_body = NamingInput,
    responses((status = 200, description = "OK", body = NamingSettings)),
    extensions(("x-pureportal" = json!({"mcp": "excluded", "area": "downloads", "reason": "Server settings take the administrator's PIN or password"})))
)]
pub async fn update(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(kind): Path<String>,
    Json(input): Json<NamingInput>,
) -> ApiResult<Json<NamingSettings>> {
    let identity = auth::authenticate(&state, &headers).await?;
    identity.require_settings()?;
    known_kind(&kind)?;
    Scheme::parse(&kind, &input.folder, &input.file)
        .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_naming_template"))?;
    let mut tx = state.db.begin().await?;
    if input.folder == STANDARD_FOLDER && input.file == standard_file(&kind) {
        sqlx::query("DELETE FROM naming_schemes WHERE kind=$1")
            .bind(&kind)
            .execute(&mut *tx)
            .await?;
    } else {
        sqlx::query("INSERT INTO naming_schemes(kind,folder,file) VALUES($1,$2,$3) ON CONFLICT(kind) DO UPDATE SET folder=excluded.folder,file=excluded.file,updated_at=now()")
            .bind(&kind)
            .bind(&input.folder)
            .bind(&input.file)
            .execute(&mut *tx)
            .await?;
    }
    sqlx::query("INSERT INTO audit_events(account_id,action) VALUES($1,'naming_changed')")
        .bind(identity.account_id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    inspect(State(state), headers).await
}

struct Sample {
    identity: TitleIdentity,
    release: &'static str,
    video: serde_json::Value,
    audio: serde_json::Value,
    episodes: Vec<(u32, u32, Option<String>)>,
    absolute: bool,
}

fn movie_samples() -> Vec<Sample> {
    vec![
        Sample {
            identity: TitleIdentity {
                title: "Alien".into(),
                year: Some(1979),
                tmdb: Some("348".into()),
                imdb: Some("tt0078748".into()),
            },
            release: "Alien.1979.Extended.2160p.BluRay.HDR.x265-GRP",
            video: json!({"codec_type":"video","codec_name":"hevc","width":3840,"height":2160,"color_transfer":"smpte2084"}),
            audio: json!({"codec_type":"audio","codec_name":"truehd","profile":"Dolby TrueHD + Dolby Atmos","channels":8}),
            episodes: Vec::new(),
            absolute: false,
        },
        Sample {
            identity: TitleIdentity {
                title: "Sintel".into(),
                year: Some(2010),
                tmdb: None,
                imdb: None,
            },
            release: "Sintel.2010.1080p.WEB-DL.AAC2.0.H.264",
            video: json!({"codec_type":"video","codec_name":"h264","width":1920,"height":818}),
            audio: json!({"codec_type":"audio","codec_name":"aac","channels":2}),
            episodes: Vec::new(),
            absolute: false,
        },
    ]
}

fn episode_samples(kind: &str) -> Vec<Sample> {
    let identity = || TitleIdentity {
        title: "Chernobyl".into(),
        year: Some(2019),
        tmdb: Some("87108".into()),
        imdb: Some("tt7366338".into()),
    };
    let mut samples = vec![
        Sample {
            identity: identity(),
            release: "Chernobyl.S01E01.2160p.HMAX.WEB-DL.DDP5.1.DV.HDR.H.265-GRP",
            video: json!({"codec_type":"video","codec_name":"hevc","width":3840,"height":2160,"color_transfer":"smpte2084"}),
            audio: json!({"codec_type":"audio","codec_name":"eac3","channels":6}),
            episodes: vec![(1, 1, Some("1:23:45".into()))],
            absolute: false,
        },
        Sample {
            identity: identity(),
            release: "Chernobyl.S01E02E03.1080p.BluRay.x264",
            video: json!({"codec_type":"video","codec_name":"h264","width":1920,"height":1080}),
            audio: json!({"codec_type":"audio","codec_name":"ac3","channels":6}),
            episodes: vec![
                (1, 2, Some("Please Remain Calm".into())),
                (1, 3, Some("Open Wide, O Earth".into())),
            ],
            absolute: false,
        },
    ];
    if kind == "anime" {
        samples.push(Sample {
            identity: TitleIdentity {
                title: "Frieren".into(),
                year: Some(2023),
                tmdb: None,
                imdb: None,
            },
            release: "Frieren.012.1080p.WEB-DL.AAC2.0.H.264-GRP",
            video: json!({"codec_type":"video","codec_name":"h264","width":1920,"height":1080}),
            audio: json!({"codec_type":"audio","codec_name":"aac","channels":2}),
            episodes: vec![(0, 12, Some("A Real Hero".into()))],
            absolute: true,
        });
    }
    samples
}

fn render_samples(kind: &str, scheme: &Scheme) -> Vec<NamingSample> {
    let samples = if episodic(kind) {
        episode_samples(kind)
    } else {
        movie_samples()
    };
    samples
        .iter()
        .map(|sample| {
            let quality = FileQuality::describe(
                &parse(sample.release),
                &json!({"streams":[sample.video,sample.audio]}),
            );
            let values = crate::acquisition_import::naming::values(
                &sample.identity,
                &quality,
                &sample.episodes,
                sample.absolute,
            );
            let folder = scheme.folder.folder(&values);
            let file = scheme.file.file(&values, "mkv");
            NamingSample {
                path: format!("{folder}{}{file}", std::path::MAIN_SEPARATOR),
            }
        })
        .collect()
}

#[utoipa::path(
    post,
    path = "/naming-schemes/{kind}/preview",
    operation_id = "preview_naming_scheme",
    tag = "settings",
    summary = "Preview a file naming scheme",
    description = "Shows sample paths that folder and file name templates would produce, without saving them.",
    params(("kind" = String, Path, max_length = 40)),
    request_body = NamingInput,
    responses((status = 200, description = "OK", body = NamingPreview)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "downloads", "synonyms": ["sample file names"]})))
)]
pub async fn preview(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(kind): Path<String>,
    Json(input): Json<NamingInput>,
) -> ApiResult<Json<NamingPreview>> {
    auth::authenticate(&state, &headers)
        .await?
        .require_admin()?;
    known_kind(&kind)?;
    if input.folder.len() > 500 || input.file.len() > 500 {
        return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_naming_template"));
    }
    Ok(Json(
        match Scheme::parse(&kind, &input.folder, &input.file) {
            Ok(scheme) => NamingPreview {
                samples: render_samples(&kind, &scheme),
                problem: None,
            },
            Err(problem) => NamingPreview {
                samples: Vec::new(),
                problem: Some(problem),
            },
        },
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn standard_schemes_render_our_library_layout() {
        let separator = std::path::MAIN_SEPARATOR;
        let movies = render_samples("movie", &Scheme::standard("movie"));
        assert_eq!(
            movies[0].path,
            format!(
                "Alien (1979) [tmdbid=348] [imdbid=tt0078748]{separator}Alien (1979) [tmdbid=348] [imdbid=tt0078748] - Bluray-4K - Extended HDR - x265 TrueHD Atmos-GRP.mkv"
            )
        );
        assert_eq!(
            movies[1].path,
            format!("Sintel (2010){separator}Sintel (2010) - WEBDL-1080p - h264 AAC.mkv")
        );
        let series = render_samples("series", &Scheme::standard("series"));
        assert_eq!(
            series[1].path,
            format!(
                "Chernobyl (2019) [tmdbid=87108] [imdbid=tt7366338]{separator}Chernobyl (2019) - S01E02-E03 - Please Remain Calm + Open Wide, O Earth [Bluray-1080p][AC3 5.1][x264].mkv"
            )
        );
        let anime = render_samples("anime", &Scheme::standard("anime"));
        assert!(
            anime[2].path.ends_with(
                "Frieren (2023) - E012 - A Real Hero [WEBDL-1080p][AAC 2.0][h264]-GRP.mkv"
            )
        );
    }

    #[test]
    fn custom_schemes_can_use_season_folders_and_short_names() {
        let scheme = Scheme::parse(
            "series",
            "{title} ({year})",
            "Season {season:00}/{title} - S{season:00}E{episode:00}< [{quality}]>",
        )
        .unwrap();
        let separator = std::path::MAIN_SEPARATOR;
        assert_eq!(
            render_samples("series", &scheme)[0].path,
            format!(
                "Chernobyl (2019){separator}Season 01{separator}Chernobyl - S01E01 [WEBDL-4K].mkv"
            )
        );
    }

    #[test]
    fn invalid_templates_name_the_field_and_the_problem() {
        let problem = Scheme::parse("movie", "{title}", "{title} {nope}")
            .err()
            .unwrap();
        assert_eq!(problem.field, "file");
        assert_eq!(problem.code, "unknown_token");
        assert_eq!(problem.detail.as_deref(), Some("nope"));
        let problem = Scheme::parse("series", "{year}", "{episodes}")
            .err()
            .unwrap();
        assert_eq!(problem.field, "folder");
        assert_eq!(problem.code, "missing_token");
    }
}
