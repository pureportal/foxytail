use super::{
    layout::Layout,
    moves::{self, Outcome, Request},
};
use crate::billing::test_licence as licence;
use crate::{AppState, config::Config, jobs};
use futures_util::FutureExt;
use std::path::{Path, PathBuf};
use uuid::Uuid;

async fn movie(state: &AppState, path: &Path) {
    let status = tokio::process::Command::new(&state.config.ffmpeg)
        .args([
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-f",
            "lavfi",
            "-i",
            "testsrc2=size=160x90:rate=10:duration=0.2",
            "-c:v",
            "libx264",
            "-threads",
            "1",
            "-pix_fmt",
            "yuv420p",
        ])
        .arg(path)
        .status()
        .await
        .unwrap();
    assert!(status.success());
}

fn copy_flat(source: &Path, target: &Path) {
    std::fs::create_dir_all(target).unwrap();
    for entry in std::fs::read_dir(source).unwrap() {
        let entry = entry.unwrap();
        std::fs::copy(entry.path(), target.join(entry.file_name())).unwrap();
    }
}

fn leftovers(folder: &Path) -> Vec<PathBuf> {
    std::fs::read_dir(folder)
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .filter(|path| {
            path.file_name()
                .and_then(|name| name.to_str())
                .is_some_and(|name| name.starts_with(super::STAGING_PREFIX))
        })
        .collect()
}

#[derive(sqlx::FromRow, Debug, PartialEq)]
struct Indexed {
    id: Uuid,
    item_id: Uuid,
    path: String,
    fingerprint: String,
    file_revision: Option<String>,
    available: bool,
}

