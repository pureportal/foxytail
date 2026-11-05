use foxytail_downloader::postprocess;
use std::path::PathBuf;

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
