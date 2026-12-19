import "./style.css";
import { api, fileUrl, inTauri } from "./api";
import { esc, formatDate, formatSize, kindOf } from "./format";
import { IMAGE_EXTS, UI, driveIcon, fileIcon, folderIcon, tagDot } from "./icons";
import * as P from "./pathutil";
import { MenuItem, hideMenu, isMenuOpen, showMenu } from "./contextmenu";
import { closeQuickLook, isQuickLookOpen, showQuickLook } from "./quicklook";
import { Entry, Place, Places, SortKey, TAGS, TAG_PREFIX, ViewMode } from "./types";

// =============================================================================
// State
// =============================================================================

interface Tab {
  history: string[];
  idx: number;
  view: ViewMode;
  selection: string[];
  anchor: string | null;
  focus: string | null;
}
interface Col { path: string; entries: Entry[] }
interface SearchState { query: string; scope: "folder" | "home"; results: Entry[] | null }

const $ = <T extends HTMLElement = HTMLElement>(sel: string): T => document.querySelector<T>(sel)!;

function loadSettings() {
  const d = { view: "icon" as ViewMode, sortKey: "name" as SortKey, sortAsc: true, showHidden: false };
  try {
    return { ...d, ...JSON.parse(localStorage.getItem("winfinder.settings") ?? "{}") };
  } catch {
    return d;
  }
}
const saved = loadSettings();
function saveSettings() {
  try {
    localStorage.setItem(
      "winfinder.settings",
      JSON.stringify({ view: S.defaultView, sortKey: S.sortKey, sortAsc: S.sortAsc, showHidden: S.showHidden }),
    );
  } catch { /* storage unavailable */ }
}

const S = {
  tabs: [] as Tab[],
  active: 0,
  entries: [] as Entry[],
  columns: [] as Col[],
  tags: {} as Record<string, string[]>,
  places: { favorites: [], drives: [] } as Places,
  sortKey: saved.sortKey as SortKey,
  sortAsc: saved.sortAsc as boolean,
  showHidden: saved.showHidden as boolean,
  defaultView: saved.view as ViewMode,
  clip: null as { paths: string[]; cut: boolean } | null,
  search: null as SearchState | null,
};

const tab = () => S.tabs[S.active];
const loc = () => tab().history[tab().idx];
const isTagLoc = (l: string) => l.startsWith(TAG_PREFIX);
const curDir = (): string | null => (isTagLoc(loc()) ? null : loc());
const effView = (): ViewMode => {
  if (S.search) return "list";
  if (tab().view === "column" && isTagLoc(loc())) return "list";
  return tab().view;
};
const tagColor = (n: string) => TAGS.find((t) => t.name === n)?.color ?? "#999";

// =============================================================================
// Sorting / lookup
// =============================================================================

function cmp(a: Entry, b: Entry): number {
  if (a.isDir !== b.isDir) return a.isDir ? -1 : 1; // folders first, like Explorer
  const byName = a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
  let r = 0;
  switch (S.sortKey) {
    case "name": r = byName; break;
    case "modified": r = (a.modified ?? 0) - (b.modified ?? 0); break;
    case "size": r = a.size - b.size; break;
    case "kind": r = kindOf(a).localeCompare(kindOf(b)); break;
  }
  if (r === 0) return byName;
  return S.sortAsc ? r : -r;
}
const sortList = (l: Entry[]) => [...l].sort(cmp);
const visible = (): Entry[] => sortList(S.search ? S.search.results ?? [] : S.entries);

function findEntry(p: string): Entry | undefined {
  return (
    S.entries.find((e) => e.path === p) ??
    S.search?.results?.find((e) => e.path === p) ??
    S.columns.flatMap((c) => c.entries).find((e) => e.path === p)
  );
}

function placeName(p: string): string {
  const all = [...S.places.favorites, ...S.places.drives];
  return all.find((x) => P.samePath(x.path, p))?.name ?? P.baseName(p);
}

// =============================================================================
// Loading / navigation
// =============================================================================

interface Data { entries: Entry[]; columns: Col[] }
let navSeq = 0;

async function fetchLoc(target: string, view: ViewMode): Promise<Data> {
  if (isTagLoc(target)) return { entries: await api.filesWithTag(target.slice(TAG_PREFIX.length)), columns: [] };
  if (view === "column") {
    const anc = P.ancestors(target);
    const lists = await Promise.all(
      anc.map((p, i) => api.listDir(p, S.showHidden).catch((e) => { if (i === anc.length - 1) throw e; return [] as Entry[]; })),
    );
    return { entries: lists[lists.length - 1], columns: anc.map((path, i) => ({ path, entries: lists[i] })) };
  }
  return { entries: await api.listDir(target, S.showHidden), columns: [] };
}

async function refreshTags(): Promise<void> {
  const paths = new Set<string>(S.entries.map((e) => e.path));
  S.columns.forEach((c) => c.entries.forEach((e) => paths.add(e.path)));
  S.tags = await api.getTags([...paths]).catch(() => ({}));
}

async function commit(data: Data, select: string[], navigated: boolean) {
  S.entries = data.entries;
  S.columns = data.columns;
  const t = tab();
  t.selection = select;
  t.anchor = select[0] ?? null;
  t.focus = select[select.length - 1] ?? null;
  await refreshTags();
  renderAll(navigated);
  $("#content").focus({ preventScroll: true });
}

function clearSearchUi() {
  S.search = null;
  searchSeq++;
  $<HTMLInputElement>("#search").value = "";
}

