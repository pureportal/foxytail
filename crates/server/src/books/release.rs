use crate::{
    integrations::indexer::{
        identity::Verdict,
        models::{IndexedRelease, ReleaseAssessment, ScoreLine},
    },
    metadata::providers::Patch,
    text::words,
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

fn release_languages(assessment: &ReleaseAssessment, release: &IndexedRelease) -> Vec<String> {
    let mut languages = assessment.traits.languages.clone();
    for code in crate::languages::language_codes(release.language.as_deref().unwrap_or_default()) {
        if !languages.contains(&code) {
            languages.push(code);
        }
    }
    languages
}

fn judge_language(
    assessment: &mut ReleaseAssessment,
    release: &IndexedRelease,
    edition: Option<&str>,
    wanted: &[String],
) -> bool {
    let mut languages = release_languages(assessment, release);
    if languages.is_empty() {
        match edition {
            Some(language) => languages.push(language.to_owned()),
            None if wanted.iter().any(|language| language == "en") => languages.push("en".into()),
            None => {}
        }
    }
    assessment.traits.languages = languages.clone();
    if wanted.is_empty() {
        return true;
    }
    match languages.iter().find(|language| wanted.contains(language)) {
        Some(language) => {
            add(
                assessment,
                "requested_language",
                40,
                Some(language.to_uppercase()),
            );
            true
        }
        None => {
            assessment.eligible = false;
            assessment.reasons.push("language_mismatch".into());
            false
        }
    }
}

pub(crate) fn assess(
    assessment: &mut ReleaseAssessment,
    release: &IndexedRelease,
    source: Option<&Patch>,
    kind: &str,
    wanted: &[String],
    verdict: Option<Verdict>,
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
        judge_language(assessment, release, None, wanted);
        return;
    };
    let editions = source.fields["edition_titles"].as_object();
    let titles: Vec<(Vec<String>, Option<&str>)> = ["title", "original_title"]
        .iter()
        .filter_map(|field| source.fields[*field].as_str())
        .map(|title| (title, None))
        .chain(
            editions
                .into_iter()
                .flatten()
                .filter_map(|(language, title)| Some((title.as_str()?, Some(language.as_str())))),
        )
        .chain(source.aliases.iter().map(|alias| (alias.as_str(), None)))
        .map(|(title, language)| {
            (
                words(title)
                    .into_iter()
                    .filter(|word| !IGNORED.contains(&word.as_str()))
                    .collect::<Vec<_>>(),
                language,
            )
        })
        .filter(|(wanted, _)| !wanted.is_empty())
        .collect();
    let matched = titles
        .iter()
        .filter(|(wanted, _)| wanted.iter().all(|word| tokens.contains(word)))
        .max_by_key(|(wanted, edition)| (wanted.len(), edition.is_some()));
    if matched.is_none() && verdict != Some(Verdict::Same) {
        assessment.eligible = false;
        assessment.reasons.push("title_mismatch".into());
        return;
    }
    let edition = matched.and_then(|(_, edition)| *edition);
    if !judge_language(assessment, release, edition, wanted) {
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
    let known: Vec<&String> = matched
        .iter()
        .flat_map(|(title, _)| title)
        .chain(authors.iter().flatten())
        .collect();
    let extra = tokens
        .iter()
        .filter(|token| {
            token.len() >= 3
                && token.chars().all(char::is_alphabetic)
                && !known.contains(token)
                && !NOISE.contains(&token.as_str())
                && !IGNORED.contains(&token.as_str())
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
    if matched.is_none() {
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
            upgrade: None,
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
            &[],
            None,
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
            &[],
            None,
        );
        assert!(!other.eligible);
        let mut sequel = assessment();
        assess(
            &mut sequel,
            &release("Brian Herbert - Dune House Atreides EPUB"),
            Some(&dune),
            "book",
            &[],
            None,
        );
        assert!(sequel.eligible && sequel.review_required);
        assert!(sequel.score < matched.score);
        let mut catalogued = assessment();
        assess(
            &mut catalogued,
            &release("Herbert, Frank - Dune (Dune Chronicles #1) [epub]"),
            Some(&dune),
            "book",
            &[],
            None,
        );
        assert!(!catalogued.review_required);
        let mut audio = assessment();
        assess(
            &mut audio,
            &release("Frank Herbert - Dune (Unabridged) MP3"),
            Some(&dune),
            "book",
            &[],
            None,
        );
        assert_eq!(audio.reasons.last().unwrap(), "audiobook_release");
        let mut unknown_author = assessment();
        assess(
            &mut unknown_author,
            &release("Dune [PDF]"),
            Some(&dune),
            "book",
            &[],
            None,
        );
        assert!(unknown_author.eligible && unknown_author.review_required);
        let akira = source(json!({"title":"Akira","author":"Katsuhiro Otomo","volume_count":6}));
        let mut volume = assessment();
        assess(
            &mut volume,
            &release("Akira v07 (Digital) CBZ"),
            Some(&akira),
            "manga",
            &[],
            None,
        );
        assert_eq!(volume.reasons.last().unwrap(), "volume_mismatch");
        assert_eq!(
            format("Akira Vol 01 (2001) (Digital) [CBR]", "manga"),
            Some("cbr")
        );
    }

    #[test]
    fn requested_languages_choose_tagged_releases_and_translated_titles() {
        let mut hobbit = source(json!({
            "title":"The Hobbit","author":"J.R.R. Tolkien","authors":["J.R.R. Tolkien"],
            "edition_titles":{"de":"Der kleine Hobbit"}
        }));
        hobbit.aliases.push("Der kleine Hobbit".into());
        let judged = |title: &str, wanted: &[&str]| {
            let wanted: Vec<String> = wanted.iter().map(|code| (*code).to_owned()).collect();
            let mut judged = assessment();
            judged.traits = crate::integrations::indexer::release_name::parse(title);
            assess(
                &mut judged,
                &release(title),
                Some(&hobbit),
                "book",
                &wanted,
                None,
            );
            judged
        };
        let german = judged("J.R.R. Tolkien - Der kleine Hobbit (German) EPUB", &["de"]);
        assert!(german.eligible, "{:?}", german.reasons);
        assert!(german.reasons.contains(&"requested_language".to_owned()));
        let transliterated = judged("J.R.R.Tolkien-Der.kleine.Hobbit.GERMAN.EPUB-GRP", &["de"]);
        assert!(transliterated.eligible, "{:?}", transliterated.reasons);
        assert!(
            !transliterated.review_required,
            "{:?}",
            transliterated.reasons
        );
        let untagged_german = judged("Tolkien - Der kleine Hobbit EPUB", &["de", "en"]);
        assert!(untagged_german.eligible);
        assert_eq!(untagged_german.traits.languages, ["de"]);
        let english = judged("J.R.R. Tolkien - The Hobbit EPUB", &["de"]);
        assert!(!english.eligible);
        assert_eq!(english.reasons.last().unwrap(), "language_mismatch");
        let untagged = judged("J.R.R. Tolkien - The Hobbit EPUB", &["en"]);
        assert!(untagged.eligible);
        assert_eq!(untagged.traits.languages, ["en"]);
        let any = judged("J.R.R. Tolkien - The Hobbit (German) EPUB", &[]);
        assert!(any.eligible);
        assert!(!any.reasons.contains(&"requested_language".to_owned()));
    }

    #[test]
    fn a_confirmed_book_under_another_name_only_has_to_fit_the_language() {
        let habits = source(json!({
            "title":"Lantern Habits","author":"Mara Linden","authors":["Mara Linden"]
        }));
        let judged = |title: &str, verdict: Option<Verdict>| {
            let mut judged = assessment();
            judged.traits = crate::integrations::indexer::release_name::parse(title);
            assess(
                &mut judged,
                &release(title),
                Some(&habits),
                "book",
                &["de".into()],
                verdict,
            );
            judged
        };
        let german = "Mara.Linden-Die.1.Laternen.Methode.GERMAN.EPUB-GRP";
        let unknown = judged(german, None);
        assert!(!unknown.eligible);
        assert_eq!(unknown.reasons.last().unwrap(), "title_mismatch");
        let confirmed = judged(german, Some(Verdict::Same));
        assert!(confirmed.eligible, "{:?}", confirmed.reasons);
        assert!(!confirmed.reasons.contains(&"title_matched".to_owned()));
        let spanish = judged(
            "Mara.Linden-Habitos.Luminosos.SPANISH.EPUB-GRP",
            Some(Verdict::Same),
        );
        assert_eq!(spanish.reasons.last().unwrap(), "language_mismatch");
    }
}
