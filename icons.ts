import { esc } from "./format";

// Small stroke icons (24x24 viewBox, currentColor). Used in the sidebar and toolbar.
const S = (body: string) =>
  `<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const UI: Record<string, string> = {
  home: S('<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>'),
  desktop: S('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>'),
  documents: S('<path d="M6 3h8l5 5v13H6z"/><path d="M14 3v5h5"/>'),
  downloads: S('<path d="M12 4v11m-5-5l5 5 5-5M5 20h14"/>'),
  pictures: S('<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="M21 16l-5-5-9 9"/>'),
  music: S('<path d="M9 18V6l11-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>'),
  videos: S('<rect x="3" y="5" width="14" height="14" rx="2"/><path d="M17 10l4-2v8l-4-2"/>'),
  drive: S('<rect x="3" y="13" width="18" height="7" rx="2"/><path d="M5 13l2-8h10l2 8"/><circle cx="17" cy="16.5" r=".6"/>'),
  folder: S('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
  back: S('<path d="M15 5l-7 7 7 7"/>'),
  forward: S('<path d="M9 5l7 7-7 7"/>'),
  up: S('<path d="M5 15l7-7 7 7"/>'),
  chevron: S('<path d="M9 6l6 6-6 6"/>'),
  search: S('<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>'),
  plus: S('<path d="M12 5v14M5 12h14"/>'),
  close: S('<path d="M6 6l12 12M18 6L6 18"/>'),
  eye: S('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  newfolder: S('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 10v5M9.5 12.5h5"/>'),
  viewIcon: S('<rect x="4" y="4" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1"/>'),
  viewList: S('<path d="M8 6h12M8 12h12M8 18h12"/><circle cx="4" cy="6" r=".8"/><circle cx="4" cy="12" r=".8"/><circle cx="4" cy="18" r=".8"/>'),
  viewColumn: S('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M15 4v16"/>'),
  sortUp: S('<path d="M6 14l6-6 6 6"/>'),
  sortDown: S('<path d="M6 10l6 6 6-6"/>'),
};

export function tagDot(color: string, size = 10): string {
  return `<span class="tagdot" style="background:${color};width:${size}px;height:${size}px"></span>`;
}

// ---------------------------------------------------------------------------
// Large file / folder icons (flat colours, so no gradient ids clash when repeated)
// ---------------------------------------------------------------------------

export function folderIcon(): string {
  return `<svg class="big" viewBox="0 0 64 64" aria-hidden="true">
    <path d="M5 13.5A3.5 3.5 0 0 1 8.5 10H24l6 6h25.5a3.5 3.5 0 0 1 3.5 3.5V50a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4z" fill="#3b95e6"/>
    <rect x="5" y="21" width="54" height="33" rx="4" fill="#5bb8f7"/>
    <rect x="5" y="21" width="54" height="3" rx="1.5" fill="#8ad0fb"/>
  </svg>`;
}

export function driveIcon(): string {
  return `<svg class="big" viewBox="0 0 64 64" aria-hidden="true">
    <rect x="6" y="22" width="52" height="24" rx="5" fill="#b9bec6"/>
    <rect x="6" y="22" width="52" height="8" rx="4" fill="#d6dae0"/>
    <circle cx="48" cy="38" r="3" fill="#4cd964"/>
    <rect x="12" y="36" width="20" height="4" rx="2" fill="#8d939c"/>
  </svg>`;
}

type Cat = "image" | "video" | "audio" | "archive" | "code" | "pdf" | "doc" | "sheet" | "slide" | "app" | "text" | "other";

const CAT_COLOR: Record<Cat, string> = {
  image: "#34c759", video: "#af52de", audio: "#ff2d55", archive: "#a2845e", code: "#5856d6",
  pdf: "#ff3b30", doc: "#0a84ff", sheet: "#1fa24a", slide: "#ff9500", app: "#6e7681", text: "#8e8e93", other: "#8e8e93",
};

const EXT_CAT: Record<string, Cat> = {};
const reg = (cat: Cat, exts: string) => exts.split(" ").forEach((e) => (EXT_CAT[e] = cat));
reg("image", "jpg jpeg png gif webp bmp svg ico heic tif tiff");
reg("video", "mp4 mkv mov avi webm wmv m4v");
reg("audio", "mp3 wav flac m4a ogg aac wma");
reg("archive", "zip rar 7z tar gz bz2 xz iso");
reg("code", "js ts tsx jsx py rs go java c cpp h cs rb php sh bat ps1 json xml html css toml yml yaml sql");
reg("pdf", "pdf");
reg("doc", "doc docx odt rtf");
reg("sheet", "xls xlsx csv ods");
reg("slide", "ppt pptx odp key");
reg("app", "exe msi dll lnk");
reg("text", "txt md log");

export const IMAGE_EXTS = new Set(["jpg", "jpeg", "png", "gif", "webp", "bmp", "svg", "ico"]);
export const VIDEO_EXTS = new Set(["mp4", "webm", "mov", "m4v"]);
export const AUDIO_EXTS = new Set(["mp3", "wav", "flac", "m4a", "ogg", "aac"]);

export const category = (ext: string): Cat => EXT_CAT[ext] ?? "other";

export function fileIcon(ext: string): string {
  const color = CAT_COLOR[category(ext)];
  const label = esc(ext.slice(0, 4).toUpperCase());
  return `<svg class="big" viewBox="0 0 64 64" aria-hidden="true">
    <path d="M14 4h26l12 12v42a2 2 0 0 1-2 2H14a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" fill="#ffffff" stroke="#c9ccd1" stroke-width="1.5"/>
    <path d="M40 4v10a2 2 0 0 0 2 2h10z" fill="#e3e5e9" stroke="#c9ccd1" stroke-width="1.5" stroke-linejoin="round"/>
    ${label ? `<rect x="12" y="38" width="40" height="14" rx="2" fill="${color}"/><text x="32" y="48.5" text-anchor="middle" font-family="Segoe UI, system-ui, sans-serif" font-size="9" font-weight="700" fill="#fff">${label}</text>` : `<rect x="20" y="30" width="24" height="2.5" rx="1.2" fill="#d5d8dd"/><rect x="20" y="37" width="24" height="2.5" rx="1.2" fill="#d5d8dd"/><rect x="20" y="44" width="16" height="2.5" rx="1.2" fill="#d5d8dd"/>`}
  </svg>`;
}
