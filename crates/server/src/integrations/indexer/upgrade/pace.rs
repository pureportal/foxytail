use super::super::quality::FileCondition;
use crate::error::ApiResult;
use std::time::Duration;
use uuid::Uuid;

pub(super) const RUN_INTERVAL: Duration = Duration::from_secs(3600);
pub(super) const MOST_CHECKS_PER_RUN: i64 = 20;
const MOST_OPEN_CHECKS: i64 = 40;
const BACKLOG_HOURS: i64 = 24;
const LONGEST_WAIT_DAYS: i64 = 180;
const RETRY_DAYS: i32 = 1;

pub(super) fn base_days(condition: FileCondition) -> i32 {
    match condition {
        FileCondition::Poor => 3,
        FileCondition::Fair => 14,
        FileCondition::Good => 45,
    }
}

pub(super) struct Schedule {
    pub wait_days: i32,
    pub misses: i32,
    pub base_days: i32,
}

impl Schedule {
    pub(super) fn after(previous: Option<(i32, i32)>, started: Option<i32>) -> Self {
        let (misses, known_base) = previous.unwrap_or((0, base_days(FileCondition::Fair)));
        match started {
            Some(base) => Self {
                wait_days: wait_days(base, misses),
                misses: misses + 1,
                base_days: base,
            },
            None => Self {
                wait_days: RETRY_DAYS,
                misses,
                base_days: known_base,
            },
        }
    }
}

fn wait_days(base: i32, misses: i32) -> i32 {
    let doubled = i64::from(base) << misses.clamp(0, 8);
    doubled.min(LONGEST_WAIT_DAYS) as i32
}

pub(super) fn budget(due: i64, open: i64) -> i64 {
    let spread = (due + BACKLOG_HOURS - 1) / BACKLOG_HOURS;
    spread
        .min(MOST_CHECKS_PER_RUN)
        .min(MOST_OPEN_CHECKS - open)
        .max(0)
}

pub(super) fn split(budget: i64, movies: i64, seasons: i64) -> (usize, usize) {
    let due = movies + seasons;
    if due == 0 {
        return (0, 0);
    }
    let for_movies = ((budget * movies + due - 1) / due).min(movies);
    let for_seasons = (budget - for_movies).min(seasons);
    let for_movies = (budget - for_seasons).min(movies);
    (for_movies as usize, for_seasons as usize)
}

pub(super) async fn open_checks(connection: &mut sqlx::PgConnection) -> ApiResult<i64> {
    Ok(sqlx::query_scalar("SELECT count(*) FROM requests WHERE upgrade AND status IN ('monitoring','needs_attention','awaiting_approval')")
        .fetch_one(connection)
        .await?)
}

pub(super) async fn upgraded(connection: &mut sqlx::PgConnection, request: Uuid) -> ApiResult<()> {
    sqlx::query("UPDATE movie_upgrade_checks SET misses=0,next_check_at=now()+make_interval(days=>base_days) WHERE request_id=$1")
        .bind(request)
        .execute(&mut *connection)
        .await?;
    sqlx::query("UPDATE season_upgrade_checks SET misses=0,next_check_at=now()+make_interval(days=>base_days) WHERE request_id=$1")
        .bind(request)
        .execute(connection)
        .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn poor_files_come_back_sooner_and_every_miss_doubles_the_wait() {
        assert!(base_days(FileCondition::Poor) < base_days(FileCondition::Fair));
        assert!(base_days(FileCondition::Fair) < base_days(FileCondition::Good));
        assert_eq!(wait_days(3, 0), 3);
        assert_eq!(wait_days(3, 2), 12);
        assert_eq!(wait_days(45, 1), 90);
        assert_eq!(wait_days(45, 30), 180);
    }

    #[test]
    fn a_failed_start_retries_tomorrow_without_counting_a_miss() {
        let started = Schedule::after(Some((2, 14)), Some(3));
        assert_eq!(
            (started.wait_days, started.misses, started.base_days),
            (12, 3, 3)
        );
        let failed = Schedule::after(Some((2, 14)), None);
        assert_eq!(
            (failed.wait_days, failed.misses, failed.base_days),
            (1, 2, 14)
        );
        let first = Schedule::after(None, Some(45));
        assert_eq!((first.wait_days, first.misses), (45, 1));
    }

    #[test]
    fn the_budget_follows_the_backlog_and_open_checks() {
        assert_eq!(budget(0, 0), 0);
        assert_eq!(budget(5, 0), 1);
        assert_eq!(budget(240, 0), 10);
        assert_eq!(budget(5000, 0), MOST_CHECKS_PER_RUN);
        assert_eq!(budget(5000, 35), 5);
        assert_eq!(budget(5000, 60), 0);
    }

    #[test]
    fn the_budget_is_shared_by_how_much_is_due() {
        assert_eq!(split(20, 3000, 1000), (15, 5));
        assert_eq!(split(20, 2, 5000), (1, 19));
        assert_eq!(split(20, 5000, 0), (20, 0));
        assert_eq!(split(1, 1, 1), (1, 0));
        assert_eq!(split(0, 10, 10), (0, 0));
    }
}
