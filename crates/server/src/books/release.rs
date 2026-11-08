use crate::{
    integrations::indexer::models::{IndexedRelease, ReleaseAssessment, ScoreLine},
    metadata::providers::Patch,
};

const IGNORED: [&str; 8] = ["the", "a", "an", "of", "and", "der", "die", "das"];
const NOISE: [&str; 33] = [
    "the",
    "and",
    "retail",
    "ebook",
    "ebooks",
    "epub",
    "epub3",
    "kepub",
    "azw",
    "azw3",
    "mobi",
    "pdf",
    "fb2",
    "cbz",
    "cbr",
    "digital",
    "scan",
    "repack",
    "proper",
    "edition",
    "illustrated",
    "english",
    "german",
    "deutsch",
    "french",
    "spanish",
    "vol",
    "volume",
    "book",
    "novel",
    "comic",
    "manga",
    "complete",
];

fn words(text: &str) -> Vec<String> {
    text.to_lowercase()
        .split(|character: char| !character.is_alphanumeric())
        .filter(|word| !word.is_empty())
        .map(str::to_owned)
        .collect()
}

pub(crate) fn format(title: &str, kind: &str) -> Option<&'static str> {
    let tokens = words(title);
    let comics = matches!(kind, "comic" | "manga");
    let order: &[&'static str] = if comics {
        &["cbz", "cbr", "cb7", "epub", "pdf"]
    } else {
        &["epub", "azw3", "mobi", "azw", "fb2", "pdf", "djvu", "txt"]
    };
    order
        .iter()
        .find(|format| tokens.iter().any(|token| token == *format))
        .copied()
}

fn format_points(format: &str) -> i32 {
    match format {
        "epub" | "cbz" => 60,
        "azw3" | "cbr" => 45,
        "mobi" | "cb7" => 30,
        "azw" | "fb2" => 20,
        "pdf" => 10,
        _ => 0,
    }
}

fn add(assessment: &mut ReleaseAssessment, code: &str, points: i32, label: Option<String>) {
    assessment.score += points;
    assessment.reasons.push(code.into());
    assessment.breakdown.push(ScoreLine {
        code: code.into(),
        points,
        label,
    });
}

