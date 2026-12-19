use finder_core::{self as core, Entry, Places, TagStore};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{Manager, State};

type CmdResult<T> = Result<T, String>;

/// Tag database + where it lives on disk.
struct Tags {
    store: Mutex<TagStore>,
    file: PathBuf,
}

impl Tags {
    fn with<R>(&self, f: impl FnOnce(&mut TagStore) -> R) -> R {
        let mut guard = self.store.lock().unwrap_or_else(|e| e.into_inner());
        let out = f(&mut guard);
        // Best effort: a failed save must never break a file operation.
        let _ = guard.save(&self.file);
        out
    }
}

// Heavy / blocking work runs on the blocking pool so the UI never freezes.
async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> CmdResult<T> + Send + 'static,
) -> CmdResult<T> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn list_dir(path: String, show_hidden: bool) -> CmdResult<Vec<Entry>> {
    blocking(move || core::list_dir(&path, show_hidden)).await
}

#[tauri::command]
fn get_places() -> Places {
    core::places()
}

#[tauri::command]
fn entry_info(path: String) -> CmdResult<Entry> {
    core::entry_info(&path)
}

#[tauri::command]
async fn create_folder(parent: String) -> CmdResult<String> {
    blocking(move || core::create_folder(&parent)).await
}

#[tauri::command]
fn rename_entry(path: String, new_name: String, tags: State<Tags>) -> CmdResult<String> {
    let new_path = core::rename(&path, &new_name)?;
    tags.with(|t| t.rename_path(&path, &new_path));
    Ok(new_path)
}

#[tauri::command]
async fn copy_entries(sources: Vec<String>, dest: String) -> CmdResult<Vec<String>> {
    blocking(move || core::copy_entries(&sources, &dest)).await
}

#[tauri::command]
async fn move_entries(
    sources: Vec<String>,
    dest: String,
    tags: State<'_, Tags>,
) -> CmdResult<Vec<String>> {
    let pairs = blocking(move || core::move_entries(&sources, &dest)).await?;
    tags.with(|t| {
        for (old, new) in &pairs {
            t.rename_path(old, new);
        }
    });
    Ok(pairs.into_iter().map(|(_, new)| new).collect())
}

#[tauri::command]
async fn trash_entries(paths: Vec<String>, tags: State<'_, Tags>) -> CmdResult<()> {
    let p = paths.clone();
    blocking(move || core::trash_entries(&p)).await?;
    tags.with(|t| t.remove_paths(&paths));
    Ok(())
}

#[tauri::command]
async fn search(root: String, query: String, show_hidden: bool) -> CmdResult<Vec<Entry>> {
    blocking(move || core::search(&root, &query, show_hidden, 500, 15_000)).await
}

#[tauri::command]
async fn text_preview(path: String) -> CmdResult<Option<String>> {
    blocking(move || core::text_preview(&path, 64 * 1024)).await
}

#[tauri::command]
fn open_path(path: String) -> CmdResult<()> {
    core::open_path(&path)
}

#[tauri::command]
fn reveal_path(path: String) -> CmdResult<()> {
    core::reveal_path(&path)
}

#[tauri::command]
fn get_tags(paths: Vec<String>, tags: State<Tags>) -> HashMap<String, Vec<String>> {
    tags.with(|t| t.get_many(&paths))
}

#[tauri::command]
fn set_tags(path: String, tag_names: Vec<String>, tags: State<Tags>) {
    tags.with(|t| t.set(&path, tag_names));
}

/// Every existing item carrying `tag` (stale paths are skipped).
#[tauri::command]
fn files_with_tag(tag: String, tags: State<Tags>) -> Vec<Entry> {
    let paths = tags.with(|t| t.paths_with(&tag));
    paths
        .iter()
        .filter_map(|p| core::entry_info(p).ok())
        .collect()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("winfinder"));
            let file = dir.join("tags.json");
            app.manage(Tags {
                store: Mutex::new(TagStore::load(&file)),
                file,
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_dir,
            get_places,
            entry_info,
            create_folder,
            rename_entry,
            copy_entries,
            move_entries,
            trash_entries,
            search,
            text_preview,
            open_path,
            reveal_path,
            get_tags,
            set_tags,
            files_with_tag,
        ])
        .run(tauri::generate_context!())
        .expect("error while running WinFinder");
}
