import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import type { Entry, Places } from "./types";

/** True inside the Tauri shell. In a plain browser (`npm run dev`) a mock file system is used. */
export const inTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

async function call<T>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  if (inTauri) return invoke<T>(cmd, args);
  const mock = await import("./mock");
  return mock.handle(cmd, args) as T;
}

export const api = {
  listDir: (path: string, showHidden: boolean) => call<Entry[]>("list_dir", { path, showHidden }),
  places: () => call<Places>("get_places"),
  info: (path: string) => call<Entry>("entry_info", { path }),
  createFolder: (parent: string) => call<string>("create_folder", { parent }),
  rename: (path: string, newName: string) => call<string>("rename_entry", { path, newName }),
  copy: (sources: string[], dest: string) => call<string[]>("copy_entries", { sources, dest }),
  move: (sources: string[], dest: string) => call<string[]>("move_entries", { sources, dest }),
  trash: (paths: string[]) => call<void>("trash_entries", { paths }),
  search: (root: string, query: string, showHidden: boolean) =>
    call<Entry[]>("search", { root, query, showHidden }),
  textPreview: (path: string) => call<string | null>("text_preview", { path }),
  open: (path: string) => call<void>("open_path", { path }),
  reveal: (path: string) => call<void>("reveal_path", { path }),
  getTags: (paths: string[]) => call<Record<string, string[]>>("get_tags", { paths }),
  setTags: (path: string, tagNames: string[]) => call<void>("set_tags", { path, tagNames }),
  filesWithTag: (tag: string) => call<Entry[]>("files_with_tag", { tag }),
};

/** URL the webview can load directly (thumbnails, Quick Look). */
export function fileUrl(path: string): string {
  if (inTauri) return convertFileSrc(path);
  // Browser demo: a deterministic gradient so thumbnails still show something.
  let h = 0;
  for (const c of path) h = (h * 31 + c.charCodeAt(0)) % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="320"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${h},70%,62%)"/><stop offset="1" stop-color="hsl(${(h + 60) % 360},70%,45%)"/></linearGradient></defs><rect width="480" height="320" fill="url(#g)"/></svg>`;
  return "data:image/svg+xml;utf8," + encodeURIComponent(svg);
}