pub(crate) fn assess(
    assessment: &mut ReleaseAssessment,
    release: &IndexedRelease,
    source: Option<&Patch>,
    kind: &str,
) {
    let tokens = words(&release.title);
    if tokens.iter().any(|token| {
        matches!(
            token.as_str(),
            "audiobook" | "audiobooks" | "m4b" | "unabridged" | "abridged" | "narrated"
        )
    }) {
        assessment.eligible = false;
        assessment.reasons.push("audiobook_release".into());
        return;
    }
    if let Some(format) = format(&release.title, kind) {
        add(
            assessment,
            "preferred_book_format",
            format_points(format),
            Some(format.to_uppercase()),
        );
    }
    let Some(source) = source else {
        return;
    };
    let titles: Vec<Vec<String>> = ["title", "original_title"]
        .iter()
        .filter_map(|field| source.fields[*field].as_str())
        .map(|title| {
            words(title)
                .into_iter()
                .filter(|word| !IGNORED.contains(&word.as_str()))
                .collect::<Vec<_>>()
        })
        .filter(|wanted| !wanted.is_empty())
        .collect();
    let matched_title = titles
        .iter()
        .find(|wanted| wanted.iter().all(|word| tokens.contains(word)));
    let title_matched = matched_title.is_some();
    if !title_matched {
        assessment.eligible = false;
        assessment.reasons.push("title_mismatch".into());
        return;
    }
    let authors: Vec<Vec<String>> = source.fields["authors"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|author| author.as_str())
        .chain(source.fields["author"].as_str())
        .map(words)
        .filter(|names| !names.is_empty())
        .collect();
    let author_matched = authors.iter().any(|names| {
        let surname = names.last().unwrap();
        tokens.iter().enumerate().any(|(index, token)| {
            token == surname
                && (names.len() == 1
                    || index == 0
                    || names.contains(&tokens[index - 1])
                    || !tokens[index - 1].chars().all(char::is_alphabetic)
                    || tokens[index - 1].len() <= 1)
        })
    });
    let known: Vec<&String> = matched_title
        .into_iter()
        .flatten()
        .chain(authors.iter().flatten())
        .collect();
    let extra = tokens
        .iter()
        .filter(|token| {
            token.len() >= 3
                && token.chars().all(char::is_alphabetic)
                && !known.contains(token)
                && !NOISE.contains(&token.as_str())
        })
        .count();
    let volume_conflict = matches!(kind, "comic" | "manga")
        && source.fields["volume_count"].as_u64().is_some_and(|count| {
            let joined = tokens
                .iter()
                .filter_map(|token| {
                    token
                        .strip_prefix("vol")
                        .or_else(|| token.strip_prefix('v'))
                })
                .filter_map(|number| number.parse::<u64>().ok());
            let separate = tokens
                .windows(2)
                .filter(|pair| matches!(pair[0].as_str(), "v" | "vol" | "volume" | "tome" | "band"))
                .filter_map(|pair| pair[1].parse::<u64>().ok());
            joined.chain(separate).any(|volume| volume > count)
        });
    if volume_conflict {
        assessment.eligible = false;
        assessment.reasons.push("volume_mismatch".into());
        return;
    }
    if extra <= 1 && (author_matched || authors.is_empty()) {
        add(assessment, "title_author_matched", 150, None);
        assessment.review_required = release.inner_archive;
        assessment
            .reasons
            .retain(|reason| reason != "identity_requires_review");
    } else {
        add(assessment, "title_matched", 75, None);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::integrations::indexer::models::ReleaseFormat;
    use serde_json::json;

    fn release(title: &str) -> IndexedRelease {
        IndexedRelease {
            title: title.into(),
            size: 2_000_000,
            published_at: None,
            categories: vec![7020],
            passworded: false,
            inner_archive: false,
            language: None,
            release_group: None,
            imdb_id: None,
            tmdb_id: None,
            season: None,
            episode: None,
            subtitles: None,
        }
    }

    fn assessment() -> ReleaseAssessment {
        ReleaseAssessment {
            eligible: true,
            review_required: true,
            score: 0,
            reasons: vec!["identity_requires_review".into()],
            format: ReleaseFormat::Any,
            traits: Default::default(),
            breakdown: Vec::new(),
            coverage: None,
        }
    }

    fn source(fields: serde_json::Value) -> Patch {
        serde_json::from_value(json!({
            "provider":"openlibrary",
            "reference":{"entity":"work","id":"OL893415W","locale":"en"},
            "fields":fields,
            "external_ids":{},
            "aliases":[],
            "fetched_at":"2026-01-01T00:00:00Z",
            "attribution":"Open Library"
        }))
        .unwrap()
    }

    #[test]
    fn titles_authors_formats_and_audiobooks_are_judged() {
        let dune =
            source(json!({"title":"Dune","author":"Frank Herbert","authors":["Frank Herbert"]}));
        let mut matched = assessment();
        assess(
            &mut matched,
            &release("Frank.Herbert-Dune.1965.RETAIL.EPUB-GROUP"),
            Some(&dune),
            "book",
        );
        assert!(matched.eligible);
        assert!(!matched.review_required);
        assert_eq!(matched.score, 210);
        let mut other = assessment();
        assess(
            &mut other,
            &release("Frank Herbert - Children of Arrakis (epub)"),
            Some(&dune),
            "book",
        );
        assert!(!other.eligible);
        let mut sequel = assessment();
        assess(
            &mut sequel,
            &release("Brian Herbert - Dune House Atreides EPUB"),
            Some(&dune),
            "book",
        );
        assert!(sequel.eligible && sequel.review_required);
        assert!(sequel.score < matched.score);
        let mut catalogued = assessment();
        assess(
            &mut catalogued,
            &release("Herbert, Frank - Dune (Dune Chronicles #1) [epub]"),
            Some(&dune),
            "book",
        );
        assert!(!catalogued.review_required);
        let mut audio = assessment();
        assess(
            &mut audio,
            &release("Frank Herbert - Dune (Unabridged) MP3"),
            Some(&dune),
            "book",
        );
        assert_eq!(audio.reasons.last().unwrap(), "audiobook_release");
        let mut unknown_author = assessment();
        assess(
            &mut unknown_author,
            &release("Dune [PDF]"),
            Some(&dune),
            "book",
        );
        assert!(unknown_author.eligible && unknown_author.review_required);
        let akira = source(json!({"title":"Akira","author":"Katsuhiro Otomo","volume_count":6}));
        let mut volume = assessment();
        assess(
            &mut volume,
            &release("Akira v07 (Digital) CBZ"),
            Some(&akira),
            "manga",
        );
        assert_eq!(volume.reasons.last().unwrap(), "volume_mismatch");
        assert_eq!(
            format("Akira Vol 01 (2001) (Digital) [CBR]", "manga"),
            Some("cbr")
        );
    }
}
