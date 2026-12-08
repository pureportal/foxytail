use crate::error::{ApiError, ApiResult};
use axum::http::StatusCode;
use pureportal_billing::{
    CredentialStore, FileCredentialStore, LicenceClient, LicenceState, StoredLicence,
};
use std::path::Path;

pub fn import(
    licence: &LicenceClient,
    directory: &Path,
    contents: &str,
) -> ApiResult<LicenceState> {
    let token = contents.trim();
    let claims = licence
        .verify(token)
        .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "invalid_licence"))?;
    let stored = licence
        .stored()?
        .filter(|stored| stored.holder_id == claims.sub)
        .ok_or(ApiError(StatusCode::CONFLICT, "licence_other_installation"))?;
    FileCredentialStore::in_data_dir(directory)
        .save(&StoredLicence {
            token: Some(token.to_owned()),
            ..stored
        })
        .map_err(pureportal_billing::BillingError::from)?;
    Ok(licence.current()?)
}
