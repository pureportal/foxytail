use pureportal_api::{
    oauth::{
        AccessTokenRecord, ApplicationType, Approval, AuthorizationRequestRecord, ClientKind,
        ClientPurpose, ClientRecord, GrantRecord, OAuthStore, StoreError, StoreResult,
        TokenEndpointAuthMethod, TokenKind, TokenRecord,
    },
    scope::Scope,
};
use sqlx::{FromRow, PgPool};
use time::OffsetDateTime;
use uuid::Uuid;

pub(crate) struct PgOAuthStore {
    db: PgPool,
}

impl PgOAuthStore {
    pub(crate) fn new(db: PgPool) -> Self {
        Self { db }
    }
}

fn account(user_id: &str) -> StoreResult<Uuid> {
    Ok(Uuid::parse_str(user_id)?)
}

fn scope_names(scopes: &[Scope]) -> Vec<&'static str> {
    scopes.iter().map(|scope| scope.as_str()).collect()
}

fn parse_scopes(names: Vec<String>) -> StoreResult<Vec<Scope>> {
    Ok(names
        .iter()
        .map(|name| name.parse::<Scope>().map_err(|error| error.to_string()))
        .collect::<Result<_, _>>()?)
}

fn unknown(column: &str, value: &str) -> StoreError {
    format!("Unknown {column} {value:?} in the OAuth store").into()
}

fn kind_name(kind: ClientKind) -> &'static str {
    match kind {
        ClientKind::Cimd => "cimd",
        ClientKind::Dcr => "dcr",
        ClientKind::Static => "static",
    }
}

fn purpose_name(purpose: ClientPurpose) -> &'static str {
    match purpose {
        ClientPurpose::Mcp => "mcp",
        ClientPurpose::FirstParty => "first_party",
    }
}

fn application_name(application: ApplicationType) -> &'static str {
    match application {
        ApplicationType::Native => "native",
        ApplicationType::Web => "web",
    }
}

fn method_name(method: TokenEndpointAuthMethod) -> &'static str {
    match method {
        TokenEndpointAuthMethod::None => "none",
        TokenEndpointAuthMethod::ClientSecretBasic => "client_secret_basic",
        TokenEndpointAuthMethod::ClientSecretPost => "client_secret_post",
    }
}

fn token_kind_name(kind: TokenKind) -> &'static str {
    match kind {
        TokenKind::Access => "access",
        TokenKind::Refresh => "refresh",
    }
}

#[derive(FromRow)]
struct ClientRow {
    client_id: String,
    kind: String,
    purpose: String,
    client_name: String,
    logo_uri: Option<String>,
    client_uri: Option<String>,
    redirect_uris: Vec<String>,
    application_type: String,
    token_endpoint_auth_method: String,
    client_secret_hash: Option<String>,
    created_at: OffsetDateTime,
    expires_at: Option<OffsetDateTime>,
    last_authorized_at: Option<OffsetDateTime>,
}

impl TryFrom<ClientRow> for ClientRecord {
    type Error = StoreError;

    fn try_from(row: ClientRow) -> StoreResult<Self> {
        Ok(Self {
            kind: match row.kind.as_str() {
                "cimd" => ClientKind::Cimd,
                "dcr" => ClientKind::Dcr,
                "static" => ClientKind::Static,
                other => return Err(unknown("client kind", other)),
            },
            purpose: match row.purpose.as_str() {
                "mcp" => ClientPurpose::Mcp,
                "first_party" => ClientPurpose::FirstParty,
                other => return Err(unknown("client purpose", other)),
            },
            application_type: match row.application_type.as_str() {
                "native" => ApplicationType::Native,
                "web" => ApplicationType::Web,
                other => return Err(unknown("application type", other)),
            },
            token_endpoint_auth_method: match row.token_endpoint_auth_method.as_str() {
                "none" => TokenEndpointAuthMethod::None,
                "client_secret_basic" => TokenEndpointAuthMethod::ClientSecretBasic,
                "client_secret_post" => TokenEndpointAuthMethod::ClientSecretPost,
                other => return Err(unknown("token endpoint auth method", other)),
            },
            client_id: row.client_id,
            client_name: row.client_name,
            logo_uri: row.logo_uri,
            client_uri: row.client_uri,
            redirect_uris: row.redirect_uris,
            client_secret_hash: row.client_secret_hash,
            created_at: row.created_at,
            expires_at: row.expires_at,
            last_authorized_at: row.last_authorized_at,
        })
    }
}

