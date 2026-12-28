pub(super) fn detail(reason: &str) -> Option<&'static str> {
    Some(match reason {
        "access_token_expired" => "Device sign-in expired. Connect again.",
        "account_in_use" => {
            "Downloads for this account are still running. Try again when they finish."
        }
        "account_not_found" => "This account no longer exists.",
        "account_session_required" => "Sign in with your account in a browser to do this.",
        "administrator_required" => "Only an administrator can do this.",
        "adult_account_required" => "Only adult accounts can manage protected libraries.",
        "ai_code_invalid" => "Paste the code shown after signing in.",
        "ai_code_not_expected" => "Sign-in moved on. Connect again if it does not finish.",
        "ai_key_invalid" => "Paste the complete API key.",
        "ai_key_rejected" => "The provider rejected this API key. Check it and try again.",
        "ai_provider_unavailable" => "This provider is not available on this server.",
        "ai_selection_unavailable" => {
            "This AI connection can't be used. Connect it again in Settings."
        }
        "ai_unreachable" => "The provider could not be reached. Try again.",
        "already_exists" => "This entry already exists.",
        "already_owned" => "This server already has this plan.",
        "ambiguous_subtitle_selection" => "Choose one subtitle track or file.",
        "ambiguous_track_selection" => "Choose one audio track or one subtitle track, not both.",
        "app_update_unavailable" => "No update is available for this app.",
        "approval_required" => "Confirm with your PIN or password to change settings.",
        "artwork_not_refreshable" => "Only artwork from a provider can be updated.",
        "artwork_poster_required" => "Add a poster before choosing a backdrop.",
        "artwork_refresh_changed" => "Artwork settings changed. Reload and try again.",
        "artwork_selection_changed" => {
            "Artwork changed while loading. Reopen its source and try again."
        }
        "artwork_storage_disallowed" => {
            "The provider does not permit saving this image. Choose another source."
        }
        "artwork_storage_unavailable" => {
            "Artwork storage is unavailable or full. Check the server's storage."
        }
        "artwork_too_large" => "The provider image exceeds the size limit. Choose another source.",
        "artwork_unavailable" => "This artwork is not available.",
        "assistant_busy" => "AI is busy. Try again in a few minutes.",
        "assistant_request_invalid" => "Select a shorter passage and try again.",
        "assistant_text_unavailable" => "This book's text can't be read.",
        "assistant_unavailable" => "AI is not set up. An administrator can connect it in Settings.",
        "automatic_authorization_expired" => {
            "The schedule owner or destination changed. Review the schedule before resuming."
        }
        "automatic_coverage_changed" => {
            "Episode availability changed. Search for the remaining episodes again."
        }
        "billing_rejected" => "Payments are unavailable right now. Try again later.",
        "blocked_artwork_destination" => {
            "The provider image address is blocked. Choose another source."
        }
        "book_page_unreadable" => "This page can't be read from the book file.",
        "book_provider_required" => {
            "Book search is turned off. Enable a book provider in Settings."
        }
        "book_text_unavailable" => "This book's text can't be read.",
        "cache_limit_below_usage" => {
            "The limit is below current cache usage. Increase it or wait for cached streams to expire."
        }
        "cache_settings_changed" => "Cache settings changed. Reload Settings before saving again.",
        "cache_storage_overlap" => "Move library and download folders outside data/cache.",
        "cache_storage_unavailable" => {
            "Playback storage is unavailable. Check the server's storage."
        }
        "collection_changed" => "The collection changed. Refresh it before saving.",
        "collection_entry_exists" => "This item is already in the collection.",
        "collection_entry_limit" => "Remove an entry before adding more; the limit is 10,000.",
        "collection_library_mismatch" => "Choose an item from this collection's library.",
        "collection_limit" => "Delete an unused collection before creating more; the limit is 250.",
        "collection_revision_required" => "Refresh the collection before loading more entries.",
        "conflicting_expected_catalog" => {
            "These numbers conflict with the catalog. Check the episode mapping."
        }
        "conflicting_television_match" => {
            "These episode numbers conflict with another match. Check the numbering."
        }
        "csrf_rejected" => "Session changed. Sign in again.",
        "destination_collision" => "A different file with the same name already exists.",
        "destination_exists" => "Another file already uses this name.",
        "device_required" => "Only paired TVs can receive playback.",
        "discover_unavailable" => "Title search is turned off. Enable TMDB in Settings.",
        "download_id_required" => "Choose a download.",
        "download_not_ready" => "This download changed. Refresh downloads before trying again.",
        "downloader_encryption_required" => "Remote news servers require TLS.",
        "downloader_password_required" => "Enter the news server password.",
        "downloader_unavailable" => "The downloader is not ready. Check Settings → Downloader.",
        "downloader_unconfigured" => "Set up the downloader in Settings first.",
        "duplicate_playlist_track" => "Each track can appear in a playlist only once.",
        "encoder_unavailable" => "Media preparation is unavailable. Check the server's encoder.",
        "encoder_version_mismatch" => {
            "The server and worker encoders differ. Update them together."
        }
        "entitlement_required" => "This needs Plus.",
        "episode_order_changed" => "The episode order changed. Refresh series and try again.",
        "episode_order_in_use" => "This order is in use. Select another order before deleting it.",
        "episode_order_limit" => {
            "This series already has 50 episode orders. Delete an unused order first."
        }
        "episode_required" => "Which episode is this?",
        "episode_unavailable" => {
            "This episode has no library file. Add its file and scan the library."
        }
        "expected_catalog_changed" => "The expected episodes changed. Reload them before saving.",
        "file_delete_failed" => {
            "The file could not be deleted. Check the server's folder permissions."
        }
        "file_outside_library" => {
            "This file is outside the library folders and can't be deleted here."
        }
        "file_playing" => "This file is playing. Stop playback and try again.",
        "file_required_for_track" => "Choose a file before choosing its tracks.",
        "google_push_account_invalid" => {
            "Google rejected this service account key. Create a new key and try again."
        }
        "google_push_app_invalid" => {
            "This file does not describe the app net.foxytail.media. Add it to the project first."
        }
        "google_push_project_mismatch" => "Both files must come from the same Google project.",
        "google_push_unavailable" => "Google could not be reached. Try again.",
        "https_required" => "Use an HTTPS address.",
        "import_destination_locked" => "This import has started. Retry using the same library.",
        "import_library_mismatch" => "Choose a library with a folder for this media type.",
        "import_library_required" => "Choose a managed library for this download.",
        "import_library_unavailable" => {
            "The target library is offline or full. Check the library folders."
        }
        "import_manifest_changed" => {
            "The download changed. Reinspect its files before approving the import."
        }
        "import_not_ready" => "This import is still being checked. Try again in a moment.",
        "import_reinspection_limit" => {
            "This download reached its review limit. Submit a new acquisition."
        }
        "import_reinspection_locked" => {
            "Copying has started or an import is running. Finish or retry the existing import."
        }
        "import_selection_invalid" => "Choose files that belong to this download.",
        "import_selection_locked" => "Copying has started. Retry the same files.",
        "import_storage_full" => "The library folder is full. Free up space or add another folder.",
        "indexer_capabilities_changed" => {
            "The indexer changed its page limit. Search for releases again."
        }
        "indexer_category_unsupported" => {
            "The indexer does not list this category. Select another indexer."
        }
        "indexer_disabled" => "The indexer is disabled. Enable it in Settings.",
        "indexer_pagination_stalled" => {
            "The indexer stopped returning new releases. Search again later."
        }
        "indexer_rate_limited" => "The indexer has reached its limit. Wait before trying again.",
        "indexer_required" => "Add an indexer in Settings.",
        "indexer_scope_unsupported" => {
            "This indexer cannot search the requested scope. Choose another indexer."
        }
        "indexer_search_unsupported" => {
            "The indexer cannot search this media type. Select another indexer."
        }
        "indexer_unavailable" => "The indexer did not respond. Test its connection in Settings.",
        "insufficient_space" => "There is not enough free space on the server.",
        "integration_in_use" => "Requests or downloads still use this service. Disable it instead.",
        "integration_unavailable" => "The download service is unavailable. Try again later.",
        "invalid_account" => "Check the account details.",
        "invalid_action" => "This action is not available for the download.",
        "invalid_appearance" => "This appearance could not be saved. Reset it and try again.",
        "invalid_artwork_image" => "Choose a JPEG, PNG or WebP image up to 16 MB.",
        "invalid_artwork_refresh" => "Choose an update interval of up to a year.",
        "invalid_artwork_variant" => "This artwork type is not available for the title.",
        "invalid_authorization_request" => {
            "This sign-in request is invalid or expired. Start the sign-in again."
        }
        "invalid_auto_request" => "Choose how many titles to request, from 1 to 20.",
        "invalid_avatar" => "Choose an image of at most 16 MB.",
        "invalid_cache_duration" => "Enter a cache duration of at most one day.",
        "invalid_cache_settings" => {
            "Enter a valid cache size, reserve, and retention between one minute and 30 days."
        }
        "invalid_capabilities" => {
            "The device described its playback support incompletely. Update the app."
        }
        "invalid_catalog_history" => "This version can no longer be restored. Reload the history.",
        "invalid_catalog_query" => "Use up to 200 characters without tabs or line breaks.",
        "invalid_channel" => "This purchase channel is not available here.",
        "invalid_client" => "This app is not allowed to sign in.",
        "invalid_collection_move" => "Choose a different position.",
        "invalid_collection_name" => "Use a name between 1 and 120 characters.",
        "invalid_collection_query" => "Shorten the search or refresh the list.",
        "invalid_cursor" => "This page is no longer valid. Refresh the list.",
        "invalid_device_code" => "Enter the code shown on the device.",
        "invalid_device_name" => "Enter a device name.",
        "invalid_device_settings" => "Check the device settings and try again.",
        "invalid_download_keep_free" => "Enter a value between 1 and 100,000 GB.",
        "invalid_downloader_configuration" => {
            "Check the news server address, port and connections."
        }
        "invalid_episode" => "Enter a season and an episode number.",
        "invalid_episode_order" => "Check the order name, episode numbers and selected episodes.",
        "invalid_expected_catalog" => "Check the expected episode numbers, titles and dates.",
        "invalid_franchise_query" => "Check the franchise filters.",
        "invalid_grant" => "This account can't use that library.",
        "invalid_host" => "Open Foxytail through its public address.",
        "invalid_home_layout" => "Reload the rows and try again.",
        "invalid_import_path" => "Choose a folder inside a library folder.",
        "invalid_indexer_nzb" => "The indexer returned an invalid NZB. Select another release.",
        "invalid_indexer_priority" => "The indexer list changed. Reload and try again.",
        "invalid_indexer_response" => {
            "The indexer returned an invalid response. Check its settings."
        }
        "invalid_integration" => "Check the name and API key.",
        "invalid_integration_url" => {
            "Enter a reachable address, for example http://192.168.1.10:8080."
        }
        "invalid_invitation_code" => "Device invitation is invalid. Ask for a new invitation.",
        "invalid_library" => "Enter a name and at least one folder.",
        "invalid_library_path" => "Choose a directory inside the configured data root.",
        "invalid_licence" => "Choose the licence file downloaded for this server.",
        "invalid_lyrics" => "Lyrics could not be read. Use a UTF-8 LRC or TXT file.",
        "invalid_media_duration" => "The file's duration is missing or exceeds the playback limit.",
        "invalid_metadata" => "Check the metadata fields and try again.",
        "invalid_metadata_field" => "This metadata field can't be changed.",
        "invalid_metadata_policy" => "Check the metadata settings and try again.",
        "invalid_movie_metadata" => "Check the edition and extra type.",
        "invalid_movie_position" => "Choose a chapter within this video.",
        "invalid_music_metadata" => "Check the music fields and enter a year from 1 to 9999.",
        "invalid_music_query" => "Check the music filters.",
        "invalid_music_queue" => "Choose at least one track to play.",
        "invalid_music_tracks" => "Choose tracks from the music library.",
        "invalid_name" => "Enter a name of at most 64 characters.",
        "invalid_naming_template" => "Fix the naming template before saving.",
        "invalid_nzb" => "Choose an NZB file with download segments and no DTD.",
        "invalid_offline_sync" => "Offline titles could not be synced. Try again.",
        "invalid_or_expired_code" => "The device code expired. Start pairing again.",
        "invalid_or_expired_invitation" => {
            "Invitation is unavailable or expired. Ask for a new invitation."
        }
        "invalid_order_entry" => "Reload this episode order before editing it.",
        "invalid_order_history" => {
            "This episode order version can no longer be restored. Reload the history."
        }
        "invalid_pairing_accounts" => "Choose 1–256 different accounts.",
        "invalid_pin" => "PIN is incorrect.",
        "invalid_playback_languages" => "Choose known languages.",
        "invalid_playlist" => "Enter a playlist name with 1–120 characters.",
        "invalid_playlist_query" => "Check the playlist filters.",
        "invalid_playlist_rules" => "Choose 1–16 valid playlist rules.",
        "invalid_preferences" => "Check the account settings and try again.",
        "invalid_preview_position" => "Choose a position within the video.",
        "invalid_progress" => "The playback position is outside the title.",
        "invalid_provider_artwork" => {
            "The provider image could not be read. Choose another source."
        }
        "invalid_provider_operation" => "This provider task is unknown or finished.",
        "invalid_provider_reference" => "Check the provider ID and language.",
        "invalid_provider_response" => {
            "The provider returned an invalid response. Try again later."
        }
        "invalid_push_subscription" => "This device could not register for notifications.",
        "invalid_query" => "Check the search terms and filters.",
        "invalid_queue" => "Check the queue entries and the repeat mode.",
        "invalid_queue_action" => "This queue action is not available.",
        "invalid_queue_position" => "Choose an entry in the queue.",
        "invalid_reason" => "Check the reason.",
        "invalid_receiver_name" => "This TV needs a name of up to 80 characters.",
        "invalid_receiver_playback" => "The playback report is incomplete.",
        "invalid_release_policy" => "Check the release size range and preferences.",
        "invalid_release_query" => "Check the release filters.",
        "invalid_remote_command" => "This command is not available for the receiver.",
        "invalid_request" => "Check the request and try again.",
        "invalid_request_episodes" => "Choose a season and enter its episode numbers.",
        "invalid_request_languages" => "Choose languages that this kind of title supports.",
        "invalid_request_policy_query" => "Use up to 200 characters to search profiles.",
        "invalid_request_quota" => "Enter a whole-number request limit from 0 to 10,000.",
        "invalid_request_resolution" => "Choose a resolution that this kind of title supports.",
        "invalid_request_scope" => "Choose seasons and episodes that belong to the title.",
        "invalid_resolution" => "Choose one of the listed resolutions.",
        "invalid_root" => "Choose an existing folder that the server can read.",
        "invalid_scan_schedule" => "Enter a scan interval from 5 to 43200 whole minutes.",
        "invalid_search_monitor" => {
            "Use an interval of 5 to 1,440 minutes and a start time within a year."
        }
        "invalid_segment_times" => {
            "The start has to be before the end, and both inside the episode."
        }
        "invalid_sign_in_provider" => "Check the sign-in provider settings.",
        "invalid_source_fingerprint" => "Reload this file and try again.",
        "invalid_start_position" => "Choose a start position within the title.",
        "invalid_storage_balance" => {
            "Check the balancing settings: choose at least one day and a 15-minute to 24-hour window."
        }
        "invalid_submission_payload" => {
            "The release could not be sent to the downloader. Choose another release."
        }
        "invalid_subtitle_offset" => "Use a subtitle delay between -600 and 600 seconds.",
        "invalid_telemetry" => "The playback report is incomplete. Update the app.",
        "invalid_television_match" => "Check the series and episode numbers.",
        "invalid_television_metadata" => "Check the season and episode numbers.",
        "invalid_title_state" => "Choose a known title state.",
        "invalid_track" => "Choose a track of this file.",
        "invalid_transition" => "The request can't change to this state now. Reload it.",
        "invalid_upload_chunk" => "Part of the file was rejected. Try the upload again.",
        "invalid_upload_size" => "This file is empty or larger than 2 TB.",
        "invalid_upload_target" => "Choose the title again.",
        "invalid_video_queue" => "Choose a series to play.",
        "invalid_video_queue_action" => "This queue action is not available.",
        "invalid_viewers" => "Choose viewers from this household.",
        "invalid_vpn_configuration" => "Check the VPN configuration file, token and country code.",
        "invalid_wanted_settings" => "Check the wanted list settings.",
        "last_library_folder" => "Keep at least one folder, or delete the library.",
        "library_directory_required" => "Choose an existing folder.",
        "library_directory_unwritable" => {
            "Foxytail cannot create folders there. Check the folder permissions."
        }
        "library_folder_required" => "Keep at least one folder, or choose the destination folder.",
        "library_folder_unavailable" => {
            "No library folder is available for this title. Check Settings → Libraries."
        }
        "library_in_use" => {
            "Downloads, imports or moves into this library are still running. Wait or cancel them."
        }
        "licence_other_installation" => "This licence file belongs to another server.",
        "local_metadata_only" => "This library uses local metadata only.",
        "lyrics_changed" => "The lyrics file changed. Refresh lyrics.",
        "media_file_required" => "Choose a media file.",
        "media_preparation_failed" => "Media preparation failed. Close playback and try again.",
        "media_preparing" => "The media is still being prepared. Try again in a moment.",
        "metadata_changed" => "Metadata changed while refreshing. Reload it and try again.",
        "mimorii_code_rejected" => "Mimorii rejected the code. Create a new code in Mimorii.",
        "mimorii_invalid_code" => "Paste the complete Mimorii code.",
        "mimorii_invalid_metrics" => "The monitoring report is incomplete.",
        "mimorii_invalid_url" => "Enter the Mimorii address as an HTTPS URL.",
        "mimorii_report_rejected" => "Mimorii rejected the report. Connect Mimorii again.",
        "mimorii_unreachable" => "Mimorii can't be reached. Try again later.",
        "monitor_authorization_required" => {
            "Use an adult administrator profile to schedule searches."
        }
        "movie_match_conflict" => {
            "This movie could not be linked. Refresh its metadata and try again."
        }
        "movie_timeline_mismatch" => {
            "This version has a different timeline. Play it from the beginning."
        }
        "music_metadata_changed" => "This entry changed. Reload it before saving.",
        "music_provider_required" => "Music search is turned off. Enable MusicBrainz in Settings.",
        "not_found" => "This item does not exist.",
        "nzb_required" => "Choose an NZB file.",
        "offline_protected" => "Protected titles can't be saved offline.",
        "offline_unavailable" => "Saving offline isn't available for this sign-in.",
        "operation_finished" => "This operation finished. Refresh requests to check the result.",
        "order_revision_required" => "Refresh the episode order before loading more episodes.",
        "origin_rejected" => "Open Foxytail through its public address.",
        "output_codec_unsupported" => "The device can't play any format the server can produce.",
        "output_limits_too_low" => "The device limits are too low to play this title.",
        "overlapping_storage_root" => {
            "Choose a folder separate from existing libraries and downloads."
        }
        "own_account" => "You can't delete your own account.",
        "own_administration" => "You can't remove your own administrator access.",
        "paired_device_required" => "Only a paired device can report its settings.",
        "pairing_account_blocked" => {
            "This account cannot approve devices. Ask an administrator to allow it."
        }
        "pairing_disabled" => "This server is not accepting new devices.",
        "pairing_policy_changed" => "Pairing settings changed. Refresh them before saving.",
        "payments_unavailable" => "Payments are unavailable right now. Try again later.",
        "pin_format" => "Use 4 to 12 digits.",
        "pin_required" => "Enter the PIN to continue as this account.",
        "playback_cache_cleanup" => "Playback storage is being cleared. Try again shortly.",
        "playback_cache_full" => "Playback storage is full. Stop unused playback and try again.",
        "playlist_changed" => "The playlist changed. Reload it before saving.",
        "playlist_kind_changed" => "Create another playlist to use a different type.",
        "protected_unlock_required" => "Unlock protected libraries first.",
        "provider_artwork_unavailable" => {
            "This provider has no artwork for that title. Choose another source."
        }
        "provider_artwork_unsupported" => {
            "This provider has no image gallery. Upload an image instead."
        }
        "provider_cache_unavailable" => {
            "Provider data is not available offline. Try again when the server is online."
        }
        "provider_configuration_changed" => "The integration changed. Try again.",
        "provider_contact_required" => {
            "Add a contact email for MusicBrainz in integration settings."
        }
        "provider_cooling_down" => "The provider is unavailable. Try again later.",
        "provider_credentials_rejected" => {
            "The provider rejected the API key. Update it in Metadata providers."
        }
        "provider_credentials_required" => "Enter the provider's API key in Settings.",
        "provider_disabled" => "This provider is turned off. Enable it in Settings.",
        "provider_entity_mismatch" => "Check the provider ID and media type.",
        "provider_entity_unavailable" => {
            "The provider could not find this ID. Check the ID and try again."
        }
        "provider_episode_unavailable" => {
            "The provider does not list this episode. Check the episode number."
        }
        "provider_fetch_unsupported" => "This provider can't fetch metadata by ID.",
        "provider_health_unsupported" => "This provider can't be tested.",
        "provider_rate_limited" => "The provider is busy. Wait before trying again.",
        "provider_scope_unavailable" => {
            "The provider does not list this scope. Choose another title or scope."
        }
        "provider_search_unsupported" => "This provider can't search for titles.",
        "provider_unavailable" => "The provider is unavailable. Try again later.",
        "queue_changed" => "Queue changed. Refresh it before trying again.",
        "rate_limit_unavailable" => "The server is busy. Try again in a moment.",
        "receiver_unavailable" => "That TV is no longer available. Choose another one.",
        "recommendation_empty" => "No titles found for that. Try asking differently.",
        "recommendation_failed" => "No answer. Try again.",
        "recommendation_invalid" => "Ask in fewer words.",
        "release_rejected" => "This release needs a password. Select another release.",
        "release_search_changed" => "The search changed. Search for releases again.",
        "release_search_expired" => "The search expired. Search for releases again.",
        "release_search_stale" => "The indexer changed. Search for releases again.",
        "request_acquisition_active" => {
            "A download is already active or awaiting reconciliation. Check Downloads."
        }
        "request_changed" => "The request changed. Refresh requests.",
        "request_episodes_changed" => {
            "This season already has a different episode list. Ask an administrator to review it."
        }
        "request_not_ready" => "Refresh requests to check their status.",
        "request_policy_changed" => "The request policy changed. Reload it before saving.",
        "request_quota_reached" => {
            "The request limit has been reached. Wait for it to reset or ask an administrator to change it."
        }
        "request_required" => "Choose a request.",
        "reserved_storage_root" => "Choose a library or download folder outside data/cache.",
        "scan_schedule_changed" => {
            "The scan schedule changed. Close and reopen it, then try again."
        }
        "search_monitor_changed" => "The schedule changed elsewhere. Choose which changes to keep.",
        "server_mismatch" => {
            "Server identity does not match. Verify its address and connect again."
        }
        "session_changed" => "Session changed. Sign in or reconnect again.",
        "session_locked" => "Enter the PIN to continue as this account.",
        "shared_device" => "This can't be done on a shared device. Use your own device.",
        "sign_in_required" => "Session expired. Sign in or reconnect.",
        "source_changed" => "The file changed. Reload its versions and try again.",
        "source_is_destination" => "Choose a different destination folder.",
        "speech_invalid" => "The recording could not be used. Try again.",
        "speech_unavailable" => {
            "Voice input is turned off. An administrator can turn it on in Settings."
        }
        "speech_unclear" => "Nothing was heard. Try again.",
        "stale_revision" => "Playback progress changed on another device.",
        "stale_sequence" => "A newer playback report already arrived.",
        "step_up_required" => "Confirm your sign-in again to do this.",
        "storage_balance_changed" => "Balancing settings changed. Reload them before saving.",
        "storage_balance_running" => "Balancing is already running.",
        "storage_unavailable" => {
            "Storage information is unavailable. Check that the library folders are online."
        }
        "submission_authorization_expired" => {
            "Submission access expired. Resume the request to try again."
        }
        "submission_expired" => "The queued submission expired. Resume the request to try again.",
        "submission_started" => "Submission has started. Refresh downloads to manage it.",
        "subtitle_renderer_unavailable" => "Choose a different subtitle file or track.",
        "transcoding_disabled" => "Enable a qualified encoder in server settings.",
        "try_again_later" => "Too many attempts. Try again in a minute.",
        "unauthorized_client" => "This app is not allowed to sign in this way.",
        "unavailable" => "This item is unavailable.",
        "unknown_offer" => "This offer is not available.",
        "unknown_storage_disk" => "This disk is no longer available. Choose another disk.",
        "unsupported_media" => "This file is not a playable video.",
        "unsupported_media_format" => {
            "This file format cannot be played. Replace it and scan the library."
        }
        "unsupported_request_kind" => "Release search does not support this kind of request.",
        "unsupported_upload" => "Choose a video file.",
        "upgrade_episodes_unknown" => {
            "The episodes to upgrade are not known yet. Refresh the series metadata."
        }
        "upgrade_source_missing" => "The files to upgrade are no longer in the library.",
        "upload_import_failed" => "The file could not be added to the library.",
        "upload_not_cancellable" => "This upload can no longer be cancelled.",
        "upload_not_cataloged" => "The file was copied but could not be added. Scan the library.",
        "upload_not_ready" => "This upload is not waiting for an episode number.",
        "upload_not_receiving" => "This upload already finished.",
        "upload_offset_mismatch" => "The upload position changed. Resume the upload.",
        "video_completion_unverified" => {
            "Progress could not confirm completion. Resume playback and try again."
        }
        "video_queue_blocked" => {
            "The next episode is unavailable. Add its file and scan the library."
        }
        "video_queue_changed" => "The episode queue changed. Resume it to take over playback.",
        "video_queue_limit" => "Choose a series with at most 10,000 unwatched episodes.",
        "video_queue_order_changed" => "The episode order changed. Play next to rebuild the queue.",
        "video_queue_session_changed" => "Playback changed. Resume the episode queue.",
        "video_queue_start" => "This is the first episode in the queue.",
        "viewers_required" => "Choose who is watching first.",
        "vpn_secret_required" => "Enter the VPN access token or configuration file.",
        "wanted_settings_changed" => "Wanted list settings changed. Reload them before saving.",
        "watchlist_limit" => "Remove a watchlist entry before adding more; the limit is 10,000.",
        "youtube_api_disabled" => "Enable the YouTube Data API v3 in Google Cloud, then try again.",
        "youtube_cache_unavailable" => "The server cache is unavailable. Try again.",
        "youtube_channel_required" => {
            "Create a YouTube channel for this Google account to use this."
        }
        "youtube_client_id_invalid" => {
            "Paste the complete client ID ending in .apps.googleusercontent.com."
        }
        "youtube_client_invalid" => "Google does not know this client ID. Check it and try again.",
        "youtube_client_restricted" => {
            "This Google project cannot sign in to YouTube. Check its audience settings."
        }
        "youtube_client_secret_invalid" => {
            "Google rejected this client secret. Copy it again from Google Cloud."
        }
        "youtube_client_type" => "Create the OAuth client as type “TVs and Limited Input devices”.",
        "youtube_forbidden" => "YouTube did not allow this.",
        "youtube_not_configured" => {
            "YouTube is not set up. An administrator can connect it in Settings."
        }
        "youtube_quota_exhausted" => {
            "YouTube's daily limit for this server is used up. Try again tomorrow."
        }
        "youtube_rejected" => "YouTube rejected this request.",
        "youtube_search_limit" => {
            "Today's YouTube searches are used up. Paste a link or browse your subscriptions."
        }
        "youtube_sign_in_denied" => "Sign-in was declined on Google. Try again.",
        "youtube_signed_out" => "Signed out of YouTube. Sign in again.",
        "youtube_unavailable" => "YouTube could not be reached. Try again.",
        _ => return None,
    })
}
