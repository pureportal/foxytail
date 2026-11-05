use super::{AndroidUpdate, upstream_error};
use crate::error::{ApiError, ApiResult};
use axum::http::StatusCode;
use serde::Deserialize;

#[derive(Clone, Deserialize)]
pub(super) struct Release {
    pub tag_name: String,
    pub draft: bool,
    pub prerelease: bool,
    assets: Vec<Asset>,
}

#[derive(Clone, Deserialize)]
pub(super) struct Asset {
    pub id: u64,
    name: String,
    pub size: u64,
    state: String,
    digest: Option<String>,
}

pub(super) fn validate_variant(variant: &str) -> ApiResult<()> {
    if matches!(variant, "phone" | "tv") {
        Ok(())
    } else {
        Err(ApiError(StatusCode::BAD_REQUEST, "invalid_app_variant"))
    }
}

pub(super) fn version_code(version: &str) -> Option<u32> {
    let parts = version
        .split('.')
        .map(|part| {
            if part.is_empty()
                || (part.len() > 1 && part.starts_with('0'))
                || !part.bytes().all(|b| b.is_ascii_digit())
            {
                return None;
            }
            part.parse::<u32>().ok()
        })
        .collect::<Option<Vec<_>>>()?;
    if parts.len() != 3 || parts[1] > 999 || parts[2] > 999 {
        return None;
    }
    let code = parts[0]
        .checked_mul(1_000_000)?
        .checked_add(parts[1] * 1000 + parts[2])?;
    (code > 0 && code <= 2_100_000_000).then_some(code)
}

impl Release {
    pub(super) fn windows(&self, installer: &str) -> ApiResult<Option<(String, Asset, Asset)>> {
        let extension = match installer {
            "nsis" => "-setup.exe",
            "msi" => ".msi",
            _ => return Err(ApiError(StatusCode::BAD_REQUEST, "invalid_app_variant")),
        };
        if self.draft || self.prerelease {
            return Ok(None);
        }
        let version = self
            .tag_name
            .strip_prefix('v')
            .filter(|version| version_code(version).is_some())
            .ok_or_else(upstream_error)?;
        let name = format!("foxytail-{version}-windows-x64{extension}");
        let find = |name: &str, max_size| -> ApiResult<Option<Asset>> {
            let mut assets = self.assets.iter().filter(|asset| asset.name == name);
            let Some(asset) = assets.next() else {
                return Ok(None);
            };
            if assets.next().is_some()
                || asset.id == 0
                || asset.state != "uploaded"
                || !(1..=max_size).contains(&asset.size)
            {
                return Err(upstream_error());
            }
            Ok(Some(asset.clone()))
        };
        match (
            find(&name, 512 * 1024 * 1024)?,
            find(&format!("{name}.sig"), 16384)?,
        ) {
            (Some(asset), Some(signature)) => Ok(Some((version.to_owned(), asset, signature))),
            _ => Ok(None),
        }
    }

