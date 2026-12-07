// Files the app serves from public/: the graphics catalog and template
// images. Local stdio reads them from disk; the hosted MCP server fetches
// them from SITE_URL, because import.meta.dirname is gone in the Vercel
// bundle and public/ is not on the function filesystem.
import { readFile } from "node:fs/promises";
import path from "node:path";

import { SITE_URL } from "@/lib/site";

import { mcpAllowsLocalFiles } from "./context";

const repoRoot = (): string => {
  const dir = import.meta.dirname;
  return typeof dir === "string" ? path.resolve(dir, "..") : process.cwd();
};

const relativePublic = (relative: string): string =>
  relative.replace(/^\/+/u, "");

export const readPublicBytes = async (
  relative: string
): Promise<Uint8Array> => {
  const rel = relativePublic(relative);
  if (mcpAllowsLocalFiles()) {
    return new Uint8Array(await readFile(path.join(repoRoot(), "public", rel)));
  }
  const response = await fetch(`${SITE_URL}/${rel}`);
  if (!response.ok) {
    throw new Error(`Couldn't load ${rel} (${response.status})`);
  }
  return new Uint8Array(await response.arrayBuffer());
};

export const readPublicJson = async (relative: string): Promise<unknown> => {
  const rel = relativePublic(relative);
  if (mcpAllowsLocalFiles()) {
    return JSON.parse(
      await readFile(path.join(repoRoot(), "public", rel), "utf-8")
    );
  }
  const response = await fetch(`${SITE_URL}/${rel}`);
  if (!response.ok) {
    throw new Error(`Couldn't load ${rel} (${response.status})`);
  }
  return response.json();
};
