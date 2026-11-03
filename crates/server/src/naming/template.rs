use std::collections::HashMap;

const SEGMENT_BYTES: usize = 200;
const WINDOWS_RESERVED: &[&str] = &[
    "con", "prn", "aux", "nul", "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8",
    "com9", "lpt1", "lpt2", "lpt3", "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9",
];

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub(crate) enum Token {
    Title,
    Year,
    Tmdb,
    Imdb,
    Quality,
    Source,
    Resolution,
    Edition,
    Hdr,
    HdrShort,
    Codec,
    Audio,
    Channels,
    Service,
    Group,
    Season,
    Episode,
    Episodes,
    EpisodeTitle,
}

pub(crate) const MOVIE_TOKENS: &[(&str, Token)] = &[
    ("title", Token::Title),
    ("year", Token::Year),
    ("tmdb", Token::Tmdb),
    ("imdb", Token::Imdb),
    ("quality", Token::Quality),
    ("source", Token::Source),
    ("resolution", Token::Resolution),
    ("edition", Token::Edition),
    ("hdr", Token::Hdr),
    ("hdr_short", Token::HdrShort),
    ("codec", Token::Codec),
    ("audio", Token::Audio),
    ("channels", Token::Channels),
    ("service", Token::Service),
    ("group", Token::Group),
];

pub(crate) const EPISODE_TOKENS: &[(&str, Token)] = &[
    ("season", Token::Season),
    ("episode", Token::Episode),
    ("episodes", Token::Episodes),
    ("episode_title", Token::EpisodeTitle),
];

