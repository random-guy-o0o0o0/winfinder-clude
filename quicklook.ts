import { api, fileUrl } from "./api";
import { AUDIO_EXTS, IMAGE_EXTS, UI, VIDEO_EXTS, category, fileIcon, folderIcon } from "./icons";
import { esc, formatDate, formatSize, kindOf } from "./format";
import type { Entry } from "./types";

const root = () => document.getElementById("quicklook") as HTMLDivElement;
let current: string | null = null;
let seq = 0;

export const isQuickLookOpen = (): boolean => !root().hidden;
export const quickLookPath = (): string | null => current;

export function closeQuickLook(): void {
  root().hidden = true;
  current = null;
  seq++;
  root().innerHTML = ""; // stops any playing audio / video
}

/** Opens Quick Look for `e`, or refreshes it if it is already open. */
export async function showQuickLook(e: Entry): Promise<void> {
  const my = ++seq;
  current = e.path;
  const r = root();
  r.hidden = false;
  const meta = [kindOf(e), e.isDir ? "" : formatSize(e.size), `Modified ${formatDate(e.modified)}`].filter(Boolean).join("  ·  ");
  r.innerHTML = `<div class="ql-card" role="dialog" aria-label="Quick Look">
    <div class="ql-title"><button data-close title="Close (Esc)">${UI.close}</button><span>${esc(e.name)}</span></div>
    <div class="ql-body" id="ql-body"></div>
    <div class="ql-meta">${esc(meta)}</div></div>`;
  const body = r.querySelector<HTMLElement>("#ql-body")!;
  const icon = e.isDir ? folderIcon() : fileIcon(e.ext);
  const fallback = `<div class="ql-icon">${icon}</div>`;

  if (e.isDir) {
    body.innerHTML = fallback;
  } else if (IMAGE_EXTS.has(e.ext)) {
    body.innerHTML = `<img alt="" src="${esc(fileUrl(e.path))}">`;
  } else if (VIDEO_EXTS.has(e.ext)) {
    body.innerHTML = `<video controls autoplay src="${esc(fileUrl(e.path))}"></video>`;
  } else if (AUDIO_EXTS.has(e.ext)) {
    body.innerHTML = `${fallback}<audio controls autoplay src="${esc(fileUrl(e.path))}"></audio>`;
    body.style.gap = "16px";
  } else if (e.ext === "pdf") {
    body.innerHTML = `<iframe title="PDF preview" src="${esc(fileUrl(e.path))}"></iframe>`;
  } else if (["text", "code", "other"].includes(category(e.ext))) {
    body.innerHTML = fallback;
    try {
      const text = await api.textPreview(e.path);
      if (my !== seq) return; // user moved on
      if (text !== null) body.innerHTML = `<pre>${esc(text)}</pre>`;
    } catch {
      /* keep the icon */
    }
  } else {
    body.innerHTML = fallback;
  }
}

root().addEventListener("mousedown", (ev) => {
  const t = ev.target as HTMLElement;
  if (t === root() || t.closest("[data-close]")) closeQuickLook();
});