const REQUEST_COLUMNS: &str = "id,client_id,redirect_uri,scopes,state,code_challenge,resource,created_at,expires_at,approval_user_id,approval_tenant_id,granted_scopes,code_hash,code_expires_at,grant_id,code_used_at";

#[derive(FromRow)]
struct RequestRow {
    id: String,
    client_id: String,
    redirect_uri: String,
    scopes: Vec<String>,
    state: String,
    code_challenge: String,
    resource: String,
    created_at: OffsetDateTime,
    expires_at: OffsetDateTime,
    approval_user_id: Option<Uuid>,
    approval_tenant_id: Option<String>,
    granted_scopes: Option<Vec<String>>,
    code_hash: Option<String>,
    code_expires_at: Option<OffsetDateTime>,
    grant_id: Option<String>,
    code_used_at: Option<OffsetDateTime>,
}

impl TryFrom<RequestRow> for AuthorizationRequestRecord {
    type Error = StoreError;

    fn try_from(row: RequestRow) -> StoreResult<Self> {
        let approval = match (
            row.approval_user_id,
            row.granted_scopes,
            row.code_hash,
            row.code_expires_at,
            row.grant_id,
        ) {
            (Some(user), Some(scopes), Some(code_hash), Some(code_expires_at), Some(grant_id)) => {
                Some(Approval {
                    user_id: user.to_string(),
                    tenant_id: row.approval_tenant_id,
                    granted_scopes: parse_scopes(scopes)?,
                    code_hash,
                    code_expires_at,
                    grant_id,
                })
            }
            (None, None, None, None, None) => None,
            _ => {
                return Err(
                    format!("Authorization request {} has a partial approval", row.id).into(),
                );
            }
        };
        Ok(Self {
            id: row.id,
            client_id: row.client_id,
            redirect_uri: row.redirect_uri,
            scopes: parse_scopes(row.scopes)?,
            state: row.state,
            code_challenge: row.code_challenge,
            resource: row.resource,
            created_at: row.created_at,
            expires_at: row.expires_at,
            approval,
            code_used_at: row.code_used_at,
        })
    }
}

const GRANT_COLUMNS: &str = "id,user_id,tenant_id,client_id,scopes,resource,created_at,absolute_expires_at,last_used_at,revoked_at";

#[derive(FromRow)]
struct GrantRow {
    id: String,
    user_id: Uuid,
    tenant_id: Option<String>,
    client_id: String,
    scopes: Vec<String>,
    resource: String,
    created_at: OffsetDateTime,
    absolute_expires_at: OffsetDateTime,
    last_used_at: Option<OffsetDateTime>,
    revoked_at: Option<OffsetDateTime>,
}

impl TryFrom<GrantRow> for GrantRecord {
    type Error = StoreError;

    fn try_from(row: GrantRow) -> StoreResult<Self> {
        Ok(Self {
            id: row.id,
            user_id: row.user_id.to_string(),
            tenant_id: row.tenant_id,
            client_id: row.client_id,
            scopes: parse_scopes(row.scopes)?,
            resource: row.resource,
            created_at: row.created_at,
            absolute_expires_at: row.absolute_expires_at,
            last_used_at: row.last_used_at,
            revoked_at: row.revoked_at,
        })
    }
}

const TOKEN_COLUMNS: &str = "hash,grant_id,kind,scopes,created_at,expires_at,rotated_at,revoked_at,successor_hash,refresh_hash,used_at";