fn lookup(name: &str, episodic: bool) -> Option<Token> {
    MOVIE_TOKENS
        .iter()
        .chain(if episodic { EPISODE_TOKENS } else { &[] })
        .find(|(known, _)| *known == name)
        .map(|(_, token)| *token)
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Problem {
    UnknownToken(String),
    UnclosedToken,
    UnbalancedSection,
    IllegalCharacter(char),
    InvalidPadding(String),
    MissingToken(&'static str),
    PathSeparator,
}

#[derive(Clone, Debug, PartialEq, Eq)]
enum Part {
    Text(String),
    Value { token: Token, width: usize },
    Section(Vec<Part>),
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Template {
    parts: Vec<Part>,
}

#[derive(Default)]
pub(crate) struct Values {
    text: HashMap<Token, String>,
    numbers: HashMap<Token, Vec<u32>>,
}

impl Values {
    pub(crate) fn set(&mut self, token: Token, value: Option<String>) {
        if let Some(value) = value.filter(|value| !value.is_empty()) {
            self.text.insert(token, value);
        }
    }

    pub(crate) fn set_numbers(&mut self, token: Token, value: Vec<u32>) {
        if !value.is_empty() {
            self.numbers.insert(token, value);
        }
    }

    fn render(&self, token: Token, width: usize) -> Option<String> {
        if let Some(numbers) = self.numbers.get(&token) {
            return Some(
                numbers
                    .iter()
                    .map(|number| format!("{number:0width$}"))
                    .collect::<Vec<_>>()
                    .join("-"),
            );
        }
        self.text.get(&token).cloned()
    }
}

fn parse_token(body: &str, episodic: bool) -> Result<Part, Problem> {
    let (name, padding) = match body.split_once(':') {
        Some((name, padding)) => (name.trim(), Some(padding.trim())),
        None => (body.trim(), None),
    };
    let token = lookup(name, episodic).ok_or_else(|| Problem::UnknownToken(name.to_owned()))?;
    let width = match padding {
        None => 0,
        Some(padding)
            if matches!(token, Token::Season | Token::Episode)
                && !padding.is_empty()
                && padding.len() <= 5
                && padding.bytes().all(|byte| byte == b'0') =>
        {
            padding.len()
        }
        Some(padding) => return Err(Problem::InvalidPadding(padding.to_owned())),
    };
    Ok(Part::Value { token, width })
}

fn parse_parts(
    characters: &mut std::iter::Peekable<std::str::Chars<'_>>,
    episodic: bool,
    nested: bool,
) -> Result<Vec<Part>, Problem> {
    let mut parts = Vec::new();
    let mut text = String::new();
    let flush = |text: &mut String, parts: &mut Vec<Part>| {
        if !text.is_empty() {
            parts.push(Part::Text(std::mem::take(text)));
        }
    };
    while let Some(character) = characters.next() {
        match character {
            '{' => {
                flush(&mut text, &mut parts);
                let mut body = String::new();
                loop {
                    match characters.next() {
                        Some('}') => break,
                        Some(next) if !matches!(next, '{' | '<' | '>') => body.push(next),
                        _ => return Err(Problem::UnclosedToken),
                    }
                }
                parts.push(parse_token(&body, episodic)?);
            }
            '}' => return Err(Problem::UnclosedToken),
            '<' => {
                flush(&mut text, &mut parts);
                parts.push(Part::Section(parse_parts(characters, episodic, true)?));
            }
            '>' => {
                if !nested {
                    return Err(Problem::UnbalancedSection);
                }
                flush(&mut text, &mut parts);
                return Ok(parts);
            }
            ':' | '*' | '?' | '"' | '|' | '\\' => return Err(Problem::IllegalCharacter(character)),
            character if character.is_control() => {
                return Err(Problem::IllegalCharacter(character));
            }
            character => text.push(character),
        }
    }
    if nested {
        return Err(Problem::UnbalancedSection);
    }
    flush(&mut text, &mut parts);
    Ok(parts)
}

fn top_level_has(parts: &[Part], wanted: Token) -> bool {
    parts
        .iter()
        .any(|part| matches!(part, Part::Value { token, .. } if *token == wanted))
}

fn render_parts(parts: &[Part], values: &Values) -> String {
    let mut output = String::new();
    for part in parts {
        match part {
            Part::Text(text) => output.push_str(text),
            Part::Value { token, width } => {
                output.push_str(&values.render(*token, *width).unwrap_or_default());
            }
            Part::Section(inner) => {
                if let Some(rendered) = render_section(inner, values) {
                    output.push_str(&rendered);
                }
            }
        }
    }
    output
}

fn render_section(parts: &[Part], values: &Values) -> Option<String> {
    let missing_value = parts.iter().any(|part| {
        matches!(part, Part::Value { token, width } if values.render(*token, *width).is_none())
    });
    if missing_value {
        return None;
    }
    let has_direct_value = parts.iter().any(|part| matches!(part, Part::Value { .. }));
    let has_visible_section = parts.iter().any(
        |part| matches!(part, Part::Section(inner) if render_section(inner, values).is_some()),
    );
    (has_direct_value || has_visible_section).then(|| render_parts(parts, values))
}

fn segment(value: &str, reserve: usize) -> String {
    let collapsed = value.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut name = collapsed.trim_matches(['.', ' ']).to_owned();
    let limit = SEGMENT_BYTES.saturating_sub(reserve);
    if name.len() > limit {
        let mut end = limit;
        while !name.is_char_boundary(end) {
            end -= 1;
        }
        name.truncate(end);
        name = name.trim_end_matches(['.', ' ']).to_owned();
    }
    let stem = name
        .split('.')
        .next()
        .unwrap_or_default()
        .to_ascii_lowercase();
    if WINDOWS_RESERVED.contains(&stem.as_str()) {
        name.push('_');
    }
    name
}

impl Template {
    pub(crate) fn parse(source: &str, episodic: bool) -> Result<Self, Problem> {
        let parts = parse_parts(&mut source.chars().peekable(), episodic, false)?;
        Ok(Self { parts })
    }

    pub(crate) fn require_folder(&self) -> Result<(), Problem> {
        if !top_level_has(&self.parts, Token::Title) {
            return Err(Problem::MissingToken("title"));
        }
        let single = self.parts.iter().all(|part| match part {
            Part::Text(text) => !text.contains('/'),
            _ => true,
        });
        if single {
            Ok(())
        } else {
            Err(Problem::PathSeparator)
        }
    }

    pub(crate) fn require_file(&self, episodic: bool) -> Result<(), Problem> {
        if !episodic {
            return if top_level_has(&self.parts, Token::Title) {
                Ok(())
            } else {
                Err(Problem::MissingToken("title"))
            };
        }
        let numbered = top_level_has(&self.parts, Token::Episodes)
            || (top_level_has(&self.parts, Token::Episode)
                && top_level_has(&self.parts, Token::Season));
        if numbered {
            Ok(())
        } else {
            Err(Problem::MissingToken("episodes"))
        }
    }

    pub(crate) fn folder(&self, values: &Values) -> String {
        segment(&render_parts(&self.parts, values), 0)
    }

    pub(crate) fn file(&self, values: &Values, extension: &str) -> String {
        let rendered = render_parts(&self.parts, values);
        let mut segments: Vec<String> = rendered.split('/').map(|part| part.to_owned()).collect();
        let last = segments.pop().unwrap_or_default();
        let mut path: Vec<String> = segments
            .iter()
            .map(|part| segment(part, 0))
            .filter(|part| !part.is_empty())
            .collect();
        path.push(format!(
            "{}.{extension}",
            segment(&last, extension.len() + 1)
        ));
        path.join(std::path::MAIN_SEPARATOR_STR)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn values() -> Values {
        let mut values = Values::default();
        values.set(Token::Title, Some("Show".into()));
        values.set(Token::Year, Some("2020".into()));
        values.set(Token::Quality, Some("WEBDL-1080p".into()));
        values.set_numbers(Token::Season, vec![1]);
        values.set_numbers(Token::Episode, vec![2, 3]);
        values
    }

    fn file(source: &str) -> String {
        Template::parse(source, true)
            .unwrap()
            .file(&values(), "mkv")
    }

    #[test]
    fn sections_disappear_when_a_token_inside_has_no_value() {
        assert_eq!(file("{title}< ({year})>< [{group}]>"), "Show (2020).mkv");
        assert_eq!(file("{title}< - <{group}>< {audio}>>"), "Show.mkv");
        assert_eq!(file("{title}< - <{group}>< {year}>>"), "Show - 2020.mkv");
        assert_eq!(
            file("{title}<[{quality}< {group}>]>"),
            "Show[WEBDL-1080p].mkv"
        );
        assert_eq!(file("{title}<[{group}< {quality}>]>"), "Show.mkv");
        assert_eq!(file("{title}< literal only>"), "Show.mkv");
    }

    #[test]
    fn numbers_take_their_padding_from_the_token() {
        assert_eq!(file("S{season:00}E{episode:00}"), "S01E02-03.mkv");
        assert_eq!(file("{season}x{episode:000}"), "1x002-003.mkv");
    }

    #[test]
    fn file_templates_may_create_folders_but_never_escape_them() {
        let separator = std::path::MAIN_SEPARATOR_STR;
        assert_eq!(
            file("Season {season:00}/{title} S{season:00}E{episode:00}"),
            format!("Season 01{separator}Show S01E02-03.mkv")
        );
        assert_eq!(
            file("../../{title}/./{title}"),
            format!("Show{separator}Show.mkv")
        );
    }

    #[test]
    fn rejects_invalid_templates_with_a_specific_problem() {
        let parse = |source: &str| Template::parse(source, false).err();
        assert_eq!(parse("{nope}"), Some(Problem::UnknownToken("nope".into())));
        assert_eq!(
            parse("{season}"),
            Some(Problem::UnknownToken("season".into()))
        );
        assert_eq!(parse("{title"), Some(Problem::UnclosedToken));
        assert_eq!(parse("title}"), Some(Problem::UnclosedToken));
        assert_eq!(parse("<{title}"), Some(Problem::UnbalancedSection));
        assert_eq!(parse("{title}>"), Some(Problem::UnbalancedSection));
        assert_eq!(parse("a:b"), Some(Problem::IllegalCharacter(':')));
        assert_eq!(parse("a\\b"), Some(Problem::IllegalCharacter('\\')));
        assert_eq!(
            parse("{title:00}"),
            Some(Problem::InvalidPadding("00".into()))
        );
        assert_eq!(
            Template::parse("{season:0x}", true).err(),
            Some(Problem::InvalidPadding("0x".into()))
        );
    }

    #[test]
    fn required_tokens_keep_every_file_distinct() {
        let check = |source: &str, episodic: bool| {
            Template::parse(source, episodic)
                .unwrap()
                .require_file(episodic)
        };
        assert_eq!(check("{title} {quality}", false), Ok(()));
        assert_eq!(
            check("{quality}", false),
            Err(Problem::MissingToken("title"))
        );
        assert_eq!(check("{title} {episodes}", true), Ok(()));
        assert_eq!(check("{season}x{episode}", true), Ok(()));
        assert_eq!(
            check("{title} E{episode}", true),
            Err(Problem::MissingToken("episodes"))
        );
        assert_eq!(
            check("{title}< {episodes}>", true),
            Err(Problem::MissingToken("episodes"))
        );
        let folder = |source: &str| Template::parse(source, true).unwrap().require_folder();
        assert_eq!(folder("{title} ({year})"), Ok(()));
        assert_eq!(folder("{year}"), Err(Problem::MissingToken("title")));
        assert_eq!(folder("{title}/Season"), Err(Problem::PathSeparator));
    }

    #[test]
    fn segments_stay_safe_for_every_file_system() {
        assert_eq!(segment("  Two   Spaces.. ", 0), "Two Spaces");
        assert_eq!(segment("CON", 0), "CON_");
        assert_eq!(segment("nul.part", 0), "nul.part_");
        assert_eq!(segment("Console", 0), "Console");
        let long = "é".repeat(300);
        assert!(segment(&long, 4).len() <= 196);
        assert!(segment(&long, 4).chars().all(|character| character == 'é'));
    }
}