/** Navigate to a folder (or tag view). */
async function go(target: string, opts: { mode?: "push" | "replace"; select?: string[] } = {}) {
  const my = ++navSeq;
  try {
    const data = await fetchLoc(target, tab().view);
    if (my !== navSeq) return;
    const t = tab();
    if (opts.mode === "replace") t.history[t.idx] = target;
    else if (t.history[t.idx] !== target) {
      t.history = t.history.slice(0, t.idx + 1);
      t.history.push(target);
      t.idx++;
    }
    clearSearchUi();
    await commit(data, opts.select ?? [], true);
  } catch (e) {
    toast(String(e), true);
  }
}

/** Re-read the current location (keeps selection). If the folder vanished, walk up to one that exists. */
async function reload(select?: string[]) {
  const my = ++navSeq;
  let target = loc();
  let data: Data | null = null;
  for (;;) {
    try {
      data = await fetchLoc(target, tab().view);
      break;
    } catch (e) {
      const up = isTagLoc(target) ? null : P.parent(target);
      if (!up) { toast(String(e), true); return; }
      target = up;
    }
  }
  if (my !== navSeq) return;
  const moved = target !== loc();
  if (moved) { tab().history[tab().idx] = target; }
  const keep = select ?? tab().selection.filter((p) => data!.entries.some((e) => e.path === p));
  if (moved || select) clearSearchUi();
  const searching = S.search;
  await commit(data, keep, moved);
  if (searching && !moved && !select) runSearch();
}

const back = () => historyMove(-1);
const forward = () => historyMove(1);
async function historyMove(d: number) {
  const t = tab();
  const n = t.idx + d;
  if (n < 0 || n >= t.history.length) return;
  t.idx = n;
  clearSearchUi();
  await reload([]);
}
function goUp() {
  const d = curDir();
  const up = d && P.parent(d);
  if (up) go(up, { select: [d] });
}

// =============================================================================
// Search
// =============================================================================

let searchSeq = 0;
let searchTimer = 0;

function searchRoot(): string {
  const home = S.places.favorites[0]?.path ?? S.places.drives[0]?.path ?? "/";
  const dir = curDir();
  return S.search?.scope === "folder" && dir ? dir : home;
}

async function runSearch() {
  const q = $<HTMLInputElement>("#search").value.trim();
  const my = ++searchSeq;
  if (!q) {
    S.search = null;
    renderAll(false);
    return;
  }
  const scope = !curDir() ? "home" : S.search?.scope ?? "folder";
  S.search = { query: q, scope, results: null };
  tab().selection = [];
  renderContent();
  renderStatus();
  try {
    const results = await api.search(searchRoot(), q, S.showHidden);
    if (my !== searchSeq || !S.search) return;
    S.search.results = results;
    S.tags = { ...S.tags, ...(await api.getTags(results.map((r) => r.path)).catch(() => ({}))) };
    if (my !== searchSeq) return;
    renderContent();
    renderStatus();
  } catch (e) {
    if (my === searchSeq) { S.search = null; renderAll(false); toast(String(e), true); }
  }
}

// =============================================================================
// Rendering
// =============================================================================

const attrs = (e: Entry) =>
  `data-path="${esc(e.path)}"${e.isDir ? ` data-dir="1" data-drop="${esc(e.path)}"` : ""} draggable="true"`;
const tagsHtml = (p: string) => {
  const t = S.tags[p];
  return t?.length ? `<span class="tags">${t.map((n) => tagDot(tagColor(n), 9)).join("")}</span>` : "";
};
const iconOf = (e: Entry) => (e.isDir ? folderIcon() : fileIcon(e.ext));

function iconViewHtml(list: Entry[]): string {
  const sel = new Set(tab().selection);
  return `<div class="icons">${list
    .map((e) => {
      const thumb = !e.isDir && IMAGE_EXTS.has(e.ext)
        ? `<img loading="lazy" draggable="false" alt="" src="${esc(fileUrl(e.path))}">`
        : iconOf(e);
      return `<div class="item${sel.has(e.path) ? " selected" : ""}" ${attrs(e)} title="${esc(e.name)}"><div class="thumb">${thumb}</div><div class="label"><span class="name">${esc(e.name)}</span>${tagsHtml(e.path)}</div></div>`;
    })
    .join("")}</div>`;
}

function listViewHtml(list: Entry[], searching: boolean): string {
  const sel = new Set(tab().selection);
  const arrow = (k: SortKey) => (S.sortKey === k ? (S.sortAsc ? UI.sortUp : UI.sortDown) : "");
  const cols: [string, string][] = searching
    ? [["name", "Name"], ["", "Where"], ["modified", "Date Modified"], ["size", "Size"]]
    : [["name", "Name"], ["modified", "Date Modified"], ["size", "Size"], ["kind", "Kind"]];
  const head = cols.map(([k, l]) => `<div${k ? ` data-sort="${k}"` : ""}>${l}${k ? arrow(k as SortKey) : ""}</div>`).join("");
  const rows = list
    .map((e) => {
      const where = `<div title="${esc(P.parent(e.path) ?? "")}">${esc(P.parent(e.path) ?? "")}</div>`;
      const mod = `<div>${formatDate(e.modified)}</div>`;
      const size = `<div>${e.isDir ? "--" : formatSize(e.size)}</div>`;
      const kind = `<div>${esc(kindOf(e))}</div>`;
      return `<div class="lrow${sel.has(e.path) ? " selected" : ""}" ${attrs(e)}><div><span class="ico">${iconOf(e)}</span><span class="name">${esc(e.name)}</span>${tagsHtml(e.path)}</div>${searching ? where + mod + size : mod + size + kind}</div>`;
    })
    .join("");
  return `<div class="list${searching ? " search" : ""}"><div class="lhead">${head}</div>${rows}</div>`;
}

