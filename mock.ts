// In-memory Windows-style file system used only when the app runs in a plain browser
// (`npm run dev`) so the UI can be developed and tested without the Tauri shell.
import type { Entry, Places } from "./types";
import { baseName, join, parent, isInside } from "./pathutil";

interface Node {
  isDir: boolean;
  size: number;
  modified: number;
  text?: string;
  children?: Record<string, Node>;
}

const day = 86_400_000;
const now = Date.now();
const f = (size: number, ago: number, text?: string): Node => ({ isDir: false, size, modified: now - ago, text });
const d = (children: Record<string, Node>, ago = day): Node => ({ isDir: true, size: 0, modified: now - ago, children });

const root: Record<string, Node> = {
  "C:": d({
    Users: d({
      alex: d({
        Desktop: d({ "Screenshot 2026-12-18.png": f(412_000, 3_600_000), "todo.txt": f(280, 7_200_000, "- ship WinFinder\n- buy coffee\n- call mom\n") }),
        Documents: d({
          Projects: d({
            winfinder: d({ "README.md": f(2400, day, "# WinFinder\n\nA Finder-style file manager for Windows.\n"), "main.rs": f(5200, 2 * day, "fn main() {\n    println!(\"hello\");\n}\n"), src: d({ "app.ts": f(14_300, day) }) }),
            website: d({ "index.html": f(3200, 5 * day, "<!doctype html>\n<title>Hi</title>\n") }),
          }),
          Taxes: d({ "2025-return.pdf": f(1_820_000, 40 * day), "receipts.xlsx": f(88_000, 30 * day) }),
          "Resume.docx": f(46_000, 12 * day),
          "Meeting notes.md": f(1800, day, "# Meeting notes\n\n- Roadmap\n- Hiring\n"),
          "Budget 2027.xlsx": f(52_000, 3 * day),
        }),
        Downloads: d({ "setup.exe": f(84_000_000, 2 * day), "archive.zip": f(12_400_000, 9 * day), "song.mp3": f(5_600_000, 20 * day), "invoice.pdf": f(210_000, day) }),
        Pictures: d({
          Vacation: d({ "beach.jpg": f(2_400_000, 30 * day), "sunset.png": f(3_100_000, 31 * day), "hike.jpg": f(2_900_000, 33 * day) }),
          "portrait.jpg": f(1_900_000, 8 * day), "logo.svg": f(4_000, 60 * day), "wallpaper.png": f(6_200_000, 90 * day),
        }),
        Music: d({ "Album One": d({ "track01.mp3": f(4_100_000, 200 * day), "track02.mp3": f(3_900_000, 200 * day) }) }),
        Videos: d({ "clip.mp4": f(120_000_000, 14 * day) }),
        ".config": d({ "settings.json": f(120, day, "{}") }),
      }),
      Public: d({}),
    }),
    "Program Files": d({ App: d({ "app.exe": f(2_000_000, 100 * day) }) }),
    Windows: d({ System32: d({}) }),
  }),
  "D:": d({ Backups: d({ "photos-2025.zip": f(900_000_000, 60 * day) }), "notes.txt": f(120, 4 * day, "backup notes") }),
};

const HOME = "C:\\Users\\alex";
const tagDb: Record<string, string[]> = {
  [`${HOME}\\Documents\\Resume.docx`]: ["Red"],
  [`${HOME}\\Documents\\Budget 2027.xlsx`]: ["Green", "Blue"],
  [`${HOME}\\Documents\\Projects`]: ["Blue"],
  [`${HOME}\\Pictures\\portrait.jpg`]: ["Purple"],
};

function split(path: string): string[] {
  return path.split(/[\\/]+/).filter(Boolean);
}

function resolve(path: string): Node | null {
  const parts = split(path);
  if (!parts.length) return null;
  let cur: Node | undefined = { isDir: true, size: 0, modified: now, children: root };
  for (const p of parts) {
    cur = cur.children?.[p];
    if (!cur) return null;
  }
  return cur;
}

function toEntry(path: string, n: Node): Entry {
  const name = baseName(path);
  const dot = name.lastIndexOf(".");
  return {
    name, path, isDir: n.isDir, isSymlink: false, size: n.size, modified: n.modified, created: n.modified,
    hidden: name.startsWith("."), ext: n.isDir || dot <= 0 ? "" : name.slice(dot + 1).toLowerCase(),
  };
}