#[derive(FromRow)]
struct TokenRow {
    hash: String,
    grant_id: String,
    kind: String,
    scopes: Vec<String>,
    created_at: OffsetDateTime,
    expires_at: OffsetDateTime,
    rotated_at: Option<OffsetDateTime>,
    revoked_at: Option<OffsetDateTime>,
    successor_hash: Option<String>,
    refresh_hash: Option<String>,
    used_at: Option<OffsetDateTime>,
}

impl TryFrom<TokenRow> for TokenRecord {
    type Error = StoreError;

    fn try_from(row: TokenRow) -> StoreResult<Self> {
        Ok(Self {
            kind: match row.kind.as_str() {
                "access" => TokenKind::Access,
                "refresh" => TokenKind::Refresh,
                other => return Err(unknown("token kind", other)),
            },
            hash: row.hash,
            grant_id: row.grant_id,
            scopes: parse_scopes(row.scopes)?,
            created_at: row.created_at,
            expires_at: row.expires_at,
            rotated_at: row.rotated_at,
            revoked_at: row.revoked_at,
            successor_hash: row.successor_hash,
            refresh_hash: row.refresh_hash,
            used_at: row.used_at,
        })
    }
}

const ACCESS_TOKEN_COLUMNS: &str =
    "id,hash,user_id,tenant_id,name,scopes,resource,created_at,expires_at,last_used_at,revoked_at";

#[derive(FromRow)]
struct AccessTokenRow {
    id: String,
    hash: String,
    user_id: Uuid,
    tenant_id: Option<String>,
    name: String,
    scopes: Vec<String>,
    resource: String,
    created_at: OffsetDateTime,
    expires_at: OffsetDateTime,
    last_used_at: Option<OffsetDateTime>,
    revoked_at: Option<OffsetDateTime>,
}

impl TryFrom<AccessTokenRow> for AccessTokenRecord {
    type Error = StoreError;

    fn try_from(row: AccessTokenRow) -> StoreResult<Self> {
        Ok(Self {
            id: row.id,
            hash: row.hash,
            user_id: row.user_id.to_string(),
            tenant_id: row.tenant_id,
            name: row.name,
            scopes: parse_scopes(row.scopes)?,
            resource: row.resource,
            created_at: row.created_at,
            expires_at: row.expires_at,
            last_used_at: row.last_used_at,
            revoked_at: row.revoked_at,
        })
    }
}

fn select(columns: &str, table: &str, condition: &str) -> sqlx::AssertSqlSafe<String> {
    sqlx::AssertSqlSafe(format!("SELECT {columns} FROM {table} WHERE {condition}"))
}

impl OAuthStore for PgOAuthStore {
    async fn upsert_client(&self, client: ClientRecord) -> StoreResult<()> {
        sqlx::query("INSERT INTO oauth_clients(client_id,kind,purpose,client_name,logo_uri,client_uri,redirect_uris,application_type,token_endpoint_auth_method,client_secret_hash,created_at,expires_at,last_authorized_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) ON CONFLICT (client_id) DO UPDATE SET kind=EXCLUDED.kind,purpose=EXCLUDED.purpose,client_name=EXCLUDED.client_name,logo_uri=EXCLUDED.logo_uri,client_uri=EXCLUDED.client_uri,redirect_uris=EXCLUDED.redirect_uris,application_type=EXCLUDED.application_type,token_endpoint_auth_method=EXCLUDED.token_endpoint_auth_method,client_secret_hash=EXCLUDED.client_secret_hash,created_at=EXCLUDED.created_at,expires_at=EXCLUDED.expires_at,last_authorized_at=EXCLUDED.last_authorized_at")
            .bind(&client.client_id)
            .bind(kind_name(client.kind))
            .bind(purpose_name(client.purpose))
            .bind(&client.client_name)
            .bind(&client.logo_uri)
            .bind(&client.client_uri)
            .bind(&client.redirect_uris)
            .bind(application_name(client.application_type))
            .bind(method_name(client.token_endpoint_auth_method))
            .bind(&client.client_secret_hash)
            .bind(client.created_at)
            .bind(client.expires_at)
            .bind(client.last_authorized_at)
            .execute(&self.db)
            .await?;
        Ok(())
    }

