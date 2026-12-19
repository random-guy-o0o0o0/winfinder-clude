import { esc } from "./format";
import { TAGS } from "./types";

export interface MenuItem {
  label?: string;
  hint?: string;
  checked?: boolean;
  disabled?: boolean;
  separator?: boolean;
  action?: () => void;
  /** Renders the Finder-style row of colour dots. */
  tagRow?: { active: string[]; onToggle: (tag: string) => void };
}

const el = () => document.getElementById("ctx") as HTMLDivElement;
let handlers: (() => void)[] = [];

export function hideMenu(): void {
  el().hidden = true;
  handlers = [];
}

export function isMenuOpen(): boolean {
  return !el().hidden;
}

export function showMenu(x: number, y: number, items: MenuItem[]): void {
  const menu = el();
  handlers = [];
  menu.innerHTML = items
    .map((it) => {
      if (it.separator) return `<div class="sep"></div>`;
      if (it.tagRow) {
        const row = TAGS.map((t) => {
          const on = it.tagRow!.active.includes(t.name);
          handlers.push(() => it.tagRow!.onToggle(t.name));
          return `<button class="tg" data-h="${handlers.length - 1}" title="${t.name}" style="background:${t.color}">${on ? "✓" : ""}</button>`;
        }).join("");
        return `<div class="tl">Tags</div><div class="tagrow">${row}</div>`;
      }
      handlers.push(() => it.action?.());
      const idx = handlers.length - 1;
      return `<div class="mi${it.disabled ? " dis" : ""}" ${it.disabled ? "" : `data-h="${idx}"`}>${
        it.checked ? `<span class="check">✓</span>` : ""
      }<span>${esc(it.label ?? "")}</span>${it.hint ? `<span class="hint">${esc(it.hint)}</span>` : ""}</div>`;
    })
    .join("");
  menu.hidden = false;
  // Keep the menu inside the window.
  const { offsetWidth: w, offsetHeight: h } = menu;
  menu.style.left = `${Math.max(4, Math.min(x, window.innerWidth - w - 4))}px`;
  menu.style.top = `${Math.max(4, Math.min(y, window.innerHeight - h - 4))}px`;
}

document.addEventListener("mousedown", (e) => {
  if (!isMenuOpen()) return;
  const t = (e.target as HTMLElement).closest<HTMLElement>("#ctx [data-h]");
  if (!t) {
    if (!(e.target as HTMLElement).closest("#ctx")) hideMenu();
    return;
  }
  e.preventDefault();
  const fn = handlers[Number(t.dataset.h)];
  hideMenu();
  fn?.();
});

window.addEventListener("blur", hideMenu);
document.addEventListener("wheel", () => isMenuOpen() && hideMenu(), { passive: true });
