fn main() {
    // Listing Hush's commands switches on Tauri's permission check for every one of them: only the views named in capabilities/ may call
    // them, by view AND by address. Without the list, any view showing a local page could.
    println!("cargo:rerun-if-changed=commands.txt");
    let names: Vec<&'static str> = include_str!("commands.txt").lines().map(str::trim).filter(|l| !l.is_empty()).collect();
    let names: &'static [&'static str] = Box::leak(names.into_boxed_slice());
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(names))).expect("tauri build");
}
