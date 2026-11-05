fn main() {
    println!("cargo:rerun-if-env-changed=FOXYTAIL_UPDATER_PUBLIC_KEY");
    if std::env::var("PROFILE").as_deref() == Ok("release") {
        assert!(
            std::env::var("FOXYTAIL_UPDATER_PUBLIC_KEY").is_ok_and(|key| !key.trim().is_empty()),
            "Set FOXYTAIL_UPDATER_PUBLIC_KEY when building a release"
        );
    }
    println!("cargo:rerun-if-changed=icons");
    tauri_build::build()
}
