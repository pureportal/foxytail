use foxytail_downloader::{
    config::{Config, NewsServer},
    manifest,
    network::Network,
    queue::{Control, Priority, Store, Wait},
    yenc,
};
use std::{
    collections::HashMap,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, AtomicU64, Ordering},
    },
    time::Duration,
};
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
    net::TcpListener,
};

fn config(directory: &std::path::Path, port: u16) -> Config {
    Config {
        data_directory: directory.into(),
        archive_key: "a".repeat(32),
        server: NewsServer {
            host: "127.0.0.1".into(),
            port,
            username: "fixture".into(),
            password: "test-password".into(),
            connections: 3,
            tls: false,
        },
        network: Network::Direct,
        max_file_bytes: 2_000_000,
        max_unpacked_bytes: 10_000_000,
        archive_tool: "7zz".into(),
        par2_tool: "par2".into(),
        keep_free: 20_000_000_000,
        disk_space: |_| {
            Ok(foxytail_downloader::space::DiskSpace {
                available: u64::MAX,
                total: u64::MAX,
            })
        },
    }
}

fn article(bytes: &[u8], begin: usize, total: usize, number: usize, name: &str) -> Vec<u8> {
    let mut output = format!("=ybegin part={number} total=4 line=128 size={total} name={name}\r\n=ypart begin={} end={}\r\n",begin+1,begin+bytes.len()).into_bytes();
    for line in bytes.chunks(64) {
        for byte in line {
            let encoded = byte.wrapping_add(42);
            if [0, 9, 10, 13, 61].contains(&encoded) {
                output.extend([b'=', encoded.wrapping_add(64)]);
            } else {
                output.push(encoded);
            }
        }
        output.extend(b"\r\n");
    }
    output.extend(
        format!(
            "=yend size={} pcrc32={:08x}\r\n",
            bytes.len(),
            crc32fast::hash(bytes)
        )
        .as_bytes(),
    );
    output
}

fn nzb(parts: usize) -> String {
    let segments = (1..=parts)
        .map(|number| {
            format!(
                "<segment bytes='256000' number='{number}'>part{number}@fixture.invalid</segment>"
            )
        })
        .collect::<String>();
    format!(
        "<?xml version='1.0'?><!DOCTYPE nzb PUBLIC '-//newzBin//DTD NZB 1.1//EN' 'http://www.newzbin.com/DTD/nzb/nzb-1.1.dtd'><nzb xmlns='http://www.newzbin.com/DTD/2003/nzb'><file subject='payload.bin'><groups><group>alt.binaries.test</group></groups><segments>{segments}</segments></file></nzb>"
    )
}

fn nzb_files(files: &[(&str, usize)]) -> String {
    let files = files
        .iter()
        .enumerate()
        .map(|(file, (subject, parts))| {
            let segments = (1..=*parts)
                .map(|number| {
                    format!("<segment bytes='256000' number='{number}'>f{file}p{number}@fixture.invalid</segment>")
                })
                .collect::<String>();
            format!("<file subject='{subject}'><groups><group>alt.binaries.test</group></groups><segments>{segments}</segments></file>")
        })
        .collect::<String>();
    format!("<?xml version='1.0'?><nzb xmlns='http://www.newzbin.com/DTD/2003/nzb'>{files}</nzb>")
}

struct NewsServerFixture {
    port: u16,
    server: tokio::task::JoinHandle<()>,
    outage: Arc<AtomicBool>,
    articles: Arc<Mutex<HashMap<String, Vec<u8>>>>,
}

async fn news_server(articles: HashMap<String, Vec<u8>>) -> (u16, tokio::task::JoinHandle<()>) {
    let fixture = news_server_fixture(articles).await;
    (fixture.port, fixture.server)
}