    async fn find_client(&self, client_id: &str) -> StoreResult<Option<ClientRecord>> {
        sqlx::query_as::<_, ClientRow>(select("*", "oauth_clients", "client_id=$1"))
            .bind(client_id)
            .fetch_optional(&self.db)
            .await?
            .map(ClientRecord::try_from)
            .transpose()
    }

    async fn mark_client_authorized(&self, client_id: &str, at: OffsetDateTime) -> StoreResult<()> {
        sqlx::query("UPDATE oauth_clients SET last_authorized_at=$2 WHERE client_id=$1")
            .bind(client_id)
            .bind(at)
            .execute(&self.db)
            .await?;
        Ok(())
    }

    async fn delete_stale_clients(
        &self,
        never_authorized_before: OffsetDateTime,
        unused_since: OffsetDateTime,
    ) -> StoreResult<u64> {
        Ok(sqlx::query("DELETE FROM oauth_clients WHERE kind<>'static' AND ((last_authorized_at IS NULL AND kind<>'cimd' AND created_at<$1) OR last_authorized_at<$2)")
            .bind(never_authorized_before)
            .bind(unused_since)
            .execute(&self.db)
            .await?
            .rows_affected())
    }

    async fn insert_authorization_request(
        &self,
        request: AuthorizationRequestRecord,
    ) -> StoreResult<()> {
        let approval = request.approval.as_ref();
        sqlx::query("INSERT INTO oauth_requests(id,client_id,redirect_uri,scopes,state,code_challenge,resource,created_at,expires_at,approval_user_id,approval_tenant_id,granted_scopes,code_hash,code_expires_at,grant_id,code_used_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)")
            .bind(&request.id)
            .bind(&request.client_id)
            .bind(&request.redirect_uri)
            .bind(scope_names(&request.scopes))
            .bind(&request.state)
            .bind(&request.code_challenge)
            .bind(&request.resource)
            .bind(request.created_at)
            .bind(request.expires_at)
            .bind(approval.map(|approval| account(&approval.user_id)).transpose()?)
            .bind(approval.and_then(|approval| approval.tenant_id.clone()))
            .bind(approval.map(|approval| scope_names(&approval.granted_scopes)))
            .bind(approval.map(|approval| approval.code_hash.clone()))
            .bind(approval.map(|approval| approval.code_expires_at))
            .bind(approval.map(|approval| approval.grant_id.clone()))
            .bind(request.code_used_at)
            .execute(&self.db)
            .await?;
        Ok(())
    }

    async fn find_authorization_request(
        &self,
        id: &str,
    ) -> StoreResult<Option<AuthorizationRequestRecord>> {
        sqlx::query_as::<_, RequestRow>(select(REQUEST_COLUMNS, "oauth_requests", "id=$1"))
            .bind(id)
            .fetch_optional(&self.db)
            .await?
            .map(AuthorizationRequestRecord::try_from)
            .transpose()
    }

    async fn find_authorization_request_by_code(
        &self,
        code_hash: &str,
    ) -> StoreResult<Option<AuthorizationRequestRecord>> {
        sqlx::query_as::<_, RequestRow>(select(REQUEST_COLUMNS, "oauth_requests", "code_hash=$1"))
            .bind(code_hash)
            .fetch_optional(&self.db)
            .await?
            .map(AuthorizationRequestRecord::try_from)
            .transpose()
    }

    async fn approve_authorization_request(
        &self,
        id: &str,
        approval: Approval,
    ) -> StoreResult<bool> {
        Ok(sqlx::query("UPDATE oauth_requests SET approval_user_id=$2,approval_tenant_id=$3,granted_scopes=$4,code_hash=$5,code_expires_at=$6,grant_id=$7 WHERE id=$1 AND approval_user_id IS NULL")
            .bind(id)
            .bind(account(&approval.user_id)?)
            .bind(&approval.tenant_id)
            .bind(scope_names(&approval.granted_scopes))
            .bind(&approval.code_hash)
            .bind(approval.code_expires_at)
            .bind(&approval.grant_id)
            .execute(&self.db)
            .await?
            .rows_affected()
            == 1)
    }