function previewHtml(): string {
  const sel = tab().selection;
  if (sel.length !== 1) return "";
  const e = findEntry(sel[0]);
  if (!e || e.isDir) return "";
  const thumb = IMAGE_EXTS.has(e.ext)
    ? `<img alt="" src="${esc(fileUrl(e.path))}">`
    : `<div style="width:96px;height:96px">${fileIcon(e.ext)}</div>`;
  const tags = (S.tags[e.path] ?? []).map((n) => `${tagDot(tagColor(n), 9)} ${esc(n)}`).join("&nbsp; ");
  return `<div class="preview" id="colpreview"><div class="pv-thumb">${thumb}</div><div class="pv-name">${esc(e.name)}</div><div class="pv-sub">${esc(kindOf(e))} – ${formatSize(e.size)}</div><dl><dt>Created</dt><dd>${formatDate(e.created)}</dd><dt>Modified</dt><dd>${formatDate(e.modified)}</dd>${tags ? `<dt>Tags</dt><dd>${tags}</dd>` : ""}</dl></div>`;
}

function columnsHtml(): string {
  const sel = new Set(tab().selection);
  const last = S.columns.length - 1;
  const cols = S.columns
    .map((c, i) => {
      const next = S.columns[i + 1]?.path;
      const rows = sortList(c.entries)
        .map((e) => {
          const cls = `${i === last && sel.has(e.path) ? " selected" : ""}${next && P.samePath(next, e.path) ? " pathsel" : ""}`;
          return `<div class="crow${cls}" ${attrs(e)} data-col="${i}"><span class="ico">${iconOf(e)}</span><span class="name">${esc(e.name)}</span>${tagsHtml(e.path)}${e.isDir ? `<span class="chev">${UI.chevron}</span>` : ""}</div>`;
        })
        .join("");
      return `<div class="col" data-colfolder="${esc(c.path)}">${rows}</div>`;
    })
    .join("");
  return `<div class="cols">${cols}${previewHtml()}</div>`;
}

function scopebarHtml(): string {
  const s = S.search!;
  const dir = curDir();
  const n = s.results ? `${s.results.length}${s.results.length >= 500 ? "+" : ""} result${s.results.length === 1 ? "" : "s"}` : "";
  return `<div class="scopebar"><span>Search:</span>${
    dir ? `<button data-scope="folder" class="${s.scope === "folder" ? "active" : ""}">“${esc(placeName(dir))}”</button>` : ""
  }<button data-scope="home" class="${s.scope === "home" ? "active" : ""}">Home</button><span class="count">${n}</span></div>`;
}

function renderContent(navigated = false) {
  const c = $("#content");
  const colTops = [...c.querySelectorAll<HTMLElement>(".col")].map((x) => x.scrollTop);
  const prevTop = c.scrollTop;
  const prevLeft = c.scrollLeft;
  const v = effView();
  c.classList.toggle("is-cols", v === "column" && !S.search);
  let html = "";
  if (S.search) {
    html = scopebarHtml();
    const r = S.search.results;
    if (r === null) html += `<div class="empty">Searching…</div>`;
    else if (!r.length) html += `<div class="empty">No results for “${esc(S.search.query)}”</div>`;
    else html += listViewHtml(visible(), true);
  } else if (v === "column") {
    html = columnsHtml();
  } else {
    const list = visible();
    html = !list.length
      ? `<div class="empty">${isTagLoc(loc()) ? "No items have this tag yet" : "This folder is empty"}</div>`
      : v === "icon" ? iconViewHtml(list) : listViewHtml(list, false);
  }
  c.innerHTML = html;
  if (navigated) {
    if (v === "column" && !S.search) c.scrollLeft = c.scrollWidth;
    else c.scrollTop = 0;
    if (v === "column") c.querySelector<HTMLElement>(".col:last-of-type, .col")?.scrollTo?.(0, 0);
  } else {
    c.scrollTop = prevTop;
    c.scrollLeft = prevLeft;
    c.querySelectorAll<HTMLElement>(".col").forEach((el, i) => (el.scrollTop = colTops[i] ?? 0));
  }
}

function renderSidebar() {
  const l = loc();
  const item = (p: Place) =>
    `<div class="sb-item${P.samePath(p.path, l) ? " active" : ""}" data-go="${esc(p.path)}" data-drop="${esc(p.path)}">${UI[p.kind] ?? UI.folder}<span class="lbl">${esc(p.name)}</span></div>`;
  $("#sidebar").innerHTML =
    `<div class="sb-section">Favorites</div>${S.places.favorites.map(item).join("")}` +
    (S.places.drives.length ? `<div class="sb-section">Locations</div>${S.places.drives.map(item).join("")}` : "") +
    `<div class="sb-section">Tags</div>${TAGS.map(
      (t) => `<div class="sb-item${l === TAG_PREFIX + t.name ? " active" : ""}" data-go="${TAG_PREFIX + t.name}">${tagDot(t.color, 12)}<span class="lbl">${t.name}</span></div>`,
    ).join("")}`;
}

function buildToolbar() {
  $("#toolbar").innerHTML = `
    <button class="tb-btn" id="b-back" title="Back (Alt+←)">${UI.back}</button>
    <button class="tb-btn" id="b-fwd" title="Forward (Alt+→)">${UI.forward}</button>
    <button class="tb-btn" id="b-up" title="Enclosing folder (Alt+↑)">${UI.up}</button>
    <div class="tb-title" id="tb-title"></div>
    <div class="seg">
      <button class="tb-btn" data-view="icon" title="As Icons (Ctrl+1)">${UI.viewIcon}</button>
      <button class="tb-btn" data-view="list" title="As List (Ctrl+2)">${UI.viewList}</button>
      <button class="tb-btn" data-view="column" title="As Columns (Ctrl+3)">${UI.viewColumn}</button>
    </div>
    <button class="tb-btn" id="b-new" title="New folder (Ctrl+Shift+N)">${UI.newfolder}</button>
    <button class="tb-btn" id="b-hidden" title="Show hidden files (Ctrl+Shift+.)">${UI.eye}</button>
    <label class="search">${UI.search}<input id="search" placeholder="Search" spellcheck="false" autocomplete="off"></label>`;
}

