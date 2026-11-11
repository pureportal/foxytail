use super::AssistanceTask;
use crate::books::models::BookTextSection;
use serde_json::{Value, json};

const SO_FAR_LIMIT: usize = 180_000;
const OPENING: usize = 30_000;
const CHAPTER_LIMIT: usize = 60_000;

pub(super) struct Reading<'a> {
    pub title: &'a str,
    pub authors: &'a [String],
    pub language: &'a str,
    pub child: bool,
}

pub(super) fn schema() -> Value {
    json!({
        "type": "object",
        "additionalProperties": false,
        "required": ["answer"],
        "properties": {"answer": {"type": "string"}},
    })
}

pub(super) fn instructions(task: AssistanceTask, reading: &Reading<'_>) -> String {
    let task = match task {
        AssistanceTask::Explain => {
            "Explain what the selected text means in this passage. For a word or phrase, give its meaning here in one or two sentences and a simpler word if one exists. For a sentence, say plainly what it means. For the name of a person, place or thing in the story, say who or what it is using only the passage."
        }
        AssistanceTask::Translate => {
            "Translate the selected text. Keep the meaning and tone of the book. Answer with the translation only; add one short note only when a phrase has no direct equivalent."
        }
        AssistanceTask::Recap => {
            "Summarize the story so far for a reader returning after a break: the main characters, what has happened and where the story stands now. Use 6 to 10 sentences."
        }
        AssistanceTask::Chapter => {
            "Summarize the current chapter up to the reader's position in 3 to 6 sentences."
        }
        AssistanceTask::Question => {
            "Answer the reader's question using only the provided text. If the text does not answer it, say so in one sentence."
        }
    };
    let audience = if reading.child {
        " The reader is a child: use short sentences and simple words."
    } else {
        ""
    };
    format!(
        "You are the reading companion of a home library app. {task} Answer in the language with the BCP 47 tag {language}. Write plain text without markdown. Never reveal anything that happens after the reader's position.{audience}",
        language = reading.language,
    )
}

pub(super) fn book(reading: &Reading<'_>) -> Value {
    json!({"title": reading.title, "authors": reading.authors})
}

fn flatten(sections: &[BookTextSection]) -> Vec<(usize, &str)> {
    sections
        .iter()
        .enumerate()
        .flat_map(|(index, section)| {
            section
                .blocks
                .iter()
                .map(move |block| (index, block.text.as_str()))
        })
        .collect()
}

fn read_until(sections: &[BookTextSection], fraction: f64) -> (Vec<(usize, &str)>, usize) {
    let blocks = flatten(sections);
    let total: usize = blocks
        .iter()
        .map(|(_, text)| text.chars().count() + 1)
        .sum();
    let position = (fraction.clamp(0.0, 1.0) * total as f64) as usize;
    let mut offset = 0;
    let mut read = Vec::new();
    for block in blocks {
        if offset >= position && !read.is_empty() {
            break;
        }
        offset += block.1.chars().count() + 1;
        read.push(block);
    }
    let current = read.last().map_or(0, |(section, _)| *section);
    (read, current)
}

fn join(blocks: &[(usize, &str)]) -> String {
    blocks
        .iter()
        .map(|(_, text)| *text)
        .collect::<Vec<_>>()
        .join("\n")
}

fn tail(text: &str, limit: usize) -> &str {
    let count = text.chars().count();
    if count <= limit {
        return text;
    }
    let start = text
        .char_indices()
        .nth(count - limit)
        .map_or(0, |(index, _)| index);
    &text[start..]
}

fn head(text: &str, limit: usize) -> &str {
    let end = text
        .char_indices()
        .nth(limit)
        .map_or(text.len(), |(index, _)| index);
    &text[..end]
}

pub(super) fn so_far(sections: &[BookTextSection], fraction: f64) -> String {
    let (read, _) = read_until(sections, fraction);
    let text = join(&read);
    if text.chars().count() <= SO_FAR_LIMIT {
        return text;
    }
    format!(
        "{}\n[…]\n{}",
        head(&text, OPENING),
        tail(&text, SO_FAR_LIMIT - OPENING)
    )
}

pub(super) fn chapter(sections: &[BookTextSection], fraction: f64) -> (Option<String>, String) {
    let (read, current) = read_until(sections, fraction);
    let blocks: Vec<_> = read
        .into_iter()
        .filter(|(section, _)| *section == current)
        .collect();
    (
        sections
            .get(current)
            .and_then(|section| section.title.clone()),
        tail(&join(&blocks), CHAPTER_LIMIT).to_owned(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::books::models::BookTextBlock;

    fn section(title: &str, paragraphs: &[&str]) -> BookTextSection {
        BookTextSection {
            title: Some(title.into()),
            blocks: paragraphs
                .iter()
                .map(|text| BookTextBlock {
                    heading: false,
                    text: (*text).into(),
                })
                .collect(),
        }
    }

    fn book() -> Vec<BookTextSection> {
        vec![
            section("One", &["aaaa", "bbbb"]),
            section("Two", &["cccc", "dddd"]),
        ]
    }

    #[test]
    fn text_so_far_stops_at_the_reading_position() {
        assert_eq!(so_far(&book(), 0.0), "aaaa");
        assert_eq!(so_far(&book(), 0.5), "aaaa\nbbbb");
        assert_eq!(so_far(&book(), 0.6), "aaaa\nbbbb\ncccc");
        assert_eq!(so_far(&book(), 1.0), "aaaa\nbbbb\ncccc\ndddd");
    }

    #[test]
    fn the_current_chapter_starts_at_its_first_paragraph() {
        assert_eq!(
            chapter(&book(), 0.3),
            (Some("One".into()), "aaaa\nbbbb".into())
        );
        assert_eq!(chapter(&book(), 0.6), (Some("Two".into()), "cccc".into()));
    }

    #[test]
    fn long_books_keep_the_opening_and_the_most_recent_text() {
        let long = vec![section(
            "One",
            &[&"a".repeat(150_000), &"b".repeat(150_000)],
        )];
        let text = so_far(&long, 1.0);
        assert!(text.starts_with(&"a".repeat(OPENING)));
        assert!(text.ends_with(&"b".repeat(1000)));
        assert!(text.chars().count() <= SO_FAR_LIMIT + 5);
    }

    #[test]
    fn instructions_follow_language_and_reader() {
        let reading = Reading {
            title: "Momo",
            authors: &[],
            language: "de-DE",
            child: true,
        };
        let text = instructions(AssistanceTask::Explain, &reading);
        assert!(text.contains("de-DE"));
        assert!(text.contains("child"));
        assert!(text.contains("Never reveal"));
    }
}