    pub(super) fn select(&self, variant: &str) -> ApiResult<Option<(u64, AndroidUpdate)>> {
        validate_variant(variant)?;
        if self.draft || self.prerelease {
            return Ok(None);
        }
        let version = self.tag_name.strip_prefix('v').ok_or_else(upstream_error)?;
        let version_code = version_code(version).ok_or_else(upstream_error)?;
        let name = format!("foxytail-{version}-android-{variant}.apk");
        let mut assets = self.assets.iter().filter(|asset| asset.name == name);
        let Some(asset) = assets.next() else {
            return Ok(None);
        };
        if assets.next().is_some()
            || asset.id == 0
            || asset.state != "uploaded"
            || !(1..=512 * 1024 * 1024).contains(&asset.size)
        {
            return Err(upstream_error());
        }
        let sha256 = asset
            .digest
            .as_deref()
            .and_then(|digest| digest.strip_prefix("sha256:"))
            .filter(|digest| digest.len() == 64 && digest.bytes().all(|c| c.is_ascii_hexdigit()))
            .ok_or_else(upstream_error)?;
        Ok(Some((
            asset.id,
            AndroidUpdate {
                version: version.to_owned(),
                version_code,
                size: asset.size,
                sha256: sha256.to_ascii_lowercase(),
                download_path: format!("/api/v1/app-updates/android/{variant}/{version}/apk"),
            },
        )))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn release() -> Release {
        serde_json::from_value(json!({"tag_name":"v0.9.1", "draft":false, "prerelease":false, "assets":[
            {"id":1,"name":"foxytail-0.9.1-android-phone.apk","state":"uploaded","size":100,"digest":format!("sha256:{}", "a".repeat(64))},
            {"id":2,"name":"foxytail-0.9.1-android-tv.apk","state":"uploaded","size":200,"digest":format!("sha256:{}", "b".repeat(64))}
        ]})).unwrap()
    }

    #[test]
    fn windows_requires_the_matching_signed_installer() {
        let mut release: Release = serde_json::from_value(json!({"tag_name":"v0.9.0", "draft":false, "prerelease":false, "assets":[
            {"id":1,"name":"foxytail-0.9.0-windows-x64-setup.exe","state":"uploaded","size":100},
            {"id":2,"name":"foxytail-0.9.0-windows-x64-setup.exe.sig","state":"uploaded","size":400},
            {"id":3,"name":"foxytail-0.9.0-windows-x64.msi","state":"uploaded","size":200},
            {"id":4,"name":"foxytail-0.9.0-windows-x64.msi.sig","state":"uploaded","size":400}
        ]})).unwrap();
        assert_eq!(release.windows("nsis").unwrap().unwrap().1.id, 1);
        assert_eq!(release.windows("msi").unwrap().unwrap().1.id, 3);
        assert!(release.windows("../msi").is_err());
        release.assets.pop();
        assert!(release.windows("msi").unwrap().is_none());
        release.assets.push(release.assets[0].clone());
        assert!(release.windows("nsis").is_err());
        release.prerelease = true;
        assert!(release.windows("nsis").unwrap().is_none());
    }

    #[test]
    fn selects_only_the_matching_variant_and_version() {
        let (asset, update) = release().select("tv").unwrap().unwrap();
        assert_eq!(asset, 2);
        assert_eq!(update.version_code, 9001);
        assert_eq!(
            update.download_path,
            "/api/v1/app-updates/android/tv/0.9.1/apk"
        );
        assert_eq!(release().select("phone").unwrap().unwrap().0, 1);
        assert!(release().select("../tv").is_err());
        let mut wrong = release();
        wrong.tag_name = "v0.9.2".into();
        assert!(wrong.select("tv").unwrap().is_none());
    }

    #[test]
    fn excludes_unpublished_releases_and_rejects_unverified_assets() {
        let mut value = release();
        value.draft = true;
        assert!(value.select("tv").unwrap().is_none());
        value.draft = false;
        value.prerelease = true;
        assert!(value.select("tv").unwrap().is_none());
        value.prerelease = false;
        value.assets[1].digest = None;
        assert!(value.select("tv").is_err());
        let mut value = release();
        value.assets[1].size = 513 * 1024 * 1024;
        assert!(value.select("tv").is_err());
        let mut value = release();
        value.assets.push(value.assets[1].clone());
        assert!(value.select("tv").is_err());
    }

    #[test]
    fn version_codes_are_canonical_and_ordered() {
        assert!(version_code("0.10.0") > version_code("0.9.999"));
        assert_eq!(version_code("1.2.3"), Some(1_002_003));
        for value in [
            "0.0.0",
            "1.1000.0",
            "1.0.1000",
            "01.0.0",
            "1.0.0-beta",
            "1.0",
            "1.0.0/../",
            "99999999.0.0",
            "+1.0.0",
        ] {
            assert_eq!(version_code(value), None, "{value}");
        }
    }
}