async fn news_server_fixture(articles: HashMap<String, Vec<u8>>) -> NewsServerFixture {
    let articles = Arc::new(Mutex::new(articles));
    let shared_articles = articles.clone();
    let outage = Arc::new(AtomicBool::new(false));
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let server_outage = outage.clone();
    let server = tokio::spawn(async move {
        loop {
            let (socket, _) = listener.accept().await.unwrap();
            if server_outage.load(Ordering::SeqCst) {
                continue;
            }
            let articles = articles.clone();
            let outage = server_outage.clone();
            tokio::spawn(async move {
                let (read, mut write) = socket.into_split();
                let mut lines = BufReader::new(read).lines();
                let mut authenticated = false;
                write.write_all(b"200 fixture\r\n").await.unwrap();
                while let Ok(Some(command)) = lines.next_line().await {
                    if outage.load(Ordering::SeqCst) {
                        break;
                    }
                    let response = if command == "AUTHINFO USER fixture" {
                        b"381 password\r\n".to_vec()
                    } else if command == "AUTHINFO PASS test-password" {
                        authenticated = true;
                        b"281 authenticated\r\n".to_vec()
                    } else if authenticated && command.starts_with("BODY <") {
                        let id = command.trim_start_matches("BODY <").trim_end_matches('>');
                        let Some(article) = articles.lock().unwrap().get(id).cloned() else {
                            if write.write_all(b"430 no such article\r\n").await.is_err() {
                                break;
                            }
                            continue;
                        };
                        let mut response = b"222 article\r\n".to_vec();
                        for line in article.split_inclusive(|byte| *byte == b'\n') {
                            if line.starts_with(b".") {
                                response.push(b'.');
                            }
                            response.extend(line);
                        }
                        response.extend(b".\r\n");
                        response
                    } else {
                        b"480 authentication required\r\n".to_vec()
                    };
                    if write.write_all(&response).await.is_err() {
                        break;
                    }
                }
            });
        }
    });
    NewsServerFixture {
        port,
        server,
        outage,
        articles: shared_articles,
    }
}

#[test]
fn real_sabnzbd_manifest_and_hostile_inputs() {
    let official = manifest::parse(include_str!("fixtures/sab-100MB.nzb")).unwrap();
    assert!(official.files.len() > 5);
    assert!(
        official
            .files
            .iter()
            .map(|file| file.segments.len())
            .sum::<usize>()
            > 100
    );
    assert!(
        manifest::parse(&nzb(2).replace("part1@fixture.invalid", "part1&#13;&#10;QUIT")).is_err()
    );
    assert!(
        manifest::parse(&nzb(2).replace(
            "<!DOCTYPE",
            "<!ENTITY secret SYSTEM 'file:///etc/passwd'><!DOCTYPE"
        ))
        .is_err()
    );
    assert!(manifest::parse(&nzb(2).replace("number='2'", "number='1'")).is_err());
    assert!(manifest::parse(&nzb(2).replace("number='2'", "number='3'")).is_ok());
    for name in [
        "../escape",
        "C:\\escape",
        "CON",
        "nested/file",
        "file.",
        ".queue",
    ] {
        assert!(manifest::safe_filename(name).is_err());
    }
}

#[test]
fn crc_ranges_and_sizes_are_enforced() {
    let bytes: Vec<u8> = (0..=255).collect();
    let encoded = article(&bytes, 0, bytes.len(), 1, "payload.bin");
    assert_eq!(yenc::decode(&encoded, 1024).unwrap().data, bytes);
    assert!(yenc::decode(&encoded, 128).is_err());
    let mut damaged = encoded.clone();
    let index = damaged
        .iter()
        .enumerate()
        .filter(|(_, byte)| **byte == b'\n')
        .nth(1)
        .unwrap()
        .0
        + 1;
    damaged[index] = damaged[index].wrapping_add(1);
    assert!(
        yenc::decode(&damaged, 1024)
            .err()
            .unwrap()
            .to_string()
            .contains("CRC32")
    );
}

#[test]
fn subject_filenames_ignore_posting_decoration() {
    for (subject, expected) in [
        (
            "Release.2026.1080p.WEB.H265-GROUP.mkv (1/0)",
            Some("Release.2026.1080p.WEB.H265-GROUP.mkv"),
        ),
        (
            "Release.2026.vol000+001.par2 yEnc (1/2)",
            Some("Release.2026.vol000+001.par2"),
        ),
        (
            "d2c91h [02/16] \"d2c91h.part1.rar\" yEnc (1/273)",
            Some("d2c91h.part1.rar"),
        ),
        ("payload.bin", Some("payload.bin")),
        ("[3/9] \"e8f1c2a9b7\" yEnc (1/5)", Some("e8f1c2a9b7")),
        (
            "\"Show.S02.German.DL.1080p.BluRay.x265-GRP\" - \"Show.S02.German.DL.1080p.BluRay.x265-GRP.part31.rar\" yEnc (1/1433)",
            Some("Show.S02.German.DL.1080p.BluRay.x265-GRP.part31.rar"),
        ),
        (
            "[1/9] - \"Release.2026.WEB\" - \"Release.2026.WEB.par2\" yEnc (1/1)",
            Some("Release.2026.WEB.par2"),
        ),
        ("\"Release-GRP\" - \"a8f3c1d9\" yEnc (1/5)", None),
        ("[01/16] - Release.mkv yEnc (1/50)", None),
        ("Release 2026 1080p (1/50)", None),
        ("\"../escape.mkv\" yEnc (1/1)", None),
        ("\"\" yEnc (1/1)", None),
    ] {
        assert_eq!(
            manifest::subject_filename(subject).as_deref(),
            expected,
            "{subject}"
        );
    }
}

