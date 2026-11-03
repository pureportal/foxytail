#[path = "pairing_invitations/expiry.rs"]
mod expiry;
#[path = "support/pairing.rs"]
mod fixture;

use fixture::{Fixture, response_json};
use futures_util::FutureExt;
use media_server::{auth, security};
use reqwest::Method;
use serde_json::{Value, json};
use uuid::Uuid;

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn invitations_require_owned_consent_and_single_use_and_cancel_issued_access() {
    let fixture = Fixture::new().await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let owner = fixture.actor("invitation-owner", true, true).await;
        let viewer = fixture.actor("invitation-viewer", false, false).await;
        assert_eq!(fixture.request(Method::POST,"/api/v1/auth/device/invitations",None,Value::Null).await.status(),401);
        assert_eq!(fixture.request(Method::POST,"/api/v1/auth/device/invitations",Some(&viewer.token),Value::Null).await.status(),403);
        let hostile = fixture.client.post(format!("{}/api/v1/auth/device/invitations",fixture.origin)).bearer_auth(&owner.token).header("origin","https://unrelated.example").send().await.unwrap();
        assert_eq!(hostile.status(),403);
        let invitation=fixture.invite(&owner).await;
        let uri: url::Url=invitation["invitation_uri"].as_str().unwrap().parse().unwrap();
        assert_eq!(uri.origin().ascii_serialization(),fixture.origin);
        assert_eq!(uri.path(),"/pair");
        assert!(uri.query().is_none());
        let values:std::collections::HashMap<_,_>=url::form_urlencoded::parse(uri.fragment().unwrap().as_bytes()).into_owned().collect();
        assert_eq!(values.len(),2);
        let stored:String=sqlx::query_scalar("SELECT secret_hash FROM pairing_invitations WHERE id=$1").bind(Uuid::parse_str(invitation["id"].as_str().unwrap()).unwrap()).fetch_one(&fixture.state.db).await.unwrap();
        assert_eq!(stored,security::digest(&values["invitation"]));
        assert_ne!(stored,values["invitation"]);
        let wrong=fixture.request(Method::POST,"/api/v1/auth/device/invitations/claim",None,json!({"server_id":Uuid::new_v4(),"invitation_code":values["invitation"],"device_name":"Wrong server"})).await;
        assert_eq!(wrong.status(),400);
        let (first,second)=tokio::join!(fixture.claim(&invitation),fixture.claim(&invitation));
        let challenge=if first.status()==200 {assert_eq!(second.status(),404);first} else {assert_eq!(first.status(),404);second};
        let challenge=response_json(challenge,200).await;
        assert_eq!(challenge["server_id"],json!(fixture.state.server_id));
        let review_path=format!("/api/v1/auth/device/invitations/{}",invitation["id"].as_str().unwrap());
        let review=response_json(fixture.request(Method::GET,&review_path,Some(&owner.token),Value::Null).await,200).await;
        assert_eq!(review["status"],"claimed");
        assert_eq!(review["user_code"],challenge["user_code"]);
        assert!(!review.to_string().contains(&values["invitation"]));
        let (other_session,_)=auth::new_session(&fixture.state,owner.account,owner.profile,"Other browser",false).await.unwrap();
        assert_eq!(fixture.request(Method::GET,&review_path,Some(&other_session),Value::Null).await.status(),404);
        assert_eq!(fixture.approve(&viewer,&challenge).await.status(),404);
        assert_eq!(response_json(fixture.poll(&challenge).await,200).await,json!({"status":"pending"}));
        sqlx::query("UPDATE pairing SET next_poll=clock_timestamp() WHERE user_code=$1").bind(challenge["user_code"].as_str().unwrap()).execute(&fixture.state.db).await.unwrap();
        sqlx::query("UPDATE sessions SET unlocked_until=now()+interval '1 hour' WHERE id=$1").bind(owner.session).execute(&fixture.state.db).await.unwrap();
        assert_eq!(fixture.approve(&owner,&challenge).await.status(),200);
        let approved=response_json(fixture.poll(&challenge).await,200).await;
        let token=approved["access_token"].as_str().unwrap();
        let identity=response_json(fixture.request(Method::GET,"/api/v1/auth/me",Some(token),Value::Null).await,200).await;
        assert_eq!(identity["account_id"],json!(owner.account));
        assert_eq!(identity["profile_id"],json!(owner.profile));
        assert_eq!(identity["admin"],false);
        assert_eq!(identity["unlocked"],false);
        assert_eq!(fixture.claim(&invitation).await.status(),404);
        assert_eq!(fixture.poll(&challenge).await.status(),400);
        let (cancelled,device_cancelled)=tokio::join!(fixture.request(Method::DELETE,&review_path,Some(&owner.token),Value::Null),fixture.request(Method::POST,"/api/v1/auth/device/cancel",None,json!({"device_code":challenge["device_code"]})));
        assert_eq!(cancelled.status(),204);
        assert_eq!(device_cancelled.status(),204);
        assert_eq!(fixture.request(Method::GET,"/api/v1/auth/me",Some(token),Value::Null).await.status(),401);
        let pending=fixture.invite(&owner).await;
        assert_eq!(fixture.request(Method::DELETE,&format!("/api/v1/auth/device/invitations/{}",pending["id"].as_str().unwrap()),Some(&owner.token),Value::Null).await.status(),204);
        assert_eq!(fixture.claim(&pending).await.status(),404);
    })
    .catch_unwind()
    .await;
    fixture.finish(outcome).await;
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn invitation_issuer_changes_expiry_deletion_and_policy_fail_closed() {
    let fixture = Fixture::new().await;
    let outcome=std::panic::AssertUnwindSafe(async {
        for mode in ["expired","revoked","deleted","profile","permissions","policy","password"] {
            let name=format!("invitation-{mode}");
            let owner=fixture.actor(&name,true,true).await;
            let alternate=Uuid::new_v4();
            if mode=="profile" {
                sqlx::query("INSERT INTO profiles(id,account_id,name,adult) VALUES($1,$2,'Other adult',true)").bind(alternate).bind(owner.account).execute(&fixture.state.db).await.unwrap();
            }
            let invitation=fixture.invite(&owner).await;
            if mode=="expired" {
                sqlx::query("UPDATE pairing_invitations SET expires_at=clock_timestamp()-interval '1 second'").execute(&fixture.state.db).await.unwrap();
                assert_eq!(fixture.claim(&invitation).await.status(),404);
                continue;
            }
            let challenge=response_json(fixture.claim(&invitation).await,200).await;
            assert_eq!(fixture.approve(&owner,&challenge).await.status(),200);
            match mode {
                "revoked" => {sqlx::query("UPDATE sessions SET revoked=true WHERE id=$1").bind(owner.session).execute(&fixture.state.db).await.unwrap();}
                "deleted" => {sqlx::query("DELETE FROM sessions WHERE id=$1").bind(owner.session).execute(&fixture.state.db).await.unwrap();}
                "profile" => {
                    for profile in [alternate,owner.profile] {
                        assert_eq!(fixture.request(Method::POST,&format!("/api/v1/profiles/{profile}/activate"),Some(&owner.token),Value::Null).await.status(),200);
                    }
                }
                "permissions" => {
                    for admin in [false,true] {sqlx::query("UPDATE accounts SET admin=$1 WHERE id=$2").bind(admin).bind(owner.account).execute(&fixture.state.db).await.unwrap();}
                }
                "policy" => {
                    let mut policy=response_json(fixture.request(Method::GET,"/api/v1/server/pairing-policy",Some(&owner.token),Value::Null).await,200).await;
                    for enabled in [false,true] {
                        policy["enabled"]=json!(enabled);
                        policy=response_json(fixture.request(Method::PUT,"/api/v1/server/pairing-policy",Some(&owner.token),policy).await,200).await;
                    }
                }
                "password" => {auth::recovery::reset_password(&fixture.state,&name,security::token()).await.unwrap();}
                _ => unreachable!(),
            }
            let polled=fixture.poll(&challenge).await;
            if polled.status()==200 {assert_eq!(polled.json::<Value>().await.unwrap(),json!({"status":"cancelled"}),"{mode}");}
            else {assert!(matches!(polled.status().as_u16(),400|403|404),"{mode}");}
            let devices:i64=sqlx::query_scalar("SELECT count(*) FROM sessions WHERE account_id=$1 AND device").bind(owner.account).fetch_one(&fixture.state.db).await.unwrap();
            assert_eq!(devices,0,"{mode}");
            assert_eq!(fixture.claim(&invitation).await.status(),404,"{mode}");
        }
    }).catch_unwind().await;
    fixture.finish(outcome).await;
}
