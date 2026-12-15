import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

import type { Font } from "opentype.js";
// The ES build, by path. opentype.js has no exports map, so Node and tsx
// (the stdio MCP server) would load its UMD build, whose named exports Node
// can't see: `import { parse } from "opentype.js"` crashed `pnpm mcp` on
// startup. Bundlers already pick this same file from its "module" field.
import { parse as parseOpenType } from "opentype.js/dist/opentype.mjs";

import type { DesignDocument } from "@/lib/document/schema";
import { fontStylesheetUrl, getFont, nearestWeight } from "@/lib/fonts/catalog";
import { fontRequestsOf, parseFontFaces } from "@/lib/fonts/loader";
import type { FontRequest } from "@/lib/fonts/loader";
import { SITE_URL } from "@/lib/site";

const SRC_URL = /url\((?:['"]?)(?<url>[^)"']+)(?:['"]?)\)/u;
const GOOGLE_CSS_TIMEOUT_MS = 15_000;
const FONT_FETCH_TIMEOUT_MS = 15_000;
// Safari 5's UA is the one Google still answers with TTF instead of WOFF2
const TTF_USER_AGENT =
  "Mozilla/5.0 (Macintosh; U; Intel Mac OS X 10_6_8; de-at) AppleWebKit/533.21.1 (KHTML, like Gecko) Version/5.0.5 Safari/533.21.1";

export type LoadedFont = Font;

const memory = new Map<string, Promise<LoadedFont | null>>();

const catalogFontFileName = (
  fontId: string,
  weight: number,
  italic: boolean
): string => `${fontId}-${weight}${italic ? "-italic" : ""}.ttf`;

export const fontFaceKey = (
  fontId: string,
  weight: number,
  italic: boolean
): string => `${fontId}:${weight}:${italic ? "1" : "0"}`;

const moduleDir = (): string | null => {
  const dir = import.meta.dirname;
  return typeof dir === "string" ? dir : null;
};

// One copy of the bundled faces, in public/: the Docker image copies public/,
// next.config.ts traces it into the /api/mcp function on Vercel, the stdio
// server runs from the repo, and the site serves it at /catalog-fonts.
const localFontDirs = (): string[] => {
  const dirs = [path.join(process.cwd(), "public", "catalog-fonts")];
  const here = moduleDir();
  if (here) {
    dirs.push(path.resolve(here, "..", "..", "public", "catalog-fonts"));
  }
  return [...new Set(dirs)];
};

const tmpFontDir = (): string => path.join("/tmp", "orcanva-catalog-fonts");

const parseFont = (bytes: Uint8Array): LoadedFont | null => {
  try {
    const copy = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength
    );
    const font = parseOpenType(copy);
    if (!font.supported) {
      return null;
    }
    return font;
  } catch {
    return null;
  }
};

const readFontFile = async (file: string): Promise<Uint8Array | null> => {
  try {
    return new Uint8Array(await readFile(file));
  } catch {
    return null;
  }
};

const readLocalFont = async (fileName: string): Promise<Uint8Array | null> => {
  const found = await Promise.all(
    localFontDirs().map((dir) => readFontFile(path.join(dir, fileName)))
  );
  return (
    found.find((bytes) => bytes && bytes.byteLength > 0) ??
    readFontFile(path.join(tmpFontDir(), fileName))
  );
};

const cacheTmp = async (fileName: string, bytes: Uint8Array): Promise<void> => {
  try {
    const dir = tmpFontDir();
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, fileName), bytes);
  } catch {
    // /tmp is best-effort; memory still holds the parsed face
  }
};

const forgetTmp = async (fileName: string): Promise<void> => {
  try {
    await unlink(path.join(tmpFontDir(), fileName));
  } catch {
    // Missing or unwritable /tmp is fine; the next source still runs
  }
};

const usableFontBytes = (bytes: Uint8Array | null): bytes is Uint8Array =>
  Boolean(bytes && bytes.byteLength > 0 && parseFont(bytes));