function updateToolbar() {
  const t = tab();
  const l = loc();
  $<HTMLButtonElement>("#b-back").disabled = t.idx <= 0;
  $<HTMLButtonElement>("#b-fwd").disabled = t.idx >= t.history.length - 1;
  const d = curDir();
  $<HTMLButtonElement>("#b-up").disabled = !d || P.isRoot(d);
  $<HTMLButtonElement>("#b-new").disabled = !d;
  $("#b-hidden").classList.toggle("on", S.showHidden);
  document.querySelectorAll<HTMLElement>("[data-view]").forEach((b) => b.classList.toggle("on", b.dataset.view === t.view));
  const title = isTagLoc(l) ? `Tag: ${l.slice(TAG_PREFIX.length)}` : placeName(l);
  $("#tb-title").textContent = title;
  document.title = title;
  if (inTauri) {
    import("@tauri-apps/api/window").then((m) => m.getCurrentWindow().setTitle(title)).catch(() => {});
  }
}

function renderTabs() {
  const bar = $("#tabbar");
  bar.hidden = S.tabs.length < 2;
  if (bar.hidden) return;
  bar.innerHTML =
    S.tabs
      .map((t, i) => {
        const l = t.history[t.idx];
        const name = isTagLoc(l) ? `Tag: ${l.slice(TAG_PREFIX.length)}` : placeName(l);
        return `<div class="tab${i === S.active ? " active" : ""}" data-tab="${i}" title="${esc(l)}"><span>${esc(name)}</span><button class="x" data-close-tab="${i}">${UI.close}</button></div>`;
      })
      .join("") + `<button class="tab-add" data-newtab title="New tab (Ctrl+T)">${UI.plus}</button>`;
}

function renderPathbar() {
  const l = loc();
  const bar = $("#pathbar");
  if (isTagLoc(l)) {
    bar.innerHTML = `<div class="crumb">${tagDot(tagColor(l.slice(TAG_PREFIX.length)), 11)}${esc(l.slice(TAG_PREFIX.length))}</div>`;
    return;
  }
  bar.innerHTML = P.ancestors(l)
    .map(
      (p, i) =>
        `${i ? `<span class="crumb-sep">${UI.chevron}</span>` : ""}<div class="crumb" data-go="${esc(p)}" data-drop="${esc(p)}"><span class="ico">${i === 0 ? driveIcon() : folderIcon()}</span>${esc(placeName(p))}</div>`,
    )
    .join("");
  bar.scrollLeft = bar.scrollWidth;
}

function renderStatus() {
  const sel = tab().selection;
  let txt: string;
  if (S.search) {
    txt = S.search.results ? `${S.search.results.length} result${S.search.results.length === 1 ? "" : "s"}` : "Searching…";
  } else {
    const n = S.entries.length;
    if (sel.length) {
      const bytes = sel.reduce((a, p) => a + (findEntry(p)?.isDir ? 0 : findEntry(p)?.size ?? 0), 0);
      txt = `${sel.length} of ${n} selected${bytes ? `, ${formatSize(bytes)}` : ""}`;
    } else txt = `${n} item${n === 1 ? "" : "s"}`;
  }
  $("#statusbar").textContent = txt;
}

function renderAll(navigated = false) {
  renderSidebar();
  updateToolbar();
  renderTabs();
  renderContent(navigated);
  renderPathbar();
  renderStatus();
}

/** Cheap update after the selection changed (no full re-render, keeps scroll + hover). */
function updateSelectionUI() {
  const sel = new Set(tab().selection);
  const lastCol = String(S.columns.length - 1);
  $("#content").querySelectorAll<HTMLElement>("[data-path]").forEach((el) => {
    const inCol = el.classList.contains("crow");
    el.classList.toggle("selected", sel.has(el.dataset.path!) && (!inCol || el.dataset.col === lastCol));
  });
  if (effView() === "column") {
    const html = previewHtml();
    const old = document.getElementById("colpreview");
    if (html) {
      if (old) old.outerHTML = html;
      else $("#content .cols")?.insertAdjacentHTML("beforeend", html);
    } else old?.remove();
  }
  renderStatus();
  if (isQuickLookOpen()) {
    const e = tab().selection.length ? findEntry(tab().selection[tab().selection.length - 1]) : undefined;
    if (e) showQuickLook(e);
  }
}

// =============================================================================
// Selection
// =============================================================================

function setSelection(paths: string[], anchor?: string | null, focus?: string | null) {
  const t = tab();
  t.selection = paths;
  t.anchor = anchor === undefined ? paths[0] ?? null : anchor;
  t.focus = focus === undefined ? paths[paths.length - 1] ?? null : focus;
  updateSelectionUI();
}

function clickSelect(path: string, e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) {
  const t = tab();
  const order = visible().map((x) => x.path);
  if (e.shiftKey && t.anchor && order.includes(t.anchor)) {
    const a = order.indexOf(t.anchor);
    const b = order.indexOf(path);
    t.selection = order.slice(Math.min(a, b), Math.max(a, b) + 1);
    t.focus = path;
    updateSelectionUI();
  } else if (e.ctrlKey || e.metaKey) {
    const has = t.selection.includes(path);
    setSelection(has ? t.selection.filter((p) => p !== path) : [...t.selection, path], path, path);
  } else {
    setSelection([path], path, path);
  }
}

/** What keyboard actions (Enter / Delete / F2 ...) act on. */
function targets(): string[] {
  const sel = tab().selection;
  if (sel.length) return sel;
  const d = curDir();
  if (effView() === "column" && d && !P.isRoot(d)) return [d]; // the highlighted folder in the parent column
  return [];
}

