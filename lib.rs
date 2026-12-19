//! File-system logic for WinFinder.
//!
//! Everything here is plain `std` + a few small crates so it can be unit-tested
//! on any OS. The Tauri shell (`src-tauri`) only wraps these functions as commands.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::{Instant, SystemTime, UNIX_EPOCH};
use walkdir::WalkDir;

pub type Result<T> = std::result::Result<T, String>;

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

// ---------------------------------------------------------------------------
// Entries
// ---------------------------------------------------------------------------

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub is_symlink: bool,
    pub size: u64,
    /// Milliseconds since the Unix epoch.
    pub modified: Option<i64>,
    pub created: Option<i64>,
    pub hidden: bool,
    /// Lower-case extension without the dot ("" for folders / no extension).
    pub ext: String,
}

fn to_ms(t: std::io::Result<SystemTime>) -> Option<i64> {
    t.ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
}

#[cfg(windows)]
fn is_hidden(name: &str, meta: &fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    const HIDDEN: u32 = 0x2;
    const SYSTEM: u32 = 0x4;
    name.starts_with('.') || meta.file_attributes() & (HIDDEN | SYSTEM) != 0
}

#[cfg(not(windows))]
fn is_hidden(name: &str, _meta: &fs::Metadata) -> bool {
    name.starts_with('.')
}

pub fn entry_from_path(path: &Path) -> Result<Entry> {
    let link_meta = fs::symlink_metadata(path).map_err(err)?;
    // Follow symlinks when possible; fall back to the link itself if it is broken.
    let meta = fs::metadata(path).unwrap_or_else(|_| link_meta.clone());
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        // Drive roots such as `C:\` have no file name.
        .unwrap_or_else(|| path.to_string_lossy().into_owned());
    let is_dir = meta.is_dir();
    let ext = if is_dir {
        String::new()
    } else {
        path.extension()
            .map(|e| e.to_string_lossy().to_lowercase())
            .unwrap_or_default()
    };
    Ok(Entry {
        hidden: is_hidden(&name, &link_meta),
        name,
        path: path.to_string_lossy().into_owned(),
        is_dir,
        is_symlink: link_meta.file_type().is_symlink(),
        size: if is_dir { 0 } else { meta.len() },
        modified: to_ms(meta.modified()),
        created: to_ms(meta.created()),
        ext,
    })
}

fn sort_entries(v: &mut [Entry]) {
    v.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
}

pub fn list_dir(path: &str, show_hidden: bool) -> Result<Vec<Entry>> {
    let rd = fs::read_dir(path).map_err(|e| format!("Cannot open \"{}\": {}", path, e))?;
    let mut out = Vec::new();
    for item in rd.flatten() {
        if let Ok(e) = entry_from_path(&item.path()) {
            if show_hidden || !e.hidden {
                out.push(e);
            }
        }
    }
    sort_entries(&mut out);
    Ok(out)
}

pub fn entry_info(path: &str) -> Result<Entry> {
    entry_from_path(Path::new(path))
}

// ---------------------------------------------------------------------------
// Sidebar places
// ---------------------------------------------------------------------------

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct Place {
    pub name: String,
    pub path: String,
    /// "home" | "desktop" | "documents" | "downloads" | "pictures" | "music" | "videos" | "drive"
    pub kind: String,
}

#[derive(Serialize, Deserialize, Debug, Clone, Default)]
pub struct Places {
    pub favorites: Vec<Place>,
    pub drives: Vec<Place>,
}

pub fn places() -> Places {
    let mut favorites = Vec::new();
    let mut add = |name: &str, kind: &str, p: Option<PathBuf>| {
        if let Some(p) = p {
            if p.is_dir() {
                favorites.push(Place {
                    name: name.into(),
                    path: p.to_string_lossy().into_owned(),
                    kind: kind.into(),
                });
            }
        }
    };
    let home = dirs::home_dir();
    let home_name = home
        .as_ref()
        .and_then(|h| h.file_name())
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "Home".into());
    add(&home_name, "home", home);
    add("Desktop", "desktop", dirs::desktop_dir());
    add("Documents", "documents", dirs::document_dir());
    add("Downloads", "downloads", dirs::download_dir());
    add("Pictures", "pictures", dirs::picture_dir());
    add("Music", "music", dirs::audio_dir());
    add("Videos", "videos", dirs::video_dir());

    Places {
        favorites,
        drives: drives(),
    }
}

