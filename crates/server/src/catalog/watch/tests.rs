use super::signals::{QUIET_PERIOD, Scope, Signals};
use notify::{
    Event, EventKind,
    event::{AccessKind, AccessMode, CreateKind, Flag, ModifyKind, RemoveKind, RenameMode},
};
use std::{
    path::PathBuf,
    time::{Duration, Instant},
};
use uuid::Uuid;

fn signals(root: &str, now: Instant) -> (Signals, Uuid) {
    let signals = Signals::default();
    let id = Uuid::new_v4();
    signals
        .0
        .lock()
        .unwrap()
        .insert(id, Scope::new(PathBuf::from(root), 1, now));
    signals.acknowledge(&signals.ready(now + QUIET_PERIOD)[0]);
    (signals, id)
}

#[test]
fn read_events_and_other_roots_do_not_trigger_scans() {
    let now = Instant::now();
    let (signals, _) = signals("/media/music", now);
    for kind in [
        AccessKind::Read,
        AccessKind::Open(AccessMode::Read),
        AccessKind::Close(AccessMode::Read),
    ] {
        signals.accept(
            Ok(Event::new(EventKind::Access(kind)).add_path("/media/music/song.flac".into())),
            now,
        );
    }
    signals.accept(
        Ok(Event::new(EventKind::Create(CreateKind::File))
            .add_path("/media/music-other/song.flac".into())),
        now,
    );
    assert!(signals.ready(now + Duration::from_secs(60)).is_empty());
}

#[test]
fn writes_debounce_and_continuous_events_cannot_starve_scans() {
    let now = Instant::now();
    let (signals, id) = signals("/media/music", now);
    for seconds in 0..30 {
        signals.accept(
            Ok(Event::new(EventKind::Modify(ModifyKind::Any))
                .add_path("/media/music/nested/song.flac".into())),
            now + Duration::from_secs(seconds),
        );
        assert!(signals.ready(now + Duration::from_secs(seconds)).is_empty());
    }
    let hints = signals.ready(now + Duration::from_secs(30));
    assert_eq!(hints.len(), 1);
    assert_eq!(hints[0].id, id);
    signals.acknowledge(&hints[0]);
    assert!(signals.ready(now + Duration::from_secs(60)).is_empty());
}

#[test]
fn concurrent_events_and_scope_replacement_survive_dispatch_acknowledgement() {
    let now = Instant::now();
    let (signals, id) = signals("/media/music", now);
    let event =
        Event::new(EventKind::Create(CreateKind::File)).add_path("/media/music/song.flac".into());
    signals.accept(Ok(event.clone()), now);
    let hint = signals.ready(now + QUIET_PERIOD).remove(0);
    signals.accept(Ok(event), now + QUIET_PERIOD);
    signals.acknowledge(&hint);
    assert!(signals.ready(now + QUIET_PERIOD).is_empty());
    assert_eq!(signals.ready(now + QUIET_PERIOD * 2).len(), 1);
    signals
        .0
        .lock()
        .unwrap()
        .insert(id, Scope::new("/media/replaced".into(), 2, now));
    signals.acknowledge(&hint);
    let hints = signals.ready(now + QUIET_PERIOD);
    assert_eq!(hints.len(), 1);
    assert_eq!(hints[0].revision, 2);
}

#[test]
fn overflow_and_backend_errors_reconcile_every_scope_without_exposing_paths() {
    let now = Instant::now();
    let (signals, id) = signals("/media/music", now);
    signals.accept(Ok(Event::new(EventKind::Other).set_flag(Flag::Rescan)), now);
    let hint = signals.ready(now + QUIET_PERIOD).remove(0);
    assert_eq!(hint.id, id);
    signals.acknowledge(&hint);
    signals.accept(Err(notify::Error::generic("private backend detail")), now);
    assert_eq!(signals.ready(now + QUIET_PERIOD).len(), 1);
    assert!(signals.0.lock().unwrap()[&id].rearm);
}

#[test]
fn root_disappearance_and_rename_require_registration_recovery() {
    let now = Instant::now();
    let (signals, id) = signals("/media/music", now);
    for kind in [
        EventKind::Remove(RemoveKind::Folder),
        EventKind::Modify(ModifyKind::Name(RenameMode::From)),
    ] {
        signals.0.lock().unwrap().get_mut(&id).unwrap().rearm = false;
        signals.accept(Ok(Event::new(kind).add_path("/media/music".into())), now);
        assert!(signals.0.lock().unwrap()[&id].rearm);
    }
}
