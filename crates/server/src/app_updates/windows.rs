use super::{VERSION, deliver, file_size, unreadable};
use crate::{
    AppState,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::{Path, Request, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
};
use serde::{Deserialize, Serialize};
use std::path::{Path as FilePath, PathBuf};

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Installer {
    Nsis,
    Msi,
}

impl Installer {
    fn name(self) -> &'static str {
        match self {
            Self::Nsis => "nsis",
            Self::Msi => "msi",
        }
    }

    fn package(self, root: &FilePath) -> PathBuf {
        root.join(match self {
            Self::Nsis => format!("foxytail-{VERSION}-windows-x64-setup.exe"),
            Self::Msi => format!("foxytail-{VERSION}-windows-x64.msi"),
        })
    }
}

#[derive(Serialize)]
pub struct WindowsUpdate {
    version: &'static str,
    url: String,
    signature: String,
    size: u64,
}

async fn signed_package(
    root: &FilePath,
    installer: Installer,
) -> std::io::Result<Option<(u64, String)>> {
    let package = installer.package(root);
    let Some(size) = file_size(&package).await? else {
        return Ok(None);
    };
    let signature = package.with_added_extension("sig");
    match tokio::fs::read_to_string(signature).await {
        Ok(signature) => Ok(Some((size, signature.trim().to_owned()))),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
    }
}

pub async fn latest(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(installer): Path<Installer>,
) -> ApiResult<Response> {
    let Some((size, signature)) = signed_package(&state.config.apps_root, installer)
        .await
        .map_err(unreadable)?
    else {
        return Ok(StatusCode::NO_CONTENT.into_response());
    };
    let url = state
        .config
        .public_origin(&headers)
        .filter(|url| url.scheme() == "https")
        .and_then(|origin| {
            origin
                .join(&format!(
                    "/api/v1/app-updates/windows/{}/{VERSION}/installer",
                    installer.name()
                ))
                .ok()
        })
        .ok_or(ApiError(StatusCode::BAD_REQUEST, "https_required"))?;
    Ok(Json(WindowsUpdate {
        version: VERSION,
        url: url.to_string(),
        signature,
        size,
    })
    .into_response())
}

pub async fn download(
    State(state): State<AppState>,
    Path((installer, version)): Path<(Installer, String)>,
    request: Request,
) -> ApiResult<Response> {
    deliver(
        &installer.package(&state.config.apps_root),
        &version,
        request,
    )
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn offers_an_installer_only_with_its_signature() {
        let directory = tempfile::tempdir().unwrap();
        let root = directory.path();
        for installer in [Installer::Nsis, Installer::Msi] {
            assert!(signed_package(root, installer).await.unwrap().is_none());
            let package = installer.package(root);
            std::fs::write(&package, b"installer").unwrap();
            assert!(signed_package(root, installer).await.unwrap().is_none());
            std::fs::write(package.with_added_extension("sig"), "signature\n").unwrap();
            assert_eq!(
                signed_package(root, installer).await.unwrap(),
                Some((9, "signature".to_owned()))
            );
        }
    }
}