function listDir(path: string, showHidden: boolean): Entry[] {
  const n = resolve(path);
  if (!n?.isDir) throw `Cannot open "${path}": The system cannot find the path specified.`;
  return Object.entries(n.children!)
    .map(([name, c]) => toEntry(join(path, name), c))
    .filter((e) => showHidden || !e.hidden)
    .sort((a, b) => Number(b.isDir) - Number(a.isDir) || a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
}

function uniqueIn(dir: Node, name: string, suffix: string): string {
  if (!dir.children![name]) return name;
  const dot = name.lastIndexOf(".");
  const [stem, ext] = dot > 0 && !dir.children![name].isDir ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  for (let i = 1; ; i++) {
    const c = i === 1 ? `${stem} ${suffix}${ext}` : `${stem} ${suffix} ${i}${ext}`;
    if (!dir.children![c]) return c;
  }
}

const clone = (n: Node): Node => JSON.parse(JSON.stringify(n));

function remove(path: string): void {
  const p = parent(path);
  const pn = p && resolve(p);
  if (pn && pn.children) delete pn.children[baseName(path)];
}

function search(rootPath: string, q: string, showHidden: boolean): Entry[] {
  const out: Entry[] = [];
  const needle = q.trim().toLowerCase();
  if (!needle) return out;
  const walk = (path: string, n: Node) => {
    for (const [name, c] of Object.entries(n.children ?? {})) {
      if (!showHidden && name.startsWith(".")) continue;
      const p = join(path, name);
      if (name.toLowerCase().includes(needle)) out.push(toEntry(p, c));
      if (c.isDir) walk(p, c);
    }
  };
  const start = resolve(rootPath);
  if (start) walk(rootPath, start);
  return out.slice(0, 500);
}

export function handle(cmd: string, a: Record<string, unknown>): unknown {
  const s = (k: string) => a[k] as string;
  const arr = (k: string) => a[k] as string[];
  switch (cmd) {
    case "list_dir":
      return listDir(s("path"), a.showHidden as boolean);
    case "get_places": {
      const p = (name: string, path: string, kind: string) => ({ name, path, kind });
      const places: Places = {
        favorites: [
          p("alex", HOME, "home"), p("Desktop", `${HOME}\\Desktop`, "desktop"), p("Documents", `${HOME}\\Documents`, "documents"),
          p("Downloads", `${HOME}\\Downloads`, "downloads"), p("Pictures", `${HOME}\\Pictures`, "pictures"),
          p("Music", `${HOME}\\Music`, "music"), p("Videos", `${HOME}\\Videos`, "videos"),
        ],
        drives: [p("Local Disk (C:)", "C:\\", "drive"), p("Local Disk (D:)", "D:\\", "drive")],
      };
      return places;
    }
    case "entry_info": {
      const n = resolve(s("path"));
      if (!n) throw "Not found";
      return toEntry(s("path"), n);
    }
    case "create_folder": {
      const pn = resolve(s("parent"))!;
      let final = "untitled folder";
      for (let i = 2; pn.children![final]; i++) final = `untitled folder ${i}`;
      pn.children![final] = d({}, 0);
      return join(s("parent"), final);
    }
    case "rename_entry": {
      const path = s("path");
      const nn = s("newName").trim();
      if (!nn || /[\\/:*?"<>|]/.test(nn)) throw "A name can't contain any of the following characters: \\ / : * ? \" < > |";
      const pp = parent(path)!;
      const pn = resolve(pp)!;
      if (nn !== baseName(path) && pn.children![nn]) throw `"${nn}" already exists.`;
      const node = pn.children![baseName(path)];
      delete pn.children![baseName(path)];
      pn.children![nn] = node;
      const np = join(pp, nn);
      for (const k of Object.keys(tagDb)) if (isInside(k, path)) { tagDb[np + k.slice(path.length)] = tagDb[k]; delete tagDb[k]; }
      return np;
    }
    case "copy_entries": {
      const dest = resolve(s("dest"))!;
      return arr("sources").map((src) => {
        if (isInside(s("dest"), src) && resolve(src)?.isDir) throw "Cannot put a folder inside itself.";
        const name = uniqueIn(dest, baseName(src), "copy");
        dest.children![name] = clone(resolve(src)!);
        return join(s("dest"), name);
      });
    }
    case "move_entries": {
      const dest = resolve(s("dest"))!;
      return arr("sources").map((src) => {
        if (isInside(s("dest"), src) && resolve(src)?.isDir) throw "Cannot put a folder inside itself.";
        if (parent(src) === s("dest")) return src;
        const node = resolve(src)!;
        remove(src);
        const name = uniqueIn(dest, baseName(src), "copy");
        dest.children![name] = node;
        return join(s("dest"), name);
      });
    }
    case "trash_entries":
      arr("paths").forEach((p) => { remove(p); delete tagDb[p]; });
      return null;
    case "search":
      return search(s("root"), s("query"), a.showHidden as boolean);
    case "text_preview": {
      const n = resolve(s("path"));
      return n?.text ?? null;
    }
    case "open_path":
    case "reveal_path":
      console.info(`[mock] ${cmd}`, s("path"));
      return null;
    case "get_tags": {
      const out: Record<string, string[]> = {};
      for (const p of arr("paths")) if (tagDb[p]) out[p] = tagDb[p];
      return out;
    }
    case "set_tags":
      if ((a.tagNames as string[]).length) tagDb[s("path")] = a.tagNames as string[];
      else delete tagDb[s("path")];
      return null;
    case "files_with_tag":
      return Object.keys(tagDb)
        .filter((p) => tagDb[p].includes(s("tag")) && resolve(p))
        .map((p) => toEntry(p, resolve(p)!));
    default:
      throw `Unknown command: ${cmd}`;
  }
}