    async fn consume_authorization_code(&self, id: &str, at: OffsetDateTime) -> StoreResult<bool> {
        Ok(sqlx::query(
            "UPDATE oauth_requests SET code_used_at=$2 WHERE id=$1 AND code_used_at IS NULL",
        )
        .bind(id)
        .bind(at)
        .execute(&self.db)
        .await?
        .rows_affected()
            == 1)
    }

    async fn delete_authorization_request(&self, id: &str) -> StoreResult<()> {
        sqlx::query("DELETE FROM oauth_requests WHERE id=$1")
            .bind(id)
            .execute(&self.db)
            .await?;
        Ok(())
    }

    async fn delete_expired_authorization_requests(&self, now: OffsetDateTime) -> StoreResult<u64> {
        Ok(sqlx::query("DELETE FROM oauth_requests WHERE expires_at<=$1 AND (code_expires_at IS NULL OR code_expires_at<=$1)")
            .bind(now)
            .execute(&self.db)
            .await?
            .rows_affected())
    }

    async fn insert_grant(&self, grant: GrantRecord) -> StoreResult<()> {
        sqlx::query("INSERT INTO oauth_grants(id,user_id,tenant_id,client_id,scopes,resource,created_at,absolute_expires_at,last_used_at,revoked_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)")
            .bind(&grant.id)
            .bind(account(&grant.user_id)?)
            .bind(&grant.tenant_id)
            .bind(&grant.client_id)
            .bind(scope_names(&grant.scopes))
            .bind(&grant.resource)
            .bind(grant.created_at)
            .bind(grant.absolute_expires_at)
            .bind(grant.last_used_at)
            .bind(grant.revoked_at)
            .execute(&self.db)
            .await?;
        Ok(())
    }

    async fn find_grant(&self, id: &str) -> StoreResult<Option<GrantRecord>> {
        sqlx::query_as::<_, GrantRow>(select(GRANT_COLUMNS, "oauth_grants", "id=$1"))
            .bind(id)
            .fetch_optional(&self.db)
            .await?
            .map(GrantRecord::try_from)
            .transpose()
    }

    async fn find_active_grants(
        &self,
        user_id: &str,
        client_id: Option<&str>,
    ) -> StoreResult<Vec<GrantRecord>> {
        sqlx::query_as::<_, GrantRow>(select(
            GRANT_COLUMNS,
            "oauth_grants",
            "user_id=$1 AND revoked_at IS NULL AND ($2::text IS NULL OR client_id=$2) ORDER BY created_at DESC",
        ))
        .bind(account(user_id)?)
        .bind(client_id)
        .fetch_all(&self.db)
        .await?
        .into_iter()
        .map(GrantRecord::try_from)
        .collect()
    }

    async fn touch_grant(&self, id: &str, at: OffsetDateTime) -> StoreResult<()> {
        sqlx::query("UPDATE oauth_grants SET last_used_at=$2 WHERE id=$1")
            .bind(id)
            .bind(at)
            .execute(&self.db)
            .await?;
        Ok(())
    }

    async fn revoke_grant(&self, id: &str, at: OffsetDateTime) -> StoreResult<()> {
        let mut transaction = self.db.begin().await?;
        sqlx::query("UPDATE oauth_grants SET revoked_at=COALESCE(revoked_at,$2) WHERE id=$1")
            .bind(id)
            .bind(at)
            .execute(&mut *transaction)
            .await?;
        sqlx::query("UPDATE oauth_tokens SET revoked_at=COALESCE(revoked_at,$2) WHERE grant_id=$1")
            .bind(id)
            .bind(at)
            .execute(&mut *transaction)
            .await?;
        transaction.commit().await?;
        Ok(())
    }

