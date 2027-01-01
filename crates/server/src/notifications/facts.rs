use super::{Notification, NotificationKind};
use crate::requests::scope::RequestScope;
use chrono::{DateTime, NaiveDate, Utc};
use pureportal_ai::Provider;
use serde::Deserialize;
use sqlx::types::Json;
use uuid::Uuid;

pub(super) const SELECT: &str = "SELECT n.id,n.kind,n.created_at,n.read_at IS NOT NULL AS read,n.episodes,n.request_id,n.ai_provider,n.renew_by,r.kind AS media,r.scope,
    coalesce(r.title,s.title) AS title,
    coalesce(r.source_metadata->'fields'->>'poster_file',(SELECT t.source->'fields'->>'poster_file' FROM tracked_series t WHERE t.tmdb_id=s.external_ids->'tmdb:tv'->>'id')) AS poster,
    (SELECT m.movie_id FROM request_items ri JOIN movie_items m ON m.item_id=ri.item_id WHERE n.kind='ready' AND ri.request_id=n.request_id ORDER BY m.movie_id LIMIT 1) AS movie_id,
    coalesce(n.series_id,(SELECT e.series_id FROM request_items ri JOIN tv_episode_items m ON m.item_id=ri.item_id JOIN tv_episodes e ON e.id=m.episode_id WHERE n.kind='ready' AND ri.request_id=n.request_id ORDER BY e.series_id LIMIT 1)) AS series_id,
    (SELECT string_agg(p.name,', ' ORDER BY i.created_at,p.id) FROM request_interests i JOIN profiles p ON p.id=i.profile_id WHERE i.request_id=n.request_id) AS requested_by
    FROM notifications n LEFT JOIN requests r ON r.id=n.request_id LEFT JOIN tv_series s ON s.id=n.series_id";

#[derive(Deserialize)]
pub(super) struct ArrivedEpisode {
    season: Option<i32>,
    number: Option<i32>,
    title: Option<String>,
}

#[derive(sqlx::FromRow)]
pub(super) struct Facts {
    id: Uuid,
    kind: NotificationKind,
    created_at: DateTime<Utc>,
    read: bool,
    episodes: Json<Vec<ArrivedEpisode>>,
    request_id: Option<Uuid>,
    media: Option<String>,
    scope: Option<Json<RequestScope>>,
    title: Option<String>,
    ai_provider: Option<String>,
    renew_by: Option<NaiveDate>,
    poster: Option<String>,
    movie_id: Option<Uuid>,
    series_id: Option<Uuid>,
    requested_by: Option<String>,
}

fn ready(media: &str) -> &'static str {
    match media {
        "music" => "Ready to play",
        media if crate::books::is_book_kind(media) => "Ready to read",
        _ => "Ready to watch",
    }
}

fn part(scope: &RequestScope) -> Option<String> {
    match *scope {
        RequestScope::Title => None,
        RequestScope::Season { season: 0 } => Some("Specials".into()),
        RequestScope::Season { season } => Some(format!("Season {season}")),
        RequestScope::Episode { season, episode } => {
            Some(format!("Season {season}, episode {episode}"))
        }
        RequestScope::AbsoluteEpisode { episode } => Some(format!("Episode {episode}")),
    }
}

fn arrived(episodes: &[ArrivedEpisode]) -> String {
    let [episode] = episodes else {
        return format!("{} new episodes", episodes.len());
    };
    let position = match (episode.season, episode.number) {
        (Some(season), Some(number)) => format!("Season {season}, episode {number}"),
        (_, Some(number)) => format!("Episode {number}"),
        _ => "New episode".into(),
    };
    match &episode.title {
        Some(title) => format!("{position} · {title}"),
        None => position,
    }
}

impl Facts {
    fn title(&self) -> String {
        match self.ai_provider.as_deref().and_then(Provider::from_id) {
            Some(provider) => format!("{} sign-in ends soon", provider.label()),
            None => self.title.clone().unwrap_or_default(),
        }
    }

    fn text(&self) -> String {
        let news = match self.kind {
            NotificationKind::NewEpisode => return arrived(&self.episodes),
            NotificationKind::Ready => ready(self.media.as_deref().unwrap_or_default()).to_owned(),
            NotificationKind::Approval => match &self.requested_by {
                Some(names) => format!("Requested by {names}"),
                None => "Needs your approval".into(),
            },
            NotificationKind::SignInEnding => {
                return self
                    .renew_by
                    .map(|day| day.format("Sign in again by %B %-d").to_string())
                    .unwrap_or_default();
            }
        };
        match self.scope.as_ref().and_then(|scope| part(scope)) {
            Some(part) => format!("{part} · {news}"),
            None => news,
        }
    }
}

impl From<Facts> for Notification {
    fn from(facts: Facts) -> Self {
        Self {
            id: facts.id,
            kind: facts.kind,
            text: facts.text(),
            title: facts.title(),
            poster: facts.poster,
            movie_id: facts.movie_id,
            series_id: facts.series_id,
            request_id: facts.request_id,
            created_at: facts.created_at,
            read: facts.read,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn facts(kind: NotificationKind) -> Facts {
        Facts {
            id: Uuid::new_v4(),
            kind,
            created_at: Utc::now(),
            read: false,
            episodes: Json(Vec::new()),
            request_id: None,
            media: Some("series".into()),
            scope: Some(Json(RequestScope::Title)),
            title: Some("Severance".into()),
            ai_provider: None,
            renew_by: None,
            poster: None,
            movie_id: None,
            series_id: None,
            requested_by: None,
        }
    }

    fn episode(season: Option<i32>, number: i32, title: Option<&str>) -> ArrivedEpisode {
        ArrivedEpisode {
            season,
            number: Some(number),
            title: title.map(str::to_owned),
        }
    }

    #[test]
    fn finished_requests_name_what_can_be_opened() {
        let mut request = facts(NotificationKind::Ready);
        assert_eq!(request.text(), "Ready to watch");
        request.scope = Some(Json(RequestScope::Season { season: 2 }));
        assert_eq!(request.text(), "Season 2 · Ready to watch");
        request.media = Some("comic".into());
        request.scope = Some(Json(RequestScope::Title));
        assert_eq!(request.text(), "Ready to read");
    }

    #[test]
    fn approvals_name_who_asked() {
        let mut request = facts(NotificationKind::Approval);
        assert_eq!(request.text(), "Needs your approval");
        request.requested_by = Some("Mia, Tom".into());
        assert_eq!(request.text(), "Requested by Mia, Tom");
    }

    #[test]
    fn an_ending_sign_in_names_the_provider_and_the_day() {
        let mut sign_in = facts(NotificationKind::SignInEnding);
        sign_in.title = None;
        sign_in.ai_provider = Some("claude".into());
        sign_in.renew_by = NaiveDate::from_ymd_opt(2027, 1, 26);
        assert_eq!(sign_in.title(), "Claude Code sign-in ends soon");
        assert_eq!(sign_in.text(), "Sign in again by January 26");
    }

    #[test]
    fn several_new_episodes_are_counted() {
        let mut series = facts(NotificationKind::NewEpisode);
        series.scope = None;
        series.episodes = Json(vec![episode(Some(2), 5, Some("Trojan's Horse"))]);
        assert_eq!(series.text(), "Season 2, episode 5 · Trojan's Horse");
        series.episodes = Json(vec![episode(None, 1071, None)]);
        assert_eq!(series.text(), "Episode 1071");
        series.episodes = Json(vec![episode(Some(2), 5, None), episode(Some(2), 6, None)]);
        assert_eq!(series.text(), "2 new episodes");
    }
}
