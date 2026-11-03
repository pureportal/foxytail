use media_server::{
    AppState,
    jobs::{self, Workload},
};

pub async fn run_next(state: &AppState) -> anyhow::Result<bool> {
    jobs::run_one(state, Workload::Recovery).await?;
    for workload in Workload::ALL {
        if matches!(workload, Workload::Playback | Workload::Recovery) {
            continue;
        }
        if jobs::run_one(state, workload).await? {
            jobs::run_one(state, Workload::Recovery).await?;
            return Ok(true);
        }
    }
    Ok(false)
}
