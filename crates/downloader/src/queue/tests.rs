use super::*;
use crate::{config::NewsServer, network::Network};

fn config(directory: &Path) -> Config {
    Config {
        data_directory: directory.into(),
        archive_key: "a".repeat(32),
        server: NewsServer {
            host: "127.0.0.1".into(),
            port: 119,
            username: "fixture".into(),
            password: "test-password".into(),
            connections: 1,
            tls: false,
        },
        network: Network::Direct,
        max_file_bytes: 2_000_000,
        max_unpacked_bytes: 10_000_000,
        archive_tool: "7zz".into(),
        par2_tool: "par2".into(),
        keep_free: 20_000_000_000,
        disk_space: |_| {
            Ok(DiskSpace {
                available: u64::MAX,
                total: u64::MAX,
            })
        },
    }
}

const NZB: &str = "<?xml version='1.0'?><nzb xmlns='http://www.newzbin.com/DTD/2003/nzb'><file subject='payload.bin'><groups><group>alt.binaries.test</group></groups><segments><segment bytes='1000' number='1'>part1@fixture.invalid</segment></segments></file></nzb>";

#[tokio::test]
async fn requested_downloads_start_before_and_preempt_automatic_ones() {
    let directory = tempfile::tempdir().unwrap();
    let store = Store::open(config(directory.path())).await.unwrap();
    let automatic = store
        .submit(NZB, None, String::new(), None, Priority::Low)
        .await
        .unwrap();
    let requested = store
        .submit(NZB, None, String::new(), None, Priority::Normal)
        .await
        .unwrap();
    let Next::Job(first) = store.next().await.unwrap() else {
        panic!("a queued download must start");
    };
    assert_eq!(first.id, requested);
    {
        let state = store.state.lock().await;
        assert!(!store.outranked(&state, &state.jobs[&requested]));
    }
    let mut state = store.state.lock().await;
    state.jobs.get_mut(&requested).unwrap().status = "Queued".into();
    state.jobs.get_mut(&automatic).unwrap().status = "Downloading".into();
    assert!(store.outranked(&state, &state.jobs[&automatic]));
}
