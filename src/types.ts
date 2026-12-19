export interface Entry {
  name: string;
  path: string;
  isDir: boolean;
  isSymlink: boolean;
  size: number;
  modified: number | null;
  created: number | null;
  hidden: boolean;
  ext: string;
}

export interface Place {
  name: string;
  path: string;
  kind: string;
}

export interface Places {
  favorites: Place[];
  drives: Place[];
}

export type ViewMode = "icon" | "list" | "column";
export type SortKey = "name" | "modified" | "size" | "kind";

export const TAGS: { name: string; color: string }[] = [
  { name: "Red", color: "#ff5f57" },
  { name: "Orange", color: "#ff9f0a" },
  { name: "Yellow", color: "#ffd60a" },
  { name: "Green", color: "#30d158" },
  { name: "Blue", color: "#0a84ff" },
  { name: "Purple", color: "#bf5af2" },
  { name: "Gray", color: "#8e8e93" },
];

export const TAG_PREFIX = "tag://";