    async fn revoke_user_grants(
        &self,
        user_id: &str,
        tenant_id: Option<&str>,
        at: OffsetDateTime,
    ) -> StoreResult<Vec<String>> {
        let mut transaction = self.db.begin().await?;
        let revoked: Vec<String> = sqlx::query_scalar("UPDATE oauth_grants SET revoked_at=$3 WHERE user_id=$1 AND revoked_at IS NULL AND ($2::text IS NULL OR tenant_id=$2) RETURNING id")
            .bind(account(user_id)?)
            .bind(tenant_id)
            .bind(at)
            .fetch_all(&mut *transaction)
            .await?;
        sqlx::query(
            "UPDATE oauth_tokens SET revoked_at=COALESCE(revoked_at,$2) WHERE grant_id=ANY($1)",
        )
        .bind(&revoked)
        .bind(at)
        .execute(&mut *transaction)
        .await?;
        transaction.commit().await?;
        Ok(revoked)
    }

    async fn insert_token(&self, token: TokenRecord) -> StoreResult<()> {
        sqlx::query("INSERT INTO oauth_tokens(hash,grant_id,kind,scopes,created_at,expires_at,rotated_at,revoked_at,successor_hash,refresh_hash,used_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)")
            .bind(&token.hash)
            .bind(&token.grant_id)
            .bind(token_kind_name(token.kind))
            .bind(scope_names(&token.scopes))
            .bind(token.created_at)
            .bind(token.expires_at)
            .bind(token.rotated_at)
            .bind(token.revoked_at)
            .bind(&token.successor_hash)
            .bind(&token.refresh_hash)
            .bind(token.used_at)
            .execute(&self.db)
            .await?;
        Ok(())
    }

    async fn find_token(&self, hash: &str) -> StoreResult<Option<TokenRecord>> {
        sqlx::query_as::<_, TokenRow>(select(TOKEN_COLUMNS, "oauth_tokens", "hash=$1"))
            .bind(hash)
            .fetch_optional(&self.db)
            .await?
            .map(TokenRecord::try_from)
            .transpose()
    }

    async fn rotate_token(
        &self,
        hash: &str,
        at: OffsetDateTime,
        successor_hash: &str,
    ) -> StoreResult<bool> {
        Ok(sqlx::query("UPDATE oauth_tokens SET rotated_at=$2,successor_hash=$3 WHERE hash=$1 AND rotated_at IS NULL AND revoked_at IS NULL")
            .bind(hash)
            .bind(at)
            .bind(successor_hash)
            .execute(&self.db)
            .await?
            .rows_affected()
            == 1)
    }