const fontOrigin = (): string => {
  const vercel = process.env.VERCEL_URL?.replace(/^https?:\/\//u, "");
  if (vercel) {
    return `https://${vercel}`;
  }
  return SITE_URL;
};

const fetchBytes = async (url: string): Promise<Uint8Array | null> => {
  try {
    const response = await fetch(url, {
      headers: { "User-Agent": TTF_USER_AGENT },
      signal: AbortSignal.timeout(FONT_FETCH_TIMEOUT_MS),
    });
    if (!response.ok) {
      return null;
    }
    return new Uint8Array(await response.arrayBuffer());
  } catch {
    return null;
  }
};

const fetchFromCdn = (fileName: string): Promise<Uint8Array | null> =>
  fetchBytes(`${fontOrigin()}/catalog-fonts/${fileName}`);

const cssUrlOf = (src: string): string | null => {
  const url = SRC_URL.exec(src)?.groups?.url?.trim();
  return url && url.startsWith("https://") ? url : null;
};

const weightOf = (value: string): number | null => {
  const first = Math.trunc(Number(value));
  return Number.isFinite(first) ? first : null;
};

const fetchGoogleFace = async (
  request: FontRequest
): Promise<Uint8Array | null> => {
  const font = getFont(request.fontId);
  const weight = nearestWeight(font, request.weight);
  const italic = request.italic && font.italic;
  try {
    const response = await fetch(fontStylesheetUrl(font), {
      headers: { "User-Agent": TTF_USER_AGENT },
      signal: AbortSignal.timeout(GOOGLE_CSS_TIMEOUT_MS),
    });
    if (!response.ok) {
      return null;
    }
    const faces = parseFontFaces(await response.text()).filter((face) => {
      const faceWeight = weightOf(face.weight);
      const faceItalic = face.style.toLowerCase().includes("italic");
      return faceWeight === weight && faceItalic === italic;
    });
    const chosen = faces.at(-1);
    const url = chosen ? cssUrlOf(chosen.src) : null;
    if (!url) {
      return null;
    }
    return fetchBytes(url);
  } catch {
    return null;
  }
};

const loadFaceBytes = async (
  request: FontRequest
): Promise<Uint8Array | null> => {
  const font = getFont(request.fontId);
  const weight = nearestWeight(font, request.weight);
  const italic = request.italic && font.italic;
  const fileName = catalogFontFileName(font.id, weight, italic);
  const local = await readLocalFont(fileName);
  if (usableFontBytes(local)) {
    return local;
  }
  if (local) {
    await forgetTmp(fileName);
  }
  const fromCdn = await fetchFromCdn(fileName);
  if (usableFontBytes(fromCdn)) {
    await cacheTmp(fileName, fromCdn);
    return fromCdn;
  }
  const fromGoogle = await fetchGoogleFace({
    ...request,
    fontId: font.id,
    italic,
    weight,
  });
  if (usableFontBytes(fromGoogle)) {
    await cacheTmp(fileName, fromGoogle);
    return fromGoogle;
  }
  return null;
};

const loadFace = (request: FontRequest): Promise<LoadedFont | null> => {
  const font = getFont(request.fontId);
  const weight = nearestWeight(font, request.weight);
  const italic = request.italic && font.italic;
  const key = fontFaceKey(font.id, weight, italic);
  let pending = memory.get(key);
  if (!pending) {
    pending = (async () => {
      const bytes = await loadFaceBytes({
        ...request,
        fontId: font.id,
        italic,
        weight,
      });
      return bytes ? parseFont(bytes) : null;
    })();
    pending
      .then((fontFace) => {
        if (!fontFace) {
          memory.delete(key);
        }
        return fontFace;
      })
      .catch(() => {
        memory.delete(key);
      });
    memory.set(key, pending);
  }
  return pending;
};

export const loadDocumentFonts = async (
  document: DesignDocument
): Promise<Map<string, LoadedFont>> => {
  const requests = fontRequestsOf(document);
  const fonts = new Map<string, LoadedFont>();
  await Promise.all(
    requests.map(async (request) => {
      const font = getFont(request.fontId);
      const weight = nearestWeight(font, request.weight);
      const italic = request.italic && font.italic;
      const key = fontFaceKey(font.id, weight, italic);
      if (fonts.has(key)) {
        return;
      }
      const loaded = await loadFace(request);
      if (loaded) {
        fonts.set(key, loaded);
      }
    })
  );
  return fonts;
};
