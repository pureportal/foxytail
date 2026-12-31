use super::*;

const TICK: f32 = 1. / 60.;

fn setup() -> (Target, EngineConfig) {
    let target = Target {
        id: "strip".into(),
        host: "strip".into(),
        rgbw: false,
        zones: vec![0., 0., 1., 1.],
    };
    let config = EngineConfig {
        enabled: true,
        screen: false,
        brightness: 1.,
        smoothing: 0.12,
        delay: Duration::ZERO,
        black_bars: false,
        targets: Vec::new(),
    };
    (target, config)
}

fn frame(level: u32) -> Frame {
    Frame {
        width: 1,
        height: 1,
        pixels: vec![level << 16 | level << 8 | level],
    }
}

fn aim(mixer: &mut Mixer, target: &Target, frame: &Frame) {
    mixer.aim(
        target,
        Some(frame),
        &ContentBounds::default(),
        Duration::ZERO,
    );
}

fn settle(mixer: &mut Mixer, target: &Target, config: &EngineConfig, level: u32) {
    aim(mixer, target, &frame(level));
    for _ in 0..240 {
        mixer.step(TICK, config);
    }
    assert!(mixer.settled());
}

#[test]
fn small_changes_glide_without_steps() {
    let (target, config) = setup();
    let mut mixer = Mixer::new(&target);
    settle(&mut mixer, &target, &config, 100);
    aim(&mut mixer, &target, &frame(112));
    let start = linear(100.).round() as i32;
    let end = linear(112.).round() as i32;
    let mut previous = start;
    for _ in 1..=30 {
        let shown = mixer.step(TICK, &config)[0] as i32;
        assert!(shown >= previous && shown - previous <= 3);
        previous = shown;
    }
    assert!((previous - end).abs() <= 1);
}

#[test]
fn clear_changes_arrive_within_four_ticks() {
    let (target, config) = setup();
    let mut mixer = Mixer::new(&target);
    settle(&mut mixer, &target, &config, 60);
    aim(&mut mixer, &target, &frame(120));
    for _ in 0..4 {
        mixer.step(TICK, &config);
    }
    assert!(mixer.smoothed[0] >= 60. + 60. * 0.8);
}

#[test]
fn dark_content_stays_dark() {
    let (target, config) = setup();
    let mut mixer = Mixer::new(&target);
    settle(&mut mixer, &target, &config, 44);
    assert!(mixer.step(TICK, &config)[0] <= 6);
}

#[test]
fn zones_mix_in_linear_light() {
    let (target, config) = setup();
    let mut mixer = Mixer::new(&target);
    let split = Frame {
        width: 2,
        height: 1,
        pixels: vec![0xFF_FF_FF, 0],
    };
    aim(&mut mixer, &target, &split);
    for _ in 0..240 {
        mixer.step(TICK, &config);
    }
    assert!((126..=129).contains(&mixer.step(TICK, &config)[0]));
}

#[test]
fn scene_cuts_follow_at_once() {
    let (target, config) = setup();
    let mut mixer = Mixer::new(&target);
    settle(&mut mixer, &target, &config, 0);
    aim(&mut mixer, &target, &frame(255));
    assert!(mixer.step(TICK, &config)[0] >= 240);
}

#[test]
fn static_images_hold_a_steady_level() {
    let (target, mut config) = setup();
    config.brightness = 0.1;
    let mut mixer = Mixer::new(&target);
    settle(&mut mixer, &target, &config, 104);
    let shown: Vec<u8> = (0..100).map(|_| mixer.step(TICK, &config)[0]).collect();
    assert!(shown.iter().all(|level| *level == shown[0]));
    assert!((shown[0] as f32 - linear(104.) * 0.1).abs() <= 0.6);
}

#[test]
fn black_turns_the_light_off() {
    let (target, config) = setup();
    let mut mixer = Mixer::new(&target);
    settle(&mut mixer, &target, &config, 60);
    settle(&mut mixer, &target, &config, 0);
    assert_eq!(mixer.step(TICK, &config)[0], 0);
    assert!(mixer.dark());
}

#[test]
fn a_delay_holds_colors_back() {
    let (target, mut config) = setup();
    config.smoothing = 0.;
    let mut mixer = Mixer::new(&target);
    let delay = Duration::from_millis(40);
    mixer.aim(&target, Some(&frame(255)), &ContentBounds::default(), delay);
    assert_eq!(mixer.step(TICK, &config)[0], 0);
    assert!(!mixer.settled());
    std::thread::sleep(delay);
    assert_eq!(mixer.step(TICK, &config)[0], 255);
    assert!(mixer.settled());
}

#[test]
fn the_level_follows_the_shown_picture() {
    let (target, config) = setup();
    let mut mixer = Mixer::new(&target);
    let delay = Duration::from_millis(40);
    mixer.aim(&target, Some(&frame(255)), &ContentBounds::default(), delay);
    assert!(mixer.held().is_some());
    assert_eq!(mixer.level(), 0.);
    mixer.paint(&[]);
    assert!(mixer.held().is_none());
    assert_eq!(mixer.level(), 255.);
    assert!(mixer.step(TICK, &config)[0] >= 240);
}

#[test]
fn painted_runs_stop_at_the_last_led() {
    let (mut target, _) = setup();
    target.zones = vec![0.; 12];
    let mut mixer = Mixer::new(&target);
    let painted = mixer.paint(&[Run {
        start: 1,
        count: 9,
        color: 0xFF_00_00,
    }]);
    assert_eq!(painted, [0, 0, 0, 255, 0, 0, 255, 0, 0]);
}

#[test]
#[ignore = "benchmark"]
fn benchmark_color_detection() {
    let (width, height) = (240, 135);
    let picture = Frame {
        width,
        height,
        pixels: (0..width * height)
            .map(|index| (index as u32).wrapping_mul(2_654_435_761) & 0xFF_FF_FF)
            .collect(),
    };
    let (mut target, config) = setup();
    target.zones = (0..300)
        .flat_map(|led| [led as f32 / 300., 0., 1. / 300., 0.12])
        .collect();
    let mut mixer = Mixer::new(&target);
    let started = Instant::now();
    for _ in 0..1000 {
        aim(&mut mixer, &target, &picture);
        std::hint::black_box(mixer.step(TICK, &config));
    }
    println!("300 LEDs: {:?} per frame", started.elapsed() / 1000);
}
