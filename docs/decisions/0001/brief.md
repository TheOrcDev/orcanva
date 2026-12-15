# Decision brief 0001: how should Orcanva render a design to PNG on the server?

You are one of two independent advisers. Another model gets this same brief in a separate session; you will not see its answer now. Decide on your own.

## The question

How should Orcanva render a design page to a PNG on the server (for the MCP `export_png` tool today, and any later server-side export), so that the result matches what the editor shows? Pick one approach, or propose a different one.

## Facts (checked in the repository at `main`, commit `dde86a8`)

- Orcanva is a Next.js 16 app (App Router, React 19, TypeScript). The editor draws designs in the browser with Konva (`konva` 10, `react-konva` 19). The browser's PNG/JPEG/WebP export also uses Konva (`lib/export/render-page.ts`, 108 lines).
- Server-side rendering is a separate, hand-written renderer: `lib/export/server-png.ts` (378 lines). It builds an SVG string per page and rasterises it with `sharp` (librsvg). It handles these element types: rect, ellipse, line, arrow, text, image, frame, graphic (icons/stickers), table. Text uses SVG `<text>` with CSS font families; text shadow uses an SVG `drop-shadow` filter.
- The only caller today is the MCP server: `mcp/store.ts` calls `renderPagePng`, exposed as the `export_png` tool. MCP runs two ways: hosted at `/api/mcp` (`app/api/mcp/route.ts`, `runtime = "nodejs"`, `maxDuration = 60`) and as a stdio server (`mcp/`).
- Open PR #8 (not merged, waiting on the owner) found real divergence between the two renderers in use:
  - `export_png` text rendered as "tofu" boxes, because the server had no catalog font files. The PR bundles 8 font files (Anton, Bebas Neue, Inter 400/700, JetBrains Mono, Oswald, Roboto 400/700), traces them into the `/api/mcp` function, falls back to fetching from the site or Google Fonts, and draws text as glyph outlines with opentype.js.
  - Rotated graphics vanished: the server rotated around page coordinates instead of the element's own top-left, unlike the Konva editor.
- The font catalog (`lib/fonts/catalog.ts`) has 40 families.
- Deployment: production is Vercel (www.orcanva.app); the app is also published as a self-hostable Docker image built from `node:*-alpine` and run on plain `alpine` (`Dockerfile`), using Next's `output: "standalone"`. `sharp` and `@modelcontextprotocol/sdk` are `serverExternalPackages`.
- The project is open source (MIT licence) and self-hostable via Docker. No paid rendering or headless-browser service is in its dependencies today.

## Constraints

- Must run in a Vercel Node.js serverless function (60 s limit set on `/api/mcp`) and in the Alpine Docker image.
- Output should match the editor closely: fonts, rotation, text effects, tables, images, graphics.
- Keep the maintenance cost reasonable for a small team.
- This is expensive to reverse, which is why it is being decided this way.

## Approaches already mentioned (you are not limited to these)

- A. Keep the hand-written SVG + sharp renderer and fix it where it differs (PR #8's direction).
- B. Render the page in a headless browser with the editor's own Konva code.
- C. Run Konva in Node on a server-side canvas implementation.
- D. A shared, renderer-neutral layout step that both the editor and the server renderer consume.

## How to work

- You may read any file in this repository, including `node_modules`, and primary documentation on the web. Do not edit files, install packages, or run builds that change the tree.
- Check the facts that matter to your recommendation where you can, and say which ones you checked and how.

## Answer in this shape

1. Recommendation: one approach (or a new one), in one sentence.
2. Why: the three strongest reasons.
3. What you give up: the main costs and risks.
4. Key factual claims your answer depends on, each as "Claim: ... / Checked: yes (how) or no (how one would check)".
5. What would change your mind.
6. Confidence: low, medium or high.

Keep it under 900 words.
