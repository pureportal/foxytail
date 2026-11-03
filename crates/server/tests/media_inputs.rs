#[path = "support/server.rs"]
mod server;
#[path = "support/playback_cache.rs"]
#[allow(dead_code)]
mod support;

use media_server::jobs;
use reqwest::Method;
use serde_json::{Value, json};
use std::path::Path;
use support::{Fixture, remux, run_case};
use tokio::process::Command;
use uuid::Uuid;

async fn convert(fixture: &Fixture, name: &str, arguments: &[&str]) {
    let destination = fixture.movie.with_file_name(name);
    let status = Command::new(&fixture.state.config.ffmpeg)
        .args(["-hide_banner", "-loglevel", "error", "-nostdin", "-i"])
        .arg(&fixture.movie)
        .args(arguments)
        .arg(&destination)
        .status()
        .await
        .unwrap();
    assert!(status.success(), "Could not generate {name}");
    let probe = jobs::probe(&fixture.state, &destination).await.unwrap();
    assert!(
        probe["streams"]
            .as_array()
            .is_some_and(|streams| !streams.is_empty())
    );
}

async fn indirect_probe(fixture: &Fixture, name: &str) -> (std::path::PathBuf, Value) {
    let path = fixture.movie.with_file_name(name);
    tokio::fs::write(&path, "ffconcat version 1.0\nfile 'Cache.mkv'\n")
        .await
        .unwrap();
    let output = Command::new(&fixture.state.config.ffprobe)
        .current_dir(fixture.movie.parent().unwrap())
        .args([
            "-v",
            "error",
            "-protocol_whitelist",
            "file,pipe",
            "-show_format",
            "-show_streams",
            "-of",
            "json",
            name,
        ])
        .output()
        .await
        .unwrap();
    assert!(output.status.success());
    let probe: Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(probe["format"]["format_name"], "concat");
    (path, probe)
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL, Redis and real FFmpeg in isolated storage"]
async fn supported_single_file_inputs_and_captions_work_while_indirect_inputs_are_excluded() {
    run_case(|fixture| async move {
        let original = jobs::fingerprint(&fixture.movie).await.unwrap();
        for (name, container) in [
            ("Single.mkv", "matroska"), ("Single.mp4", "mp4"), ("Single.m4v", "mp4"),
            ("Single.mov", "mov"), ("Single.ts", "mpegts"),
        ] {
            convert(&fixture, name, &["-c", "copy", "-f", container]).await;
        }
        convert(&fixture, "Single.avi", &["-c:v", "mpeg4", "-q:v", "4", "-c:a", "pcm_s16le", "-f", "avi"]).await;
        for (name, encoder, container) in [
            ("Single.flac", "flac", "flac"), ("Single.wav", "pcm_s16le", "wav"),
            ("Single.m4a", "aac", "mp4"), ("Single.aac", "aac", "adts"),
            ("Single.ogg", "vorbis", "ogg"), ("Single.opus", "opus", "opus"),
        ] {
            convert(&fixture, name, &["-vn", "-ac", "2", "-ar", "48000", "-c:a", encoder, "-strict", "-2", "-f", container]).await;
        }
        for (name, bytes) in [
            ("Single.mp3", include_bytes!("fixtures/synthetic.mp3").as_slice()),
            ("Single.webm", include_bytes!("fixtures/synthetic.webm").as_slice()),
        ] {
            let path = fixture.movie.with_file_name(name);
            tokio::fs::write(&path, bytes).await.unwrap();
            assert!(jobs::probe(&fixture.state, &path).await.is_ok(), "Could not probe {name}");
        }
        for (name, text) in [
            ("Cache.en.srt", "1\n00:00:00,000 --> 00:00:01,000\nSingle file caption\n"),
            ("Cache.fr.vtt", "WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nSingle file caption\n"),
        ] {
            let path = fixture.movie.with_file_name(name);
            tokio::fs::write(&path, text).await.unwrap();
            assert!(jobs::probe(&fixture.state, &path).await.is_ok(), "Could not probe {name}");
        }
        let mut indirect = Vec::new();
        for name in ["Indirect.mp4", "Indirect.mkv", "Indirect.srt"] {
            let (path, _) = indirect_probe(&fixture, name).await;
            assert!(jobs::probe(&fixture.state, &path).await.is_err());
            indirect.push(path);
        }
        jobs::scan_library(&fixture.state, fixture.library).await.unwrap();
        let indexed:Vec<String> = sqlx::query_scalar("SELECT f.path FROM media_files f JOIN items i ON i.id=f.item_id WHERE i.library_id=$1 AND f.available")
            .bind(fixture.library).fetch_all(&fixture.state.db).await.unwrap();
        assert_eq!(indexed.len(), 15);
        for path in indirect {
            let canonical = jobs::safe_path(fixture.root.path(), &path).await.unwrap();
            assert!(!indexed.iter().any(|indexed| Path::new(indexed) == canonical));
        }
        let captions:i64=sqlx::query_scalar("SELECT count(*) FROM media_subtitles WHERE file_id=(SELECT id FROM media_files WHERE item_id=$1) AND available")
            .bind(fixture.item).fetch_one(&fixture.state.db).await.unwrap();
        assert_eq!(captions, 2);
        assert_eq!(jobs::fingerprint(&fixture.movie).await.unwrap(), original);
    }).await;
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL, Redis and real FFmpeg in isolated storage"]
async fn probe_outage_keeps_indexed_media_available_until_a_later_scan_succeeds() {
    run_case(|fixture| async move {
        use tokio::io::AsyncWriteExt;
        let mut changed = tokio::fs::OpenOptions::new()
            .append(true)
            .open(&fixture.movie)
            .await
            .unwrap();
        changed.write_all(b"revision").await.unwrap();
        drop(changed);
        let available = || async {
            sqlx::query_scalar::<_, bool>("SELECT available FROM media_files WHERE item_id=$1")
                .bind(fixture.item)
                .fetch_one(&fixture.state.db)
                .await
                .unwrap()
        };
        let mut config = (*fixture.state.config).clone();
        config.ffprobe = fixture
            .root
            .path()
            .join(if cfg!(windows) {
                "missing-probe.exe"
            } else {
                "missing-probe"
            })
            .to_str()
            .unwrap()
            .into();
        let outage = media_server::connect(config, false).await.unwrap();
        assert!(jobs::scan_library(&outage, fixture.library).await.is_err());
        assert!(available().await);
        jobs::scan_library(&fixture.state, fixture.library)
            .await
            .unwrap();
        assert!(available().await);
    })
    .await;
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL, Redis and real FFmpeg in isolated storage"]
async fn cached_indirect_metadata_is_reprobed_and_identical_source_recovery_stays_content_bound() {
    run_case(|fixture| async move {
        let original = tokio::fs::read(&fixture.movie).await.unwrap();
        let original_hash = jobs::fingerprint(&fixture.movie).await.unwrap();
        let file:Uuid=sqlx::query_scalar("SELECT id FROM media_files WHERE item_id=$1").bind(fixture.item).fetch_one(&fixture.state.db).await.unwrap();
        let active = fixture.create(remux(), &fixture.token).await;
        let (_, indirect) = indirect_probe(&fixture, "Indirect.mp4").await;
        sqlx::query("UPDATE media_files SET probe=$2 WHERE id=$1").bind(file).bind(&indirect).execute(&fixture.state.db).await.unwrap();
        let mut input = remux();
        input["item_id"] = json!(fixture.item);
        input["capabilities"]["containers"] = json!(["concat", "mp4"]);
        let plan=fixture.call(Method::POST,"/api/v1/playback/plans",input,&fixture.token).await;
        assert_eq!(plan.status(), 422);
        assert_eq!(plan.json::<Value>().await.unwrap()["error"], "unsupported_media_format");
        assert_eq!(fixture.client.head(active["media_url"].as_str().unwrap()).send().await.unwrap().status(), 404);
        let (available,cancelled):(bool,bool)=sqlx::query_as("SELECT f.available,p.cancelled FROM media_files f JOIN playback_sessions p ON p.file_id=f.id WHERE p.id=$1")
            .bind(active["session_id"].as_str().unwrap().parse::<Uuid>().unwrap()).fetch_one(&fixture.state.db).await.unwrap();
        assert!(!available && cancelled);
        jobs::scan_library(&fixture.state, fixture.library).await.unwrap();
        let (restored_file, probe, available):(Uuid,Value,bool)=sqlx::query_as("SELECT id,probe,available FROM media_files WHERE item_id=$1")
            .bind(fixture.item).fetch_one(&fixture.state.db).await.unwrap();
        assert_eq!(restored_file, file);
        assert!(available);
        assert_eq!(probe["format"]["format_name"], "matroska,webm");
        assert_eq!(fixture.client.head(active["media_url"].as_str().unwrap()).send().await.unwrap().status(), 404);
        let rescanned = fixture.create(remux(), &fixture.token).await;
        sqlx::query("UPDATE media_files SET probe=$2 WHERE id=$1").bind(file).bind(&indirect).execute(&fixture.state.db).await.unwrap();
        jobs::scan_library(&fixture.state, fixture.library).await.unwrap();
        assert_eq!(fixture.client.head(rescanned["media_url"].as_str().unwrap()).send().await.unwrap().status(), 404);
        let direct = fixture.create(json!({"capabilities":{"containers":["mkv"],"video_codecs":["h264"],"audio_codecs":["aac"]}}), &fixture.token).await;
        assert_eq!(direct["plan"]["mode"], "direct");
        let manifest = "ffconcat version 1.0\nfile 'Single.mkv'\n";
        tokio::fs::write(fixture.movie.with_file_name("Single.mkv"), &original)
            .await
            .unwrap();
        tokio::fs::write(&fixture.movie, manifest).await.unwrap();
        assert_eq!(fixture.client.head(direct["media_url"].as_str().unwrap()).send().await.unwrap().status(), 409);
        jobs::scan_library(&fixture.state, fixture.library).await.unwrap();
        let available:bool=sqlx::query_scalar("SELECT available FROM media_files WHERE id=$1").bind(file).fetch_one(&fixture.state.db).await.unwrap();
        assert!(!available);
        tokio::fs::write(&fixture.movie, &original).await.unwrap();
        jobs::scan_library(&fixture.state, fixture.library).await.unwrap();
        let recovered = fixture.client.get(direct["media_url"].as_str().unwrap()).send().await.unwrap();
        assert_eq!(recovered.status(), 200);
        assert_eq!(recovered.bytes().await.unwrap().as_ref(), original.as_slice());
        tokio::fs::write(&fixture.movie, "1\n00:00:00,000 --> 00:00:01,000\nCaption only\n").await.unwrap();
        let caption = jobs::probe(&fixture.state, &fixture.movie).await.unwrap();
        assert!(caption["streams"].as_array().unwrap().iter().all(|stream| stream["codec_type"] == "subtitle"));
        jobs::scan_library(&fixture.state, fixture.library).await.unwrap();
        let available:bool=sqlx::query_scalar("SELECT available FROM media_files WHERE id=$1").bind(file).fetch_one(&fixture.state.db).await.unwrap();
        assert!(!available);
        assert_eq!(fixture.client.head(direct["media_url"].as_str().unwrap()).send().await.unwrap().status(), 404);
        tokio::fs::write(&fixture.movie, &original).await.unwrap();
        jobs::scan_library(&fixture.state, fixture.library).await.unwrap();
        let replacement = fixture.create(remux(), &fixture.second).await;
        assert!(jobs::run_one(&fixture.state, jobs::Workload::Playback).await.unwrap());
        assert_eq!(fixture.client.head(replacement["media_url"].as_str().unwrap()).send().await.unwrap().status(), 200);
        assert_eq!(jobs::fingerprint(&fixture.movie).await.unwrap(), original_hash);
        assert_eq!(tokio::fs::read(&fixture.movie).await.unwrap(), original);
    }).await;
}
