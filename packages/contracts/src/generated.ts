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
  "/api/v1/libraries/standard": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["catalog_create_standard_library"];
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
  "/api/v1/libraries/{id}/folders": {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    get?: never;
    put?: never;
    post: operations["catalog_add_library_folder"];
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
      admin: boolean;
      adult: boolean;
      allowed_age?: number | null;
      avatar?: string | null;
      birth_year?: number | null;
      child: boolean;
      id: string;
      name: string;
      pin: boolean;
      rating_offset: number;
      username: string;
    };
    AccountInput: {
      admin?: boolean;
      adult: boolean;
      birth_year?: number | null;
      child?: boolean;
      name?: string | null;
      password: string;
      rating_offset?: number;
      username: string;
    };
    AccountUpdate: {
      admin?: boolean | null;
      adult?: boolean | null;
      birth_year?: number | null;
      child?: boolean | null;
      name?: string | null;
      rating_offset?: number | null;
      username?: string | null;
    };
    Action: {
      action: string;
      confirmation?: components["schemas"]["ImportConfirmation"] | null;
      download_id?: string | null;
      nzb?: string | null;
      request_id?: string | null;
    };
    ActiveSelection: {
      connection: string;
      model?: string | null;
    };
    ActiveStream: {
      encoding?: components["schemas"]["StreamEncoding"] | null;
      output: components["schemas"]["StreamOutput"];
      record: components["schemas"]["PlaybackRecord"];
      telemetry?: components["schemas"]["ClientTelemetry"] | null;
      telemetry_at?: string | null;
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
      led_count: number;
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
      black_bars: boolean;
      brightness: number;
      controllers: components["schemas"]["AmbientController"][];
      enabled: boolean;
      mode: components["schemas"]["AmbientMode"];
      smoothing_ms: number;
    };
    AmbientSide: "top" | "right" | "bottom" | "left";
    AndroidUpdate: {
      download_path: string;
      sha256: string;
      size: number;
      version: string;
      version_code: number;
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
      administration?: boolean;
      deny?: boolean;
      user_code: string;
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
      integration_id: string;
      reference: components["schemas"]["Reference"];
    };
    ArtworkKind: "item" | "movie" | "series" | "release" | "artist";
    ArtworkMode: "local" | "provider" | "custom" | "none";
    ArtworkProviderChoice: {
      entities: string[];
      integration_id: string;
      name: string;
      provider: string;
      references: components["schemas"]["Reference"][];
    };
    ArtworkRef: {
      backdrop_fingerprint?: string | null;
      fingerprint: string;
      id: string;
      kind: components["schemas"]["ArtworkKind"];
    };
    ArtworkRefreshPolicy: {
      interval_days: number;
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
      integration_id?: string | null;
      mode: components["schemas"]["ArtworkMode"];
      pending?: components["schemas"]["ProviderOperation"] | null;
      providers: components["schemas"]["ArtworkProviderChoice"][];
      reference?: components["schemas"]["Reference"] | null;
      refreshed_at?: string | null;
      refreshes: boolean;
      scan?: components["schemas"]["Job"] | null;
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
      source_language?: string | null;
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
    AssistantConnection: {
      error?: string | null;
      id: string;
      model?: string | null;
      models: string[];
      paused_until?: string | null;
      provider: components["schemas"]["Provider"];
      recommended_model?: string | null;
      sign_in?: components["schemas"]["SignInStep"] | null;
      state: components["schemas"]["ConnectionState"];
    };
    AssistantHistory: {
      next?: string | null;
      runs: components["schemas"]["AssistantRun"][];
    };
    AssistantOverview: {
      active?: string | null;
      autopilot: boolean;
      connections: components["schemas"]["AssistantConnection"][];
      providers: components["schemas"]["ProviderOption"][];
      speech: components["schemas"]["SpeechStatus"];
    };
    AssistantRun: {
      attempts: components["schemas"]["RunAttempt"][];
      created_at: string;
      finished_at?: string | null;
      id: string;
      model?: string | null;
      provider?: components["schemas"]["Provider"] | null;
      request_id?: string | null;
      result?: components["schemas"]["RunResult"] | null;
      sources: components["schemas"]["WebSource"][];
      state: components["schemas"]["RunState"];
      summary?: string | null;
      task: components["schemas"]["AssistantTask"];
      title: string;
    };
    AssistantTask:
      | "import_identity"
      | "release_names"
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
      minimum_rating?: number | null;
      top: number;
    };
    AutoRequestKind: "movie" | "anime_movie" | "series" | "anime";
    AutoRequestList: "trending" | "popular" | "new" | "upcoming" | "top_rated";
    AutoRequestRule: {
      enabled: boolean;
      kind: components["schemas"]["AutoRequestKind"];
      last_error?: string | null;
      last_run_at?: string | null;
      list: components["schemas"]["AutoRequestList"];
      minimum_rating?: number | null;
      requested: number;
      top: number;
    };
    AutopilotSetting: {
      enabled: boolean;
    };
    Avatar: {
      data_url?: string | null;
    };
    BalanceDisk: {
      folders: components["schemas"]["BalanceFolder"][];
      free_bytes: number;
      mount: string;
      target_used?: number | null;
      total_bytes: number;
    };
    BalanceFolder: {
      balanced: boolean;
      id: string;
      kind: string;
      library_id: string;
      library_name: string;
      path: string;
    };
    BalanceMove: {
      bytes: number;
      created_at: string;
      destination: string;
      error_code?: string | null;
      id: string;
      library_id: string;
      name: string;
      progress: number;
      source: string;
      state: components["schemas"]["MoveState"];
      updated_at: string;
    };
    BalancePlan: {
      bytes: number;
      count: number;
      moves: components["schemas"]["PlannedMove"][];
    };
    BalanceRun: {
      finished_at?: string | null;
      moved_bytes: number;
      moves: number;
      outcome?: components["schemas"]["RunOutcome"] | null;
      started_at: string;
      until?: string | null;
    };
    BalanceSettings: {
      days: number[];
      duration_minutes: number;
      enabled: boolean;
      revision: number;
      run_limit_gib?: number | null;
      start_minute: number;
      strategy: components["schemas"]["BalanceStrategy"];
      timezone: string;
      tolerance_gib: number;
      tolerance_percent: number;
    };
    BalanceStrategy: "percentage" | "free_space";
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
      library_id: string;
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
      right_to_left: boolean;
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
      next_cursor?: string | null;
    };
    BookProgress: {
      file_id?: string | null;
      finished: boolean;
      fraction: number;
      locator: string;
      updated_at: string;
    };
    BookProgressInput: {
      file_id?: string | null;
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
      first_id: string;
      name: string;
      next_id?: string | null;
      volumes: number;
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
      blocks: components["schemas"]["BookTextBlock"][];
      title?: string | null;
    };
    CachePolicy: {
      max_bytes: number;
      min_free_bytes: number;
      retention_seconds: number;
      revision: number;
    };
    CacheStatus: {
      free_bytes: number;
      policy: components["schemas"]["CachePolicy"];
      reserved_bytes: number;
      used_bytes: number;
    };
    Capabilities: {
      audio_codecs: string[];
      containers: string[];
      dolby_vision?: number[];
      hdr?: boolean;
      max_bitrate?: number;
      max_height?: number;
      max_width?: number;
      subtitle_codecs?: string[];
      track_selection?: boolean;
      video_codecs: string[];
    };
    CatalogImportInput: {
      integration_id: string;
      kind: string;
      reference: components["schemas"]["Reference"];
    };
    CatalogImportResult: {
      artwork_operation_id: string;
      item_id: string;
      target_id: string;
      target_kind: components["schemas"]["ArtworkKind"];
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
      end: number;
      index: number;
      start: number;
      title?: string | null;
    };
    ChoiceKind: "movie" | "series" | "music" | "book" | "adult";
    Claim: {
      device_name: string;
      invitation_code: string;
      server_id: string;
    };
    ClientTelemetry: {
      bandwidth?: number | null;
      bitrate?: number | null;
      buffer_limited_stalls?: number;
      buffer_seconds?: number | null;
      cpu?: number | null;
      decoder?: string | null;
      dropped_frames?: number;
      frames?: number;
      height?: number | null;
      latency_ms?: number | null;
      paused?: boolean;
      player?: string | null;
      stall_seconds?: number;
      stalls?: number;
      startup_ms?: number | null;
      width?: number | null;
    };
    Collection: {
      entry_count: number;
      id: string;
      library_id: string;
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
          entry_id: string;
          type: "remove";
        }
      | {
          before_id?: string | null;
          entry_id: string;
          type: "move";
        };
    CollectionChoice: {
      artwork?: components["schemas"]["ArtworkRef"] | null;
      available: boolean;
      kind: string;
      library_id: string;
      protected: boolean;
      target: components["schemas"]["CollectionTarget"];
      title: string;
      watchlisted: boolean;
      year?: number | null;
    };
    CollectionChoicePage: {
      items: components["schemas"]["CollectionChoice"][];
      next_cursor?: string | null;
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
      next_cursor?: string | null;
    };
    CollectionInput: {
      library_id: string;
      name: string;
    };
    CollectionName: {
      name: string;
      revision: number;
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
      local_http: boolean;
      public_url: string;
      server_id: string;
    };
    ConnectionRequest: {
      api_key?: string | null;
      provider: components["schemas"]["Provider"];
    };
    ConnectionState: "signing_in" | "ready" | "failed";
    ConnectionStatus: {
      available_metrics: components["schemas"]["MetricDefinition"][];
      base_url: string;
      connected: boolean;
      enabled: boolean;
      last_attempt_at?: string | null;
      last_error?: string | null;
      last_sent_at?: string | null;
      metrics: string[];
      report_problems: boolean;
    };
    Conversion: "auto" | "audio" | "video";
    CreatedApiToken: {
      id: string;
      name: string;
      token: string;
    };
    Decision: {
      audio_codec: string;
      audio_conversion: boolean;
      audio_track?: number | null;
      delivery: string;
      duration: number;
      mode: string;
      output: components["schemas"]["OutputLimits"];
      reason_codes: string[];
      start_position?: number;
      subtitle_burn_in?: boolean;
      subtitle_embedded: boolean;
      subtitle_file_id?: string | null;
      subtitle_offset_ms: number;
      subtitle_track?: number | null;
      video_codec: string;
      video_track?: number | null;
    };
    Device: {
      account_id: string;
      administration: boolean;
      api_token: boolean;
      buffer_limited: boolean;
      created_at?: string | null;
      current: boolean;
      device: boolean;
      expires_at: string;
      id: string;
      last_seen: string;
      name: string;
      profile_name: string;
      revoked: boolean;
      settings?: components["schemas"]["DevicePlatform"] | null;
      shared: boolean;
      user_agent?: string | null;
      username: string;
      viewers: string[];
    };
    DeviceAccess:
      | {
          account: string;
          administration: boolean;
          mode: "personal";
        }
      | {
          mode: "shared";
          viewers: string[];
        };
    DeviceConfiguration: {
      access: components["schemas"]["DeviceAccess"];
      name: string;
    };
    DeviceCredential: {
      access_expires_at: string;
      access_token: string;
      refresh_expires_at: string;
      refresh_token: string;
      server_id: string;
      server_time: string;
      session_id: string;
    };
    DevicePlatform: "android" | "android_tv" | "windows";
    DeviceRefresh: {
      refresh_token: string;
      request_id: string;
      server_id: string;
    };
    DeviceSettings: {
      buffer_limited: boolean;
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
      genres: string[];
      languages: string[];
      overview?: string | null;
      pages?: number | null;
      runtime?: number | null;
      seasons: components["schemas"]["DiscoverSeason"][];
      status?: string | null;
      tagline?: string | null;
      volumes?: number | null;
    };
    DiscoverGenre: {
      id: string;
      name: string;
    };
    DiscoverImage: {
      data_url: string;
    };
    DiscoverItem: {
      backdrop?: string | null;
      creators: string[];
      entity: string;
      format?: string | null;
      genres: number[];
      id: string;
      in_library?: boolean;
      kind: string;
      library_languages?: string[];
      original_language?: string | null;
      original_title?: string | null;
      overview?: string | null;
      poster?: string | null;
      rating?: number | null;
      release_date?: string | null;
      request?: components["schemas"]["DiscoverRequest"] | null;
      title: string;
      versions?: components["schemas"]["DiscoverVersion"][];
      votes: number;
      year?: number | null;
    };
    DiscoverPage: {
      integration_id: string;
      items: components["schemas"]["DiscoverItem"][];
      page: number;
      total_pages: number;
    };
    DiscoverRequest: {
      id: string;
      languages?: string[];
      status: string;
    };
    DiscoverSeason: {
      air_date?: string | null;
      episodes: number;
      name: string;
      number: number;
    };
    DiscoverVersion: {
      held: boolean;
      request?: components["schemas"]["DiscoverRequest"] | null;
      resolution: number;
    };
    Discovery: {
      api_version: string;
      display_name: string;
      pairing_supported: boolean;
      server_id: string;
    };
    Download: {
      acquisition_id: string;
      download_id: string;
      downloaded?: number | null;
      error?: string | null;
      import_state?: string | null;
      percentage?: number | null;
      request_id: string;
      size?: number | null;
      speed?: number | null;
      stale: boolean;
      status: string;
      title: string;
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
      checked_at?: string | null;
      connections: number;
      has_password: boolean;
      has_vpn_secret: boolean;
      host: string;
      keep_free: number;
      message?: string | null;
      port: number;
      public_address?: string | null;
      state: components["schemas"]["DownloaderState"];
      tls: boolean;
      username: string;
      vpn: components["schemas"]["Vpn"];
      vpn_country?: string | null;
    };
    DownloaderSpaceUpdate: {
      keep_free: number;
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
      vpn_country?: string | null;
      vpn_secret?: string | null;
    };
    Downloads: {
      history: components["schemas"]["Download"][];
      queue: components["schemas"]["Download"][];
      space?: components["schemas"]["DownloadSpace"] | null;
      submissions: components["schemas"]["SubmissionStatus"][];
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
      absolute_number?: number | null;
      id: string;
      number?: number | null;
      season?: number | null;
      title?: string | null;
    };
    EpisodeChoicePage: {
      items: components["schemas"]["EpisodeChoice"][];
      next_cursor?: string | null;
    };
    EpisodeCoordinates: {
      absolute_number?: number | null;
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
      air_date?: string | null;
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
    Error: {
      error: string;
    };
    ExpectedCatalog: {
      episodes: components["schemas"]["TelevisionExpectedEpisode"][];
      revision: number;
    };
    ExpectedEpisode: {
      air_date?: string | null;
      episode: number;
      provider_id?: string | null;
      season: number;
      title?: string | null;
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
      absolute_episodes: number[];
      disc?: string | null;
      duration: number;
      episodes: number[];
      external_ids: unknown;
      season?: number | null;
      title?: string | null;
      track?: string | null;
    };
    FileTracks: {
      bitrate: number;
      chapter_error?: string | null;
      chapters: components["schemas"]["Chapter"][];
      container: string;
      file_id: string;
      fingerprint: string;
      sidecars: components["schemas"]["SidecarSubtitle"][];
      tracks: components["schemas"]["Track"][];
    };
    FolderInput: {
      kind: string;
      path: string;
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
      last_error?: string | null;
      last_run_at?: string | null;
      requested: number;
    };
    FranchiseAutoRequestInput: {
      enabled: boolean;
    };
    FranchiseDetail: {
      auto_request: components["schemas"]["FranchiseAutoRequest"];
      franchise: components["schemas"]["FranchiseSummary"];
      integration_id?: string | null;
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
      provider_id: string;
      release_date?: string | null;
      request?: components["schemas"]["DiscoverRequest"] | null;
      series?: components["schemas"]["TelevisionSeries"] | null;
      title: string;
    };
    FranchiseSummary: {
      backdrop?: string | null;
      id: string;
      kind: components["schemas"]["FranchiseKind"];
      movie_count: number;
      name: string;
      owned_count: number;
      part_count: number;
      poster?: string | null;
      series_count: number;
      started: boolean;
      watched_count: number;
    };
    HistoryEntry: {
      changed_at: string;
      id: number;
    };
    Id: {
      id: string;
    };
    Identity: {
      account_id: string;
      admin: boolean;
      adult: boolean;
      age_limit?: number | null;
      child: boolean;
      csrf: string;
      device_settings: components["schemas"]["DeviceSettingsAccess"];
      party: string[];
      permissions_version: string;
      pin: boolean;
      profile_id: string;
      profile_name: string;
      server_time: string;
      session_id: string;
      settings_approved: boolean;
      settings_until?: string | null;
      shared: boolean;
      unlock_minutes: number;
      unlocked: boolean;
      unlocked_until?: string | null;
      username: string;
    };
    Import: {
      error_code?: string | null;
      id: string;
      library_id: string;
      state: string;
    };
    ImportChoice: {
      episodes?: number[];
      file_index: number;
      members?: components["schemas"]["EpisodeCoordinates"][] | null;
      season?: number | null;
    };
    ImportConfirmation: {
      files: components["schemas"]["ImportChoice"][];
      identity_confirmed: boolean;
      manifest_hash: string;
    };
    ImportInput: {
      folder_id?: string | null;
      library_id: string;
      source: string;
    };
    ImportReview: {
      acquisition_id: string;
      can_reinspect: boolean;
      episode_numbering?: components["schemas"]["EpisodeNumbering"] | null;
      episodes: components["schemas"]["ExpectedEpisode"][];
      files: components["schemas"]["ReviewFile"][];
      library_id: string;
      manifest_hash: string;
      request_id: string;
      scope: components["schemas"]["RequestScope"];
      title: string;
    };
    IndexedRelease: {
      categories: number[];
      episode?: number | null;
      imdb_id?: string | null;
      inner_archive: boolean;
      language?: string | null;
      passworded: boolean;
      published_at?: string | null;
      release_group?: string | null;
      season?: number | null;
      size: number;
      subtitles?: string | null;
      title: string;
      tmdb_id?: string | null;
    };
    IndexerCapabilities: {
      categories: components["schemas"]["Category"][];
      max_limit: number;
      searches: components["schemas"]["SearchCapability"][];
    };
    IndexerPriorityInput: {
      indexer_ids: string[];
    };
    Integration: {
      base_url: string;
      cache_ttl_seconds?: number | null;
      contact?: string | null;
      enabled: boolean;
      id: string;
      kind: string;
      name: string;
    };
    IntegrationInput: {
      base_url: string;
      kind: string;
      name: string;
      options?: unknown;
      secret: string;
    };
    IntegrationState: {
      enabled: boolean;
    };
    IntegrationUpdate: {
      base_url: string;
      name: string;
      options?: unknown;
      secret?: string | null;
    };
    Invitation: {
      expires_at: string;
      id: string;
      invitation_uri: string;
    };
    InvitationReview: {
      device_name?: string | null;
      expires_at: string;
      id: string;
      status: components["schemas"]["InvitationStatus"];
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
      artwork?: components["schemas"]["ArtworkRef"] | null;
      available?: boolean | null;
      category?: components["schemas"]["TitleCategory"] | null;
      duration?: number | null;
      external_ids?: {
        [key: string]: unknown;
      } | null;
      favorite?: boolean | null;
      id: string;
      kind: string;
      library_id: string;
      metadata: {
        [key: string]: unknown;
      };
      movie_id?: string | null;
      parent_title?: string | null;
      position?: number | null;
      protected: boolean;
      release_id?: string | null;
      resolution?: number | null;
      revision?: number | null;
      series_id?: string | null;
      title: string;
      watched?: boolean | null;
      watchlisted?: boolean | null;
    };
    Job: {
      attempts: number;
      error_code?: string | null;
      id: string;
      kind: string;
      state: string;
    };
    JobId: {
      job_id: string;
    };
    LanguageDefaults: {
      audio_languages: string[];
      hearing_impaired: boolean;
      subtitle_languages: string[];
      subtitle_mode: components["schemas"]["SubtitleMode"];
    };
    Library: {
      available: boolean;
      balanced: boolean;
      count: number;
      folders: components["schemas"]["LibraryFolder"][];
      id: string;
      kinds: string[];
      managed: boolean;
      name: string;
      parent_id?: string | null;
      protected: boolean;
      scanned_at?: string | null;
    };
    LibraryFolder: {
      available: boolean;
      free_bytes?: number | null;
      id: string;
      kind: string;
      path: string;
      root?: string | null;
      section?: components["schemas"]["Section"] | null;
      total_bytes?: number | null;
    };
    LibraryInput: {
      folders: components["schemas"]["FolderInput"][];
      managed?: boolean;
      name: string;
    };
    LibraryRootInput: {
      disk: string;
      folder?: string;
    };
    LibraryUpdate: {
      balanced?: boolean | null;
      managed?: boolean | null;
      name?: string | null;
    };
    Login: {
      password: string;
      username: string;
    };
    LyricLine: {
      start_ms?: number | null;
      text: string;
    };
    Lyrics: {
      file_id: string;
      fingerprint: string;
      lines: components["schemas"]["LyricLine"][];
      source_fingerprint: string;
      timed: boolean;
    };
    Manifest: {
      artwork: boolean;
      artwork_entities: string[];
      attribution: string;
      episode_orders: boolean;
      fetch_entities: string[];
      provider: string;
      search: boolean;
      terms_url: string;
      version: string;
    };
    MediaRequest: {
      activity?: components["schemas"]["RequestActivity"] | null;
      assistant?: components["schemas"]["RequestAssistant"] | null;
      automatic: boolean;
      automatic_acquisition: boolean;
      created_at: string;
      download?: components["schemas"]["RequestDownload"] | null;
      episode_summary?: components["schemas"]["EpisodeSummary"] | null;
      external_id?: string | null;
      id: string;
      kind: string;
      languages?: string[];
      library_languages?: string[];
      poster?: string | null;
      protected: boolean;
      provider?: string | null;
      reason?: string | null;
      release?: components["schemas"]["RequestRelease"] | null;
      requested_by?: string[];
      resolution?: number | null;
      retry_at?: string | null;
      scope: components["schemas"]["RequestScope"];
      status: string;
      submission_operation_id?: string | null;
      submission_pending: boolean;
      title: string;
      updated_at: string;
      upgrade?: boolean;
      year?: number | null;
    };
    MetadataEdit: {
      locked_fields: string[];
      metadata: unknown;
      title: string;
    };
    MetadataHistory: {
      changed_at: string;
      id: number;
      previous: components["schemas"]["MetadataRecord"];
    };
    MetadataRecord: {
      external_ids: {
        [key: string]: unknown;
      };
      locked_fields: string[];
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
      available_count: number;
      edition_count: number;
      external_ids: unknown;
      favorite: boolean;
      genres: string[];
      id: string;
      library_id: string;
      protected: boolean;
      ratings?: components["schemas"]["TitleRating"][];
      title: string;
      version_count: number;
      watched: boolean;
      watchlisted: boolean;
      year?: number | null;
    };
    MovieDetail: {
      details?: components["schemas"]["TitleDetails"] | null;
      editions: components["schemas"]["MovieEdition"][];
      extra_count: number;
      metadata?: {
        [key: string]: unknown;
      };
      movie: components["schemas"]["Movie"];
      selected_edition_id?: string | null;
    };
    MovieEdition: {
      available_count: number;
      id: string;
      name?: string | null;
      resolutions: number[];
      resume?: components["schemas"]["MovieResume"] | null;
      version_count: number;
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
      extra_type?: components["schemas"]["ExtraType"] | null;
      movie_id: string;
    };
    MovieMetadataLinkInput: {
      imdb_id?: string | null;
      tmdb_id?: string | null;
    };
    MovieMetadataLinks: {
      imdb_id?: string | null;
      manual: boolean;
      tmdb_id?: string | null;
    };
    MoviePage: {
      items: components["schemas"]["Movie"][];
      next_cursor?: string | null;
    };
    MoviePlayback: {
      plan: components["schemas"]["Decision"];
      position: number;
      version: components["schemas"]["MovieVersion"];
    };
    MoviePlaybackInput: {
      capabilities: components["schemas"]["Capabilities"];
      edition_id?: string | null;
      expected_fingerprint?: string | null;
      file_id?: string | null;
      resolution?: number | null;
      resume?: boolean;
      start_at?: number | null;
    };
    MovieResume: {
      duration: number;
      item_id: string;
      position: number;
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
      available: boolean;
      bitrate: number;
      chapter_error?: string | null;
      chapters: components["schemas"]["Chapter"][];
      container: string;
      duration: number;
      edition_id?: string | null;
      extra_type?: components["schemas"]["ExtraType"] | null;
      file_id: string;
      filename: string;
      fingerprint: string;
      height?: number | null;
      item: components["schemas"]["Item"];
      resolution?: number | null;
      size: number;
      tracks: components["schemas"]["Track"][];
      video_codec?: string | null;
      width?: number | null;
    };
    MovieVersionPage: {
      items: components["schemas"]["MovieVersion"][];
      next_cursor?: string | null;
    };
    MusicArtist: {
      artwork?: components["schemas"]["ArtworkRef"] | null;
      external_id?: string | null;
      id: string;
      identity_review: boolean;
      library_id: string;
      name: string;
      recording_count: number;
      release_count: number;
      track_count: number;
    };
    MusicArtistPage: {
      items: components["schemas"]["MusicArtist"][];
      next_cursor?: string | null;
    };
    MusicCredit: {
      artist_id: string;
      joinphrase: string;
      name: string;
      position: number;
      role: components["schemas"]["MusicRole"];
    };
    MusicDisc: {
      id: string;
      number?: number | null;
      track_count: number;
    };
    MusicEntityEdit: {
      overrides: {
        [key: string]: unknown;
      };
      revision: number;
    };
    MusicEntityHistory: {
      changed_at: string;
      id: number;
      next: components["schemas"]["MusicEntityMetadata"];
      previous: components["schemas"]["MusicEntityMetadata"];
      revision: number;
    };
    MusicEntityHistoryPage: {
      items: components["schemas"]["MusicEntityHistory"][];
      next_cursor?: number | null;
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
      source_fields: {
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
      count: number;
      name: string;
    };
    MusicQueue: {
      items: string[];
      position: number;
      repeat_mode: string;
      revision: number;
      shuffle: boolean;
      updated_at?: string | null;
    };
    MusicRelease: {
      artists: components["schemas"]["MusicCredit"][];
      artwork?: components["schemas"]["ArtworkRef"] | null;
      catalog_number?: string | null;
      disc_count: number;
      edition?: string | null;
      external_id?: string | null;
      genres: string[];
      group_id: string;
      id: string;
      label?: string | null;
      library_id: string;
      title: string;
      track_count: number;
      year?: number | null;
    };
    MusicReleaseDetail: {
      discs: components["schemas"]["MusicDisc"][];
      release: components["schemas"]["MusicRelease"];
    };
    MusicReleasePage: {
      items: components["schemas"]["MusicRelease"][];
      next_cursor?: string | null;
    };
    MusicRole: "artist" | "album_artist" | "composer" | "performer" | "conductor" | "producer";
    MusicTrack: {
      credits: components["schemas"]["MusicCredit"][];
      disc_id?: string | null;
      disc_number?: number | null;
      identity_review: boolean;
      item: components["schemas"]["Item"];
      number?: number | null;
      position_label?: string | null;
      recording_external_id?: string | null;
      recording_id: string;
      recording_title: string;
      release_id?: string | null;
    };
    MusicTrackPage: {
      items: components["schemas"]["MusicTrack"][];
      next_cursor?: string | null;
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
      standard_file: string;
      standard_folder: string;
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
      item_id: string | null;
      queue: components["schemas"]["MusicQueue"];
    };
    NextPage: {
      offset: number;
    };
    NumberingHint: {
      absolute_episodes: number[];
      episodes: number[];
      season?: number | null;
    };
    OfflineCopy: {
      file_id: string;
      item_id: string;
      source_fingerprint: string;
    };
    OfflineCopyState: {
      item_id: string;
      status: components["schemas"]["OfflineCopyStatus"];
    };
    OfflineCopyStatus: "active" | "changed" | "revoked";
    OfflineDelivery: "original" | "converted";
    OfflineDownload: {
      artwork_url?: string | null;
      delivery: components["schemas"]["OfflineDelivery"];
      error?: string | null;
      expires_at: string;
      file_id: string;
      id: string;
      item_id: string;
      media_url?: string | null;
      metadata: components["schemas"]["OfflineMetadata"];
      progress?: number | null;
      size?: number | null;
      source_fingerprint: string;
      state: components["schemas"]["OfflineState"];
      subtitles: components["schemas"]["OfflineSubtitle"][];
    };
    OfflineInput: {
      capabilities: components["schemas"]["Capabilities"];
      file_id?: string | null;
      item_id: string;
    };
    OfflineMetadata: {
      artist?: string | null;
      disc?: number | null;
      duration: number;
      episode?: number | null;
      kind: string;
      movie_id?: string | null;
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
      item_id: string;
      position: number;
      updated_at: string;
      watched: boolean;
    };
    OfflineQuality: "original" | "1080p" | "720p";
    OfflineReference: {
      id: string;
      title: string;
    };
    OfflineSettings: {
      quality: components["schemas"]["OfflineQuality"];
      smart_downloads: boolean;
      wifi_only: boolean;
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
          acquisition_id: string;
          request_id: string;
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
      entries: components["schemas"]["OrderEntry"][];
      name: string;
      revision: number;
    };
    OrderEntry: {
      episode_ids: string[];
      id?: string | null;
      number: number;
      season?: number | null;
      special: boolean;
      title?: string | null;
    };
    OrderSelection: {
      basis?: components["schemas"]["EpisodeOrder"] | null;
      order_id?: string | null;
    };
    OutputLimits: {
      audio_bitrate: number;
      audio_channels: number;
      height: number;
      video_bitrate: number;
      width: number;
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
      expires_at: string;
      interval: number;
      server_id: string;
      user_code: string;
      verification_uri: string;
    };
    PairingEvent: {
      account_name?: string | null;
      actor_name?: string | null;
      actor_profile_name?: string | null;
      administration: boolean;
      device_name: string;
      event: components["schemas"]["PairingEventKind"];
      id: string;
      occurred_at: string;
      pairing_id: string;
      profile_name?: string | null;
    };
    PairingEventKind: "started" | "approved" | "denied" | "issued" | "cancelled" | "expired";
    PairingHistory: {
      items: components["schemas"]["PairingEvent"][];
      next_cursor?: string | null;
    };
    PairingPolicy: {
      approvers: components["schemas"]["PairingApprovers"];
      enabled: boolean;
      revision: number;
    };
    PairingPoll: {
      access_expires_at?: string | null;
      access_token?: string | null;
      refresh_expires_at?: string | null;
      refresh_token?: string | null;
      server_id?: string | null;
      server_time?: string | null;
      session_id?: string | null;
      status: string;
    };
    PairingReview: {
      device_name: string;
      expires_at: string;
      user_code: string;
    };
    PasswordInput: {
      password: string;
    };
    Patch: {
      aliases?: string[];
      attribution: string;
      external_ids: {
        [key: string]: unknown;
      };
      fetched_at: string;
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
    PinChange: {
      password: string;
      pin: string;
    };
    PinInput: {
      pin: string;
    };
    PlanInput: {
      audio_track?: number | null;
      capabilities: components["schemas"]["Capabilities"];
      conversion?: components["schemas"]["Conversion"];
      expected_fingerprint?: string | null;
      file_id?: string | null;
      item_id: string;
      music_only?: boolean;
      preferred_tracks?: boolean;
      start_position?: number | null;
      subtitle_file_id?: string | null;
      subtitle_offset_ms?: number;
      subtitle_track?: number | null;
      video_track?: number | null;
    };
    PlannedMove: {
      bytes: number;
      destination: string;
      library_id: string;
      name: string;
      source: string;
    };
    PlaybackLanguages: {
      anime: components["schemas"]["LanguageDefaults"];
      movies: components["schemas"]["LanguageDefaults"];
      series: components["schemas"]["LanguageDefaults"];
    };
    PlaybackRecord: {
      completed: boolean;
      context?: string | null;
      device_name: string;
      dropped_frames: number;
      duration?: number | null;
      ended_at?: string | null;
      frames: number;
      id: string;
      item_id?: string | null;
      kind: string;
      live: boolean;
      mode: string;
      position: number;
      stall_seconds: number;
      stalls: number;
      start_position: number;
      started_at: string;
      title: string;
      updated_at: string;
      user_agent?: string | null;
      viewers: string[];
    };
    PlaybackSession: {
      expires_at: string;
      file_id: string;
      media_url: string;
      plan: components["schemas"]["Decision"];
      preview_url?: string | null;
      session_id: string;
      source_fingerprint: string;
      subtitle_url?: string | null;
    };
    PlaybackSettings: {
      autoplay_next: boolean;
      buffer_ahead: number;
      buffer_behind: number;
      max_quality: number;
      skip_intros: boolean;
      subtitle_color: components["schemas"]["SubtitleColor"];
      subtitle_font: components["schemas"]["SubtitleFont"];
      subtitle_position: components["schemas"]["SubtitlePosition"];
      subtitle_size: number;
      subtitle_style: components["schemas"]["SubtitleStyle"];
    };
    Playlist: {
      has_more: boolean;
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
      next_cursor?: string | null;
    };
    PlaylistSummary: {
      id: string;
      kind: components["schemas"]["PlaylistKind"];
      name: string;
      revision: number;
    };
    PlaylistUpdate: components["schemas"]["PlaylistInput"] & {
      revision: number;
    };
    Policy: {
      fields: {
        [key: string]: components["schemas"]["Source"][];
      };
      order: components["schemas"]["Source"][];
    };
    Poll: {
      device_code: string;
    };
    Preferences: {
      name?: string | null;
      unlock_minutes?: number | null;
    };
    ProgressInput: {
      duration: number;
      position: number;
      revision: number;
      sequence: number;
      telemetry?: components["schemas"]["ClientTelemetry"] | null;
    };
    Provider: "codex" | "openai" | "claude_code" | "anthropic" | "copilot" | "openrouter";
    ProviderOperation: {
      error_code?: string | null;
      expires_at: string;
      id: string;
      operation: string;
      result?: components["schemas"]["OperationResult"] | null;
      state: components["schemas"]["OperationState"];
    };
    ProviderOption: {
      access: components["schemas"]["Access"];
      account: string;
      available: boolean;
      key_page?: string | null;
      provider: components["schemas"]["Provider"];
      vendor: string;
      web_search: boolean;
    };
    ProviderRequestInput: {
      integration_id: string;
      kind: string;
      languages?: string[];
      protected?: boolean;
      reference: components["schemas"]["Reference"];
      resolution?: number | null;
      scope?: components["schemas"]["RequestScope"];
    };
    ProviderSearchInput: {
      entity?: string | null;
      integration_id: string;
      kind: string;
      locale: string;
      page?: number;
      query: string;
    };
    QueueInput: {
      items: string[];
      position: number;
      repeat_mode: string;
      revision: number;
      shuffle: boolean;
    };
    ReasonCount: {
      count: number;
      reason: string;
    };
    ReceiverPresence: {
      name: string;
    };
    Recommendation: {
      answer?: components["schemas"]["RecommendationAnswer"] | null;
      error?: string | null;
      id: string;
      state: components["schemas"]["RecommendationState"];
    };
    RecommendationAnswer: {
      integration_id?: string | null;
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
      release_id?: string | null;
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
      breakdown?: components["schemas"]["ScoreLine"][];
      coverage?: components["schemas"]["ReleaseCoverage"] | null;
      eligible: boolean;
      format: components["schemas"]["ReleaseFormat"];
      reasons: string[];
      review_required: boolean;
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
      created_at: string;
      id: string;
      indexer_id: string;
      release: components["schemas"]["IndexedRelease"];
      search_id: string;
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
      next_cursor?: string | null;
      search?: components["schemas"]["ReleaseSearchSummary"] | null;
    };
    ReleasePolicy: {
      fallback_after_hours: number;
      fallback_resolution: number | null;
      format: components["schemas"]["ReleaseFormat"];
      language: string | null;
      preferences: components["schemas"]["ReleasePreferences"];
      resolution: number | null;
      upgrade: components["schemas"]["UpgradeBaseline"] | null;
    };
    ReleasePreferences: {
      blocked_groups?: string[];
      excluded_words?: string[];
      features: components["schemas"]["FeatureChoice"][];
      preferred_groups?: string[];
      preferred_languages?: string[];
    };
    ReleaseSearchInput: {
      format?: components["schemas"]["ReleaseFormat"];
      indexer_id: string;
      query?: string | null;
      resolution?: number | null;
    };
    ReleaseSearchResult: {
      candidates: components["schemas"]["ReleaseCandidate"][];
      id: string;
      next_offset?: number | null;
      total: number;
    };
    ReleaseSearchSummary: {
      expires_at: string;
      id: string;
      indexer_id: string;
      loaded: number;
      next_offset?: number | null;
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
      complete_series: boolean;
      disc_image: boolean;
      edition: string | null;
      episodes: number[];
      group: string | null;
      hardcoded: boolean;
      hdr: components["schemas"]["ReleaseHdr"];
      includes_original: boolean;
      languages: string[];
      last_season: number | null;
      poor_audio: boolean;
      proper: boolean;
      resolution: number | null;
      season: number | null;
      service: string | null;
      source: components["schemas"]["ReleaseSource"];
      subtitled: boolean;
      three_d: boolean;
      title: string;
      uncensored: boolean;
      upscaled: boolean;
      year: number | null;
    };
    RemoteCommand:
      | {
          edition_id?: string | null;
          expected_fingerprint?: string | null;
          file_id?: string | null;
          movie_id: string;
          resume: boolean;
          start_at?: number | null;
          type: "movie";
        }
      | {
          order?: components["schemas"]["EpisodeOrder"] | null;
          order_id?: string | null;
          series_id?: string | null;
          start_episode_id?: string | null;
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
      local: boolean;
      name: string;
    };
    RemovedTitles: {
      count: number;
    };
    ReportingPolicy: {
      enabled: boolean;
      metrics: string[];
      report_problems: boolean;
    };
    RequestActivity: {
      last_search?: components["schemas"]["RequestSearchSummary"] | null;
      last_search_at?: string | null;
      monitor_error?: string | null;
      next_search_at?: string | null;
      policy: components["schemas"]["ReleasePolicy"];
      searching: boolean;
      target_library?: string | null;
    };
    RequestAssistant: {
      created_at: string;
      result?: components["schemas"]["RunResult"] | null;
      summary: string;
      task: components["schemas"]["AssistantTask"];
    };
    RequestCreated: {
      id: string;
      status: string;
    };
    RequestDetail: {
      episodes: components["schemas"]["EpisodeProgress"][];
      history: components["schemas"]["RequestHistory"][];
      items: components["schemas"]["Item"][];
      request: components["schemas"]["MediaRequest"];
    };
    RequestDownload: {
      ahead?: number | null;
      download_id?: string | null;
      downloaded?: number | null;
      library?: string | null;
      percentage?: number | null;
      release_size?: number | null;
      release_title?: string | null;
      score?: number | null;
      size?: number | null;
      skipped?: components["schemas"]["SkippedFile"][];
      speed?: number | null;
      status: string;
      traits?: components["schemas"]["ReleaseTraits"] | null;
      waiting?: components["schemas"]["DownloadWait"] | null;
    };
    RequestHistory: {
      created_at: string;
      id: number;
      reason?: string | null;
      request_id: string;
      status: string;
    };
    RequestInput: {
      episode_numbers?: number[];
      kind: string;
      languages?: string[];
      protected?: boolean;
      scope?: components["schemas"]["RequestScope"];
      title: string;
    };
    RequestPolicy: {
      auto_approve: boolean;
      daily_limit?: number | null;
      profile_id: string;
      protected: boolean;
      revision: number;
    };
    RequestPolicyInput: {
      auto_approve: boolean;
      daily_limit?: number | null;
      revision: number;
    };
    RequestPolicyProfile: {
      account_name: string;
      id: string;
      name: string;
    };
    RequestPolicyProfilePage: {
      items: components["schemas"]["RequestPolicyProfile"][];
      next_cursor?: string | null;
    };
    RequestQuotaUsage: {
      next_available_at?: string | null;
      policy: components["schemas"]["RequestPolicy"];
      remaining?: number | null;
      server_time: string;
      used: number;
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
      created_at: string;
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
    RequestSummary: {
      active: number;
      approval: number;
      attention: number;
    };
    Resume: {
      pin?: string | null;
    };
    ReviewFile: {
      claims: components["schemas"]["FileClaims"];
      episode_members?: components["schemas"]["EpisodeCoordinates"][] | null;
      file_index: number;
      fingerprint: string;
      metadata_files?: components["schemas"]["ReviewSubtitle"][] | null;
      numbering_hint?: components["schemas"]["NumberingHint"] | null;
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
      revision: number;
    };
    RunAttempt: {
      duration_ms: number;
      model?: string | null;
      provider: components["schemas"]["Provider"];
      status: components["schemas"]["AttemptStatus"];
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
      original_title?: string | null;
      provider: string;
      reference: components["schemas"]["Reference"];
      title: string;
      year?: number | null;
    };
    SearchMonitor: {
      automatic?: boolean;
      enabled: boolean;
      generation: string;
      interval_seconds: number;
      language?: string | null;
      last_error?: string | null;
      last_search_at?: string | null;
      next_search_at: string;
      policy: components["schemas"]["ReleasePolicy"];
      request_id: string;
    };
    SearchMonitorInput: {
      automatic?: boolean;
      enabled: boolean;
      format?: components["schemas"]["ReleaseFormat"];
      generation?: string | null;
      interval_seconds: number;
      language?: string | null;
      next_search_at?: string | null;
    };
    SearchPage: {
      items: components["schemas"]["SearchHit"][];
      next_page?: number | null;
      page: number;
    };
    SearchProvider: {
      id: string;
      kinds: string[];
      name: string;
      provider: string;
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
      api_version: string;
      assistant: boolean;
      delivery: string[];
      server_id: string;
      speech: boolean;
      video_transcoding: boolean;
    };
    ServerLoad: {
      cores: number;
      cpu?: number | null;
      load?: number | null;
      memory_total?: number | null;
      memory_used?: number | null;
    };
    SettingsApproval: {
      password?: string | null;
      pin?: string | null;
    };
    SetupAccount: {
      password: string;
      username: string;
    };
    SetupStatus: {
      password_min_length: number;
      required: boolean;
    };
    SidecarSubtitle: {
      codec: string;
      default: boolean;
      forced: boolean;
      hearing_impaired: boolean;
      id: string;
      language?: string | null;
      selectable: boolean;
      title: string;
    };
    SignInCode: {
      code: string;
    };
    SignInPhase: "preparing" | "installing" | "waiting" | "testing";
    SignInStep: {
      code?: string | null;
      code_rejected?: boolean;
      phase: components["schemas"]["SignInPhase"];
      progress?: number | null;
      url?: string | null;
    };
    SkippedFile: {
      path: string;
      reason: string;
    };
    SmartPlaylistRules: {
      conditions: components["schemas"]["PlaylistCondition"][];
      mode: components["schemas"]["PlaylistMatch"];
    };
    SortOrder: "asc" | "desc";
    Source: "file" | "provider" | "tags" | "nfo" | "user";
    SpeechSetting: {
      enabled: boolean;
    };
    SpeechState: "off" | "downloading" | "ready" | "failed";
    SpeechStatus: {
      download_size: number;
      progress?: number | null;
      state: components["schemas"]["SpeechState"];
    };
    StandardLibraryInput: {
      name: string;
      roots: components["schemas"]["LibraryRootInput"][];
    };
    Start: {
      device_name: string;
    };
    StorageBalance: {
      disks: components["schemas"]["BalanceDisk"][];
      moves: components["schemas"]["BalanceMove"][];
      next_run_at?: string | null;
      run?: components["schemas"]["BalanceRun"] | null;
      settings: components["schemas"]["BalanceSettings"];
    };
    StorageDisk: {
      free_bytes: number;
      name: string;
      path: string;
      total_bytes: number;
    };
    StreamEncoding: {
      encoded_until?: number | null;
      fps?: number | null;
      speed?: number | null;
      state: string;
      updated_at?: string | null;
    };
    StreamOutput: {
      audio_codec: string;
      delivery: string;
      height: number;
      reason_codes: string[];
      video_bitrate: number;
      video_codec: string;
      width: number;
    };
    SubmissionStarted: {
      acquisition_id: string;
    };
    SubmissionStatus: {
      acquisition_id: string;
      download_id?: string | null;
      error_code?: string | null;
      request_id: string;
      status: string;
      title: string;
    };
    SubtitleChoice: {
      subtitle_file_id?: string | null;
      track?: number | null;
    };
    SubtitleColor: "white" | "yellow" | "cyan" | "green";
    SubtitleFont: "sans-serif" | "serif" | "monospace";
    SubtitleMode: "off" | "forced" | "foreign" | "always";
    SubtitlePosition: "bottom" | "middle" | "top";
    SubtitleStyle: "outline" | "shadow" | "box" | "system";
    TelevisionEpisode: {
      absolute_number?: number | null;
      air_date?: string | null;
      available: boolean;
      display_number: number;
      display_season?: number | null;
      display_title?: string | null;
      id: string;
      metadata_provenance: unknown;
      number?: number | null;
      occurrence_id: string;
      order_entry_id?: string | null;
      release_pending: boolean;
      season?: number | null;
      series_id: string;
      title?: string | null;
      versions: components["schemas"]["Item"][];
      watched: boolean;
    };
    TelevisionEpisodePage: {
      items: components["schemas"]["TelevisionEpisode"][];
      next_cursor?: string | null;
      order_revision?: number | null;
    };
    TelevisionExpectedEpisode: {
      absolute_number?: number | null;
      air_date?: string | null;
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
      next_cursor?: number | null;
    };
    TelevisionMatch: {
      absolute_episode_numbers: number[];
      episode_numbers: number[];
      season?: number | null;
      series_id?: string | null;
      series_title?: string | null;
    };
    TelevisionNext: {
      episode?: components["schemas"]["TelevisionEpisode"] | null;
      item_id?: string | null;
    };
    TelevisionOrder: {
      entry_count: number;
      id: string;
      name: string;
      revision: number;
      series_id: string;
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
      episode_count: number;
      id: string;
      number: number;
    };
    TelevisionSeries: {
      artwork?: components["schemas"]["ArtworkRef"] | null;
      available_count: number;
      episode_count: number;
      external_ids: unknown;
      favorite: boolean;
      genres: string[];
      id: string;
      kind: string;
      library_id: string;
      protected: boolean;
      ratings?: components["schemas"]["TitleRating"][];
      title: string;
      watched_count: number;
      watchlisted: boolean;
    };
    TelevisionSeriesDetail: {
      details?: components["schemas"]["TitleDetails"] | null;
      metadata?: {
        [key: string]: unknown;
      };
      seasons: components["schemas"]["TelevisionSeason"][];
      selected_order: components["schemas"]["OrderSelection"];
      series: components["schemas"]["TelevisionSeries"];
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
      cast: components["schemas"]["Person"][];
      certification: string | null;
      collection: string | null;
      countries: string[];
      crew: components["schemas"]["Person"][];
      episodes: number | null;
      genres: string[];
      home_release_date: string | null;
      keywords: string[];
      minimum_age: number | null;
      networks: string[];
      original_language: string | null;
      original_title: string | null;
      overview: string | null;
      rating: number | null;
      ratings: components["schemas"]["TitleRating"][];
      release_date: string | null;
      runtime: number | null;
      seasons: number | null;
      status: string | null;
      studios: string[];
      tagline: string | null;
      trailer: string | null;
      votes: number | null;
    };
    TitleLanguages: {
      audio_language?: string | null;
      subtitle_language?: string | null;
      subtitle_mode?: components["schemas"]["SubtitleMode"] | null;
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
      color_transfer?: string | null;
      commentary: boolean;
      default: boolean;
      dolby_vision: boolean;
      forced: boolean;
      frame_rate?: number | null;
      hearing_impaired: boolean;
      height?: number | null;
      index: number;
      kind: string;
      language?: string | null;
      pixel_format?: string | null;
      profile?: string | null;
      selectable: boolean;
      title?: string | null;
      visual_impaired: boolean;
      width?: number | null;
    };
    TrackChoice: {
      audio_track?: number | null;
      file_id: string;
      subtitles?: components["schemas"]["SubtitleChoice"] | null;
    };
    Transcription: {
      text: string;
    };
    Transition: {
      reason?: string | null;
      status: string;
    };
    UpdateSettings: {
      automatic: boolean;
    };
    UpgradeBaseline: {
      bitrate_kbps?: number | null;
      breakdown: components["schemas"]["ScoreLine"][];
      codec: components["schemas"]["ReleaseCodec"];
      hdr: components["schemas"]["ReleaseHdr"];
      languages: string[];
      resolution: number;
      score: number;
    };
    UpgradeComparison: {
      bitrate_percent?: number | null;
      changes: components["schemas"]["ScoreLine"][];
      gain?: components["schemas"]["UpgradeGain"] | null;
      points: number;
    };
    UpgradeGain: "resolution" | "quality" | "efficiency";
    Upload: {
      chunk_bytes: number;
      created_at: string;
      episode?: number | null;
      error_code?: string | null;
      id: string;
      item_id?: string | null;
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
          movie_id: string;
          type: "movie";
        }
      | {
          series_id: string;
          type: "series";
        }
      | {
          kind: string;
          protected: boolean;
          tmdb_id: string;
          type: "title";
        }
      | {
          category: components["schemas"]["BookCategory"];
          type: "book";
        };
    VersionChoice: {
      fallback: number;
      fallback_after_hours: number;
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
      playback_session_id: string;
    };
    VideoQueueClaim: {
      queue_id: string;
      revision: number;
    };
    VideoQueueControl: {
      lease_id: string;
      queue_id: string;
      revision: number;
    };
    VideoQueueEntry: {
      absolute_number?: number | null;
      air_date?: string | null;
      episode_id: string;
      item_id?: string | null;
      number?: number | null;
      season?: number | null;
      title?: string | null;
    };
    VideoQueueInput: {
      order?: components["schemas"]["EpisodeOrder"] | null;
      order_id?: string | null;
      order_revision?: number | null;
      revision: number;
      series_id: string;
      start_episode_id?: string | null;
    };
    VideoQueuePlayback: {
      item_id?: string | null;
      lease_id: string;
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
    WatchStatus: "unwatched" | "in_progress" | "watched";
    Watched: {
      watched: boolean;
    };
    WatchlistEntry: {
      choice: components["schemas"]["CollectionChoice"];
      id: string;
    };
    WatchlistInput: {
      saved: boolean;
      target: components["schemas"]["WatchlistTarget"];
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
      signature: string;
      size: number;
      url: string;
      version: string;
    };
    YoutubeAccount: {
      configured: boolean;
      profile?: components["schemas"]["YoutubeProfile"] | null;
      sign_in?: components["schemas"]["YoutubeSignIn"] | null;
    };
    YoutubeChannel: {
      avatar?: string | null;
      banner?: string | null;
      description?: string | null;
      handle?: string | null;
      id: string;
      subscriber_count?: number | null;
      title: string;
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
      channel_id?: string | null;
      channel_title?: string | null;
      description?: string | null;
      id: string;
      item_count?: number | null;
      thumbnail?: string | null;
      title: string;
    };
    YoutubePlaylistPage: {
      items: components["schemas"]["YoutubeVideo"][];
      next?: string | null;
      playlist?: components["schemas"]["YoutubePlaylist"] | null;
    };
    YoutubePlaylists: {
      items: components["schemas"]["YoutubePlaylist"][];
      next?: string | null;
    };
    YoutubeProfile: {
      avatar?: string | null;
      channel_id?: string | null;
      name?: string | null;
    };
    YoutubeProgressInput: {
      duration_seconds?: number | null;
      position_seconds: number;
    };
    YoutubeRating: "like" | "dislike" | "none";
    YoutubeRatingInput: {
      rating: components["schemas"]["YoutubeRating"];
    };
    YoutubeSearchResults: {
      channels: components["schemas"]["YoutubeChannel"][];
      next?: string | null;
      playlists: components["schemas"]["YoutubePlaylist"][];
      videos: components["schemas"]["YoutubeVideo"][];
    };
    YoutubeSetup: {
      client_id?: string | null;
      configured: boolean;
    };
    YoutubeSetupInput: {
      client_id: string;
      client_secret: string;
    };
    YoutubeSignIn: {
      code: string;
      expires_at: string;
      interval_seconds: number;
      url: string;
    };
    YoutubeSubscription: {
      subscribed: boolean;
    };
    YoutubeSubscriptionInput: {
      subscribed: boolean;
    };
    YoutubeUploadKind: "videos" | "shorts" | "live";
    YoutubeVideo: {
      channel_avatar?: string | null;
      channel_id: string;
      channel_title: string;
      duration_seconds?: number | null;
      id: string;
      live: components["schemas"]["YoutubeLive"];
      progress_seconds?: number | null;
      published_at?: string | null;
      scheduled_at?: string | null;
      thumbnail?: string | null;
      title: string;
      view_count?: number | null;
      watched: boolean;
    };
    YoutubeVideoDetail: {
      channel: components["schemas"]["YoutubeChannel"];
      chapters: components["schemas"]["YoutubeChapter"][];
      comment_count?: number | null;
      description: string;
      embeddable: boolean;
      like_count?: number | null;
      more_from_channel: components["schemas"]["YoutubeVideo"][];
      rating: components["schemas"]["YoutubeRating"];
      subscribed: boolean;
      tags: string[];
      video: components["schemas"]["YoutubeVideo"];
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
  catalog_create_standard_library: {
    parameters: {
      query?: never;
      header?: never;
      path?: never;
      cookie?: never;
    };
    requestBody: {
      content: {
        "application/json": components["schemas"]["StandardLibraryInput"];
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
  catalog_add_library_folder: {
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
        "application/json": components["schemas"]["FolderInput"];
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
      query?: never;
      header?: never;
      path: {
        id: string;
        offset: number;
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