function scrollToPath(p: string) {
  for (const el of $("#content").querySelectorAll<HTMLElement>("[data-path]")) {
    if (el.dataset.path === p) { el.scrollIntoView({ block: "nearest", inline: "nearest" }); return; }
  }
}

function spatialIndex(idx: number, key: string): number {
  const items = [...$("#content").querySelectorAll<HTMLElement>(".item")];
  if (key === "ArrowRight") return Math.min(items.length - 1, idx + 1);
  if (key === "ArrowLeft") return Math.max(0, idx - 1);
  const rects = items.map((i) => i.getBoundingClientRect());
  const cur = rects[idx];
  const down = key === "ArrowDown";
  const cand = rects.map((r, i) => ({ r, i })).filter(({ r }) => (down ? r.top > cur.top + 5 : r.top < cur.top - 5));
  if (!cand.length) return idx;
  const rowTop = down ? Math.min(...cand.map((c) => c.r.top)) : Math.max(...cand.map((c) => c.r.top));
  const row = cand.filter((c) => Math.abs(c.r.top - rowTop) < 5);
  const cx = cur.left + cur.width / 2;
  const dist = (c: { r: DOMRect }) => Math.abs(c.r.left + c.r.width / 2 - cx);
  return row.reduce((best, c) => (dist(c) < dist(best) ? c : best)).i;
}

function moveSelection(key: string, shift: boolean) {
  const list = visible();
  if (!list.length) return;
  const t = tab();
  const view = effView();
  const idx = t.focus ? list.findIndex((e) => e.path === t.focus) : -1;
  let ni: number;
  if (idx < 0) ni = key === "ArrowUp" || key === "ArrowLeft" ? list.length - 1 : 0;
  else if (view === "icon") ni = spatialIndex(idx, key);
  else ni = key === "ArrowDown" ? idx + 1 : key === "ArrowUp" ? idx - 1 : idx;
  ni = Math.max(0, Math.min(list.length - 1, ni));
  const p = list[ni].path;
  if (shift && t.anchor) clickSelect(p, { shiftKey: true, ctrlKey: false, metaKey: false });
  else setSelection([p], p, p);
  scrollToPath(p);
}

// ---- column-view keyboard navigation (Finder-style) ----
function columnFocus(): { folder: string; list: Entry[]; current: string | null } {
  const t = tab();
  const l = loc();
  if (t.selection.length) return { folder: l, list: sortList(S.entries), current: t.focus ?? t.selection[0] };
  const p = P.parent(l);
  if (p && S.columns.length >= 2) return { folder: p, list: sortList(S.columns[S.columns.length - 2].entries), current: l };
  return { folder: l, list: sortList(S.entries), current: null };
}

async function columnKey(key: string) {
  const f = columnFocus();
  const t = tab();
  if (key === "ArrowDown" || key === "ArrowUp") {
    const idx = f.current ? f.list.findIndex((e) => P.samePath(e.path, f.current!)) : -1;
    const ni = key === "ArrowDown" ? Math.min(f.list.length - 1, idx + 1) : Math.max(0, idx < 0 ? 0 : idx - 1);
    const target = f.list[ni];
    if (!target) return;
    if (target.isDir) await go(target.path, { mode: "replace" });
    else await go(f.folder, { mode: "replace", select: [target.path] });
  } else if (key === "ArrowRight") {
    if (t.selection.length) return;
    const first = sortList(S.entries)[0];
    if (!first) return;
    if (first.isDir) await go(first.path, { mode: "replace" });
    else await go(loc(), { mode: "replace", select: [first.path] });
  } else if (key === "ArrowLeft") {
    if (t.selection.length) { setSelection([]); return; }
    const p = P.parent(loc());
    if (p) await go(p, { mode: "replace" });
  }
}

// =============================================================================
// Actions
// =============================================================================

let toastTimer = 0;
function toast(msg: string, error = false) {
  const el = $("#toast");
  el.textContent = msg;
  el.className = error ? "err" : "";
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (el.hidden = true), error ? 5000 : 2500);
}
const fail = (e: unknown) => toast(String(e), true);

async function openPaths(paths: string[]) {
  if (!paths.length) return;
  const ents = paths.map(findEntry);
  const firstDir = ents.find((e) => e?.isDir);
  if (paths.length === 1 && firstDir) return go(firstDir.path);
  for (const e of ents) {
    if (!e || e.isDir) continue;
    try { await api.open(e.path); } catch (err) { fail(err); }
  }
  if (firstDir && ents.every((e) => e?.isDir)) go(firstDir.path);
}

async function trashPaths(paths: string[]) {
  if (!paths.length) return;
  try {
    await api.trash(paths);
    if (S.clip) S.clip.paths = S.clip.paths.filter((p) => !paths.includes(p));
  } catch (e) { fail(e); }
  await reload([]);
}

function copyToClip(paths: string[], cut: boolean) {
  if (!paths.length) return;
  S.clip = { paths: [...paths], cut };
  toast(`${paths.length} item${paths.length === 1 ? "" : "s"} ${cut ? "cut" : "copied"}`);
}

async function paste(dest?: string) {
  const to = dest ?? curDir();
  if (!S.clip || !to) return;
  const { paths, cut } = S.clip;
  try {
    const res = cut ? await api.move(paths, to) : await api.copy(paths, to);
    if (cut) S.clip = null;
    await reload(P.samePath(to, loc()) ? res : undefined);
  } catch (e) { fail(e); }
}

async function newFolder() {
  const d = curDir();
  if (!d) return;
  try {
    const p = await api.createFolder(d);
    await reload([p]);
    scrollToPath(p);
    startRename(p);
  } catch (e) { fail(e); }
}

