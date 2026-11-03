CREATE INDEX tv_playback_queues_series ON tv_playback_queues(series_id);
CREATE INDEX tv_playback_queues_order ON tv_playback_queues(order_id) WHERE order_id IS NOT NULL;
CREATE INDEX tv_playback_queues_owner ON tv_playback_queues(owner_session) WHERE owner_session IS NOT NULL;
CREATE INDEX tv_playback_queues_session ON tv_playback_queues(playback_session) WHERE playback_session IS NOT NULL;
CREATE INDEX tv_playback_queues_item ON tv_playback_queues(item_id) WHERE item_id IS NOT NULL;
CREATE INDEX tv_playback_queue_entries_episode ON tv_playback_queue_entries(episode_id);
