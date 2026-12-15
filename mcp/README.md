# Orcanva MCP server

Lets an AI agent (Claude Code, Cursor, Codex, Claude Desktop, or anything else that speaks [MCP](https://modelcontextprotocol.io)) make and edit Orcanva designs from a plain request:

> Make me a YouTube thumbnail for my video "I tried 30 days of cold showers": dark blue gradient, huge white text with a black outline on the left, a fire emoji, and my photo at ~/Pictures/me.png on the right.

The agent creates the design in your account and hands you its link. If the design is open in a browser, you watch the elements appear live, because edits go through the same save path as the editor's.

Two ways to run it: **local stdio** from this checkout, or the **hosted** server at `https://orcanva.app/api/mcp` with a personal API token.

## Hosted (orcanva.app)

No database credentials on the agent. Create a token while signed in: **Account → API tokens** (or Settings), name it, and copy the plaintext once. Tokens look like `orc_…`; Orcanva stores only a SHA-256 hash.

Then point the agent at Streamable HTTP:

```bash
claude mcp add --transport http orcanva https://orcanva.app/api/mcp \
  --header "Authorization: Bearer $ORCANVA_TOKEN"
```

Generic JSON config:

```json
{
  "mcpServers": {
    "orcanva": {
      "url": "https://orcanva.app/api/mcp",
      "headers": {
        "Authorization": "Bearer $ORCANVA_TOKEN"
      }
    }
  }
}
```

Set `ORCANVA_TOKEN` to the token you copied (not a database URL). A missing or revoked token returns 401. Every tool runs as the token's owner: their private designs, plus public ones and designs shared with them, the same as the local server.

Admins can mint a token without the UI (plaintext is written only to `--out`, mode 600, never stdout):

```bash
DATABASE_URL=… pnpm token:create --email you@example.com --name "Claude Code" --out ./orcanva.token
```

## Local stdio

It runs from this checkout and uses the app's own `.env.local` (database and storage), so follow [DEVELOPMENT.md](../DEVELOPMENT.md) first and make sure `pnpm dev` works. Then sign up in the app with the account the agent should act as.

| Variable |  |
| --- | --- |
| `ORCANVA_EMAIL` | Required. The account the agent acts as. Its designs are the ones it can see and edit. |
| `ORCANVA_URL` | Where links point. Default `http://localhost:3000`. |

### Claude Code

```bash
claude mcp add orcanva --scope user \
  -e ORCANVA_EMAIL=you@example.com \
  -- pnpm --silent --dir /absolute/path/to/orcanva mcp
```

The repo doesn't register it in a `.mcp.json`, so agents working on Orcanva's code don't get tools that write to your database unless you add them.

### Other agents (Cursor, Claude Desktop, …)

Add a stdio server with this config:

```json
{
  "mcpServers": {
    "orcanva": {
      "command": "pnpm",
      "args": ["--silent", "--dir", "/absolute/path/to/orcanva", "mcp"],
      "env": { "ORCANVA_EMAIL": "you@example.com" }
    }
  }
}
```

## Tools

| Tool | What it does |
| --- | --- |
| `list_sizes` / `list_fonts` / `list_templates` | What's available: size presets, the 40 fonts, starter templates |
| `search_graphics` | Search the icons, emoji and stickers |
| `list_designs` | Your designs and ones shared with you |
| `create_design` | New private design: a preset size or custom size, blank or from a template, optional background |
| `get_design` | Size, link, pages and every element's fields (bottom to top) |
| `add_elements` | Add text, `rect`, `ellipse`, `line`, `arrow`, `graphic` (icon/emoji/sticker by id or keywords) and `image` (local path or URL). Place them with `x`/`y`, or with `place: "top-left"`, `"center"` and so on. |
| `add_image_from_url` | Fetch a public https image (PNG/JPEG/WebP/GIF/SVG) server-side, store it like an editor upload, and add it. Private IPs are refused. SVGs are stored as PNG. |
| `update_elements` | Change any fields (`text`, `fill`, `fontSize`, `x`, …) and/or bring to front or send to back. Text shadows accept `blur`/`offsetX`/`offsetY` or `blurEm`/`offsetXEm`/`offsetYEm` (em while blur ≤ 1 and offsets ≤ ±0.5; if any is larger, all three are px, converted as em = px / fontSize). |
| `delete_elements` | Remove elements |
| `set_background` | Solid colour or gradient for a page |
| `add_page` | Another page, for carousels |
| `rename_design` | Rename |
| `duplicate_design` | Copy a design you can read into a new private design you own |
| `delete_design` | Permanently delete a design you own (`confirm: true`). Never deletes someone else's, including public ones. Same file cleanup as the editor. |
| `export_png` | Render a page server-side to PNG at its exact pixel size (no open editor). Returns the image and a short-lived download URL when storage allows. |
| `get_preview` | The picture an open editor last rendered, so the agent can see its work |

Every write is checked by the editor's own document schema. A bad value, an unknown font or a misspelt field comes back to the agent as an error it can fix, and never reaches your design. Edits also land in version history, so you can always roll back.

## Limits

- The local stdio server talks to the database directly. Hosted use is the `/api/mcp` endpoint with a personal API token.
- Text height is estimated until an editor measures it. `get_preview` shows what an open editor last rendered, which can lag a few seconds behind the agent's edits. `export_png` draws the page on the server (fonts, outlines, shadows, images, shapes) without needing the editor open; browser-only looks such as WebGL photo filters and some text effects are simplified.
- AI tools like background removal and upscaling run in the browser, so they aren't available here yet.
- Local file paths for `add_elements` images work only on the stdio server.