#[tokio::test]
async fn per_article_obfuscated_names_use_the_nzb_subject() {
    let content: Vec<u8> = (0..600_000).map(|index| (index % 251) as u8).collect();
    let mut articles: HashMap<String, Vec<u8>> = content
        .chunks(200_000)
        .enumerate()
        .map(|(index, part)| {
            (
                format!("f0p{}@fixture.invalid", index + 1),
                article(
                    part,
                    index * 200_000,
                    content.len(),
                    index + 1,
                    &format!("{:040x}", index * 7919 + 13),
                ),
            )
        })
        .collect();
    articles.insert(
        "f1p1@fixture.invalid".into(),
        article(b"unsafe", 0, 6, 1, "../escape.bin"),
    );
    let (port, server) = news_server(articles).await;
    let directory = tempfile::tempdir().unwrap();
    let config = config(directory.path(), port);
    let (progress, _) = tokio::sync::watch::channel(foxytail_downloader::engine::Progress {
        downloaded_bytes: 0,
        received_bytes: 0,
        total_bytes: 0,
        stage: "Downloading",
    });
    let folder = directory.path().join("obfuscated");
    let release =
        manifest::parse(&nzb_files(&[("Release.2026.1080p.WEB-GROUP.mkv (1/0)", 3)])).unwrap();
    foxytail_downloader::engine::download(&release, &config, &folder, progress.clone(), None)
        .await
        .unwrap();
    assert_eq!(
        tokio::fs::read(folder.join("Release.2026.1080p.WEB-GROUP.mkv"))
            .await
            .unwrap(),
        content
    );
    let unnamed = manifest::parse(&nzb_files(&[
        ("Release.2026.1080p.WEB-GROUP.mkv (1/0)", 3),
        ("[2/2] - unnamed yEnc (1/1)", 1),
    ]))
    .unwrap();
    let error = foxytail_downloader::engine::download(
        &unnamed,
        &config,
        &directory.path().join("unsafe"),
        progress,
        None,
    )
    .await
    .err()
    .unwrap();
    assert!(
        error.to_string().contains("Unsafe download filename"),
        "{error}"
    );
    server.abort();
    let _ = server.await;
}

#[tokio::test]
async fn missing_extras_do_not_fail_the_download() {
    let content: Vec<u8> = (0..400_000).map(|index| (index % 241) as u8).collect();
    let articles = content
        .chunks(200_000)
        .enumerate()
        .map(|(index, part)| {
            (
                format!("f0p{}@fixture.invalid", index + 1),
                article(
                    part,
                    index * 200_000,
                    content.len(),
                    index + 1,
                    "Release.mkv",
                ),
            )
        })
        .collect();
    let (port, server) = news_server(articles).await;
    let directory = tempfile::tempdir().unwrap();
    let (progress, _) = tokio::sync::watch::channel(foxytail_downloader::engine::Progress {
        downloaded_bytes: 0,
        received_bytes: 0,
        total_bytes: 0,
        stage: "Downloading",
    });
    let folder = directory.path().join("extras");
    let release = manifest::parse(&nzb_files(&[
        ("[1/2] - \"Release.mkv\" yEnc (1/2)", 2),
        ("[01/01] - \"Release.nfo\" yEnc (1/1)", 1),
    ]))
    .unwrap();
    foxytail_downloader::engine::download(
        &release,
        &config(directory.path(), port),
        &folder,
        progress,
        None,
    )
    .await
    .unwrap();
    assert_eq!(
        tokio::fs::read(folder.join("Release.mkv")).await.unwrap(),
        content
    );
    server.abort();
    let _ = server.await;
}

