use super::*;
use serde_json::{Value, json};

const SERVER: &str = "00000000-0000-4000-8000-00000000000a";
const SESSION: &str = "00000000-0000-4000-8000-00000000000b";

fn pair(server: &str, secret: &str) -> Value {
    json!({
        "client_id": "foxytail-windows",
        "server_id": server,
        "session_id": SESSION,
        "access_token": secret.repeat(64),
        "refresh_token": "f".repeat(64),
        "access_expires_at": "2026-10-20T10:15:00Z",
        "refresh_expires_at": "2026-11-20T10:00:00Z",
        "server_time": "2026-10-20T10:00:00Z",
    })
}

#[test]
fn valid_pairs_accept_optional_request_identity_and_compare_instants() {
    let mut token = pair(SERVER, "a");
    validate_credential(SERVER, &token.to_string()).unwrap();
    token["refresh_request_id"] = json!(uuid::Uuid::new_v4().to_string());
    token["access_expires_at"] = json!("2026-10-20T12:15:00.123456+02:00");
    token["refresh_expires_at"] = json!("2026-10-20T10:15:00.123456Z");
    validate_credential(SERVER, &token.to_string()).unwrap();
    token["server_time"] = token["refresh_expires_at"].clone();
    assert!(validate_credential(SERVER, &token.to_string()).is_err());
}

#[test]
fn schema_rejects_noncanonical_values_and_invalid_expirations() {
    for (field, value) in [
        ("client_id", json!("foxytail-tv")),
        ("client_id", json!(42)),
        ("server_id", json!(uuid::Uuid::new_v4().to_string())),
        ("server_id", json!(SERVER.to_uppercase())),
        ("server_id", json!(SERVER.replace('-', ""))),
        ("session_id", json!(SESSION.to_uppercase())),
        ("session_id", json!(SESSION.replace('-', ""))),
        ("session_id", json!(42)),
        ("access_token", json!("A".repeat(64))),
        ("access_token", json!("a".repeat(63))),
        ("access_token", json!("a".repeat(65))),
        ("access_token", json!("g".repeat(64))),
        ("refresh_token", json!("F".repeat(64))),
        ("refresh_token", json!("f".repeat(63))),
        ("refresh_token", json!("f".repeat(65))),
        ("refresh_token", json!("z".repeat(64))),
        ("access_expires_at", json!("invalid")),
        ("access_expires_at", json!("2026-02-30T10:15:00Z")),
        ("access_expires_at", json!("2026-10-20T10:15:00")),
        ("access_expires_at", json!("2026-10-20T10:00:00Z")),
        ("access_expires_at", json!("2026-10-20T09:59:59Z")),
        ("refresh_expires_at", json!("invalid")),
        ("refresh_expires_at", json!("2026-10-20T10:14:59Z")),
        ("server_time", json!("invalid")),
        ("server_time", json!("2026-10-20")),
        ("refresh_request_id", Value::Null),
        ("refresh_request_id", json!("invalid")),
        ("refresh_request_id", json!(SESSION.to_uppercase())),
        ("unexpected", json!(true)),
    ] {
        let mut token = pair(SERVER, "a");
        token[field] = value;
        assert!(
            validate_credential(SERVER, &token.to_string()).is_err(),
            "{field}"
        );
    }
    for field in pair(SERVER, "a").as_object().unwrap().keys() {
        let mut token = pair(SERVER, "a");
        token.as_object_mut().unwrap().remove(field);
        assert!(
            validate_credential(SERVER, &token.to_string()).is_err(),
            "{field}"
        );
    }
    for token in [
        "invalid JSON".into(),
        "a".repeat(64),
        "{}".into(),
        "[]".into(),
    ] {
        assert!(validate_credential(SERVER, &token).is_err());
    }
    let token = pair(SERVER, "a").to_string();
    let duplicate = format!("{{\"session_id\":\"{SESSION}\",{}", &token[1..]);
    assert!(validate_credential(SERVER, &duplicate).is_err());
}

