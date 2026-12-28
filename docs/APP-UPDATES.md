# App updates

Every server release contains the phone, TV and Windows apps of the same version. The apps update themselves from the server they are connected to, so apps and server stay in step.

The apps ask the server for its version when they connect, when they return to the foreground and every five minutes while open. A failed check or download is repeated after 15 minutes. Checks need no sign-in, so an app that can no longer sign in can still update. Anyone who can reach the server can therefore download the apps, but not the media.

- **Newer major or minor version:** the app shows **Update Foxytail** and can only be used again after the update. A running video is not interrupted.
- **Newer patch version:** the app downloads the update in the background and installs it while nothing is playing.

An open browser tab reloads itself when it returns to the foreground after a server update. It does not reload during playback or while a form has unsaved changes.

## Android

In **Settings → App updates**, automatic patch updates can be turned off and updates checked manually. Android first asks for permission to install apps from Foxytail. Android 12 and newer can then update without another prompt; older devices ask every time. Updates can close the app; reopen it after installation. Data and pairing stay in place.

The updater verifies checksum, size, package name, version code, minimum Android version and signing certificate before it hands the APK to Android. Keep the original signing key: debug APKs and APKs signed with another key cannot update in place. An app without the updater needs a current APK once.

## Windows

Installed MSI and NSIS releases download updates automatically and offer **Restart to update**. The updater keeps the installed format and rejects unsigned updates, mismatched versions and downloads from other servers. **Settings → About → Check for app updates** checks immediately. Debug and unpackaged builds do not update themselves.

Generate a dedicated Foxytail update key with `pnpm --dir apps/windows exec tauri signer generate -w <secure-key-path>`. Keep the private key outside the repository. Set the GitHub repository variable `FOXYTAIL_UPDATER_PUBLIC_KEY` to the public key file contents, and secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` to the private key file contents and password. Local release builds use `pnpm --filter @foxytail/windows build` with these same environment variables. This signing key is separate from the optional Windows Authenticode certificate and must remain stable across releases.

## Release

The release workflow builds the server image without a tag, builds and signs the apps, and then adds them to the image as one extra layer (`deploy/Dockerfile.release`). Only this complete image gets the version tag and `latest`, so an automatic server update never runs ahead of its apps.

The server reads the apps from the directory in `MEDIA_APPS_ROOT` (`/app/apps` in the image) and only offers files of its own version:

- `foxytail-<version>-android-phone.apk` and `foxytail-<version>-android-tv.apk`
- `foxytail-<version>-windows-x64-setup.exe` and `foxytail-<version>-windows-x64.msi`, each with its `.sig` file

A server without these files offers no updates, and its apps keep working without the version check.