#[cfg(windows)]
fn drives() -> Vec<Place> {
    (b'A'..=b'Z')
        .filter_map(|c| {
            let root = format!("{}:\\", c as char);
            Path::new(&root).exists().then(|| Place {
                name: format!("Local Disk ({}:)", c as char),
                path: root,
                kind: "drive".into(),
            })
        })
        .collect()
}

#[cfg(not(windows))]
fn drives() -> Vec<Place> {
    vec![Place {
        name: "Root".into(),
        path: "/".into(),
        kind: "drive".into(),
    }]
}

// ---------------------------------------------------------------------------
// Name helpers
// ---------------------------------------------------------------------------

const INVALID_CHARS: &[char] = &['<', '>', ':', '"', '/', '\\', '|', '?', '*'];

pub fn validate_name(name: &str) -> Result<()> {
    let n = name.trim();
    if n.is_empty() {
        return Err("The name cannot be empty.".into());
    }
    if n == "." || n == ".." {
        return Err("That name is not allowed.".into());
    }
    if n.chars().any(|c| INVALID_CHARS.contains(&c) || c.is_control()) {
        return Err("A name can't contain any of the following characters: \\ / : * ? \" < > |".into());
    }
    if n.ends_with('.') || n.ends_with(' ') {
        return Err("A name can't end with a period or a space.".into());
    }
    Ok(())
}

/// `name`, `name copy`, `name copy 2`, ... keeping the extension at the end.
fn unique_with_suffix(dir: &Path, name: &str, suffix: &str) -> PathBuf {
    let first = dir.join(name);
    if fs::symlink_metadata(&first).is_err() {
        return first;
    }
    let p = Path::new(name);
    let is_dir = first.is_dir();
    let (stem, ext) = if is_dir {
        (name.to_string(), String::new())
    } else {
        (
            p.file_stem()
                .map(|s| s.to_string_lossy().into_owned())
                .unwrap_or_else(|| name.to_string()),
            p.extension()
                .map(|e| format!(".{}", e.to_string_lossy()))
                .unwrap_or_default(),
        )
    };
    for n in 1u32.. {
        let cand = if n == 1 {
            format!("{stem} {suffix}{ext}")
        } else {
            format!("{stem} {suffix} {n}{ext}")
        };
        let p = dir.join(cand);
        if fs::symlink_metadata(&p).is_err() {
            return p;
        }
    }
    unreachable!()
}

// ---------------------------------------------------------------------------
// File operations
// ---------------------------------------------------------------------------

/// Creates "untitled folder", "untitled folder 2", ...
pub fn create_folder(parent: &str) -> Result<String> {
    let parent = Path::new(parent);
    let mut target = parent.join("untitled folder");
    let mut n = 2;
    while fs::symlink_metadata(&target).is_ok() {
        target = parent.join(format!("untitled folder {n}"));
        n += 1;
    }
    fs::create_dir(&target).map_err(err)?;
    Ok(target.to_string_lossy().into_owned())
}

/// Renames in place and returns the new full path.
pub fn rename(path: &str, new_name: &str) -> Result<String> {
    validate_name(new_name)?;
    let new_name = new_name.trim();
    let from = Path::new(path);
    let parent = from.parent().ok_or("Cannot rename a drive root.")?;
    let to = parent.join(new_name);
    if from == to {
        return Ok(path.to_string());
    }
    // A pure case change ("a.txt" -> "A.txt") is allowed on case-insensitive file systems.
    let case_only = from
        .file_name()
        .map(|n| n.to_string_lossy().to_lowercase() == new_name.to_lowercase())
        .unwrap_or(false);
    if !case_only && fs::symlink_metadata(&to).is_ok() {
        return Err(format!("\"{}\" already exists.", new_name));
    }
    fs::rename(from, &to).map_err(err)?;
    Ok(to.to_string_lossy().into_owned())
}

fn copy_recursive(src: &Path, dst: &Path) -> Result<()> {
    let meta = fs::symlink_metadata(src).map_err(err)?;
    if meta.is_dir() {
        fs::create_dir_all(dst).map_err(err)?;
        for item in fs::read_dir(src).map_err(err)? {
            let item = item.map_err(err)?;
            copy_recursive(&item.path(), &dst.join(item.file_name()))?;
        }
    } else {
        fs::copy(src, dst).map_err(err)?;
    }
    Ok(())
}

fn check_not_into_self(src: &Path, dest_dir: &Path) -> Result<()> {
    if src.is_dir() && dest_dir.starts_with(src) {
        return Err(format!(
            "Cannot put \"{}\" inside itself.",
            src.file_name().unwrap_or_default().to_string_lossy()
        ));
    }
    Ok(())
}

