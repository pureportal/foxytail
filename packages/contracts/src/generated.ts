export interface paths {
  "/access-tokens": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["create_access_token"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/accounts": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_accounts"];
    put?: never;
    post: operations["create_account"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/accounts/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    delete: operations["delete_account"];
    options?: never;
    head?: never;
    patch: operations["update_account"];
    trace?: never;
  };
  "/accounts/{id}/avatar": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["update_account_avatar"];
    post?: never;
    delete: operations["delete_account_avatar"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/accounts/{id}/pin": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    delete: operations["delete_account_pin"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/acquisitions/{id}/submission": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_release_submission"];
    put?: never;
    post?: never;
    delete: operations["cancel_release_submission"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/albums": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_albums"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/albums/facets": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_music_facets"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/albums/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_album"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/albums/{id}/tracks": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_album_tracks"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/app-authorizations/decide": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["decide_app_authorization"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/app-authorizations/review": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["review_app_authorization"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/artists": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_artists"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/artists/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_artist"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/artworks/refresh-all": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["refresh_all_artwork"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/artworks/{id}/candidates": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_artwork_candidates"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/artworks/{id}/choose": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["choose_artwork"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/artworks/{id}/images/{variant}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    delete: operations["delete_artwork"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/artworks/{id}/refresh": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["refresh_artwork"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/artworks/{id}/selection": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_artwork_selection"];
    put: operations["update_artwork_selection"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/artworks/{id}/upload": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["upload_artwork"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/auto-request-rules": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_auto_request_rules"];
    put?: never;
    post: operations["save_auto_request_rule"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/avatars/me": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_my_avatar"];
    put: operations["update_my_avatar"];
    post?: never;
    delete: operations["delete_my_avatar"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/book-series": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_book_series"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/books": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_books"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/books/facets": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_book_facets"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/books/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_book"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/books/{id}/progress": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["update_book_progress"];
    post?: never;
    delete: operations["delete_book_progress"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/books/{id}/questions": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["ask_about_book"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/books/{id}/questions/{questionId}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_book_answer"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/books/{id}/text": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_book_text"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/collections": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_collections"];
    put?: never;
    post: operations["create_collection"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/collections/choices": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["search_collection_choices"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/collections/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    delete: operations["delete_collection"];
    options?: never;
    head?: never;
    patch: operations["update_collection"];
    trace?: never;
  };
  "/collections/{id}/entries": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_collection_entries"];
    put?: never;
    post: operations["change_collection_entries"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/connected-apps": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_connected_apps"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/connected-apps/{id}/audit-records": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_connected_app_audit_records"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/continue-watching-items": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_continue_watching"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/continue-watching-items/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    delete: operations["dismiss_continue_watching"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/device-invitations": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["create_device_invitation"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/device-invitations/claim": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["claim_device_invitation"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/device-invitations/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_device_invitation"];
    put?: never;
    post?: never;
    delete: operations["cancel_device_invitation"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/device-pairings/approve": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["approve_device_pairing"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/device-pairings/cancel": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["cancel_device_pairing"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/device-pairings/challenge": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_device_pairing"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/device-settings/current": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_current_device_settings"];
    put: operations["report_device_settings"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/devices": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_devices"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/devices/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    delete: operations["sign_out_device"];
    options?: never;
    head?: never;
    patch: operations["update_device"];
    trace?: never;
  };
  "/devices/{id}/settings": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_device_settings"];
    put: operations["update_device_settings"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/disks": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_disks"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/disks/folders": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_disk_folders"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/download-clients/reconnect": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["reconnect_download_client"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/downloads": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_download_queue"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/downloads/control": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["control_download"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/downloads/{downloadId}/import-review": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_import_review"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/episode-orders/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_episode_order"];
    put?: never;
    post?: never;
    delete: operations["delete_episode_order"];
    options?: never;
    head?: never;
    patch: operations["update_episode_order"];
    trace?: never;
  };
  "/episode-orders/{id}/history": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_episode_order_history"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/episode-orders/{id}/restore": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["restore_episode_order"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/episodes/{id}/watched": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["mark_episode_watched"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/event-types": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_event_types"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/featured-titles": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["discover_titles"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/followed-series": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_followed_series"];
    put?: never;
    post: operations["follow_series"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/followed-series/{tmdbId}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    delete: operations["unfollow_series"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/franchises": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_franchises"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/franchises/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_franchise"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/franchises/{id}/auto-request": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["update_franchise_auto_request"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/genres": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_genres"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/imports": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_imports"];
    put?: never;
    post: operations["create_import"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/imports/{id}/retry": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["retry_import"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/integrations": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_integrations"];
    put?: never;
    post: operations["create_integration"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/integrations/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    delete: operations["delete_integration"];
    options?: never;
    head?: never;
    patch: operations["update_integration"];
    trace?: never;
  };
  "/integrations/{id}/check-capabilities": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["check_indexer_capabilities"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/integrations/{id}/enabled": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["set_integration_enabled"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/integrations/{id}/fetch-metadata": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["fetch_provider_metadata"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/integrations/{id}/test": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["test_integration"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/items": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["search_library"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/items/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_item"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch: operations["update_item"];
    trace?: never;
  };
  "/items/{id}/favorite": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["add_favorite"];
    post?: never;
    delete: operations["remove_favorite"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/items/{id}/languages": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["choose_item_languages"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/items/{id}/match-movie": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["match_movie"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/items/{id}/match-series": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["match_series"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/items/{id}/metadata": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_item_metadata"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/items/{id}/metadata-history": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_metadata_history"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/items/{id}/metadata-overrides/{field}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    delete: operations["delete_metadata_override"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/items/{id}/refresh-metadata": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["refresh_metadata"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/items/{id}/restore-metadata": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["restore_metadata"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/items/{id}/tracks": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_item_tracks"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/items/{id}/watched": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["mark_watched"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/jobs/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_job"];
    put?: never;
    post?: never;
    delete: operations["cancel_job"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/libraries": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_libraries"];
    put?: never;
    post: operations["create_library"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/libraries/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    delete: operations["delete_library"];
    options?: never;
    head?: never;
    patch: operations["update_library"];
    trace?: never;
  };
  "/libraries/{id}/folders": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["add_library_folder"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/libraries/{id}/folders/{folderId}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    delete: operations["delete_library_folder"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/libraries/{id}/import": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["import_library_catalog"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/libraries/{id}/metadata-policy": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_metadata_policy"];
    put: operations["update_metadata_policy"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/libraries/{id}/scan": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["scan_library"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/libraries/{id}/scan-schedule": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_scan_schedule"];
    put: operations["update_scan_schedule"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/licences/import": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["import_licence"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/me": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_me"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch: operations["update_me"];
    trace?: never;
  };
  "/media-files/{id}/segments": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["correct_segments"];
    post?: never;
    delete: operations["detect_segments"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/metadata-providers": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_metadata_providers"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/metadata-providers/credits": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_metadata_credits"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/movies": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_movies"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/movies/facets": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_movie_facets"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/movies/reviews": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_movie_reviews"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/movies/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_movie"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/movies/{id}/edition": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["select_movie_edition"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/movies/{id}/files": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    delete: operations["delete_movie_files"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/movies/{id}/files/{fileId}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    delete: operations["delete_movie_file"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/movies/{id}/languages": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_movie_languages"];
    put?: never;
    post?: never;
    delete: operations["forget_movie_languages"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/movies/{id}/metadata-links": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_movie_metadata_links"];
    put: operations["update_movie_metadata_links"];
    post?: never;
    delete: operations["reset_movie_metadata_links"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/movies/{id}/play": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["resolve_movie_playback"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/movies/{id}/state": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["update_movie_state"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/movies/{id}/versions": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_movie_versions"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/music-entities/{id}/metadata": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_music_metadata"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch: operations["update_music_metadata"];
    trace?: never;
  };
  "/music-entities/{id}/metadata-history": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_music_metadata_history"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/music-entities/{id}/restore-metadata": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["restore_music_metadata"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/music-queue-tracks": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_music_queue_tracks"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/music-queues/current": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_music_queue"];
    put: operations["set_music_queue"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/music-queues/navigate": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["navigate_music_queue"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/naming-schemes/{kind}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch: operations["update_naming_scheme"];
    trace?: never;
  };
  "/naming-schemes/{kind}/preview": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["preview_naming_scheme"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/new-episode-items": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_new_episodes"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/notifications": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_notifications"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/notifications/read": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["mark_notifications_read"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/offline-downloads": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["create_offline_download"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/offline-downloads/sync": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["sync_offline_downloads"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/offline-downloads/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    delete: operations["delete_offline_download"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/offline-downloads/{id}/complete": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["complete_offline_download"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/pairing-events": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_pairing_events"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/people": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["search_people"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/people/{name}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_person"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/person-details": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_person_details"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/plan-checkouts": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["create_plan_checkout"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/plan-checkouts/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_plan_checkout"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/plans/current": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_plan"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/plans/refresh": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["refresh_plan"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/plans/restore": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["restore_plan"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/play-purchases": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["create_play_purchase"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/playback-plans": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["plan_playback"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/playback-sessions": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["start_playback_session"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/playback-sessions/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    delete: operations["stop_playback_session"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/playback-sessions/{id}/progress": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["report_playback_progress"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/playback-sessions/{id}/renew": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["renew_playback_session"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/playlists": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_playlists"];
    put?: never;
    post: operations["create_playlist"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/playlists/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_playlist"];
    put?: never;
    post?: never;
    delete: operations["delete_playlist"];
    options?: never;
    head?: never;
    patch: operations["update_playlist"];
    trace?: never;
  };
  "/plays": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_plays"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/profiles": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_profiles"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/profiles/{profileId}/request-policy": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_request_policy"];
    put: operations["update_request_policy"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/protected-libraries/lock": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["lock_protected_content"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/protected-libraries/unlock": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["unlock_protected_content"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/push-options": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_push_options"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/push-subscriptions/current": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["register_push_subscription"];
    post?: never;
    delete: operations["delete_push_subscription"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/recommendations": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["ask_for_recommendations"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/recommendations/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_recommendations"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/remote-receivers": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_playback_devices"];
    put?: never;
    post: operations["receive_remote_commands"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/remote-receivers/playback": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["report_remote_playback"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/remote-receivers/{id}/commands": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["control_playback"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/removed-titles": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["count_removed_titles"];
    put?: never;
    post?: never;
    delete: operations["purge_removed_titles"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/requests": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_requests"];
    put?: never;
    post: operations["create_request"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/requests/from-provider": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["request_title"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/requests/quota": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_request_quota"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/requests/summary": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_request_summary"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/requests/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_request"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/requests/{id}/approve": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["approve_request"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/requests/{id}/cancel": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["cancel_request"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/requests/{id}/download-release": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["download_release"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/requests/{id}/find-more-releases": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["find_more_releases"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/requests/{id}/find-releases": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["find_releases"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/requests/{id}/reject": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["reject_request"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/requests/{id}/release-searches": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_release_searches"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/requests/{id}/releases": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_releases"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/requests/{id}/retry": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["retry_request"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/requests/{id}/search-monitor": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_search_monitor"];
    put: operations["update_search_monitor"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/series": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_series"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/series/facets": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_series_facets"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/series/reviews": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_series_reviews"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/series/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_series"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/series/{id}/episodes": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_episodes"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/series/{id}/expected": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_expected_episodes"];
    put: operations["update_expected_episodes"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/series/{id}/expected-history": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_expected_episode_history"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/series/{id}/languages": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_series_languages"];
    put?: never;
    post?: never;
    delete: operations["forget_series_languages"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/series/{id}/next": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_next_episode"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/series/{id}/order": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["select_episode_order"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/series/{id}/order-members": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["search_order_members"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/series/{id}/orders": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_episode_orders"];
    put?: never;
    post: operations["create_episode_order"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/series/{id}/restore-expected": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["restore_expected_episodes"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/series/{id}/season-state": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["mark_season_watched"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/series/{id}/state": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["update_series_state"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/sessions/lock": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["lock_session"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/sessions/resume": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["resume_session"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/sessions/viewers": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_session_viewers"];
    put: operations["choose_session_viewers"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/settings-approvals": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["approve_settings"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/settings/appearance": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_appearance"];
    put: operations["update_appearance"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/settings/artwork-refresh": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_artwork_refresh"];
    put: operations["update_artwork_refresh"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/settings/download-space": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["update_download_space"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/settings/downloader": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_downloader_settings"];
    put: operations["update_downloader_settings"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/settings/google-push": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_google_push_setup"];
    put: operations["update_google_push_setup"];
    post?: never;
    delete: operations["delete_google_push_setup"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/settings/home": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_home_layout"];
    put: operations["update_home_layout"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/settings/indexer-priority": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["update_indexer_priority"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/settings/mimorii": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_mimorii_connection"];
    put: operations["connect_mimorii"];
    post?: never;
    delete: operations["disconnect_mimorii"];
    options?: never;
    head?: never;
    patch: operations["update_mimorii_reporting"];
    trace?: never;
  };
  "/settings/naming": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_naming_settings"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/settings/notifications": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_notification_choices"];
    put: operations["update_notification_choices"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/settings/pairing": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_pairing_policy"];
    put: operations["update_pairing_policy"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/settings/playback-cache": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_playback_cache"];
    put: operations["update_playback_cache"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/settings/playback-languages": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_playback_languages"];
    put: operations["update_playback_languages"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/settings/protected-pin": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["set_protected_pin"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/settings/speech": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["update_speech_settings"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/settings/storage-balance": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_storage_balance"];
    put: operations["update_storage_balance"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/settings/wanted": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_wanted_settings"];
    put: operations["update_wanted_settings"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/settings/youtube": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_youtube_setup"];
    put: operations["update_youtube_setup"];
    post?: never;
    delete: operations["delete_youtube_setup"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/settings/youtube-account": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_youtube_account"];
    put?: never;
    post?: never;
    delete: operations["sign_out_youtube"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/sign-in-providers": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_sign_in_providers"];
    put?: never;
    post: operations["save_sign_in_provider"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/sign-in-providers/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    delete: operations["delete_sign_in_provider"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/speech-models/warm-up": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["warm_up_speech"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/storage-balance-runs/plan": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["preview_storage_balance"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/storage-balance-runs/start": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["start_storage_balance"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/storage-balance-runs/stop": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["stop_storage_balance"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/streams": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_active_streams"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/title-details": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_title_details"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/title-providers": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_title_providers"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/title-searches": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["find_titles"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/upcoming-episodes": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_upcoming_episodes"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/uploads": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_uploads"];
    put?: never;
    post: operations["create_upload"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/uploads/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_upload"];
    put?: never;
    post?: never;
    delete: operations["cancel_upload"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/uploads/{id}/episode": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["set_upload_episode"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/video-queues/attach": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["attach_video_queue"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/video-queues/claim": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["claim_video_queue"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/video-queues/current": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_video_queue"];
    put: operations["set_video_queue"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/video-queues/navigate": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["navigate_video_queue"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/watchlist-items": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_watchlist"];
    put?: never;
    post: operations["save_watchlist_entry"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/webhook-deliveries/{id}/redeliver": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["redeliver_webhook_delivery"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/webhook-subscriptions": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_webhook_subscriptions"];
    put?: never;
    post: operations["create_webhook_subscription"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/webhook-subscriptions/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    delete: operations["delete_webhook_subscription"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/webhook-subscriptions/{id}/deliveries": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_webhook_deliveries"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/worker-jobs": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_worker_jobs"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/youtube-channels/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_youtube_channel"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/youtube-channels/{id}/playlists": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_youtube_channel_playlists"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/youtube-channels/{id}/subscription": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["update_youtube_subscription"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/youtube-channels/{id}/videos": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_youtube_channel_videos"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/youtube-playlists/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_youtube_playlist"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/youtube-sign-ins": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["start_youtube_sign_in"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/youtube-sign-ins/current": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    delete: operations["cancel_youtube_sign_in"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/youtube-sign-ins/poll": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["poll_youtube_sign_in"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/youtube-subscriptions": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_youtube_subscriptions"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/youtube-videos/feed": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_youtube_feed"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/youtube-videos/history": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["list_youtube_history"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/youtube-videos/home": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_youtube_home"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/youtube-videos/library": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_youtube_library"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/youtube-videos/search": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["find_youtube_videos"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/youtube-videos/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["get_youtube_video"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/youtube-videos/{id}/progress": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["save_youtube_progress"];
    post?: never;
    delete: operations["delete_youtube_progress"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/youtube-videos/{id}/rating": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["rate_youtube_video"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
}
export interface webhooks {
  "foxytail.media.added": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: {
      parameters: {
        query?: never;
        header?: never;
        path?: never;
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json": {
            data: {
              kind: string;
              requestId: string;
              title: string;
            };
            id: string;
            occurredAt: string;
            subject: {
              title: string;
              uri: string;
              webUrl: string;
            };
            tenant: string | null;
            type: "foxytail.media.added";
          };
        };
      };
      responses: {
        200: {
          headers: {
            [name: string]: unknown;
          };
          content?: never;
        };
      };
    };
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "foxytail.request.completed": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: {
      parameters: {
        query?: never;
        header?: never;
        path?: never;
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json": {
            data: {
              kind: string;
              requestId: string;
              title: string;
            };
            id: string;
            occurredAt: string;
            subject: {
              title: string;
              uri: string;
              webUrl: string;
            };
            tenant: string | null;
            type: "foxytail.request.completed";
          };
        };
      };
      responses: {
        200: {
          headers: {
            [name: string]: unknown;
          };
          content?: never;
        };
      };
    };
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "foxytail.request.created": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: {
      parameters: {
        query?: never;
        header?: never;
        path?: never;
        cookie?: never;
      };
      requestBody: {
        content: {
          "application/json": {
            data: {
              kind: string;
              requestId: string;
              status: string;
              title: string;
            };
            id: string;
            occurredAt: string;
            subject: {
              title: string;
              uri: string;
              webUrl: string;
            };
            tenant: string | null;
            type: "foxytail.request.created";
          };
        };
      };
      responses: {
        200: {
          headers: {
            [name: string]: unknown;
          };
          content?: never;
        };
      };
    };
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
}
export interface components {
  schemas: {
    AccessScope: "mcp:read" | "mcp:write" | "mcp:execute";
    AccessTokenInput: {
      expiresAt: string;
      name: string;
      scopes: components["schemas"]["AccessScope"][];
    };
    Account: {
      admin: boolean;
      adult: boolean;
      allowedAge?: number | null;
      avatar?: string | null;
      birthYear?: number | null;
      child: boolean;
      email?: string | null;
      id: string;
      name: string;
      pin: boolean;
      ratingOffset: number;
      signIn: boolean;
    };
    AccountInput: {
      admin?: boolean;
      adult: boolean;
      birthYear?: number | null;
      child?: boolean;
      name: string;
      ratingOffset?: number;
    };
    AccountUpdate: {
      admin?: boolean | null;
      adult?: boolean | null;
      birthYear?: number | null;
      child?: boolean | null;
      name?: string | null;
      ratingOffset?: number | null;
    };
    Action: {
      action: string;
      confirmation?: components["schemas"]["ImportConfirmation"] | null;
      downloadId?: string | null;
      nzb?: string | null;
      requestId?: string | null;
    };
    ActiveStream: {
      encoding?: components["schemas"]["StreamEncoding"] | null;
      output: components["schemas"]["StreamOutput"];
      record: components["schemas"]["PlaybackRecord"];
      telemetry?: components["schemas"]["ClientTelemetry"] | null;
      telemetryAt?: string | null;
    };
    ActivityOverview: {
      server: components["schemas"]["ServerLoad"];
      streams: components["schemas"]["ActiveStream"][];
    };
    AmbientArea:
      | {
          depth: number;
          from: number;
          kind: "edge";
          side: components["schemas"]["AmbientSide"];
          to: number;
        }
      | {
          columns: number;
          height: number;
          kind: "grid";
          rows: number;
          serpentine: boolean;
          width: number;
          x: number;
          y: number;
        };
    AmbientController: {
      host: string;
      id: string;
      ledCount: number;
      name: string;
      rgbw: boolean;
      segments: components["schemas"]["AmbientSegment"][];
    };
    AmbientMode: "foxytail" | "screen";
    AmbientSegment: {
      area: components["schemas"]["AmbientArea"];
      count: number;
      reversed: boolean;
      start: number;
    };
    AmbientSettings: {
      blackBars: boolean;
      brightness: number;
      controllers: components["schemas"]["AmbientController"][];
      delayMs: number;
      enabled: boolean;
      mode: components["schemas"]["AmbientMode"];
      smoothingMs: number;
    };
    AmbientSide: "top" | "right" | "bottom" | "left";
    Appearance: {
      theme?: Record<string, never> | null;
    };
    AppearanceInput: {
      theme: Record<string, never>;
    };
    Approval: {
      deny?: boolean;
      userCode: string;
      viewers?: string[] | null;
    };
    ArtworkCandidate: {
      file: string;
      height: number;
      language?: string | null;
      rating: number;
      width: number;
    };
    ArtworkCandidates: {
      backdrops: components["schemas"]["ArtworkCandidate"][];
      posters: components["schemas"]["ArtworkCandidate"][];
    };
    ArtworkImageInput: {
      file: string;
      integrationId: string;
      reference: components["schemas"]["Reference"];
      variant: components["schemas"]["ArtworkVariant"];
    };
    ArtworkKind: "item" | "movie" | "series" | "release" | "artist";
    ArtworkMode: "local" | "provider" | "custom" | "none";
    ArtworkProviderChoice: {
      entities: string[];
      integrationId: string;
      name: string;
      provider: string;
      references: components["schemas"]["Reference"][];
    };
    ArtworkRef: {
      backdropFingerprint?: string | null;
      fingerprint: string;
      id: string;
      kind: components["schemas"]["ArtworkKind"];
    };
    ArtworkRefreshPolicy: {
      intervalDays: number;
      revision: number;
    };
    ArtworkRefreshStatus: {
      due: number;
      kept: number;
      policy: components["schemas"]["ArtworkRefreshPolicy"];
      refreshing: number;
    };
    ArtworkSelection: {
      artwork?: components["schemas"]["ArtworkRef"] | null;
      integrationId?: string | null;
      mode: components["schemas"]["ArtworkMode"];
      pending?: components["schemas"]["Job"] | null;
      providers: components["schemas"]["ArtworkProviderChoice"][];
      reference?: components["schemas"]["Reference"] | null;
      refreshedAt?: string | null;
      refreshes: boolean;
      scan?: components["schemas"]["WorkerJob"] | null;
    };
    ArtworkSelectionChanged: {
      operationId?: string | null;
    };
    ArtworkSelectionInput:
      | {
          mode: "local";
        }
      | {
          mode: "none";
        }
      | {
          integrationId: string;
          mode: "provider";
          reference: components["schemas"]["Reference"];
        };
    ArtworkVariant: "poster" | "backdrop";
    Assistance: {
      answer?: components["schemas"]["AssistanceAnswer"] | null;
      error?: string | null;
      id: string;
      state: components["schemas"]["AssistanceState"];
    };
    AssistanceAnswer: {
      alternatives?: string[];
      context?: string | null;
      kind?: components["schemas"]["SelectionKind"] | null;
      meaning?: string | null;
      note?: string | null;
      sourceLanguage?: string | null;
      sources?: components["schemas"]["WebSource"][];
      term?: string | null;
      text?: string | null;
      translation?: string | null;
    };
    AssistanceRequest: {
      context?: string | null;
      file: string;
      fraction?: number | null;
      language: string;
      question?: string | null;
      task: components["schemas"]["AssistanceTask"];
      text?: string | null;
    };
    AssistanceState: "queued" | "running" | "done" | "failed";
    AssistanceTask: "explain" | "translate" | "recap" | "chapter" | "question";
    AssistantTask:
      | "import_identity"
      | "release_names"
      | "release_identity"
      | "release_pick"
      | "book_explain"
      | "book_translate"
      | "book_recap"
      | "book_chapter"
      | "book_question"
      | "recommendations"
      | "request_recovery";
    AuditRecord: {
      alerts: components["schemas"]["AuditRecordAlert"][];
      at: string;
      code?: string | null;
      entityIds: string[];
      id: string;
      operation?: string | null;
      outcome: components["schemas"]["AuditRecordOutcome"];
      tool: string;
      write: boolean;
    };
    AuditRecordAlert: "first_call" | "call_spike" | "write_spike";
    AuditRecordOutcome: "success" | "error" | "input_required" | "task";
    AuthorizationDecision: {
      clientId: string;
      codeChallenge: string;
      codeChallengeMethod: string;
      deny?: boolean;
      redirectUri: string;
      state: string;
    };
    AutoRequestKind: "movie" | "anime_movie" | "series" | "anime";
    AutoRequestList: "trending" | "popular" | "new" | "upcoming" | "top_rated";
    AutoRequestRule: {
      enabled: boolean;
      kind: components["schemas"]["AutoRequestKind"];
      lastError?: string | null;
      lastRunAt?: string | null;
      list: components["schemas"]["AutoRequestList"];
      minimumRating?: number | null;
      requested: number;
      top: number;
    };
    AutoRequestRuleInput: {
      enabled: boolean;
      kind: components["schemas"]["AutoRequestKind"];
      list: components["schemas"]["AutoRequestList"];
      minimumRating?: number | null;
      top: number;
    };
    Avatar: {
      dataUrl?: string | null;
    };
    BalanceDisk: {
      folders: components["schemas"]["BalanceFolder"][];
      freeBytes: number;
      mount: string;
      targetUsed?: number | null;
      totalBytes: number;
    };
    BalanceFolder: {
      balanced: boolean;
      id: string;
      kind: string;
      libraryId: string;
      libraryName: string;
      path: string;
    };
    BalanceMove: {
      bytes: number;
      createdAt: string;
      destination: string;
      errorCode?: string | null;
      id: string;
      libraryId: string;
      name: string;
      progress: number;
      source: string;
      state: components["schemas"]["MoveState"];
      updatedAt: string;
    };
    BalancePlan: {
      bytes: number;
      count: number;
      moves: components["schemas"]["PlannedMove"][];
    };
    BalanceRun: {
      finishedAt?: string | null;
      movedBytes: number;
      moves: number;
      outcome?: components["schemas"]["RunOutcome"] | null;
      startedAt: string;
      until?: string | null;
    };
    BalanceSettings: {
      days: number[];
      durationMinutes: number;
      enabled: boolean;
      revision: number;
      runLimitGib?: number | null;
      startMinute: number;
      strategy: components["schemas"]["BalanceStrategy"];
      timezone: string;
      toleranceGib: number;
      tolerancePercent: number;
    };
    BalanceStrategy: "percentage" | "free_space";
    Binary: string;
    Book: {
      artwork?: components["schemas"]["ArtworkRef"] | null;
      authors: string[];
      available: boolean;
      category: components["schemas"]["BookCategory"];
      favorite: boolean;
      formats: string[];
      genres: string[];
      id: string;
      languages: string[];
      libraryId: string;
      progress?: components["schemas"]["BookProgress"] | null;
      protected: boolean;
      series?: string | null;
      title: string;
      volume?: number | null;
      year?: number | null;
    };
    BookCategory: "book" | "children" | "comic" | "manga";
    BookCategoryCount: {
      category: components["schemas"]["BookCategory"];
      count: number;
    };
    BookDetail: {
      book: components["schemas"]["Book"];
      files: components["schemas"]["BookFile"][];
      isbn?: string | null;
      overview?: string | null;
      pages?: number | null;
      publisher?: string | null;
      rightToLeft: boolean;
      volumes: components["schemas"]["Book"][];
    };
    BookFacets: {
      authors: string[];
      categories: components["schemas"]["BookCategoryCount"][];
      genres: string[];
      languages: string[];
      years: number[];
    };
    BookFile: {
      available: boolean;
      format: string;
      id: string;
      language?: string | null;
      pages?: number | null;
      reader: components["schemas"]["BookReader"];
      size: number;
    };
    BookPage: {
      items: components["schemas"]["Book"][];
      nextCursor?: string | null;
    };
    BookProgress: {
      fileId?: string | null;
      finished: boolean;
      fraction: number;
      locator: string;
      updatedAt: string;
    };
    BookProgressInput: {
      fileId?: string | null;
      finished: boolean;
      fraction: number;
      locator: string;
    };
    BookReader: "reflowable" | "pdf" | "pages" | "download";
    BookSeries: {
      artwork?: components["schemas"]["ArtworkRef"] | null;
      authors: string[];
      category: components["schemas"]["BookCategory"];
      finished: number;
      firstId: string;
      name: string;
      nextId?: string | null;
      volumes: number;
    };
    BookSeriesPage: {
      items: components["schemas"]["BookSeries"][];
      nextCursor?: string | null;
    };
    BookText: {
      sections: components["schemas"]["BookTextSection"][];
    };
    BookTextBlock: {
      heading: boolean;
      text: string;
    };
    BookTextSection: {
      blocks: components["schemas"]["BookTextBlock"][];
      title?: string | null;
    };
    CachePolicy: {
      maxBytes: number;
      minFreeBytes: number;
      retentionSeconds: number;
      revision: number;
    };
    CacheStatus: {
      freeBytes: number;
      policy: components["schemas"]["CachePolicy"];
      reservedBytes: number;
      usedBytes: number;
    };
    Cancellation: {
      deviceCode: string;
    };
    Capabilities: {
      audioCodecs: string[];
      containers: string[];
      dolbyVision?: number[];
      hdr?: boolean;
      maxBitrate?: number;
      maxHeight?: number;
      maxWidth?: number;
      subtitleCodecs?: string[];
      trackSelection?: boolean;
      videoCodecs: string[];
    };
    CatalogImportInput: {
      integrationId: string;
      kind: string;
      reference: components["schemas"]["Reference"];
    };
    CatalogImportResult: {
      artworkOperationId: string;
      itemId: string;
      targetId: string;
      targetKind: components["schemas"]["ArtworkKind"];
    };
    CatalogPage: {
      items: components["schemas"]["Item"][];
      nextCursor?: string | null;
    };
    Category: {
      id: number;
      name: string;
      parentId?: number | null;
    };
    Chapter: {
      end: number;
      index: number;
      start: number;
      title?: string | null;
    };
    Checkout: {
      id: string;
      status: string;
      url: string;
    };
    CheckoutInput: {
      channel?: components["schemas"]["PurchaseChannel"];
      offerId: string;
    };
    CheckoutProgress: {
      plan: components["schemas"]["Plan"];
      status: string;
    };
    Claim: {
      clientId: string;
      deviceName: string;
      invitationCode: string;
      serverId: string;
    };
    ClientReview: {
      clientName: string;
    };
    ClientTelemetry: {
      bandwidth?: number | null;
      bitrate?: number | null;
      bufferLimitedStalls?: number;
      bufferMs?: number | null;
      cpu?: number | null;
      decoder?: string | null;
      droppedFrames?: number;
      frames?: number;
      height?: number | null;
      latencyMs?: number | null;
      paused?: boolean;
      player?: string | null;
      stallMs?: number;
      stalls?: number;
      startupMs?: number | null;
      width?: number | null;
    };
    Collection: {
      entryCount: number;
      id: string;
      libraryId: string;
      name: string;
      protected: boolean;
      revision: number;
    };
    CollectionAction:
      | {
          target: components["schemas"]["CollectionTarget"];
          type: "add";
        }
      | {
          entryId: string;
          type: "remove";
        }
      | {
          beforeId?: string | null;
          entryId: string;
          type: "move";
        };
    CollectionChoice: {
      artwork?: components["schemas"]["ArtworkRef"] | null;
      available: boolean;
      kind: string;
      libraryId: string;
      protected: boolean;
      target: components["schemas"]["CollectionTarget"];
      title: string;
      watchlisted: boolean;
      year?: number | null;
    };
    CollectionChoicePage: {
      items: components["schemas"]["CollectionChoice"][];
      nextCursor?: string | null;
    };
    CollectionEdit: {
      action: components["schemas"]["CollectionAction"];
      revision: number;
    };
    CollectionEntry: {
      choice: components["schemas"]["CollectionChoice"];
      id: string;
      position: number;
    };
    CollectionEntryPage: {
      collection: components["schemas"]["Collection"];
      items: components["schemas"]["CollectionEntry"][];
      nextCursor?: string | null;
    };
    CollectionInput: {
      libraryId: string;
      name: string;
    };
    CollectionName: {
      name: string;
      revision: number;
    };
    CollectionPage: {
      items: components["schemas"]["Collection"][];
      nextCursor?: string | null;
    };
    CollectionRevision: {
      revision: number;
    };
    CollectionTarget:
      | {
          id: string;
          type: "item";
        }
      | {
          id: string;
          type: "series";
        }
      | {
          id: string;
          type: "release";
        }
      | {
          id: string;
          type: "movie";
        };
    ConnectedApp: {
      createdAt: string;
      id: string;
      kind: components["schemas"]["ConnectedAppKind"];
      lastUsedAt?: string | null;
      name: string;
      scopes: components["schemas"]["AccessScope"][];
      toolCalls: number;
      trust?: components["schemas"]["Trust"] | null;
    };
    ConnectedAppKind: "oauth" | "personal_access_token";
    ConnectionStatus: {
      availableMetrics: components["schemas"]["MetricDefinition"][];
      baseUrl: string;
      connected: boolean;
      enabled: boolean;
      lastAttemptAt?: string | null;
      lastError?: string | null;
      lastSentAt?: string | null;
      metrics: string[];
      reportProblems: boolean;
    };
    Conversion: "auto" | "audio" | "video";
    CreatedAccessToken: {
      expiresAt: string;
      id: string;
      name: string;
      scopes: components["schemas"]["AccessScope"][];
      token: string;
    };
    CreatedWebhookSubscription: {
      createdAt: string;
      disabled: boolean;
      eventTypes: (
        | "foxytail.media.added"
        | "foxytail.request.completed"
        | "foxytail.request.created"
      )[];
      id: string;
      secret: string;
      url: string;
    };
    Decision: {
      audioCodec: string;
      audioConversion: boolean;
      audioTrack?: number | null;
      delivery: string;
      duration: number;
      mode: string;
      output: components["schemas"]["OutputLimits"];
      reasonCodes: string[];
      startPosition?: number;
      subtitleBurnIn?: boolean;
      subtitleEmbedded: boolean;
      subtitleFileId?: string | null;
      subtitleOffsetMs: number;
      subtitleTrack?: number | null;
      videoCodec: string;
      videoTrack?: number | null;
    };
    DecisionRedirect: {
      redirectUri: string;
    };
    Device: {
      accountId: string;
      administration: boolean;
      bufferLimited: boolean;
      createdAt?: string | null;
      current: boolean;
      device: boolean;
      expiresAt: string;
      id: string;
      lastSeen: string;
      name: string;
      profileName: string;
      revoked: boolean;
      settings?: components["schemas"]["DevicePlatform"] | null;
      shared: boolean;
      userAgent?: string | null;
      viewers: string[];
    };
    DeviceAccess:
      | {
          account: string;
          mode: "personal";
        }
      | {
          mode: "shared";
          viewers: string[];
        };
    DeviceAuthorization: {
      deviceCode: string;
      expiresIn: number;
      interval: number;
      serverId: string;
      userCode: string;
      verificationUri: string;
      verificationUriComplete: string;
    };
    DeviceConfiguration: {
      access: components["schemas"]["DeviceAccess"];
      name: string;
    };
    DevicePlatform: "android" | "android_tv" | "windows";
    DeviceReview: {
      clientName: string;
      deviceName: string;
      deviceType: string;
      expiresAt: string;
      userCode: string;
    };
    DeviceSettings: {
      bufferLimited: boolean;
      platform: components["schemas"]["DevicePlatform"];
      revision: number;
      settings: components["schemas"]["DeviceSettingsSections"];
    };
    DeviceSettingsAccess: "open" | "locked" | "unavailable";
    DeviceSettingsReport: {
      platform: components["schemas"]["DevicePlatform"];
      settings: components["schemas"]["DeviceSettingsSections"];
    };
    DeviceSettingsSections: {
      ambient?: components["schemas"]["AmbientSettings"] | null;
      offline?: components["schemas"]["OfflineSettings"] | null;
      playback?: components["schemas"]["PlaybackSettings"] | null;
      updates?: components["schemas"]["UpdateSettings"] | null;
    };
    Diagnostic:
      | {
          provider: "tmdb";
        }
      | {
          provider: "omdb";
        }
      | {
          provider: "mdblist";
        }
      | {
          provider: "musicbrainz";
        }
      | {
          provider: "anilist";
        }
      | {
          provider: "openlibrary";
        }
      | {
          capabilities: components["schemas"]["IndexerCapabilities"];
          provider: "newznab";
        };
    DiscoverDetails: {
      integrationId: string;
      item?: components["schemas"]["DiscoverItem"] | null;
      languages: string[];
      pages?: number | null;
      seasons: components["schemas"]["DiscoverSeason"][];
      similar: components["schemas"]["DiscoverItem"][];
      title: components["schemas"]["TitleDetails"];
      volumes?: number | null;
    };
    DiscoverGenre: {
      id: string;
      name: string;
    };
    DiscoverItem: {
      backdrop?: string | null;
      creators: string[];
      entity: string;
      format?: string | null;
      genres: number[];
      id: string;
      inLibrary?: boolean;
      kind: string;
      libraryId?: string | null;
      libraryLanguages?: string[];
      originalLanguage?: string | null;
      originalTitle?: string | null;
      overview?: string | null;
      poster?: string | null;
      rating?: number | null;
      releaseDate?: string | null;
      request?: components["schemas"]["DiscoverRequest"] | null;
      title: string;
      versions?: components["schemas"]["DiscoverVersion"][];
      votes: number;
      year?: number | null;
    };
    DiscoverPage: {
      integrationId: string;
      items: components["schemas"]["DiscoverItem"][];
      nextCursor?: string | null;
    };
    DiscoverPerson: {
      biography?: string | null;
      birthday?: string | null;
      birthplace?: string | null;
      deathday?: string | null;
      integrationId: string;
      name: string;
      profile?: string | null;
      titles: components["schemas"]["DiscoverItem"][];
    };
    DiscoverRequest: {
      id: string;
      languages?: string[];
      status: string;
    };
    DiscoverSeason: {
      airDate?: string | null;
      episodes: number;
      name: string;
      number: number;
    };
    DiscoverVersion: {
      held: boolean;
      request?: components["schemas"]["DiscoverRequest"] | null;
      resolution: number;
    };
    Download: {
      acquisitionId: string;
      downloadId: string;
      downloaded?: number | null;
      error?: string | null;
      importState?: string | null;
      percentage?: number | null;
      requestId: string;
      size?: number | null;
      speed?: number | null;
      stale: boolean;
      status: string;
      title: string;
    };
    DownloadControl: {
      acquisitionId?: string | null;
    };
    DownloadSpace: {
      available: number;
      buffer: number;
      fitting: number;
      planned: number;
      total: number;
      waiting: number;
    };
    DownloadWait: "disk_space" | "connection";
    DownloaderSettings: {
      checkedAt?: string | null;
      connections: number;
      hasPassword: boolean;
      hasVpnSecret: boolean;
      host: string;
      keepFree: number;
      message?: string | null;
      port: number;
      publicAddress?: string | null;
      state: components["schemas"]["DownloaderState"];
      tls: boolean;
      username: string;
      vpn: components["schemas"]["Vpn"];
      vpnCountry?: string | null;
    };
    DownloaderSpaceUpdate: {
      keepFree: number;
    };
    DownloaderState: "unconfigured" | "connecting" | "ready" | "failed";
    DownloaderUpdate: {
      connections: number;
      host: string;
      password?: string | null;
      port: number;
      tls: boolean;
      username: string;
      vpn: components["schemas"]["Vpn"];
      vpnCountry?: string | null;
      vpnSecret?: string | null;
    };
    Downloads: {
      history: components["schemas"]["Download"][];
      queue: components["schemas"]["Download"][];
      space?: components["schemas"]["DownloadSpace"] | null;
      submissions: components["schemas"]["SubmissionStatus"][];
    };
    EditionPreference: {
      editionId?: string | null;
    };
    Enrollment: {
      baseUrl?: string | null;
      enrollmentCode: string;
      policy?: components["schemas"]["ReportingPolicy"];
    };
    EpisodeChoice: {
      absoluteNumber?: number | null;
      id: string;
      number?: number | null;
      season?: number | null;
      title?: string | null;
    };
    EpisodeChoicePage: {
      items: components["schemas"]["EpisodeChoice"][];
      nextCursor?: string | null;
    };
    EpisodeCoordinates: {
      absoluteNumber?: number | null;
      number?: number | null;
      season?: number | null;
    };
    EpisodeInput: {
      episode: number;
      season: number;
    };
    EpisodeNumbering: "season" | "absolute";
    EpisodeOrder: "aired" | "absolute";
    EpisodeProgress: {
      airDate?: string | null;
      available: boolean;
      episode: number;
      season: number;
      title?: string | null;
    };
    EpisodeSummary: {
      available: number;
      released: number;
      total: number;
    };
    EventType: {
      description: string;
      type: "foxytail.media.added" | "foxytail.request.completed" | "foxytail.request.created";
    };
    ExpectedCatalog: {
      episodes: components["schemas"]["TelevisionExpectedEpisode"][];
      revision: number;
    };
    ExpectedEpisode: {
      airDate?: string | null;
      episode: number;
      providerId?: string | null;
      season: number;
      title?: string | null;
    };
    Expiry: {
      expiresAt: string;
    };
    ExtraType:
      | "trailer"
      | "featurette"
      | "deleted_scene"
      | "interview"
      | "behind_the_scenes"
      | "scene"
      | "sample"
      | "short"
      | "other";
    Favorite: {
      itemId: string;
    };
    FeatureChoice: {
      feature: components["schemas"]["ReleaseFeature"];
      wanted: boolean;
    };
    FileClaims: {
      absoluteEpisodes: number[];
      disc?: string | null;
      duration: number;
      episodes: number[];
      externalIds: unknown;
      season?: number | null;
      title?: string | null;
      track?: string | null;
    };
    FileTracks: {
      bitrate: number;
      chapterError?: string | null;
      chapters: components["schemas"]["Chapter"][];
      container: string;
      fileId: string;
      fingerprint: string;
      segments: components["schemas"]["Segment"][];
      segmentsCorrected: boolean;
      sidecars: components["schemas"]["SidecarSubtitle"][];
      tracks: components["schemas"]["Track"][];
    };
    FollowSeriesInput: {
      tmdbId: string;
    };
    FollowedSeries: {
      error?: string | null;
      poster?: string | null;
      seriesId?: string | null;
      title: string;
      tmdbId: string;
    };
    FoundRelease: {
      reasons: string[];
      score: number;
      size?: number | null;
      title: string;
      usable: boolean;
    };
    FranchiseAutoRequest: {
      enabled: boolean;
      lastError?: string | null;
      lastRunAt?: string | null;
      requested: number;
    };
    FranchiseAutoRequestInput: {
      enabled: boolean;
    };
    FranchiseDetail: {
      autoRequest: components["schemas"]["FranchiseAutoRequest"];
      franchise: components["schemas"]["FranchiseSummary"];
      integrationId?: string | null;
      orders: components["schemas"]["WatchOrder"][];
      overview?: string | null;
      parts: components["schemas"]["FranchisePart"][];
      related: components["schemas"]["FranchiseLink"][];
    };
    FranchiseKind: "collection" | "universe";
    FranchiseLink: {
      id: string;
      kind: components["schemas"]["FranchiseKind"];
      name: string;
    };
    FranchisePart: {
      backdrop?: string | null;
      entity: string;
      key: string;
      movie?: components["schemas"]["Movie"] | null;
      overview?: string | null;
      poster?: string | null;
      providerId: string;
      releaseDate?: string | null;
      request?: components["schemas"]["DiscoverRequest"] | null;
      series?: components["schemas"]["TelevisionSeries"] | null;
      title: string;
    };
    FranchiseSummary: {
      backdrop?: string | null;
      id: string;
      kind: components["schemas"]["FranchiseKind"];
      movieCount: number;
      name: string;
      ownedCount: number;
      partCount: number;
      poster?: string | null;
      seriesCount: number;
      started: boolean;
      watchedCount: number;
    };
    GoogleApp: {
      apiKey: string;
      applicationId: string;
      projectId: string;
      senderId: string;
    };
    GooglePushSetup: {
      projectId?: string | null;
    };
    GooglePushSetupInput: {
      androidApp: string;
      serviceAccount: string;
    };
    HistoryChoice: {
      historyId: number;
    };
    HistoryEntry: {
      changedAt: string;
      id: number;
    };
    HomeLayout: {
      rows: components["schemas"]["HomeRow"][];
    };
    HomeLayoutInput: {
      rows: components["schemas"]["HomeRowChoice"][];
    };
    HomeRow: {
      collectionId?: string | null;
      hidden: boolean;
      kind: components["schemas"]["HomeRowKind"];
      name?: string | null;
    };
    HomeRowChoice: {
      collectionId?: string | null;
      hidden: boolean;
      kind: components["schemas"]["HomeRowKind"];
    };
    HomeRowKind:
      | "continue_watching"
      | "reading"
      | "new_episodes"
      | "watchlist"
      | "movies"
      | "series"
      | "music"
      | "books"
      | "collection";
    Id: {
      id: string;
    };
    Identity: {
      accountId: string;
      admin: boolean;
      adult: boolean;
      ageLimit?: number | null;
      child: boolean;
      csrf: string;
      deviceSettings: components["schemas"]["DeviceSettingsAccess"];
      party: string[];
      permissionsVersion: string;
      pin: boolean;
      profileId: string;
      profileName: string;
      serverTime: string;
      sessionId: string;
      settingsApproved: boolean;
      settingsUntil?: string | null;
      shared: boolean;
      unlockMinutes: number;
      unlocked: boolean;
      unlockedUntil?: string | null;
    };
    Import: {
      errorCode?: string | null;
      id: string;
      libraryId: string;
      state: string;
    };
    ImportChoice: {
      episodes?: number[];
      fileIndex: number;
      members?: components["schemas"]["EpisodeCoordinates"][] | null;
      season?: number | null;
    };
    ImportConfirmation: {
      files: components["schemas"]["ImportChoice"][];
      identityConfirmed: boolean;
      manifestHash: string;
    };
    ImportInput: {
      folderId?: string | null;
      libraryId: string;
      source: string;
    };
    ImportReview: {
      acquisitionId: string;
      canReinspect: boolean;
      episodeNumbering?: components["schemas"]["EpisodeNumbering"] | null;
      episodes: components["schemas"]["ExpectedEpisode"][];
      files: components["schemas"]["ReviewFile"][];
      libraryId: string;
      manifestHash: string;
      requestId: string;
      scope: components["schemas"]["RequestScope"];
      title: string;
    };
    IndexedRelease: {
      categories: number[];
      episode?: number | null;
      imdbId?: string | null;
      innerArchive: boolean;
      language?: string | null;
      passworded: boolean;
      publishedAt?: string | null;
      releaseGroup?: string | null;
      season?: number | null;
      size: number;
      subtitles?: string | null;
      title: string;
      tmdbId?: string | null;
    };
    IndexerCapabilities: {
      categories: components["schemas"]["Category"][];
      maxLimit: number;
      searches: components["schemas"]["SearchCapability"][];
    };
    IndexerPriorityInput: {
      indexerIds: string[];
    };
    Integration: {
      baseUrl: string;
      cacheTtlSeconds?: number | null;
      contact?: string | null;
      enabled: boolean;
      id: string;
      kind: string;
      name: string;
    };
    IntegrationInput: {
      baseUrl: string;
      kind: string;
      name: string;
      options?: unknown;
      secret: string;
    };
    IntegrationState: {
      enabled: boolean;
    };
    IntegrationUpdate: {
      baseUrl: string;
      name: string;
      options?: unknown;
      secret?: string | null;
    };
    Invitation: {
      expiresAt: string;
      id: string;
      invitationUri: string;
    };
    InvitationReview: {
      deviceName?: string | null;
      expiresAt: string;
      id: string;
      status: components["schemas"]["InvitationStatus"];
      userCode?: string | null;
    };
    InvitationStatus:
      | "pending"
      | "claimed"
      | "approved"
      | "consumed"
      | "denied"
      | "cancelled"
      | "expired";
    Item: {
      artwork?: components["schemas"]["ArtworkRef"] | null;
      available?: boolean | null;
      category?: components["schemas"]["TitleCategory"] | null;
      duration?: number | null;
      episodeId?: string | null;
      externalIds?: {
        [key: string]: unknown;
      } | null;
      favorite?: boolean | null;
      groupSize?: number | null;
      id: string;
      kind: string;
      libraryId: string;
      metadata: {
        [key: string]: unknown;
      };
      movieId?: string | null;
      parentTitle?: string | null;
      position?: number | null;
      protected: boolean;
      releaseId?: string | null;
      resolution?: number | null;
      revision?: number | null;
      seriesId?: string | null;
      title: string;
      watched?: boolean | null;
      watchlisted?: boolean | null;
    };
    ItemTracks: {
      files: components["schemas"]["FileTracks"][];
    };
    Job: {
      createdAt: string;
      error?: components["schemas"]["JobError"] | null;
      expiresAt: string;
      id: string;
      operation: string;
      progress?: number | null;
      result?: components["schemas"]["OperationResult"] | null;
      status: components["schemas"]["JobStatus"];
      updatedAt: string;
    };
    JobError: {
      code: string;
      message?: string;
      reason: string;
    };
    JobId: {
      jobId: string;
    };
    JobStatus: "working" | "completed" | "failed" | "cancelled";
    LanguageDefaults: {
      audioLanguages: string[];
      hearingImpaired: boolean;
      subtitleLanguages: string[];
      subtitleMode: components["schemas"]["SubtitleMode"];
    };
    Library: {
      available: boolean;
      balanced: boolean;
      count: number;
      folders: components["schemas"]["LibraryFolder"][];
      id: string;
      kinds: string[];
      name: string;
      parentId?: string | null;
      protected: boolean;
      scannedAt?: string | null;
    };
    LibraryFolder: {
      available: boolean;
      freeBytes?: number | null;
      id: string;
      kind: string;
      path: string;
      root: string;
      section: components["schemas"]["Section"];
      totalBytes?: number | null;
    };
    LibraryInput: {
      name: string;
      roots: components["schemas"]["LibraryRootInput"][];
    };
    LibraryRootInput: {
      disk?: string | null;
      folder?: string;
    };
    LibraryUpdate: {
      balanced?: boolean | null;
      name?: string | null;
    };
    LicenceFileInput: {
      licence: string;
    };
    Lock: {
      locked: boolean;
    };
    Manifest: {
      artwork: boolean;
      artworkEntities: string[];
      attribution: string;
      episodeOrders: boolean;
      fetchEntities: string[];
      provider: string;
      search: boolean;
      termsUrl: string;
      version: string;
    };
    MediaRequest: {
      activity?: components["schemas"]["RequestActivity"] | null;
      assistant?: components["schemas"]["RequestAssistant"] | null;
      automatic: boolean;
      automaticAcquisition: boolean;
      createdAt: string;
      download?: components["schemas"]["RequestDownload"] | null;
      episodeSummary?: components["schemas"]["EpisodeSummary"] | null;
      externalId?: string | null;
      id: string;
      kind: string;
      languages?: string[];
      libraryLanguages?: string[];
      poster?: string | null;
      protected: boolean;
      provider?: string | null;
      reason?: string | null;
      release?: components["schemas"]["RequestRelease"] | null;
      requestedBy?: string[];
      resolution?: number | null;
      retryAt?: string | null;
      scope: components["schemas"]["RequestScope"];
      status: string;
      submissionOperationId?: string | null;
      submissionPending: boolean;
      title: string;
      updatedAt: string;
      upgrade?: boolean;
      year?: number | null;
    };
    MetadataEdit: {
      lockedFields: string[];
      metadata: unknown;
      title: string;
    };
    MetadataHistory: {
      changedAt: string;
      id: number;
      previous: components["schemas"]["MetadataRecord"];
    };
    MetadataRecord: {
      externalIds: {
        [key: string]: unknown;
      };
      lockedFields: string[];
      metadata: {
        [key: string]: unknown;
      };
      provenance: {
        [key: string]: unknown;
      };
      title: string;
    };
    MetricDefinition: {
      group: string;
      key: string;
      label: string;
    };
    MoveState: "copying" | "publishing" | "cleanup" | "done" | "failed" | "cancelled";
    Movie: {
      artwork?: components["schemas"]["ArtworkRef"] | null;
      availableCount: number;
      editionCount: number;
      externalIds: unknown;
      favorite: boolean;
      genres: string[];
      id: string;
      libraryId: string;
      protected: boolean;
      ratings?: components["schemas"]["TitleRating"][];
      title: string;
      versionCount: number;
      watched: boolean;
      watchlisted: boolean;
      year?: number | null;
    };
    MovieDetail: {
      details?: components["schemas"]["TitleDetails"] | null;
      editions: components["schemas"]["MovieEdition"][];
      extraCount: number;
      metadata?: {
        [key: string]: unknown;
      };
      movie: components["schemas"]["Movie"];
      selectedEditionId?: string | null;
    };
    MovieEdition: {
      availableCount: number;
      id: string;
      name?: string | null;
      resolutions: number[];
      resume?: components["schemas"]["MovieResume"] | null;
      versionCount: number;
      watched: boolean;
    };
    MovieFacets: {
      categories: components["schemas"]["TitleCategory"][];
      genres: string[];
      resolutions: number[];
      tags: string[];
      unavailable: boolean;
      years: number[];
    };
    MovieMatch: {
      edition?: string | null;
      extraType?: components["schemas"]["ExtraType"] | null;
      movieId: string;
    };
    MovieMetadataLinkInput: {
      imdbId?: string | null;
      tmdbId?: string | null;
    };
    MovieMetadataLinks: {
      imdbId?: string | null;
      manual: boolean;
      tmdbId?: string | null;
    };
    MoviePage: {
      items: components["schemas"]["Movie"][];
      nextCursor?: string | null;
    };
    MoviePlayback: {
      plan: components["schemas"]["Decision"];
      position: number;
      version: components["schemas"]["MovieVersion"];
    };
    MoviePlaybackInput: {
      capabilities: components["schemas"]["Capabilities"];
      editionId?: string | null;
      expectedFingerprint?: string | null;
      fileId?: string | null;
      resolution?: number | null;
      resume?: boolean;
      startPosition?: number | null;
    };
    MovieResume: {
      duration: number;
      itemId: string;
      position: number;
      updatedAt: string;
    };
    MovieReview: {
      item: components["schemas"]["Item"];
      reason: string;
    };
    MovieReviewPage: {
      items: components["schemas"]["MovieReview"][];
      nextCursor?: string | null;
    };
    MovieVersion: {
      available: boolean;
      bitrate: number;
      chapterError?: string | null;
      chapters: components["schemas"]["Chapter"][];
      container: string;
      duration: number;
      editionId?: string | null;
      extraType?: components["schemas"]["ExtraType"] | null;
      fileId: string;
      filename: string;
      fingerprint: string;
      height?: number | null;
      item: components["schemas"]["Item"];
      resolution?: number | null;
      size: number;
      tracks: components["schemas"]["Track"][];
      videoCodec?: string | null;
      width?: number | null;
    };
    MovieVersionPage: {
      items: components["schemas"]["MovieVersion"][];
      nextCursor?: string | null;
    };
    MusicArtist: {
      artwork?: components["schemas"]["ArtworkRef"] | null;
      externalId?: string | null;
      id: string;
      identityReview: boolean;
      libraryId: string;
      name: string;
      recordingCount: number;
      releaseCount: number;
      trackCount: number;
    };
    MusicArtistPage: {
      items: components["schemas"]["MusicArtist"][];
      nextCursor?: string | null;
    };
    MusicCredit: {
      artistId: string;
      joinphrase: string;
      name: string;
      position: number;
      role: components["schemas"]["MusicRole"];
    };
    MusicDisc: {
      id: string;
      number?: number | null;
      trackCount: number;
    };
    MusicEntityEdit: {
      overrides: {
        [key: string]: unknown;
      };
      revision: number;
    };
    MusicEntityHistory: {
      changedAt: string;
      id: number;
      next: components["schemas"]["MusicEntityMetadata"];
      previous: components["schemas"]["MusicEntityMetadata"];
      revision: number;
    };
    MusicEntityKind: "artist" | "release";
    MusicEntityMetadata: {
      fields: {
        [key: string]: unknown;
      };
      id: string;
      kind: components["schemas"]["MusicEntityKind"];
      overrides: {
        [key: string]: unknown;
      };
      revision: number;
      sourceFields: {
        [key: string]: unknown;
      };
    };
    MusicEntityRestore: {
      historyId: number;
      revision: number;
    };
    MusicFacets: {
      genres: components["schemas"]["MusicGenre"][];
    };
    MusicGenre: {
      count: number;
      name: string;
    };
    MusicQueue: {
      items: string[];
      position: number;
      repeatMode: string;
      revision: number;
      shuffle: boolean;
      updatedAt?: string | null;
    };
    MusicRelease: {
      artists: components["schemas"]["MusicCredit"][];
      artwork?: components["schemas"]["ArtworkRef"] | null;
      catalogNumber?: string | null;
      discCount: number;
      edition?: string | null;
      externalId?: string | null;
      genres: string[];
      groupId: string;
      id: string;
      label?: string | null;
      libraryId: string;
      title: string;
      trackCount: number;
      year?: number | null;
    };
    MusicReleaseDetail: {
      discs: components["schemas"]["MusicDisc"][];
      release: components["schemas"]["MusicRelease"];
    };
    MusicReleasePage: {
      items: components["schemas"]["MusicRelease"][];
      nextCursor?: string | null;
    };
    MusicRole: "artist" | "album_artist" | "composer" | "performer" | "conductor" | "producer";
    MusicTrack: {
      credits: components["schemas"]["MusicCredit"][];
      discId?: string | null;
      discNumber?: number | null;
      identityReview: boolean;
      item: components["schemas"]["Item"];
      number?: number | null;
      positionLabel?: string | null;
      recordingExternalId?: string | null;
      recordingId: string;
      recordingTitle: string;
      releaseId?: string | null;
    };
    MusicTrackPage: {
      items: components["schemas"]["MusicTrack"][];
      nextCursor?: string | null;
    };
    NamingInput: {
      file: string;
      folder: string;
    };
    NamingPreview: {
      problem?: components["schemas"]["NamingProblem"] | null;
      samples: components["schemas"]["NamingSample"][];
    };
    NamingProblem: {
      code: string;
      detail?: string | null;
      field: string;
    };
    NamingSample: {
      path: string;
    };
    NamingScheme: {
      customized: boolean;
      file: string;
      folder: string;
      kind: string;
      standardFile: string;
      standardFolder: string;
    };
    NamingSettings: {
      schemes: components["schemas"]["NamingScheme"][];
      tokens: components["schemas"]["NamingToken"][];
    };
    NamingToken: {
      episodic: boolean;
      name: string;
    };
    NavigateInput: {
      action: components["schemas"]["Navigation"];
      revision: number;
    };
    Navigation:
      | {
          direction: number;
          ended: boolean;
          type: "advance";
        }
      | {
          position: number;
          type: "select";
        }
      | {
          mode: string;
          type: "repeat";
        }
      | {
          enabled: boolean;
          type: "shuffle";
        };
    NavigationResult: {
      itemId: string | null;
      queue: components["schemas"]["MusicQueue"];
    };
    NextPage: {
      offset: number;
      searchId: string;
    };
    Notification: {
      createdAt: string;
      id: string;
      kind: components["schemas"]["NotificationKind"];
      movieId?: string | null;
      poster?: string | null;
      read: boolean;
      requestId?: string | null;
      seriesId?: string | null;
      text: string;
      title: string;
    };
    NotificationChoices: {
      approval: boolean;
      newEpisode: boolean;
      ready: boolean;
    };
    NotificationKind: "ready" | "new_episode" | "approval" | "sign_in_ending";
    NumberingHint: {
      absoluteEpisodes: number[];
      episodes: number[];
      season?: number | null;
    };
    OfflineCopy: {
      fileId: string;
      itemId: string;
      sourceFingerprint: string;
    };
    OfflineCopyState: {
      itemId: string;
      status: components["schemas"]["OfflineCopyStatus"];
    };
    OfflineCopyStatus: "active" | "changed" | "revoked";
    OfflineDelivery: "original" | "converted";
    OfflineDownload: {
      artworkUrl?: string | null;
      delivery: components["schemas"]["OfflineDelivery"];
      error?: string | null;
      expiresAt: string;
      fileId: string;
      id: string;
      itemId: string;
      mediaUrl?: string | null;
      metadata: components["schemas"]["OfflineMetadata"];
      progress?: number | null;
      size?: number | null;
      sourceFingerprint: string;
      state: components["schemas"]["OfflineState"];
      subtitles: components["schemas"]["OfflineSubtitle"][];
    };
    OfflineInput: {
      capabilities: components["schemas"]["Capabilities"];
      fileId?: string | null;
      itemId: string;
    };
    OfflineMetadata: {
      artist?: string | null;
      disc?: number | null;
      duration: number;
      episode?: number | null;
      kind: string;
      movieId?: string | null;
      overview?: string | null;
      release?: components["schemas"]["OfflineReference"] | null;
      season?: number | null;
      series?: components["schemas"]["OfflineReference"] | null;
      title: string;
      track?: number | null;
      year?: number | null;
    };
    OfflineProgress: {
      duration: number;
      itemId: string;
      position: number;
      updatedAt: string;
      watched: boolean;
    };
    OfflineQuality: "original" | "full_hd" | "hd";
    OfflineReference: {
      id: string;
      title: string;
    };
    OfflineSettings: {
      quality: components["schemas"]["OfflineQuality"];
      smartDownloads: boolean;
      wifiOnly: boolean;
    };
    OfflineState: "preparing" | "ready" | "failed";
    OfflineSubtitle: {
      codec: string;
      forced: boolean;
      id: string;
      language?: string | null;
      title?: string | null;
      url: string;
    };
    OfflineSyncInput: {
      copies: components["schemas"]["OfflineCopy"][];
      progress: components["schemas"]["OfflineProgress"][];
    };
    OfflineSyncResult: {
      copies: components["schemas"]["OfflineCopyState"][];
      progress: components["schemas"]["OfflineProgress"][];
    };
    OperationResult:
      | {
          id: string;
          kind: components["schemas"]["ArtworkKind"];
          type: "artwork_updated";
        }
      | {
          acquisitionId: string;
          requestId: string;
          type: "download_queued";
        }
      | {
          diagnostic: components["schemas"]["Diagnostic"];
          type: "diagnostic";
        }
      | {
          capabilities: components["schemas"]["IndexerCapabilities"];
          type: "capabilities";
        }
      | {
          page: components["schemas"]["SearchPage"];
          type: "search";
        }
      | {
          request: components["schemas"]["RequestState"];
          type: "request";
        }
      | {
          patch: components["schemas"]["Patch"];
          type: "metadata";
        }
      | {
          itemId: string;
          type: "metadata_refreshed";
        }
      | {
          requestId: string;
          search: components["schemas"]["ReleaseSearchResult"];
          type: "release_search";
        };
    OrderDefinition: {
      entries: components["schemas"]["OrderEntry"][];
      name: string;
      revision: number;
    };
    OrderEntry: {
      episodeIds: string[];
      id?: string | null;
      number: number;
      season?: number | null;
      special: boolean;
      title?: string | null;
    };
    OrderSelection: {
      basis?: components["schemas"]["EpisodeOrder"] | null;
      orderId?: string | null;
    };
    OutputLimits: {
      audioBitrate: number;
      audioChannels: number;
      height: number;
      videoBitrate: number;
      width: number;
    };
    Page_Account: {
      items: components["schemas"]["Account"][];
      nextCursor: string | null;
    };
    Page_AuditRecord: {
      items: components["schemas"]["AuditRecord"][];
      nextCursor: string | null;
    };
    Page_AutoRequestRule: {
      items: components["schemas"]["AutoRequestRule"][];
      nextCursor: string | null;
    };
    Page_ConnectedApp: {
      items: components["schemas"]["ConnectedApp"][];
      nextCursor: string | null;
    };
    Page_Device: {
      items: components["schemas"]["Device"][];
      nextCursor: string | null;
    };
    Page_DiscoverGenre: {
      items: components["schemas"]["DiscoverGenre"][];
      nextCursor: string | null;
    };
    Page_EventType: {
      items: components["schemas"]["EventType"][];
      nextCursor: string | null;
    };
    Page_FollowedSeries: {
      items: components["schemas"]["FollowedSeries"][];
      nextCursor: string | null;
    };
    Page_FranchiseSummary: {
      items: components["schemas"]["FranchiseSummary"][];
      nextCursor: string | null;
    };
    Page_Import: {
      items: components["schemas"]["Import"][];
      nextCursor: string | null;
    };
    Page_Integration: {
      items: components["schemas"]["Integration"][];
      nextCursor: string | null;
    };
    Page_Item: {
      items: components["schemas"]["Item"][];
      nextCursor: string | null;
    };
    Page_Library: {
      items: components["schemas"]["Library"][];
      nextCursor: string | null;
    };
    Page_Manifest: {
      items: components["schemas"]["Manifest"][];
      nextCursor: string | null;
    };
    Page_MediaRequest: {
      items: components["schemas"]["MediaRequest"][];
      nextCursor: string | null;
    };
    Page_MetadataHistory: {
      items: components["schemas"]["MetadataHistory"][];
      nextCursor: string | null;
    };
    Page_MusicEntityHistory: {
      items: components["schemas"]["MusicEntityHistory"][];
      nextCursor: string | null;
    };
    Page_Notification: {
      items: components["schemas"]["Notification"][];
      nextCursor: string | null;
    };
    Page_PairingEvent: {
      items: components["schemas"]["PairingEvent"][];
      nextCursor: string | null;
    };
    Page_PersonSummary: {
      items: components["schemas"]["PersonSummary"][];
      nextCursor: string | null;
    };
    Page_PlaybackRecord: {
      items: components["schemas"]["PlaybackRecord"][];
      nextCursor: string | null;
    };
    Page_RemoteReceiver: {
      items: components["schemas"]["RemoteReceiver"][];
      nextCursor: string | null;
    };
    Page_RequestSearch: {
      items: components["schemas"]["RequestSearch"][];
      nextCursor: string | null;
    };
    Page_SearchProvider: {
      items: components["schemas"]["SearchProvider"][];
      nextCursor: string | null;
    };
    Page_SignInProvider: {
      items: components["schemas"]["SignInProvider"][];
      nextCursor: string | null;
    };
    Page_StorageDisk: {
      items: components["schemas"]["StorageDisk"][];
      nextCursor: string | null;
    };
    Page_String: {
      items: components["schemas"]["String"][];
      nextCursor: string | null;
    };
    Page_TelevisionOrder: {
      items: components["schemas"]["TelevisionOrder"][];
      nextCursor: string | null;
    };
    Page_UpcomingEpisode: {
      items: components["schemas"]["UpcomingEpisode"][];
      nextCursor: string | null;
    };
    Page_Upload: {
      items: components["schemas"]["Upload"][];
      nextCursor: string | null;
    };
    Page_Viewer: {
      items: components["schemas"]["Viewer"][];
      nextCursor: string | null;
    };
    Page_WebhookDelivery: {
      items: components["schemas"]["WebhookDelivery"][];
      nextCursor: string | null;
    };
    Page_WebhookSubscription: {
      items: components["schemas"]["WebhookSubscription"][];
      nextCursor: string | null;
    };
    Page_WorkerJob: {
      items: components["schemas"]["WorkerJob"][];
      nextCursor: string | null;
    };
    Page_YoutubeChannel: {
      items: components["schemas"]["YoutubeChannel"][];
      nextCursor: string | null;
    };
    Page_YoutubeVideo: {
      items: components["schemas"]["YoutubeVideo"][];
      nextCursor: string | null;
    };
    PairingApproval: {
      approved: boolean;
    };
    PairingApprovers:
      | {
          mode: "all";
        }
      | {
          accountIds: string[];
          mode: "selected";
        };
    PairingCancelled: {
      cancelled: boolean;
    };
    PairingEvent: {
      accountName?: string | null;
      actorName?: string | null;
      actorProfileName?: string | null;
      deviceName: string;
      event: components["schemas"]["PairingEventKind"];
      id: string;
      occurredAt: string;
      pairingId: string;
      profileName?: string | null;
    };
    PairingEventKind: "started" | "approved" | "denied" | "issued" | "cancelled" | "expired";
    PairingPolicy: {
      approvers: components["schemas"]["PairingApprovers"];
      enabled: boolean;
      revision: number;
    };
    Patch: {
      aliases?: string[];
      attribution: string;
      externalIds: {
        [key: string]: unknown;
      };
      fetchedAt: string;
      fields: {
        [key: string]: unknown;
      };
      provider: string;
      reference: components["schemas"]["Reference"];
    };
    Person: {
      name: string;
      profile?: string | null;
      role?: string | null;
    };
    PersonDetail: {
      name: string;
      profile?: string | null;
      titles: components["schemas"]["PersonTitle"][];
    };
    PersonSummary: {
      name: string;
      profile?: string | null;
      titleCount: number;
    };
    PersonTitle: {
      artwork?: components["schemas"]["ArtworkRef"] | null;
      id: string;
      role?: string | null;
      title: string;
      type: components["schemas"]["PersonTitleType"];
      watched: boolean;
      year?: number | null;
    };
    PersonTitleType: "movie" | "series";
    PinInput: {
      pin: string;
    };
    PinState: {
      pinSet: boolean;
    };
    Plan: {
      accountUrl: string;
      entitlements: string[];
      linked: boolean;
      offers: components["schemas"]["PlanOffer"][];
      plan: string;
      subscription: boolean;
      validUntil?: string | null;
    };
    PlanInput: {
      audioTrack?: number | null;
      capabilities: components["schemas"]["Capabilities"];
      conversion?: components["schemas"]["Conversion"];
      expectedFingerprint?: string | null;
      fileId?: string | null;
      itemId: string;
      musicOnly?: boolean;
      preferredTracks?: boolean;
      startPosition?: number | null;
      subtitleFileId?: string | null;
      subtitleOffsetMs?: number;
      subtitleTrack?: number | null;
      videoTrack?: number | null;
    };
    PlanOffer: {
      amountMinor: number;
      currency: string;
      interval?: string | null;
      kind: string;
      offerId: string;
      plan: string;
    };
    PlannedMove: {
      bytes: number;
      destination: string;
      libraryId: string;
      name: string;
      source: string;
    };
    PlayPurchaseIds: {
      binding: string;
      obfuscatedAccountId: string;
      obfuscatedProfileId: string;
    };
    PlayPurchaseInput: {
      offerId?: string | null;
    };
    PlaybackCommand: {
      command:
        | {
            editionId?: string | null;
            expectedFingerprint?: string | null;
            fileId?: string | null;
            movieId: string;
            resume: boolean;
            startPosition?: number | null;
            type: "movie";
          }
        | {
            order?: components["schemas"]["EpisodeOrder"] | null;
            orderId?: string | null;
            seriesId?: string | null;
            shuffle?: boolean;
            startEpisodeId?: string | null;
            type: "series";
          }
        | {
            itemId: string;
            type: "item";
          }
        | {
            items: string[];
            position: number;
            type: "music";
          }
        | {
            bookId: string;
            type: "book";
          }
        | {
            type: "stop";
          }
        | {
            type: "pause";
          }
        | {
            type: "resume";
          }
        | {
            type: "next";
          }
        | {
            type: "previous";
          }
        | {
            position: number;
            type: "seek";
          }
        | {
            seconds: number;
            type: "skip";
          }
        | {
            level: number;
            type: "volume";
          }
        | {
            track: string;
            type: "audio";
          }
        | {
            track?: string | null;
            type: "subtitles";
          };
    };
    PlaybackLanguages: {
      anime: components["schemas"]["LanguageDefaults"];
      movies: components["schemas"]["LanguageDefaults"];
      series: components["schemas"]["LanguageDefaults"];
    };
    PlaybackRecord: {
      completed: boolean;
      context?: string | null;
      deviceName: string;
      droppedFrames: number;
      duration?: number | null;
      endedAt?: string | null;
      frames: number;
      id: string;
      itemId?: string | null;
      kind: string;
      live: boolean;
      mode: string;
      position: number;
      stallMs: number;
      stalls: number;
      startPosition: number;
      startedAt: string;
      title: string;
      updatedAt: string;
      userAgent?: string | null;
      viewers: string[];
    };
    PlaybackSession: {
      expiresAt: string;
      fileId: string;
      mediaUrl: string;
      plan: components["schemas"]["Decision"];
      previewUrl?: string | null;
      sessionId: string;
      sourceFingerprint: string;
      subtitleUrl?: string | null;
    };
    PlaybackSettings: {
      autoplayNext: boolean;
      bufferAhead: number;
      bufferBehind: number;
      maxQuality: number;
      skipIntros: boolean;
      subtitleColor: components["schemas"]["SubtitleColor"];
      subtitleFont: components["schemas"]["SubtitleFont"];
      subtitlePosition: components["schemas"]["SubtitlePosition"];
      subtitleSize: number;
      subtitleStyle: components["schemas"]["SubtitleStyle"];
    };
    Playlist: {
      hasMore: boolean;
      id: string;
      items: components["schemas"]["Item"][];
      kind: components["schemas"]["PlaylistKind"];
      name: string;
      revision: number;
      rules?: components["schemas"]["SmartPlaylistRules"] | null;
    };
    PlaylistCondition:
      | {
          field: "library";
          id: string;
        }
      | {
          contains: string;
          field: "title";
        }
      | {
          contains: string;
          field: "artist";
          role?: components["schemas"]["MusicRole"] | null;
        }
      | {
          contains: string;
          field: "album";
        }
      | {
          field: "year";
          from?: number | null;
          to?: number | null;
        }
      | {
          field: "favorite";
        };
    PlaylistDefinition:
      | {
          items: string[];
          kind: "manual";
        }
      | {
          kind: "smart";
          rules: components["schemas"]["SmartPlaylistRules"];
        };
    PlaylistInput: {
      definition: components["schemas"]["PlaylistDefinition"];
      name: string;
    };
    PlaylistKind: "manual" | "smart";
    PlaylistMatch: "all" | "any";
    PlaylistPage: {
      items: components["schemas"]["PlaylistSummary"][];
      nextCursor?: string | null;
    };
    PlaylistSummary: {
      id: string;
      kind: components["schemas"]["PlaylistKind"];
      name: string;
      revision: number;
    };
    PlaylistUpdate: {
      definition: components["schemas"]["PlaylistDefinition"];
      name: string;
      revision: number;
    };
    Policy: {
      fields: {
        [key: string]: components["schemas"]["Source"][];
      };
      order: components["schemas"]["Source"][];
    };
    Preferences: {
      name?: string | null;
      unlockMinutes?: number | null;
    };
    Problem: {
      code:
        | "invalid_input"
        | "unauthorized"
        | "forbidden"
        | "not_found"
        | "conflict"
        | "precondition_failed"
        | "rate_limited"
        | "unavailable"
        | "internal";
      detail: string;
      errors?: {
        message: string;
        path: string;
      }[];
      reason?: string;
      requestId: string;
      status: number;
      title: string;
      type: string;
    };
    ProgressInput: {
      duration: number;
      position: number;
      revision: number;
      sequence: number;
      telemetry?: components["schemas"]["ClientTelemetry"] | null;
    };
    ProviderRequestInput: {
      integrationId: string;
      kind: string;
      languages?: string[];
      protected?: boolean;
      reference: components["schemas"]["Reference"];
      resolution?: number | null;
      scope?:
        | {
            type: "title";
          }
        | {
            season: number;
            type: "season";
          }
        | {
            episode: number;
            season: number;
            type: "episode";
          }
        | {
            episode: number;
            type: "absolute_episode";
          };
    };
    ProviderSearchInput: {
      entity?: string | null;
      integrationId: string;
      kind: string;
      locale: string;
      page?: number;
      query: string;
    };
    PurchaseChannel: "web" | "msstore";
    PushOptions: {
      google?: components["schemas"]["GoogleApp"] | null;
      webKey: string;
    };
    PushSubscriptionInput: {
      subscription:
        | {
            auth: string;
            endpoint: string;
            p256dh: string;
            service: "web";
          }
        | {
            installation: string;
            service: "google";
          };
    };
    QueueInput: {
      items: string[];
      position: number;
      repeatMode: string;
      revision: number;
      shuffle: boolean;
    };
    ReadNotifications: {
      marked: number;
    };
    ReasonCount: {
      count: number;
      reason: string;
    };
    ReceiverPlayback: {
      audio: components["schemas"]["ReceiverTrack"][];
      duration?: number | null;
      hasNext: boolean;
      hasPrevious: boolean;
      itemId: string;
      paused: boolean;
      position: number;
      source:
        | {
            editionId?: string | null;
            expectedFingerprint?: string | null;
            fileId?: string | null;
            movieId: string;
            resume: boolean;
            startPosition?: number | null;
            type: "movie";
          }
        | {
            order?: components["schemas"]["EpisodeOrder"] | null;
            orderId?: string | null;
            seriesId?: string | null;
            shuffle?: boolean;
            startEpisodeId?: string | null;
            type: "series";
          }
        | {
            itemId: string;
            type: "item";
          }
        | {
            items: string[];
            position: number;
            type: "music";
          }
        | {
            bookId: string;
            type: "book";
          }
        | {
            type: "stop";
          }
        | {
            type: "pause";
          }
        | {
            type: "resume";
          }
        | {
            type: "next";
          }
        | {
            type: "previous";
          }
        | {
            position: number;
            type: "seek";
          }
        | {
            seconds: number;
            type: "skip";
          }
        | {
            level: number;
            type: "volume";
          }
        | {
            track: string;
            type: "audio";
          }
        | {
            track?: string | null;
            type: "subtitles";
          };
      subtitle?: string | null;
      subtitles: components["schemas"]["ReceiverTrack"][];
      title: string;
      volume?: number | null;
    };
    ReceiverPresence: {
      name: string;
    };
    ReceiverReport: {
      playback?: components["schemas"]["ReceiverPlayback"] | null;
    };
    ReceiverTrack: {
      id: string;
      label: string;
      selected: boolean;
    };
    Recommendation: {
      answer?: components["schemas"]["RecommendationAnswer"] | null;
      error?: string | null;
      id: string;
      state: components["schemas"]["RecommendationState"];
    };
    RecommendationAnswer: {
      integrationId?: string | null;
      intro: string;
      picks: components["schemas"]["RecommendedTitle"][];
      sources: components["schemas"]["WebSource"][];
      understood?: string | null;
    };
    RecommendationKind:
      | "any"
      | "movie"
      | "anime_movie"
      | "series"
      | "anime_series"
      | "book"
      | "song"
      | "playlist";
    RecommendationRequest: {
      kind: components["schemas"]["RecommendationKind"];
      language: string;
      previous?: components["schemas"]["RecommendationTurn"][];
      question: string;
      spoken?: boolean;
    };
    RecommendationState: "running" | "done" | "failed";
    RecommendationTurn: {
      question: string;
      titles?: string[];
    };
    RecommendedKind: "movie" | "series" | "book" | "song";
    RecommendedTitle: {
      book?: components["schemas"]["Book"] | null;
      creator?: string | null;
      discover?: components["schemas"]["DiscoverItem"] | null;
      kind: components["schemas"]["RecommendedKind"];
      movie?: components["schemas"]["Movie"] | null;
      reason: string;
      series?: components["schemas"]["TelevisionSeries"] | null;
      title: string;
      track?: components["schemas"]["RecommendedTrack"] | null;
      year?: number | null;
    };
    RecommendedTrack: {
      artists: string[];
      artwork?: components["schemas"]["ArtworkRef"] | null;
      id: string;
      releaseId?: string | null;
    };
    Reference: {
      entity: string;
      id: string;
      locale: string;
    };
    Refresh: {
      integrationId: string;
      reference: components["schemas"]["Reference"];
    };
    Rejection: {
      reason?: string | null;
    };
    ReleaseAssessment: {
      breakdown?: components["schemas"]["ScoreLine"][];
      coverage?: components["schemas"]["ReleaseCoverage"] | null;
      eligible: boolean;
      format: components["schemas"]["ReleaseFormat"];
      reasons: string[];
      reviewRequired: boolean;
      score: number;
      traits?: components["schemas"]["ReleaseTraits"];
      upgrade?: components["schemas"]["UpgradeComparison"] | null;
    };
    ReleaseAudio:
      | "unknown"
      | "true_hd_atmos"
      | "dts_x"
      | "true_hd"
      | "dts_hd_ma"
      | "flac"
      | "lpcm"
      | "e_ac3_atmos"
      | "dts_hd"
      | "e_ac3"
      | "dts"
      | "ac3"
      | "opus"
      | "aac"
      | "mp3";
    ReleaseCandidate: {
      assessment: components["schemas"]["ReleaseAssessment"];
      createdAt: string;
      id: string;
      indexerId: string;
      release: components["schemas"]["IndexedRelease"];
      searchId: string;
    };
    ReleaseChoice: {
      releaseId: string;
    };
    ReleaseCodec: "unknown" | "av1" | "hevc" | "avc" | "vc1" | "mpeg2";
    ReleaseCoverage: {
      episodes: number;
      missing: number;
    };
    ReleaseFeature:
      | "original_audio"
      | "hdr"
      | "surround_sound"
      | "bluray"
      | "hevc"
      | "trusted_groups"
      | "uncensored"
      | "dual_audio"
      | "dolby_vision"
      | "immersive_audio"
      | "lossless_audio"
      | "season_packs"
      | "smaller_files"
      | "remux"
      | "av1";
    ReleaseFormat: "any" | "flac" | "mp3";
    ReleaseHdr:
      | "sdr"
      | "hlg"
      | "hdr10"
      | "hdr10_plus"
      | "dolby_vision"
      | "dolby_vision_hdr"
      | "dolby_vision_hdr10_plus";
    ReleasePage: {
      cursor: string;
      items: components["schemas"]["ReleaseCandidate"][];
      nextCursor?: string | null;
      search?: components["schemas"]["ReleaseSearchSummary"] | null;
    };
    ReleasePolicy: {
      fallbackAfterHours: number;
      fallbackResolution: number | null;
      format: components["schemas"]["ReleaseFormat"];
      language: string | null;
      preferences: components["schemas"]["ReleasePreferences"];
      resolution: number | null;
      upgrade: components["schemas"]["UpgradeBaseline"] | null;
    };
    ReleasePreferences: {
      blockedGroups?: string[];
      excludedWords?: string[];
      features: components["schemas"]["FeatureChoice"][];
      preferredGroups?: string[];
      preferredLanguages?: string[];
    };
    ReleaseSearchInput: {
      format?: components["schemas"]["ReleaseFormat"];
      indexerId: string;
      query?: string | null;
      resolution?: number | null;
    };
    ReleaseSearchResult: {
      candidates: components["schemas"]["ReleaseCandidate"][];
      id: string;
      nextOffset?: number | null;
      total: number;
    };
    ReleaseSearchSummary: {
      expiresAt: string;
      id: string;
      indexerId: string;
      loaded: number;
      nextOffset?: number | null;
      total: number;
    };
    ReleaseSource:
      | "unknown"
      | "remux"
      | "bluray"
      | "web_dl"
      | "web_rip"
      | "hdtv"
      | "dvd"
      | "pre_release";
    ReleaseTraits: {
      audio: components["schemas"]["ReleaseAudio"];
      channels: string | null;
      codec: components["schemas"]["ReleaseCodec"];
      completeSeries: boolean;
      discImage: boolean;
      edition: string | null;
      episodes: number[];
      group: string | null;
      hardcoded: boolean;
      hdr: components["schemas"]["ReleaseHdr"];
      includesOriginal: boolean;
      languages: string[];
      lastSeason: number | null;
      poorAudio: boolean;
      proper: boolean;
      resolution: number | null;
      season: number | null;
      service: string | null;
      source: components["schemas"]["ReleaseSource"];
      subtitled: boolean;
      threeD: boolean;
      title: string;
      uncensored: boolean;
      upscaled: boolean;
      year: number | null;
    };
    RemoteCommand:
      | {
          editionId?: string | null;
          expectedFingerprint?: string | null;
          fileId?: string | null;
          movieId: string;
          resume: boolean;
          startPosition?: number | null;
          type: "movie";
        }
      | {
          order?: components["schemas"]["EpisodeOrder"] | null;
          orderId?: string | null;
          seriesId?: string | null;
          shuffle?: boolean;
          startEpisodeId?: string | null;
          type: "series";
        }
      | {
          itemId: string;
          type: "item";
        }
      | {
          items: string[];
          position: number;
          type: "music";
        }
      | {
          bookId: string;
          type: "book";
        }
      | {
          type: "stop";
        }
      | {
          type: "pause";
        }
      | {
          type: "resume";
        }
      | {
          type: "next";
        }
      | {
          type: "previous";
        }
      | {
          position: number;
          type: "seek";
        }
      | {
          seconds: number;
          type: "skip";
        }
      | {
          level: number;
          type: "volume";
        }
      | {
          track: string;
          type: "audio";
        }
      | {
          track?: string | null;
          type: "subtitles";
        };
    RemoteCommands: {
      commands: components["schemas"]["RemoteCommand"][];
    };
    RemoteReceiver: {
      id: string;
      local: boolean;
      name: string;
      playback?: components["schemas"]["ReceiverPlayback"] | null;
    };
    RemovedTitles: {
      count: number;
    };
    ReportingPolicy: {
      enabled: boolean;
      metrics: string[];
      reportProblems: boolean;
    };
    RequestActivity: {
      lastSearch?: components["schemas"]["RequestSearchSummary"] | null;
      lastSearchAt?: string | null;
      monitorError?: string | null;
      nextSearchAt?: string | null;
      policy: components["schemas"]["ReleasePolicy"];
      searching: boolean;
      targetLibrary?: string | null;
    };
    RequestAssistant: {
      createdAt: string;
      result?: components["schemas"]["RunResult"] | null;
      summary: string;
      task: components["schemas"]["AssistantTask"];
    };
    RequestDetail: {
      episodes: components["schemas"]["EpisodeProgress"][];
      history: components["schemas"]["RequestHistory"][];
      items: components["schemas"]["Item"][];
      request: components["schemas"]["MediaRequest"];
    };
    RequestDownload: {
      ahead?: number | null;
      downloadId?: string | null;
      downloaded?: number | null;
      library?: string | null;
      percentage?: number | null;
      releaseSize?: number | null;
      releaseTitle?: string | null;
      score?: number | null;
      size?: number | null;
      skipped?: components["schemas"]["SkippedFile"][];
      speed?: number | null;
      status: string;
      traits?: components["schemas"]["ReleaseTraits"] | null;
      waiting?: components["schemas"]["DownloadWait"] | null;
    };
    RequestHistory: {
      createdAt: string;
      id: number;
      reason?: string | null;
      requestId: string;
      status: string;
    };
    RequestInput: {
      episodeNumbers?: number[];
      kind: string;
      languages?: string[];
      protected?: boolean;
      scope?:
        | {
            type: "title";
          }
        | {
            season: number;
            type: "season";
          }
        | {
            episode: number;
            season: number;
            type: "episode";
          }
        | {
            episode: number;
            type: "absolute_episode";
          };
      title: string;
    };
    RequestPolicy: {
      autoApprove: boolean;
      dailyLimit?: number | null;
      profileId: string;
      protected: boolean;
      revision: number;
    };
    RequestPolicyInput: {
      autoApprove: boolean;
      dailyLimit?: number | null;
      revision: number;
    };
    RequestPolicyProfile: {
      accountName: string;
      id: string;
      name: string;
    };
    RequestPolicyProfilePage: {
      items: components["schemas"]["RequestPolicyProfile"][];
      nextCursor?: string | null;
    };
    RequestQuotaUsage: {
      nextAvailableAt?: string | null;
      policy: components["schemas"]["RequestPolicy"];
      remaining?: number | null;
      serverTime: string;
      used: number;
    };
    RequestRelease: {
      date?: string | null;
      homeDate?: string | null;
    };
    RequestScope:
      | {
          type: "title";
        }
      | {
          season: number;
          type: "season";
        }
      | {
          episode: number;
          season: number;
          type: "episode";
        }
      | {
          episode: number;
          type: "absolute_episode";
        };
    RequestSearch: {
      chosen?: string | null;
      createdAt: string;
      found: number;
      id: string;
      indexer: string;
      queries: string[];
      reasons: components["schemas"]["ReasonCount"][];
      releases: components["schemas"]["FoundRelease"][];
      usable: number;
    };
    RequestSearchSummary: {
      found: number;
      reason?: string | null;
      rejected: number;
      usable: number;
    };
    RequestState: {
      id: string;
      status: string;
    };
    RequestSummary: {
      active: number;
      approval: number;
      attention: number;
    };
    RestoreLink: {
      url: string;
    };
    Resume: {
      pin?: string | null;
    };
    ReviewFile: {
      claims: components["schemas"]["FileClaims"];
      episodeMembers?: components["schemas"]["EpisodeCoordinates"][] | null;
      fileIndex: number;
      fingerprint: string;
      metadataFiles?: components["schemas"]["ReviewSubtitle"][] | null;
      numberingHint?: components["schemas"]["NumberingHint"] | null;
      path: string;
      subtitles: components["schemas"]["ReviewSubtitle"][];
    };
    ReviewSubtitle: {
      fingerprint: string;
      path: string;
    };
    Revision: {
      revision: number;
    };
    RevisionCheck: {
      historyId: number;
      revision: number;
    };
    RunOutcome: "balanced" | "window_ended" | "limit_reached" | "stopped" | "failed";
    RunResult:
      | "imported"
      | "rejected"
      | "review"
      | "names_found"
      | "nothing_found"
      | "answered"
      | "passed"
      | "switched"
      | "retried"
      | "waiting";
    ScanSchedule: {
      intervalSeconds: number;
      nextScanAt: string;
      revision: number;
    };
    ScanScheduleInput: {
      intervalSeconds: number;
      revision: number;
    };
    ScoreLine: {
      code: string;
      label?: string | null;
      points: number;
    };
    SearchCapability: {
      available: boolean;
      function: string;
      parameters: string[];
    };
    SearchHit: {
      artist?: string | null;
      author?: string | null;
      disambiguation?: string | null;
      kind: string;
      originalTitle?: string | null;
      provider: string;
      reference: components["schemas"]["Reference"];
      title: string;
      year?: number | null;
    };
    SearchMonitor: {
      automatic?: boolean;
      enabled: boolean;
      generation: string;
      intervalSeconds: number;
      language?: string | null;
      lastError?: string | null;
      lastSearchAt?: string | null;
      nextSearchAt: string;
      policy: components["schemas"]["ReleasePolicy"];
      requestId: string;
    };
    SearchMonitorInput: {
      automatic?: boolean;
      enabled: boolean;
      format?: components["schemas"]["ReleaseFormat"];
      generation?: string | null;
      intervalSeconds: number;
      language?: string | null;
      nextSearchAt?: string | null;
    };
    SearchPage: {
      items: components["schemas"]["SearchHit"][];
      nextPage?: number | null;
      page: number;
    };
    SearchProvider: {
      id: string;
      kinds: string[];
      name: string;
      provider: string;
    };
    SeasonWatched: {
      season: number;
      watched: boolean;
    };
    Section:
      | "movies_tv"
      | "movies_anime"
      | "movies_adult"
      | "movies_hentai"
      | "series_tv"
      | "series_anime"
      | "series_adult"
      | "series_hentai"
      | "books_books"
      | "books_children"
      | "books_comics"
      | "books_manga"
      | "music";
    Segment: {
      end: number;
      kind: components["schemas"]["SegmentKind"];
      start: number;
    };
    SegmentCorrection: {
      credits?: components["schemas"]["SegmentTimes"] | null;
      intro?: components["schemas"]["SegmentTimes"] | null;
    };
    SegmentKind: "recap" | "intro" | "credits";
    SegmentTimes: {
      end: number;
      start: number;
    };
    SelectionKind: "word" | "phrase" | "sentence" | "name" | "reference";
    ServerLoad: {
      cores: number;
      cpu?: number | null;
      load?: number | null;
      memoryTotal?: number | null;
      memoryUsed?: number | null;
    };
    SettingsApproval: {
      pin: string;
    };
    SidecarSubtitle: {
      codec: string;
      default: boolean;
      forced: boolean;
      hearingImpaired: boolean;
      id: string;
      language?: string | null;
      selectable: boolean;
      title: string;
    };
    SignInProvider: {
      clientId: string;
      id: string;
      issuer: string;
      status: string;
    };
    SignInProviderInput: {
      clientId: string;
      clientSecret: string;
      issuer: string;
    };
    SkippedFile: {
      path: string;
      reason: string;
    };
    SmartPlaylistRules: {
      conditions: components["schemas"]["PlaylistCondition"][];
      mode: components["schemas"]["PlaylistMatch"];
    };
    Source: "file" | "provider" | "tags" | "nfo" | "user";
    SpeechSetting: {
      enabled: boolean;
    };
    StorageBalance: {
      disks: components["schemas"]["BalanceDisk"][];
      moves: components["schemas"]["BalanceMove"][];
      nextRunAt?: string | null;
      run?: components["schemas"]["BalanceRun"] | null;
      settings: components["schemas"]["BalanceSettings"];
    };
    StorageDisk: {
      freeBytes: number;
      name: string;
      path: string;
      totalBytes: number;
    };
    StreamEncoding: {
      encodedUntil?: number | null;
      fps?: number | null;
      speed?: number | null;
      state: string;
      updatedAt?: string | null;
    };
    StreamOutput: {
      audioCodec: string;
      delivery: string;
      height: number;
      reasonCodes: string[];
      videoBitrate: number;
      videoCodec: string;
      width: number;
    };
    String: string;
    SubmissionStatus: {
      acquisitionId: string;
      downloadId?: string | null;
      errorCode?: string | null;
      requestId: string;
      status: string;
      title: string;
    };
    SubtitleChoice: {
      subtitleFileId?: string | null;
      track?: number | null;
    };
    SubtitleColor: "white" | "yellow" | "cyan" | "green";
    SubtitleFont: "sans_serif" | "serif" | "monospace";
    SubtitleMode: "off" | "forced" | "foreign" | "always";
    SubtitlePosition: "bottom" | "middle" | "top";
    SubtitleStyle: "outline" | "shadow" | "box" | "system";
    TelevisionEpisode: {
      absoluteNumber?: number | null;
      airDate?: string | null;
      available: boolean;
      displayNumber: number;
      displaySeason?: number | null;
      displayTitle?: string | null;
      id: string;
      metadataProvenance: unknown;
      number?: number | null;
      occurrenceId: string;
      orderEntryId?: string | null;
      releasePending: boolean;
      season?: number | null;
      seriesId: string;
      title?: string | null;
      versions: components["schemas"]["Item"][];
      watched: boolean;
    };
    TelevisionEpisodePage: {
      items: components["schemas"]["TelevisionEpisode"][];
      nextCursor?: string | null;
      orderRevision?: number | null;
    };
    TelevisionExpectedEpisode: {
      absoluteNumber?: number | null;
      airDate?: string | null;
      number?: number | null;
      season?: number | null;
      title?: string | null;
    };
    TelevisionFacets: {
      categories: components["schemas"]["TitleCategory"][];
      genres: string[];
      resolutions: number[];
      tags: string[];
      unavailable: boolean;
    };
    TelevisionHistoryPage: {
      items: components["schemas"]["HistoryEntry"][];
      nextCursor?: number | null;
    };
    TelevisionMatch: {
      absoluteEpisodeNumbers: number[];
      episodeNumbers: number[];
      season?: number | null;
      seriesId?: string | null;
      seriesTitle?: string | null;
    };
    TelevisionNext: {
      episode?: components["schemas"]["TelevisionEpisode"] | null;
      itemId?: string | null;
    };
    TelevisionOrder: {
      entryCount: number;
      id: string;
      name: string;
      revision: number;
      seriesId: string;
    };
    TelevisionReview: {
      item: components["schemas"]["Item"];
      reason: string;
    };
    TelevisionReviewPage: {
      items: components["schemas"]["TelevisionReview"][];
      nextCursor?: string | null;
    };
    TelevisionSeason: {
      episodeCount: number;
      id: string;
      number: number;
      watched: boolean;
    };
    TelevisionSeries: {
      artwork?: components["schemas"]["ArtworkRef"] | null;
      availableCount: number;
      episodeCount: number;
      externalIds: unknown;
      favorite: boolean;
      followed: boolean;
      genres: string[];
      id: string;
      kind: string;
      libraryId: string;
      protected: boolean;
      ratings?: components["schemas"]["TitleRating"][];
      title: string;
      watchedCount: number;
      watchlisted: boolean;
    };
    TelevisionSeriesDetail: {
      details?: components["schemas"]["TitleDetails"] | null;
      metadata?: {
        [key: string]: unknown;
      };
      seasons: components["schemas"]["TelevisionSeason"][];
      selectedOrder: components["schemas"]["OrderSelection"];
      series: components["schemas"]["TelevisionSeries"];
    };
    TelevisionSeriesPage: {
      items: components["schemas"]["TelevisionSeries"][];
      nextCursor?: string | null;
    };
    TelevisionWatched: {
      watched: boolean;
    };
    TitleCategory: "standard" | "anime" | "adult";
    TitleDetails: {
      cast: components["schemas"]["Person"][];
      certification: string | null;
      collection: string | null;
      countries: string[];
      crew: components["schemas"]["Person"][];
      episodes: number | null;
      genres: string[];
      homeReleaseDate: string | null;
      keywords: string[];
      minimumAge: number | null;
      networks: string[];
      originalLanguage: string | null;
      originalTitle: string | null;
      overview: string | null;
      rating: number | null;
      ratings: components["schemas"]["TitleRating"][];
      releaseDate: string | null;
      runtime: number | null;
      seasons: number | null;
      status: string | null;
      studios: string[];
      tagline: string | null;
      trailer: string | null;
      votes: number | null;
    };
    TitleLanguages: {
      audioLanguage?: string | null;
      subtitleLanguage?: string | null;
      subtitleMode?: components["schemas"]["SubtitleMode"] | null;
    };
    TitleRating: {
      scale: number;
      source: string;
      value: number;
      votes?: number | null;
    };
    TitleStateInput: {
      favorite?: boolean | null;
      watched?: boolean | null;
    };
    Track: {
      channels?: number | null;
      codec: string;
      colorTransfer?: string | null;
      commentary: boolean;
      default: boolean;
      dolbyVision: boolean;
      forced: boolean;
      frameRate?: number | null;
      hearingImpaired: boolean;
      height?: number | null;
      index: number;
      kind: string;
      language?: string | null;
      pixelFormat?: string | null;
      profile?: string | null;
      selectable: boolean;
      title?: string | null;
      visualImpaired: boolean;
      width?: number | null;
    };
    TrackChoice: {
      audioTrack?: number | null;
      fileId: string;
      subtitles?: components["schemas"]["SubtitleChoice"] | null;
    };
    Trust:
      | {
          domain: string;
          kind: "verified";
        }
      | {
          kind: "desktop";
        }
      | {
          kind: "unverified";
          redirectHost: string;
        };
    UpcomingEpisode: {
      airDate: string;
      episodeTitle?: string | null;
      id: string;
      number: number;
      poster?: string | null;
      season: number;
      seriesId?: string | null;
      title: string;
      tmdbId: string;
    };
    UpdateSettings: {
      automatic: boolean;
    };
    UpgradeBaseline: {
      bitrateKbps?: number | null;
      breakdown: components["schemas"]["ScoreLine"][];
      codec: components["schemas"]["ReleaseCodec"];
      hdr: components["schemas"]["ReleaseHdr"];
      languages: string[];
      resolution: number;
      score: number;
    };
    UpgradeComparison: {
      bitratePercent?: number | null;
      changes: components["schemas"]["ScoreLine"][];
      gain?: components["schemas"]["UpgradeGain"] | null;
      points: number;
    };
    UpgradeGain: "resolution" | "quality" | "efficiency";
    Upload: {
      chunkBytes: number;
      createdAt: string;
      episode?: number | null;
      errorCode?: string | null;
      id: string;
      itemId?: string | null;
      name: string;
      received: number;
      season?: number | null;
      size: number;
      state: string;
      target: components["schemas"]["UploadTarget"];
    };
    UploadInput: {
      name: string;
      size: number;
      target: components["schemas"]["UploadTarget"];
    };
    UploadTarget:
      | {
          movieId: string;
          type: "movie";
        }
      | {
          seriesId: string;
          type: "series";
        }
      | {
          kind: string;
          protected: boolean;
          tmdbId: string;
          type: "title";
        }
      | {
          category: components["schemas"]["BookCategory"];
          type: "book";
        };
    VersionChoice: {
      fallback: number;
      fallbackAfterHours: number;
      wanted: number;
    };
    VideoQueue: {
      current?: components["schemas"]["VideoQueueEntry"] | null;
      id?: string | null;
      next?: components["schemas"]["VideoQueueEntry"] | null;
      position: number;
      reason?: string | null;
      revision: number;
      series?: components["schemas"]["TelevisionSeries"] | null;
      status: components["schemas"]["VideoQueueStatus"];
      total: number;
    };
    VideoQueueAdvance: {
      completed: boolean;
      control: components["schemas"]["VideoQueueControl"];
      direction: number;
    };
    VideoQueueAttachment: {
      control: components["schemas"]["VideoQueueControl"];
      playbackSessionId: string;
    };
    VideoQueueClaim: {
      queueId: string;
      revision: number;
    };
    VideoQueueControl: {
      leaseId: string;
      queueId: string;
      revision: number;
    };
    VideoQueueEntry: {
      absoluteNumber?: number | null;
      airDate?: string | null;
      episodeId: string;
      itemId?: string | null;
      number?: number | null;
      season?: number | null;
      title?: string | null;
    };
    VideoQueueInput: {
      order?: components["schemas"]["EpisodeOrder"] | null;
      orderId?: string | null;
      orderRevision?: number | null;
      revision: number;
      seriesId: string;
      shuffle?: boolean;
      startEpisodeId?: string | null;
    };
    VideoQueuePlayback: {
      itemId?: string | null;
      leaseId: string;
      queue: components["schemas"]["VideoQueue"];
    };
    VideoQueueStatus: "idle" | "ready" | "playing" | "blocked" | "complete";
    Viewer: {
      avatar?: string | null;
      child: boolean;
      id: string;
      name: string;
    };
    ViewerSelection: {
      accounts: string[];
    };
    Vpn: "none" | "nordvpn" | "wireguard";
    Wanted: {
      revision: number;
      settings: components["schemas"]["WantedSettings"];
    };
    WantedInput: {
      revision: number;
      settings: components["schemas"]["WantedSettings"];
    };
    WantedSettings: {
      preferences: components["schemas"]["ReleasePreferences"];
      upgrades?: boolean;
      versions: components["schemas"]["WantedVersions"];
    };
    WantedVersions: {
      adult?: components["schemas"]["VersionChoice"] | null;
      anime?: components["schemas"]["VersionChoice"] | null;
      default: components["schemas"]["VersionChoice"];
      hentai?: components["schemas"]["VersionChoice"] | null;
      movies?: components["schemas"]["VersionChoice"] | null;
      series?: components["schemas"]["VersionChoice"] | null;
    };
    WatchOrder: {
      groups: components["schemas"]["WatchOrderGroup"][];
      key: string;
      label: string;
    };
    WatchOrderGroup: {
      label?: string | null;
      parts: string[];
    };
    Watched: {
      watched: boolean;
    };
    WatchlistEntry: {
      choice: components["schemas"]["CollectionChoice"];
      id: string;
    };
    WatchlistInput: {
      saved: boolean;
      target:
        | {
            id: string;
            type: "series";
          }
        | {
            id: string;
            type: "movie";
          };
    };
    WatchlistPage: {
      items: components["schemas"]["WatchlistEntry"][];
      nextCursor?: string | null;
    };
    WebSource: {
      title: string;
      url: string;
    };
    WebhookDelivery: {
      attempts: number;
      createdAt: string;
      eventType: "foxytail.media.added" | "foxytail.request.completed" | "foxytail.request.created";
      id: string;
      lastAttemptAt: string | null;
      lastError: string | null;
      lastStatus: number | null;
      status: "pending" | "delivered" | "failed";
    };
    WebhookSubscription: {
      createdAt: string;
      disabled: boolean;
      eventTypes: (
        | "foxytail.media.added"
        | "foxytail.request.completed"
        | "foxytail.request.created"
      )[];
      id: string;
      url: string;
    };
    WebhookSubscriptionInput: {
      eventTypes: (
        | "foxytail.media.added"
        | "foxytail.request.completed"
        | "foxytail.request.created"
      )[];
      url: string;
    };
    WorkerJob: {
      attempts: number;
      errorCode?: string | null;
      id: string;
      kind: string;
      state: string;
    };
    YoutubeAccount: {
      configured: boolean;
      profile?: components["schemas"]["YoutubeProfile"] | null;
      signIn?: components["schemas"]["YoutubeSignIn"] | null;
    };
    YoutubeChannel: {
      avatar?: string | null;
      banner?: string | null;
      description?: string | null;
      handle?: string | null;
      id: string;
      subscriberCount?: number | null;
      title: string;
      videoCount?: number | null;
    };
    YoutubeChannelPage: {
      channel: components["schemas"]["YoutubeChannel"];
      subscribed: boolean;
      videos: components["schemas"]["YoutubeVideoPage"];
    };
    YoutubeChapter: {
      startSeconds: number;
      title: string;
    };
    YoutubeHome: {
      continueWatching: components["schemas"]["YoutubeVideo"][];
      popular: components["schemas"]["YoutubeVideo"][];
    };
    YoutubeLibrary: {
      history: components["schemas"]["YoutubeVideo"][];
      liked: components["schemas"]["YoutubeVideo"][];
      playlists: components["schemas"]["YoutubePlaylist"][];
    };
    YoutubeLive: "none" | "live" | "upcoming";
    YoutubePlaylist: {
      channelId?: string | null;
      channelTitle?: string | null;
      description?: string | null;
      id: string;
      itemCount?: number | null;
      thumbnail?: string | null;
      title: string;
    };
    YoutubePlaylistPage: {
      items: components["schemas"]["YoutubeVideo"][];
      nextCursor?: string | null;
      playlist?: components["schemas"]["YoutubePlaylist"] | null;
    };
    YoutubePlaylists: {
      items: components["schemas"]["YoutubePlaylist"][];
      nextCursor?: string | null;
    };
    YoutubeProfile: {
      avatar?: string | null;
      channelId?: string | null;
      name?: string | null;
    };
    YoutubeProgressInput: {
      durationSeconds?: number | null;
      positionSeconds: number;
    };
    YoutubeRating: "like" | "dislike" | "none";
    YoutubeRatingInput: {
      rating: components["schemas"]["YoutubeRating"];
    };
    YoutubeSearchResults: {
      channels: components["schemas"]["YoutubeChannel"][];
      nextCursor?: string | null;
      playlists: components["schemas"]["YoutubePlaylist"][];
      videos: components["schemas"]["YoutubeVideo"][];
    };
    YoutubeSetup: {
      clientId?: string | null;
      configured: boolean;
    };
    YoutubeSetupInput: {
      clientId: string;
      clientSecret: string;
    };
    YoutubeSignIn: {
      code: string;
      expiresAt: string;
      intervalSeconds: number;
      url: string;
    };
    YoutubeSubscription: {
      subscribed: boolean;
    };
    YoutubeSubscriptionInput: {
      subscribed: boolean;
    };
    YoutubeVideo: {
      channelAvatar?: string | null;
      channelId: string;
      channelTitle: string;
      durationSeconds?: number | null;
      id: string;
      live: components["schemas"]["YoutubeLive"];
      progressSeconds?: number | null;
      publishedAt?: string | null;
      scheduledAt?: string | null;
      thumbnail?: string | null;
      title: string;
      viewCount?: number | null;
      watched: boolean;
    };
    YoutubeVideoDetail: {
      channel: components["schemas"]["YoutubeChannel"];
      chapters: components["schemas"]["YoutubeChapter"][];
      commentCount?: number | null;
      description: string;
      embeddable: boolean;
      likeCount?: number | null;
      moreFromChannel: components["schemas"]["YoutubeVideo"][];
      rating: components["schemas"]["YoutubeRating"];
      subscribed: boolean;
      tags: string[];
      video: components["schemas"]["YoutubeVideo"];
    };
    YoutubeVideoPage: {
      items: components["schemas"]["YoutubeVideo"][];
      nextCursor?: string | null;
    };
  };
  responses: never;
  parameters: never;
  requestBodies: never;
  headers: never;
  pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
  create_access_token: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["AccessTokenInput"];
      };
    };
    responses: {
      201: {
        headers: {
          Location?: string;
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CreatedAccessToken"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_accounts: {
    parameters: {
      query?: {
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Page_Account"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  create_account: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["AccountInput"];
      };
    };
    responses: {
      201: {
        headers: {
          Location?: string;
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Id"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  delete_account: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_account: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["AccountUpdate"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Account"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_account_avatar: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/octet-stream": components["schemas"]["Binary"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Avatar"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  delete_account_avatar: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  delete_account_pin: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_release_submission: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SubmissionStatus"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  cancel_release_submission: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_albums: {
    parameters: {
      query?: {
        query?: string;
        libraryId?: string;
        artistId?: string;
        groupId?: string;
        genre?: string;
        label?: string;
        year?: number;
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["MusicReleasePage"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_music_facets: {
    parameters: {
      query?: {
        libraryId?: string;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["MusicFacets"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_album: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["MusicReleaseDetail"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_album_tracks: {
    parameters: {
      query?: {
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["MusicTrackPage"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  decide_app_authorization: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["AuthorizationDecision"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["DecisionRedirect"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  review_app_authorization: {
    parameters: {
      query: {
        clientId: string;
        redirectUri: string;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ClientReview"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_artists: {
    parameters: {
      query?: {
        query?: string;
        libraryId?: string;
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["MusicArtistPage"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_artist: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["MusicArtist"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  refresh_all_artwork: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ArtworkRefreshStatus"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_artwork_candidates: {
    parameters: {
      query: {
        kind: components["schemas"]["ArtworkKind"];
        integrationId: string;
        entity: string;
        providerId: string;
      };
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ArtworkCandidates"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  choose_artwork: {
    parameters: {
      query: {
        kind: components["schemas"]["ArtworkKind"];
      };
      header?: {
        "Idempotency-Key"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["ArtworkImageInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ArtworkRef"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  delete_artwork: {
    parameters: {
      query: {
        kind: components["schemas"]["ArtworkKind"];
      };
      header?: {
        "If-Match"?: string;
      };
      path: {
        id: string;
        variant: components["schemas"]["ArtworkVariant"];
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  refresh_artwork: {
    parameters: {
      query: {
        kind: components["schemas"]["ArtworkKind"];
      };
      header?: {
        "Idempotency-Key"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ArtworkSelection"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_artwork_selection: {
    parameters: {
      query: {
        kind: components["schemas"]["ArtworkKind"];
      };
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ArtworkSelection"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_artwork_selection: {
    parameters: {
      query: {
        kind: components["schemas"]["ArtworkKind"];
      };
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["ArtworkSelectionInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ArtworkSelectionChanged"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  upload_artwork: {
    parameters: {
      query: {
        kind: components["schemas"]["ArtworkKind"];
        variant: components["schemas"]["ArtworkVariant"];
      };
      header?: {
        "Idempotency-Key"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/octet-stream": components["schemas"]["Binary"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ArtworkRef"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_auto_request_rules: {
    parameters: {
      query?: {
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Page_AutoRequestRule"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  save_auto_request_rule: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["AutoRequestRuleInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["AutoRequestRule"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_my_avatar: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Avatar"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_my_avatar: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/octet-stream": components["schemas"]["Binary"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Avatar"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  delete_my_avatar: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_book_series: {
    parameters: {
      query?: {
        query?: string;
        libraryId?: string;
        category?: components["schemas"]["BookCategory"];
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["BookSeriesPage"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_books: {
    parameters: {
      query?: {
        query?: string;
        libraryId?: string;
        category?: components["schemas"]["BookCategory"];
        author?: string;
        series?: string;
        genres?: string;
        language?: string;
        year?: number;
        publisher?: string;
        status?: "unwatched" | "in_progress" | "watched";
        available?: boolean;
        sort?: "title" | "author" | "series" | "added" | "recent" | "year_desc";
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["BookPage"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_book_facets: {
    parameters: {
      query?: {
        libraryId?: string;
        category?: components["schemas"]["BookCategory"];
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["BookFacets"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_book: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["BookDetail"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_book_progress: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["BookProgressInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["BookProgress"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  delete_book_progress: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  ask_about_book: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["AssistanceRequest"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Assistance"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_book_answer: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
        questionId: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Assistance"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_book_text: {
    parameters: {
      query: {
        file: string;
      };
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["BookText"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_collections: {
    parameters: {
      query?: {
        libraryId?: string;
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CollectionPage"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  create_collection: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["CollectionInput"];
      };
    };
    responses: {
      201: {
        headers: {
          Location?: string;
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Collection"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  search_collection_choices: {
    parameters: {
      query: {
        libraryId?: string;
        kind: "movie" | "series" | "music" | "book" | "adult";
        query?: string;
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CollectionChoicePage"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  delete_collection: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["CollectionRevision"];
      };
    };
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_collection: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["CollectionName"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Collection"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_collection_entries: {
    parameters: {
      query?: {
        cursor?: string;
        revision?: number;
        limit?: number;
      };
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CollectionEntryPage"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  change_collection_entries: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["CollectionEdit"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Collection"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_connected_apps: {
    parameters: {
      query?: {
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Page_ConnectedApp"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_connected_app_audit_records: {
    parameters: {
      query?: {
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Page_AuditRecord"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_continue_watching: {
    parameters: {
      query?: {
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Page_Item"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  dismiss_continue_watching: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  create_device_invitation: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      201: {
        headers: {
          Location?: string;
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Invitation"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  claim_device_invitation: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["Claim"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["DeviceAuthorization"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_device_invitation: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["InvitationReview"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  cancel_device_invitation: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  approve_device_pairing: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["Approval"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["PairingApproval"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  cancel_device_pairing: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["Cancellation"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["PairingCancelled"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_device_pairing: {
    parameters: {
      query: {
        code: string;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["DeviceReview"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_current_device_settings: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["DeviceSettings"] | null;
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  report_device_settings: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["DeviceSettingsReport"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["DeviceSettings"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_devices: {
    parameters: {
      query?: {
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Page_Device"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  sign_out_device: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_device: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["DeviceConfiguration"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["DeviceConfiguration"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_device_settings: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["DeviceSettings"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_device_settings: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["DeviceSettingsSections"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["DeviceSettings"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_disks: {
    parameters: {
      query?: {
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Page_StorageDisk"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_disk_folders: {
    parameters: {
      query: {
        disk: string;
        path?: string;
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Page_String"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  reconnect_download_client: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["DownloaderSettings"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_download_queue: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Downloads"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  control_download: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["Action"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["DownloadControl"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_import_review: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        downloadId: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ImportReview"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_episode_order: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["OrderDefinition"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  delete_episode_order: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_episode_order: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["OrderDefinition"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["OrderDefinition"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_episode_order_history: {
    parameters: {
      query?: {
        cursor?: number;
        limit?: number;
      };
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["TelevisionHistoryPage"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  restore_episode_order: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["RevisionCheck"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["OrderDefinition"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  mark_episode_watched: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["TelevisionWatched"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["TelevisionWatched"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_event_types: {
    parameters: {
      query?: {
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Page_EventType"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  discover_titles: {
    parameters: {
      query: {
        kind: string;
        category?: components["schemas"]["BookCategory"];
        list?: string;
        query?: string;
        genre?: string;
        keyword?: string;
        year?: number;
        sort?: string;
        language?: string;
        locales?: string;
        cursor?: string;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["DiscoverPage"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_followed_series: {
    parameters: {
      query?: {
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Page_FollowedSeries"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  follow_series: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["FollowSeriesInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["FollowedSeries"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  unfollow_series: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path: {
        tmdbId: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_franchises: {
    parameters: {
      query?: {
        movieId?: string;
        seriesId?: string;
        query?: string;
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Page_FranchiseSummary"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_franchise: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["FranchiseDetail"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_franchise_auto_request: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["FranchiseAutoRequestInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["FranchiseAutoRequest"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_genres: {
    parameters: {
      query: {
        kind: string;
        category?: components["schemas"]["BookCategory"];
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Page_DiscoverGenre"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_imports: {
    parameters: {
      query?: {
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Page_Import"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  create_import: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["ImportInput"];
      };
    };
    responses: {
      201: {
        headers: {
          Location?: string;
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Id"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  retry_import: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Import"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_integrations: {
    parameters: {
      query?: {
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Page_Integration"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  create_integration: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["IntegrationInput"];
      };
    };
    responses: {
      201: {
        headers: {
          Location?: string;
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Id"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  delete_integration: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_integration: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["IntegrationUpdate"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Integration"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  check_indexer_capabilities: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      202: {
        headers: {
          Location?: string;
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Job"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  set_integration_enabled: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["IntegrationState"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["IntegrationState"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  fetch_provider_metadata: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["Reference"];
      };
    };
    responses: {
      202: {
        headers: {
          Location?: string;
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Job"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  test_integration: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      202: {
        headers: {
          Location?: string;
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Job"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  search_library: {
    parameters: {
      query?: {
        query?: string;
        libraryId?: string;
        section?:
          | "movies"
          | "movies/tv"
          | "movies/anime"
          | "series"
          | "series/tv"
          | "series/anime"
          | "books"
          | "music"
          | "adult";
        sort?: "added" | "title" | "year" | "listed";
        cursor?: string;
        limit?: number;
        favorites?: boolean;
        continueWatching?: boolean;
        unwatched?: boolean;
        watchlist?: boolean;
        collectionId?: string;
        groupTitles?: boolean;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CatalogPage"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_item: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Item"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_item: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["MetadataEdit"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Item"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  add_favorite: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Favorite"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  remove_favorite: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  choose_item_languages: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["TrackChoice"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["TrackChoice"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  match_movie: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["MovieMatch"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["MovieMatch"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  match_series: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["TelevisionMatch"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["TelevisionMatch"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_item_metadata: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["MetadataRecord"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_metadata_history: {
    parameters: {
      query?: {
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Page_MetadataHistory"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  delete_metadata_override: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path: {
        id: string;
        field: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  refresh_metadata: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["Refresh"];
      };
    };
    responses: {
      202: {
        headers: {
          Location?: string;
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Job"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  restore_metadata: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["HistoryChoice"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["MetadataRecord"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_item_tracks: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ItemTracks"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  mark_watched: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["Watched"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Watched"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_job: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Job"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  cancel_job: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_libraries: {
    parameters: {
      query?: {
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Page_Library"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  create_library: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["LibraryInput"];
      };
    };
    responses: {
      201: {
        headers: {
          Location?: string;
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Id"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  delete_library: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_library: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["LibraryUpdate"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Library"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  add_library_folder: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["LibraryRootInput"];
      };
    };
    responses: {
      201: {
        headers: {
          Location?: string;
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Library"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  delete_library_folder: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path: {
        id: string;
        folderId: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  import_library_catalog: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["CatalogImportInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CatalogImportResult"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_metadata_policy: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Policy"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_metadata_policy: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["Policy"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Policy"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  scan_library: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["JobId"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_scan_schedule: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ScanSchedule"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_scan_schedule: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["ScanScheduleInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ScanSchedule"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  import_licence: {
    parameters: {
      query?: {
        channel?: "web" | "msstore" | "google-play";
      };
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["LicenceFileInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Plan"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_me: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Identity"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_me: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["Preferences"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Identity"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  correct_segments: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["SegmentCorrection"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SegmentCorrection"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  detect_segments: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_metadata_providers: {
    parameters: {
      query?: {
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Page_Manifest"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_metadata_credits: {
    parameters: {
      query?: {
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Page_Manifest"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_movies: {
    parameters: {
      query?: {
        query?: string;
        libraryId?: string;
        cursor?: string;
        limit?: number;
        sort?:
          | "title"
          | "added"
          | "watched"
          | "year"
          | "runtime"
          | "rating_tmdb"
          | "rating_imdb"
          | "rating_rotten_tomatoes"
          | "rating_metacritic"
          | "rating_median"
          | "rating_critics"
          | "rating_audience";
        order?: "asc" | "desc";
        genres?: string;
        tags?: string;
        related?: string;
        yearMin?: number;
        yearMax?: number;
        status?: "unwatched" | "in_progress" | "watched";
        available?: boolean;
        resolution?: number;
        refine?: string;
        category?: components["schemas"]["TitleCategory"];
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["MoviePage"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_movie_facets: {
    parameters: {
      query?: {
        libraryId?: string;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["MovieFacets"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_movie_reviews: {
    parameters: {
      query?: {
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["MovieReviewPage"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_movie: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["MovieDetail"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  select_movie_edition: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["EditionPreference"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["EditionPreference"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  delete_movie_files: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  delete_movie_file: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path: {
        id: string;
        fileId: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_movie_languages: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["TitleLanguages"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  forget_movie_languages: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_movie_metadata_links: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["MovieMetadataLinks"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_movie_metadata_links: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["MovieMetadataLinkInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["MovieMetadataLinks"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  reset_movie_metadata_links: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  resolve_movie_playback: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["MoviePlaybackInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["MoviePlayback"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_movie_state: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["TitleStateInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["TitleStateInput"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_movie_versions: {
    parameters: {
      query?: {
        editionId?: string;
        extras?: boolean;
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["MovieVersionPage"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_music_metadata: {
    parameters: {
      query: {
        kind: components["schemas"]["MusicEntityKind"];
      };
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["MusicEntityMetadata"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_music_metadata: {
    parameters: {
      query: {
        kind: components["schemas"]["MusicEntityKind"];
      };
      header?: {
        "If-Match"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["MusicEntityEdit"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["MusicEntityMetadata"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_music_metadata_history: {
    parameters: {
      query: {
        kind: components["schemas"]["MusicEntityKind"];
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Page_MusicEntityHistory"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  restore_music_metadata: {
    parameters: {
      query: {
        kind: components["schemas"]["MusicEntityKind"];
      };
      header?: {
        "Idempotency-Key"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["MusicEntityRestore"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["MusicEntityMetadata"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_music_queue_tracks: {
    parameters: {
      query?: {
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CatalogPage"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_music_queue: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["MusicQueue"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  set_music_queue: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["QueueInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["MusicQueue"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  navigate_music_queue: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["NavigateInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["NavigationResult"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_naming_scheme: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path: {
        kind: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["NamingInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["NamingSettings"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  preview_naming_scheme: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path: {
        kind: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["NamingInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["NamingPreview"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_new_episodes: {
    parameters: {
      query?: {
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Page_Item"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_notifications: {
    parameters: {
      query?: {
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Page_Notification"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  mark_notifications_read: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ReadNotifications"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  create_offline_download: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["OfflineInput"];
      };
    };
    responses: {
      201: {
        headers: {
          Location?: string;
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["OfflineDownload"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  sync_offline_downloads: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["OfflineSyncInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["OfflineSyncResult"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  delete_offline_download: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  complete_offline_download: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Id"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_pairing_events: {
    parameters: {
      query?: {
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Page_PairingEvent"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  search_people: {
    parameters: {
      query: {
        query: string;
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Page_PersonSummary"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_person: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        name: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["PersonDetail"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_person_details: {
    parameters: {
      query: {
        name: string;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["DiscoverPerson"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  create_plan_checkout: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["CheckoutInput"];
      };
    };
    responses: {
      201: {
        headers: {
          Location?: string;
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Checkout"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_plan_checkout: {
    parameters: {
      query?: {
        channel?: "web" | "msstore" | "google-play";
      };
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CheckoutProgress"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_plan: {
    parameters: {
      query?: {
        channel?: "web" | "msstore" | "google-play";
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Plan"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  refresh_plan: {
    parameters: {
      query?: {
        channel?: "web" | "msstore" | "google-play";
      };
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Plan"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  restore_plan: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["RestoreLink"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  create_play_purchase: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["PlayPurchaseInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["PlayPurchaseIds"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  plan_playback: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["PlanInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Decision"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  start_playback_session: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["PlanInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["PlaybackSession"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  stop_playback_session: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  report_playback_progress: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["ProgressInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Revision"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  renew_playback_session: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Expiry"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_playlists: {
    parameters: {
      query?: {
        query?: string;
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["PlaylistPage"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  create_playlist: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["PlaylistInput"];
      };
    };
    responses: {
      201: {
        headers: {
          Location?: string;
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Id"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_playlist: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Playlist"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  delete_playlist: {
    parameters: {
      query: {
        revision: number;
      };
      header?: {
        "If-Match"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_playlist: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["PlaylistUpdate"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Playlist"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_plays: {
    parameters: {
      query?: {
        account?: string;
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Page_PlaybackRecord"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_profiles: {
    parameters: {
      query?: {
        query?: string;
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["RequestPolicyProfilePage"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_request_policy: {
    parameters: {
      query?: {
        protected?: boolean;
      };
      header?: never;
      path: {
        profileId: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["RequestPolicy"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_request_policy: {
    parameters: {
      query?: {
        protected?: boolean;
      };
      header?: never;
      path: {
        profileId: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["RequestPolicyInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["RequestPolicy"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  lock_protected_content: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Lock"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  unlock_protected_content: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["PinInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Expiry"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_push_options: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["PushOptions"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  register_push_subscription: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["PushSubscriptionInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["PushSubscriptionInput"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  delete_push_subscription: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  ask_for_recommendations: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["RecommendationRequest"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Recommendation"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_recommendations: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Recommendation"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_playback_devices: {
    parameters: {
      query?: {
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Page_RemoteReceiver"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  receive_remote_commands: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["ReceiverPresence"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["RemoteCommands"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  report_remote_playback: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["ReceiverReport"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ReceiverReport"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  control_playback: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["PlaybackCommand"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["PlaybackCommand"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  count_removed_titles: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["RemovedTitles"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  purge_removed_titles: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_requests: {
    parameters: {
      query?: {
        query?: string;
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Page_MediaRequest"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  create_request: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["RequestInput"];
      };
    };
    responses: {
      201: {
        headers: {
          Location?: string;
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["MediaRequest"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  request_title: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["ProviderRequestInput"];
      };
    };
    responses: {
      202: {
        headers: {
          Location?: string;
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Job"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_request_quota: {
    parameters: {
      query?: {
        protected?: boolean;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["RequestQuotaUsage"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_request_summary: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["RequestSummary"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_request: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["RequestDetail"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  approve_request: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["RequestState"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  cancel_request: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["RequestState"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  download_release: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["ReleaseChoice"];
      };
    };
    responses: {
      202: {
        headers: {
          Location?: string;
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Job"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  find_more_releases: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["NextPage"];
      };
    };
    responses: {
      202: {
        headers: {
          Location?: string;
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Job"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  find_releases: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["ReleaseSearchInput"];
      };
    };
    responses: {
      202: {
        headers: {
          Location?: string;
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Job"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  reject_request: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["Rejection"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["RequestState"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_release_searches: {
    parameters: {
      query?: {
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Page_RequestSearch"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_releases: {
    parameters: {
      query?: {
        searchId?: string;
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ReleasePage"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  retry_request: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["RequestState"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_search_monitor: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SearchMonitor"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_search_monitor: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["SearchMonitorInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SearchMonitor"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_series: {
    parameters: {
      query?: {
        query?: string;
        libraryId?: string;
        cursor?: string;
        limit?: number;
        sort?:
          | "title"
          | "added"
          | "watched"
          | "year"
          | "runtime"
          | "rating_tmdb"
          | "rating_imdb"
          | "rating_rotten_tomatoes"
          | "rating_metacritic"
          | "rating_median"
          | "rating_critics"
          | "rating_audience";
        order?: "asc" | "desc";
        genres?: string;
        tags?: string;
        related?: string;
        category?: components["schemas"]["TitleCategory"];
        status?: "unwatched" | "in_progress" | "watched";
        available?: boolean;
        resolution?: number;
        refine?: string;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["TelevisionSeriesPage"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_series_facets: {
    parameters: {
      query?: {
        libraryId?: string;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["TelevisionFacets"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_series_reviews: {
    parameters: {
      query?: {
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["TelevisionReviewPage"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_series: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["TelevisionSeriesDetail"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_episodes: {
    parameters: {
      query?: {
        season?: number;
        order?: components["schemas"]["EpisodeOrder"];
        orderId?: string;
        orderRevision?: number;
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["TelevisionEpisodePage"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_expected_episodes: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ExpectedCatalog"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_expected_episodes: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["ExpectedCatalog"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ExpectedCatalog"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_expected_episode_history: {
    parameters: {
      query?: {
        cursor?: number;
        limit?: number;
      };
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["TelevisionHistoryPage"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_series_languages: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["TitleLanguages"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  forget_series_languages: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_next_episode: {
    parameters: {
      query?: {
        order?: components["schemas"]["EpisodeOrder"];
        orderId?: string;
        orderRevision?: number;
      };
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["TelevisionNext"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  select_episode_order: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["OrderSelection"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["OrderSelection"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  search_order_members: {
    parameters: {
      query?: {
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["EpisodeChoicePage"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_episode_orders: {
    parameters: {
      query?: {
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Page_TelevisionOrder"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  create_episode_order: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["OrderDefinition"];
      };
    };
    responses: {
      201: {
        headers: {
          Location?: string;
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["TelevisionOrder"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  restore_expected_episodes: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["RevisionCheck"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ExpectedCatalog"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  mark_season_watched: {
    parameters: {
      query?: {
        order?: components["schemas"]["EpisodeOrder"];
        orderId?: string;
        orderRevision?: number;
      };
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["SeasonWatched"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SeasonWatched"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_series_state: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["TitleStateInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["TitleStateInput"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  lock_session: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Lock"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  resume_session: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["Resume"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Identity"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_session_viewers: {
    parameters: {
      query?: {
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Page_Viewer"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  choose_session_viewers: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["ViewerSelection"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Identity"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  approve_settings: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["SettingsApproval"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Expiry"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_appearance: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Appearance"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_appearance: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["AppearanceInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Appearance"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_artwork_refresh: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ArtworkRefreshStatus"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_artwork_refresh: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["ArtworkRefreshPolicy"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ArtworkRefreshStatus"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_download_space: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["DownloaderSpaceUpdate"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["DownloaderSettings"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_downloader_settings: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["DownloaderSettings"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_downloader_settings: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["DownloaderUpdate"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["DownloaderSettings"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_google_push_setup: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["GooglePushSetup"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_google_push_setup: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["GooglePushSetupInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["GooglePushSetup"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  delete_google_push_setup: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_home_layout: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["HomeLayout"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_home_layout: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["HomeLayoutInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["HomeLayout"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_indexer_priority: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["IndexerPriorityInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["IndexerPriorityInput"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_mimorii_connection: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ConnectionStatus"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  connect_mimorii: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["Enrollment"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ConnectionStatus"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  disconnect_mimorii: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_mimorii_reporting: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["ReportingPolicy"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ConnectionStatus"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_naming_settings: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["NamingSettings"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_notification_choices: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["NotificationChoices"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_notification_choices: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["NotificationChoices"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["NotificationChoices"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_pairing_policy: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["PairingPolicy"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_pairing_policy: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["PairingPolicy"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["PairingPolicy"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_playback_cache: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CacheStatus"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_playback_cache: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["CachePolicy"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CachePolicy"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_playback_languages: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["PlaybackLanguages"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_playback_languages: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["PlaybackLanguages"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["PlaybackLanguages"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  set_protected_pin: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["PinInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["PinState"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_speech_settings: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["SpeechSetting"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SpeechSetting"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_storage_balance: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["StorageBalance"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_storage_balance: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["BalanceSettings"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["BalanceSettings"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_wanted_settings: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Wanted"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_wanted_settings: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["WantedInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Wanted"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_youtube_setup: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["YoutubeSetup"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_youtube_setup: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["YoutubeSetupInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["YoutubeSetup"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  delete_youtube_setup: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_youtube_account: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["YoutubeAccount"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  sign_out_youtube: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_sign_in_providers: {
    parameters: {
      query?: {
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Page_SignInProvider"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  save_sign_in_provider: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["SignInProviderInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SignInProvider"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  delete_sign_in_provider: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  warm_up_speech: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SpeechSetting"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  preview_storage_balance: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["BalancePlan"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  start_storage_balance: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["StorageBalance"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  stop_storage_balance: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["StorageBalance"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_active_streams: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["ActivityOverview"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_title_details: {
    parameters: {
      query: {
        kind: string;
        category?: components["schemas"]["BookCategory"];
        id: string;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["DiscoverDetails"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_title_providers: {
    parameters: {
      query?: {
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Page_SearchProvider"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  find_titles: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["ProviderSearchInput"];
      };
    };
    responses: {
      202: {
        headers: {
          Location?: string;
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Job"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_upcoming_episodes: {
    parameters: {
      query?: {
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Page_UpcomingEpisode"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_uploads: {
    parameters: {
      query?: {
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Page_Upload"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  create_upload: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["UploadInput"];
      };
    };
    responses: {
      201: {
        headers: {
          Location?: string;
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Upload"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_upload: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Upload"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  cancel_upload: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  set_upload_episode: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["EpisodeInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Upload"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  attach_video_queue: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["VideoQueueAttachment"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["VideoQueue"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  claim_video_queue: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["VideoQueueClaim"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["VideoQueuePlayback"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_video_queue: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["VideoQueue"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  set_video_queue: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["VideoQueueInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["VideoQueue"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  navigate_video_queue: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["VideoQueueAdvance"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["VideoQueuePlayback"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_watchlist: {
    parameters: {
      query?: {
        libraryId?: string;
        kind?: "movie" | "series";
        query?: string;
        available?: boolean;
        sort?: "added" | "title";
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["WatchlistPage"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  save_watchlist_entry: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["WatchlistInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["WatchlistInput"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  redeliver_webhook_delivery: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["WebhookDelivery"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_webhook_subscriptions: {
    parameters: {
      query?: {
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Page_WebhookSubscription"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  create_webhook_subscription: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["WebhookSubscriptionInput"];
      };
    };
    responses: {
      201: {
        headers: {
          Location?: string;
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CreatedWebhookSubscription"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  delete_webhook_subscription: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_webhook_deliveries: {
    parameters: {
      query?: {
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Page_WebhookDelivery"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_worker_jobs: {
    parameters: {
      query?: {
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Page_WorkerJob"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_youtube_channel: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["YoutubeChannelPage"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_youtube_channel_playlists: {
    parameters: {
      query?: {
        cursor?: string;
      };
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["YoutubePlaylists"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  update_youtube_subscription: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["YoutubeSubscriptionInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["YoutubeSubscription"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_youtube_channel_videos: {
    parameters: {
      query?: {
        kind?: "videos" | "shorts" | "live";
        cursor?: string;
      };
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["YoutubeVideoPage"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_youtube_playlist: {
    parameters: {
      query?: {
        cursor?: string;
      };
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["YoutubePlaylistPage"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  start_youtube_sign_in: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["YoutubeAccount"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  cancel_youtube_sign_in: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  poll_youtube_sign_in: {
    parameters: {
      query?: never;
      header?: {
        "Idempotency-Key"?: string;
      };
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["YoutubeAccount"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_youtube_subscriptions: {
    parameters: {
      query?: {
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Page_YoutubeChannel"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_youtube_feed: {
    parameters: {
      query?: {
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Page_YoutubeVideo"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  list_youtube_history: {
    parameters: {
      query?: {
        cursor?: string;
        limit?: number;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Page_YoutubeVideo"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_youtube_home: {
    parameters: {
      query?: {
        region?: string;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["YoutubeHome"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_youtube_library: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["YoutubeLibrary"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  find_youtube_videos: {
    parameters: {
      query: {
        q: string;
        cursor?: string;
      };
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["YoutubeSearchResults"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  get_youtube_video: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["YoutubeVideoDetail"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  save_youtube_progress: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["YoutubeProgressInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["YoutubeProgressInput"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  delete_youtube_progress: {
    parameters: {
      query?: never;
      header?: {
        "If-Match"?: string;
      };
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      204: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
  rate_youtube_video: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["YoutubeRatingInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["YoutubeRatingInput"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/problem+json": components["schemas"]["Problem"];
        };
      };
    };
  };
}