function startRename(path: string) {
  const el = [...$("#content").querySelectorAll<HTMLElement>("[data-path]")].find((x) => x.dataset.path === path);
  const nameEl = el?.querySelector<HTMLElement>(".name");
  const entry = findEntry(path);
  if (!el || !nameEl || !entry) return;
  const input = document.createElement("input");
  input.className = "rename";
  input.value = entry.name;
  input.spellcheck = false;
  nameEl.textContent = "";
  nameEl.classList.add("editing");
  nameEl.appendChild(input);
  input.focus();
  const dot = entry.name.lastIndexOf(".");
  input.setSelectionRange(0, entry.isDir || dot <= 0 ? entry.name.length : dot);
  let done = false;
  const finish = async (commitIt: boolean) => {
    if (done) return;
    done = true;
    const v = input.value.trim();
    if (commitIt && v && v !== entry.name) {
      try {
        const np = await api.rename(path, v);
        await reload([np]);
        scrollToPath(np);
      } catch (e) {
        fail(e);
        renderContent();
      }
    } else renderContent();
    $("#content").focus({ preventScroll: true });
  };
  input.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") { e.preventDefault(); finish(true); }
    else if (e.key === "Escape") { e.preventDefault(); finish(false); }
  });
  input.addEventListener("blur", () => finish(true));
  for (const ev of ["click", "dblclick", "mousedown", "contextmenu"]) input.addEventListener(ev, (e) => e.stopPropagation());
}

async function toggleTag(paths: string[], tag: string) {
  const all = paths.every((p) => (S.tags[p] ?? []).includes(tag));
  try {
    for (const p of paths) {
      const cur = S.tags[p] ?? [];
      const next = all ? cur.filter((x) => x !== tag) : cur.includes(tag) ? cur : [...cur, tag];
      await api.setTags(p, next);
      if (next.length) S.tags[p] = next;
      else delete S.tags[p];
    }
  } catch (e) { fail(e); }
  if (isTagLoc(loc())) await reload();
  else renderContent();
}

function setView(v: ViewMode) {
  const t = tab();
  const needsFetch = (t.view === "column") !== (v === "column");
  t.view = v;
  S.defaultView = v;
  saveSettings();
  if (needsFetch) reload();
  else renderAll();
}

function setSort(k: SortKey) {
  if (S.sortKey === k) S.sortAsc = !S.sortAsc;
  else { S.sortKey = k; S.sortAsc = true; }
  saveSettings();
  renderContent();
}

function toggleHidden() {
  S.showHidden = !S.showHidden;
  saveSettings();
  reload();
}

// ---- tabs ----
async function newTab() {
  const t = tab();
  S.tabs.push({ history: [loc()], idx: 0, view: S.defaultView, selection: [], anchor: null, focus: null });
  S.active = S.tabs.length - 1;
  void t;
  clearSearchUi();
  await reload([]);
}
async function closeTab(i: number) {
  if (S.tabs.length === 1) return;
  S.tabs.splice(i, 1);
  S.active = Math.min(i < S.active ? S.active - 1 : S.active, S.tabs.length - 1);
  clearSearchUi();
  await reload();
}
async function switchTab(i: number) {
  if (i === S.active || !S.tabs[i]) return;
  S.active = i;
  clearSearchUi();
  await reload();
}

// =============================================================================
// Context menus
// =============================================================================

function commonTags(paths: string[]): string[] {
  return TAGS.map((t) => t.name).filter((n) => paths.every((p) => (S.tags[p] ?? []).includes(n)));
}

function itemMenu(paths: string[]): MenuItem[] {
  const single = paths.length === 1;
  const ent = single ? findEntry(paths[0]) : undefined;
  const dirSingle = !!ent?.isDir;
  return [
    { label: "Open", hint: "Enter", action: () => openPaths(paths) },
    { label: "Quick Look", hint: "Space", disabled: !ent, action: () => ent && showQuickLook(ent) },
    { separator: true },
    { label: "Cut", hint: "Ctrl+X", action: () => copyToClip(paths, true) },
    { label: "Copy", hint: "Ctrl+C", action: () => copyToClip(paths, false) },
    {
      label: dirSingle ? `Paste into “${ent!.name}”` : "Paste",
      hint: "Ctrl+V",
      disabled: !S.clip || !(dirSingle || curDir()),
      action: () => paste(dirSingle ? ent!.path : undefined),
    },
    { separator: true },
    { label: "Rename", hint: "F2", disabled: !single, action: () => setTimeout(() => startRename(paths[0]), 40) },
    { label: "Move to Recycle Bin", hint: "Del", action: () => trashPaths(paths) },
    { separator: true },
    { label: "Show in File Explorer", disabled: !single, action: () => api.reveal(paths[0]).catch(fail) },
    { separator: true },
    { tagRow: { active: commonTags(paths), onToggle: (t) => toggleTag(paths, t) } },
  ];
}

function backgroundMenu(): MenuItem[] {
  const d = curDir();
  const v = tab().view;
  const sortItem = (k: SortKey, label: string): MenuItem => ({ label, checked: S.sortKey === k, action: () => setSort(k) });
  return [
    { label: "New Folder", hint: "Ctrl+Shift+N", disabled: !d, action: newFolder },
    { label: "Paste", hint: "Ctrl+V", disabled: !S.clip || !d, action: () => paste() },
    { separator: true },
    { label: "As Icons", hint: "Ctrl+1", checked: v === "icon", action: () => setView("icon") },
    { label: "As List", hint: "Ctrl+2", checked: v === "list", action: () => setView("list") },
    { label: "As Columns", hint: "Ctrl+3", checked: v === "column", action: () => setView("column") },
    { separator: true },
    sortItem("name", "Sort by Name"),
    sortItem("modified", "Sort by Date Modified"),
    sortItem("size", "Sort by Size"),
    sortItem("kind", "Sort by Kind"),
    { separator: true },
    { label: "Show Hidden Files", hint: "Ctrl+Shift+.", checked: S.showHidden, action: toggleHidden },
    { label: "Refresh", hint: "F5", action: () => reload() },
  ];
}

