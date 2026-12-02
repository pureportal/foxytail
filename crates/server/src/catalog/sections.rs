use crate::metadata::providers::Patch;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize, utoipa::ToSchema)]
pub enum Section {
    #[serde(rename = "movies/tv")]
    MoviesTv,
    #[serde(rename = "movies/anime")]
    MoviesAnime,
    #[serde(rename = "movies/adult")]
    MoviesAdult,
    #[serde(rename = "movies/hentai")]
    MoviesHentai,
    #[serde(rename = "series/tv")]
    SeriesTv,
    #[serde(rename = "series/anime")]
    SeriesAnime,
    #[serde(rename = "series/adult")]
    SeriesAdult,
    #[serde(rename = "series/hentai")]
    SeriesHentai,
    #[serde(rename = "books/books")]
    BooksBooks,
    #[serde(rename = "books/children")]
    BooksChildren,
    #[serde(rename = "books/comics")]
    BooksComics,
    #[serde(rename = "books/manga")]
    BooksManga,
    #[serde(rename = "music")]
    Music,
}

pub const ALL: [Section; 13] = [
    Section::MoviesTv,
    Section::MoviesAnime,
    Section::MoviesAdult,
    Section::MoviesHentai,
    Section::SeriesTv,
    Section::SeriesAnime,
    Section::SeriesAdult,
    Section::SeriesHentai,
    Section::BooksBooks,
    Section::BooksChildren,
    Section::BooksComics,
    Section::BooksManga,
    Section::Music,
];

impl Section {
    pub fn value(self) -> &'static str {
        match self {
            Self::MoviesTv => "movies/tv",
            Self::MoviesAnime => "movies/anime",
            Self::MoviesAdult => "movies/adult",
            Self::MoviesHentai => "movies/hentai",
            Self::SeriesTv => "series/tv",
            Self::SeriesAnime => "series/anime",
            Self::SeriesAdult => "series/adult",
            Self::SeriesHentai => "series/hentai",
            Self::BooksBooks => "books/books",
            Self::BooksChildren => "books/children",
            Self::BooksComics => "books/comics",
            Self::BooksManga => "books/manga",
            Self::Music => "music",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        ALL.into_iter().find(|section| section.value() == value)
    }

    pub fn directories(self) -> &'static [&'static str] {
        match self {
            Self::MoviesTv => &["Movies", "TV"],
            Self::MoviesAnime => &["Movies", "Anime"],
            Self::MoviesAdult => &["Movies", "Adult"],
            Self::MoviesHentai => &["Movies", "Hentai"],
            Self::SeriesTv => &["Series", "TV"],
            Self::SeriesAnime => &["Series", "Anime"],
            Self::SeriesAdult => &["Series", "Adult"],
            Self::SeriesHentai => &["Series", "Hentai"],
            Self::BooksBooks => &["Books", "Books"],
            Self::BooksChildren => &["Books", "Children"],
            Self::BooksComics => &["Books", "Comics"],
            Self::BooksManga => &["Books", "Manga"],
            Self::Music => &["Music"],
        }
    }

    pub fn kind(self) -> &'static str {
        match self {
            Self::MoviesTv | Self::MoviesAnime | Self::MoviesAdult | Self::MoviesHentai => "movie",
            Self::SeriesTv | Self::SeriesAdult => "series",
            Self::SeriesAnime | Self::SeriesHentai => "anime",
            Self::BooksBooks => "book",
            Self::BooksChildren => "children",
            Self::BooksComics => "comic",
            Self::BooksManga => "manga",
            Self::Music => "music",
        }
    }

    pub fn protected(self) -> bool {
        matches!(
            self,
            Self::MoviesAdult | Self::MoviesHentai | Self::SeriesAdult | Self::SeriesHentai
        )
    }

    pub fn accepts(self, kind: &str) -> bool {
        self.kind() == kind
    }

    pub fn storage(self) -> Self {
        match self {
            Self::MoviesAdult => Self::MoviesTv,
            Self::MoviesHentai => Self::MoviesAnime,
            Self::SeriesAdult => Self::SeriesTv,
            Self::SeriesHentai => Self::SeriesAnime,
            other => other,
        }
    }

    pub fn for_title(kind: &str, protected: bool, anime: bool) -> Option<Self> {
        Some(match (kind, protected, anime) {
            ("book", _, _) => Self::BooksBooks,
            ("children", _, _) => Self::BooksChildren,
            ("comic", _, _) => Self::BooksComics,
            ("manga", _, _) => Self::BooksManga,
            ("music", _, _) => Self::Music,
            ("movie", false, false) => Self::MoviesTv,
            ("movie", false, true) => Self::MoviesAnime,
            ("movie", true, false) => Self::MoviesAdult,
            ("movie", true, true) => Self::MoviesHentai,
            ("series", false, _) => Self::SeriesTv,
            ("series", true, _) => Self::SeriesAdult,
            ("anime", false, _) => Self::SeriesAnime,
            ("anime", true, _) => Self::SeriesHentai,
            _ => return None,
        })
    }
}

