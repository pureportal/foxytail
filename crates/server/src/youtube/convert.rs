use super::models::{
    VideoRecord, YoutubeChannel, YoutubeChapter, YoutubeLive, YoutubePlaylist, YoutubeVideo,
};
use chrono::{DateTime, Utc};
use regex::Regex;
use serde_json::Value;
use std::sync::LazyLock;

static CHAPTER: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^\s*[\[(]?((?:\d{1,2}:)?\d{1,2}:\d{2})[\])]?\s*(?:[-–—:|·•]\s*)?(.+?)\s*$")
        .expect("valid chapter pattern")
});

pub(super) fn text(value: &Value) -> Option<String> {
    value
        .as_str()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_owned)
}

pub(super) fn count(value: &Value) -> Option<i64> {
    value
        .as_str()
        .and_then(|value| value.parse().ok())
        .or_else(|| value.as_i64())
}

pub(super) fn date(value: &Value) -> Option<DateTime<Utc>> {
    value
        .as_str()
        .and_then(|value| DateTime::parse_from_rfc3339(value).ok())
        .map(|value| value.with_timezone(&Utc))
}

pub(super) fn thumbnail(thumbnails: &Value) -> Option<String> {
    ["maxres", "standard", "high", "medium", "default"]
        .into_iter()
        .find_map(|size| text(&thumbnails[size]["url"]))
}

fn avatar(thumbnails: &Value) -> Option<String> {
    ["high", "medium", "default"]
        .into_iter()
        .find_map(|size| text(&thumbnails[size]["url"]))
}

pub(super) fn duration(value: &str) -> Option<i64> {
    let rest = value.strip_prefix('P')?;
    let (days, time) = match rest.split_once('T') {
        Some((days, time)) => (days, time),
        None => (rest, ""),
    };
    let mut total = 0i64;
    let mut number = String::new();
    for (part, units) in [(days, "W:604800 D:86400"), (time, "H:3600 M:60 S:1")] {
        for character in part.chars() {
            if character.is_ascii_digit() {
                number.push(character);
                continue;
            }
            let factor = units.split(' ').find_map(|unit| {
                let (name, factor) = unit.split_once(':')?;
                (name.starts_with(character)).then(|| factor.parse::<i64>().ok())?
            })?;
            total = total.checked_add(number.parse::<i64>().ok()?.checked_mul(factor)?)?;
            number.clear();
        }
    }
    number.is_empty().then_some(total)
}

fn timestamp(value: &str) -> Option<i64> {
    value.split(':').try_fold(0i64, |total, part| {
        Some(total * 60 + part.parse::<i64>().ok()?)
    })
}

pub(super) fn chapters(description: &str) -> Vec<YoutubeChapter> {
    let found: Vec<YoutubeChapter> = description
        .lines()
        .filter_map(|line| {
            let captures = CHAPTER.captures(line)?;
            Some(YoutubeChapter {
                start_seconds: timestamp(captures.get(1)?.as_str())?,
                title: captures.get(2)?.as_str().chars().take(120).collect(),
            })
        })
        .collect();
    let ordered = found
        .windows(2)
        .all(|pair| pair[1].start_seconds >= pair[0].start_seconds + 10);
    if found.len() >= 3 && found[0].start_seconds == 0 && ordered {
        found
    } else {
        Vec::new()
    }
}

fn live(snippet: &Value) -> YoutubeLive {
    match snippet["liveBroadcastContent"].as_str() {
        Some("live") => YoutubeLive::Live,
        Some("upcoming") => YoutubeLive::Upcoming,
        _ => YoutubeLive::None,
    }
}

pub(super) fn video(item: &Value) -> Option<VideoRecord> {
    let id = text(&item["id"])?;
    let snippet = &item["snippet"];
    let description = snippet["description"]
        .as_str()
        .unwrap_or_default()
        .to_owned();
    Some(VideoRecord {
        video: YoutubeVideo {
            title: text(&snippet["title"])?,
            channel_id: text(&snippet["channelId"])?,
            channel_title: text(&snippet["channelTitle"]).unwrap_or_default(),
            channel_avatar: None,
            thumbnail: thumbnail(&snippet["thumbnails"]),
            published_at: date(&snippet["publishedAt"]),
            duration_seconds: item["contentDetails"]["duration"]
                .as_str()
                .and_then(duration)
                .filter(|seconds| *seconds > 0),
            view_count: count(&item["statistics"]["viewCount"]),
            live: live(snippet),
            scheduled_at: date(&item["liveStreamingDetails"]["scheduledStartTime"]),
            progress_seconds: None,
            watched: false,
            id,
        },
        chapters: chapters(&description),
        description,
        like_count: count(&item["statistics"]["likeCount"]),
        comment_count: count(&item["statistics"]["commentCount"]),
        tags: snippet["tags"]
            .as_array()
            .map(|tags| tags.iter().filter_map(text).take(20).collect())
            .unwrap_or_default(),
        embeddable: item["status"]["embeddable"].as_bool().unwrap_or(true),
    })
}