// =============================================================================
// Events: mouse
// =============================================================================

const content = $("#content");
let renameTimer = 0;
const rowOf = (t: EventTarget | null) => (t as HTMLElement).closest<HTMLElement>("[data-path]");

content.addEventListener("click", (e) => {
  const target = e.target as HTMLElement;
  if (target.tagName === "INPUT") return;
  clearTimeout(renameTimer);
  const sortEl = target.closest<HTMLElement>("[data-sort]");
  if (sortEl) return setSort(sortEl.dataset.sort as SortKey);
  const scopeEl = target.closest<HTMLElement>("[data-scope]");
  if (scopeEl && S.search) {
    S.search.scope = scopeEl.dataset.scope as "folder" | "home";
    return void runSearch();
  }
  const row = rowOf(target);
  if (!row) {
    if (!target.closest(".preview, .scopebar, .lhead")) setSelection([]);
    return;
  }
  const path = row.dataset.path!;
  if (effView() === "column") {
    const ci = Number(row.dataset.col);
    const ent = findEntry(path);
    if (!ent) return;
    if (ent.isDir) go(path);
    else if (ci === S.columns.length - 1) setSelection([path]);
    else go(S.columns[ci].path, { select: [path] });
    return;
  }
  const t = tab();
  const wasOnlySelected = t.selection.length === 1 && t.selection[0] === path;
  clickSelect(path, e);
  if (wasOnlySelected && !e.shiftKey && !e.ctrlKey && !e.metaKey && target.closest(".name") && e.detail === 1) {
    renameTimer = window.setTimeout(() => startRename(path), 650); // slow double-click to rename
  }
});

content.addEventListener("dblclick", (e) => {
  if ((e.target as HTMLElement).tagName === "INPUT") return;
  clearTimeout(renameTimer);
  const row = rowOf(e.target);
  if (row) openPaths([row.dataset.path!]);
});

content.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  if ((e.target as HTMLElement).tagName === "INPUT") return;
  const row = rowOf(e.target);
  if (!row) {
    if (!S.search) showMenu(e.clientX, e.clientY, backgroundMenu());
    return;
  }
  const p = row.dataset.path!;
  const t = tab();
  const lastCol = row.dataset.col === undefined || Number(row.dataset.col) === S.columns.length - 1;
  if (!t.selection.includes(p) && lastCol && !(effView() === "column" && findEntry(p)?.isDir)) setSelection([p]);
  showMenu(e.clientX, e.clientY, itemMenu(t.selection.includes(p) ? [...t.selection] : [p]));
});

// sidebar, path bar, tabs (delegated)
document.addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  const goEl = t.closest<HTMLElement>("#sidebar [data-go], #pathbar [data-go]");
  if (goEl) return void go(goEl.dataset.go!);
  const closeEl = t.closest<HTMLElement>("[data-close-tab]");
  if (closeEl) return void closeTab(Number(closeEl.dataset.closeTab));
  const tabEl = t.closest<HTMLElement>("[data-tab]");
  if (tabEl) return void switchTab(Number(tabEl.dataset.tab));
  if (t.closest("[data-newtab]")) return void newTab();
  const viewEl = t.closest<HTMLElement>("[data-view]");
  if (viewEl) return setView(viewEl.dataset.view as ViewMode);
  if (t.closest("#b-back")) return void back();
  if (t.closest("#b-fwd")) return void forward();
  if (t.closest("#b-up")) return goUp();
  if (t.closest("#b-new")) return void newFolder();
  if (t.closest("#b-hidden")) return toggleHidden();
});
document.addEventListener("auxclick", (e) => {
  const tabEl = (e.target as HTMLElement).closest<HTMLElement>("[data-tab]");
  if (tabEl && e.button === 1) closeTab(Number(tabEl.dataset.tab));
});
// Mouse back/forward buttons.
document.addEventListener("mouseup", (e) => {
  if (e.button === 3) back();
  else if (e.button === 4) forward();
});

// =============================================================================
// Drag & drop (move by default, Ctrl/Alt = copy)
// =============================================================================

let dragPaths: string[] = [];
let hoverEl: HTMLElement | null = null;
const clearHover = () => { hoverEl?.classList.remove("drop-hover"); hoverEl = null; };

function dropDest(t: EventTarget | null): { el: HTMLElement; path: string } | null {
  const el = (t as HTMLElement).closest<HTMLElement>("[data-drop]");
  if (el) return { el, path: el.dataset.drop! };
  const d = curDir();
  const c = (t as HTMLElement).closest<HTMLElement>("#content");
  return d && c ? { el: c, path: d } : null;
}
const validDrop = (dest: string, paths: string[] = dragPaths) =>
  paths.length > 0 &&
  !paths.some((p) => P.isInside(dest, p)) && // not onto itself or into its own subfolder
  !paths.every((p) => P.samePath(P.parent(p) ?? "", dest));

