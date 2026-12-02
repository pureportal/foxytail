use futures_util::FutureExt;
use media_server::{config::Config, security};
use sqlx::Connection;
use uuid::Uuid;

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis with qualified DML and hostile temporary tables"]
async fn permission_triggers_bind_the_installation_schema_independently_of_the_callers_search_path()
{
    dotenvy::dotenv().ok();
    let directory = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_scope_{}", Uuid::new_v4().simple());
    config.data_root = directory.path().into();
    let schema = config.schema.clone();
    let mut outside = sqlx::PgConnection::connect_with(&config.database)
        .await
        .unwrap();
    let state = media_server::connect(config, true).await.unwrap();
    let outcome = std::panic::AssertUnwindSafe(async {
        let account = Uuid::new_v4();
        let profile = Uuid::new_v4();
        let library = Uuid::new_v4();
        let item = Uuid::new_v4();
        let file = Uuid::new_v4();
        let session = Uuid::new_v4();
        let ticket = Uuid::new_v4();
        sqlx::query("INSERT INTO accounts(id,username,password_hash,admin,adult) VALUES($1,'Schema owner','schema-fixture',true,true)")
            .bind(account).execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO profiles(id,account_id,name) VALUES($1,$2,'Schema profile')")
            .bind(profile).bind(account).execute(&state.db).await.unwrap();
        sqlx::query("WITH library AS (INSERT INTO libraries(id,name,protected) VALUES($1,'Schema private',true) RETURNING id) INSERT INTO library_folders(id,library_id,kind,path,section,root) SELECT gen_random_uuid(),id,'movie',$2,'movies/adult',$2 FROM library")
            .bind(library).bind(directory.path().to_str().unwrap()).execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO library_grants(library_id,profile_id) VALUES($1,$2)")
            .bind(library).bind(profile).execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO items(id,library_id,kind,title,sort_title) VALUES($1,$2,'movie','Schema fixture','schema fixture')")
            .bind(item).bind(library).execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO media_files(id,item_id,path,size,file_revision,fingerprint,probe) VALUES($1,$2,$3,1,$4,$4,'{}')")
            .bind(file).bind(item).bind(directory.path().join("schema.mp4").to_str().unwrap()).bind("a".repeat(64)).execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO sessions(id,account_id,profile_id,token_hash,csrf,device_name,expires_at,unlocked_until) VALUES($1,$2,$3,$4,$5,'Schema client',now()+interval '1 hour',now()+interval '15 minutes')")
            .bind(session).bind(account).bind(profile).bind(security::digest(&security::token())).bind(security::token()).execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO playback_sessions(id,session_id,profile_id,file_id,source_fingerprint,ticket_hash,plan,expires_at) VALUES($1,$2,$3,$4,$5,$6,'{}',now()+interval '30 minutes')")
            .bind(ticket).bind(session).bind(profile).bind(file).bind("a".repeat(64)).bind(security::digest(&security::token())).execute(&state.db).await.unwrap();
        sqlx::query("SET search_path TO pg_catalog,pg_temp").execute(&mut outside).await.unwrap();
        sqlx::raw_sql("CREATE TEMP TABLE profiles(id uuid PRIMARY KEY,permissions_version uuid NOT NULL); CREATE TEMP TABLE sessions(profile_id uuid,unlocked_until timestamptz); CREATE TEMP TABLE playback_sessions(profile_id uuid,cancelled boolean);")
            .execute(&mut outside).await.unwrap();
        let decoy = Uuid::new_v4();
        sqlx::query("INSERT INTO pg_temp.profiles(id,permissions_version) VALUES($1,$2)")
            .bind(profile).bind(decoy).execute(&mut outside).await.unwrap();
        sqlx::query("INSERT INTO pg_temp.sessions(profile_id,unlocked_until) VALUES($1,now()+interval '1 hour')")
            .bind(profile).execute(&mut outside).await.unwrap();
        sqlx::query("INSERT INTO pg_temp.playback_sessions(profile_id,cancelled) VALUES($1,false)")
            .bind(profile).execute(&mut outside).await.unwrap();
        let before: Uuid = sqlx::query_scalar("SELECT permissions_version FROM profiles WHERE id=$1")
            .bind(profile).fetch_one(&state.db).await.unwrap();
        sqlx::query(sqlx::AssertSqlSafe(format!("DELETE FROM {schema}.library_grants WHERE library_id=$1 AND profile_id=$2")))
            .bind(library).bind(profile).execute(&mut outside).await.unwrap();
        let changed: Uuid = sqlx::query_scalar("SELECT permissions_version FROM profiles WHERE id=$1")
            .bind(profile).fetch_one(&state.db).await.unwrap();
        assert_ne!(changed, before);
        let relocked: bool = sqlx::query_scalar("SELECT unlocked_until IS NULL FROM sessions WHERE id=$1")
            .bind(session).fetch_one(&state.db).await.unwrap();
        assert!(relocked);
        let cancelled: bool = sqlx::query_scalar("SELECT cancelled FROM playback_sessions WHERE id=$1")
            .bind(ticket).fetch_one(&state.db).await.unwrap();
        assert!(cancelled);
        sqlx::query(sqlx::AssertSqlSafe(format!("UPDATE {schema}.accounts SET admin=false WHERE id=$1")))
            .bind(account).execute(&mut outside).await.unwrap();
        let role_changed: Uuid = sqlx::query_scalar("SELECT permissions_version FROM profiles WHERE id=$1")
            .bind(profile).fetch_one(&state.db).await.unwrap();
        assert_ne!(role_changed, changed);
        sqlx::query(sqlx::AssertSqlSafe(format!("UPDATE {schema}.accounts SET adult=false,child=true WHERE id=$1")))
            .bind(account).execute(&mut outside).await.unwrap();
        let child_changed: Uuid = sqlx::query_scalar("SELECT permissions_version FROM profiles WHERE id=$1")
            .bind(profile).fetch_one(&state.db).await.unwrap();
        assert_ne!(child_changed, role_changed);
        assert_eq!(sqlx::query_scalar::<_,Uuid>("SELECT permissions_version FROM pg_temp.profiles WHERE id=$1").bind(profile).fetch_one(&mut outside).await.unwrap(),decoy);
        assert!(sqlx::query_scalar::<_,bool>("SELECT unlocked_until IS NOT NULL FROM pg_temp.sessions WHERE profile_id=$1").bind(profile).fetch_one(&mut outside).await.unwrap());
        assert!(!sqlx::query_scalar::<_,bool>("SELECT cancelled FROM pg_temp.playback_sessions WHERE profile_id=$1").bind(profile).fetch_one(&mut outside).await.unwrap());
        sqlx::query(sqlx::AssertSqlSafe(format!("INSERT INTO {schema}.library_grants(library_id,profile_id) VALUES($1,$2)")))
            .bind(library).bind(profile).execute(&mut outside).await.unwrap();
        sqlx::query(sqlx::AssertSqlSafe(format!("DELETE FROM {schema}.playback_sessions WHERE id=$1")))
            .bind(ticket).execute(&mut outside).await.unwrap();
        sqlx::query(sqlx::AssertSqlSafe(format!("DELETE FROM {schema}.libraries WHERE id=$1")))
            .bind(library).execute(&mut outside).await.unwrap();
        assert_ne!(sqlx::query_scalar::<_,Uuid>("SELECT permissions_version FROM profiles WHERE id=$1").bind(profile).fetch_one(&state.db).await.unwrap(),child_changed);
    }).catch_unwind().await;
    outside.close().await.unwrap();
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(error) = outcome {
        std::panic::resume_unwind(error);
    }
}