    async fn replace_unused_successor(
        &self,
        hash: &str,
        successor_hash: &str,
        next_successor_hash: &str,
        at: OffsetDateTime,
    ) -> StoreResult<bool> {
        let mut transaction = self.db.begin().await?;
        sqlx::query("SELECT hash FROM oauth_tokens WHERE hash IN ($1,$2) OR refresh_hash=$2 ORDER BY hash FOR UPDATE")
            .bind(hash)
            .bind(successor_hash)
            .execute(&mut *transaction)
            .await?;
        let replaceable: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM oauth_tokens WHERE hash=$1 AND successor_hash=$2) AND NOT EXISTS(SELECT 1 FROM oauth_tokens WHERE refresh_hash=$2 AND used_at IS NOT NULL) AND EXISTS(SELECT 1 FROM oauth_tokens WHERE hash=$2 AND rotated_at IS NULL AND revoked_at IS NULL)")
            .bind(hash)
            .bind(successor_hash)
            .fetch_one(&mut *transaction)
            .await?;
        if !replaceable {
            return Ok(false);
        }
        sqlx::query("UPDATE oauth_tokens SET rotated_at=$2 WHERE hash=$1")
            .bind(successor_hash)
            .bind(at)
            .execute(&mut *transaction)
            .await?;
        sqlx::query("UPDATE oauth_tokens SET revoked_at=COALESCE(revoked_at,$2) WHERE refresh_hash=$1 AND hash<>$1")
            .bind(successor_hash)
            .bind(at)
            .execute(&mut *transaction)
            .await?;
        sqlx::query("UPDATE oauth_tokens SET successor_hash=$2 WHERE hash=$1")
            .bind(hash)
            .bind(next_successor_hash)
            .execute(&mut *transaction)
            .await?;
        transaction.commit().await?;
        Ok(true)
    }

    async fn mark_token_used(&self, hash: &str, at: OffsetDateTime) -> StoreResult<()> {
        sqlx::query("UPDATE oauth_tokens SET used_at=COALESCE(used_at,$2) WHERE hash=$1")
            .bind(hash)
            .bind(at)
            .execute(&self.db)
            .await?;
        Ok(())
    }

    async fn revoke_token(&self, hash: &str, at: OffsetDateTime) -> StoreResult<()> {
        sqlx::query("UPDATE oauth_tokens SET revoked_at=COALESCE(revoked_at,$2) WHERE hash=$1")
            .bind(hash)
            .bind(at)
            .execute(&self.db)
            .await?;
        Ok(())
    }

    async fn delete_expired_tokens(&self, now: OffsetDateTime) -> StoreResult<u64> {
        Ok(sqlx::query("DELETE FROM oauth_tokens WHERE expires_at<=$1")
            .bind(now)
            .execute(&self.db)
            .await?
            .rows_affected())
    }

    async fn insert_access_token(&self, token: AccessTokenRecord) -> StoreResult<()> {
        sqlx::query("INSERT INTO access_tokens(id,hash,user_id,tenant_id,name,scopes,resource,created_at,expires_at,last_used_at,revoked_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)")
            .bind(&token.id)
            .bind(&token.hash)
            .bind(account(&token.user_id)?)
            .bind(&token.tenant_id)
            .bind(&token.name)
            .bind(scope_names(&token.scopes))
            .bind(&token.resource)
            .bind(token.created_at)
            .bind(token.expires_at)
            .bind(token.last_used_at)
            .bind(token.revoked_at)
            .execute(&self.db)
            .await?;
        Ok(())
    }

    async fn find_access_token_by_hash(
        &self,
        hash: &str,
    ) -> StoreResult<Option<AccessTokenRecord>> {
        sqlx::query_as::<_, AccessTokenRow>(select(
            ACCESS_TOKEN_COLUMNS,
            "access_tokens",
            "hash=$1",
        ))
        .bind(hash)
        .fetch_optional(&self.db)
        .await?
        .map(AccessTokenRecord::try_from)
        .transpose()
    }

    async fn list_access_tokens(&self, user_id: &str) -> StoreResult<Vec<AccessTokenRecord>> {
        sqlx::query_as::<_, AccessTokenRow>(select(
            ACCESS_TOKEN_COLUMNS,
            "access_tokens",
            "user_id=$1 ORDER BY created_at DESC",
        ))
        .bind(account(user_id)?)
        .fetch_all(&self.db)
        .await?
        .into_iter()
        .map(AccessTokenRecord::try_from)
        .collect()
    }

    async fn touch_access_token(&self, id: &str, at: OffsetDateTime) -> StoreResult<()> {
        sqlx::query("UPDATE access_tokens SET last_used_at=$2 WHERE id=$1")
            .bind(id)
            .bind(at)
            .execute(&self.db)
            .await?;
        Ok(())
    }

    async fn revoke_access_token(
        &self,
        id: &str,
        user_id: &str,
        at: OffsetDateTime,
    ) -> StoreResult<bool> {
        Ok(sqlx::query("UPDATE access_tokens SET revoked_at=$3 WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL")
            .bind(id)
            .bind(account(user_id)?)
            .bind(at)
            .execute(&self.db)
            .await?
            .rows_affected()
            == 1)
    }

    async fn revoke_user_access_tokens(
        &self,
        user_id: &str,
        tenant_id: Option<&str>,
        at: OffsetDateTime,
    ) -> StoreResult<()> {
        sqlx::query("UPDATE access_tokens SET revoked_at=COALESCE(revoked_at,$3) WHERE user_id=$1 AND ($2::text IS NULL OR tenant_id=$2)")
            .bind(account(user_id)?)
            .bind(tenant_id)
            .bind(at)
            .execute(&self.db)
            .await?;
        Ok(())
    }
}
