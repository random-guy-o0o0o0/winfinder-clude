// Path helpers that work for both Windows ("C:\Users\me") and POSIX ("/home/me") paths,
// so the UI never needs Node's `path` module.

export const isWinPath = (p: string): boolean => /^[A-Za-z]:/.test(p) || p.includes("\\");
const sep = (p: string): string => (isWinPath(p) ? "\\" : "/");

function trimTrailing(p: string): string {
  if (p === "/" || /^[A-Za-z]:[\\/]?$/.test(p)) return p;
  return p.replace(/[\\/]+$/, "");
}

/** "C:\" and "/" are roots. */
export function isRoot(p: string): boolean {
  return p === "/" || /^[A-Za-z]:[\\/]?$/.test(p);
}

export function parent(p: string): string | null {
  p = trimTrailing(p);
  if (isRoot(p)) return null;
  const i = Math.max(p.lastIndexOf("\\"), p.lastIndexOf("/"));
  if (i < 0) return null;
  const up = p.slice(0, i);
  if (/^[A-Za-z]:$/.test(up)) return up + "\\";
  return up === "" ? "/" : up;
}

export function baseName(p: string): string {
  p = trimTrailing(p);
  if (isRoot(p)) return p;
  return p.slice(Math.max(p.lastIndexOf("\\"), p.lastIndexOf("/")) + 1);
}

export function join(dir: string, name: string): string {
  const s = sep(dir);
  return dir.endsWith("\\") || dir.endsWith("/") ? dir + name : dir + s + name;
}

/** Root → p, each as a full path: "C:\a\b" → ["C:\", "C:\a", "C:\a\b"]. */
export function ancestors(p: string): string[] {
  const out: string[] = [];
  let cur: string | null = trimTrailing(p);
  while (cur) {
    out.unshift(cur);
    cur = parent(cur);
  }
  return out;
}

export function samePath(a: string, b: string): boolean {
  const n = (x: string) => trimTrailing(x).replace(/\//g, "\\").toLowerCase();
  return isWinPath(a) || isWinPath(b) ? n(a) === n(b) : trimTrailing(a) === trimTrailing(b);
}

/** True if `child` is `dir` itself or lives somewhere inside it. */
export function isInside(child: string, dir: string): boolean {
  const norm = (x: string) => {
    const t = trimTrailing(x);
    return isWinPath(x) ? t.replace(/\//g, "\\").toLowerCase() : t;
  };
  const c = norm(child);
  const d = norm(dir);
  if (c === d) return true;
  const s = isWinPath(dir) ? "\\" : "/";
  return c.startsWith(d.endsWith(s) ? d : d + s);
}
