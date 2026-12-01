use super::super::{
    models::{ReleasePolicy, UpgradeBaseline},
    quality::{self, FileCondition, PackFit},
    release_name::{self, ReleaseTraits},
};
use crate::{
    acquisition_import::naming,
    error::{ApiError, ApiResult},
    metadata::providers::Patch,
    wanted::models::resolution_class,
};
use axum::http::StatusCode;
use serde_json::Value;
use std::path::Path;
use uuid::Uuid;

type OwnedFile = (String, Option<String>, Value, i64, Option<i16>);

pub(super) struct Owned {
    files: Vec<(ReleaseTraits, u64)>,
    source: Option<Patch>,
}

pub(super) async fn load(connection: &mut sqlx::PgConnection, request: Uuid) -> ApiResult<Owned> {
    let rows: Vec<OwnedFile> = sqlx::query_as("SELECT f.path,(SELECT c.release->>'title' FROM import_journal j JOIN acquisitions a ON a.id=j.acquisition_id JOIN release_candidates c ON c.id=a.release_id WHERE j.destination=f.path AND j.asset_kind='media'),f.probe,f.size,f.video_resolution FROM request_upgrade_files s JOIN media_files f ON f.id=s.file_id WHERE s.request_id=$1")
        .bind(request)
        .fetch_all(&mut *connection)
        .await?;
    let source: Option<Value> =
        sqlx::query_scalar("SELECT source_metadata FROM requests WHERE id=$1")
            .bind(request)
            .fetch_one(&mut *connection)
            .await?;
    let source = source
        .map(serde_json::from_value)
        .transpose()
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "invalid_request_source"))?;
    let files = rows
        .into_iter()
        .map(|(path, release, probe, size, resolution)| {
            let name = release
                .filter(|title| !release_name::parse(title).is_pack())
                .unwrap_or_else(|| {
                    Path::new(&path)
                        .file_stem()
                        .map(|stem| stem.to_string_lossy().into_owned())
                        .unwrap_or_default()
                });
            let traits = naming::file_traits(
                &name,
                &probe,
                resolution.map(|value| resolution_class(value as u16)),
            );
            (traits, size as u64)
        })
        .collect();
    Ok(Owned { files, source })
}

impl Owned {
    fn context<'a>(&'a self, policy: &'a ReleasePolicy) -> quality::Context<'a> {
        let field = |name: &str| self.source.as_ref().map(|source| &source.fields[name]);
        quality::Context {
            policy,
            original_language: field("original_language")
                .and_then(Value::as_str)
                .and_then(crate::languages::language_code),
            runtime_minutes: field("runtime")
                .and_then(Value::as_u64)
                .map(|minutes| minutes as u32),
            title_year: field("year").and_then(Value::as_u64),
            pack_fit: PackFit::NotApplicable,
        }
    }

    pub(super) fn baseline(&self, policy: &ReleasePolicy) -> ApiResult<UpgradeBaseline> {
        let context = self.context(policy);
        self.files
            .iter()
            .map(|(traits, size)| quality::baseline(traits, *size, &context))
            .max_by_key(|baseline| (baseline.resolution, baseline.score))
            .ok_or(ApiError(StatusCode::CONFLICT, "upgrade_source_missing"))
    }

    pub(super) fn condition(&self, policy: &ReleasePolicy) -> FileCondition {
        let context = self.context(policy);
        self.files
            .iter()
            .map(|(traits, size)| quality::condition(traits, *size, &context))
            .min()
            .unwrap_or(FileCondition::Fair)
    }
}
