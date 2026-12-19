import type { Entry } from "./types";

export function formatSize(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = n;
  let i = -1;
  do {
    v /= 1024;
    i++;
  } while (v >= 1024 && i < units.length - 1);
  return `${v >= 100 || i === 0 && v >= 10 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const dateFmt = new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric" });

export function formatDate(ms: number | null): string {
  if (ms == null) return "—";
  const d = new Date(ms);
  const now = new Date();
  const startOfDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diffDays = Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000);
  if (diffDays === 0) return `Today at ${timeFmt.format(d)}`;
  if (diffDays === 1) return `Yesterday at ${timeFmt.format(d)}`;
  return `${dateFmt.format(d)} at ${timeFmt.format(d)}`;
}

const KINDS: Record<string, string> = {
  jpg: "JPEG image", jpeg: "JPEG image", png: "PNG image", gif: "GIF image", webp: "WebP image",
  bmp: "BMP image", svg: "SVG image", ico: "Icon", heic: "HEIC image", tif: "TIFF image", tiff: "TIFF image",
  mp4: "MPEG-4 movie", mkv: "Matroska video", mov: "QuickTime movie", avi: "AVI video", webm: "WebM video",
  mp3: "MP3 audio", wav: "WAV audio", flac: "FLAC audio", m4a: "MPEG-4 audio", ogg: "Ogg audio",
  pdf: "PDF document", doc: "Word document", docx: "Word document", xls: "Excel spreadsheet",
  xlsx: "Excel spreadsheet", ppt: "PowerPoint", pptx: "PowerPoint", txt: "Plain text", md: "Markdown",
  csv: "CSV document", json: "JSON file", xml: "XML file", html: "HTML document", css: "Style sheet",
  js: "JavaScript", ts: "TypeScript", tsx: "TypeScript JSX", jsx: "JavaScript JSX", py: "Python script",
  rs: "Rust source", go: "Go source", java: "Java source", c: "C source", cpp: "C++ source", cs: "C# source",
  sh: "Shell script", bat: "Batch file", ps1: "PowerShell script", exe: "Application", msi: "Installer",
  zip: "ZIP archive", rar: "RAR archive", "7z": "7-Zip archive", tar: "TAR archive", gz: "GZip archive",
  iso: "Disk image", lnk: "Shortcut", log: "Log file", toml: "TOML file", yml: "YAML file", yaml: "YAML file",
};

export function kindOf(e: Pick<Entry, "isDir" | "ext">): string {
  if (e.isDir) return "Folder";
  if (!e.ext) return "Document";
  return KINDS[e.ext] ?? `${e.ext.toUpperCase()} file`;
}

export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
