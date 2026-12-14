# 04. go study how the real thing works

Status: planned

Fit: good (Orcanva hand-implements 5 external formats/systems — PDF 1.4, PKWARE ZIP32, JPEG/PNG/WebP/EXIF/C2PA metadata stripping, YouTube thumbnail layouts, and Canvas2D text layout — with zero external spec-validator checks)

## Measured baseline

- Metric:
  - Hand-rolled format/spec/reference modules in `lib/`: **5 areas**:
    1. `lib/export/pdf.ts` (183 lines, hand-rolled PDF 1.4 writer + JPEG SOF parser). Tested only by `lib/export/pdf.test.ts` (self-asserting bytes; **0** checks against a real PDF parser/validator like `pdfinfo`/`qpdf`/`pypdf`).
    2. `lib/export/zip.ts` (175 lines, hand-rolled PKWARE APPNOTE ZIP32 writer + CRC-32). Tested only by `lib/export/zip.test.ts` (**0** checks extracting output with an independent ZIP reader like `unzip -t` or Python `zipfile`).
    3. `lib/metadata-removal/{jpeg,png,webp,exif}.ts` (566 lines combined, stripping C2PA/JUMBF, IPTC, XMP, EXIF, GPS, AI prompts). Tested with synthetic byte buffers in `lib/metadata-removal/test-images.ts` (**0** tests against real camera/Midjourney/DALL-E/ComfyUI/C2PA-signed sample files verified with `exiftool` or C2PA spec).
    4. `lib/youtube-preview/layout.ts` (133 lines). Explicitly notes Search/Up next/Mobile were measured signed-out on `2026-11-03` and **Home (`thumbnailWidth: 360`) was NOT measured** ("Signed out, the home page shows no videos, so the home grid's 360 is the width of a three- or four-column grid at that window size, not a measurement").
    5. `lib/text/{layout,fit,element-layout,curve}.ts` (534 lines) + `lib/editor/snapping.ts` (373 lines): text wrapping/selection/snapping rules compared against Konva/Canva behavior (already caused bug `c1f607c`: text selection boxes hugged 80% page wrap instead of glyphs).
  - External spec-conformance checks in test suite: **0 / 104 test files**.
- Value: **0 / 5** hand-rolled spec/reference modules validated against an independent spec parser or freshly measured reference.
- Command or tool that produced it:
  - `ls -la lib/export/ lib/metadata-removal/ lib/youtube-preview/ lib/text/`
  - Direct read of `lib/export/pdf.ts`, `lib/export/zip.ts`, `lib/metadata-removal/remove-metadata.ts`, and `lib/youtube-preview/layout.ts` (lines 1–20)
- Machine and input: Linux `7.3.6-17-omarchy` x86_64, clean checkout at `4861ae4`.
- Date measured: 2026-12-14

## Delusional target

The prompt taken literally (100x, half, every, zero):

Study the authoritative spec or live reference for **every** real-world system Orcanva models (PDF 1.4 / ISO 32000-1, PKWARE APPNOTE 6.3.x, C2PA 2.x + EXIF 2.32 + PNG/WebP specs, live YouTube desktop/mobile DOM layouts, and Canvas2D/CSS text layout), extract concrete numeric/structural rules, and guard every rule with independent conformance tests.

Where the target is real, and where it is not (one or two lines):

Full spec-conformance testing is **very real** for PDF, ZIP, and JPEG/PNG/WebP/EXIF/C2PA metadata stripping (100% locally testable against real validators/specs). Live YouTube layout verification requires a real browser session (and signed-in Home feed to measure Home grid widths accurately), and Canva-parity interaction polish is open-ended.

## Likely real gain

- **Estimated:** Catches real interoperability edge cases in PDF/ZIP/metadata-stripping (e.g., JPEG restart/standalone markers like `0xD0–0xD7` or `0x01` in `pdf.ts` `jpegInfo` which currently assumes every marker has a 2-byte length; ZIP UTF-8/duplicate filenames/zero-byte/symlink-like names; C2PA JUMBF boxes spanning multiple `APP11` JPEG segments or PNG `caBX` chunks; EXIF orientation preservation vs stripping), plus dated, verified YouTube layout measurements with exact sources cited.

## Steps

