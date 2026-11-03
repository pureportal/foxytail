use notify::{Event, EventKind, event::ModifyKind};
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use uuid::Uuid;

pub(super) const QUIET_PERIOD: Duration = Duration::from_secs(2);
const MAX_DELAY: Duration = Duration::from_secs(30);

#[derive(Clone)]
pub(super) struct Hint {
    pub id: Uuid,
    pub root: PathBuf,
    pub revision: i64,
    pub sequence: u64,
}

pub(super) struct Scope {
    pub root: PathBuf,
    pub revision: i64,
    pub watching: bool,
    pub rearm: bool,
    sequence: u64,
    first: Option<Instant>,
    last: Option<Instant>,
}

impl Scope {
    pub fn new(root: PathBuf, revision: i64, now: Instant) -> Self {
        let mut scope = Self {
            root,
            revision,
            watching: false,
            rearm: false,
            sequence: 0,
            first: None,
            last: None,
        };
        scope.mark(now);
        scope
    }

    pub fn mark(&mut self, now: Instant) {
        self.sequence = self.sequence.wrapping_add(1);
        self.first.get_or_insert(now);
        self.last = Some(now);
    }

    fn ready(&self, now: Instant) -> bool {
        self.first
            .is_some_and(|first| now.duration_since(first) >= MAX_DELAY)
            || self
                .last
                .is_some_and(|last| now.duration_since(last) >= QUIET_PERIOD)
    }
}

#[derive(Clone, Default)]
pub(super) struct Signals(pub Arc<Mutex<HashMap<Uuid, Scope>>>);

impl Signals {
    pub fn accept(&self, result: notify::Result<Event>, now: Instant) {
        if result
            .as_ref()
            .is_ok_and(|event| matches!(event.kind, EventKind::Access(_)))
        {
            return;
        }
        let mut scopes = self.0.lock().expect("Library watch signals poisoned");
        for scope in scopes.values_mut() {
            let affected = result.as_ref().map_or(true, |event| {
                event.need_rescan() || event.paths.iter().any(|path| path.starts_with(&scope.root))
            });
            if affected {
                scope.mark(now);
                scope.rearm |= result.as_ref().map_or(true, |event| {
                    matches!(
                        event.kind,
                        EventKind::Remove(_) | EventKind::Modify(ModifyKind::Name(_))
                    ) && event.paths.contains(&scope.root)
                });
            }
        }
    }

    pub fn ready(&self, now: Instant) -> Vec<Hint> {
        self.0
            .lock()
            .expect("Library watch signals poisoned")
            .iter()
            .filter(|(_, scope)| scope.ready(now))
            .take(100)
            .map(|(&id, scope)| Hint {
                id,
                root: scope.root.clone(),
                revision: scope.revision,
                sequence: scope.sequence,
            })
            .collect()
    }

    pub fn acknowledge(&self, hint: &Hint) {
        let mut scopes = self.0.lock().expect("Library watch signals poisoned");
        if let Some(scope) = scopes
            .get_mut(&hint.id)
            .filter(|scope| scope.root == hint.root && scope.revision == hint.revision)
        {
            if scope.sequence == hint.sequence {
                scope.first = None;
                scope.last = None;
            } else {
                scope.first = scope.last;
            }
        }
    }
}
