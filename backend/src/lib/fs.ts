import fs from "node:fs/promises";
import path from "node:path";

export async function readSqlFiles(directory: string) {
  const entries = await fs.readdir(directory, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".sql"))
    .map((entry) => entry.name)
    .sort((left, right) => left.localeCompare(right));
}

export async function readTextFile(filePath: string) {
  return fs.readFile(filePath, "utf8");
}

export async function countImageFiles(directory: string) {
  try {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    return entries.filter((entry) => entry.isFile() && /\.(jpg|jpeg|png)$/i.test(entry.name)).length;
  } catch {
    return 0;
  }
}

export function joinPath(...parts: string[]) {
  return path.join(...parts);
}