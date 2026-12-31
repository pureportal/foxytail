# Agent parity: foxytail

| Layer | Count |
|---|---|
| Task tools | 0 |
| Operations listed as tools | 25 |
| Operations reachable through the catalog | 187 |
| View operations | 0 |
| Excluded operations | 115 |
| Operations in total | 327 |

## Excluded

| Operation | Reason |
|---|---|
| `create_access_token` | Only the account owner creates tokens, in settings |
| `create_account` | Accounts are created by a person in the app |
| `delete_account` | Accounts are removed by a person in the app |
| `update_account` | Account roles are changed by a person in the app |
| `update_account_avatar` | Pictures are uploaded from the user's device |
| `delete_account_avatar` | Account pictures are managed by a person in the app |
| `delete_account_pin` | PINs are managed by a person in the app |
| `decide_app_authorization` | Pairing needs the person at the device |
| `review_app_authorization` | Pairing needs the person at the device |
| `update_artwork_selection` | Choosing artwork means looking at the images in the artwork editor |
| `upload_artwork` | Images are uploaded from the user's device |
| `update_my_avatar` | Pictures are uploaded from the user's device |
| `ask_about_book` | Runs the server's own assistant; agents read the text with get_book_text |
| `get_book_answer` | Runs the server's own assistant; agents read the text with get_book_text |
| `list_connected_apps` | The account owner reviews connected apps in settings |
| `list_connected_app_audit_records` | The account owner reviews agent activity in settings |
| `create_device_invitation` | Pairing needs the person at the device |
| `claim_device_invitation` | Pairing needs the person at the device |
| `get_device_invitation` | Pairing needs the person at the device |
| `cancel_device_invitation` | Pairing needs the person at the device |
| `approve_device_pairing` | Pairing needs the person at the device |
| `cancel_device_pairing` | Pairing needs the person at the device |
| `get_device_pairing` | Pairing needs the person at the device |
| `get_current_device_settings` | Changes the caller's own device session |
| `report_device_settings` | Changes the caller's own device session |
| `list_disks` | Server settings take the administrator's PIN or password |
| `list_disk_folders` | Server settings take the administrator's PIN or password |
| `create_integration` | Integrations take service credentials |
| `delete_integration` | Server settings take the administrator's PIN or password |
| `update_integration` | Integrations take service credentials |
| `set_integration_enabled` | Server settings take the administrator's PIN or password |
| `fetch_provider_metadata` | Previews a provider's metadata in the match editor; agents match titles directly |
| `create_library` | Server settings take the administrator's PIN or password |
| `delete_library` | Server settings take the administrator's PIN or password |
| `update_library` | Server settings take the administrator's PIN or password |
| `add_library_folder` | Server settings take the administrator's PIN or password |
| `delete_library_folder` | Server settings take the administrator's PIN or password |
| `import_library_catalog` | Imports a catalogue file exported from another media server |
| `update_metadata_policy` | Server settings take the administrator's PIN or password |
| `update_scan_schedule` | Server settings take the administrator's PIN or password |
| `import_licence` | Licence files come from the user's account download |
| `list_metadata_credits` | Attribution shown in the app's about page |
| `resolve_movie_playback` | Returns streams for the caller's player |
| `list_music_queue_tracks` | Streams and sessions are for the caller's own player |
| `get_music_queue` | Streams and sessions are for the caller's own player |
| `set_music_queue` | Streams and sessions are for the caller's own player |
| `navigate_music_queue` | Streams and sessions are for the caller's own player |
| `update_naming_scheme` | Server settings take the administrator's PIN or password |
| `create_offline_download` | Offline copies live on the user's device |
| `sync_offline_downloads` | Offline copies live on the user's device |
| `delete_offline_download` | Offline copies live on the user's device |
| `complete_offline_download` | Offline copies live on the user's device |
| `create_plan_checkout` | Purchases happen in the app |
| `get_plan_checkout` | Purchases happen in the app |
| `restore_plan` | Purchases happen in the app |
| `create_play_purchase` | Purchases happen in the app |
| `plan_playback` | Streams and sessions are for the caller's own player |
| `start_playback_session` | Streams and sessions are for the caller's own player |
| `stop_playback_session` | Streams and sessions are for the caller's own player |
| `report_playback_progress` | Streams and sessions are for the caller's own player |
| `renew_playback_session` | Streams and sessions are for the caller's own player |
| `update_request_policy` | Server settings take the administrator's PIN or password |
| `lock_protected_content` | Changes the caller's own device session |
| `unlock_protected_content` | Unlocking takes the person's PIN |
| `get_push_options` | Called by the device that registers itself |
| `register_push_subscription` | Called by the device that registers itself |
| `delete_push_subscription` | Called by the device that registers itself |
| `ask_for_recommendations` | Runs the server's own assistant; agents pick from search_library |
| `get_recommendations` | Runs the server's own assistant; agents pick from search_library |
| `receive_remote_commands` | Called by the playing device itself |
| `report_remote_playback` | Called by the playing device itself |
| `count_removed_titles` | Server settings take the administrator's PIN or password |
| `purge_removed_titles` | Server settings take the administrator's PIN or password |
| `lock_session` | Changes the caller's own device session |
| `resume_session` | Changes the caller's own device session |
| `list_session_viewers` | Changes the caller's own device session |
| `choose_session_viewers` | Changes the caller's own device session |
| `approve_settings` | Settings access takes the person's password or PIN |
| `update_download_space` | Server settings take the administrator's PIN or password |
| `update_downloader_settings` | Server settings take the administrator's PIN or password |
| `update_google_push_setup` | The setup takes Google credentials |
| `delete_google_push_setup` | The setup takes Google credentials |
| `update_indexer_priority` | Server settings take the administrator's PIN or password |
| `connect_mimorii` | Enrolment takes a code from Mimorii |
| `disconnect_mimorii` | Server settings take the administrator's PIN or password |
| `update_mimorii_reporting` | Server settings take the administrator's PIN or password |
| `update_pairing_policy` | Sign-in rules are changed by a person in the app |
| `update_playback_cache` | Server settings take the administrator's PIN or password |
| `set_protected_pin` | PINs are managed by a person in the app |
| `update_speech_settings` | Server settings take the administrator's PIN or password |
| `update_storage_balance` | Server settings take the administrator's PIN or password |
| `update_wanted_settings` | Server settings take the administrator's PIN or password |
| `update_youtube_setup` | YouTube setup takes Google API credentials |
| `delete_youtube_setup` | YouTube setup takes Google API credentials |
| `sign_out_youtube` | Signing in to YouTube takes the person's Google account |
| `list_sign_in_providers` | Sign-in settings are changed by a person in the app |
| `save_sign_in_provider` | Sign-in settings are changed by a person in the app |
| `delete_sign_in_provider` | Sign-in settings are changed by a person in the app |
| `warm_up_speech` | Prepares the voice search model for the app |
| `start_storage_balance` | Server settings take the administrator's PIN or password |
| `stop_storage_balance` | Server settings take the administrator's PIN or password |
| `list_uploads` | Uploads send files from the user's device |
| `create_upload` | Uploads send files from the user's device |
| `get_upload` | Uploads send files from the user's device |
| `cancel_upload` | Uploads send files from the user's device |
| `set_upload_episode` | Uploads send files from the user's device |
| `attach_video_queue` | Streams and sessions are for the caller's own player |
| `claim_video_queue` | Streams and sessions are for the caller's own player |
| `get_video_queue` | Streams and sessions are for the caller's own player |
| `set_video_queue` | Streams and sessions are for the caller's own player |
| `navigate_video_queue` | Streams and sessions are for the caller's own player |
| `start_youtube_sign_in` | Signing in to YouTube takes the person's Google account |
| `cancel_youtube_sign_in` | Signing in to YouTube takes the person's Google account |
| `poll_youtube_sign_in` | Signing in to YouTube takes the person's Google account |
| `save_youtube_progress` | Players report progress while a video plays |

