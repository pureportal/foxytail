use super::{VERSION, deliver, file_size, unreadable};
use crate::{AppState, error::ApiResult};
use axum::{
    Json,
    extract::{Path, Request, State},
    response::Response,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{io::Read, path::PathBuf};
use tokio::sync::OnceCell;

const fn number(value: &str) -> u32 {
    match u32::from_str_radix(value, 10) {
        Ok(number) => number,
        Err(_) => panic!("The package version must be numeric"),
    }
}

const VERSION_CODE: u32 = number(env!("CARGO_PKG_VERSION_MAJOR")) * 1_000_000
    + number(env!("CARGO_PKG_VERSION_MINOR")) * 1_000
    + number(env!("CARGO_PKG_VERSION_PATCH"));

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Variant {
    Phone,
    Tv,
}

impl Variant {
    fn name(self) -> &'static str {
        match self {
            Self::Phone => "phone",
            Self::Tv => "tv",
        }
    }
}

#[derive(Serialize)]
pub struct AndroidUpdate {
    version: &'static str,
    version_code: u32,
    size: u64,
    sha256: String,
    download_path: String,
}

pub(crate) struct AndroidPackages {
    root: PathBuf,
    phone_checksum: OnceCell<String>,
    tv_checksum: OnceCell<String>,
}

impl AndroidPackages {
    pub(crate) fn new(root: PathBuf) -> Self {
        Self {
            root,
            phone_checksum: OnceCell::new(),
            tv_checksum: OnceCell::new(),
        }
    }

    fn package(&self, variant: Variant) -> PathBuf {
        self.root
            .join(format!("foxytail-{VERSION}-android-{}.apk", variant.name()))
    }

    async fn update(&self, variant: Variant) -> std::io::Result<Option<AndroidUpdate>> {
        let package = self.package(variant);
        let Some(size) = file_size(&package).await? else {
            return Ok(None);
        };
        let checksum = match variant {
            Variant::Phone => &self.phone_checksum,
            Variant::Tv => &self.tv_checksum,
        };
        let sha256 = checksum
            .get_or_try_init(|| async {
                tokio::task::spawn_blocking(move || checksum_of(&package))
                    .await
                    .map_err(std::io::Error::other)?
            })
            .await?;
        Ok(Some(AndroidUpdate {
            version: VERSION,
            version_code: VERSION_CODE,
            size,
            sha256: sha256.clone(),
            download_path: format!(
                "/api/v1/app-updates/android/{}/{VERSION}/apk",
                variant.name()
            ),
        }))
    }
}

fn checksum_of(package: &std::path::Path) -> std::io::Result<String> {
    let mut file = std::fs::File::open(package)?;
    let mut digest = Sha256::new();
    let mut chunk = vec![0; 256 * 1024];
    loop {
        match file.read(&mut chunk)? {
            0 => return Ok(hex::encode(digest.finalize())),
            length => digest.update(&chunk[..length]),
        }
    }
}

pub async fn latest(
    State(state): State<AppState>,
    Path(variant): Path<Variant>,
) -> ApiResult<Json<Option<AndroidUpdate>>> {
    let update = state.android_packages.update(variant).await;
    Ok(Json(update.map_err(unreadable)?))
}

pub async fn download(
    State(state): State<AppState>,
    Path((variant, version)): Path<(Variant, String)>,
    request: Request,
) -> ApiResult<Response> {
    deliver(&state.android_packages.package(variant), &version, request).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn describes_the_package_in_the_form_installed_apps_read() {
        let directory = tempfile::tempdir().unwrap();
        let packages = AndroidPackages::new(directory.path().to_owned());
        assert!(packages.update(Variant::Tv).await.unwrap().is_none());

        std::fs::write(packages.package(Variant::Tv), b"apk").unwrap();
        let update = packages.update(Variant::Tv).await.unwrap().unwrap();
        assert_eq!(
            serde_json::to_value(update).unwrap(),
            serde_json::json!({
                "version": VERSION,
                "version_code": VERSION_CODE,
                "size": 3,
                "sha256": hex::encode(Sha256::digest(b"apk")),
                "download_path": format!("/api/v1/app-updates/android/tv/{VERSION}/apk"),
            })
        );
        assert!(packages.update(Variant::Phone).await.unwrap().is_none());
    }
}
