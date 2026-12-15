// Opens the window of tauri.conf.json, which tvs writes from tvs.config.ts: the app itself is
// the web build in it.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("the app could not start");
}