document.addEventListener("dragstart", (e) => {
  const row = rowOf(e.target);
  if (!row || !e.dataTransfer) return;
  const p = row.dataset.path!;
  const t = tab();
  if (!t.selection.includes(p)) {
    if (row.dataset.col === undefined || Number(row.dataset.col) === S.columns.length - 1) setSelection([p]);
  }
  dragPaths = t.selection.includes(p) ? [...t.selection] : [p];
  e.dataTransfer.setData("text/plain", dragPaths.join("\n"));
  e.dataTransfer.effectAllowed = "copyMove";
});
document.addEventListener("dragover", (e) => {
  if (!dragPaths.length) return;
  const d = dropDest(e.target);
  if (!d || !validDrop(d.path)) { clearHover(); return; }
  e.preventDefault();
  e.dataTransfer!.dropEffect = e.ctrlKey || e.altKey ? "copy" : "move";
  if (hoverEl !== d.el) {
    clearHover();
    if (d.el.id !== "content") { d.el.classList.add("drop-hover"); hoverEl = d.el; }
  }
});
document.addEventListener("drop", async (e) => {
  if (!dragPaths.length) return;
  const d = dropDest(e.target);
  const paths = dragPaths;
  dragPaths = [];
  clearHover();
  if (!d || !validDrop(d.path, paths)) return;
  e.preventDefault();
  try {
    const copy = e.ctrlKey || e.altKey;
    const res = copy ? await api.copy(paths, d.path) : await api.move(paths, d.path);
    await reload(P.samePath(d.path, loc()) ? res : undefined);
  } catch (err) { fail(err); }
});
document.addEventListener("dragend", () => { dragPaths = []; clearHover(); });

// =============================================================================
// Events: keyboard
// =============================================================================

let typeBuf = "";
let typeTimer = 0;

document.addEventListener("keydown", (e) => {
  const el = e.target as HTMLElement;
  const inField = el.tagName === "INPUT" || el.tagName === "TEXTAREA";
  const ctrl = e.ctrlKey || e.metaKey;

  if (e.key === "Escape") {
    if (isMenuOpen()) return hideMenu();
    if (isQuickLookOpen()) return closeQuickLook();
    if (S.search || (inField && el.id === "search")) {
      clearSearchUi();
      renderAll(false);
      content.focus();
    }
    return;
  }
  if (ctrl && e.key.toLowerCase() === "f") { e.preventDefault(); $<HTMLInputElement>("#search").focus(); return; }
  if (inField) return;

  // Quick Look: Space toggles, arrows move through files while it is open.
  if (e.key === " " && !ctrl) {
    e.preventDefault();
    if (isQuickLookOpen()) return closeQuickLook();
    const p = targets()[0];
    const ent = p && findEntry(p);
    if (ent) showQuickLook(ent);
    return;
  }

  if (e.altKey) {
    if (e.key === "ArrowLeft") { e.preventDefault(); return void back(); }
    if (e.key === "ArrowRight") { e.preventDefault(); return void forward(); }
    if (e.key === "ArrowUp") { e.preventDefault(); return goUp(); }
  }

  if (ctrl) {
    const k = e.key.toLowerCase();
    if (k === "c") { e.preventDefault(); return copyToClip(targets(), false); }
    if (k === "x") { e.preventDefault(); return copyToClip(targets(), true); }
    if (k === "v") { e.preventDefault(); return void paste(); }
    if (k === "a") { e.preventDefault(); const all = visible().map((x) => x.path); return setSelection(all, all[0], all[all.length - 1]); }
    if (k === "n" && e.shiftKey) { e.preventDefault(); return void newFolder(); }
    if (k === "t") { e.preventDefault(); return void newTab(); }
    if (k === "w") { e.preventDefault(); return void closeTab(S.active); }
    if (k === "r") { e.preventDefault(); return void reload(); }
    if (k === "1") { e.preventDefault(); return setView("icon"); }
    if (k === "2") { e.preventDefault(); return setView("list"); }
    if (k === "3") { e.preventDefault(); return setView("column"); }
    if (e.key === "." || e.key === ">") { e.preventDefault(); return toggleHidden(); }
    if (e.key === "Tab") {
      e.preventDefault();
      const n = S.tabs.length;
      return void switchTab((S.active + (e.shiftKey ? n - 1 : 1)) % n);
    }
    return;
  }

  switch (e.key) {
    case "F5": e.preventDefault(); return void reload();
    case "F2": { e.preventDefault(); const p = targets(); if (p.length === 1) startRename(p[0]); return; }
    case "Enter": e.preventDefault(); return void openPaths(targets());
    case "Delete": e.preventDefault(); return void trashPaths(targets());
    case "Backspace": e.preventDefault(); return void back();
    case "ArrowDown": case "ArrowUp": case "ArrowLeft": case "ArrowRight":
      e.preventDefault();
      if (effView() === "column") return void columnKey(e.key);
      return moveSelection(e.key, e.shiftKey);
  }

  // Type-to-select: jump to the first item that starts with what was typed.
  if (e.key.length === 1 && !e.altKey) {
    typeBuf += e.key.toLowerCase();
    clearTimeout(typeTimer);
    typeTimer = window.setTimeout(() => (typeBuf = ""), 800);
    const hit = visible().find((x) => x.name.toLowerCase().startsWith(typeBuf));
    if (hit) { setSelection([hit.path]); scrollToPath(hit.path); }
  }
});

// Search box
document.addEventListener("input", (e) => {
  if ((e.target as HTMLElement).id !== "search") return;
  clearTimeout(searchTimer);
  searchTimer = window.setTimeout(runSearch, 250);
});

// Pick up changes made outside the app (like Explorer's auto-refresh).
let lastFocusReload = 0;
window.addEventListener("focus", () => {
  if (document.querySelector("input.rename") || isQuickLookOpen() || isMenuOpen() || !S.tabs.length) return;
  if (Date.now() - lastFocusReload < 1500) return;
  lastFocusReload = Date.now();
  reload();
});

// =============================================================================
// Boot
// =============================================================================

async function init() {
  buildToolbar();
  try {
    S.places = await api.places();
  } catch (e) {
    fail(e);
  }
  const start = S.places.favorites[0]?.path ?? S.places.drives[0]?.path ?? "/";
  S.tabs = [{ history: [start], idx: 0, view: S.defaultView, selection: [], anchor: null, focus: null }];
  S.active = 0;
  await reload();
  content.focus();
}
init();
