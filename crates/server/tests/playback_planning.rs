use media_server::playback::{Capabilities, Conversion, Selection, planner::decide};
use serde_json::json;

fn capabilities() -> Capabilities {
    Capabilities {
        containers: vec!["mp4".into()],
        video_codecs: vec!["h264".into()],
        audio_codecs: vec!["aac".into()],
        ..Default::default()
    }
}

#[test]
fn four_k_remux_and_conversion_respect_client_resolution() {
    let source = json!({"streams":[{"index":0,"codec_type":"video","codec_name":"hevc","width":3840,"height":2160},{"index":1,"codec_type":"audio","codec_name":"aac"}],"format":{"format_name":"matroska,webm"}});
    let mut caps = capabilities();
    caps.max_width = 3840;
    caps.max_height = 2160;
    let converted = decide(&source, &caps, Selection::default()).unwrap();
    assert_eq!(converted.mode, "video-transcode");
    assert_eq!(
        (converted.output.width, converted.output.height),
        (3840, 2160)
    );
    assert_eq!(converted.output.video_bitrate, 20_000_000);
    caps.video_codecs.push("hevc".into());
    assert_eq!(
        decide(&source, &caps, Selection::default()).unwrap().mode,
        "remux"
    );
    caps.max_width = 1920;
    caps.max_height = 1080;
    let scaled = decide(&source, &caps, Selection::default()).unwrap();
    assert_eq!((scaled.output.width, scaled.output.height), (1920, 1080));
    assert!(
        scaled
            .reason_codes
            .iter()
            .any(|code| code == "RESOLUTION_LIMIT")
    );
}

#[test]
fn hdr_is_preserved_when_supported_and_tone_mapped_when_converted() {
    let source = json!({"streams":[{"index":0,"codec_type":"video","codec_name":"hevc","width":3840,"height":2160,"color_transfer":"smpte2084"}],"format":{"format_name":"matroska,webm"}});
    let mut caps = capabilities();
    caps.video_codecs.push("hevc".into());
    caps.max_width = 3840;
    caps.max_height = 2160;
    caps.hdr = true;
    let preserved = decide(&source, &caps, Selection::default()).unwrap();
    assert_eq!(preserved.mode, "remux");
    assert!(
        !preserved
            .reason_codes
            .iter()
            .any(|code| code == "HDR_TONE_MAPPING")
    );
    caps.hdr = false;
    let mapped = decide(&source, &caps, Selection::default()).unwrap();
    assert_eq!(mapped.mode, "video-transcode");
    assert!(
        mapped
            .reason_codes
            .iter()
            .any(|code| code == "HDR_TONE_MAPPING")
    );
    caps.hdr = true;
    caps.video_codecs.clear();
    assert!(
        decide(&source, &caps, Selection::default())
            .unwrap()
            .reason_codes
            .iter()
            .any(|code| code == "HDR_TONE_MAPPING")
    );
}

#[test]
fn indirect_or_unknown_inputs_are_rejected_even_when_the_client_advertises_them() {
    for format in [
        "concat",
        "hls",
        "dash",
        "image2",
        "sdp",
        "mp4,concat",
        "not_mp4",
        "",
    ] {
        let source = json!({"streams":[{"index":0,"codec_type":"audio","codec_name":"aac"}],"format":{"format_name":format}});
        let mut caps = capabilities();
        caps.containers.push(format.into());
        let error = decide(&source, &caps, Selection::default()).err().unwrap();
        assert_eq!(error.1, "unsupported_media_format");
    }
}