#[test]
fn credential_size_is_bounded_in_bytes() {
    let token = pair(SERVER, "a").to_string();
    let bounded = format!("{token}{}", " ".repeat(MAX_CREDENTIAL_BYTES - token.len()));
    assert_eq!(bounded.len(), MAX_CREDENTIAL_BYTES);
    validate_credential(SERVER, &bounded).unwrap();
    assert!(validate_credential(SERVER, &format!("{bounded} ")).is_err());
}

#[cfg(windows)]
mod native {
    use super::*;
    use std::os::windows::process::CommandExt;
    use std::panic::{UnwindSafe, catch_unwind, resume_unwind};

    const ORIGINS: &[&str] = if cfg!(debug_assertions) {
        &[
            "https://127.0.0.1:43998",
            "https://127.0.0.1:43999",
            "http://127.0.0.1:43998",
            "http://localhost:43998",
            "http://[::1]:43998",
        ]
    } else {
        &["https://127.0.0.1:43998", "https://127.0.0.1:43999"]
    };

    #[test]
    fn credential_lock_is_shared_between_processes() {
        if std::env::var_os("FOXYTAIL_CREDENTIAL_LOCK_CHILD").as_deref()
            == Some(std::ffi::OsStr::new("1"))
        {
            let file = std::fs::File::options()
                .read(true)
                .write(true)
                .open(
                    std::path::PathBuf::from(std::env::var_os("LOCALAPPDATA").unwrap())
                        .join("Foxytail/credentials.lock"),
                )
                .unwrap();
            assert!(matches!(
                file.try_lock(),
                Err(std::fs::TryLockError::WouldBlock)
            ));
            return;
        }
        let _guard = credential_store_lock().unwrap();
        let output = std::process::Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "credentials::tests::native::credential_lock_is_shared_between_processes",
                "--nocapture",
                "--test-threads=1",
            ])
            .env("FOXYTAIL_CREDENTIAL_LOCK_CHILD", "1")
            .creation_flags(0x08000000)
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "{}",
            String::from_utf8_lossy(&output.stderr)
        );
        assert!(String::from_utf8_lossy(&output.stdout).contains("1 passed"));
    }

    fn with_test_servers(work: impl FnOnce(&str, &str) + UnwindSafe) {
        let first = uuid::Uuid::new_v4().to_string();
        let second = uuid::Uuid::new_v4().to_string();
        let outcome = catch_unwind(|| work(&first, &second));
        let mut cleanup_errors = Vec::new();
        for server in [&first, &second] {
            for &origin in ORIGINS {
                if let Err(error) = forget_credential(server.clone(), origin.into()) {
                    cleanup_errors.push(error);
                }
            }
        }
        if let Err(panic) = outcome {
            if !cleanup_errors.is_empty() {
                eprintln!("Credential test cleanup failed: {cleanup_errors:?}");
            }
            resume_unwind(panic);
        }
        assert!(cleanup_errors.is_empty(), "{cleanup_errors:?}");
    }

    #[test]
    fn actual_credentials_are_separate_for_each_server_and_address() {
        with_test_servers(|first, second| {
            for (server, origin, token) in [
                (first, ORIGINS[0], pair(first, "1").to_string()),
                (first, ORIGINS[1], pair(first, "2").to_string()),
                (second, ORIGINS[0], pair(second, "3").to_string()),
            ] {
                save_credential(server.into(), origin.into(), token.clone()).unwrap();
                assert_eq!(
                    read_credential(server.into(), origin.into()).unwrap(),
                    Some(token)
                );
            }
            assert_eq!(
                read_credential(second.into(), ORIGINS[1].into()).unwrap(),
                None
            );
            forget_credential(first.into(), ORIGINS[0].into()).unwrap();
            assert_eq!(
                read_credential(first.into(), ORIGINS[0].into()).unwrap(),
                None
            );
            assert_eq!(
                read_credential(first.into(), ORIGINS[1].into()).unwrap(),
                Some(pair(first, "2").to_string())
            );
            assert_eq!(
                read_credential(second.into(), ORIGINS[0].into()).unwrap(),
                Some(pair(second, "3").to_string())
            );
        });
    }

    #[test]
    fn actual_pair_rotation_requires_the_entire_current_json() {
        with_test_servers(|server, _| {
            let mut first = pair(server, "1");
            first["refresh_request_id"] = json!(uuid::Uuid::new_v4().to_string());
            let expected = first.to_string();
            let mut rotated = pair(server, "2");
            rotated["refresh_token"] = json!("e".repeat(64));
            let rotated = rotated.to_string();
            save_credential(server.into(), ORIGINS[0].into(), expected.clone()).unwrap();
            assert_eq!(
                read_credential(server.into(), ORIGINS[0].into()).unwrap(),
                Some(expected.clone())
            );
            assert!(
                !replace_credential(
                    server.into(),
                    ORIGINS[0].into(),
                    serde_json::to_string_pretty(&first).unwrap(),
                    rotated.clone(),
                )
                .unwrap()
            );
            first["refresh_request_id"] = json!(uuid::Uuid::new_v4().to_string());
            assert!(
                !replace_credential(
                    server.into(),
                    ORIGINS[0].into(),
                    first.to_string(),
                    rotated.clone(),
                )
                .unwrap()
            );
            assert!(
                replace_credential(
                    server.into(),
                    ORIGINS[0].into(),
                    expected.clone(),
                    rotated.clone(),
                )
                .unwrap()
            );
            assert!(
                !replace_credential(
                    server.into(),
                    ORIGINS[0].into(),
                    expected,
                    pair(server, "3").to_string(),
                )
                .unwrap()
            );
            assert_eq!(
                read_credential(server.into(), ORIGINS[0].into()).unwrap(),
                Some(rotated)
            );
        });
    }

    #[test]
    fn concurrent_pair_replacements_have_only_one_winner() {
        with_test_servers(|server, _| {
            let expected = pair(server, "1").to_string();
            save_credential(server.into(), ORIGINS[0].into(), expected.clone()).unwrap();
            let barrier = std::sync::Barrier::new(3);
            let candidates = [pair(server, "2").to_string(), pair(server, "3").to_string()];
            let outcomes = std::thread::scope(|scope| {
                let workers: Vec<_> = candidates
                    .iter()
                    .map(|candidate| {
                        let barrier = &barrier;
                        let expected = &expected;
                        scope.spawn(move || {
                            barrier.wait();
                            replace_credential(
                                server.into(),
                                ORIGINS[0].into(),
                                expected.clone(),
                                candidate.clone(),
                            )
                            .unwrap()
                        })
                    })
                    .collect();
                barrier.wait();
                workers
                    .into_iter()
                    .map(|worker| worker.join().unwrap())
                    .collect::<Vec<_>>()
            });
            assert_eq!(outcomes.iter().filter(|&&replaced| replaced).count(), 1);
            let winner = outcomes.iter().position(|&replaced| replaced).unwrap();
            assert_eq!(
                read_credential(server.into(), ORIGINS[0].into()).unwrap(),
                Some(candidates[winner].clone())
            );
        });
    }

    #[test]
    fn replacement_never_recreates_a_missing_or_deleted_pair() {
        with_test_servers(|server, _| {
            let first = pair(server, "1").to_string();
            let rotated = pair(server, "2").to_string();
            assert!(
                !replace_credential(
                    server.into(),
                    ORIGINS[0].into(),
                    first.clone(),
                    rotated.clone(),
                )
                .unwrap()
            );
            assert_eq!(
                read_credential(server.into(), ORIGINS[0].into()).unwrap(),
                None
            );
            save_credential(server.into(), ORIGINS[0].into(), first.clone()).unwrap();
            forget_credential(server.into(), ORIGINS[0].into()).unwrap();
            assert!(
                !replace_credential(server.into(), ORIGINS[0].into(), first, rotated,).unwrap()
            );
            assert_eq!(
                read_credential(server.into(), ORIGINS[0].into()).unwrap(),
                None
            );
            forget_credential(server.into(), ORIGINS[0].into()).unwrap();
        });
    }

    #[test]
    fn invalid_schema_and_server_never_replace_a_valid_pair() {
        with_test_servers(|server, other| {
            let token = pair(server, "4").to_string();
            save_credential(server.into(), ORIGINS[0].into(), token.clone()).unwrap();
            let mut unknown = pair(server, "5");
            unknown["unexpected"] = json!(true);
            let mut expired = pair(server, "5");
            expired["access_expires_at"] = expired["server_time"].clone();
            for invalid in [
                "a".repeat(64),
                unknown.to_string(),
                expired.to_string(),
                pair(other, "5").to_string(),
            ] {
                assert!(
                    save_credential(server.into(), ORIGINS[0].into(), invalid.clone(),).is_err()
                );
                assert!(
                    replace_credential(server.into(), ORIGINS[0].into(), token.clone(), invalid,)
                        .is_err()
                );
                assert_eq!(
                    read_credential(server.into(), ORIGINS[0].into()).unwrap(),
                    Some(token.clone())
                );
            }
            for identity in [
                "invalid".into(),
                SERVER.to_uppercase(),
                SERVER.replace('-', ""),
            ] {
                let payload = pair(&identity, "5").to_string();
                assert!(
                    save_credential(identity.clone(), ORIGINS[0].into(), payload.clone(),).is_err()
                );
                assert!(replace_credential(
                        identity.clone(), ORIGINS[0].into(), token.clone(), payload,
                    ).is_err());
                assert!(read_credential(identity.clone(), ORIGINS[0].into()).is_err());
                assert!(forget_credential(identity, ORIGINS[0].into()).is_err());
            }
            assert_eq!(
                read_credential(server.into(), ORIGINS[0].into()).unwrap(),
                Some(token)
            );
        });
    }

    #[test]
    fn loopback_http_requires_a_development_build_and_keeps_transport_scope_separate() {
        with_test_servers(|server, _| {
            let token = pair(server, "6").to_string();
            for insecure in [
                "http://127.0.0.1:43998",
                "http://localhost:43998",
                "http://[::1]:43998",
            ] {
                if cfg!(debug_assertions) {
                    save_credential(server.into(), insecure.into(), token.clone()).unwrap();
                    assert_eq!(
                        read_credential(server.into(), insecure.into()).unwrap(),
                        Some(token.clone())
                    );
                } else {
                    assert!(
                        save_credential(server.into(), insecure.into(), token.clone()).is_err()
                    );
                    assert!(read_credential(server.into(), insecure.into()).is_err());
                }
            }
            assert_eq!(
                read_credential(server.into(), ORIGINS[0].into()).unwrap(),
                None
            );
        });
    }

    #[test]
    fn invalid_origins_and_corrupt_values_never_expose_or_replace_a_pair() {
        with_test_servers(|server, other| {
            let token = pair(server, "4").to_string();
            save_credential(server.into(), ORIGINS[0].into(), token.clone()).unwrap();
            for origin in [
                "http://media.example:43998",
                "https://user:secret@127.0.0.1:43998",
                "https://127.0.0.1:43998/path",
                "https://127.0.0.1:43998?query=1",
                "https://127.0.0.1:43998#fragment",
            ] {
                assert!(save_credential(server.into(), origin.into(), token.clone()).is_err());
                assert!(
                    replace_credential(server.into(), origin.into(), token.clone(), token.clone(),)
                        .is_err()
                );
                assert!(read_credential(server.into(), origin.into()).is_err());
                assert!(forget_credential(server.into(), origin.into()).is_err());
            }
            assert_eq!(
                read_credential(server.into(), format!("{}/", ORIGINS[0])).unwrap(),
                Some(token.clone())
            );
            for corrupt in [
                "invalid JSON".into(),
                serde_json::to_string(&Credential {
                    origin: ORIGINS[1].into(),
                    token: token.clone(),
                })
                .unwrap(),
                serde_json::to_string(&Credential {
                    origin: ORIGINS[0].into(),
                    token: pair(other, "5").to_string(),
                })
                .unwrap(),
                serde_json::to_string(&Credential {
                    origin: ORIGINS[0].into(),
                    token: "a".repeat(64),
                })
                .unwrap(),
            ] {
                {
                    let _operation = credential_store_lock().unwrap();
                    let (entry, _) = credential_entry(server, ORIGINS[0]).unwrap();
                    entry.set_password(&corrupt).unwrap();
                }
                assert!(read_credential(server.into(), ORIGINS[0].into()).is_err());
                assert!(
                    replace_credential(
                        server.into(),
                        ORIGINS[0].into(),
                        token.clone(),
                        token.clone(),
                    )
                    .is_err()
                );
            }
        });
    }
}
