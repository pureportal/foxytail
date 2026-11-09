use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum TitleCategory {
    Standard,
    Anime,
}

impl TitleCategory {
    pub fn value(self) -> &'static str {
        match self {
            Self::Standard => "standard",
            Self::Anime => "anime",
        }
    }
}

pub fn anime(entity: &str, external_ids: &str) -> String {
    format!(
        "EXISTS(SELECT 1 FROM title_details d WHERE d.provider='tmdb' AND d.entity='{entity}' AND d.provider_id={external_ids}->'tmdb:{entity}'->>'id' AND NOT l.protected AND d.details->'genres' ? 'Animation' AND d.details->>'original_language'='ja')"
    )
}

pub fn condition(anime: &str, parameter: &str) -> String {
    format!("({parameter}::text IS NULL OR ({anime})=({parameter}::text='anime'))")
}

pub fn present(anime: &[bool]) -> Vec<TitleCategory> {
    [TitleCategory::Standard, TitleCategory::Anime]
        .into_iter()
        .filter(|category| anime.contains(&(*category == TitleCategory::Anime)))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use sqlx::Connection;

    #[test]
    fn present_categories_keep_a_stable_order() {
        assert_eq!(
            present(&[true, false]),
            [TitleCategory::Standard, TitleCategory::Anime]
        );
        assert_eq!(present(&[true]), [TitleCategory::Anime]);
        assert!(present(&[]).is_empty());
    }

    #[tokio::test]
    #[ignore = "Uses configured PostgreSQL with transaction-local fixtures; starts no servers"]
    async fn anime_requires_japanese_animation_outside_protected_libraries() {
        dotenvy::dotenv().ok();
        let config = crate::config::Config::load().unwrap();
        let mut connection = sqlx::PgConnection::connect_with(&config.database)
            .await
            .unwrap();
        let mut transaction = connection.begin().await.unwrap();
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
        for (category, expected) in [
            (None, vec![1, 2, 3, 4, 5]),
            (Some(TitleCategory::Anime), vec![1]),
            (Some(TitleCategory::Standard), vec![2, 3, 4, 5]),
        ] {
            let ids: Vec<i32> = sqlx::query_scalar(sqlx::AssertSqlSafe(sql.clone()))
                .bind(category.map(TitleCategory::value))
                .fetch_all(&mut *transaction)
                .await
                .unwrap();
            assert_eq!(ids, expected, "{category:?}");
        }
        transaction.rollback().await.unwrap();
    }
}
