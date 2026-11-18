use super::models::{Category, IndexedRelease, IndexerCapabilities, SearchCapability};
use anyhow::{Result, ensure};
use chrono::{DateTime, Utc};
use roxmltree::{Document, Node, ParsingOptions};
use std::collections::{HashMap, HashSet};

const NAMESPACE: &str = "http://www.newznab.com/DTD/2010/feeds/attributes/";

fn document(input: &str) -> Result<Document<'_>> {
    ensure!(input.len() <= 4 * 1024 * 1024, "Indexer document too large");
    let document = Document::parse_with_options(
        input,
        ParsingOptions {
            allow_dtd: false,
            nodes_limit: 50_000,
            entity_resolver: None,
        },
    )?;
    ensure!(
        !document.root_element().has_tag_name("error"),
        "Indexer API error"
    );
    Ok(document)
}

fn text(value: &str, limit: usize) -> Result<String> {
    ensure!(
        !value.trim().is_empty() && value.len() <= limit && !value.chars().any(char::is_control),
        "Invalid indexer field"
    );
    Ok(value.trim().to_owned())
}

fn number(node: Node<'_, '_>, name: &str) -> Result<u32> {
    Ok(node
        .attribute(name)
        .ok_or_else(|| anyhow::anyhow!("Missing indexer number"))?
        .parse()?)
}

pub(super) fn capabilities(input: &str) -> Result<IndexerCapabilities> {
    let document = document(input)?;
    let root = document.root_element();
    ensure!(root.has_tag_name("caps"), "Invalid capabilities root");
    let limits = root
        .children()
        .find(|n| n.has_tag_name("limits"))
        .ok_or_else(|| anyhow::anyhow!("Missing indexer limits"))?;
    let max_limit = number(limits, "max")?;
    ensure!((1..=100_000).contains(&max_limit), "Invalid indexer limit");
    let mut searches = Vec::new();
    let searching = root
        .children()
        .find(|n| n.has_tag_name("searching"))
        .ok_or_else(|| anyhow::anyhow!("Missing search capabilities"))?;
    for node in searching.children().filter(|n| n.is_element()) {
        let function = match node.tag_name().name() {
            "search" => "search",
            "tv-search" => "tvsearch",
            "movie-search" => "movie",
            "music-search" => "music",
            "book-search" => "book",
            _ => continue,
        };
        let parameters = node
            .attribute("supportedParams")
            .unwrap_or("")
            .split(',')
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .map(|v| text(v, 40))
            .collect::<Result<Vec<_>>>()?;
        ensure!(
            parameters.len() <= 64
                && !searches
                    .iter()
                    .any(|s: &SearchCapability| s.function == function),
            "Invalid search capability"
        );
        searches.push(SearchCapability {
            function: function.into(),
            available: node.attribute("available") == Some("yes"),
            parameters,
        });
    }
    let mut categories = Vec::new();
    let mut ids = HashSet::new();
    let section = root
        .children()
        .find(|n| n.has_tag_name("categories"))
        .ok_or_else(|| anyhow::anyhow!("Missing indexer categories"))?;
    for category in section.children().filter(|n| n.has_tag_name("category")) {
        let id = number(category, "id")?;
        ensure!(id > 0 && ids.insert(id), "Invalid category identity");
        categories.push(Category {
            id,
            name: text(category.attribute("name").unwrap_or(""), 160)?,
            parent_id: None,
        });
        for subcategory in category.children().filter(|n| n.has_tag_name("subcat")) {
            let child = number(subcategory, "id")?;
            ensure!(child > 0 && ids.insert(child), "Invalid category identity");
            categories.push(Category {
                id: child,
                name: text(subcategory.attribute("name").unwrap_or(""), 160)?,
                parent_id: Some(id),
            });
        }
    }
    ensure!(categories.len() <= 2000, "Too many categories");
    Ok(IndexerCapabilities {
        max_limit,
        searches,
        categories,
    })
}

fn optional_text(value: Option<&str>) -> Option<String> {
    let value = value?.trim();
    (!value.is_empty() && value.len() <= 500 && !value.chars().any(char::is_control))
        .then(|| value.to_owned())
}