pub(super) fn channel(item: &Value) -> Option<YoutubeChannel> {
    let snippet = &item["snippet"];
    Some(YoutubeChannel {
        id: text(&item["id"])?,
        title: text(&snippet["title"])?,
        avatar: avatar(&snippet["thumbnails"]),
        handle: text(&snippet["customUrl"]),
        description: text(&snippet["description"]),
        banner: text(&item["brandingSettings"]["image"]["bannerExternalUrl"]),
        subscriber_count: (!item["statistics"]["hiddenSubscriberCount"]
            .as_bool()
            .unwrap_or(false))
        .then(|| count(&item["statistics"]["subscriberCount"]))
        .flatten(),
        video_count: count(&item["statistics"]["videoCount"]),
    })
}

pub(super) fn subscribed_channel(item: &Value) -> Option<YoutubeChannel> {
    let snippet = &item["snippet"];
    Some(YoutubeChannel {
        id: text(&snippet["resourceId"]["channelId"])?,
        title: text(&snippet["title"])?,
        avatar: avatar(&snippet["thumbnails"]),
        handle: None,
        description: text(&snippet["description"]),
        banner: None,
        subscriber_count: None,
        video_count: None,
    })
}

pub(super) fn playlist(item: &Value) -> Option<YoutubePlaylist> {
    let snippet = &item["snippet"];
    Some(YoutubePlaylist {
        id: text(&item["id"]).or_else(|| text(&item["id"]["playlistId"]))?,
        title: text(&snippet["title"])?,
        channel_id: text(&snippet["channelId"]),
        channel_title: text(&snippet["channelTitle"]),
        thumbnail: thumbnail(&snippet["thumbnails"]),
        item_count: count(&item["contentDetails"]["itemCount"]),
        description: text(&snippet["description"]),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn durations_follow_iso_8601() {
        assert_eq!(duration("PT4M13S"), Some(253));
        assert_eq!(duration("PT1H2M3S"), Some(3723));
        assert_eq!(duration("P1DT2H"), Some(93_600));
        assert_eq!(duration("PT45S"), Some(45));
        assert_eq!(duration("P0D"), Some(0));
        assert_eq!(duration("PT4X"), None);
        assert_eq!(duration("4M"), None);
    }

    #[test]
    fn chapters_require_a_complete_outline() {
        let description =
            "Intro text\n0:00 Intro\n1:05 - Setup\n(12:30) Results\n1:02:03 Outro\nThanks";
        let found = chapters(description);
        assert_eq!(
            found
                .iter()
                .map(|chapter| chapter.start_seconds)
                .collect::<Vec<_>>(),
            vec![0, 65, 750, 3723]
        );
        assert_eq!(found[1].title, "Setup");
        assert!(chapters("0:00 Intro\n1:00 Middle").is_empty());
        assert!(chapters("0:10 Late\n1:00 Middle\n2:00 End").is_empty());
        assert!(chapters("0:00 A\n0:05 B\n1:00 C").is_empty());
    }

    #[test]
    fn videos_keep_the_best_artwork_and_counts() {
        let record = video(&json!({
            "id": "dQw4w9WgXcQ",
            "snippet": {
                "title": "Song",
                "channelId": "UCuAXFkgsw1L7xaCfnd5JJOw",
                "channelTitle": "Artist",
                "publishedAt": "2009-10-25T06:57:33Z",
                "liveBroadcastContent": "none",
                "thumbnails": {"medium": {"url": "https://i.ytimg.com/m.jpg"}, "maxres": {"url": "https://i.ytimg.com/x.jpg"}},
                "tags": ["one", " ", "two"]
            },
            "contentDetails": {"duration": "PT3M33S"},
            "statistics": {"viewCount": "1700000000", "likeCount": "18000000"},
            "status": {"embeddable": false}
        }))
        .unwrap();
        assert_eq!(
            record.video.thumbnail.as_deref(),
            Some("https://i.ytimg.com/x.jpg")
        );
        assert_eq!(record.video.duration_seconds, Some(213));
        assert_eq!(record.video.view_count, Some(1_700_000_000));
        assert_eq!(record.like_count, Some(18_000_000));
        assert_eq!(record.tags, vec!["one", "two"]);
        assert!(!record.embeddable);
        assert_eq!(record.video.live, YoutubeLive::None);
    }

    #[test]
    fn hidden_subscriber_counts_stay_hidden() {
        let found = channel(&json!({
            "id": "UCuAXFkgsw1L7xaCfnd5JJOw",
            "snippet": {"title": "Channel", "customUrl": "@channel"},
            "statistics": {"hiddenSubscriberCount": true, "subscriberCount": "100", "videoCount": "12"}
        }))
        .unwrap();
        assert_eq!(found.subscriber_count, None);
        assert_eq!(found.video_count, Some(12));
        assert_eq!(found.handle.as_deref(), Some("@channel"));
    }
}
