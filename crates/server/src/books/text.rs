use super::models::{BookText, BookTextBlock, BookTextSection};
use crate::{
    AppState, auth, catalog,
    error::{ApiError, ApiResult},
};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
};
use regex::Regex;
use std::sync::LazyLock;
use uuid::Uuid;

#[derive(serde::Deserialize, utoipa::IntoParams)]
#[serde(deny_unknown_fields)]
#[into_params(rename_all = "camelCase", parameter_in = Query)]
pub struct TextQuery {
    pub file: Uuid,
}

const HEADING: char = '\u{1}';
const BREAK: char = '\u{2}';

static REMOVED: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?is)<(script|style|head|title)\b[^>]*>.*?</(script|style|head|title)>").unwrap()
});
static HEADING_OPEN: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)<(h[1-6]|title)\b[^>]*>").unwrap());
static BLOCK_CLOSE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)</(p|div|h[1-6]|li|blockquote|tr|section|title|subtitle|v|stanza|epigraph|text-author)>|<br\s*/?>|<(p|empty-line)\s*/>").unwrap()
});
static TAG: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?s)<[^>]*>").unwrap());
static NUMERIC: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"&#(x[0-9a-fA-F]{1,6}|[0-9]{1,7});").unwrap());

fn entities(text: &str) -> String {
    let named = [
        ("&nbsp;", "\u{a0}"),
        ("&mdash;", "—"),
        ("&ndash;", "–"),
        ("&hellip;", "…"),
        ("&lsquo;", "‘"),
        ("&rsquo;", "’"),
        ("&ldquo;", "“"),
        ("&rdquo;", "”"),
        ("&laquo;", "«"),
        ("&raquo;", "»"),
        ("&copy;", "©"),
        ("&lt;", "<"),
        ("&gt;", ">"),
        ("&quot;", "\""),
        ("&apos;", "'"),
    ];
    let mut output = NUMERIC
        .replace_all(text, |found: &regex::Captures| {
            let value = &found[1];
            let code = match value.strip_prefix(['x', 'X']) {
                Some(hex) => u32::from_str_radix(hex, 16).ok(),
                None => value.parse().ok(),
            };
            code.and_then(char::from_u32)
                .map(String::from)
                .unwrap_or_default()
        })
        .into_owned();
    for (entity, value) in named {
        output = output.replace(entity, value);
    }
    output.replace("&amp;", "&")
}

pub(crate) fn blocks(markup: &str) -> Vec<BookTextBlock> {
    let body = markup
        .find("<body")
        .and_then(|start| markup[start..].find('>').map(|end| start + end + 1))
        .map_or(markup, |start| &markup[start..]);
    let body = REMOVED.replace_all(body, "");
    let body = HEADING_OPEN.replace_all(&body, HEADING.to_string());
    let body = BLOCK_CLOSE.replace_all(&body, BREAK.to_string());
    let body = TAG.replace_all(&body, " ");
    entities(&body)
        .split(BREAK)
        .filter_map(|block| {
            let heading = block.contains(HEADING);
            let text = block
                .replace(HEADING, " ")
                .split_whitespace()
                .collect::<Vec<_>>()
                .join(" ");
            (!text.is_empty()).then_some(BookTextBlock { heading, text })
        })
        .collect()
}

fn plain(text: &str) -> Vec<BookTextBlock> {
    let normalized = text.replace("\r\n", "\n").replace('\r', "\n");
    let separator = if normalized.contains("\n\n") {
        "\n\n"
    } else {
        "\n"
    };
    normalized
        .split(separator)
        .map(|block| block.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|block| !block.is_empty())
        .map(|text| BookTextBlock {
            heading: false,
            text,
        })
        .collect()
}

fn decode_text(bytes: &[u8]) -> String {
    match std::str::from_utf8(bytes) {
        Ok(text) => text.trim_start_matches('\u{feff}').to_owned(),
        Err(_) => encoding_rs::WINDOWS_1252.decode(bytes).0.into_owned(),
    }
}