fn ordinal(value: &str, prefix: char) -> Option<u32> {
    let value = value.trim();
    let digits = value
        .strip_prefix(prefix)
        .or_else(|| value.strip_prefix(prefix.to_ascii_lowercase()))
        .unwrap_or(value);
    digits.parse().ok()
}

fn imdb_identifier(value: &str) -> Option<String> {
    let digits = value.strip_prefix("tt").unwrap_or(value);
    let number: u64 = digits.parse().ok()?;
    ((1..=12).contains(&digits.len()) && number > 0).then(|| format!("tt{digits:0>7}"))
}

pub(super) fn identifier(value: &str) -> Result<String> {
    let identifier = if value.starts_with("http://") || value.starts_with("https://") {
        let url = url::Url::parse(value)?;
        ensure!(
            url.username().is_empty()
                && url.password().is_none()
                && url.query().is_none()
                && url.fragment().is_none(),
            "Invalid release identifier"
        );
        url.path_segments()
            .and_then(|mut p| p.next_back())
            .unwrap_or("")
            .to_owned()
    } else {
        value.to_owned()
    };
    ensure!(
        (1..=160).contains(&identifier.len())
            && identifier
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_')),
        "Invalid release identifier"
    );
    Ok(identifier)
}

pub(super) struct Page {
    pub total: u64,
    pub listed: u32,
    pub releases: Vec<(String, IndexedRelease)>,
}

fn title(value: &str) -> Result<String> {
    let readable: String = value.chars().filter(|c| !c.is_control()).collect();
    text(&readable, 500)
}

fn release(item: Node<'_, '_>) -> Result<(String, IndexedRelease)> {
    let mut attributes: HashMap<&str, &str> = HashMap::new();
    let mut categories = Vec::new();
    for attr in item
        .children()
        .filter(|n| n.has_tag_name((NAMESPACE, "attr")))
    {
        let name = attr.attribute("name").unwrap_or("");
        let value = attr.attribute("value").unwrap_or("");
        if name == "category" {
            let id: u32 = value.parse()?;
            ensure!(id > 0 && categories.len() < 64, "Invalid release category");
            if !categories.contains(&id) {
                categories.push(id);
            }
        } else if matches!(
            name,
            "guid"
                | "size"
                | "password"
                | "language"
                | "team"
                | "imdb"
                | "imdbid"
                | "tmdb"
                | "tmdbid"
                | "season"
                | "episode"
                | "subs"
        ) {
            attributes.entry(name).or_insert(value);
        }
    }
    let field = |name| {
        item.children()
            .find(|n| n.has_tag_name(name))
            .and_then(|n| n.text())
    };
    let guid = identifier(
        attributes
            .get("guid")
            .copied()
            .or_else(|| field("guid"))
            .unwrap_or(""),
    )?;
    let size = attributes
        .get("size")
        .ok_or_else(|| anyhow::anyhow!("Missing release size"))?
        .parse::<u64>()?;
    ensure!(size > 0 && size <= i64::MAX as u64, "Invalid release size");
    let published_at = field("pubDate")
        .map(DateTime::parse_from_rfc2822)
        .transpose()?
        .map(|d| d.with_timezone(&Utc));
    let passworded = attributes.get("password").copied() == Some("1");
    let imdb_id = attributes
        .get("imdbid")
        .or_else(|| attributes.get("imdb"))
        .and_then(|value| imdb_identifier(value));
    let tmdb_id = attributes
        .get("tmdbid")
        .or_else(|| attributes.get("tmdb"))
        .filter(|value| value.parse::<u32>().is_ok_and(|id| id > 0))
        .map(|value| (*value).to_owned());
    Ok((
        guid,
        IndexedRelease {
            title: title(field("title").unwrap_or(""))?,
            size,
            published_at,
            categories,
            passworded,
            inner_archive: attributes.get("password").copied() == Some("2"),
            language: optional_text(attributes.get("language").copied()),
            release_group: optional_text(attributes.get("team").copied()),
            imdb_id,
            tmdb_id,
            season: attributes.get("season").and_then(|v| ordinal(v, 'S')),
            episode: attributes.get("episode").and_then(|v| ordinal(v, 'E')),
            subtitles: optional_text(attributes.get("subs").copied()),
        },
    ))
}

