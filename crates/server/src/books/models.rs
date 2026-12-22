use crate::artwork::models::ArtworkRef;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;
use uuid::Uuid;

#[derive(Clone, Copy, Deserialize, Serialize, ToSchema, PartialEq, Eq, Debug)]
#[serde(rename_all = "snake_case")]
pub enum BookCategory {
    Book,
    Children,
    Comic,
    Manga,
}

impl BookCategory {
    pub fn value(self) -> &'static str {
        match self {
            Self::Book => "book",
            Self::Children => "children",
            Self::Comic => "comic",
            Self::Manga => "manga",
        }
    }
}

#[derive(Clone, Copy, Default, Deserialize, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum BookSort {
    #[default]
    Title,
    Author,
    Series,
    Added,
    Recent,
    YearDesc,
}

#[derive(Clone, Copy, Deserialize, Serialize, ToSchema, PartialEq, Eq, Debug)]
#[serde(rename_all = "snake_case")]
pub enum BookReader {
    Reflowable,
    Pdf,
    Pages,
    Download,
}

impl From<super::Reader> for BookReader {
    fn from(reader: super::Reader) -> Self {
        match reader {
            super::Reader::Reflowable => Self::Reflowable,
            super::Reader::Pdf => Self::Pdf,
            super::Reader::Pages => Self::Pages,
            super::Reader::Download => Self::Download,
        }
    }
}

#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct BookProgress {
    pub locator: String,
    pub fraction: f64,
    pub finished: bool,
    pub updated_at: DateTime<Utc>,
    pub file_id: Option<Uuid>,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct Book {
    pub id: Uuid,
    pub library_id: Uuid,
    pub title: String,
    pub category: BookCategory,
    pub authors: Vec<String>,
    pub series: Option<String>,
    pub volume: Option<f64>,
    pub year: Option<i32>,
    pub languages: Vec<String>,
    pub genres: Vec<String>,
    pub formats: Vec<String>,
    pub protected: bool,
    pub available: bool,
    pub favorite: bool,
    pub progress: Option<BookProgress>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub artwork: Option<ArtworkRef>,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct BookPage {
    pub items: Vec<Book>,
    pub next_cursor: Option<Uuid>,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct BookSeries {
    pub name: String,
    pub category: BookCategory,
    pub authors: Vec<String>,
    pub volumes: i64,
    pub finished: i64,
    pub first_id: Uuid,
    pub next_id: Option<Uuid>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub artwork: Option<ArtworkRef>,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct BookSeriesPage {
    pub items: Vec<BookSeries>,
    pub next_cursor: Option<String>,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct BookCategoryCount {
    pub category: BookCategory,
    pub count: i64,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct BookFacets {
    pub categories: Vec<BookCategoryCount>,
    pub authors: Vec<String>,
    pub genres: Vec<String>,
    pub languages: Vec<String>,
    pub years: Vec<i32>,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct BookFile {
    pub id: Uuid,
    pub format: String,
    pub reader: BookReader,
    pub size: i64,
    pub pages: Option<i64>,
    pub language: Option<String>,
    pub available: bool,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct BookDetail {
    pub book: Book,
    #[schema(schema_with = crate::api::untrusted_optional_text)]
    pub overview: Option<String>,
    pub publisher: Option<String>,
    pub isbn: Option<String>,
    pub pages: Option<i64>,
    pub right_to_left: bool,
    pub files: Vec<BookFile>,
    pub volumes: Vec<Book>,
}

#[derive(Clone, Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct BookTextBlock {
    pub heading: bool,
    #[schema(schema_with = crate::api::untrusted_text)]
    pub text: String,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct BookTextSection {
    pub title: Option<String>,
    pub blocks: Vec<BookTextBlock>,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct BookText {
    pub sections: Vec<BookTextSection>,
}

#[derive(Deserialize, ToSchema)]
#[schema(rename_all = "camelCase")]
#[serde(deny_unknown_fields)]
pub struct BookProgressInput {
    #[serde(default)]
    pub file_id: Option<Uuid>,
    #[schema(max_length = 2048)]
    pub locator: String,
    pub fraction: f64,
    pub finished: bool,
}