/// Copies each source into `dest_dir` (keeping both on name clashes). Returns new paths.
pub fn copy_entries(sources: &[String], dest_dir: &str) -> Result<Vec<String>> {
    let dest = Path::new(dest_dir);
    if !dest.is_dir() {
        return Err("The destination is not a folder.".into());
    }
    let mut out = Vec::new();
    for s in sources {
        let src = Path::new(s);
        check_not_into_self(src, dest)?;
        let name = src.file_name().ok_or("Invalid source path.")?.to_string_lossy();
        let target = unique_with_suffix(dest, &name, "copy");
        copy_recursive(src, &target)?;
        out.push(target.to_string_lossy().into_owned());
    }
    Ok(out)
}

/// Moves each source into `dest_dir`. Moving into the folder it already lives in is a no-op.
/// Returns `(old, new)` pairs so callers can keep metadata (e.g. tags) in sync.
pub fn move_entries(sources: &[String], dest_dir: &str) -> Result<Vec<(String, String)>> {
    let dest = Path::new(dest_dir);
    if !dest.is_dir() {
        return Err("The destination is not a folder.".into());
    }
    let mut out = Vec::new();
    for s in sources {
        let src = Path::new(s);
        check_not_into_self(src, dest)?;
        if src.parent() == Some(dest) {
            out.push((s.clone(), s.clone()));
            continue;
        }
        let name = src.file_name().ok_or("Invalid source path.")?.to_string_lossy();
        let target = unique_with_suffix(dest, &name, "copy");
        if fs::rename(src, &target).is_err() {
            // Different volume: copy then delete.
            copy_recursive(src, &target)?;
            if src.is_dir() {
                fs::remove_dir_all(src).map_err(err)?;
            } else {
                fs::remove_file(src).map_err(err)?;
            }
        }
        out.push((s.clone(), target.to_string_lossy().into_owned()));
    }
    Ok(out)
}

