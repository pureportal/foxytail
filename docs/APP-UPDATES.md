# App updates

Deploy a server release containing the update endpoints and sideload a signed APK containing the updater once. The phone and TV apps check the paired server for the latest stable GitHub release while open and connected. Checks repeat after six hours and on a fresh app launch; failed checks retry after 15 minutes. They do not run while the app is closed. Downloads run automatically. Installation waits until Foxytail is in the foreground with no playback session.

In **Settings → App updates**, automatic updates can be disabled and updates checked manually. When an update is ready, select **Allow app updates** and enable Android's permission to install apps from Foxytail. Android 12 and newer can allow unattended self-updates. If Android requires confirmation, select **Install update** and accept the system prompt. Older TVs require confirmation for each installation. Updates can close the app; reopen it after installation.

The server reads releases from the public `pureportal/foxytail` repository without credentials. GitHub limits anonymous API requests to 60 per hour per IP address. To raise that limit, set `MEDIA_APP_UPDATES_GITHUB_TOKEN` to a fine-grained GitHub token with read-only access to public repositories, in the Compose environment or `.env` file, and recreate the server container. A native deployment also accepts `MEDIA_APP_UPDATES_GITHUB_TOKEN_FILE` pointing to a secret file. The token stays on the server; it is never sent to clients or embedded in an APK.

The release workflow already uploads `foxytail-<version>-android-tv.apk` and `foxytail-<version>-android-phone.apk`. Publish a higher project version with the existing Android signing secrets. The updater ignores drafts, prereleases, missing APKs and versions that are not newer. It validates the GitHub SHA-256 digest, size, Android package, version code, minimum Android version and signing certificate before using Android's package installer. Keep the original signing key: debug APKs and APKs signed with another key cannot update in place.

The server caches release metadata for 15 minutes and requires authentication for both metadata and APK downloads. Existing app data and pairing remain in place because the installation replaces the same Android package.

## Windows

Windows uses the same signed Tauri updater mechanism as Machdoch. Installed x64 MSI and NSIS releases check on connection and every six hours while the window is visible, download automatically, and offer **Restart to update**. Installation is blocked during playback and respects unsaved-change confirmation. **Settings → About → Check for app updates** checks immediately. Debug and unpackaged builds do not update themselves.

Windows reads releases through the same server as Android. Deploy the updated server and install an updater-enabled Windows release once. The updater keeps the installed MSI or NSIS format and rejects unsigned updates, mismatched signed versions, and download URLs outside the paired server.

Generate a dedicated Foxytail update key with `pnpm --dir apps/windows exec tauri signer generate -w <secure-key-path>`. Keep the private key outside the repository. Set the GitHub repository variable `FOXYTAIL_UPDATER_PUBLIC_KEY` to the public key file contents, and secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` to the private key file contents and password. Local release builds use `pnpm --filter @foxytail/windows build` with these same environment variables. The build wrapper supplies the public key to Tauri's bundler as well as the installed app. This signing key is separate from the optional Windows Authenticode certificate and must remain stable across releases.

The release workflow signs the renamed EXE and MSI with their release version and uploads the matching `.sig` files. The server offers Windows updates only when both the installer and its signature are present. Existing installers without the updater require one manual installation of the new release.
