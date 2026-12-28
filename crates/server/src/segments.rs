pub(crate) mod correction;
pub(crate) mod detection;
mod fingerprint;
mod matching;

use crate::api::models::Chapter;
use serde::Serialize;
use sqlx::PgExecutor;
use std::{collections::HashMap, ops::Range};
use utoipa::ToSchema;
use uuid::Uuid;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum SegmentKind {
    Recap,
    Intro,
    Credits,
}

#[derive(Clone, Debug, PartialEq, Serialize, ToSchema)]
pub struct Segment {
    pub kind: SegmentKind,
    pub start: f64,
    pub end: f64,
}

#[derive(Clone, Copy, Debug, Default, sqlx::FromRow)]
pub(crate) struct Detected {
    intro_start: Option<f64>,
    intro_end: Option<f64>,
    credits_start: Option<f64>,
    credits_end: Option<f64>,
    pub(crate) corrected: bool,
}

impl Detected {
    fn range(&self, kind: SegmentKind) -> Option<Range<f64>> {
        match kind {
            SegmentKind::Recap => None,
            SegmentKind::Intro => Some(self.intro_start?..self.intro_end?),
            SegmentKind::Credits => Some(self.credits_start?..self.credits_end?),
        }
    }
}

fn titled(title: &str) -> Option<SegmentKind> {
    let title = title.trim().to_lowercase();
    let numbered = |prefix: &str| {
        title
            .strip_prefix(prefix)
            .is_some_and(|rest| rest.chars().all(|character| character.is_ascii_digit()))
    };
    if title == "recap" || title.starts_with("previously") {
        return Some(SegmentKind::Recap);
    }
    if numbered("op")
        || matches!(
            title.as_str(),
            "intro" | "introduction" | "opening" | "opening credits" | "opening theme" | "vorspann"
        )
    {
        return Some(SegmentKind::Intro);
    }
    let credits = numbered("ed")
        || matches!(
            title.as_str(),
            "outro"
                | "ending"
                | "ending credits"
                | "ending theme"
                | "end credits"
                | "closing credits"
                | "credits"
                | "abspann"
                | "générique"
                | "generique"
                | "preview"
                | "next episode"
        );
    credits.then_some(SegmentKind::Credits)
}

pub(crate) fn of_file(chapters: &[Chapter], detected: Detected) -> Vec<Segment> {
    let mut segments: Vec<Segment> = chapters
        .iter()
        .filter_map(|chapter| {
            Some(Segment {
                kind: titled(chapter.title.as_deref()?)?,
                start: chapter.start,
                end: chapter.end,
            })
        })
        .filter(|segment| segment.kind == SegmentKind::Recap || !detected.corrected)
        .collect();
    for kind in [SegmentKind::Intro, SegmentKind::Credits] {
        if let Some(range) = detected.range(kind)
            && segments.iter().all(|segment| segment.kind != kind)
        {
            segments.push(Segment {
                kind,
                start: range.start,
                end: range.end,
            });
        }
    }
    segments.sort_by(|left, right| left.start.total_cmp(&right.start));
    segments
}

pub(crate) async fn detected(
    executor: impl PgExecutor<'_>,
    files: &[Uuid],
) -> sqlx::Result<HashMap<Uuid, Detected>> {
    #[derive(sqlx::FromRow)]
    struct Row {
        file_id: Uuid,
        #[sqlx(flatten)]
        detected: Detected,
    }
    let rows: Vec<Row> = sqlx::query_as("SELECT s.file_id,s.intro_start,s.intro_end,s.credits_start,s.credits_end,s.corrected FROM media_segments s JOIN media_files f ON f.id=s.file_id AND f.fingerprint=s.fingerprint WHERE s.file_id=ANY($1)")
        .bind(files)
        .fetch_all(executor)
        .await?;
    Ok(rows
        .into_iter()
        .map(|row| (row.file_id, row.detected))
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn chapter(title: &str, start: f64, end: f64) -> Chapter {
        Chapter {
            index: 0,
            title: Some(title.into()),
            start,
            end,
        }
    }

    #[test]
    fn chapter_names_mark_recaps_intros_and_credits() {
        for (title, expected) in [
            ("Recap", Some(SegmentKind::Recap)),
            ("Previously on", Some(SegmentKind::Recap)),
            (" Opening ", Some(SegmentKind::Intro)),
            ("OP2", Some(SegmentKind::Intro)),
            ("ED", Some(SegmentKind::Credits)),
            ("End Credits", Some(SegmentKind::Credits)),
            ("Abspann", Some(SegmentKind::Credits)),
            ("Next episode", Some(SegmentKind::Credits)),
            ("The opening move", None),
            ("Post-credits scene", None),
            ("Cold open", None),
            ("Operation", None),
            ("Edward", None),
            ("Chapter 4", None),
        ] {
            assert_eq!(titled(title), expected, "{title}");
        }
    }

    #[test]
    fn detected_parts_fill_in_what_chapters_do_not_name() {
        let detected = Detected {
            intro_start: Some(62.),
            intro_end: Some(152.),
            credits_start: Some(1300.),
            credits_end: Some(1390.),
            corrected: false,
        };
        let named = [
            chapter("Opening", 60., 150.),
            chapter("Part one", 150., 700.),
        ];
        assert_eq!(
            of_file(&named, detected),
            [
                Segment {
                    kind: SegmentKind::Intro,
                    start: 60.,
                    end: 150.
                },
                Segment {
                    kind: SegmentKind::Credits,
                    start: 1300.,
                    end: 1390.
                },
            ]
        );
        assert_eq!(of_file(&[], detected).len(), 2);
        assert!(of_file(&[], Detected::default()).is_empty());
    }

    #[test]
    fn corrected_times_replace_named_chapters() {
        let corrected = Detected {
            intro_start: Some(62.),
            intro_end: Some(152.),
            corrected: true,
            ..Detected::default()
        };
        let named = [
            chapter("Recap", 0., 60.),
            chapter("Opening", 60., 150.),
            chapter("Credits", 1300., 1390.),
        ];
        assert_eq!(
            of_file(&named, corrected),
            [
                Segment {
                    kind: SegmentKind::Recap,
                    start: 0.,
                    end: 60.
                },
                Segment {
                    kind: SegmentKind::Intro,
                    start: 62.,
                    end: 152.
                },
            ]
        );
    }
}