1. **Study & test `lib/export/pdf.ts` against ISO 32000-1 (PDF 1.4) + JPEG ITU-T T.81.**
   - Cite exact spec clauses (xref 20-byte entry format, binary comment header, `DCTDecode` color spaces, JPEG marker framing including standalone markers `0x01`/`0xD0–0xD7` and `0xDA` SOS).
   - Add a conformance test validating generated multi-page PDFs (non-ASCII titles, 1/3/4 component JPEGs, odd sizes) through an independent parser (Python `pypdf` or `qpdf --check` / strict independent PDF reader in test). Fix any spec divergence found.
2. **Study & test `lib/export/zip.ts` against PKWARE APPNOTE 6.3.10.**
   - Cite exact spec rules (version needed to extract, UTF-8 flag bit 11, MS-DOS timestamp bit fields & boundary dates, CRC-32, central directory offsets, duplicate/path-traversal filenames).
   - Add a conformance test extracting Orcanva ZIP output with Python `zipfile.ZipFile.testzip()` / `unzip -t` across edge cases (Unicode names, 0-byte files, >100 files, boundary dates). Fix any divergence.
3. **Study & test `lib/metadata-removal/` against C2PA 2.1, EXIF 2.32, PNG 3rd Ed., and WebP Container specs.**
   - Check every AI metadata carrier: JPEG `APP1` (EXIF/XMP), `APP2` (ICC — must be kept? verify!), `APP11` (JUMBF/C2PA multi-segment), `APP13` (IPTC/Photoshop), `COM`; PNG `tEXt`/`zTXt`/`iTXt`/`eXIf`/`caBX` (C2PA); WebP `EXIF`/`XMP `/`C2PA` + `VP8X` feature flag bits (does `cleanWebp` clear the EXIF/XMP flags in `VP8X` chunk byte 0? Verify!).
   - Cite specs in code comments and add conformance tests covering every carrier; if spec and current behavior disagree (e.g., keeping ICC color profiles vs stripping, or orientation), document both and ask the owner before changing behavior.
4. **Re-measure YouTube thumbnail layouts (if browser access is granted) or document the exact measurement protocol.**
   - Measure Home (signed-in at 1440px), Search, Up next, and 390px Mobile directly from live YouTube DOM computed styles, recording date, viewport, and selector; update `lib/youtube-preview/layout.ts` constants and tests only with owner approval if values drifted.
5. **Add spec citations in code comments and keep all conformance tests in `vitest run`.**

## Risks and guardrails

- Risk: Fixing a spec divergence (e.g., preserving EXIF orientation or ICC profiles, or changing YouTube mock pixel widths) changes user-visible behavior; relying on system binaries (`qpdf`, `exiftool`) that may not exist in CI.
- Guardrail (from `references/04-study-the-real-thing.md`):
  - Cite the exact spec/source in the plan AND in a code comment. "Studied it" without a cited source does not count.
  - Extract concrete numeric/structural rules from the source and write automated checks enforcing them — never rely on looks.
  - If the spec and Orcanva currently disagree, show both and ask the owner; do not change product behavior quietly.
  - Respect licenses: learn from specs/tools, never copy incompatible code.
  - Every rule is guarded by a test in the suite so future edits cannot silently undo it.
- Rollback: Pure test + targeted spec-fix commits, independently revertible.

## Effort

**M** — PDF 1.4, ZIP32, and JPEG/PNG/WebP/C2PA specs are well-defined and compact; auditing all three modules and writing independent conformance tests fits cleanly into focused commits.

## Proof to show when done

- Before: `0 / 5` modules checked against independent spec parsers/standards; `Home` YouTube width unmeasured.
- After: Spec-conformance test suite passing across PDF, ZIP, and JPEG/PNG/WebP/C2PA carriers, with every spec clause cited in comments and any discovered spec bugs fixed with failing-before tests.
- Test that fails on the old code: One test per spec divergence found (for example: JPEG standalone markers in `pdf.ts` `jpegInfo`, `VP8X` flag bits in `webp.ts`, or PNG `caBX` C2PA chunk handling) proven to fail on `4861ae4` and pass on the fix.
- Reviewer (different model) and findings: Opposite model family (Claude Opus 5.5 ↔ Gemini 4 Neon) verifies cited spec clauses against the code and re-runs all conformance tests.

## Result (fill in after the run)

- After value:
- Real gain vs target:
- Why the gap:
- Review findings closed:
- Follow-ups:
