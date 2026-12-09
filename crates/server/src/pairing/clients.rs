use crate::error::{ApiError, ApiResult};
use axum::http::StatusCode;
use url::Url;

const TELEVISION_ID: &str = "foxytail-tv";
const ANDROID_ID: &str = "foxytail-android";
const WINDOWS_ID: &str = "foxytail-windows";
const ANDROID_REDIRECT: &str = "net.foxytail.media:/oauth/callback";

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) enum Client {
    Television,
    Android,
    Windows,
}

impl Client {
    pub(crate) fn parse(id: &str) -> ApiResult<Self> {
        match id {
            TELEVISION_ID => Ok(Self::Television),
            ANDROID_ID => Ok(Self::Android),
            WINDOWS_ID => Ok(Self::Windows),
            _ => Err(ApiError(StatusCode::UNAUTHORIZED, "invalid_client")),
        }
    }

    pub(crate) fn device(id: &str) -> ApiResult<Self> {
        Self::parse(id).and_then(|client| {
            if client == Self::Television {
                Ok(client)
            } else {
                Err(ApiError(StatusCode::BAD_REQUEST, "unauthorized_client"))
            }
        })
    }

    pub(crate) fn native(id: &str) -> ApiResult<Self> {
        Self::parse(id).and_then(|client| {
            if client == Self::Television {
                Err(ApiError(StatusCode::BAD_REQUEST, "unauthorized_client"))
            } else {
                Ok(client)
            }
        })
    }

    pub(crate) fn id(self) -> &'static str {
        match self {
            Self::Television => TELEVISION_ID,
            Self::Android => ANDROID_ID,
            Self::Windows => WINDOWS_ID,
        }
    }

    pub(crate) fn name(self) -> &'static str {
        match self {
            Self::Television => "Foxytail TV",
            Self::Android => "Foxytail for Android",
            Self::Windows => "Foxytail for Windows",
        }
    }

    pub(crate) fn scope(self) -> &'static str {
        match self {
            Self::Television => "playback",
            Self::Android | Self::Windows => "account",
        }
    }

    pub(crate) fn administration(self) -> bool {
        self != Self::Television
    }

    pub(crate) fn accepts_redirect(self, uri: &str) -> bool {
        match self {
            Self::Television => false,
            Self::Android => uri == ANDROID_REDIRECT,
            Self::Windows => Url::parse(uri).is_ok_and(|url| {
                url.scheme() == "http"
                    && url.host_str() == Some("127.0.0.1")
                    && url.port().is_some()
                    && url.path() == "/callback"
                    && url.query().is_none()
                    && url.fragment().is_none()
                    && url.username().is_empty()
                    && url.password().is_none()
            }),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::Client;

    #[test]
    fn only_the_television_app_uses_the_device_grant() {
        assert_eq!(Client::device("foxytail-tv").unwrap(), Client::Television);
        assert_eq!(
            Client::device("foxytail-android").unwrap_err().1,
            "unauthorized_client"
        );
        assert_eq!(
            Client::device("foxytail-web").unwrap_err().1,
            "invalid_client"
        );
        assert_eq!(
            Client::native("foxytail-tv").unwrap_err().1,
            "unauthorized_client"
        );
    }

    #[test]
    fn native_apps_redirect_only_to_their_own_callbacks() {
        assert!(Client::Android.accepts_redirect("net.foxytail.media:/oauth/callback"));
        assert!(!Client::Android.accepts_redirect("https://evil.example/oauth/callback"));
        assert!(Client::Windows.accepts_redirect("http://127.0.0.1:49152/callback"));
        assert!(!Client::Windows.accepts_redirect("http://127.0.0.1/callback"));
        assert!(!Client::Windows.accepts_redirect("http://localhost:49152/callback"));
        assert!(!Client::Windows.accepts_redirect("http://127.0.0.1:49152/callback?next=1"));
        assert!(!Client::Windows.accepts_redirect("https://127.0.0.1:49152/callback"));
        assert!(!Client::Television.accepts_redirect("http://127.0.0.1:49152/callback"));
    }
}