## Not used by any UI

- `create_account`
- `delete_account`
- `update_account`
- `update_account_avatar`
- `delete_account_avatar`
- `delete_account_pin`
- `get_release_submission`
- `cancel_release_submission`
- `get_album`
- `list_album_tracks`
- `decide_app_authorization`
- `review_app_authorization`
- `get_artist`
- `refresh_all_artwork`
- `get_artwork_candidates`
- `choose_artwork`
- `delete_artwork`
- `refresh_artwork`
- `get_artwork_selection`
- `update_artwork_selection`
- `upload_artwork`
- `list_auto_request_rules`
- `save_auto_request_rule`
- `get_my_avatar`
- `update_my_avatar`
- `delete_my_avatar`
- `list_book_series`
- `get_book`
- `update_book_progress`
- `delete_book_progress`
- `ask_about_book`
- `get_book_answer`
- `get_book_text`
- `create_collection`
- `search_collection_choices`
- `delete_collection`
- `update_collection`
- `list_collection_entries`
- `change_collection_entries`
- `dismiss_continue_watching`
- `create_device_invitation`
- `claim_device_invitation`
- `get_device_invitation`
- `cancel_device_invitation`
- `approve_device_pairing`
- `cancel_device_pairing`
- `get_device_pairing`
- `get_current_device_settings`
- `report_device_settings`
- `sign_out_device`
- `update_device`
- `get_device_settings`
- `update_device_settings`
- `list_disks`
- `list_disk_folders`
- `reconnect_download_client`
- `control_download`
- `get_import_review`
- `get_episode_order`
- `delete_episode_order`
- `update_episode_order`
- `list_episode_order_history`
- `restore_episode_order`
- `mark_episode_watched`
- `discover_titles`
- `list_followed_series`
- `follow_series`
- `unfollow_series`
- `list_franchises`
- `get_franchise`
- `update_franchise_auto_request`
- `list_genres`
- `list_imports`
- `create_import`
- `retry_import`
- `list_integrations`
- `create_integration`
- `delete_integration`
- `update_integration`
- `check_indexer_capabilities`
- `set_integration_enabled`
- `fetch_provider_metadata`
- `test_integration`
- `get_item`
- `update_item`
- `add_favorite`
- `remove_favorite`
- `choose_item_languages`
- `match_movie`
- `match_series`
- `get_item_metadata`
- `list_metadata_history`
- `delete_metadata_override`
- `refresh_metadata`
- `restore_metadata`
- `get_item_tracks`
- `mark_watched`
- `get_job`
- `cancel_job`
- `create_library`
- `delete_library`
- `update_library`
- `add_library_folder`
- `delete_library_folder`
- `import_library_catalog`
- `get_metadata_policy`
- `update_metadata_policy`
- `scan_library`
- `get_scan_schedule`
- `update_scan_schedule`
- `import_licence`
- `update_me`
- `correct_segments`
- `detect_segments`
- `list_metadata_providers`
- `list_metadata_credits`
- `list_movie_reviews`
- `get_movie`
- `select_movie_edition`
- `delete_movie_files`
- `delete_movie_file`
- `get_movie_languages`
- `forget_movie_languages`
- `get_movie_metadata_links`
- `update_movie_metadata_links`
- `reset_movie_metadata_links`
- `resolve_movie_playback`
- `update_movie_state`
- `list_movie_versions`
- `get_music_metadata`
- `update_music_metadata`
- `list_music_metadata_history`
- `restore_music_metadata`
- `list_music_queue_tracks`
- `set_music_queue`
- `navigate_music_queue`
- `update_naming_scheme`
- `preview_naming_scheme`
- `mark_notifications_read`
- `create_offline_download`
- `sync_offline_downloads`
- `delete_offline_download`
- `complete_offline_download`
- `list_pairing_events`
- `search_people`
- `get_person`
- `get_person_details`
- `create_plan_checkout`
- `get_plan_checkout`
- `refresh_plan`
- `restore_plan`
- `create_play_purchase`
- `plan_playback`
- `start_playback_session`
- `stop_playback_session`
- `report_playback_progress`
- `renew_playback_session`
- `create_playlist`
- `get_playlist`
- `delete_playlist`
- `update_playlist`
- `list_plays`
- `list_profiles`
- `get_request_policy`
- `update_request_policy`
- `lock_protected_content`
- `unlock_protected_content`
- `get_push_options`
- `register_push_subscription`
- `delete_push_subscription`
- `ask_for_recommendations`
- `get_recommendations`
- `list_playback_devices`
- `receive_remote_commands`
- `report_remote_playback`
- `control_playback`
- `count_removed_titles`
- `purge_removed_titles`
- `request_title`
- `get_request`
- `approve_request`
- `cancel_request`
- `download_release`
- `find_more_releases`
- `find_releases`
- `reject_request`
- `list_release_searches`
- `list_releases`
- `retry_request`
- `get_search_monitor`
- `update_search_monitor`
- `list_series_reviews`
- `get_series`
- `list_episodes`
- `get_expected_episodes`
- `update_expected_episodes`
- `list_expected_episode_history`
- `get_series_languages`
- `forget_series_languages`
- `get_next_episode`
- `select_episode_order`
- `search_order_members`
- `list_episode_orders`
- `create_episode_order`
- `restore_expected_episodes`
- `mark_season_watched`
- `update_series_state`
- `lock_session`
- `resume_session`
- `list_session_viewers`
- `choose_session_viewers`
- `approve_settings`
- `update_appearance`
- `get_artwork_refresh`
- `update_artwork_refresh`
- `update_download_space`
- `update_downloader_settings`
- `get_google_push_setup`
- `update_google_push_setup`
- `delete_google_push_setup`
- `update_home_layout`
- `update_indexer_priority`
- `get_mimorii_connection`
- `connect_mimorii`
- `disconnect_mimorii`
- `update_mimorii_reporting`
- `get_naming_settings`
- `get_notification_choices`
- `update_notification_choices`
- `get_pairing_policy`
- `update_pairing_policy`
- `get_playback_cache`
- `update_playback_cache`
- `get_playback_languages`
- `update_playback_languages`
- `set_protected_pin`
- `update_speech_settings`
- `get_storage_balance`
- `update_storage_balance`
- `get_wanted_settings`
- `update_wanted_settings`
- `get_youtube_setup`
- `update_youtube_setup`
- `delete_youtube_setup`
- `get_youtube_account`
- `sign_out_youtube`
- `list_sign_in_providers`
- `save_sign_in_provider`
- `delete_sign_in_provider`
- `warm_up_speech`
- `preview_storage_balance`
- `start_storage_balance`
- `stop_storage_balance`
- `get_active_streams`
- `get_title_details`
- `find_titles`
- `list_upcoming_episodes`
- `create_upload`
- `get_upload`
- `cancel_upload`
- `set_upload_episode`
- `attach_video_queue`
- `claim_video_queue`
- `set_video_queue`
- `navigate_video_queue`
- `save_watchlist_entry`
- `redeliver_webhook_delivery`
- `delete_webhook_subscription`
- `list_webhook_deliveries`
- `list_worker_jobs`
- `get_youtube_channel`
- `get_youtube_channel_playlists`
- `update_youtube_subscription`
- `get_youtube_channel_videos`
- `get_youtube_playlist`
- `start_youtube_sign_in`
- `cancel_youtube_sign_in`
- `poll_youtube_sign_in`
- `list_youtube_subscriptions`
- `list_youtube_feed`
- `list_youtube_history`
- `get_youtube_home`
- `get_youtube_library`
- `find_youtube_videos`
- `get_youtube_video`
- `save_youtube_progress`
- `delete_youtube_progress`
- `rate_youtube_video`
