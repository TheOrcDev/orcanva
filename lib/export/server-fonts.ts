import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

import type { Font, Glyph, Path } from "opentype.js";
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

// The faces in public/catalog-fonts. Only these are worth asking the site's
// /catalog-fonts for; every other face goes straight to Google Fonts. A test
// keeps this list and the folder the same.
export const BUNDLED_FONT_FILES: ReadonlySet<string> = new Set([
  "anton-400.ttf",
  "bebas-neue-400.ttf",
  "inter-400.ttf",
  "inter-700.ttf",
  "jetbrains-mono-400.ttf",
  "oswald-400.ttf",
  "roboto-400.ttf",
  "roboto-700.ttf",
]);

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

// A bundled face from public/, or any face an earlier export cached in /tmp
const readLocalFont = async (fileName: string): Promise<Uint8Array | null> => {
  const dirs = BUNDLED_FONT_FILES.has(fileName) ? localFontDirs() : [];
  const found = await Promise.all(
    dirs.map((dir) => readFontFile(path.join(dir, fileName)))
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

const parsed = (bytes: Uint8Array | null): LoadedFont | null =>
  bytes && bytes.byteLength > 0 ? parseFont(bytes) : null;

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

// Faces opentype.js can't shape. Its 2.0 release always runs the font's ccmp
// lookups, whatever features are asked for, and throws on a contextual
// substitution it doesn't support (lookup type 6, format 2). Inter, Oswald
// and Roboto have one, so every string of two or more letters threw and
// took export_png down (PR #8 review, F1). These are laid out glyph by glyph.
const unshapeable = new WeakSet<LoadedFont>();

// Enough letters to reach a face's ccmp and ligature lookups
const SHAPING_PROBE = "Hello, World. ffi 0123";

// Decided once per face, so every line of an export is laid out one way
const probeShaping = (font: LoadedFont): void => {
  try {
    font.getAdvanceWidth(SHAPING_PROBE, 100, { kerning: true });
  } catch {
    unshapeable.add(font);
  }
};

const kerningOf = (font: LoadedFont, left: Glyph, right: Glyph): number => {
  try {
    return font.getKerningValue(left, right);
  } catch {
    return 0;
  }
};

interface PlacedGlyph {
  glyph: Glyph;
  x: number;
}

// opentype.js's own layout (forEachGlyph) without its substitutions: one
// glyph per character, its advance, kerning to the next, letter spacing
const layoutUnshaped = (
  font: LoadedFont,
  text: string,
  fontSize: number,
  letterSpacingEm: number
): { glyphs: PlacedGlyph[]; width: number } => {
  const scale = fontSize / font.unitsPerEm;
  const glyphs = Array.from(text, (char) => font.charToGlyph(char));
  const placed: PlacedGlyph[] = [];
  let x = 0;
  for (const [index, glyph] of glyphs.entries()) {
    placed.push({ glyph, x });
    x += (glyph.advanceWidth ?? 0) * scale;
    const next = glyphs[index + 1];
    if (next) {
      x += kerningOf(font, glyph, next) * scale;
    }
    x += letterSpacingEm * fontSize;
  }
  return { glyphs: placed, width: x };
};

const shapedOr = <T>(
  font: LoadedFont,
  shaped: () => T,
  unshaped: () => T
): T => {
  if (!unshapeable.has(font)) {
    try {
      return shaped();
    } catch {
      unshapeable.add(font);
    }
  }
  return unshaped();
};

const renderOptions = (letterSpacingEm: number) => ({
  kerning: true,
  letterSpacing: letterSpacingEm,
});

// How wide a line of text is, in px
export const lineWidth = (
  font: LoadedFont,
  text: string,
  fontSize: number,
  letterSpacingEm = 0
): number =>
  shapedOr(
    font,
    () => font.getAdvanceWidth(text, fontSize, renderOptions(letterSpacingEm)),
    () => layoutUnshaped(font, text, fontSize, letterSpacingEm).width
  );

// A coordinate to 2 decimals. Always plain digits: opentype.js's own
// toPathData rounds by appending "e+2" to the fraction's string, and a tiny
// fraction is already written "5.7e-14", so "5.7e-14e+2" became NaN and
// librsvg dropped the rest of the line at some x positions (any face)
const coordinate = (value: number): string => {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? "0" : String(rounded);
};

const svgPathData = (glyphs: Path): string =>
  glyphs.commands
    .map((command) => {
      switch (command.type) {
        case "M":
        case "L": {
          return `${command.type}${coordinate(command.x)} ${coordinate(command.y)}`;
        }
        case "C": {
          return `C${[command.x1, command.y1, command.x2, command.y2, command.x, command.y].map(coordinate).join(" ")}`;
        }
        case "Q": {
          return `Q${[command.x1, command.y1, command.x, command.y].map(coordinate).join(" ")}`;
        }
        default: {
          return "Z";
        }
      }
    })
    .join("");

// A line of text as SVG path data, its baseline starting at (x, y)
export const linePathData = (
  font: LoadedFont,
  text: string,
  x: number,
  y: number,
  fontSize: number,
  letterSpacingEm = 0
): string =>
  shapedOr(
    font,
    () =>
      svgPathData(
        font.getPath(text, x, y, fontSize, renderOptions(letterSpacingEm))
      ),
    () =>
      layoutUnshaped(font, text, fontSize, letterSpacingEm)
        .glyphs.map(({ glyph, x: offset }) =>
          svgPathData(glyph.getPath(x + offset, y, fontSize))
        )
        .filter(Boolean)
        .join(" ")
  );

// The face from the first source that has it, parsed once: public/ or
// /tmp, then the site's /catalog-fonts (bundled faces only, for a function
// whose trace missed them), then Google Fonts
const loadFaceFont = async (
  request: FontRequest,
  fileName: string
): Promise<LoadedFont | null> => {
  const local = await readLocalFont(fileName);
  const fromDisk = parsed(local);
  if (fromDisk) {
    return fromDisk;
  }
  if (local) {
    await forgetTmp(fileName);
  }
  if (BUNDLED_FONT_FILES.has(fileName)) {
    const fromSite = await fetchFromCdn(fileName);
    const font = parsed(fromSite);
    if (fromSite && font) {
      await cacheTmp(fileName, fromSite);
      return font;
    }
  }
  const fromGoogle = await fetchGoogleFace(request);
  const font = parsed(fromGoogle);
  if (fromGoogle && font) {
    await cacheTmp(fileName, fromGoogle);
    return font;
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
    pending = loadFaceFont(
      { ...request, fontId: font.id, italic, weight },
      catalogFontFileName(font.id, weight, italic)
    ).then((face) => {
      if (face) {
        probeShaping(face);
      }
      return face;
    });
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