#[test]
fn choosing_another_audio_track_preserves_compatible_video() {
    let source = json!({"streams":[{"index":0,"codec_type":"video","codec_name":"h264"},{"index":3,"codec_type":"audio","codec_name":"truehd"},{"index":8,"codec_type":"audio","codec_name":"aac"}],"format":{"format_name":"mp4"}});
    let plan = decide(
        &source,
        &capabilities(),
        Selection {
            audio_track: Some(8),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(plan.mode, "remux");
    assert_eq!(plan.audio_track, Some(8));
    assert_eq!(plan.video_track, Some(0));
    assert_eq!(plan.audio_codec, "aac");
    assert!(
        !plan
            .reason_codes
            .iter()
            .any(|reason| reason == "AUDIO_CODEC_UNSUPPORTED")
    );
    assert!(
        plan.reason_codes
            .iter()
            .any(|reason| reason == "AUDIO_TRACK_SELECTION")
    );
    assert!(
        !plan
            .reason_codes
            .iter()
            .any(|reason| reason == "CONTAINER_UNSUPPORTED")
    );
}

#[test]
fn choosing_another_video_track_remuxes_that_track() {
    let source = json!({"streams":[{"index":0,"codec_type":"video","codec_name":"png","disposition":{"attached_pic":1}},{"index":1,"codec_type":"video","codec_name":"h264"},{"index":2,"codec_type":"video","codec_name":"h264"},{"index":3,"codec_type":"audio","codec_name":"aac"}],"format":{"format_name":"mp4"}});
    let automatic = decide(&source, &capabilities(), Selection::default()).unwrap();
    assert_eq!(automatic.video_track, Some(1));
    assert_eq!(automatic.mode, "direct");
    let chosen = decide(
        &source,
        &capabilities(),
        Selection {
            video_track: Some(2),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(chosen.video_track, Some(2));
    assert_eq!(chosen.mode, "remux");
    assert!(
        chosen
            .reason_codes
            .iter()
            .any(|reason| reason == "VIDEO_TRACK_SELECTION")
    );
    assert!(
        decide(
            &source,
            &capabilities(),
            Selection {
                video_track: Some(0),
                ..Default::default()
            },
        )
        .is_err()
    );
}

#[test]
fn clients_can_raise_the_conversion_level_after_a_playback_failure() {
    let source = json!({"streams":[{"index":0,"codec_type":"video","codec_name":"h264"},{"index":1,"codec_type":"audio","codec_name":"aac"}],"format":{"format_name":"mp4"}});
    let select = |conversion| Selection {
        conversion,
        ..Default::default()
    };
    assert_eq!(
        decide(&source, &capabilities(), select(Conversion::Auto))
            .unwrap()
            .mode,
        "direct"
    );
    let audio = decide(&source, &capabilities(), select(Conversion::Audio)).unwrap();
    assert_eq!(audio.mode, "audio-transcode");
    assert_eq!(audio.delivery, "hls-fmp4");
    let video = decide(&source, &capabilities(), select(Conversion::Video)).unwrap();
    assert_eq!(video.mode, "video-transcode");
    assert_eq!(video.video_codec, "h264");
    assert_eq!(video.audio_codec, "aac");
}

#[test]
fn default_audio_flags_are_honored_even_when_not_first() {
    let source = json!({"streams":[{"index":0,"codec_type":"audio","codec_name":"aac"},{"index":1,"codec_type":"audio","codec_name":"aac","disposition":{"default":1}}],"format":{"format_name":"mp4"}});
    let plan = decide(&source, &capabilities(), Selection::default()).unwrap();
    assert_eq!(plan.audio_track, Some(1));
    assert_eq!(plan.mode, "remux");
}

fn with_subtitle(index: u32) -> Selection {
    Selection {
        subtitle_track: Some(index),
        ..Default::default()
    }
}

#[test]
fn text_subtitles_stay_direct_and_bitmap_subtitles_render_into_video() {
    let source = json!({"streams":[{"index":0,"codec_type":"video","codec_name":"h264"},{"index":2,"codec_type":"subtitle","codec_name":"subrip"},{"index":4,"codec_type":"subtitle","codec_name":"ass"},{"index":5,"codec_type":"subtitle","codec_name":"hdmv_pgs_subtitle"},{"index":6,"codec_type":"subtitle","codec_name":"eia_608"}],"format":{"format_name":"mp4"}});
    for index in [2, 4] {
        let plan = decide(&source, &capabilities(), with_subtitle(index)).unwrap();
        assert_eq!(plan.mode, "direct");
        assert_eq!(plan.subtitle_track, Some(index));
        assert!(!plan.subtitle_burn_in);
    }
    assert!(decide(&source, &capabilities(), with_subtitle(0)).is_err());
    let burned = decide(&source, &capabilities(), with_subtitle(5)).unwrap();
    assert_eq!(burned.mode, "video-transcode");
    assert_eq!(burned.video_codec, "h264");
    assert!(burned.subtitle_burn_in);
    let error = decide(&source, &capabilities(), with_subtitle(6))
        .err()
        .unwrap();
    assert_eq!(error.1, "subtitle_renderer_unavailable");
    let audio_only = json!({"streams":[{"index":0,"codec_type":"audio","codec_name":"aac"},{"index":1,"codec_type":"subtitle","codec_name":"dvd_subtitle"}],"format":{"format_name":"mp4"}});
    assert_eq!(
        decide(&audio_only, &capabilities(), with_subtitle(1))
            .err()
            .unwrap()
            .1,
        "subtitle_renderer_unavailable"
    );
    assert!(
        decide(&source, &capabilities(), Selection::default())
            .unwrap()
            .subtitle_track
            .is_none()
    );
}

#[test]
fn surround_audio_keeps_its_channels_when_the_client_decodes_dolby() {
    let source = json!({"streams":[{"index":0,"codec_type":"video","codec_name":"h264","width":1920,"height":1080},{"index":1,"codec_type":"audio","codec_name":"dts","channels":6}],"format":{"format_name":"matroska,webm"}});
    let mut caps = capabilities();
    assert_eq!(
        decide(&source, &caps, Selection::default())
            .unwrap()
            .audio_codec,
        "aac"
    );
    caps.audio_codecs.push("ac3".into());
    assert_eq!(
        decide(&source, &caps, Selection::default())
            .unwrap()
            .audio_codec,
        "ac3"
    );
    caps.audio_codecs.push("eac3".into());
    let plan = decide(&source, &caps, Selection::default()).unwrap();
    assert_eq!(
        (plan.mode.as_str(), plan.audio_codec.as_str()),
        ("audio-transcode", "eac3")
    );
    let stereo = json!({"streams":[{"index":0,"codec_type":"video","codec_name":"h264","width":1920,"height":1080},{"index":1,"codec_type":"audio","codec_name":"dts","channels":2}],"format":{"format_name":"matroska,webm"}});
    assert_eq!(
        decide(&stereo, &caps, Selection::default())
            .unwrap()
            .audio_codec,
        "aac"
    );
    caps.audio_codecs.push("dts".into());
    caps.containers.push("mkv".into());
    let direct = decide(&source, &caps, Selection::default()).unwrap();
    assert_eq!(
        (direct.mode.as_str(), direct.audio_codec.as_str()),
        ("direct", "dts")
    );
}

#[test]
fn converted_audio_keeps_surround_channels() {
    let source = |codec: &str, channels: u32| json!({"streams":[{"index":0,"codec_type":"video","codec_name":"h264","width":1920,"height":1080},{"index":1,"codec_type":"audio","codec_name":codec,"channels":channels}],"format":{"format_name":"matroska,webm"}});
    let mut caps = capabilities();
    let output = |source: &serde_json::Value, caps: &Capabilities| {
        let plan = decide(source, caps, Selection::default()).unwrap();
        assert!(plan.audio_conversion);
        (
            plan.audio_codec,
            plan.output.audio_channels,
            plan.output.audio_bitrate,
        )
    };
    assert_eq!(output(&source("dts", 6), &caps), ("aac".into(), 6, 384_000));
    assert_eq!(
        output(&source("truehd", 8), &caps),
        ("aac".into(), 6, 384_000)
    );
    assert_eq!(output(&source("dts", 2), &caps), ("aac".into(), 2, 192_000));
    caps.audio_codecs.push("eac3".into());
    assert_eq!(
        output(&source("truehd", 8), &caps),
        ("eac3".into(), 6, 640_000)
    );
    caps.max_bitrate = 2_000_000;
    assert_eq!(
        output(&source("truehd", 8), &caps),
        ("eac3".into(), 6, 400_000)
    );
}

#[test]
fn video_conversion_keeps_audio_the_client_can_play() {
    let source = |codec: &str| json!({"streams":[{"index":0,"codec_type":"video","codec_name":"hevc","width":3840,"height":2160,"color_transfer":"smpte2084"},{"index":1,"codec_type":"audio","codec_name":codec,"channels":8}],"format":{"format_name":"matroska,webm"}});
    let mut caps = capabilities();
    caps.audio_codecs.extend(["eac3".into(), "truehd".into()]);
    let kept = decide(&source("eac3"), &caps, Selection::default()).unwrap();
    assert_eq!(kept.mode, "video-transcode");
    assert!(!kept.audio_conversion);
    assert_eq!(kept.audio_codec, "eac3");
    let streamed = decide(&source("truehd"), &caps, Selection::default()).unwrap();
    assert!(streamed.audio_conversion);
    assert_eq!(
        (
            streamed.audio_codec.as_str(),
            streamed.output.audio_channels
        ),
        ("eac3", 6)
    );
    let requested = decide(
        &source("eac3"),
        &caps,
        Selection {
            conversion: Conversion::Audio,
            ..Default::default()
        },
    )
    .unwrap();
    assert!(requested.audio_conversion);
    assert_eq!(
        (
            requested.audio_codec.as_str(),
            requested.output.audio_channels
        ),
        ("aac", 6)
    );
}

#[test]
fn dolby_vision_is_removed_only_when_the_base_layer_plays_on_its_own() {
    let source = |profile: u8, base_layer: u8| json!({"streams":[{"index":0,"codec_type":"video","codec_name":"hevc","width":3840,"height":2160,"color_transfer":"smpte2084","side_data_list":[{"side_data_type":"DOVI configuration record","dv_profile":profile,"dv_bl_signal_compatibility_id":base_layer}]},{"index":1,"codec_type":"audio","codec_name":"eac3","channels":6}],"format":{"format_name":"matroska,webm"}});
    let mut caps = capabilities();
    caps.containers.push("mkv".into());
    caps.video_codecs.push("hevc".into());
    caps.audio_codecs.push("eac3".into());
    caps.hdr = true;
    let removed = decide(&source(7, 6), &caps, Selection::default()).unwrap();
    assert_eq!(removed.mode, "remux");
    assert!(!removed.audio_conversion);
    assert!(
        removed
            .reason_codes
            .iter()
            .any(|reason| reason == "DOLBY_VISION_REMOVED")
    );
    caps.dolby_vision = vec![7, 8];
    assert_eq!(
        decide(&source(7, 6), &caps, Selection::default())
            .unwrap()
            .mode,
        "direct"
    );
    caps.dolby_vision.clear();
    assert_eq!(
        decide(&source(5, 0), &caps, Selection::default())
            .unwrap()
            .mode,
        "direct"
    );
}

#[test]
fn players_that_switch_tracks_keep_the_original_file() {
    let source = json!({"streams":[{"index":0,"codec_type":"video","codec_name":"hevc","width":3840,"height":2160},{"index":1,"codec_type":"audio","codec_name":"dts","channels":6},{"index":2,"codec_type":"audio","codec_name":"truehd","channels":8},{"index":3,"codec_type":"subtitle","codec_name":"hdmv_pgs_subtitle"}],"format":{"format_name":"matroska,webm"}});
    let mut caps = capabilities();
    caps.containers.push("mkv".into());
    caps.video_codecs.push("hevc".into());
    caps.audio_codecs.extend(["dts".into(), "truehd".into()]);
    caps.max_width = 3840;
    caps.max_height = 2160;
    let choose = |caps: &Capabilities| {
        decide(
            &source,
            caps,
            Selection {
                audio_track: Some(2),
                subtitle_track: Some(3),
                ..Default::default()
            },
        )
        .unwrap()
    };
    let server = choose(&caps);
    assert_eq!(server.mode, "video-transcode");
    assert!(server.subtitle_burn_in);
    caps.track_selection = true;
    caps.subtitle_codecs = vec!["hdmv_pgs_subtitle".into()];
    let player = choose(&caps);
    assert_eq!(player.mode, "direct");
    assert_eq!(player.audio_track, Some(2));
    assert!(player.subtitle_embedded && !player.subtitle_burn_in);
    caps.audio_codecs.retain(|codec| codec != "truehd");
    let converted = choose(&caps);
    assert!(!converted.subtitle_embedded && converted.subtitle_burn_in);
}