async fn indexed(state: &AppState, library: Uuid) -> Vec<Indexed> {
    sqlx::query_as("SELECT f.id,f.item_id,f.path,f.fingerprint,f.file_revision,f.available FROM media_files f JOIN items i ON i.id=f.item_id WHERE i.library_id=$1 ORDER BY f.path")
        .bind(library)
        .fetch_all(&state.db)
        .await
        .unwrap()
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and FFmpeg in an isolated schema"]
async fn titles_move_between_folders_keeping_identity_and_recover_from_interruptions() {
    dotenvy::dotenv().ok();
    let root = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("storage_balance_{}", Uuid::new_v4().simple());
    config.data_root = root.path().into();
    config.library_roots = Vec::new();
    let schema = config.schema.clone();
    let mut state = crate::connect(config, true).await.unwrap();
    state.licence = std::sync::Arc::new(licence::plus(&state.config.licence_directory()));
    let outcome = std::panic::AssertUnwindSafe(async {
        let first = root.path().join("one").join("movies");
        let second = root.path().join("two").join("movies");
        for folder in [&first, &second] {
            tokio::fs::create_dir_all(folder).await.unwrap();
        }
        let first = tokio::fs::canonicalize(&first).await.unwrap();
        let second = tokio::fs::canonicalize(&second).await.unwrap();
        let title = first.join("Film (2020)");
        tokio::fs::create_dir(&title).await.unwrap();
        movie(&state, &title.join("Film (2020).mkv")).await;
        tokio::fs::write(
            title.join("Film (2020).en.srt"),
            "1\n00:00:00,000 --> 00:00:00,100\nHello\n",
        )
        .await
        .unwrap();
        tokio::fs::write(title.join("movie.nfo"), "<movie><title>Film</title></movie>")
            .await
            .unwrap();
        let library = Uuid::new_v4();
        sqlx::query("INSERT INTO libraries(id,name) VALUES($1,'Films')")
            .bind(library)
            .execute(&state.db)
            .await
            .unwrap();
        for folder in [&first, &second] {
            sqlx::query("INSERT INTO library_folders(id,library_id,kind,path,section,root) VALUES($1,$2,'movie',$3,'movies/tv',$3)")
                .bind(Uuid::new_v4())
                .bind(library)
                .bind(folder.to_str().unwrap())
                .execute(&state.db)
                .await
                .unwrap();
        }
        jobs::scan_library(&state, library).await.unwrap();
        let before = indexed(&state, library).await;
        assert_eq!(before.len(), 1);

        let layout = Layout::load(&state)
            .await
            .unwrap()
            .with_units(&state, None)
            .await
            .unwrap();
        assert_eq!(layout.disks.len(), 1);
        assert!(layout.plan(super::Settings::load(&state.db).await.unwrap().goal(), super::Limits { bytes: u64::MAX, moves: 10 }).is_empty());
        let unit = layout
            .units
            .iter()
            .find(|unit| unit.name == "Film (2020)")
            .unwrap();
        let source = layout.folder(unit.folder);
        let destination = (0..layout.candidates.len())
            .map(|candidate| layout.folder(candidate))
            .find(|folder| folder.id != source.id)
            .unwrap();
        let request = Request {
            source,
            destination,
            name: &unit.name,
            estimate: unit.bytes,
        };
        let Outcome::Moved(bytes) = moves::perform(&state, request).await.unwrap() else {
            panic!("title was not moved");
        };
        assert!(bytes > unit.bytes);
        let moved = second.join("Film (2020)");
        assert!(!tokio::fs::try_exists(&title).await.unwrap());
        for name in ["Film (2020).mkv", "Film (2020).en.srt", "movie.nfo"] {
            assert!(tokio::fs::try_exists(moved.join(name)).await.unwrap());
        }
        assert!(leftovers(&first).is_empty() && leftovers(&second).is_empty());
        let after = indexed(&state, library).await;
        assert_eq!(after.len(), 1);
        assert_eq!((after[0].id, after[0].item_id), (before[0].id, before[0].item_id));
        assert_eq!(after[0].fingerprint, before[0].fingerprint);
        assert_eq!(after[0].path, moved.join("Film (2020).mkv").to_str().unwrap());
        assert_eq!(
            after[0].file_revision.as_deref(),
            Some(crate::media::file_revision::capture(Path::new(&after[0].path)).await.unwrap().revision.as_str())
        );
        let subtitle: String = sqlx::query_scalar("SELECT path FROM media_subtitles WHERE file_id=$1")
            .bind(after[0].id)
            .fetch_one(&state.db)
            .await
            .unwrap();
        assert!(Path::new(&subtitle).starts_with(&moved));
        jobs::scan_library(&state, library).await.unwrap();
        assert_eq!(indexed(&state, library).await, after);

        tokio::fs::create_dir(&title).await.unwrap();
        let layout = Layout::load(&state).await.unwrap().with_units(&state, None).await.unwrap();
        let unit = layout.units.iter().find(|unit| unit.name == "Film (2020)").unwrap();
        let source = layout.folder(unit.folder);
        let destination = (0..layout.candidates.len())
            .map(|candidate| layout.folder(candidate))
            .find(|folder| folder.id != source.id)
            .unwrap();
        let blocked = moves::perform(&state, Request { source, destination, name: &unit.name, estimate: unit.bytes }).await.unwrap();
        assert!(matches!(blocked, Outcome::Skipped));
        let code: Option<String> = sqlx::query_scalar("SELECT error_code FROM storage_moves ORDER BY created_at DESC LIMIT 1")
            .fetch_one(&state.db)
            .await
            .unwrap();
        assert_eq!(code.as_deref(), Some("destination_exists"));
        assert!(tokio::fs::try_exists(moved.join("Film (2020).mkv")).await.unwrap());
        tokio::fs::remove_dir(&title).await.unwrap();

        let interrupted = Uuid::new_v4();
        let trash = super::transfer::sibling(&moved, interrupted);
        copy_flat(&moved, &title);
        tokio::fs::create_dir(&trash).await.unwrap();
        tokio::fs::rename(&moved, trash.join("Film (2020)")).await.unwrap();
        let copying = Uuid::new_v4();
        let staging = super::transfer::sibling(&title, copying);
        tokio::fs::create_dir_all(staging.join("Other")).await.unwrap();
        for (id, source, destination, name, phase) in [
            (interrupted, &moved, &title, "Film (2020)", "publishing"),
            (copying, &moved, &first.join("Other"), "Other", "copying"),
        ] {
            sqlx::query("INSERT INTO storage_moves(id,library_id,source,destination,name,bytes,state) VALUES($1,$2,$3,$4,$5,0,$6)")
                .bind(id)
                .bind(library)
                .bind(source.to_str().unwrap())
                .bind(destination.to_str().unwrap())
                .bind(name)
                .bind(phase)
                .execute(&state.db)
                .await
                .unwrap();
        }
        moves::recover(&state).await.unwrap();
        assert!(tokio::fs::try_exists(moved.join("Film (2020).mkv")).await.unwrap());
        assert!(!tokio::fs::try_exists(&title).await.unwrap());
        assert!(leftovers(&first).is_empty() && leftovers(&second).is_empty());
        let states: Vec<(String, Option<String>)> = sqlx::query_as("SELECT state,error_code FROM storage_moves WHERE id=ANY($1)")
            .bind(vec![interrupted, copying])
            .fetch_all(&state.db)
            .await
            .unwrap();
        assert!(states.iter().all(|row| row == &("failed".to_owned(), Some("interrupted".to_owned()))));
        assert_eq!(indexed(&state, library).await, after);

        let windows: Vec<chrono::DateTime<chrono::Utc>> = sqlx::query_scalar("SELECT storage_balance_window(after,'Europe/Berlin',days,start_minute,240) FROM (VALUES ('2026-06-03 12:00Z'::timestamptz,'{1}'::smallint[],120),('2026-06-08 01:00Z',ARRAY[1]::smallint[],120),('2026-06-08 04:00Z',ARRAY[1]::smallint[],120),('2026-06-09 00:30Z',ARRAY[1]::smallint[],1380)) AS cases(after,days,start_minute)")
            .fetch_all(&state.db)
            .await
            .unwrap();
        let expected: Vec<chrono::DateTime<chrono::Utc>> = ["2026-06-08T00:00:00Z", "2026-06-08T00:00:00Z", "2026-06-15T00:00:00Z", "2026-06-08T21:00:00Z"]
            .iter()
            .map(|value| value.parse().unwrap())
            .collect();
        assert_eq!(windows, expected);

        sqlx::query("UPDATE storage_balance SET enabled=true,next_run_at=now()-interval '1 minute',duration_minutes=60")
            .execute(&state.db)
            .await
            .unwrap();
        super::tick(&state).await.unwrap();
        let settings = super::Settings::load(&state.db).await.unwrap();
        assert!(settings.active_run().is_some());
        assert!(settings.run_until.unwrap() > chrono::Utc::now());
        assert!(settings.next_run_at.is_some());
        loop {
            assert!(jobs::run_one(&state, jobs::Workload::Library).await.unwrap());
            let job: String = sqlx::query_scalar("SELECT state FROM jobs WHERE idempotency_key=$1")
                .bind(super::JOB_KEY)
                .fetch_one(&state.db)
                .await
                .unwrap();
            if job == "done" {
                break;
            }
        }
        let settings = super::Settings::load(&state.db).await.unwrap();
        assert_eq!(settings.run_outcome.as_deref(), Some("balanced"));
    })
    .catch_unwind()
    .await;
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    outcome.unwrap();
}