#[tokio::test]
async fn sab_upload_download_pause_history_and_restart() {
    let content: Vec<u8> = (0..1_000_000).map(|index| (index % 256) as u8).collect();
    let (port, server) = news_server(
        content
            .chunks(250000)
            .enumerate()
            .map(|(index, part)| {
                (
                    format!("part{}@fixture.invalid", index + 1),
                    article(
                        part,
                        index * 250000,
                        content.len(),
                        index + 1,
                        "payload.bin",
                    ),
                )
            })
            .collect(),
    )
    .await;
    let directory = tempfile::tempdir().unwrap();
    let config = config(directory.path(), port);
    let store = Store::open(config.clone()).await.unwrap();
    assert!(Store::open(config.clone()).await.is_err());
    let id = store
        .submit(&nzb(4), None, String::new(), None, Priority::Normal)
        .await
        .unwrap()
        .to_string();
    store
        .control(id.parse().unwrap(), Control::Pause)
        .await
        .unwrap();
    assert_eq!(store.snapshots().await[0].status, "Paused");
    assert!(
        store
            .control(id.parse().unwrap(), Control::Retry)
            .await
            .is_err()
    );
    store
        .control(id.parse().unwrap(), Control::Resume)
        .await
        .unwrap();
    let worker = tokio::spawn(store.clone().work());
    tokio::time::timeout(Duration::from_secs(10), async {
        loop {
            let status = store.state.lock().await.jobs[&id.parse().unwrap()]
                .status
                .clone();
            assert_ne!(
                status,
                "Failed",
                "{}",
                store.state.lock().await.jobs[&id.parse().unwrap()]
                    .error
                    .as_deref()
                    .unwrap_or("")
            );
            if status == "Completed" {
                break;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap();
    assert_eq!(
        tokio::fs::read(
            directory
                .path()
                .join("complete")
                .join(&id)
                .join("payload.bin")
        )
        .await
        .unwrap(),
        content
    );
    let finished = &store.snapshots().await[0];
    assert_eq!(finished.status, "Completed");
    assert_eq!(finished.percentage, 100.0);
    assert_eq!(
        finished.storage.as_deref(),
        Some(directory.path().join("complete").join(&id).as_path())
    );
    assert_eq!(finished.downloaded, finished.size.min(content.len() as u64));
    assert!(
        !directory
            .path()
            .join("complete")
            .join(&id)
            .with_extension("articles")
            .exists()
    );
    worker.abort();
    let _ = worker.await;
    server.abort();
    let _ = server.await;
    drop(store);
    let restored = Store::open(config).await.unwrap();
    assert_eq!(restored.state.lock().await.jobs.len(), 1);
}

#[tokio::test]
async fn tracked_jobs_keep_import_identity_and_isolate_duplicate_titles() {
    let directory = tempfile::tempdir().unwrap();
    let store = Store::open(config(directory.path(), 8119)).await.unwrap();
    let title = format!("foxytail-{}", uuid::Uuid::new_v4());
    let first = store
        .submit(
            &nzb(1),
            Some(title.clone()),
            String::new(),
            None,
            Priority::Normal,
        )
        .await
        .unwrap();
    let second = store
        .submit(
            &nzb(1),
            Some(title.clone()),
            String::new(),
            None,
            Priority::Normal,
        )
        .await
        .unwrap();
    let mut state = store.state.lock().await;
    let folder = state.jobs[&first].folder(directory.path());
    assert_eq!(folder.file_name().unwrap(), title.as_str());
    assert_ne!(folder, state.jobs[&second].folder(directory.path()));
    state.jobs.get_mut(&first).unwrap().status = "Completed".into();
    drop(state);
    let snapshot = store
        .snapshots()
        .await
        .into_iter()
        .find(|snapshot| snapshot.id == first)
        .unwrap();
    assert_eq!(snapshot.storage, Some(folder));
}

#[tokio::test]
async fn failed_downloads_can_be_retried_once_and_survive_restarts() {
    let directory = tempfile::tempdir().unwrap();
    let config = config(directory.path(), 8119);
    let store = Store::open(config.clone()).await.unwrap();
    let id = store
        .submit(&nzb(1), None, String::new(), None, Priority::Normal)
        .await
        .unwrap();
    {
        let mut state = store.state.lock().await;
        let job = state.jobs.get_mut(&id).unwrap();
        job.status = "Failed".into();
        job.error = Some("Interrupted".into());
        store.save(&state).await.unwrap();
    }
    store.control(id, Control::Retry).await.unwrap();
    assert!(store.control(id, Control::Retry).await.is_err());
    drop(store);
    let restored = Store::open(config).await.unwrap();
    {
        let state = restored.state.lock().await;
        assert_eq!(state.jobs[&id].status, "Queued");
        assert!(state.jobs[&id].error.is_none());
    }
    restored.control(id, Control::Remove).await.unwrap();
    assert!(restored.snapshots().await.is_empty());
}

fn articles_for(content: &[u8]) -> HashMap<String, Vec<u8>> {
    content
        .chunks(250000)
        .enumerate()
        .map(|(index, part)| {
            (
                format!("part{}@fixture.invalid", index + 1),
                article(
                    part,
                    index * 250000,
                    content.len(),
                    index + 1,
                    "payload.bin",
                ),
            )
        })
        .collect()
}

async fn wait_for(store: &Store, id: uuid::Uuid, wanted: impl Fn(&str, Option<&str>) -> bool) {
    tokio::time::timeout(Duration::from_secs(20), async {
        loop {
            let snapshot = store
                .snapshots()
                .await
                .into_iter()
                .find(|snapshot| snapshot.id == id)
                .unwrap();
            if wanted(&snapshot.status, snapshot.error.as_deref()) {
                return;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    })
    .await
    .unwrap();
}

#[tokio::test]
async fn missing_articles_fail_fast_and_leave_no_files_behind() {
    let content: Vec<u8> = (0..1_000_000).map(|index| (index % 253) as u8).collect();
    let mut all = articles_for(&content);
    let late: HashMap<String, Vec<u8>> = ["part3@fixture.invalid", "part4@fixture.invalid"]
        .into_iter()
        .map(|id| (id.to_owned(), all.remove(id).unwrap()))
        .collect();
    let fixture = news_server_fixture(all).await;
    let directory = tempfile::tempdir().unwrap();
    let store = Store::open(config(directory.path(), fixture.port))
        .await
        .unwrap();
    let id = store
        .submit(&nzb(4), None, String::new(), None, Priority::Normal)
        .await
        .unwrap();
    let worker = tokio::spawn(store.clone().work());
    wait_for(&store, id, |status, _| status == "Failed").await;
    let failed = store.snapshots().await.remove(0);
    assert!(
        failed
            .error
            .as_deref()
            .is_some_and(|error| error.contains("Articles are missing")),
        "{:?}",
        failed.error
    );
    let mut leftovers = tokio::fs::read_dir(directory.path().join("complete"))
        .await
        .unwrap();
    assert!(leftovers.next_entry().await.unwrap().is_none());
    fixture.articles.lock().unwrap().extend(late);
    store.control(id, Control::Retry).await.unwrap();
    wait_for(&store, id, |status, _| status == "Completed").await;
    assert_eq!(
        tokio::fs::read(
            directory
                .path()
                .join("complete")
                .join(id.to_string())
                .join("payload.bin")
        )
        .await
        .unwrap(),
        content
    );
    worker.abort();
    fixture.server.abort();
}

#[tokio::test]
async fn lost_connections_wait_instead_of_failing_and_resume_after_reconnecting() {
    let content: Vec<u8> = (0..1_000_000).map(|index| (index % 249) as u8).collect();
    let fixture = news_server_fixture(articles_for(&content)).await;
    fixture.outage.store(true, Ordering::SeqCst);
    let directory = tempfile::tempdir().unwrap();
    let config = config(directory.path(), fixture.port);
    let store = Store::open(config.clone()).await.unwrap();
    let id = store
        .submit(&nzb(4), None, String::new(), None, Priority::Normal)
        .await
        .unwrap();
    let worker = tokio::spawn(store.clone().work());
    wait_for(&store, id, |status, error| {
        assert_ne!(status, "Failed", "{error:?}");
        status == "Queued" && error.is_some_and(|error| error.starts_with("Connection lost"))
    })
    .await;
    fixture.outage.store(false, Ordering::SeqCst);
    store.reconfigure(config).unwrap();
    wait_for(&store, id, |status, _| status == "Completed").await;
    let finished = store.snapshots().await.remove(0);
    assert!(finished.error.is_none());
    worker.abort();
    fixture.server.abort();
}

#[tokio::test]
async fn downloads_wait_until_they_fit_above_the_kept_free_space() {
    let directory = tempfile::tempdir().unwrap();
    let mut config = config(directory.path(), 8119);
    config.disk_space = |_| {
        Ok(foxytail_downloader::space::DiskSpace {
            available: 10,
            total: 1_000_000_000_000,
        })
    };
    let store = Store::open(config).await.unwrap();
    let id = store
        .submit(&nzb(4), None, String::new(), None, Priority::Normal)
        .await
        .unwrap();
    let worker = tokio::spawn(store.clone().work());
    tokio::time::timeout(Duration::from_secs(20), async {
        loop {
            let snapshot = store.snapshots().await.remove(0);
            if snapshot.waiting == Some(Wait::DiskSpace) {
                assert_eq!((snapshot.id, snapshot.status.as_str()), (id, "Queued"));
                return;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    })
    .await
    .unwrap();
    let forecast = store.forecast().await.unwrap();
    assert_eq!((forecast.fitting, forecast.waiting), (0, 1));
    assert_eq!(forecast.buffer, 20_000_000_000);
    store.keep_free(0);
    assert_eq!(store.forecast().await.unwrap().buffer, 0);
    assert!(
        !directory
            .path()
            .join("complete")
            .join(id.to_string())
            .exists()
    );
    worker.abort();
}

static AVAILABLE_SPACE: AtomicU64 = AtomicU64::new(u64::MAX);

#[tokio::test]
async fn running_downloads_pause_when_free_space_drops_below_the_kept_free_space() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let server = tokio::spawn(async move {
        let mut silent = Vec::new();
        loop {
            silent.push(listener.accept().await.unwrap().0);
        }
    });
    let directory = tempfile::tempdir().unwrap();
    let mut config = config(directory.path(), port);
    config.disk_space = |_| {
        Ok(foxytail_downloader::space::DiskSpace {
            available: AVAILABLE_SPACE.load(Ordering::SeqCst),
            total: u64::MAX,
        })
    };
    let store = Store::open(config).await.unwrap();
    let id = store
        .submit(&nzb(4), None, String::new(), None, Priority::Normal)
        .await
        .unwrap();
    let worker = tokio::spawn(store.clone().work());
    wait_for(&store, id, |status, _| status == "Downloading").await;
    AVAILABLE_SPACE.store(19_000_000_000, Ordering::SeqCst);
    wait_for(&store, id, |status, error| {
        status == "Queued" && error == Some("Not enough free disk space")
    })
    .await;
    let snapshot = store.snapshots().await.remove(0);
    assert_eq!(snapshot.waiting, Some(Wait::DiskSpace));
    worker.abort();
    server.abort();
}

#[tokio::test]
async fn cancelling_removes_downloaded_files() {
    let directory = tempfile::tempdir().unwrap();
    let store = Store::open(config(directory.path(), 8119)).await.unwrap();
    let id = store
        .submit(&nzb(1), None, String::new(), None, Priority::Normal)
        .await
        .unwrap();
    let folder = directory.path().join("complete").join(id.to_string());
    tokio::fs::create_dir_all(folder.with_extension("articles").join("0"))
        .await
        .unwrap();
    tokio::fs::create_dir_all(&folder).await.unwrap();
    tokio::fs::write(folder.join(".file-0.partial"), b"partial")
        .await
        .unwrap();
    store.control(id, Control::Remove).await.unwrap();
    tokio::time::timeout(Duration::from_secs(5), async {
        while folder.exists() || folder.with_extension("articles").exists() {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    })
    .await
    .unwrap();
}

#[tokio::test]
async fn sweeping_removes_leftovers_and_keeps_live_downloads() {
    let directory = tempfile::tempdir().unwrap();
    let store = Store::open(config(directory.path(), 8119)).await.unwrap();
    let complete = directory.path().join("complete");
    let mut ids = Vec::new();
    for status in ["Queued", "Completed", "Failed"] {
        let id = store
            .submit(&nzb(1), None, String::new(), None, Priority::Normal)
            .await
            .unwrap();
        let folder = complete.join(id.to_string());
        tokio::fs::create_dir_all(&folder).await.unwrap();
        tokio::fs::write(folder.join("payload.bin"), b"payload")
            .await
            .unwrap();
        tokio::fs::create_dir_all(folder.with_extension("articles"))
            .await
            .unwrap();
        store.state.lock().await.jobs.get_mut(&id).unwrap().status = status.into();
        ids.push(folder);
    }
    let orphan = complete.join(uuid::Uuid::new_v4().to_string());
    let unrelated = complete.join("unrelated");
    for folder in [&orphan, &unrelated] {
        tokio::fs::create_dir_all(folder).await.unwrap();
    }
    store.sweep().await.unwrap();
    let [queued, completed, failed] = ids.as_slice() else {
        unreachable!()
    };
    assert!(queued.join("payload.bin").exists());
    assert!(queued.with_extension("articles").exists());
    assert!(completed.join("payload.bin").exists());
    assert!(!completed.with_extension("articles").exists());
    assert!(!failed.exists());
    assert!(!failed.with_extension("articles").exists());
    assert!(!orphan.exists());
    assert!(unrelated.exists());
}