/// Sends items to the Recycle Bin / Trash.
pub fn trash_entries(paths: &[String]) -> Result<()> {
    trash::delete_all(paths).map_err(err)
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

/// Case-insensitive file-name search below `root`. Stops after `limit` hits or `max_millis`.
pub fn search(
    root: &str,
    query: &str,
    show_hidden: bool,
    limit: usize,
    max_millis: u64,
) -> Result<Vec<Entry>> {
    let q = query.trim().to_lowercase();
    if q.is_empty() {
        return Ok(vec![]);
    }
    let start = Instant::now();
    let mut out = Vec::new();
    let walker = WalkDir::new(root)
        .follow_links(false)
        .max_depth(24)
        .into_iter()
        .filter_entry(|e| {
            show_hidden || e.depth() == 0 || !e.file_name().to_string_lossy().starts_with('.')
        });
    for item in walker.filter_map(|e| e.ok()) {
        if item.depth() == 0 {
            continue;
        }
        if start.elapsed().as_millis() as u64 > max_millis {
            break;
        }
        if item.file_name().to_string_lossy().to_lowercase().contains(&q) {
            if let Ok(e) = entry_from_path(item.path()) {
                if show_hidden || !e.hidden {
                    out.push(e);
                    if out.len() >= limit {
                        break;
                    }
                }
            }
        }
    }
    Ok(out)
}

// ---------------------------------------------------------------------------
// Preview / open
// ---------------------------------------------------------------------------

/// First `max_bytes` of a text file, or `None` if it looks binary.
pub fn text_preview(path: &str, max_bytes: usize) -> Result<Option<String>> {
    let mut f = fs::File::open(path).map_err(err)?;
    let mut buf = vec![0u8; max_bytes];
    let n = f.read(&mut buf).map_err(err)?;
    buf.truncate(n);
    if buf.contains(&0) {
        return Ok(None);
    }
    Ok(Some(String::from_utf8_lossy(&buf).into_owned()))
}

pub fn open_path(path: &str) -> Result<()> {
    open::that(path).map_err(err)
}

/// Opens the containing folder with the item selected (Windows Explorer / Finder / fallback).
pub fn reveal_path(path: &str) -> Result<()> {
    use std::process::Command;
    #[cfg(windows)]
    {
        // `explorer /select,` needs a single argument and backslashes.
        Command::new("explorer")
            .arg(format!("/select,{}", path.replace('/', "\\")))
            .spawn()
            .map_err(err)?;
        return Ok(());
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open").args(["-R", path]).spawn().map_err(err)?;
        return Ok(());
    }
    #[cfg(all(not(windows), not(target_os = "macos")))]
    {
        let parent = Path::new(path).parent().unwrap_or(Path::new("/"));
        let _ = Command::new("xdg-open").arg(parent).spawn().map_err(err)?;
        Ok(())
    }
}

// ---------------------------------------------------------------------------
// Tags
// ---------------------------------------------------------------------------

#[derive(Default, Serialize, Deserialize, Debug, Clone)]
pub struct TagStore {
    map: HashMap<String, Vec<String>>,
}

impl TagStore {
    pub fn load(file: &Path) -> Self {
        fs::read_to_string(file)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default()
    }

    pub fn save(&self, file: &Path) -> Result<()> {
        if let Some(dir) = file.parent() {
            fs::create_dir_all(dir).map_err(err)?;
        }
        let json = serde_json::to_string_pretty(self).map_err(err)?;
        fs::write(file, json).map_err(err)
    }

    /// Only paths that actually have tags are returned.
    pub fn get_many(&self, paths: &[String]) -> HashMap<String, Vec<String>> {
        paths
            .iter()
            .filter_map(|p| self.map.get(p).map(|t| (p.clone(), t.clone())))
            .collect()
    }

    pub fn set(&mut self, path: &str, tags: Vec<String>) {
        if tags.is_empty() {
            self.map.remove(path);
        } else {
            self.map.insert(path.to_string(), tags);
        }
    }

    pub fn paths_with(&self, tag: &str) -> Vec<String> {
        let mut v: Vec<String> = self
            .map
            .iter()
            .filter(|(_, tags)| tags.iter().any(|t| t == tag))
            .map(|(p, _)| p.clone())
            .collect();
        v.sort();
        v
    }

    /// Keeps tags attached when an item (or a folder containing tagged items) moves or is renamed.
    pub fn rename_path(&mut self, from: &str, to: &str) {
        if from == to {
            return;
        }
        let from_p = Path::new(from);
        let moved: Vec<(String, String)> = self
            .map
            .keys()
            .filter_map(|k| {
                Path::new(k)
                    .strip_prefix(from_p)
                    .ok()
                    .map(|rest| (k.clone(), Path::new(to).join(rest).to_string_lossy().into_owned()))
            })
            .collect();
        for (old, new) in moved {
            if let Some(t) = self.map.remove(&old) {
                self.map.insert(new, t);
            }
        }
    }

    pub fn remove_paths(&mut self, paths: &[String]) {
        for p in paths {
            let pp = Path::new(p);
            self.map.retain(|k, _| Path::new(k).strip_prefix(pp).is_err());
        }
    }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    fn s(p: &Path) -> String {
        p.to_string_lossy().into_owned()
    }

    #[test]
    fn lists_folders_first_and_hides_dotfiles() {
        let d = tempdir().unwrap();
        fs::write(d.path().join("b.txt"), "hi").unwrap();
        fs::write(d.path().join(".secret"), "x").unwrap();
        fs::create_dir(d.path().join("zeta")).unwrap();
        fs::write(d.path().join("A.txt"), "hello").unwrap();

        let v = list_dir(&s(d.path()), false).unwrap();
        let names: Vec<_> = v.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(names, vec!["zeta", "A.txt", "b.txt"]);
        assert_eq!(v[1].size, 5);
        assert_eq!(v[1].ext, "txt");

        let all = list_dir(&s(d.path()), true).unwrap();
        assert_eq!(all.len(), 4);
        assert!(all.iter().any(|e| e.name == ".secret" && e.hidden));
    }

    #[test]
    fn list_missing_dir_errors() {
        assert!(list_dir("/definitely/not/here", true).is_err());
    }

    #[test]
    fn new_folder_names_are_unique() {
        let d = tempdir().unwrap();
        let a = create_folder(&s(d.path())).unwrap();
        let b = create_folder(&s(d.path())).unwrap();
        assert!(a.ends_with("untitled folder"));
        assert!(b.ends_with("untitled folder 2"));
    }

    #[test]
    fn rename_validates_and_detects_clashes() {
        let d = tempdir().unwrap();
        let f = d.path().join("a.txt");
        fs::write(&f, "1").unwrap();
        fs::write(d.path().join("b.txt"), "2").unwrap();
        assert!(rename(&s(&f), "").is_err());
        assert!(rename(&s(&f), "bad/name").is_err());
        assert!(rename(&s(&f), "b.txt").is_err());
        let new = rename(&s(&f), "c.txt").unwrap();
        assert!(Path::new(&new).exists());
        assert!(!f.exists());
    }

    #[test]
    fn copy_keeps_both_and_recurses() {
        let d = tempdir().unwrap();
        let dir = d.path().join("proj");
        fs::create_dir_all(dir.join("sub")).unwrap();
        fs::write(dir.join("sub/x.txt"), "x").unwrap();
        fs::write(d.path().join("note.txt"), "n").unwrap();

        let out = copy_entries(&[s(&dir), s(&d.path().join("note.txt"))], &s(d.path())).unwrap();
        assert!(out[0].ends_with("proj copy"));
        assert!(out[1].ends_with("note copy.txt"));
        assert!(Path::new(&out[0]).join("sub/x.txt").exists());

        let again = copy_entries(&[s(&d.path().join("note.txt"))], &s(d.path())).unwrap();
        assert!(again[0].ends_with("note copy 2.txt"));
    }

    #[test]
    fn cannot_copy_folder_into_itself() {
        let d = tempdir().unwrap();
        let dir = d.path().join("a");
        fs::create_dir_all(dir.join("b")).unwrap();
        assert!(copy_entries(&[s(&dir)], &s(&dir.join("b"))).is_err());
        assert!(move_entries(&[s(&dir)], &s(&dir.join("b"))).is_err());
    }

    #[test]
    fn move_moves_and_same_folder_is_noop() {
        let d = tempdir().unwrap();
        let dest = d.path().join("dest");
        fs::create_dir(&dest).unwrap();
        let f = d.path().join("f.txt");
        fs::write(&f, "1").unwrap();

        let pairs = move_entries(&[s(&f)], &s(&dest)).unwrap();
        assert_eq!(pairs[0].1, s(&dest.join("f.txt")));
        assert!(!f.exists());
        assert!(dest.join("f.txt").exists());

        let same = move_entries(&[s(&dest.join("f.txt"))], &s(&dest)).unwrap();
        assert_eq!(same[0].0, same[0].1);
    }

    #[test]
    fn search_is_recursive_case_insensitive_and_limited() {
        let d = tempdir().unwrap();
        fs::create_dir_all(d.path().join("a/b")).unwrap();
        fs::write(d.path().join("a/b/Report.TXT"), "").unwrap();
        fs::write(d.path().join("a/report2.md"), "").unwrap();
        fs::write(d.path().join("other.md"), "").unwrap();
        fs::create_dir(d.path().join(".git")).unwrap();
        fs::write(d.path().join(".git/report.hidden"), "").unwrap();

        let r = search(&s(d.path()), "REPORT", false, 100, 5000).unwrap();
        assert_eq!(r.len(), 2);
        let all = search(&s(d.path()), "report", true, 100, 5000).unwrap();
        assert_eq!(all.len(), 3);
        let one = search(&s(d.path()), "report", true, 1, 5000).unwrap();
        assert_eq!(one.len(), 1);
        assert!(search(&s(d.path()), "  ", true, 10, 1000).unwrap().is_empty());
    }

    #[test]
    fn text_preview_detects_binary() {
        let d = tempdir().unwrap();
        let t = d.path().join("t.txt");
        fs::write(&t, "hello world").unwrap();
        assert_eq!(text_preview(&s(&t), 5).unwrap().as_deref(), Some("hello"));
        let b = d.path().join("b.bin");
        fs::write(&b, [1u8, 2, 0, 4]).unwrap();
        assert_eq!(text_preview(&s(&b), 100).unwrap(), None);
    }

    #[test]
    fn tags_roundtrip_and_follow_renames() {
        let d = tempdir().unwrap();
        let file = d.path().join("tags.json");
        let mut st = TagStore::default();
        st.set("/a/dir/f.txt", vec!["Red".into(), "Blue".into()]);
        st.set("/a/other.txt", vec!["Blue".into()]);
        st.save(&file).unwrap();

        let mut st = TagStore::load(&file);
        assert_eq!(st.paths_with("Blue"), vec!["/a/dir/f.txt", "/a/other.txt"]);
        assert_eq!(st.paths_with("Red"), vec!["/a/dir/f.txt"]);

        st.rename_path("/a/dir", "/a/renamed");
        assert_eq!(st.paths_with("Red"), vec!["/a/renamed/f.txt"]);

        st.set("/a/other.txt", vec![]);
        assert_eq!(st.paths_with("Blue"), vec!["/a/renamed/f.txt"]);

        st.remove_paths(&["/a/renamed".to_string()]);
        assert!(st.paths_with("Blue").is_empty());
        assert!(TagStore::load(Path::new("/nope/tags.json")).paths_with("Red").is_empty());
    }

    #[test]
    fn name_validation() {
        assert!(validate_name("ok name.txt").is_ok());
        assert!(validate_name("a:b").is_err());
        assert!(validate_name("trailing.").is_err());
        assert!(validate_name("..").is_err());
    }
}
