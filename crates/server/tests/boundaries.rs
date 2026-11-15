use media_server::{
    jobs::safe_path,
    playback::{ByteRange, Capabilities, Selection, byte_range, decide},
};
use serde_json::json;

#[test]
fn range_boundaries_never_exceed_the_source() {
    let values = [
        "bytes=18446744073709551615-",
        "bytes=0-18446744073709551615",
        "bytes=-18446744073709551615",
        "bytes=7-3",
        "bytes=0-0",
        "bytes=",
        "bytes=壱-弐",
        "bytes=1-2,4-8",
        "unknown=0-10",
    ];
    for size in [0, 1, 2, 7, 10, u64::MAX] {
        for value in values {
            if let ByteRange::Partial(start, end) = byte_range(Some(value), size) {
                assert!(start <= end);
                assert!(end < size);
                assert!(end - start < size);
            }
        }
    }
}
#[test]
fn incompatible_hdr_never_gets_a_direct_plan() {
    let source = json!({"streams":[{"codec_type":"video","codec_name":"hevc","color_transfer":"smpte2084","width":3840,"height":2160}],"format":{"format_name":"mp4","bit_rate":"30000000"}});
    let caps = Capabilities {
        containers: vec!["mp4".into()],
        video_codecs: vec!["hevc".into()],
        audio_codecs: vec![],
        hdr: false,
        max_width: 1920,
        max_height: 1080,
        max_bitrate: 10000000,
        dolby_vision: vec![],
        track_selection: false,
        subtitle_codecs: vec![],
    };
    let decision = decide(&source, &caps, Selection::default()).unwrap();
    assert_eq!(decision.mode, "video-transcode");
    for reason in [
        "HDR_OUTPUT_UNAVAILABLE",
        "RESOLUTION_LIMIT",
        "BITRATE_LIMIT",
    ] {
        assert!(decision.reason_codes.iter().any(|r| r == reason));
    }
}
#[test]
fn a_container_change_does_not_reencode_compatible_tracks() {
    let source = json!({"streams":[{"codec_type":"video","codec_name":"h264"},{"codec_type":"audio","codec_name":"aac"}],"format":{"format_name":"matroska,webm"}});
    let caps = Capabilities {
        containers: vec!["mp4".into()],
        video_codecs: vec!["h264".into()],
        audio_codecs: vec!["aac".into()],
        ..Default::default()
    };
    assert_eq!(
        decide(&source, &caps, Selection::default()).unwrap().mode,
        "remux"
    );
}
#[tokio::test]
async fn imports_cannot_escape_the_data_root() {
    let allowed = tempfile::tempdir().unwrap();
    let forbidden = tempfile::tempdir().unwrap();
    let file = forbidden.path().join("file.mp4");
    tokio::fs::write(&file, b"test").await.unwrap();
    assert!(safe_path(allowed.path(), &file).await.is_err());
    assert!(
        safe_path(allowed.path(), &allowed.path().join("../missing"))
            .await
            .is_err()
    );
}
#[tokio::test]
async fn scanners_reject_internal_and_external_symlinks() {
    let root = tempfile::tempdir().unwrap();
    let file = root.path().join("movie.mp4");
    tokio::fs::write(&file, b"test").await.unwrap();
    let link = root.path().join("link.mp4");
    #[cfg(unix)]
    std::os::unix::fs::symlink(&file, &link).unwrap();
    #[cfg(windows)]
    std::os::windows::fs::symlink_file(&file, &link).unwrap();
    assert!(safe_path(root.path(), &link).await.is_err());
    let directory = root.path().join("linked");
    #[cfg(unix)]
    std::os::unix::fs::symlink(root.path(), &directory).unwrap();
    #[cfg(windows)]
    std::os::windows::fs::symlink_dir(root.path(), &directory).unwrap();
    assert!(
        safe_path(root.path(), &directory.join("movie.mp4"))
            .await
            .is_err()
    );
    assert!(safe_path(root.path(), &file).await.is_ok());
}
