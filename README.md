# WinFinder

A macOS Finder-style file manager for Windows, built with **Tauri 2** (Rust backend + TypeScript UI).
It works as a Windows Explorer replacement for browsing and managing files: real drives, the real Recycle Bin, real file operations.

## Features

- **Sidebar**: Favorites (Home, Desktop, Documents, Downloads, Pictures, Music, Videos), all drives, colour tags
- **Three views**: Icons (with image thumbnails), List (sortable columns), Columns (Miller columns with a file preview pane)
- **Tabs**: open several folders in one window
- **Quick Look**: press Space to preview images, video, audio, PDF and text files
- **Search**: instant file-name search in the current folder or your whole home folder
- **Tags**: seven colour tags, shown as dots, browsable from the sidebar; tags follow files when you rename or move them in the app
- **File operations**: new folder, rename (F2 or slow double-click), cut/copy/paste, drag and drop (Ctrl = copy), move to Recycle Bin, Show in File Explorer
- Path bar, status bar, hidden-file toggle, light and dark mode (follows Windows)

## Keyboard shortcuts

| Action | Keys |
|---|---|
| Open | Enter / double-click |
| Quick Look | Space |
| Rename | F2 |
| Move to Recycle Bin | Delete |
| Copy / Cut / Paste | Ctrl+C / Ctrl+X / Ctrl+V |
| Select all | Ctrl+A |
| New folder | Ctrl+Shift+N |
| New / close tab, next tab | Ctrl+T / Ctrl+W / Ctrl+Tab |
| Icons / List / Columns | Ctrl+1 / Ctrl+2 / Ctrl+3 |
| Back / Forward / Up | Alt+← / Alt+→ / Alt+↑ (Backspace = back) |
| Search | Ctrl+F (Esc clears) |
| Show hidden files | Ctrl+Shift+. |
| Refresh | F5 |
| Jump to a file | just start typing its name |

## Build on Windows

Prerequisites: [Node.js 20+](https://nodejs.org), [Rust](https://rustup.rs) (MSVC toolchain) and the
Visual Studio C++ Build Tools. WebView2 ships with Windows 10/11.

```powershell
npm install
npm run tauri dev      # run with hot reload
npm run tauri build    # installers in src-tauri/target/release/bundle/ (NSIS .exe and .msi)
```

## Develop the UI without Windows

`npm run dev` opens the UI in any browser against a built-in mock Windows file system (`src/mock.ts`),
so you can work on the interface on any OS.

## Tests

```bash
npm run test:core   # file-system logic (Rust), runs on any OS
npm run build       # type-checks and builds the UI
```

## GitHub Actions

- `.github/workflows/ci.yml`: on every push to `main` and every pull request: Rust tests on Linux and Windows, UI type-check and build, and a full Windows Tauri build.
- `.github/workflows/release.yml`: push a tag such as `v0.1.0` (or run it manually) to build the Windows installers and attach them to a **draft** GitHub release.

```bash
git tag v0.1.0 && git push origin v0.1.0
```

Installers are unsigned, so Windows SmartScreen will warn until you add a code-signing certificate.

## Project layout

```
finder-core/   Pure-Rust file-system logic + unit tests (list, copy, move, trash, search, tags)
src-tauri/     Thin Tauri shell: wraps finder-core as commands
src/           TypeScript UI (views, tabs, Quick Look, context menu, mock backend)
```

## Known limitations (v1)

- Dragging files in from the Windows Explorer is not supported (use copy/paste); drag and drop works inside the app.
- No rubber-band (drag-box) selection, undo, or custom title bar yet.
- Very large folders (10k+ items) are not virtualised yet.
- Tags are stored by the app (`tags.json` in its data folder), not in NTFS metadata, so changes made outside the app are not tracked.
