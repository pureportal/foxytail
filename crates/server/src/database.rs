use sqlx::PgPool;
use uuid::Uuid;

pub(crate) async fn migrate(db: &PgPool, schema: &str) -> anyhow::Result<()> {
    let exists: bool =
        sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM pg_namespace WHERE nspname=$1)")
            .bind(schema)
            .fetch_one(db)
            .await?;
    if !exists {
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "CREATE SCHEMA IF NOT EXISTS {schema}"
        )))
        .execute(db)
        .await?;
    }
    install_identity_schema(db, schema).await?;
    sqlx::migrate!("./migrations").run(db).await?;
    sqlx::query("INSERT INTO installation(id,server_id) VALUES(true,$1) ON CONFLICT DO NOTHING")
        .bind(Uuid::new_v4())
        .execute(db)
        .await?;
    let statements: Vec<String> = sqlx::query_scalar("SELECT DISTINCT format('REVOKE INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER ON TABLE %I.%I FROM %s',n.nspname,c.relname,CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(a.grantee)) END) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN LATERAL aclexplode(c.relacl) a WHERE n.nspname=$1 AND c.relname IN ('installation','_sqlx_migrations') AND a.grantee<>c.relowner AND a.privilege_type IN ('INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER') ORDER BY 1")
        .bind(schema)
        .fetch_all(db)
        .await?;
    for statement in statements {
        sqlx::query(sqlx::AssertSqlSafe(statement))
            .execute(db)
            .await?;
    }
    Ok(())
}

async fn install_identity_schema(db: &PgPool, schema: &str) -> anyhow::Result<()> {
    let mut tx = db.begin().await?;
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended($1 || ':identity', 0))")
        .bind(schema)
        .execute(&mut *tx)
        .await?;
    for (sql, table) in [
        (pureportal_auth::CORE_SQL, "auth_sessions"),
        (pureportal_auth::ORGANIZATIONS_SQL, "organizations"),
        (pureportal_auth::SETTINGS_SQL, "auth_settings"),
    ] {
        let installed: bool =
            sqlx::query_scalar("SELECT to_regclass(quote_ident($1) || '.' || $2) IS NOT NULL")
                .bind(schema)
                .bind(table)
                .fetch_one(&mut *tx)
                .await?;
        if !installed {
            sqlx::raw_sql(sqlx::AssertSqlSafe(sql))
                .execute(&mut *tx)
                .await?;
        }
    }
    sqlx::raw_sql(pureportal_auth::USERNAMES_SQL)
        .execute(&mut *tx)
        .await?;
    let has_operator: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=$1 AND table_name='auth_settings' AND column_name='operator')",
    )
    .bind(schema)
    .fetch_one(&mut *tx)
    .await?;
    if !has_operator {
        sqlx::raw_sql(pureportal_auth::OPERATOR_SQL)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await?;
    Ok(())
}
