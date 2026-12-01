use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum TitleCategory {
    Standard,
    Anime,
    Adult,
}

impl TitleCategory {
    pub fn value(self) -> &'static str {
        match self {
            Self::Standard => "standard",
            Self::Anime => "anime",
            Self::Adult => "adult",
        }
    }
}

pub fn anime(entity: &str, external_ids: &str) -> String {
    format!("title_is_anime('{entity}',{external_ids})")
}

pub fn condition(anime: &str, parameter: &str) -> String {
    format!(
        "({parameter}::text IS NULL OR CASE WHEN l.protected THEN {parameter}::text='adult' ELSE {parameter}::text<>'adult' AND ({anime})=({parameter}::text='anime') END)"
    )
}

pub fn facet(anime: &str) -> String {
    format!("CASE WHEN l.protected THEN 'adult' WHEN {anime} THEN 'anime' ELSE 'standard' END")
}

pub fn present(found: &[String]) -> Vec<TitleCategory> {
    [
        TitleCategory::Standard,
        TitleCategory::Anime,
        TitleCategory::Adult,
    ]
    .into_iter()
    .filter(|category| found.iter().any(|value| value == category.value()))
    .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn present_categories_keep_a_stable_order() {
        let found = |values: &[&str]| {
            values
                .iter()
                .map(|value| value.to_string())
                .collect::<Vec<_>>()
        };
        assert_eq!(
            present(&found(&["adult", "anime", "standard"])),
            [
                TitleCategory::Standard,
                TitleCategory::Anime,
                TitleCategory::Adult
            ]
        );
        assert_eq!(present(&found(&["anime"])), [TitleCategory::Anime]);
        assert!(present(&[]).is_empty());
    }

    #[tokio::test]
    #[ignore = "Uses supplied PostgreSQL/Redis with transaction-local fixtures; starts no servers"]
    async fn anime_requires_japanese_animation() {
        dotenvy::dotenv().ok();
        let mut config = crate::config::Config::load().unwrap();
        config.schema = format!("title_category_{}", uuid::Uuid::new_v4().simple());
        let schema = config.schema.clone();
        let state = crate::connect(config, true).await.unwrap();
        let mut transaction = state.db.begin().await.unwrap();
        sqlx::query("CREATE TEMP TABLE title_details(provider text,entity text,provider_id text,details jsonb) ON COMMIT DROP")
            .execute(&mut *transaction).await.unwrap();
        for (id, genres, language) in [
            ("1", json!(["Animation", "Drama"]), "ja"),
            ("2", json!(["Animation", "Family"]), "en"),
            ("3", json!(["Drama"]), "ja"),
        ] {
            sqlx::query("INSERT INTO title_details VALUES('tmdb','movie',$1,$2)")
                .bind(id)
                .bind(json!({"genres":genres,"original_language":language}))
                .execute(&mut *transaction)
                .await
                .unwrap();
        }
        let condition = condition(&anime("movie", "l.external_ids"), "$1");
        let sql = format!(
            "WITH l(id,external_ids,protected) AS (VALUES
            (1,'{{\"tmdb:movie\":{{\"id\":\"1\"}}}}'::jsonb,false),
            (2,'{{\"tmdb:movie\":{{\"id\":\"2\"}}}}'::jsonb,false),
            (3,'{{\"tmdb:movie\":{{\"id\":\"3\"}}}}'::jsonb,false),
            (4,'{{\"tmdb:movie\":{{\"id\":\"1\"}}}}'::jsonb,true),
            (5,'{{}}'::jsonb,false))
            SELECT l.id FROM l WHERE {condition} ORDER BY l.id"
        );
        let mut results = Vec::new();
        for category in [
            None,
            Some(TitleCategory::Anime),
            Some(TitleCategory::Standard),
            Some(TitleCategory::Adult),
        ] {
            let ids: Vec<i32> = sqlx::query_scalar(sqlx::AssertSqlSafe(sql.clone()))
                .bind(category.map(TitleCategory::value))
                .fetch_all(&mut *transaction)
                .await
                .unwrap();
            results.push(ids);
        }
        transaction.rollback().await.unwrap();
        sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
            .execute(&state.db)
            .await
            .unwrap();
        state.db.close().await;
        assert_eq!(
            results,
            [vec![1, 2, 3, 4, 5], vec![1], vec![2, 3, 5], vec![4]]
        );
    }
}
