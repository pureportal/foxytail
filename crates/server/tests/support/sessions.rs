use media_server::security;
use sqlx::PgPool;
use uuid::Uuid;

#[derive(Clone)]
pub struct SessionScope {
    pub session_id: Uuid,
    pub profile_id: Uuid,
}

pub async fn seed_session(
    database: &PgPool,
    account: Uuid,
    profile: Uuid,
    name: &str,
) -> (String, SessionScope) {
    let token = security::token();
    let session = Uuid::new_v4();
    sqlx::query("INSERT INTO sessions(id,account_id,profile_id,token_hash,csrf,device_name,device,administration,expires_at,access_expires_at) VALUES($1,$2,$3,$4,$5,$6,false,true,now()+interval '28 days',now()+interval '24 hours')")
        .bind(session).bind(account).bind(profile).bind(security::digest(&token)).bind(security::token()).bind(name).execute(database).await.unwrap();
    (
        token,
        SessionScope {
            session_id: session,
            profile_id: profile,
        },
    )
}