pub async fn of_request(
    connection: &mut sqlx::PgConnection,
    request: uuid::Uuid,
) -> sqlx::Result<Option<Section>> {
    let (kind, protected, source): (String, bool, Option<serde_json::Value>) =
        sqlx::query_as("SELECT kind,protected,source_metadata FROM requests WHERE id=$1")
            .bind(request)
            .fetch_one(connection)
            .await?;
    let anime = source
        .and_then(|source| serde_json::from_value::<Patch>(source).ok())
        .is_some_and(|source| anime(&source));
    Ok(Section::for_title(&kind, protected, anime))
}

pub async fn storage_of_request(
    connection: &mut sqlx::PgConnection,
    request: uuid::Uuid,
) -> sqlx::Result<Option<Section>> {
    Ok(of_request(connection, request).await?.map(Section::storage))
}

pub fn anime(source: &Patch) -> bool {
    source.provider == "anilist"
        || (source.fields["original_language"] == "ja"
            && source.fields["genres"]
                .as_array()
                .is_some_and(|genres| genres.iter().any(|genre| genre == "Animation")))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::metadata::providers::Reference;
    use serde_json::json;

    fn patch(provider: &str, fields: serde_json::Value) -> Patch {
        Patch {
            provider: provider.into(),
            reference: Reference {
                entity: "movie".into(),
                id: "1".into(),
                locale: "en".into(),
            },
            fields,
            external_ids: json!({}),
            aliases: Vec::new(),
            fetched_at: chrono::Utc::now(),
            attribution: String::new(),
        }
    }

    #[test]
    fn titles_land_in_the_section_their_metadata_describes() {
        assert_eq!(
            Section::for_title("movie", false, false),
            Some(Section::MoviesTv)
        );
        assert_eq!(
            Section::for_title("movie", false, true),
            Some(Section::MoviesAnime)
        );
        assert_eq!(
            Section::for_title("movie", true, false),
            Some(Section::MoviesAdult)
        );
        assert_eq!(
            Section::for_title("movie", true, true),
            Some(Section::MoviesHentai)
        );
        assert_eq!(
            Section::for_title("series", false, true),
            Some(Section::SeriesTv)
        );
        assert_eq!(
            Section::for_title("anime", false, false),
            Some(Section::SeriesAnime)
        );
        assert_eq!(
            Section::for_title("anime", true, false),
            Some(Section::SeriesHentai)
        );
        assert_eq!(
            Section::for_title("series", true, false),
            Some(Section::SeriesAdult)
        );
        assert_eq!(
            Section::for_title("manga", false, false),
            Some(Section::BooksManga)
        );
        assert_eq!(
            Section::for_title("children", false, false),
            Some(Section::BooksChildren)
        );
        assert_eq!(
            Section::for_title("comic", false, false),
            Some(Section::BooksComics)
        );
        assert_eq!(
            Section::for_title("book", false, false),
            Some(Section::BooksBooks)
        );
        assert_eq!(
            Section::for_title("music", false, false),
            Some(Section::Music)
        );
        assert_eq!(Section::for_title("photo", false, false), None);
    }

    #[test]
    fn private_sections_hold_only_protected_titles() {
        for section in ALL {
            assert_eq!(
                section.protected(),
                section.value().ends_with("/adult") || section.value().ends_with("/hentai")
            );
            assert_eq!(Section::parse(section.value()), Some(section));
            assert!(section.accepts(section.kind()));
            assert!(!section.storage().protected());
            assert_eq!(section.storage().kind(), section.kind());
        }
        assert_eq!(Section::MoviesAdult.storage(), Section::MoviesTv);
        assert_eq!(Section::SeriesHentai.storage(), Section::SeriesAnime);
        assert!(Section::BooksComics.accepts("comic"));
        assert!(!Section::BooksBooks.accepts("manga"));
        assert_eq!(Section::BooksManga.directories(), ["Books", "Manga"]);
        assert!(!Section::MoviesTv.accepts("series"));
    }

    #[test]
    fn japanese_animation_and_anilist_titles_count_as_anime() {
        assert!(anime(&patch(
            "tmdb",
            json!({"original_language":"ja","genres":["Animation","Drama"]})
        )));
        assert!(!anime(&patch(
            "tmdb",
            json!({"original_language":"en","genres":["Animation"]})
        )));
        assert!(!anime(&patch(
            "tmdb",
            json!({"original_language":"ja","genres":["Drama"]})
        )));
        assert!(anime(&patch("anilist", json!({}))));
    }
}
