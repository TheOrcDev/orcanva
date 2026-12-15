import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { describe, expect, it } from "vitest";

// Vitest loads packages through Vite, which takes a package's ES build;
// `pnpm mcp` runs on Node with tsx, which takes its "main" file. A named
// import from opentype.js passed every test here and crashed the stdio
// server on startup, so this loads the server's modules the way it does and
// parses a bundled face with them.
const SCRIPT = `
const { createServer } = await import("./mcp/tools.ts");
createServer();
const { buildText } = await import("./lib/agent/specs.ts");
const { createDocument } = await import("./lib/document/factories.ts");
const { loadDocumentFonts } = await import("./lib/export/server-fonts.ts");
const document = createDocument({ height: 720, width: 1280 });
document.elements = [
  buildText({ font: "anton", text: "HELLO", type: "text" }, document),
];
const fonts = await loadDocumentFonts(document);
console.log(JSON.stringify([...fonts.keys()]));
`;

describe("the stdio MCP server's modules", () => {
  it("load under Node with tsx and parse a bundled font", async () => {
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [
        "--import",
        "tsx",
        "--conditions=react-server",
        "--input-type=module",
        "--eval",
        SCRIPT,
      ],
      { cwd: process.cwd(), timeout: 30_000 }
    );
    expect(JSON.parse(stdout.trim())).toEqual(["anton:400:0"]);
  }, 30_000);
});
