use foxytail_downloader::{
    config::{Config, NewsServer},
    postprocess,
};
use std::path::{Path, PathBuf};

fn config(tool: &str, max_unpacked_bytes: u64) -> Config {
    Config {
        data_directory: std::env::temp_dir(),
        archive_key: "a".repeat(32),
        server: NewsServer {
            host: "127.0.0.1".into(),
            port: 119,
            username: "fixture".into(),
            password: "test-password".into(),
            connections: 1,
            tls: false,
        },
        network: foxytail_downloader::network::Network::Direct,
        max_file_bytes: 1_000_000,
        max_unpacked_bytes,
        archive_tool: tool.into(),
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

async fn archive(tool: &str, directory: &Path, archive: &Path, files: &[&str]) {
    let mut command = tokio::process::Command::new(tool);
    command
        .current_dir(directory)
        .args(["a", "-mx=0", "-y"])
        .arg(archive)
        .args(files);
    #[cfg(windows)]
    command.creation_flags(0x08000000);
    assert!(command.output().await.unwrap().status.success());
}

#[tokio::test]
#[ignore = "Uses FOXYTAIL_TEST_PAR2 to create and repair a real parity set"]
async fn repairs_corrupted_file_with_real_parity_data() {
    let tool = std::env::var("FOXYTAIL_TEST_PAR2").expect("Set FOXYTAIL_TEST_PAR2");
    let directory = tempfile::tempdir().unwrap();
    let original: Vec<u8> = (0..250_000).map(|index| (index % 251) as u8).collect();
    let file = directory.path().join("payload.bin");
    tokio::fs::write(&file, &original).await.unwrap();
    let mut command = tokio::process::Command::new(&tool);
    command.current_dir(directory.path()).args([
        "c",
        "-q",
        "-s4096",
        "-r20",
        "test.par2",
        "payload.bin",
    ]);
    #[cfg(windows)]
    command.creation_flags(0x08000000);
    assert!(command.output().await.unwrap().status.success());
    let mut incomplete = tokio::fs::read(directory.path().join("test.par2"))
        .await
        .unwrap();
    incomplete.extend([0; 64]);
    tokio::fs::write(directory.path().join(".file-13.partial"), incomplete)
        .await
        .unwrap();
    let mut damaged = original.clone();
    damaged[..4096].fill(0);
    tokio::fs::write(&file, &damaged).await.unwrap();
    assert!(
        foxytail_downloader::parity::repair(directory.path(), &tool, 1_000_000)
            .await
            .unwrap()
            .available
    );
    assert_eq!(tokio::fs::read(file).await.unwrap(), original);
}

#[tokio::test]
#[ignore = "Uses FOXYTAIL_TEST_PAR2 to restore downloaded files into parity subfolders"]
async fn repair_moves_downloaded_files_into_parity_subfolders() {
    let tool = std::env::var("FOXYTAIL_TEST_PAR2").expect("Set FOXYTAIL_TEST_PAR2");
    let directory = tempfile::tempdir().unwrap();
    let sample: Vec<u8> = (0..100_000).map(|index| (index % 251) as u8).collect();
    let main: Vec<u8> = (0..50_000)
        .map(|index| (index % 239) as u8 ^ 0x5a)
        .collect();
    tokio::fs::create_dir_all(directory.path().join("Sample"))
        .await
        .unwrap();
    tokio::fs::write(directory.path().join("Sample/clip.bin"), &sample)
        .await
        .unwrap();
    tokio::fs::write(directory.path().join("main.bin"), &main)
        .await
        .unwrap();
    let mut command = tokio::process::Command::new(&tool);
    command.current_dir(directory.path()).args([
        "c",
        "-q",
        "-s4096",
        "-r10",
        "test.par2",
        "main.bin",
        "Sample/clip.bin",
    ]);
    #[cfg(windows)]
    command.creation_flags(0x08000000);
    assert!(command.output().await.unwrap().status.success());
    tokio::fs::rename(
        directory.path().join("Sample/clip.bin"),
        directory.path().join("clip.bin"),
    )
    .await
    .unwrap();
    tokio::fs::remove_dir(directory.path().join("Sample"))
        .await
        .unwrap();
    let recovery = foxytail_downloader::parity::repair(directory.path(), &tool, 1_000_000)
        .await
        .unwrap();
    assert!(recovery.files.contains_key(Path::new("Sample/clip.bin")));
    assert_eq!(
        tokio::fs::read(directory.path().join("Sample/clip.bin"))
            .await
            .unwrap(),
        sample
    );
    assert_eq!(
        tokio::fs::read(directory.path().join("main.bin"))
            .await
            .unwrap(),
        main
    );
}

#[tokio::test]
#[ignore = "Uses FOXYTAIL_TEST_7ZIP to test real encrypted and multipart archives"]
async fn extracts_real_archives_and_rejects_bad_passwords() {
    let tool = std::env::var("FOXYTAIL_TEST_7ZIP").expect("Set FOXYTAIL_TEST_7ZIP");
    let directory = tempfile::tempdir().unwrap();
    let source = directory.path().join("source");
    tokio::fs::create_dir_all(source.join("Season 1"))
        .await
        .unwrap();
    let content: Vec<u8> = (0..100_000).map(|index| (index % 251) as u8).collect();
    tokio::fs::write(source.join("Season 1/episode.bin"), &content)
        .await
        .unwrap();
    for extension in ["zip", "7z"] {
        let archive = directory.path().join(format!("test.{extension}"));
        let mut command = tokio::process::Command::new(&tool);
        command
            .current_dir(&source)
            .args(["a", "-pfixture-password", "-y"])
            .arg(&archive)
            .arg("Season 1");
        #[cfg(windows)]
        command.creation_flags(0x08000000);
        assert!(command.output().await.unwrap().status.success());
        let output = directory.path().join(format!("output-{extension}"));
        postprocess::extract(
            &archive,
            &output,
            &tool,
            Some("fixture-password"),
            1_000_000,
        )
        .await
        .unwrap();
        assert_eq!(
            tokio::fs::read(output.join("Season 1/episode.bin"))
                .await
                .unwrap(),
            content
        );
        let wrong = directory.path().join(format!("wrong-{extension}"));
        assert!(
            postprocess::extract(&archive, &wrong, &tool, Some("wrong-password"), 1_000_000)
                .await
                .is_err()
        );
    }
    let archive = directory.path().join("split.7z");
    let mut command = tokio::process::Command::new(&tool);
    command
        .current_dir(&source)
        .args(["a", "-mx=0", "-v20k", "-y"])
        .arg(&archive)
        .arg("Season 1");
    #[cfg(windows)]
    command.creation_flags(0x08000000);
    assert!(command.output().await.unwrap().status.success());
    let first = PathBuf::from(format!("{}.001", archive.display()));
    postprocess::extract(
        &first,
        &directory.path().join("split-output"),
        &tool,
        None,
        1_000_000,
    )
    .await
    .unwrap();
    assert_eq!(
        tokio::fs::read(directory.path().join("split-output/Season 1/episode.bin"))
            .await
            .unwrap(),
        content
    );
}

#[tokio::test]
#[ignore = "Uses FOXYTAIL_TEST_7ZIP to unpack a real archive nested inside a release archive"]
async fn unpacks_archives_nested_inside_release_archives() {
    let tool = std::env::var("FOXYTAIL_TEST_7ZIP").expect("Set FOXYTAIL_TEST_7ZIP");
    let directory = tempfile::tempdir().unwrap();
    let source = directory.path().join("source");
    tokio::fs::create_dir_all(&source).await.unwrap();
    let book: Vec<u8> = (0..60_000).map(|index| (index % 251) as u8).collect();
    tokio::fs::write(source.join("Book.epub"), &book)
        .await
        .unwrap();
    tokio::fs::write(source.join("file_id.diz"), b"release")
        .await
        .unwrap();
    archive(&tool, &source, &source.join("inner.7z"), &["Book.epub"]).await;
    for job in ["complete", "over-limit"] {
        let job = directory.path().join(job);
        tokio::fs::create_dir_all(&job).await.unwrap();
        archive(
            &tool,
            &source,
            &job.join("release.zip"),
            &["inner.7z", "file_id.diz"],
        )
        .await;
    }
    let complete = directory.path().join("complete");
    postprocess::process(&complete, &config(&tool, 1_000_000), None)
        .await
        .unwrap();
    assert!(complete.join("unpacked/.ready").is_file());
    assert!(complete.join("unpacked/0/inner.7z").is_file());
    assert_eq!(
        tokio::fs::read(complete.join("unpacked/1/Book.epub"))
            .await
            .unwrap(),
        book
    );
    let over_limit = directory.path().join("over-limit");
    let error = postprocess::process(&over_limit, &config(&tool, 100_000), None)
        .await
        .unwrap_err();
    assert_eq!(error.to_string(), "Archive exceeds extraction limit");
    assert!(!over_limit.join("unpacked").exists());
}