pub(super) fn releases(input: &str, offset: u32, limit: u32) -> Result<Page> {
    let document = document(input)?;
    ensure!(
        document.root_element().has_tag_name("rss"),
        "Invalid release root"
    );
    let channel = document
        .root_element()
        .children()
        .find(|n| n.has_tag_name("channel"))
        .ok_or_else(|| anyhow::anyhow!("Missing channel"))?;
    let response = channel
        .children()
        .find(|n| n.has_tag_name((NAMESPACE, "response")))
        .ok_or_else(|| anyhow::anyhow!("Missing result count"))?;
    let total: u64 = response
        .attribute("total")
        .ok_or_else(|| anyhow::anyhow!("Missing result count"))?
        .parse()?;
    ensure!(
        number(response, "offset")? == offset,
        "Unexpected result offset"
    );
    ensure!(total <= i64::MAX as u64, "Invalid result count");
    let items: Vec<Node<'_, '_>> = channel
        .children()
        .filter(|n| n.has_tag_name("item"))
        .collect();
    ensure!(items.len() <= limit as usize, "Too many release results");
    ensure!(
        items.is_empty() || total >= u64::from(offset) + items.len() as u64,
        "Invalid result count"
    );
    let mut releases = Vec::new();
    let mut guids = HashSet::new();
    for item in &items {
        match release(*item) {
            Ok((guid, release)) => {
                if guids.insert(guid.clone()) {
                    releases.push((guid, release));
                }
            }
            Err(error) => {
                tracing::warn!(error_code = "indexer_release_unreadable", cause = %error, "Indexer release skipped");
            }
        }
    }
    Ok(Page {
        total,
        listed: items.len() as u32,
        releases,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    const CAPS: &str = "<caps><limits max='100' default='50'/><searching><search available='yes' supportedParams='q,cat'/><movie-search available='no'/></searching><categories><category id='3000' name='Audio'><subcat id='3040' name='Lossless'/></category></categories></caps>";
    const FEED: &str = "<rss xmlns:n='http://www.newznab.com/DTD/2010/feeds/attributes/'><channel><n:response offset='0' total='1'/><item><title>Album &amp; Artist FLAC</title><guid>https://index.invalid/details/abc-1</guid><link>http://169.254.169.254/private?apikey=secret</link><n:attr name='size' value='1024'/><n:attr name='category' value='3040'/><n:attr name='imdb' value='0012345'/></item></channel></rss>";

    #[test]
    fn reads_declared_capabilities_and_sanitized_release_claims() {
        let caps = capabilities(CAPS).unwrap();
        assert_eq!(caps.categories[1].parent_id, Some(3000));
        assert!(!caps.searches[1].available);
        let Page {
            total, releases, ..
        } = releases(FEED, 0, 100).unwrap();
        assert_eq!(total, 1);
        assert_eq!(releases[0].0, "abc-1");
        let nested = super::releases(&FEED.replace("</item>", "<n:attr name='password' value='2'/><n:attr name='team' value='TEAM'/><n:attr name='group' value='alt.binaries.test'/></item>"), 0, 100).unwrap().releases;
        assert!(nested[0].1.inner_archive);
        assert!(!nested[0].1.passworded);
        assert_eq!(nested[0].1.release_group.as_deref(), Some("TEAM"));
        assert_eq!(releases[0].1.title, "Album & Artist FLAC");
        assert_eq!(releases[0].1.imdb_id.as_deref(), Some("tt0012345"));
        let output = serde_json::to_string(&releases[0].1).unwrap();
        assert!(!output.contains("secret") && !output.contains("169.254"));
    }

    #[test]
    fn rejects_entities_malformed_counts_and_unusable_identities() {
        for input in [
            format!("<!DOCTYPE caps [<!ENTITY x SYSTEM 'file:///secret'>]>{CAPS}"),
            CAPS.replace("max='100'", "max='0'"),
            "<error code='100' description='private credentials'/>".into(),
        ] {
            assert!(capabilities(&input).is_err());
        }
        for input in [
            FEED.replace("total='1'", "total='0'"),
            FEED.replace("offset='0'", "offset='100'"),
        ] {
            assert!(releases(&input, 0, 100).is_err());
        }
        for id in [
            "abc?apikey=secret",
            "../secret",
            "https://index.invalid/a?apikey=secret",
            "https://user:pass@index.invalid/abc",
            "https://index.invalid/abc#private",
        ] {
            assert!(identifier(id).is_err());
        }
    }

    #[test]
    fn reads_the_attribute_shapes_real_indexers_send() {
        let attributes = "<n:attr name='password' value='-1'/><n:attr name='imdb' value='9253284'/><n:attr name='imdb' value='9253284'/><n:attr name='tmdb' value='83867'/><n:attr name='language' value='English,German'/><n:attr name='subs' value='English'/><n:attr name='season' value='S01'/><n:attr name='episode' value='E05'/>";
        let parsed = releases(
            &FEED.replace("<n:attr name='imdb' value='0012345'/>", attributes),
            0,
            100,
        )
        .unwrap()
        .releases;
        let release = &parsed[0].1;
        assert!(!release.passworded && !release.inner_archive);
        assert_eq!(release.imdb_id.as_deref(), Some("tt9253284"));
        assert_eq!(release.tmdb_id.as_deref(), Some("83867"));
        assert_eq!(release.language.as_deref(), Some("English,German"));
        assert_eq!(release.subtitles.as_deref(), Some("English"));
        assert_eq!((release.season, release.episode), (Some(1), Some(5)));
        let blank = releases(
            &FEED.replace(
                "value='0012345'/>",
                "value='0'/><n:attr name='language' value=''/>",
            ),
            0,
            100,
        )
        .unwrap()
        .releases;
        assert_eq!(blank[0].1.imdb_id, None);
        assert_eq!(blank[0].1.language, None);
    }

    #[test]
    fn enforces_requested_page_offset_size_and_reported_total() {
        let page = FEED.replace("offset='0' total='1'", "offset='2' total='3'");
        assert_eq!(releases(&page, 2, 1).unwrap().total, 3);
        assert!(releases(&page, 0, 1).is_err());
        assert!(releases(&page.replace("total='3'", "total='2'"), 2, 1).is_err());
        let item = FEED
            .split("<item>")
            .nth(1)
            .unwrap()
            .split("</item>")
            .next()
            .unwrap();
        let duplicate = FEED
            .replace("total='1'", "total='2'")
            .replace("</channel>", &format!("<item>{item}</item></channel>"));
        assert!(releases(&duplicate, 0, 1).is_err());
    }

    #[test]
    fn unreadable_releases_are_skipped_without_losing_the_page() {
        let item = FEED
            .split("<item>")
            .nth(1)
            .unwrap()
            .split("</item>")
            .next()
            .unwrap();
        let mojibake = item
            .replace(
                "Album &amp; Artist FLAC",
                "Album \u{c3}\u{8c}MM\u{c3}\u{98}RT FLAC",
            )
            .replace("abc-1", "abc-2");
        let empty = item
            .replace("value='1024'", "value='0'")
            .replace("abc-1", "abc-3");
        let page = FEED.replace("total='1'", "total='4'").replace(
            "</channel>",
            &format!("<item>{mojibake}</item><item>{empty}</item><item>{item}</item></channel>"),
        );
        let page = releases(&page, 0, 4).unwrap();
        assert_eq!(page.listed, 4);
        let titles: Vec<(&str, &str)> = page
            .releases
            .iter()
            .map(|(guid, release)| (guid.as_str(), release.title.as_str()))
            .collect();
        assert_eq!(
            titles,
            [
                ("abc-1", "Album & Artist FLAC"),
                ("abc-2", "Album \u{c3}MM\u{c3}RT FLAC")
            ]
        );
    }
}
