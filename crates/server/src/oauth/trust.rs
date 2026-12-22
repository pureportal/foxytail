use pureportal_api::oauth::TrustLine;
use serde::Serialize;
use utoipa::ToSchema;

#[derive(Serialize, ToSchema)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Trust {
    Verified {
        domain: String,
    },
    Desktop,
    Unverified {
        #[serde(rename = "redirectHost")]
        redirect_host: String,
    },
}

impl From<TrustLine> for Trust {
    fn from(trust: TrustLine) -> Self {
        match trust {
            TrustLine::Verified { domain } => Trust::Verified { domain },
            TrustLine::Desktop => Trust::Desktop,
            TrustLine::Unverified { redirect_host } => Trust::Unverified { redirect_host },
        }
    }
}
