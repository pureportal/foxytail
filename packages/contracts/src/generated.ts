export interface paths {
  "/.well-known/media-platform": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["discovery"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/accounts": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["auth_accounts"];
    put?: never;
    post: operations["auth_create_account"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/accounts/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    delete: operations["auth_delete_account"];
    options?: never;
    head?: never;
    patch: operations["auth_update_account"];
    trace?: never;
  };
  "/api/v1/accounts/{id}/avatar": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["auth_update_account_avatar"];
    post?: never;
    delete: operations["auth_remove_account_avatar"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/accounts/{id}/password": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["auth_reset_account_password"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/accounts/{id}/pin": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    delete: operations["auth_clear_account_pin"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/acquisitions/{id}/submission": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["download_submission"];
    put?: never;
    post?: never;
    delete: operations["download_submission_cancel"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/activity/history": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["activity_history"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/activity/streams": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["activity_streams"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/ai": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["ai_overview"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/ai/active": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["ai_activate"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/ai/autopilot": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["ai_autopilot"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/ai/connections": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["ai_connect"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/ai/connections/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    delete: operations["ai_disconnect"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/ai/connections/{id}/code": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["ai_sign_in_code"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/ai/history": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["ai_history"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/app-updates/android/{variant}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["androidAppUpdate"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/app-updates/android/{variant}/{version}/apk": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["downloadAndroidAppUpdate"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/app-updates/windows/{installer}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["windowsAppUpdate"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/app-updates/windows/{installer}/{version}/installer": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["downloadWindowsAppUpdate"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/artwork/{kind}/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["artwork_get"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/artwork/{kind}/{id}/images": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["artwork_candidates"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/artwork/{kind}/{id}/images/{variant}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["artwork_choose_image"];
    post?: never;
    delete: operations["artwork_remove_image"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/artwork/{kind}/{id}/images/{variant}/upload": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["artwork_upload_image"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/artwork/{kind}/{id}/refresh": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["artwork_refresh_one"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/artwork/{kind}/{id}/selection": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["artwork_selection"];
    put: operations["artwork_select"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/auth/api-tokens": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["auth_create_api_token"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/auth/approve": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["auth_approve_settings"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/auth/device/approve": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["pairing_approve"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/auth/device/cancel": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["pairing_cancel"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/auth/device/challenge": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["pairing_challenge"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/auth/device/invitations": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["pairing_invitation_create"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/auth/device/invitations/claim": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["pairing_invitation_claim"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/auth/device/invitations/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["pairing_invitation_review"];
    put?: never;
    post?: never;
    delete: operations["pairing_invitation_cancel"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/auth/device/poll": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["pairing_poll"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/auth/device/refresh": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["pairing_refresh"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/auth/device/start": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["pairing_start"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/auth/login": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["auth_login"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/auth/logout": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["auth_logout"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/auth/me": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["auth_me"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch: operations["auth_update_me"];
    trace?: never;
  };
  "/api/v1/auth/me/avatar": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["auth_avatar"];
    put: operations["auth_update_avatar"];
    post?: never;
    delete: operations["auth_remove_avatar"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/auth/refresh": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["auth_refresh"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/auth/session/lock": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["auth_lock_session"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/auth/session/resume": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["auth_resume_session"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/auth/session/viewers": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["auth_session_viewers"];
    put: operations["auth_choose_viewers"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/auto-requests": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["auto_requests"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/auto-requests/{kind}/{list}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["auto_requests_update"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/books": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["books_list"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/books/facets": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["books_facets"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/books/series": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["books_series"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/books/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["books_detail"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/books/{id}/assistant": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["books_assistant_ask"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/books/{id}/assistant/{request}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["books_assistant_answer"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/books/{id}/files/{file}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["books_file"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head: operations["books_file_head"];
    patch?: never;
    trace?: never;
  };
  "/api/v1/books/{id}/files/{file}/pages/{page}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["books_page"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/books/{id}/files/{file}/text": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["books_text"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/books/{id}/progress": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["books_save_progress"];
    post?: never;
    delete: operations["books_clear_progress"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/collections": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["collections_list"];
    put?: never;
    post: operations["collections_create"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/collections/choices": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["collections_choices"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/collections/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["collections_rename"];
    post?: never;
    delete: operations["collections_delete"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/collections/{id}/entries": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["collections_entries"];
    put?: never;
    post: operations["collections_edit"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/continue-watching": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["catalog_continue_watching"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/continue-watching/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    delete: operations["catalog_dismiss_continue_watching"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/device/settings": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["device_settings_current"];
    put: operations["device_settings_report"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/devices": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["pairing_devices"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/devices/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["pairing_configure_device"];
    post?: never;
    delete: operations["pairing_revoke"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/devices/{id}/settings": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["device_settings_inspect"];
    put: operations["device_settings_update"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/discover": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["discover_browse"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/discover/details": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["discover_details"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/discover/genres": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["discover_genres"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/discover/images/{size}/{file}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["discover_image"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/downloader": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["downloader_settings"];
    put: operations["downloader_update"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/downloader/reconnect": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["downloader_reconnect"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/downloader/space": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["downloader_space_update"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/downloads": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["downloads_list"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/downloads/action": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["downloads_action"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/downloads/{download_id}/import-review": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["acquisition_import_review"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/events": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["requests_events"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/franchises": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["franchises_list"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/franchises/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["franchises_detail"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/franchises/{id}/auto-request": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["franchises_auto_request"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/imports": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["imports_list"];
    put?: never;
    post: operations["imports_create"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/imports/{id}/retry": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["imports_retry"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/indexer-priority": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["indexer_priority_update"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/integrations": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["integrations_list"];
    put?: never;
    post: operations["integrations_create"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/integrations/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["integrations_update"];
    post?: never;
    delete: operations["integrations_delete"];
    options?: never;
    head?: never;
    patch: operations["integrations_set_enabled"];
    trace?: never;
  };
  "/api/v1/integrations/{id}/capabilities": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["indexer_capabilities"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/integrations/{id}/metadata": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["metadata_fetch"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/integrations/{id}/test": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["integrations_test"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/items": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["catalog_items"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/items/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["catalog_item"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch: operations["catalog_edit_item"];
    trace?: never;
  };
  "/api/v1/items/{id}/favorite": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["catalog_favorite"];
    post?: never;
    delete: operations["catalog_unfavorite"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/items/{id}/languages": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["item_languages_remember"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/items/{id}/metadata": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["metadata_inspect"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/items/{id}/metadata/fields/{field}/override": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    delete: operations["metadata_reset_override"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/items/{id}/metadata/history": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["metadata_history"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/items/{id}/metadata/history/{history_id}/restore": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["metadata_restore"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/items/{id}/metadata/refresh": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["metadata_refresh"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/items/{id}/tracks": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["item_tracks"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/items/{id}/watched": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["catalog_watched"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/jobs": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["jobs_list"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/libraries": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["catalog_libraries"];
    put?: never;
    post: operations["catalog_create_library"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/libraries/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    delete: operations["catalog_delete_library"];
    options?: never;
    head?: never;
    patch: operations["catalog_update_library"];
    trace?: never;
  };
  "/api/v1/libraries/{id}/catalog": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["catalog_import"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/libraries/{id}/folders/{folder_id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    delete: operations["catalog_remove_library_folder"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/libraries/{id}/metadata-policy": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["metadata_policy"];
    put: operations["metadata_set_policy"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/libraries/{id}/roots": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["catalog_add_library_root"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/libraries/{id}/scan": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["catalog_scan"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/libraries/{id}/scan-schedule": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["library_scan_schedule"];
    put: operations["library_scan_schedule_update"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/metadata/credits": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["metadata_credits"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/metadata/providers": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["metadata_providers"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/metadata/search": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["metadata_search_start"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/metadata/search/providers": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["metadata_search_providers"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/movies": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["movies_list"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/movies/facets": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["movies_facets"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/movies/items/{id}/match": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["movies_match"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/movies/reviews": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["movies_reviews"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/movies/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["movies_detail"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/movies/{id}/edition": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["movies_select_edition"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/movies/{id}/files": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    delete: operations["movies_delete_files"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/movies/{id}/files/{file_id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    delete: operations["movies_delete_file"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/movies/{id}/languages": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["movie_languages"];
    put?: never;
    post?: never;
    delete: operations["movie_languages_forget"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/movies/{id}/metadata-links": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["movie_metadata_links"];
    put: operations["movie_metadata_link"];
    post?: never;
    delete: operations["movie_metadata_automatic"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/movies/{id}/playback": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["movies_playback"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/movies/{id}/state": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["movies_state"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/movies/{id}/versions": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["movies_versions"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/music/artists": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["music_artists"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/music/artists/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["music_artist"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/music/facets": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["music_facets"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/music/metadata/{kind}/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["music_metadata"];
    put: operations["music_metadata_edit"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/music/metadata/{kind}/{id}/history": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["music_metadata_history"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/music/metadata/{kind}/{id}/history/{history_id}/restore": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["music_metadata_restore"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/music/playlists": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["music_playlists"];
    put?: never;
    post: operations["music_create_playlist"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/music/playlists/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["music_playlist"];
    put: operations["music_update_playlist"];
    post?: never;
    delete: operations["music_delete_playlist"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/music/queue": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["music_queue"];
    put: operations["music_set_queue"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/music/queue/navigate": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["music_navigate_queue"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/music/releases": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["music_releases"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/music/releases/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["music_release"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/music/releases/{id}/tracks": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["music_release_tracks"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/naming": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["naming_settings"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/naming/{kind}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["naming_update"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/naming/{kind}/preview": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["naming_preview"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/offline/downloads": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["offline_prepare"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/offline/downloads/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    delete: operations["offline_remove"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/offline/downloads/{id}/artwork": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["offline_artwork"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/offline/downloads/{id}/complete": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["offline_complete"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/offline/downloads/{id}/hls/{asset}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["offline_hls"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head: operations["offline_hls_head"];
    patch?: never;
    trace?: never;
  };
  "/api/v1/offline/downloads/{id}/media": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["offline_media"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head: operations["offline_media_head"];
    patch?: never;
    trace?: never;
  };
  "/api/v1/offline/downloads/{id}/subtitles/{subtitle}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["offline_subtitle"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/offline/sync": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["offline_sync"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/openapi.json": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["openapi"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/plan": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["plan"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/plan/checkouts": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["plan_checkout"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/plan/checkouts/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["plan_checkout_progress"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/plan/licence-file": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["plan_import_licence"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/plan/play-purchase-ids": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["plan_play_purchase_ids"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/plan/refresh": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["plan_refresh"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/plan/restore": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["plan_restore"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/playback/plans": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["playback_plan"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/playback/sessions": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["playback_create"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/playback/sessions/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post?: never;
    delete: operations["playback_cancel"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/playback/sessions/{id}/hls/{asset}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["playback_hls"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head: operations["playback_hls_head"];
    patch?: never;
    trace?: never;
  };
  "/api/v1/playback/sessions/{id}/lyrics": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["playback_lyrics"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head: operations["playback_lyrics_head"];
    patch?: never;
    trace?: never;
  };
  "/api/v1/playback/sessions/{id}/original": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["playback_original"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head: operations["playback_original_head"];
    patch?: never;
    trace?: never;
  };
  "/api/v1/playback/sessions/{id}/preview.jpg": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["playback_preview"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/playback/sessions/{id}/progress": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["playback_progress"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/playback/sessions/{id}/renew": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["playback_renew"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/playback/sessions/{id}/subtitles.vtt": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["playback_subtitles"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head: operations["playback_subtitles_head"];
    patch?: never;
    trace?: never;
  };
  "/api/v1/profile/appearance": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["profile_appearance"];
    put: operations["profile_appearance_update"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/profile/playback-languages": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["profile_playback_languages"];
    put: operations["profile_playback_languages_update"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/profiles/{id}/request-policy": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["requests_policy"];
    put: operations["requests_update_policy"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/protected/lock": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["auth_lock"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/protected/pin": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["auth_set_pin"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/protected/unlock": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["auth_unlock"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/provider-operations/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["provider_operation"];
    put?: never;
    post?: never;
    delete: operations["provider_operation_cancel"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/recommendations": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["recommendations_ask"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/recommendations/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["recommendations_answer"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/remote/receiver": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["remote_receive"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/remote/receivers": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["remote_receivers"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/remote/receivers/{id}/commands": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["remote_send"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/removed-titles": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["catalog_removed_titles"];
    put?: never;
    post?: never;
    delete: operations["catalog_purge_removed_titles"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/request-policy-profiles": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["requests_policy_profiles"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/requests": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["requests_list"];
    put?: never;
    post: operations["requests_create"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/requests/from-provider": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["request_from_provider"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/requests/quota": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["requests_quota"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/requests/summary": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["requests_summary"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/requests/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["requests_detail"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch: operations["requests_transition"];
    trace?: never;
  };
  "/api/v1/requests/{id}/release-search": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["request_release_search"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/requests/{id}/release-search/{search_id}/next": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["request_release_search_next"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/requests/{id}/releases": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["request_releases"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/requests/{id}/releases/{release_id}/submit": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["request_release_submit"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/requests/{id}/search-monitor": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["request_search_monitor"];
    put: operations["request_search_monitor_update"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/requests/{id}/searches": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["request_searches"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/server/artwork-refresh": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["artwork_refresh_status"];
    put: operations["artwork_refresh_update"];
    post: operations["artwork_refresh_all"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/server/capabilities": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["serverCapabilities"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/server/connection-options": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["connectionOptions"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/server/mimorii": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["mimorii_status"];
    put: operations["mimorii_enroll"];
    post?: never;
    delete: operations["mimorii_disconnect"];
    options?: never;
    head?: never;
    patch: operations["mimorii_preferences"];
    trace?: never;
  };
  "/api/v1/server/pairing-history": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["pairing_history"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/server/pairing-policy": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["pairing_policy"];
    put: operations["pairing_update_policy"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/server/playback-cache": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["playback_cache_status"];
    put: operations["playback_cache_update"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/setup": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["setup_status"];
    put?: never;
    post: operations["setup_create"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/speech": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["speech_update"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/speech/transcriptions": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["speech_transcribe"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/speech/warmup": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["speech_warmup"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/storage-balance": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["storage_balance"];
    put: operations["storage_balance_update"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/storage-balance/plan": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["storage_balance_plan"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/storage-balance/run": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["storage_balance_run"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/storage-balance/stop": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["storage_balance_stop"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/storage/disks": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["storage_disks"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/storage/disks/folders": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["storage_disk_folders"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/television/episodes/{id}/watched": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["television_watched"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/television/items/{id}/match": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["television_match"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/television/orders/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["television_order"];
    put: operations["television_update_order"];
    post?: never;
    delete: operations["television_delete_order"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/television/orders/{id}/history": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["television_order_history"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/television/orders/{id}/history/{history_id}/restore": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["television_restore_order"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/television/queue": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["video_queue"];
    put: operations["video_set_queue"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/television/queue/attach": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["video_attach_queue"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/television/queue/claim": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["video_claim_queue"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/television/queue/navigate": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["video_navigate_queue"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/television/reviews": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["television_reviews"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/television/series": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["television_series"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/television/series/facets": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["television_facets"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/television/series/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["television_detail"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/television/series/{id}/episodes": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["television_episodes"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/television/series/{id}/expected": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["television_expected"];
    put: operations["television_set_expected"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/television/series/{id}/expected/history": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["television_expected_history"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/television/series/{id}/expected/history/{history_id}/restore": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["television_restore_expected"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/television/series/{id}/languages": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["series_languages"];
    put?: never;
    post?: never;
    delete: operations["series_languages_forget"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/television/series/{id}/next": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["television_next"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/television/series/{id}/order": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["television_select_order"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/television/series/{id}/order-members": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["television_order_members"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/television/series/{id}/orders": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["television_orders"];
    put?: never;
    post: operations["television_create_order"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/television/series/{id}/state": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["television_state"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/uploads": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["uploads_list"];
    put?: never;
    post: operations["uploads_create"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/uploads/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["uploads_inspect"];
    put?: never;
    post?: never;
    delete: operations["uploads_cancel"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/uploads/{id}/content": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["uploads_append"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/uploads/{id}/episode": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["uploads_episode"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/wanted": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["wanted"];
    put: operations["wanted_update"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/watchlist": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["watchlist_list"];
    put: operations["watchlist_save"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/youtube/account": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["youtube_account"];
    put?: never;
    post?: never;
    delete: operations["youtube_sign_out"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/youtube/channels/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["youtube_channel"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/youtube/channels/{id}/playlists": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["youtube_channel_playlists"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/youtube/channels/{id}/subscription": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["youtube_subscribe"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/youtube/channels/{id}/videos": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["youtube_channel_videos"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/youtube/feed": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["youtube_feed"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/youtube/history": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["youtube_history"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/youtube/home": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["youtube_home"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/youtube/library": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["youtube_library"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/youtube/playlists/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["youtube_playlist"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/youtube/search": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["youtube_search"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/youtube/setup": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["youtube_setup"];
    put: operations["youtube_configure"];
    post?: never;
    delete: operations["youtube_remove_setup"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/youtube/sign-in": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["youtube_sign_in"];
    delete: operations["youtube_cancel_sign_in"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/youtube/sign-in/poll": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["youtube_sign_in_poll"];
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/youtube/subscriptions": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["youtube_subscriptions"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/youtube/videos/{id}": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["youtube_video"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/youtube/videos/{id}/progress": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["youtube_save_progress"];
    post?: never;
    delete: operations["youtube_dismiss_progress"];
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/api/v1/youtube/videos/{id}/rating": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put: operations["youtube_rate"];
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/health/live": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["liveness"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
  "/health/ready": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get: operations["readiness"];
    put?: never;
    post?: never;
    delete?: never;
    options?: never;
    head?: never;
    patch?: never;
    trace?: never;
  };
}
export type webhooks = Record<string, never>;
export interface components {
  schemas: {
    Access: "api_key" | "sign_in" | "redirect";
    Account: {
      id: string;
      username: string;
      name: string;
      admin: boolean;
      adult: boolean;
      child: boolean;
      pin: boolean;
      birth_year?: number | null;
      rating_offset: number;
      allowed_age?: number | null;
      avatar?: string | null;
    };
    AccountInput: {
      username: string;
      password: string;
      name?: string | null;
      adult: boolean;
      admin?: boolean;
      child?: boolean;
      birth_year?: number | null;
      rating_offset?: number;
    };
    AccountUpdate: {
      username?: string | null;
      name?: string | null;
      admin?: boolean | null;
      adult?: boolean | null;
      child?: boolean | null;
      birth_year?: number | null;
      rating_offset?: number | null;
    };
    Action: {
      action: string;
      download_id?: string | null;
      request_id?: string | null;
      nzb?: string | null;
      confirmation?: components["schemas"]["ImportConfirmation"] | null;
    };
    ActiveSelection: {
      connection: string;
      model?: string | null;
    };
    ActiveStream: {
      record: components["schemas"]["PlaybackRecord"];
      output: components["schemas"]["StreamOutput"];
      encoding?: components["schemas"]["StreamEncoding"] | null;
      telemetry?: components["schemas"]["ClientTelemetry"] | null;
      telemetry_at?: string | null;
    };
    ActivityOverview: {
      server: components["schemas"]["ServerLoad"];
      streams: components["schemas"]["ActiveStream"][];
    };
    AmbientArea:
      | {
          side: components["schemas"]["AmbientSide"];
          from: number;
          to: number;
          depth: number;
          kind: "edge";
        }
      | {
          x: number;
          y: number;
          width: number;
          height: number;
          columns: number;
          rows: number;
          serpentine: boolean;
          kind: "grid";
        };
    AmbientController: {
      id: string;
      name: string;
      host: string;
      led_count: number;
      rgbw: boolean;
      segments: components["schemas"]["AmbientSegment"][];
    };
    AmbientMode: "foxytail" | "screen";
    AmbientSegment: {
      start: number;
      count: number;
      reversed: boolean;
      area: components["schemas"]["AmbientArea"];
    };
    AmbientSettings: {
      enabled: boolean;
      mode: components["schemas"]["AmbientMode"];
      brightness: number;
      smoothing_ms: number;
      black_bars: boolean;
      controllers: components["schemas"]["AmbientController"][];
    };
    AmbientSide: "top" | "right" | "bottom" | "left";
    AndroidUpdate: {
      version: string;
      version_code: number;
      size: number;
      sha256: string;
      download_path: string;
    };
    ApiTokenInput: {
      name: string;
    };
    Appearance: {
      theme?: Record<string, never> | null;
    };
    AppearanceInput: {
      theme: Record<string, never>;
    };
    Approval: {
      user_code: string;
      deny?: boolean;
      administration?: boolean;
      viewers?: string[] | null;
    };
    ArtworkCandidate: {
      file: string;
      width: number;
      height: number;
      language?: string | null;
      rating: number;
    };
    ArtworkCandidates: {
      posters: components["schemas"]["ArtworkCandidate"][];
      backdrops: components["schemas"]["ArtworkCandidate"][];
    };
    ArtworkImageInput: {
      integration_id: string;
      reference: components["schemas"]["Reference"];
      file: string;
    };
    ArtworkKind: "item" | "movie" | "series" | "release" | "artist";
    ArtworkMode: "local" | "provider" | "custom" | "none";
    ArtworkProviderChoice: {
      integration_id: string;
      name: string;
      provider: string;
      entities: string[];
      references: components["schemas"]["Reference"][];
    };
    ArtworkRef: {
      kind: components["schemas"]["ArtworkKind"];
      id: string;
      fingerprint: string;
      backdrop_fingerprint?: string | null;
    };
    ArtworkRefreshPolicy: {
      interval_days: number;
      revision: number;
    };
    ArtworkRefreshStatus: {
      policy: components["schemas"]["ArtworkRefreshPolicy"];
      refreshing: number;
      due: number;
      kept: number;
    };
    ArtworkSelection: {
      mode: components["schemas"]["ArtworkMode"];
      integration_id?: string | null;
      reference?: components["schemas"]["Reference"] | null;
      providers: components["schemas"]["ArtworkProviderChoice"][];
      artwork?: components["schemas"]["ArtworkRef"] | null;
      refreshed_at?: string | null;
      refreshes: boolean;
      scan?: components["schemas"]["Job"] | null;
      pending?: components["schemas"]["ProviderOperation"] | null;
    };
    ArtworkSelectionChanged: {
      operation_id?: string | null;
    };
    ArtworkSelectionInput:
      | {
          mode: "local";
        }
      | {
          mode: "none";
        }
      | {
          integration_id: string;
          reference: components["schemas"]["Reference"];
          mode: "provider";
        };
    ArtworkVariant: "poster" | "backdrop";
    Assistance: {
      id: string;
      state: components["schemas"]["AssistanceState"];
      answer?: components["schemas"]["AssistanceAnswer"] | null;
      error?: string | null;
    };
    AssistanceAnswer: {
      text?: string | null;
      term?: string | null;
      kind?: components["schemas"]["SelectionKind"] | null;
      meaning?: string | null;
      context?: string | null;
      translation?: string | null;
      source_language?: string | null;
      note?: string | null;
      alternatives?: string[];
      sources?: components["schemas"]["WebSource"][];
    };
    AssistanceRequest: {
      file: string;
      task: components["schemas"]["AssistanceTask"];
      language: string;
      text?: string | null;
      context?: string | null;
      question?: string | null;
      fraction?: number | null;
    };
    AssistanceState: "queued" | "running" | "done" | "failed";
    AssistanceTask: "explain" | "translate" | "recap" | "chapter" | "question";
    AssistantConnection: {
      id: string;
      provider: components["schemas"]["Provider"];
      state: components["schemas"]["ConnectionState"];
      sign_in?: components["schemas"]["SignInStep"] | null;
      error?: string | null;
      paused_until?: string | null;
      model?: string | null;
      models: string[];
      recommended_model?: string | null;
    };
    AssistantHistory: {
      runs: components["schemas"]["AssistantRun"][];
      next?: string | null;
    };
    AssistantOverview: {
      autopilot: boolean;
      active?: string | null;
      providers: components["schemas"]["ProviderOption"][];
      connections: components["schemas"]["AssistantConnection"][];
      speech: components["schemas"]["SpeechStatus"];
    };
    AssistantRun: {
      id: string;
      task: components["schemas"]["AssistantTask"];
      title: string;
      state: components["schemas"]["RunState"];
      result?: components["schemas"]["RunResult"] | null;
      summary?: string | null;
      provider?: components["schemas"]["Provider"] | null;
      model?: string | null;
      attempts: components["schemas"]["RunAttempt"][];
      sources: components["schemas"]["WebSource"][];
      request_id?: string | null;
      created_at: string;
      finished_at?: string | null;
    };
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
      | "request_recovery"
      | "connection_test";
    AttemptStatus: "answered" | "signed_out" | "limited" | "failed" | "invalid_answer";
    AutoRequestInput: {
      enabled: boolean;
      top: number;
      minimum_rating?: number | null;
    };
    AutoRequestKind: "movie" | "anime_movie" | "series" | "anime";
    AutoRequestList: "trending" | "popular" | "new" | "upcoming" | "top_rated";
    AutoRequestRule: {
      kind: components["schemas"]["AutoRequestKind"];
      list: components["schemas"]["AutoRequestList"];
      enabled: boolean;
      top: number;
      minimum_rating?: number | null;
      requested: number;
      last_run_at?: string | null;
      last_error?: string | null;
    };
    AutopilotSetting: {
      enabled: boolean;
    };
    Avatar: {
      data_url?: string | null;
    };
    BalanceDisk: {
      mount: string;
      total_bytes: number;
      free_bytes: number;
      target_used?: number | null;
      folders: components["schemas"]["BalanceFolder"][];
    };
    BalanceFolder: {
      id: string;
      library_id: string;
      library_name: string;
      kind: string;
      path: string;
      balanced: boolean;
    };
    BalanceMove: {
      id: string;
      library_id: string;
      name: string;
      source: string;
      destination: string;
      bytes: number;
      progress: number;
      state: components["schemas"]["MoveState"];
      error_code?: string | null;
      created_at: string;
      updated_at: string;
    };
    BalancePlan: {
      moves: components["schemas"]["PlannedMove"][];
      count: number;
      bytes: number;
    };
    BalanceRun: {
      started_at: string;
      until?: string | null;
      finished_at?: string | null;
      outcome?: components["schemas"]["RunOutcome"] | null;
      moved_bytes: number;
      moves: number;
    };
    BalanceSettings: {
      enabled: boolean;
      strategy: components["schemas"]["BalanceStrategy"];
      tolerance_percent: number;
      tolerance_gib: number;
      days: number[];
      start_minute: number;
      duration_minutes: number;
      timezone: string;
      run_limit_gib?: number | null;
      revision: number;
    };
    BalanceStrategy: "percentage" | "free_space";
    Book: {
      id: string;
      library_id: string;
      title: string;
      category: components["schemas"]["BookCategory"];
      authors: string[];
      series?: string | null;
      volume?: number | null;
      year?: number | null;
      languages: string[];
      genres: string[];
      formats: string[];
      protected: boolean;
      available: boolean;
      favorite: boolean;
      progress?: components["schemas"]["BookProgress"] | null;
      artwork?: components["schemas"]["ArtworkRef"] | null;
    };
    BookCategory: "book" | "children" | "comic" | "manga";
    BookCategoryCount: {
      category: components["schemas"]["BookCategory"];
      count: number;
    };
    BookDetail: {
      book: components["schemas"]["Book"];
      overview?: string | null;
      publisher?: string | null;
      isbn?: string | null;
      pages?: number | null;
      right_to_left: boolean;
      files: components["schemas"]["BookFile"][];
      volumes: components["schemas"]["Book"][];
    };
    BookFacets: {
      categories: components["schemas"]["BookCategoryCount"][];
      authors: string[];
      genres: string[];
      languages: string[];
      years: number[];
    };
    BookFile: {
      id: string;
      format: string;
      reader: components["schemas"]["BookReader"];
      size: number;
      pages?: number | null;
      language?: string | null;
      available: boolean;
    };
    BookPage: {
      items: components["schemas"]["Book"][];
      next_cursor?: string | null;
    };
    BookProgress: {
      locator: string;
      fraction: number;
      finished: boolean;
      updated_at: string;
      file_id?: string | null;
    };
    BookProgressInput: {
      file_id?: string | null;
      locator: string;
      fraction: number;
      finished: boolean;
    };
    BookReader: "reflowable" | "pdf" | "pages" | "download";
    BookSeries: {
      name: string;
      category: components["schemas"]["BookCategory"];
      authors: string[];
      volumes: number;
      finished: number;
      first_id: string;
      next_id?: string | null;
      artwork?: components["schemas"]["ArtworkRef"] | null;
    };
    BookSeriesPage: {
      items: components["schemas"]["BookSeries"][];
      next_cursor?: string | null;
    };
    BookSort: "title" | "author" | "series" | "added" | "recent" | "year_desc";
    BookText: {
      sections: components["schemas"]["BookTextSection"][];
    };
    BookTextBlock: {
      heading: boolean;
      text: string;
    };
    BookTextSection: {
      title?: string | null;
      blocks: components["schemas"]["BookTextBlock"][];
    };
    CachePolicy: {
      max_bytes: number;
      min_free_bytes: number;
      retention_seconds: number;
      revision: number;
    };
    CacheStatus: {
      policy: components["schemas"]["CachePolicy"];
      used_bytes: number;
      reserved_bytes: number;
      free_bytes: number;
    };
    Capabilities: {
      containers: string[];
      video_codecs: string[];
      audio_codecs: string[];
      hdr?: boolean;
      max_bitrate?: number;
      max_width?: number;
      max_height?: number;
      dolby_vision?: number[];
      track_selection?: boolean;
      subtitle_codecs?: string[];
    };
    CatalogImportInput: {
      integration_id: string;
      kind: string;
      reference: components["schemas"]["Reference"];
    };
    CatalogImportResult: {
      item_id: string;
      target_kind: components["schemas"]["ArtworkKind"];
      target_id: string;
      artwork_operation_id: string;
    };
    CatalogPage: {
      items: components["schemas"]["Item"][];
      next_cursor?: string | null;
    };
    CatalogSection:
      | "movies"
      | "movies/tv"
      | "movies/anime"
      | "series"
      | "series/tv"
      | "series/anime"
      | "books"
      | "music"
      | "adult";
    CatalogSort: "added" | "title" | "year";
    Category: {
      id: number;
      name: string;
      parent_id?: number | null;
    };
    Chapter: {
      index: number;
      title?: string | null;
      start: number;
      end: number;
    };
    Checkout: {
      id: string;
      url: string;
      status: string;
    };
    CheckoutInput: {
      offer_id: string;
      channel?: components["schemas"]["PurchaseChannel"];
    };
    CheckoutProgress: {
      status: string;
      plan: components["schemas"]["Plan"];
    };
    ChoiceKind: "movie" | "series" | "music" | "book" | "adult";
    Claim: {
      invitation_code: string;
      server_id: string;
      device_name: string;
    };
    ClientTelemetry: {
      paused?: boolean;
      stalls?: number;
      stall_seconds?: number;
      frames?: number;
      dropped_frames?: number;
      buffer_limited_stalls?: number;
      buffer_seconds?: number | null;
      bandwidth?: number | null;
      bitrate?: number | null;
      width?: number | null;
      height?: number | null;
      decoder?: string | null;
      player?: string | null;
      startup_ms?: number | null;
      latency_ms?: number | null;
      cpu?: number | null;
    };
    Collection: {
      id: string;
      library_id: string;
      name: string;
      revision: number;
      entry_count: number;
      protected: boolean;
    };
    CollectionAction:
      | {
          target: components["schemas"]["CollectionTarget"];
          type: "add";
        }
      | {
          entry_id: string;
          type: "remove";
        }
      | {
          entry_id: string;
          before_id?: string | null;
          type: "move";
        };
    CollectionChoice: {
      target: components["schemas"]["CollectionTarget"];
      library_id: string;
      title: string;
      kind: string;
      year?: number | null;
      artwork?: components["schemas"]["ArtworkRef"] | null;
      protected: boolean;
      available: boolean;
      watchlisted: boolean;
    };
    CollectionChoicePage: {
      items: components["schemas"]["CollectionChoice"][];
      next_cursor?: string | null;
    };
    CollectionEdit: {
      revision: number;
      action: components["schemas"]["CollectionAction"];
    };
    CollectionEntry: {
      id: string;
      position: number;
      choice: components["schemas"]["CollectionChoice"];
    };
    CollectionEntryPage: {
      collection: components["schemas"]["Collection"];
      items: components["schemas"]["CollectionEntry"][];
      next_cursor?: string | null;
    };
    CollectionInput: {
      library_id: string;
      name: string;
    };
    CollectionName: {
      revision: number;
      name: string;
    };
    CollectionPage: {
      items: components["schemas"]["Collection"][];
      next_cursor?: string | null;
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
    ConnectionOptions: {
      server_id: string;
      public_url: string;
      local_http: boolean;
    };
    ConnectionRequest: {
      provider: components["schemas"]["Provider"];
      api_key?: string | null;
    };
    ConnectionState: "signing_in" | "ready" | "failed";
    ConnectionStatus: {
      connected: boolean;
      base_url: string;
      last_attempt_at?: string | null;
      last_sent_at?: string | null;
      last_error?: string | null;
      enabled: boolean;
      report_problems: boolean;
      metrics: string[];
      available_metrics: components["schemas"]["MetricDefinition"][];
    };
    Conversion: "auto" | "audio" | "video";
    CreatedApiToken: {
      id: string;
      name: string;
      token: string;
    };
    Decision: {
      mode: string;
      delivery: string;
      reason_codes: string[];
      video_codec: string;
      audio_codec: string;
      audio_conversion: boolean;
      duration: number;
      output: components["schemas"]["OutputLimits"];
      video_track?: number | null;
      audio_track?: number | null;
      subtitle_track?: number | null;
      subtitle_file_id?: string | null;
      subtitle_offset_ms: number;
      subtitle_burn_in?: boolean;
      subtitle_embedded: boolean;
      start_position?: number;
    };
    Device: {
      id: string;
      name: string;
      expires_at: string;
      last_seen: string;
      revoked: boolean;
      current: boolean;
      created_at?: string | null;
      user_agent?: string | null;
      account_id: string;
      username: string;
      profile_name: string;
      device: boolean;
      administration: boolean;
      shared: boolean;
      api_token: boolean;
      viewers: string[];
      settings?: components["schemas"]["DevicePlatform"] | null;
      buffer_limited: boolean;
    };
    DeviceAccess:
      | {
          account: string;
          administration: boolean;
          mode: "personal";
        }
      | {
          viewers: string[];
          mode: "shared";
        };
    DeviceConfiguration: {
      name: string;
      access: components["schemas"]["DeviceAccess"];
    };
    DeviceCredential: {
      server_id: string;
      session_id: string;
      access_token: string;
      refresh_token: string;
      access_expires_at: string;
      refresh_expires_at: string;
      server_time: string;
    };
    DevicePlatform: "android" | "android_tv" | "windows";
    DeviceRefresh: {
      server_id: string;
      refresh_token: string;
      request_id: string;
    };
    DeviceSettings: {
      platform: components["schemas"]["DevicePlatform"];
      revision: number;
      settings: components["schemas"]["DeviceSettingsSections"];
      buffer_limited: boolean;
    };
    DeviceSettingsAccess: "open" | "locked" | "unavailable";
    DeviceSettingsReport: {
      platform: components["schemas"]["DevicePlatform"];
      settings: components["schemas"]["DeviceSettingsSections"];
    };
    DeviceSettingsSections: {
      playback?: components["schemas"]["PlaybackSettings"] | null;
      offline?: components["schemas"]["OfflineSettings"] | null;
      ambient?: components["schemas"]["AmbientSettings"] | null;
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
      overview?: string | null;
      tagline?: string | null;
      runtime?: number | null;
      pages?: number | null;
      volumes?: number | null;
      status?: string | null;
      genres: string[];
      seasons: components["schemas"]["DiscoverSeason"][];
      languages: string[];
    };
    DiscoverGenre: {
      id: string;
      name: string;
    };
    DiscoverImage: {
      data_url: string;
    };
    DiscoverItem: {
      id: string;
      entity: string;
      kind: string;
      title: string;
      original_title?: string | null;
      creators: string[];
      format?: string | null;
      year?: number | null;
      release_date?: string | null;
      overview?: string | null;
      rating?: number | null;
      votes: number;
      poster?: string | null;
      backdrop?: string | null;
      genres: number[];
      original_language?: string | null;
      in_library?: boolean;
      request?: components["schemas"]["DiscoverRequest"] | null;
      library_languages?: string[];
      versions?: components["schemas"]["DiscoverVersion"][];
    };
    DiscoverPage: {
      integration_id: string;
      items: components["schemas"]["DiscoverItem"][];
      page: number;
      total_pages: number;
    };
    DiscoverRequest: {
      id: string;
      status: string;
      languages?: string[];
    };
    DiscoverSeason: {
      number: number;
      name: string;
      episodes: number;
      air_date?: string | null;
    };
    DiscoverVersion: {
      resolution: number;
      held: boolean;
      request?: components["schemas"]["DiscoverRequest"] | null;
    };
    Discovery: {
      server_id: string;
      display_name: string;
      api_version: string;
      pairing_supported: boolean;
    };
    Download: {
      acquisition_id: string;
      download_id: string;
      request_id: string;
      title: string;
      status: string;
      stale: boolean;
      percentage?: number | null;
      size?: number | null;
      downloaded?: number | null;
      speed?: number | null;
      error?: string | null;
      import_state?: string | null;
    };
    DownloadSpace: {
      total: number;
      available: number;
      buffer: number;
      planned: number;
      fitting: number;
      waiting: number;
    };
    DownloadWait: "disk_space" | "connection";
    DownloaderSettings: {
      host: string;
      port: number;
      username: string;
      has_password: boolean;
      connections: number;
      tls: boolean;
      vpn: components["schemas"]["Vpn"];
      vpn_country?: string | null;
      has_vpn_secret: boolean;
      keep_free: number;
      state: components["schemas"]["DownloaderState"];
      message?: string | null;
      public_address?: string | null;
      checked_at?: string | null;
    };
    DownloaderSpaceUpdate: {
      keep_free: number;
    };
    DownloaderState: "unconfigured" | "connecting" | "ready" | "failed";
    DownloaderUpdate: {
      host: string;
      port: number;
      username: string;
      password?: string | null;
      connections: number;
      tls: boolean;
      vpn: components["schemas"]["Vpn"];
      vpn_secret?: string | null;
      vpn_country?: string | null;
    };
    Downloads: {
      queue: components["schemas"]["Download"][];
      history: components["schemas"]["Download"][];
      submissions: components["schemas"]["SubmissionStatus"][];
      space?: components["schemas"]["DownloadSpace"] | null;
    };
    EditionPreference: {
      edition_id?: string | null;
    };
    Enrollment: {
      base_url?: string | null;
      enrollment_code: string;
      policy?: components["schemas"]["ReportingPolicy"];
    };
    EpisodeChoice: {
      id: string;
      season?: number | null;
      number?: number | null;
      absolute_number?: number | null;
      title?: string | null;
    };
    EpisodeChoicePage: {
      items: components["schemas"]["EpisodeChoice"][];
      next_cursor?: string | null;
    };
    EpisodeCoordinates: {
      season?: number | null;
      number?: number | null;
      absolute_number?: number | null;
    };
    EpisodeInput: {
      season: number;
      episode: number;
    };
    EpisodeNumbering: "season" | "absolute";
    EpisodeOrder: "aired" | "absolute";
    EpisodeProgress: {
      season: number;
      episode: number;
      title?: string | null;
      air_date?: string | null;
      available: boolean;
    };
    EpisodeSummary: {
      total: number;
      available: number;
      released: number;
    };
    Error: {
      error: string;
    };
    ExpectedCatalog: {
      revision: number;
      episodes: components["schemas"]["TelevisionExpectedEpisode"][];
    };
    ExpectedEpisode: {
      season: number;
      episode: number;
      provider_id?: string | null;
      title?: string | null;
      air_date?: string | null;
    };
    Expiry: {
      expires_at: string;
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
    FeatureChoice: {
      feature: components["schemas"]["ReleaseFeature"];
      wanted: boolean;
    };
    FileClaims: {
      title?: string | null;
      external_ids: unknown;
      season?: number | null;
      episodes: number[];
      absolute_episodes: number[];
      disc?: string | null;
      track?: string | null;
      duration: number;
    };
    FileTracks: {
      file_id: string;
      fingerprint: string;
      container: string;
      bitrate: number;
      tracks: components["schemas"]["Track"][];
      sidecars: components["schemas"]["SidecarSubtitle"][];
      chapters: components["schemas"]["Chapter"][];
      chapter_error?: string | null;
    };
    FoundRelease: {
      title: string;
      usable: boolean;
      score: number;
      reasons: string[];
      size?: number | null;
    };
    FranchiseAutoRequest: {
      enabled: boolean;
      requested: number;
      last_run_at?: string | null;
      last_error?: string | null;
    };
    FranchiseAutoRequestInput: {
      enabled: boolean;
    };
    FranchiseDetail: {
      franchise: components["schemas"]["FranchiseSummary"];
      overview?: string | null;
      integration_id?: string | null;
      parts: components["schemas"]["FranchisePart"][];
      orders: components["schemas"]["WatchOrder"][];
      related: components["schemas"]["FranchiseLink"][];
      auto_request: components["schemas"]["FranchiseAutoRequest"];
    };
    FranchiseKind: "collection" | "universe";
    FranchiseLink: {
      id: string;
      kind: components["schemas"]["FranchiseKind"];
      name: string;
    };
    FranchisePart: {
      key: string;
      entity: string;
      provider_id: string;
      title: string;
      release_date?: string | null;
      overview?: string | null;
      poster?: string | null;
      backdrop?: string | null;
      movie?: components["schemas"]["Movie"] | null;
      series?: components["schemas"]["TelevisionSeries"] | null;
      request?: components["schemas"]["DiscoverRequest"] | null;
    };
    FranchiseSummary: {
      id: string;
      kind: components["schemas"]["FranchiseKind"];
      name: string;
      poster?: string | null;
      backdrop?: string | null;
      part_count: number;
      movie_count: number;
      series_count: number;
      owned_count: number;
      watched_count: number;
      started: boolean;
    };
    HistoryEntry: {
      id: number;
      changed_at: string;
    };
    Id: {
      id: string;
    };
    Identity: {
      session_id: string;
      account_id: string;
      profile_id: string;
      permissions_version: string;
      username: string;
      profile_name: string;
      admin: boolean;
      adult: boolean;
      child: boolean;
      pin: boolean;
      unlocked: boolean;
      unlocked_until?: string | null;
      settings_approved: boolean;
      settings_until?: string | null;
      device_settings: components["schemas"]["DeviceSettingsAccess"];
      shared: boolean;
      age_limit?: number | null;
      party: string[];
      unlock_minutes: number;
      server_time: string;
      csrf: string;
    };
    Import: {
      id: string;
      library_id: string;
      state: string;
      error_code?: string | null;
    };
    ImportChoice: {
      file_index: number;
      season?: number | null;
      episodes?: number[];
      members?: components["schemas"]["EpisodeCoordinates"][] | null;
    };
    ImportConfirmation: {
      manifest_hash: string;
      identity_confirmed: boolean;
      files: components["schemas"]["ImportChoice"][];
    };
    ImportInput: {
      library_id: string;
      folder_id?: string | null;
      source: string;
    };
    ImportReview: {
      acquisition_id: string;
      library_id: string;
      request_id: string;
      title: string;
      scope: components["schemas"]["RequestScope"];
      episode_numbering?: components["schemas"]["EpisodeNumbering"] | null;
      episodes: components["schemas"]["ExpectedEpisode"][];
      manifest_hash: string;
      files: components["schemas"]["ReviewFile"][];
      can_reinspect: boolean;
    };
    IndexedRelease: {
      title: string;
      size: number;
      published_at?: string | null;
      categories: number[];
      passworded: boolean;
      inner_archive: boolean;
      language?: string | null;
      release_group?: string | null;
      imdb_id?: string | null;
      tmdb_id?: string | null;
      season?: number | null;
      episode?: number | null;
      subtitles?: string | null;
    };
    IndexerCapabilities: {
      max_limit: number;
      searches: components["schemas"]["SearchCapability"][];
      categories: components["schemas"]["Category"][];
    };
    IndexerPriorityInput: {
      indexer_ids: string[];
    };
    Integration: {
      id: string;
      name: string;
      kind: string;
      base_url: string;
      enabled: boolean;
      contact?: string | null;
      cache_ttl_seconds?: number | null;
    };
    IntegrationInput: {
      kind: string;
      name: string;
      base_url: string;
      secret: string;
      options?: unknown;
    };
    IntegrationState: {
      enabled: boolean;
    };
    IntegrationUpdate: {
      name: string;
      base_url: string;
      secret?: string | null;
      options?: unknown;
    };
    Invitation: {
      id: string;
      invitation_uri: string;
      expires_at: string;
    };
    InvitationReview: {
      id: string;
      status: components["schemas"]["InvitationStatus"];
      expires_at: string;
      device_name?: string | null;
      user_code?: string | null;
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
      id: string;
      series_id?: string | null;
      movie_id?: string | null;
      release_id?: string | null;
      parent_title?: string | null;
      title: string;
      kind: string;
      category?: components["schemas"]["TitleCategory"] | null;
      library_id: string;
      protected: boolean;
      metadata: {
        [key: string]: unknown;
      };
      available?: boolean | null;
      external_ids?: {
        [key: string]: unknown;
      } | null;
      position?: number | null;
      duration?: number | null;
      watched?: boolean | null;
      revision?: number | null;
      favorite?: boolean | null;
      watchlisted?: boolean | null;
      artwork?: components["schemas"]["ArtworkRef"] | null;
      resolution?: number | null;
    };
    Job: {
      id: string;
      kind: string;
      state: string;
      attempts: number;
      error_code?: string | null;
    };
    JobId: {
      job_id: string;
    };
    LanguageDefaults: {
      audio_languages: string[];
      subtitle_mode: components["schemas"]["SubtitleMode"];
      subtitle_languages: string[];
      hearing_impaired: boolean;
    };
    Library: {
      id: string;
      name: string;
      kinds: string[];
      folders: components["schemas"]["LibraryFolder"][];
      protected: boolean;
      balanced: boolean;
      available: boolean;
      count: number;
      scanned_at?: string | null;
      parent_id?: string | null;
    };
    LibraryFolder: {
      id: string;
      kind: string;
      section: components["schemas"]["Section"];
      root: string;
      path: string;
      available: boolean;
      free_bytes?: number | null;
      total_bytes?: number | null;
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
      name?: string | null;
      balanced?: boolean | null;
    };
    LicenceFileInput: {
      licence: string;
    };
    Login: {
      username: string;
      password: string;
    };
    LyricLine: {
      start_ms?: number | null;
      text: string;
    };
    Lyrics: {
      file_id: string;
      source_fingerprint: string;
      fingerprint: string;
      timed: boolean;
      lines: components["schemas"]["LyricLine"][];
    };
    Manifest: {
      provider: string;
      version: string;
      search: boolean;
      fetch_entities: string[];
      artwork: boolean;
      artwork_entities: string[];
      episode_orders: boolean;
      terms_url: string;
      attribution: string;
    };
    MediaRequest: {
      activity?: components["schemas"]["RequestActivity"] | null;
      assistant?: components["schemas"]["RequestAssistant"] | null;
      languages?: string[];
      library_languages?: string[];
      download?: components["schemas"]["RequestDownload"] | null;
      poster?: string | null;
      year?: number | null;
      episode_summary?: components["schemas"]["EpisodeSummary"] | null;
      retry_at?: string | null;
      automatic_acquisition: boolean;
      automatic: boolean;
      requested_by?: string[];
      release?: components["schemas"]["RequestRelease"] | null;
      submission_pending: boolean;
      submission_operation_id?: string | null;
      id: string;
      title: string;
      kind: string;
      provider?: string | null;
      external_id?: string | null;
      protected: boolean;
      status: string;
      reason?: string | null;
      created_at: string;
      updated_at: string;
      scope: components["schemas"]["RequestScope"];
      resolution?: number | null;
      upgrade?: boolean;
    };
    MetadataEdit: {
      title: string;
      metadata: unknown;
      locked_fields: string[];
    };
    MetadataHistory: {
      id: number;
      previous: components["schemas"]["MetadataRecord"];
      changed_at: string;
    };
    MetadataRecord: {
      title: string;
      metadata: {
        [key: string]: unknown;
      };
      external_ids: {
        [key: string]: unknown;
      };
      locked_fields: string[];
      provenance: {
        [key: string]: unknown;
      };
    };
    MetricDefinition: {
      key: string;
      label: string;
      group: string;
    };
    MoveState: "copying" | "publishing" | "cleanup" | "done" | "failed" | "cancelled";
    Movie: {
      id: string;
      library_id: string;
      title: string;
      year?: number | null;
      external_ids: unknown;
      protected: boolean;
      edition_count: number;
      version_count: number;
      available_count: number;
      watched: boolean;
      favorite: boolean;
      watchlisted: boolean;
      artwork?: components["schemas"]["ArtworkRef"] | null;
      genres: string[];
      ratings?: components["schemas"]["TitleRating"][];
    };
    MovieDetail: {
      metadata?: {
        [key: string]: unknown;
      };
      details?: components["schemas"]["TitleDetails"] | null;
      movie: components["schemas"]["Movie"];
      editions: components["schemas"]["MovieEdition"][];
      selected_edition_id?: string | null;
      extra_count: number;
    };
    MovieEdition: {
      id: string;
      name?: string | null;
      version_count: number;
      available_count: number;
      resolutions: number[];
      watched: boolean;
      resume?: components["schemas"]["MovieResume"] | null;
    };
    MovieFacets: {
      tags: string[];
      genres: string[];
      categories: components["schemas"]["TitleCategory"][];
      years: number[];
      unavailable: boolean;
      resolutions: number[];
    };
    MovieMatch: {
      movie_id: string;
      edition?: string | null;
      extra_type?: components["schemas"]["ExtraType"] | null;
    };
    MovieMetadataLinkInput: {
      tmdb_id?: string | null;
      imdb_id?: string | null;
    };
    MovieMetadataLinks: {
      tmdb_id?: string | null;
      imdb_id?: string | null;
      manual: boolean;
    };
    MoviePage: {
      items: components["schemas"]["Movie"][];
      next_cursor?: string | null;
    };
    MoviePlayback: {
      version: components["schemas"]["MovieVersion"];
      position: number;
      plan: components["schemas"]["Decision"];
    };
    MoviePlaybackInput: {
      edition_id?: string | null;
      file_id?: string | null;
      expected_fingerprint?: string | null;
      resolution?: number | null;
      capabilities: components["schemas"]["Capabilities"];
      resume?: boolean;
      start_at?: number | null;
    };
    MovieResume: {
      item_id: string;
      position: number;
      duration: number;
      updated_at: string;
    };
    MovieReview: {
      item: components["schemas"]["Item"];
      reason: string;
    };
    MovieReviewPage: {
      items: components["schemas"]["MovieReview"][];
      next_cursor?: string | null;
    };
    MovieSort:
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
    MovieVersion: {
      file_id: string;
      fingerprint: string;
      edition_id?: string | null;
      extra_type?: components["schemas"]["ExtraType"] | null;
      item: components["schemas"]["Item"];
      available: boolean;
      filename: string;
      container: string;
      video_codec?: string | null;
      width?: number | null;
      height?: number | null;
      resolution?: number | null;
      size: number;
      bitrate: number;
      tracks: components["schemas"]["Track"][];
      duration: number;
      chapters: components["schemas"]["Chapter"][];
      chapter_error?: string | null;
    };
    MovieVersionPage: {
      items: components["schemas"]["MovieVersion"][];
      next_cursor?: string | null;
    };
    MusicArtist: {
      id: string;
      library_id: string;
      name: string;
      external_id?: string | null;
      identity_review: boolean;
      track_count: number;
      recording_count: number;
      release_count: number;
      artwork?: components["schemas"]["ArtworkRef"] | null;
    };
    MusicArtistPage: {
      items: components["schemas"]["MusicArtist"][];
      next_cursor?: string | null;
    };
    MusicCredit: {
      artist_id: string;
      name: string;
      role: components["schemas"]["MusicRole"];
      position: number;
      joinphrase: string;
    };
    MusicDisc: {
      id: string;
      number?: number | null;
      track_count: number;
    };
    MusicEntityEdit: {
      revision: number;
      overrides: {
        [key: string]: unknown;
      };
    };
    MusicEntityHistory: {
      id: number;
      revision: number;
      previous: components["schemas"]["MusicEntityMetadata"];
      next: components["schemas"]["MusicEntityMetadata"];
      changed_at: string;
    };
    MusicEntityHistoryPage: {
      items: components["schemas"]["MusicEntityHistory"][];
      next_cursor?: number | null;
    };
    MusicEntityKind: "artist" | "release";
    MusicEntityMetadata: {
      id: string;
      kind: components["schemas"]["MusicEntityKind"];
      revision: number;
      source_fields: {
        [key: string]: unknown;
      };
      overrides: {
        [key: string]: unknown;
      };
      fields: {
        [key: string]: unknown;
      };
    };
    MusicEntityRestore: {
      revision: number;
    };
    MusicFacets: {
      genres: components["schemas"]["MusicGenre"][];
    };
    MusicGenre: {
      name: string;
      count: number;
    };
    MusicQueue: {
      revision: number;
      items: string[];
      position: number;
      repeat_mode: string;
      shuffle: boolean;
      updated_at?: string | null;
    };
    MusicRelease: {
      id: string;
      library_id: string;
      group_id: string;
      title: string;
      edition?: string | null;
      catalog_number?: string | null;
      label?: string | null;
      year?: number | null;
      genres: string[];
      external_id?: string | null;
      artists: components["schemas"]["MusicCredit"][];
      track_count: number;
      disc_count: number;
      artwork?: components["schemas"]["ArtworkRef"] | null;
    };
    MusicReleaseDetail: {
      release: components["schemas"]["MusicRelease"];
      discs: components["schemas"]["MusicDisc"][];
    };
    MusicReleasePage: {
      items: components["schemas"]["MusicRelease"][];
      next_cursor?: string | null;
    };
    MusicRole: "artist" | "album_artist" | "composer" | "performer" | "conductor" | "producer";
    MusicTrack: {
      item: components["schemas"]["Item"];
      recording_id: string;
      recording_title: string;
      recording_external_id?: string | null;
      identity_review: boolean;
      release_id?: string | null;
      disc_id?: string | null;
      disc_number?: number | null;
      number?: number | null;
      position_label?: string | null;
      credits: components["schemas"]["MusicCredit"][];
    };
    MusicTrackPage: {
      items: components["schemas"]["MusicTrack"][];
      next_cursor?: string | null;
    };
    NamingInput: {
      folder: string;
      file: string;
    };
    NamingPreview: {
      samples: components["schemas"]["NamingSample"][];
      problem?: components["schemas"]["NamingProblem"] | null;
    };
    NamingProblem: {
      field: string;
      code: string;
      detail?: string | null;
    };
    NamingSample: {
      path: string;
    };
    NamingScheme: {
      kind: string;
      folder: string;
      file: string;
      standard_folder: string;
      standard_file: string;
      customized: boolean;
    };
    NamingSettings: {
      schemes: components["schemas"]["NamingScheme"][];
      tokens: components["schemas"]["NamingToken"][];
    };
    NamingToken: {
      name: string;
      episodic: boolean;
    };
    NavigateInput: {
      revision: number;
      action: components["schemas"]["Navigation"];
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
      queue: components["schemas"]["MusicQueue"];
      item_id: string | null;
    };
    NextPage: {
      offset: number;
    };
    NumberingHint: {
      season?: number | null;
      episodes: number[];
      absolute_episodes: number[];
    };
    OfferChannel: "web" | "msstore" | "google-play";
    OfflineCopy: {
      item_id: string;
      file_id: string;
      source_fingerprint: string;
    };
    OfflineCopyState: {
      item_id: string;
      status: components["schemas"]["OfflineCopyStatus"];
    };
    OfflineCopyStatus: "active" | "changed" | "revoked";
    OfflineDelivery: "original" | "converted";
    OfflineDownload: {
      id: string;
      item_id: string;
      file_id: string;
      source_fingerprint: string;
      delivery: components["schemas"]["OfflineDelivery"];
      state: components["schemas"]["OfflineState"];
      progress?: number | null;
      error?: string | null;
      size?: number | null;
      media_url?: string | null;
      artwork_url?: string | null;
      subtitles: components["schemas"]["OfflineSubtitle"][];
      expires_at: string;
      metadata: components["schemas"]["OfflineMetadata"];
    };
    OfflineInput: {
      item_id: string;
      file_id?: string | null;
      capabilities: components["schemas"]["Capabilities"];
    };
    OfflineMetadata: {
      kind: string;
      title: string;
      year?: number | null;
      overview?: string | null;
      duration: number;
      series?: components["schemas"]["OfflineReference"] | null;
      season?: number | null;
      episode?: number | null;
      release?: components["schemas"]["OfflineReference"] | null;
      disc?: number | null;
      track?: number | null;
      artist?: string | null;
      movie_id?: string | null;
    };
    OfflineProgress: {
      item_id: string;
      position: number;
      duration: number;
      watched: boolean;
      updated_at: string;
    };
    OfflineQuality: "original" | "1080p" | "720p";
    OfflineReference: {
      id: string;
      title: string;
    };
    OfflineSettings: {
      quality: components["schemas"]["OfflineQuality"];
      wifi_only: boolean;
      smart_downloads: boolean;
    };
    OfflineState: "preparing" | "ready" | "failed";
    OfflineSubtitle: {
      id: string;
      codec: string;
      language?: string | null;
      title?: string | null;
      forced: boolean;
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
          kind: components["schemas"]["ArtworkKind"];
          id: string;
          type: "artwork_updated";
        }
      | {
          request_id: string;
          acquisition_id: string;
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
          request: components["schemas"]["RequestCreated"];
          type: "request";
        }
      | {
          patch: components["schemas"]["Patch"];
          type: "metadata";
        }
      | {
          item_id: string;
          type: "metadata_refreshed";
        }
      | {
          request_id: string;
          search: components["schemas"]["ReleaseSearchResult"];
          type: "release_search";
        };
    OperationStarted: {
      id: string;
    };
    OperationState: "queued" | "running" | "ready" | "failed" | "cancelled";
    OrderDefinition: {
      name: string;
      revision: number;
      entries: components["schemas"]["OrderEntry"][];
    };
    OrderEntry: {
      id?: string | null;
      season?: number | null;
      number: number;
      title?: string | null;
      special: boolean;
      episode_ids: string[];
    };
    OrderSelection: {
      basis?: components["schemas"]["EpisodeOrder"] | null;
      order_id?: string | null;
    };
    OutputLimits: {
      width: number;
      height: number;
      video_bitrate: number;
      audio_bitrate: number;
      audio_channels: number;
    };
    PairingApproval: {
      approved: boolean;
    };
    PairingApprovers:
      | {
          mode: "all";
        }
      | {
          account_ids: string[];
          mode: "selected";
        };
    PairingChallenge: {
      device_code: string;
      user_code: string;
      verification_uri: string;
      expires_at: string;
      interval: number;
      server_id: string;
    };
    PairingEvent: {
      id: string;
      pairing_id: string;
      event: components["schemas"]["PairingEventKind"];
      device_name: string;
      account_name?: string | null;
      profile_name?: string | null;
      actor_name?: string | null;
      actor_profile_name?: string | null;
      administration: boolean;
      occurred_at: string;
    };
    PairingEventKind: "started" | "approved" | "denied" | "issued" | "cancelled" | "expired";
    PairingHistory: {
      items: components["schemas"]["PairingEvent"][];
      next_cursor?: string | null;
    };
    PairingPolicy: {
      enabled: boolean;
      revision: number;
      approvers: components["schemas"]["PairingApprovers"];
    };
    PairingPoll: {
      status: string;
      access_token?: string | null;
      refresh_token?: string | null;
      server_id?: string | null;
      session_id?: string | null;
      access_expires_at?: string | null;
      refresh_expires_at?: string | null;
      server_time?: string | null;
    };
    PairingReview: {
      device_name: string;
      user_code: string;
      expires_at: string;
    };
    PasswordInput: {
      password: string;
    };
    Patch: {
      provider: string;
      reference: components["schemas"]["Reference"];
      fields: {
        [key: string]: unknown;
      };
      external_ids: {
        [key: string]: unknown;
      };
      aliases?: string[];
      fetched_at: string;
      attribution: string;
    };
    Person: {
      name: string;
      role?: string | null;
      profile?: string | null;
    };
    PinChange: {
      pin: string;
      password: string;
    };
    PinInput: {
      pin: string;
    };
    Plan: {
      plan: string;
      entitlements: string[];
      valid_until?: string | null;
      subscription: boolean;
      linked: boolean;
      account_url: string;
      offers: components["schemas"]["PlanOffer"][];
    };
    PlanInput: {
      music_only?: boolean;
      item_id: string;
      capabilities: components["schemas"]["Capabilities"];
      file_id?: string | null;
      expected_fingerprint?: string | null;
      video_track?: number | null;
      audio_track?: number | null;
      subtitle_track?: number | null;
      subtitle_file_id?: string | null;
      subtitle_offset_ms?: number;
      conversion?: components["schemas"]["Conversion"];
      start_position?: number | null;
      preferred_tracks?: boolean;
    };
    PlanOffer: {
      offer_id: string;
      plan: string;
      kind: string;
      interval?: string | null;
      amount_minor: number;
      currency: string;
    };
    PlannedMove: {
      library_id: string;
      name: string;
      bytes: number;
      source: string;
      destination: string;
    };
    PlayPurchaseIds: {
      obfuscated_account_id: string;
      obfuscated_profile_id: string;
      binding: string;
    };
    PlayPurchaseInput: {
      offer_id?: string | null;
    };
    PlaybackLanguages: {
      movies: components["schemas"]["LanguageDefaults"];
      series: components["schemas"]["LanguageDefaults"];
      anime: components["schemas"]["LanguageDefaults"];
    };
    PlaybackRecord: {
      id: string;
      item_id?: string | null;
      title: string;
      context?: string | null;
      kind: string;
      device_name: string;
      user_agent?: string | null;
      viewers: string[];
      mode: string;
      started_at: string;
      updated_at: string;
      ended_at?: string | null;
      live: boolean;
      start_position: number;
      position: number;
      duration?: number | null;
      completed: boolean;
      stalls: number;
      stall_seconds: number;
      frames: number;
      dropped_frames: number;
    };
    PlaybackSession: {
      session_id: string;
      file_id: string;
      source_fingerprint: string;
      media_url: string;
      subtitle_url?: string | null;
      preview_url?: string | null;
      expires_at: string;
      plan: components["schemas"]["Decision"];
    };
    PlaybackSettings: {
      autoplay_next: boolean;
      skip_intros: boolean;
      max_quality: number;
      subtitle_size: number;
      subtitle_position: components["schemas"]["SubtitlePosition"];
      subtitle_style: components["schemas"]["SubtitleStyle"];
      subtitle_color: components["schemas"]["SubtitleColor"];
      subtitle_font: components["schemas"]["SubtitleFont"];
      buffer_ahead: number;
      buffer_behind: number;
    };
    Playlist: {
      id: string;
      name: string;
      kind: components["schemas"]["PlaylistKind"];
      revision: number;
      rules?: components["schemas"]["SmartPlaylistRules"] | null;
      items: components["schemas"]["Item"][];
      has_more: boolean;
    };
    PlaylistCondition:
      | {
          id: string;
          field: "library";
        }
      | {
          contains: string;
          field: "title";
        }
      | {
          contains: string;
          role?: components["schemas"]["MusicRole"] | null;
          field: "artist";
        }
      | {
          contains: string;
          field: "album";
        }
      | {
          from?: number | null;
          to?: number | null;
          field: "year";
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
          rules: components["schemas"]["SmartPlaylistRules"];
          kind: "smart";
        };
    PlaylistInput: {
      name: string;
      definition: components["schemas"]["PlaylistDefinition"];
    };
    PlaylistKind: "manual" | "smart";
    PlaylistMatch: "all" | "any";
    PlaylistPage: {
      items: components["schemas"]["PlaylistSummary"][];
      next_cursor?: string | null;
    };
    PlaylistSummary: {
      id: string;
      name: string;
      kind: components["schemas"]["PlaylistKind"];
      revision: number;
    };
    PlaylistUpdate: components["schemas"]["PlaylistInput"] & {
      revision: number;
    };
    Policy: {
      order: components["schemas"]["Source"][];
      fields: {
        [key: string]: components["schemas"]["Source"][];
      };
    };
    Poll: {
      device_code: string;
    };
    Preferences: {
      name?: string | null;
      unlock_minutes?: number | null;
    };
    ProgressInput: {
      position: number;
      duration: number;
      sequence: number;
      revision: number;
      telemetry?: components["schemas"]["ClientTelemetry"] | null;
    };
    Provider: "codex" | "openai" | "claude_code" | "anthropic" | "copilot" | "openrouter";
    ProviderOperation: {
      id: string;
      operation: string;
      state: components["schemas"]["OperationState"];
      result?: components["schemas"]["OperationResult"] | null;
      error_code?: string | null;
      expires_at: string;
    };
    ProviderOption: {
      provider: components["schemas"]["Provider"];
      vendor: string;
      account: string;
      access: components["schemas"]["Access"];
      key_page?: string | null;
      available: boolean;
      web_search: boolean;
    };
    ProviderRequestInput: {
      integration_id: string;
      reference: components["schemas"]["Reference"];
      kind: string;
      scope?: components["schemas"]["RequestScope"];
      protected?: boolean;
      languages?: string[];
      resolution?: number | null;
    };
    ProviderSearchInput: {
      integration_id: string;
      query: string;
      kind: string;
      locale: string;
      page?: number;
      entity?: string | null;
    };
    PurchaseChannel: "web" | "msstore";
    QueueInput: {
      revision: number;
      items: string[];
      position: number;
      repeat_mode: string;
      shuffle: boolean;
    };
    ReasonCount: {
      reason: string;
      count: number;
    };
    ReceiverPresence: {
      name: string;
    };
    Recommendation: {
      id: string;
      state: components["schemas"]["RecommendationState"];
      answer?: components["schemas"]["RecommendationAnswer"] | null;
      error?: string | null;
    };
    RecommendationAnswer: {
      understood?: string | null;
      intro: string;
      picks: components["schemas"]["RecommendedTitle"][];
      sources: components["schemas"]["WebSource"][];
      integration_id?: string | null;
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
      question: string;
      language: string;
      kind: components["schemas"]["RecommendationKind"];
      previous?: components["schemas"]["RecommendationTurn"][];
      spoken?: boolean;
    };
    RecommendationState: "running" | "done" | "failed";
    RecommendationTurn: {
      question: string;
      titles?: string[];
    };
    RecommendedKind: "movie" | "series" | "book" | "song";
    RecommendedTitle: {
      title: string;
      year?: number | null;
      kind: components["schemas"]["RecommendedKind"];
      creator?: string | null;
      reason: string;
      movie?: components["schemas"]["Movie"] | null;
      series?: components["schemas"]["TelevisionSeries"] | null;
      book?: components["schemas"]["Book"] | null;
      track?: components["schemas"]["RecommendedTrack"] | null;
      discover?: components["schemas"]["DiscoverItem"] | null;
    };
    RecommendedTrack: {
      id: string;
      release_id?: string | null;
      artists: string[];
      artwork?: components["schemas"]["ArtworkRef"] | null;
    };
    Reference: {
      entity: string;
      id: string;
      locale: string;
    };
    Refresh: {
      integration_id: string;
      reference: components["schemas"]["Reference"];
    };
    ReleaseAssessment: {
      eligible: boolean;
      review_required: boolean;
      score: number;
      reasons: string[];
      format: components["schemas"]["ReleaseFormat"];
      traits?: components["schemas"]["ReleaseTraits"];
      breakdown?: components["schemas"]["ScoreLine"][];
      coverage?: components["schemas"]["ReleaseCoverage"] | null;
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
      id: string;
      search_id: string;
      indexer_id: string;
      release: components["schemas"]["IndexedRelease"];
      assessment: components["schemas"]["ReleaseAssessment"];
      created_at: string;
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
      items: components["schemas"]["ReleaseCandidate"][];
      cursor: string;
      next_cursor?: string | null;
      search?: components["schemas"]["ReleaseSearchSummary"] | null;
    };
    ReleasePolicy: {
      format: components["schemas"]["ReleaseFormat"];
      resolution: number | null;
      fallback_resolution: number | null;
      fallback_after_hours: number;
      language: string | null;
      preferences: components["schemas"]["ReleasePreferences"];
      upgrade: components["schemas"]["UpgradeBaseline"] | null;
    };
    ReleasePreferences: {
      features: components["schemas"]["FeatureChoice"][];
      preferred_groups?: string[];
      blocked_groups?: string[];
      excluded_words?: string[];
      preferred_languages?: string[];
    };
    ReleaseSearchInput: {
      indexer_id: string;
      resolution?: number | null;
      format?: components["schemas"]["ReleaseFormat"];
      query?: string | null;
    };
    ReleaseSearchResult: {
      id: string;
      total: number;
      candidates: components["schemas"]["ReleaseCandidate"][];
      next_offset?: number | null;
    };
    ReleaseSearchSummary: {
      id: string;
      indexer_id: string;
      total: number;
      loaded: number;
      next_offset?: number | null;
      expires_at: string;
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
      title: string;
      year: number | null;
      season: number | null;
      last_season: number | null;
      complete_series: boolean;
      episodes: number[];
      resolution: number | null;
      source: components["schemas"]["ReleaseSource"];
      codec: components["schemas"]["ReleaseCodec"];
      hdr: components["schemas"]["ReleaseHdr"];
      audio: components["schemas"]["ReleaseAudio"];
      channels: string | null;
      service: string | null;
      group: string | null;
      languages: string[];
      includes_original: boolean;
      subtitled: boolean;
      edition: string | null;
      proper: boolean;
      disc_image: boolean;
      three_d: boolean;
      hardcoded: boolean;
      upscaled: boolean;
      poor_audio: boolean;
      uncensored: boolean;
    };
    RemoteCommand:
      | {
          movie_id: string;
          edition_id?: string | null;
          file_id?: string | null;
          expected_fingerprint?: string | null;
          resume: boolean;
          start_at?: number | null;
          type: "movie";
        }
      | {
          series_id?: string | null;
          start_episode_id?: string | null;
          order?: components["schemas"]["EpisodeOrder"] | null;
          order_id?: string | null;
          type: "series";
        }
      | {
          item_id: string;
          type: "item";
        }
      | {
          items: string[];
          position: number;
          type: "music";
        }
      | {
          book_id: string;
          type: "book";
        }
      | {
          type: "stop";
        };
    RemoteCommands: {
      commands: components["schemas"]["RemoteCommand"][];
    };
    RemoteReceiver: {
      id: string;
      name: string;
      local: boolean;
    };
    RemovedTitles: {
      count: number;
    };
    ReportingPolicy: {
      enabled: boolean;
      report_problems: boolean;
      metrics: string[];
    };
    RequestActivity: {
      monitor_error?: string | null;
      last_search_at?: string | null;
      next_search_at?: string | null;
      searching: boolean;
      target_library?: string | null;
      last_search?: components["schemas"]["RequestSearchSummary"] | null;
      policy: components["schemas"]["ReleasePolicy"];
    };
    RequestAssistant: {
      task: components["schemas"]["AssistantTask"];
      result?: components["schemas"]["RunResult"] | null;
      summary: string;
      created_at: string;
    };
    RequestCreated: {
      id: string;
      status: string;
    };
    RequestDetail: {
      request: components["schemas"]["MediaRequest"];
      history: components["schemas"]["RequestHistory"][];
      items: components["schemas"]["Item"][];
      episodes: components["schemas"]["EpisodeProgress"][];
    };
    RequestDownload: {
      status: string;
      download_id?: string | null;
      percentage?: number | null;
      downloaded?: number | null;
      size?: number | null;
      speed?: number | null;
      waiting?: components["schemas"]["DownloadWait"] | null;
      ahead?: number | null;
      release_title?: string | null;
      release_size?: number | null;
      score?: number | null;
      traits?: components["schemas"]["ReleaseTraits"] | null;
      library?: string | null;
      skipped?: components["schemas"]["SkippedFile"][];
    };
    RequestHistory: {
      id: number;
      request_id: string;
      status: string;
      reason?: string | null;
      created_at: string;
    };
    RequestInput: {
      kind: string;
      title: string;
      scope?: components["schemas"]["RequestScope"];
      episode_numbers?: number[];
      protected?: boolean;
      languages?: string[];
    };
    RequestPolicy: {
      profile_id: string;
      protected: boolean;
      daily_limit?: number | null;
      auto_approve: boolean;
      revision: number;
    };
    RequestPolicyInput: {
      revision: number;
      daily_limit?: number | null;
      auto_approve: boolean;
    };
    RequestPolicyProfile: {
      id: string;
      name: string;
      account_name: string;
    };
    RequestPolicyProfilePage: {
      items: components["schemas"]["RequestPolicyProfile"][];
      next_cursor?: string | null;
    };
    RequestQuotaUsage: {
      policy: components["schemas"]["RequestPolicy"];
      used: number;
      remaining?: number | null;
      next_available_at?: string | null;
      server_time: string;
    };
    RequestRelease: {
      date?: string | null;
      home_date?: string | null;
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
          season: number;
          episode: number;
          type: "episode";
        }
      | {
          episode: number;
          type: "absolute_episode";
        };
    RequestSearch: {
      id: string;
      created_at: string;
      indexer: string;
      queries: string[];
      found: number;
      usable: number;
      chosen?: string | null;
      reasons: components["schemas"]["ReasonCount"][];
      releases: components["schemas"]["FoundRelease"][];
    };
    RequestSearchSummary: {
      found: number;
      usable: number;
      rejected: number;
      reason?: string | null;
    };
    RequestSummary: {
      active: number;
      attention: number;
      approval: number;
    };
    RestoreLink: {
      url: string;
    };
    Resume: {
      pin?: string | null;
    };
    ReviewFile: {
      file_index: number;
      path: string;
      fingerprint: string;
      claims: components["schemas"]["FileClaims"];
      numbering_hint?: components["schemas"]["NumberingHint"] | null;
      episode_members?: components["schemas"]["EpisodeCoordinates"][] | null;
      metadata_files?: components["schemas"]["ReviewSubtitle"][] | null;
      subtitles: components["schemas"]["ReviewSubtitle"][];
    };
    ReviewSubtitle: {
      path: string;
      fingerprint: string;
    };
    Revision: {
      revision: number;
    };
    RevisionCheck: {
      revision: number;
    };
    RunAttempt: {
      provider: components["schemas"]["Provider"];
      model?: string | null;
      status: components["schemas"]["AttemptStatus"];
      duration_ms: number;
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
    RunState: "running" | "answered" | "failed" | "waiting";
    ScanSchedule: {
      interval_seconds: number;
      next_scan_at: string;
      revision: number;
    };
    ScanScheduleInput: {
      interval_seconds: number;
      revision: number;
    };
    ScoreLine: {
      code: string;
      points: number;
      label?: string | null;
    };
    SearchCapability: {
      function: string;
      available: boolean;
      parameters: string[];
    };
    SearchHit: {
      provider: string;
      reference: components["schemas"]["Reference"];
      kind: string;
      title: string;
      original_title?: string | null;
      year?: number | null;
      artist?: string | null;
      author?: string | null;
      disambiguation?: string | null;
    };
    SearchMonitor: {
      generation: string;
      request_id: string;
      policy: components["schemas"]["ReleasePolicy"];
      enabled: boolean;
      interval_seconds: number;
      next_search_at: string;
      last_search_at?: string | null;
      last_error?: string | null;
      automatic?: boolean;
      language?: string | null;
    };
    SearchMonitorInput: {
      generation?: string | null;
      enabled: boolean;
      interval_seconds: number;
      next_search_at?: string | null;
      automatic?: boolean;
      language?: string | null;
      format?: components["schemas"]["ReleaseFormat"];
    };
    SearchPage: {
      page: number;
      next_page?: number | null;
      items: components["schemas"]["SearchHit"][];
    };
    SearchProvider: {
      id: string;
      provider: string;
      name: string;
      kinds: string[];
    };
    Section:
      | "movies/tv"
      | "movies/anime"
      | "movies/adult"
      | "movies/hentai"
      | "series/tv"
      | "series/anime"
      | "series/adult"
      | "series/hentai"
      | "books/books"
      | "books/children"
      | "books/comics"
      | "books/manga"
      | "music";
    SelectionKind: "word" | "phrase" | "sentence" | "name" | "reference";
    SeriesSort:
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
    ServerCapabilities: {
      server_id: string;
      api_version: string;
      delivery: string[];
      video_transcoding: boolean;
      assistant: boolean;
      speech: boolean;
    };
    ServerLoad: {
      cpu?: number | null;
      cores: number;
      load?: number | null;
      memory_used?: number | null;
      memory_total?: number | null;
    };
    SettingsApproval: {
      pin?: string | null;
      password?: string | null;
    };
    SetupAccount: {
      username: string;
      password: string;
    };
    SetupStatus: {
      required: boolean;
      password_min_length: number;
    };
    SidecarSubtitle: {
      id: string;
      codec: string;
      language?: string | null;
      title: string;
      default: boolean;
      forced: boolean;
      hearing_impaired: boolean;
      selectable: boolean;
    };
    SignInCode: {
      code: string;
    };
    SignInPhase: "preparing" | "installing" | "waiting" | "testing";
    SignInStep: {
      phase: components["schemas"]["SignInPhase"];
      progress?: number | null;
      url?: string | null;
      code?: string | null;
      code_rejected?: boolean;
    };
    SkippedFile: {
      path: string;
      reason: string;
    };
    SmartPlaylistRules: {
      mode: components["schemas"]["PlaylistMatch"];
      conditions: components["schemas"]["PlaylistCondition"][];
    };
    SortOrder: "asc" | "desc";
    Source: "file" | "provider" | "tags" | "nfo" | "user";
    SpeechSetting: {
      enabled: boolean;
    };
    SpeechState: "off" | "downloading" | "ready" | "failed";
    SpeechStatus: {
      state: components["schemas"]["SpeechState"];
      progress?: number | null;
      download_size: number;
    };
    Start: {
      device_name: string;
    };
    StorageBalance: {
      settings: components["schemas"]["BalanceSettings"];
      next_run_at?: string | null;
      run?: components["schemas"]["BalanceRun"] | null;
      disks: components["schemas"]["BalanceDisk"][];
      moves: components["schemas"]["BalanceMove"][];
    };
    StorageDisk: {
      path: string;
      name: string;
      total_bytes: number;
      free_bytes: number;
    };
    StreamEncoding: {
      state: string;
      speed?: number | null;
      fps?: number | null;
      encoded_until?: number | null;
      updated_at?: string | null;
    };
    StreamOutput: {
      delivery: string;
      reason_codes: string[];
      video_codec: string;
      audio_codec: string;
      width: number;
      height: number;
      video_bitrate: number;
    };
    SubmissionStarted: {
      acquisition_id: string;
    };
    SubmissionStatus: {
      acquisition_id: string;
      request_id: string;
      title: string;
      status: string;
      download_id?: string | null;
      error_code?: string | null;
    };
    SubtitleChoice: {
      track?: number | null;
      subtitle_file_id?: string | null;
    };
    SubtitleColor: "white" | "yellow" | "cyan" | "green";
    SubtitleFont: "sans-serif" | "serif" | "monospace";
    SubtitleMode: "off" | "forced" | "foreign" | "always";
    SubtitlePosition: "bottom" | "middle" | "top";
    SubtitleStyle: "outline" | "shadow" | "box" | "system";
    TelevisionEpisode: {
      id: string;
      occurrence_id: string;
      order_entry_id?: string | null;
      display_season?: number | null;
      display_number: number;
      display_title?: string | null;
      series_id: string;
      season?: number | null;
      number?: number | null;
      absolute_number?: number | null;
      watched: boolean;
      available: boolean;
      title?: string | null;
      air_date?: string | null;
      release_pending: boolean;
      metadata_provenance: unknown;
      versions: components["schemas"]["Item"][];
    };
    TelevisionEpisodePage: {
      items: components["schemas"]["TelevisionEpisode"][];
      next_cursor?: string | null;
      order_revision?: number | null;
    };
    TelevisionExpectedEpisode: {
      season?: number | null;
      number?: number | null;
      absolute_number?: number | null;
      title?: string | null;
      air_date?: string | null;
    };
    TelevisionFacets: {
      tags: string[];
      genres: string[];
      categories: components["schemas"]["TitleCategory"][];
      unavailable: boolean;
      resolutions: number[];
    };
    TelevisionHistoryPage: {
      items: components["schemas"]["HistoryEntry"][];
      next_cursor?: number | null;
    };
    TelevisionMatch: {
      series_id?: string | null;
      series_title?: string | null;
      season?: number | null;
      episode_numbers: number[];
      absolute_episode_numbers: number[];
    };
    TelevisionNext: {
      episode?: components["schemas"]["TelevisionEpisode"] | null;
      item_id?: string | null;
    };
    TelevisionOrder: {
      id: string;
      series_id: string;
      name: string;
      revision: number;
      entry_count: number;
    };
    TelevisionReview: {
      item: components["schemas"]["Item"];
      reason: string;
    };
    TelevisionReviewPage: {
      items: components["schemas"]["TelevisionReview"][];
      next_cursor?: string | null;
    };
    TelevisionSeason: {
      id: string;
      number: number;
      episode_count: number;
    };
    TelevisionSeries: {
      id: string;
      library_id: string;
      title: string;
      kind: string;
      protected: boolean;
      external_ids: unknown;
      episode_count: number;
      available_count: number;
      watched_count: number;
      favorite: boolean;
      watchlisted: boolean;
      artwork?: components["schemas"]["ArtworkRef"] | null;
      genres: string[];
      ratings?: components["schemas"]["TitleRating"][];
    };
    TelevisionSeriesDetail: {
      metadata?: {
        [key: string]: unknown;
      };
      details?: components["schemas"]["TitleDetails"] | null;
      series: components["schemas"]["TelevisionSeries"];
      seasons: components["schemas"]["TelevisionSeason"][];
      selected_order: components["schemas"]["OrderSelection"];
    };
    TelevisionSeriesPage: {
      items: components["schemas"]["TelevisionSeries"][];
      next_cursor?: string | null;
    };
    TelevisionWatched: {
      watched: boolean;
    };
    TitleCategory: "standard" | "anime" | "adult";
    TitleDetails: {
      overview: string | null;
      tagline: string | null;
      genres: string[];
      keywords: string[];
      release_date: string | null;
      home_release_date: string | null;
      runtime: number | null;
      certification: string | null;
      minimum_age: number | null;
      rating: number | null;
      ratings: components["schemas"]["TitleRating"][];
      votes: number | null;
      status: string | null;
      original_title: string | null;
      original_language: string | null;
      studios: string[];
      networks: string[];
      countries: string[];
      collection: string | null;
      seasons: number | null;
      episodes: number | null;
      trailer: string | null;
      cast: components["schemas"]["Person"][];
      crew: components["schemas"]["Person"][];
    };
    TitleLanguages: {
      audio_language?: string | null;
      subtitle_mode?: components["schemas"]["SubtitleMode"] | null;
      subtitle_language?: string | null;
    };
    TitleRating: {
      source: string;
      value: number;
      scale: number;
      votes?: number | null;
    };
    TitleStateInput: {
      favorite?: boolean | null;
      watched?: boolean | null;
    };
    Track: {
      index: number;
      kind: string;
      codec: string;
      language?: string | null;
      title?: string | null;
      channels?: number | null;
      width?: number | null;
      height?: number | null;
      frame_rate?: number | null;
      pixel_format?: string | null;
      color_transfer?: string | null;
      profile?: string | null;
      dolby_vision: boolean;
      default: boolean;
      forced: boolean;
      hearing_impaired: boolean;
      visual_impaired: boolean;
      commentary: boolean;
      selectable: boolean;
    };
    TrackChoice: {
      file_id: string;
      audio_track?: number | null;
      subtitles?: components["schemas"]["SubtitleChoice"] | null;
    };
    Transcription: {
      text: string;
    };
    Transition: {
      status: string;
      reason?: string | null;
    };
    UpdateSettings: {
      automatic: boolean;
    };
    UpgradeBaseline: {
      resolution: number;
      score: number;
      languages: string[];
      codec: components["schemas"]["ReleaseCodec"];
      hdr: components["schemas"]["ReleaseHdr"];
      bitrate_kbps?: number | null;
      breakdown: components["schemas"]["ScoreLine"][];
    };
    UpgradeComparison: {
      gain?: components["schemas"]["UpgradeGain"] | null;
      points: number;
      bitrate_percent?: number | null;
      changes: components["schemas"]["ScoreLine"][];
    };
    UpgradeGain: "resolution" | "quality" | "efficiency";
    Upload: {
      id: string;
      name: string;
      size: number;
      received: number;
      state: string;
      error_code?: string | null;
      season?: number | null;
      episode?: number | null;
      item_id?: string | null;
      target: components["schemas"]["UploadTarget"];
      created_at: string;
      chunk_bytes: number;
    };
    UploadInput: {
      name: string;
      size: number;
      target: components["schemas"]["UploadTarget"];
    };
    UploadTarget:
      | {
          movie_id: string;
          type: "movie";
        }
      | {
          series_id: string;
          type: "series";
        }
      | {
          kind: string;
          tmdb_id: string;
          protected: boolean;
          type: "title";
        }
      | {
          category: components["schemas"]["BookCategory"];
          type: "book";
        };
    VersionChoice: {
      wanted: number;
      fallback: number;
      fallback_after_hours: number;
    };
    VideoQueue: {
      id?: string | null;
      revision: number;
      series?: components["schemas"]["TelevisionSeries"] | null;
      position: number;
      total: number;
      status: components["schemas"]["VideoQueueStatus"];
      reason?: string | null;
      current?: components["schemas"]["VideoQueueEntry"] | null;
      next?: components["schemas"]["VideoQueueEntry"] | null;
    };
    VideoQueueAdvance: {
      control: components["schemas"]["VideoQueueControl"];
      direction: number;
      completed: boolean;
    };
    VideoQueueAttachment: {
      control: components["schemas"]["VideoQueueControl"];
      playback_session_id: string;
    };
    VideoQueueClaim: {
      queue_id: string;
      revision: number;
    };
    VideoQueueControl: {
      queue_id: string;
      revision: number;
      lease_id: string;
    };
    VideoQueueEntry: {
      episode_id: string;
      item_id?: string | null;
      season?: number | null;
      number?: number | null;
      absolute_number?: number | null;
      title?: string | null;
      air_date?: string | null;
    };
    VideoQueueInput: {
      revision: number;
      series_id: string;
      order?: components["schemas"]["EpisodeOrder"] | null;
      order_id?: string | null;
      order_revision?: number | null;
      start_episode_id?: string | null;
    };
    VideoQueuePlayback: {
      queue: components["schemas"]["VideoQueue"];
      lease_id: string;
      item_id?: string | null;
    };
    VideoQueueStatus: "idle" | "ready" | "playing" | "blocked" | "complete";
    Viewer: {
      id: string;
      name: string;
      child: boolean;
      avatar?: string | null;
    };
    ViewerSelection: {
      accounts: string[];
    };
    Vpn: "none" | "nordvpn" | "wireguard";
    Wanted: {
      settings: components["schemas"]["WantedSettings"];
      revision: number;
    };
    WantedInput: {
      settings: components["schemas"]["WantedSettings"];
      revision: number;
    };
    WantedSettings: {
      versions: components["schemas"]["WantedVersions"];
      preferences: components["schemas"]["ReleasePreferences"];
      upgrades?: boolean;
    };
    WantedVersions: {
      default: components["schemas"]["VersionChoice"];
      movies?: components["schemas"]["VersionChoice"] | null;
      series?: components["schemas"]["VersionChoice"] | null;
      anime?: components["schemas"]["VersionChoice"] | null;
      adult?: components["schemas"]["VersionChoice"] | null;
      hentai?: components["schemas"]["VersionChoice"] | null;
    };
    WatchOrder: {
      key: string;
      label: string;
      groups: components["schemas"]["WatchOrderGroup"][];
    };
    WatchOrderGroup: {
      label?: string | null;
      parts: string[];
    };
    WatchStatus: "unwatched" | "in_progress" | "watched";
    Watched: {
      watched: boolean;
    };
    WatchlistEntry: {
      id: string;
      choice: components["schemas"]["CollectionChoice"];
    };
    WatchlistInput: {
      target: components["schemas"]["WatchlistTarget"];
      saved: boolean;
    };
    WatchlistKind: "movie" | "series";
    WatchlistPage: {
      items: components["schemas"]["WatchlistEntry"][];
      next_cursor?: string | null;
    };
    WatchlistSort: "added" | "title";
    WatchlistTarget:
      | {
          id: string;
          type: "series";
        }
      | {
          id: string;
          type: "movie";
        };
    WebSource: {
      title: string;
      url: string;
    };
    WindowsUpdate: {
      version: string;
      url: string;
      signature: string;
      size: number;
    };
    YoutubeAccount: {
      configured: boolean;
      profile?: components["schemas"]["YoutubeProfile"] | null;
      sign_in?: components["schemas"]["YoutubeSignIn"] | null;
    };
    YoutubeChannel: {
      id: string;
      title: string;
      avatar?: string | null;
      handle?: string | null;
      description?: string | null;
      banner?: string | null;
      subscriber_count?: number | null;
      video_count?: number | null;
    };
    YoutubeChannelPage: {
      channel: components["schemas"]["YoutubeChannel"];
      subscribed: boolean;
      videos: components["schemas"]["YoutubeVideoPage"];
    };
    YoutubeChapter: {
      start_seconds: number;
      title: string;
    };
    YoutubeHome: {
      continue_watching: components["schemas"]["YoutubeVideo"][];
      popular: components["schemas"]["YoutubeVideo"][];
    };
    YoutubeLibrary: {
      history: components["schemas"]["YoutubeVideo"][];
      liked: components["schemas"]["YoutubeVideo"][];
      playlists: components["schemas"]["YoutubePlaylist"][];
    };
    YoutubeLive: "none" | "live" | "upcoming";
    YoutubePlaylist: {
      id: string;
      title: string;
      channel_id?: string | null;
      channel_title?: string | null;
      thumbnail?: string | null;
      item_count?: number | null;
      description?: string | null;
    };
    YoutubePlaylistPage: {
      playlist?: components["schemas"]["YoutubePlaylist"] | null;
      items: components["schemas"]["YoutubeVideo"][];
      next?: string | null;
    };
    YoutubePlaylists: {
      items: components["schemas"]["YoutubePlaylist"][];
      next?: string | null;
    };
    YoutubeProfile: {
      channel_id?: string | null;
      name?: string | null;
      avatar?: string | null;
    };
    YoutubeProgressInput: {
      position_seconds: number;
      duration_seconds?: number | null;
    };
    YoutubeRating: "like" | "dislike" | "none";
    YoutubeRatingInput: {
      rating: components["schemas"]["YoutubeRating"];
    };
    YoutubeSearchResults: {
      channels: components["schemas"]["YoutubeChannel"][];
      playlists: components["schemas"]["YoutubePlaylist"][];
      videos: components["schemas"]["YoutubeVideo"][];
      next?: string | null;
    };
    YoutubeSetup: {
      configured: boolean;
      client_id?: string | null;
    };
    YoutubeSetupInput: {
      client_id: string;
      client_secret: string;
    };
    YoutubeSignIn: {
      code: string;
      url: string;
      expires_at: string;
      interval_seconds: number;
    };
    YoutubeSubscription: {
      subscribed: boolean;
    };
    YoutubeSubscriptionInput: {
      subscribed: boolean;
    };
    YoutubeUploadKind: "videos" | "shorts" | "live";
    YoutubeVideo: {
      id: string;
      title: string;
      channel_id: string;
      channel_title: string;
      channel_avatar?: string | null;
      thumbnail?: string | null;
      published_at?: string | null;
      duration_seconds?: number | null;
      view_count?: number | null;
      live: components["schemas"]["YoutubeLive"];
      scheduled_at?: string | null;
      progress_seconds?: number | null;
      watched: boolean;
    };
    YoutubeVideoDetail: {
      video: components["schemas"]["YoutubeVideo"];
      description: string;
      like_count?: number | null;
      comment_count?: number | null;
      tags: string[];
      chapters: components["schemas"]["YoutubeChapter"][];
      embeddable: boolean;
      channel: components["schemas"]["YoutubeChannel"];
      subscribed: boolean;
      rating: components["schemas"]["YoutubeRating"];
      more_from_channel: components["schemas"]["YoutubeVideo"][];
    };
    YoutubeVideoPage: {
      items: components["schemas"]["YoutubeVideo"][];
      next?: string | null;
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
  discovery: {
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
          "application/json": components["schemas"]["Discovery"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  auth_accounts: {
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
          "application/json": components["schemas"]["Account"][];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  auth_create_account: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["AccountInput"];
      };
    };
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  auth_delete_account: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  auth_update_account: {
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
        "application/json": components["schemas"]["AccountUpdate"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  auth_update_account_avatar: {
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
        "application/octet-stream": number[];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  auth_remove_account_avatar: {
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
          "application/json": components["schemas"]["Avatar"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  auth_reset_account_password: {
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
        "application/json": components["schemas"]["PasswordInput"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  auth_clear_account_pin: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  download_submission: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  download_submission_cancel: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  activity_history: {
    parameters: {
      query?: {
        before?: string;
        account?: string;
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
          "application/json": components["schemas"]["PlaybackRecord"][];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  activity_streams: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  ai_overview: {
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
          "application/json": components["schemas"]["AssistantOverview"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  ai_activate: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["ActiveSelection"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  ai_autopilot: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["AutopilotSetting"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  ai_connect: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["ConnectionRequest"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["AssistantConnection"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  ai_disconnect: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  ai_sign_in_code: {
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
        "application/json": components["schemas"]["SignInCode"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  ai_history: {
    parameters: {
      query?: {
        before?: string;
        task?: components["schemas"]["AssistantTask"];
        request?: string;
        failed?: boolean;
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
          "application/json": components["schemas"]["AssistantHistory"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  androidAppUpdate: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        variant: string;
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
          "application/json": components["schemas"]["AndroidUpdate"] | null;
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  downloadAndroidAppUpdate: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        variant: string;
        version: string;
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
          "application/vnd.android.package-archive": number[];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  windowsAppUpdate: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        installer: string;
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
          "application/json": components["schemas"]["WindowsUpdate"];
        };
      };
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  downloadWindowsAppUpdate: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        installer: string;
        version: string;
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
          "application/octet-stream": number[];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  artwork_get: {
    parameters: {
      query: {
        variant?: "poster" | "backdrop";
        fingerprint: string;
      };
      header?: never;
      path: {
        kind: components["schemas"]["ArtworkKind"];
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
          "image/jpeg": number[];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  artwork_candidates: {
    parameters: {
      query: {
        integration_id: string;
        entity: string;
        provider_id: string;
      };
      header?: never;
      path: {
        kind: components["schemas"]["ArtworkKind"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  artwork_choose_image: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        kind: components["schemas"]["ArtworkKind"];
        id: string;
        variant: components["schemas"]["ArtworkVariant"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  artwork_remove_image: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        kind: components["schemas"]["ArtworkKind"];
        id: string;
        variant: components["schemas"]["ArtworkVariant"];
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
          "application/json": components["schemas"]["ArtworkRef"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  artwork_upload_image: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        kind: components["schemas"]["ArtworkKind"];
        id: string;
        variant: components["schemas"]["ArtworkVariant"];
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/octet-stream": number[];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  artwork_refresh_one: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        kind: components["schemas"]["ArtworkKind"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  artwork_selection: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        kind: components["schemas"]["ArtworkKind"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  artwork_select: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        kind: components["schemas"]["ArtworkKind"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  auth_create_api_token: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["ApiTokenInput"];
      };
    };
    responses: {
      201: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["CreatedApiToken"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  auth_approve_settings: {
    parameters: {
      query?: never;
      header?: never;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  pairing_approve: {
    parameters: {
      query?: never;
      header?: never;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  pairing_cancel: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["Poll"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  pairing_challenge: {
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
          "application/json": components["schemas"]["PairingReview"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  pairing_invitation_create: {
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
          "application/json": components["schemas"]["Invitation"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  pairing_invitation_claim: {
    parameters: {
      query?: never;
      header?: never;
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
          "application/json": components["schemas"]["PairingChallenge"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  pairing_invitation_review: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  pairing_invitation_cancel: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  pairing_poll: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["Poll"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["PairingPoll"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  pairing_refresh: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["DeviceRefresh"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["DeviceCredential"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  pairing_start: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["Start"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["PairingChallenge"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  auth_login: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["Login"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  auth_logout: {
    parameters: {
      query?: never;
      header?: never;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  auth_me: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  auth_update_me: {
    parameters: {
      query?: never;
      header?: never;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  auth_avatar: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  auth_update_avatar: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/octet-stream": number[];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  auth_remove_avatar: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  auth_refresh: {
    parameters: {
      query?: never;
      header?: never;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  auth_lock_session: {
    parameters: {
      query?: never;
      header?: never;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  auth_resume_session: {
    parameters: {
      query?: never;
      header?: never;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  auth_session_viewers: {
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
          "application/json": components["schemas"]["Viewer"][];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  auth_choose_viewers: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  auto_requests: {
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
          "application/json": components["schemas"]["AutoRequestRule"][];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  auto_requests_update: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        kind: components["schemas"]["AutoRequestKind"];
        list: components["schemas"]["AutoRequestList"];
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["AutoRequestInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["AutoRequestRule"][];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  books_list: {
    parameters: {
      query?: {
        query?: string;
        library_id?: string;
        category?: components["schemas"]["BookCategory"];
        author?: string;
        series?: string;
        genres?: string;
        language?: string;
        year?: number;
        publisher?: string;
        status?: components["schemas"]["WatchStatus"];
        available?: boolean;
        sort?: components["schemas"]["BookSort"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  books_facets: {
    parameters: {
      query?: {
        library_id?: string;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  books_series: {
    parameters: {
      query?: {
        query?: string;
        library_id?: string;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  books_detail: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  books_assistant_ask: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  books_assistant_answer: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
        request: string;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  books_file: {
    parameters: {
      query?: {
        download?: boolean;
      };
      header?: {
        Range?: string | null;
        "If-Range"?: string | null;
        "If-None-Match"?: string | null;
      };
      path: {
        id: string;
        file: string;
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
          "application/octet-stream": string;
        };
      };
      206: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/octet-stream": string;
        };
      };
      304: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      416: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  books_file_head: {
    parameters: {
      query?: {
        download?: boolean;
      };
      header?: {
        Range?: string | null;
        "If-Range"?: string | null;
        "If-None-Match"?: string | null;
      };
      path: {
        id: string;
        file: string;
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
          "application/octet-stream": string;
        };
      };
      206: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/octet-stream": string;
        };
      };
      304: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      416: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  books_page: {
    parameters: {
      query?: never;
      header?: {
        "If-None-Match"?: string | null;
      };
      path: {
        id: string;
        file: string;
        page: number;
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
          "image/jpeg": string;
        };
      };
      304: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  books_text: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
        file: string;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  books_save_progress: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  books_clear_progress: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  collections_list: {
    parameters: {
      query?: {
        library_id?: string;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  collections_create: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["CollectionInput"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  collections_choices: {
    parameters: {
      query: {
        library_id?: string;
        kind: components["schemas"]["ChoiceKind"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  collections_rename: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  collections_delete: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  collections_entries: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  collections_edit: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  catalog_continue_watching: {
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
          "application/json": components["schemas"]["Item"][];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  catalog_dismiss_continue_watching: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  device_settings_current: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  device_settings_report: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  pairing_devices: {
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
          "application/json": components["schemas"]["Device"][];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  pairing_configure_device: {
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
        "application/json": components["schemas"]["DeviceConfiguration"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  pairing_revoke: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  device_settings_inspect: {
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
          "application/json": components["schemas"]["DeviceSettings"] | null;
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  device_settings_update: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  discover_browse: {
    parameters: {
      query: {
        kind: string;
        category?: components["schemas"]["BookCategory"];
        list?: string;
        query?: string;
        genre?: string;
        year?: number;
        sort?: string;
        language?: string;
        locales?: string;
        page?: number;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  discover_details: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  discover_genres: {
    parameters: {
      query: {
        kind: string;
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
          "application/json": components["schemas"]["DiscoverGenre"][];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  discover_image: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        size: string;
        file: string;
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
          "application/json": components["schemas"]["DiscoverImage"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  downloader_settings: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  downloader_update: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  downloader_reconnect: {
    parameters: {
      query?: never;
      header?: never;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  downloader_space_update: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  downloads_list: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  downloads_action: {
    parameters: {
      query?: never;
      header?: never;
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
          "application/json": unknown;
        };
      };
      202: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["SubmissionStarted"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  acquisition_import_review: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        download_id: string;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  requests_events: {
    parameters: {
      query?: never;
      header?: {
        "Last-Event-ID"?: number | null;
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
          "text/event-stream": string;
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  franchises_list: {
    parameters: {
      query?: {
        movie_id?: string;
        series_id?: string;
        query?: string;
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
          "application/json": components["schemas"]["FranchiseSummary"][];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  franchises_detail: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  franchises_auto_request: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  imports_list: {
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
          "application/json": components["schemas"]["Import"][];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  imports_create: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["ImportInput"];
      };
    };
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  imports_retry: {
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
      202: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  indexer_priority_update: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  integrations_list: {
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
          "application/json": components["schemas"]["Integration"][];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  integrations_create: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["IntegrationInput"];
      };
    };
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  integrations_update: {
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
        "application/json": components["schemas"]["IntegrationUpdate"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  integrations_delete: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  integrations_set_enabled: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  indexer_capabilities: {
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
      202: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["OperationStarted"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  metadata_fetch: {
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
        "application/json": components["schemas"]["Reference"];
      };
    };
    responses: {
      202: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["OperationStarted"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  integrations_test: {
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
      202: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["OperationStarted"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  catalog_items: {
    parameters: {
      query?: {
        query?: string;
        library_id?: string;
        section?: components["schemas"]["CatalogSection"];
        sort?: components["schemas"]["CatalogSort"];
        cursor?: string;
        limit?: number;
        favorites?: boolean;
        continue_watching?: boolean;
        unwatched?: boolean;
        group_titles?: boolean;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  catalog_item: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  catalog_edit_item: {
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
        "application/json": components["schemas"]["MetadataEdit"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  catalog_favorite: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  catalog_unfavorite: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  item_languages_remember: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  metadata_inspect: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  metadata_reset_override: {
    parameters: {
      query?: never;
      header?: never;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  metadata_history: {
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
          "application/json": components["schemas"]["MetadataHistory"][];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  metadata_restore: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
        history_id: number;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  metadata_refresh: {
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
        "application/json": components["schemas"]["Refresh"];
      };
    };
    responses: {
      202: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["OperationStarted"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  item_tracks: {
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
          "application/json": components["schemas"]["FileTracks"][];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  catalog_watched: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  jobs_list: {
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
          "application/json": components["schemas"]["Job"][];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  catalog_libraries: {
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
          "application/json": components["schemas"]["Library"][];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  catalog_create_library: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["LibraryInput"];
      };
    };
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  catalog_delete_library: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  catalog_update_library: {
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
        "application/json": components["schemas"]["LibraryUpdate"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  catalog_import: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  catalog_remove_library_folder: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
        folder_id: string;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  metadata_policy: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  metadata_set_policy: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  catalog_add_library_root: {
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
        "application/json": components["schemas"]["LibraryRootInput"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  catalog_scan: {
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
          "application/json": components["schemas"]["JobId"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  library_scan_schedule: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  library_scan_schedule_update: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  metadata_credits: {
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
          "application/json": components["schemas"]["Manifest"][];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  metadata_providers: {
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
          "application/json": components["schemas"]["Manifest"][];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  metadata_search_start: {
    parameters: {
      query?: never;
      header?: never;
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
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["OperationStarted"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  metadata_search_providers: {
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
          "application/json": components["schemas"]["SearchProvider"][];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  movies_list: {
    parameters: {
      query?: {
        query?: string;
        library_id?: string;
        cursor?: string;
        limit?: number;
        sort?: components["schemas"]["MovieSort"];
        order?: components["schemas"]["SortOrder"];
        genres?: string;
        tags?: string;
        related?: string;
        year_min?: number;
        year_max?: number;
        status?: components["schemas"]["WatchStatus"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  movies_facets: {
    parameters: {
      query?: {
        library_id?: string;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  movies_match: {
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
        "application/json": components["schemas"]["MovieMatch"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  movies_reviews: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  movies_detail: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  movies_select_edition: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  movies_delete_files: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  movies_delete_file: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
        file_id: string;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  movie_languages: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  movie_languages_forget: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  movie_metadata_links: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  movie_metadata_link: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  movie_metadata_automatic: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  movies_playback: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  movies_state: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  movies_versions: {
    parameters: {
      query?: {
        edition_id?: string;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  music_artists: {
    parameters: {
      query?: {
        query?: string;
        library_id?: string;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  music_artist: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  music_facets: {
    parameters: {
      query?: {
        library_id?: string;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  music_metadata: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        kind: components["schemas"]["MusicEntityKind"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  music_metadata_edit: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        kind: components["schemas"]["MusicEntityKind"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  music_metadata_history: {
    parameters: {
      query?: {
        cursor?: number;
      };
      header?: never;
      path: {
        kind: components["schemas"]["MusicEntityKind"];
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
          "application/json": components["schemas"]["MusicEntityHistoryPage"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  music_metadata_restore: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        kind: components["schemas"]["MusicEntityKind"];
        id: string;
        history_id: number;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  music_playlists: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  music_create_playlist: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["PlaylistInput"];
      };
    };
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  music_playlist: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  music_update_playlist: {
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
        "application/json": components["schemas"]["PlaylistUpdate"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  music_delete_playlist: {
    parameters: {
      query: {
        revision: number;
      };
      header?: never;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  music_queue: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  music_set_queue: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  music_navigate_queue: {
    parameters: {
      query?: never;
      header?: never;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  music_releases: {
    parameters: {
      query?: {
        query?: string;
        library_id?: string;
        artist_id?: string;
        group_id?: string;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  music_release: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  music_release_tracks: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  naming_settings: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  naming_update: {
    parameters: {
      query?: never;
      header?: never;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  naming_preview: {
    parameters: {
      query?: never;
      header?: never;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  offline_prepare: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["OfflineInput"];
      };
    };
    responses: {
      200: {
        headers: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  offline_remove: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  offline_artwork: {
    parameters: {
      query: {
        ticket: string;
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
          "image/jpeg": string;
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  offline_complete: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  offline_hls: {
    parameters: {
      query: {
        ticket: string;
      };
      header?: {
        Range?: string | null;
        "If-Range"?: string | null;
        "If-None-Match"?: string | null;
      };
      path: {
        id: string;
        asset: string;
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
          "application/octet-stream": string;
        };
      };
      206: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/octet-stream": string;
        };
      };
      304: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      416: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      503: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  offline_hls_head: {
    parameters: {
      query: {
        ticket: string;
      };
      header?: {
        Range?: string | null;
        "If-Range"?: string | null;
        "If-None-Match"?: string | null;
      };
      path: {
        id: string;
        asset: string;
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
          "application/octet-stream": string;
        };
      };
      206: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/octet-stream": string;
        };
      };
      304: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      416: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      503: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  offline_media: {
    parameters: {
      query: {
        ticket: string;
      };
      header?: {
        Range?: string | null;
        "If-Range"?: string | null;
        "If-None-Match"?: string | null;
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
          "application/octet-stream": string;
        };
      };
      206: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/octet-stream": string;
        };
      };
      304: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      416: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  offline_media_head: {
    parameters: {
      query: {
        ticket: string;
      };
      header?: {
        Range?: string | null;
        "If-Range"?: string | null;
        "If-None-Match"?: string | null;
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
          "application/octet-stream": string;
        };
      };
      206: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/octet-stream": string;
        };
      };
      304: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      416: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  offline_subtitle: {
    parameters: {
      query: {
        ticket: string;
      };
      header?: never;
      path: {
        id: string;
        subtitle: string;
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
          "text/plain": string;
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  offline_sync: {
    parameters: {
      query?: never;
      header?: never;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  openapi: {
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
          "application/json": unknown;
        };
      };
    };
  };
  plan: {
    parameters: {
      query?: {
        channel?: components["schemas"]["OfferChannel"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  plan_checkout: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["CheckoutInput"];
      };
    };
    responses: {
      200: {
        headers: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  plan_checkout_progress: {
    parameters: {
      query?: {
        channel?: components["schemas"]["OfferChannel"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  plan_import_licence: {
    parameters: {
      query?: never;
      header?: never;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  plan_play_purchase_ids: {
    parameters: {
      query?: never;
      header?: never;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  plan_refresh: {
    parameters: {
      query?: {
        channel?: components["schemas"]["OfferChannel"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  plan_restore: {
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
          "application/json": components["schemas"]["RestoreLink"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  playback_plan: {
    parameters: {
      query?: never;
      header?: never;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  playback_create: {
    parameters: {
      query?: never;
      header?: never;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  playback_cancel: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  playback_hls: {
    parameters: {
      query: {
        ticket: string;
      };
      header?: {
        Range?: string | null;
        "If-Range"?: string | null;
        "If-None-Match"?: string | null;
        "If-Modified-Since"?: string | null;
      };
      path: {
        id: string;
        asset: string;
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
          "application/octet-stream": string;
        };
      };
      206: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/octet-stream": string;
        };
      };
      304: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      416: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  playback_hls_head: {
    parameters: {
      query: {
        ticket: string;
      };
      header?: {
        Range?: string | null;
        "If-Range"?: string | null;
        "If-None-Match"?: string | null;
        "If-Modified-Since"?: string | null;
      };
      path: {
        id: string;
        asset: string;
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
          "application/octet-stream": string;
        };
      };
      206: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/octet-stream": string;
        };
      };
      304: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      416: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  playback_lyrics: {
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
          "application/json": components["schemas"]["Lyrics"] | null;
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  playback_lyrics_head: {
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
          "application/json": components["schemas"]["Lyrics"] | null;
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  playback_original: {
    parameters: {
      query: {
        ticket: string;
      };
      header?: {
        Range?: string | null;
        "If-Range"?: string | null;
        "If-None-Match"?: string | null;
        "If-Modified-Since"?: string | null;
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
          "application/octet-stream": string;
        };
      };
      206: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/octet-stream": string;
        };
      };
      304: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      416: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  playback_original_head: {
    parameters: {
      query: {
        ticket: string;
      };
      header?: {
        Range?: string | null;
        "If-Range"?: string | null;
        "If-None-Match"?: string | null;
        "If-Modified-Since"?: string | null;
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
          "application/octet-stream": string;
        };
      };
      206: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/octet-stream": string;
        };
      };
      304: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
      416: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  playback_preview: {
    parameters: {
      query: {
        ticket: string;
        at: number;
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
          "image/jpeg": string;
        };
      };
      503: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  playback_progress: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  playback_renew: {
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
          "application/json": components["schemas"]["Expiry"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  playback_subtitles: {
    parameters: {
      query: {
        ticket: string;
      };
      header?: {
        Range?: string | null;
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
          "text/vtt": string;
        };
      };
      206: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "text/vtt": string;
        };
      };
      503: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  playback_subtitles_head: {
    parameters: {
      query: {
        ticket: string;
      };
      header?: {
        Range?: string | null;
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
          "text/vtt": string;
        };
      };
      206: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "text/vtt": string;
        };
      };
      503: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  profile_appearance: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  profile_appearance_update: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  profile_playback_languages: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  profile_playback_languages_update: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  requests_policy: {
    parameters: {
      query?: {
        protected?: boolean;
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
          "application/json": components["schemas"]["RequestPolicy"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  requests_update_policy: {
    parameters: {
      query?: {
        protected?: boolean;
      };
      header?: never;
      path: {
        id: string;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  auth_lock: {
    parameters: {
      query?: never;
      header?: never;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  auth_set_pin: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["PinChange"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  auth_unlock: {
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
          "application/json": components["schemas"]["Expiry"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  provider_operation: {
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
          "application/json": components["schemas"]["ProviderOperation"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  provider_operation_cancel: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  recommendations_ask: {
    parameters: {
      query?: never;
      header?: never;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  recommendations_answer: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  remote_receive: {
    parameters: {
      query?: never;
      header?: never;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  remote_receivers: {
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
          "application/json": components["schemas"]["RemoteReceiver"][];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  remote_send: {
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
        "application/json": components["schemas"]["RemoteCommand"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  catalog_removed_titles: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  catalog_purge_removed_titles: {
    parameters: {
      query?: never;
      header?: never;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  requests_policy_profiles: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  requests_list: {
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
          "application/json": components["schemas"]["MediaRequest"][];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  requests_create: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["RequestInput"];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["RequestCreated"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  request_from_provider: {
    parameters: {
      query?: never;
      header?: never;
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
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["OperationStarted"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  requests_quota: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  requests_summary: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  requests_detail: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  requests_transition: {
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
        "application/json": components["schemas"]["Transition"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  request_release_search: {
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
        "application/json": components["schemas"]["ReleaseSearchInput"];
      };
    };
    responses: {
      202: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["OperationStarted"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  request_release_search_next: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
        search_id: string;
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
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["OperationStarted"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  request_releases: {
    parameters: {
      query?: {
        search_id?: string;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  request_release_submit: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
        release_id: string;
      };
      cookie?: never;
    };
    requestBody?: never;
    responses: {
      202: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["OperationStarted"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  request_search_monitor: {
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
          "application/json": components["schemas"]["SearchMonitor"] | null;
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  request_search_monitor_update: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  request_searches: {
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
          "application/json": components["schemas"]["RequestSearch"][];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  artwork_refresh_status: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  artwork_refresh_update: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  artwork_refresh_all: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  serverCapabilities: {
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
          "application/json": components["schemas"]["ServerCapabilities"];
        };
      };
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  connectionOptions: {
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
          "application/json": components["schemas"]["ConnectionOptions"];
        };
      };
      401: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
      403: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  mimorii_status: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  mimorii_enroll: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  mimorii_disconnect: {
    parameters: {
      query?: never;
      header?: never;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  mimorii_preferences: {
    parameters: {
      query?: never;
      header?: never;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  pairing_history: {
    parameters: {
      query?: {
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
          "application/json": components["schemas"]["PairingHistory"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  pairing_policy: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  pairing_update_policy: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  playback_cache_status: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  playback_cache_update: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  setup_status: {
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
          "application/json": components["schemas"]["SetupStatus"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  setup_create: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["SetupAccount"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  speech_update: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  speech_transcribe: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/octet-stream": number[];
      };
    };
    responses: {
      200: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Transcription"];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  speech_warmup: {
    parameters: {
      query?: never;
      header?: never;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  storage_balance: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  storage_balance_update: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  storage_balance_plan: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  storage_balance_run: {
    parameters: {
      query?: never;
      header?: never;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  storage_balance_stop: {
    parameters: {
      query?: never;
      header?: never;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  storage_disks: {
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
          "application/json": components["schemas"]["StorageDisk"][];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  storage_disk_folders: {
    parameters: {
      query: {
        disk: string;
        path?: string;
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
          "application/json": string[];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  television_watched: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  television_match: {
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
        "application/json": components["schemas"]["TelevisionMatch"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  television_order: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  television_update_order: {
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
        "application/json": components["schemas"]["OrderDefinition"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  television_delete_order: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  television_order_history: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  television_restore_order: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
        history_id: number;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["RevisionCheck"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  video_queue: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  video_set_queue: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  video_attach_queue: {
    parameters: {
      query?: never;
      header?: never;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  video_claim_queue: {
    parameters: {
      query?: never;
      header?: never;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  video_navigate_queue: {
    parameters: {
      query?: never;
      header?: never;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  television_reviews: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  television_series: {
    parameters: {
      query?: {
        query?: string;
        library_id?: string;
        cursor?: string;
        limit?: number;
        sort?: components["schemas"]["SeriesSort"];
        order?: components["schemas"]["SortOrder"];
        genres?: string;
        tags?: string;
        related?: string;
        category?: components["schemas"]["TitleCategory"];
        status?: components["schemas"]["WatchStatus"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  television_facets: {
    parameters: {
      query?: {
        library_id?: string;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  television_detail: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  television_episodes: {
    parameters: {
      query?: {
        season?: number;
        order?: components["schemas"]["EpisodeOrder"];
        order_id?: string;
        order_revision?: number;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  television_expected: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  television_set_expected: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  television_expected_history: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  television_restore_expected: {
    parameters: {
      query?: never;
      header?: never;
      path: {
        id: string;
        history_id: number;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["RevisionCheck"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  series_languages: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  series_languages_forget: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  television_next: {
    parameters: {
      query?: {
        order?: components["schemas"]["EpisodeOrder"];
        order_id?: string;
        order_revision?: number;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  television_select_order: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  television_order_members: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  television_orders: {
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
          "application/json": components["schemas"]["TelevisionOrder"][];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  television_create_order: {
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
        "application/json": components["schemas"]["OrderDefinition"];
      };
    };
    responses: {
      200: {
        headers: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  television_state: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  uploads_list: {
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
          "application/json": components["schemas"]["Upload"][];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  uploads_create: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["UploadInput"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  uploads_inspect: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  uploads_cancel: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  uploads_append: {
    parameters: {
      query: {
        offset: number;
      };
      header?: never;
      path: {
        id: string;
      };
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/octet-stream": number[];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  uploads_episode: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  wanted: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  wanted_update: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  watchlist_list: {
    parameters: {
      query?: {
        library_id?: string;
        kind?: components["schemas"]["WatchlistKind"];
        query?: string;
        available?: boolean;
        sort?: components["schemas"]["WatchlistSort"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  watchlist_save: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["WatchlistInput"];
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  youtube_account: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  youtube_sign_out: {
    parameters: {
      query?: never;
      header?: never;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  youtube_channel: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  youtube_channel_playlists: {
    parameters: {
      query?: {
        page?: string;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  youtube_subscribe: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  youtube_channel_videos: {
    parameters: {
      query?: {
        kind?: components["schemas"]["YoutubeUploadKind"];
        page?: string;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  youtube_feed: {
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
          "application/json": components["schemas"]["YoutubeVideo"][];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  youtube_history: {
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
          "application/json": components["schemas"]["YoutubeVideo"][];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  youtube_home: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  youtube_library: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  youtube_playlist: {
    parameters: {
      query?: {
        page?: string;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  youtube_search: {
    parameters: {
      query: {
        q: string;
        page?: string;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  youtube_setup: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  youtube_configure: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  youtube_remove_setup: {
    parameters: {
      query?: never;
      header?: never;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  youtube_sign_in: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  youtube_cancel_sign_in: {
    parameters: {
      query?: never;
      header?: never;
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  youtube_sign_in_poll: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  youtube_subscriptions: {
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
          "application/json": components["schemas"]["YoutubeChannel"][];
        };
      };
      default: {
        headers: {
          [name: string]: unknown;
        };
        content: {
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  youtube_video: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  youtube_save_progress: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  youtube_dismiss_progress: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  youtube_rate: {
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
          "application/json": components["schemas"]["Error"];
        };
      };
    };
  };
  liveness: {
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
        content?: never;
      };
    };
  };
  readiness: {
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
        content?: never;
      };
      503: {
        headers: {
          [name: string]: unknown;
        };
        content?: never;
      };
    };
  };
}