pub(crate) fn sections(
    path: &std::path::Path,
    format: &str,
) -> anyhow::Result<Vec<BookTextSection>> {
    let documents: Vec<(Option<String>, String)> = match format {
        "epub" => super::inspect::epub::documents(path)?
            .into_iter()
            .map(|chapter| (chapter.title, chapter.markup))
            .collect(),
        "fb2" | "fbz" => {
            let source = super::inspect::fb2::source(path, format)?;
            let body = source
                .find("<body")
                .map_or(source.as_str(), |start| &source[start..]);
            body.split("<section")
                .skip(1)
                .map(|section| (None, format!("<body>{section}")))
                .collect()
        }
        "txt" => {
            let bytes = std::fs::read(path)?;
            anyhow::ensure!(bytes.len() <= 32 * 1024 * 1024, "Text too large");
            let blocks = plain(&decode_text(&bytes));
            return Ok(blocks
                .chunks(200)
                .map(|chunk| BookTextSection {
                    title: None,
                    blocks: chunk.to_vec(),
                })
                .collect());
        }
        _ => anyhow::bail!("Text unavailable"),
    };
    Ok(documents
        .into_iter()
        .map(|(title, document)| {
            let blocks = blocks(&document);
            BookTextSection {
                title: title.or_else(|| {
                    blocks
                        .iter()
                        .find(|block| block.heading)
                        .map(|block| block.text.chars().take(120).collect())
                }),
                blocks,
            }
        })
        .filter(|section| !section.blocks.is_empty())
        .collect())
}

#[utoipa::path(
    get,
    path = "/books/{id}/text",
    operation_id = "get_book_text",
    tag = "books",
    summary = "Read a book's text",
    description = "Returns the plain text of a book file, for example to quote or summarise it.",
    params(("id" = Uuid, Path, description = "Book ID"), crate::books::text::TextQuery),
    responses((status = 200, description = "OK", body = BookText)),
    extensions(("x-pureportal" = json!({"mcp": "catalog", "area": "library"})))
)]
pub async fn text(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(id): Path<Uuid>,
    Query(TextQuery { file }): Query<TextQuery>,
) -> ApiResult<Json<BookText>> {
    let identity = auth::authenticate(&state, &headers).await?;
    let (path, probe): (String, serde_json::Value) = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT f.path,f.probe FROM media_files f JOIN book_entries b ON b.item_id=f.item_id JOIN items i ON i.id=b.item_id JOIN libraries l ON l.id=i.library_id WHERE {} AND f.id=$4 AND f.item_id=$5 AND f.available AND l.available",
        catalog::ACCESS
    )))
    .bind(identity.age_limit)
    .bind(identity.profile_id)
    .bind(identity.unlocked)
    .bind(file)
    .bind(id)
    .fetch_optional(&state.db)
    .await?
    .ok_or(ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    let format = probe["book"]["format"]
        .as_str()
        .unwrap_or_default()
        .to_owned();
    let path = catalog::roots::resolve_library(&state.config, std::path::Path::new(&path))
        .await
        .map_err(|_| ApiError(StatusCode::NOT_FOUND, "unavailable"))?;
    let sections = tokio::task::spawn_blocking(move || sections(&path, &format))
        .await
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "book_text_unavailable"))?
        .map_err(|_| ApiError(StatusCode::UNPROCESSABLE_ENTITY, "book_text_unavailable"))?;
    Ok(Json(BookText { sections }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn markup_becomes_headings_and_paragraphs() {
        let found = blocks(
            "<?xml version='1.0'?><html><head><title>Ignored</title><style>p{}</style></head><body><h1 class='c'>Chapter&nbsp;One</h1><p>First <i>line</i> &amp; more&#8230;</p><div>Second<br/>Third</div><script>alert(1)</script></body></html>",
        );
        assert_eq!(
            found
                .iter()
                .map(|block| (block.heading, block.text.as_str()))
                .collect::<Vec<_>>(),
            [
                (true, "Chapter One"),
                (false, "First line & more…"),
                (false, "Second"),
                (false, "Third"),
            ]
        );
        assert_eq!(plain("One\nline\n\nTwo").len(), 2);
    }
}
