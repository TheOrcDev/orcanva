# 04. go study how the real thing works

Status: in progress (slice 1: the PDF and ZIP downloads read back by independent readers, PR #20)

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

## Ledger

### Slice 1: the PDF and ZIP downloads, read back by independent readers

Re-measured at `271f28f` (latest `main`): still **0 / 5** hand-rolled modules checked by a reader that shares no code with them; 124 test files, none running a real PDF or ZIP reader; CI has no format check.

What was studied, and the rules taken from it (each one cited in a code comment where the code relies on it):

| Source | Clause | Rule | Where |
| --- | --- | --- | --- |
| ISO 32000-1:2008 ([Adobe's copy](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf)) | 7.3.8.1 | "There should be an end-of-line marker after the data and before endstream; this marker shall not be included in the stream length" | `lib/export/pdf.ts` (fixed), `pdf.test.ts` |
| ISO 32000-1 | 7.5.2 | Binary comment after the header: "at least four binary characters... codes are 128 or greater" | `pdf.test.ts` |
| ISO 32000-1 | Annex C.2 | "The minimum page size should be 3 by 3 units...; the maximum should be 14,400 by 14,400 units" | `pdf.test.ts` (16–4096 px × 0.75 = 12–3,072 pt) |
| ITU-T T.81 ([W3C copy](https://www.w3.org/Graphics/JPEG/itu-t81.pdf)) | B.1.1.3, Table B.1 | "An asterisk (*) indicates a marker which stands alone": TEM (FF01), RST0–7 (FFD0–D7) have no length | `lib/export/pdf.ts` (fixed), `pdf.test.ts` |
| ITU-T T.81 | B.1.1.2 | Any marker may be preceded by fill bytes (FF) | already handled; kept |
| PKWARE APPNOTE.TXT 6.3.10 ([live file](https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT), now 6.3.11 with the same sections) | 4.4.4 | Bit 11: name and comment "MUST be encoded using UTF-8" | `scripts/check-formats.ts` |
| APPNOTE | 4.4.6 | MS-DOS date and time: years 1980–2107, seconds in steps of two | `scripts/check-formats.ts` |
| APPNOTE | 4.4.17.1 | Names "MUST NOT contain a drive or device letter, or a leading slash", forward slashes only | `zip.test.ts` |

**The gate.** `pnpm formats:check` (`scripts/check-formats.ts`, judging in `lib/quality/format-gates.ts`) writes real files with Orcanva's own writers and reads them back with tools that share no code with them, and a new CI job, **Format conformance**, runs it on every pull request and on `main`. A missing tool fails the check; it never skips.

- 6 PDFs from JPEGs made by libjpeg (through sharp), 301×157. Five have one page each and the title `Résumé — 日本語 🎨`: baseline, a 4,000-character EXIF segment, greyscale (1 component), progressive, and a JPEG with a standalone TEM marker. The sixth, `multi.pdf`, has no title and 6 pages: those 5 JPEGs plus a CMYK one, on pages of 4,096×16 and 16×4,096 px, alternating. Read by `qpdf --check` (no warnings allowed), `pdfinfo` (title, page count, every page size), `pdfimages -list` (size, components, encoding of each image), and `pdftoppm`, whose rendered centre pixel must match sharp's decode of the same JPEG within 2 steps.
- 1 ZIP of 123 entries named as the editor names them (`design-1080x1080-NN.jpg`), plus an empty file, a UTF-8 name, and dates at both MS-DOS limits (1980-01-01 00:00:00, 2107-12-31 23:59:58) and on an odd second. Read by Info-ZIP `unzip -t`, Python's `zipfile` (`testzip()`, names, sizes, dates, flag bits) and libarchive's `bsdtar -t`.
- Run on three toolsets, and all 7 files pass on each: Arch (qpdf 12.4.2, poppler 26.11.0, libarchive 3.8.11, Python 3.14); CI's `ubuntu-latest`, which is Ubuntu 26.04 (qpdf 12.3.2, poppler 26.01.0, libarchive 3.8.5); and an Ubuntu 24.04 container, for older readers (qpdf 11.9.0, poppler 24.02.0, libarchive 3.7.2).

**What it found on `main`.** Two divergences, both fixed, each with a test that fails on `271f28f`:

1. `jpegInfo` read a 2-byte length after every marker, so a JPEG with TEM or a restart marker before its frame header threw `JPEG without a frame header`, though libjpeg reads it (301×157). The PDF export then fails. Test: `steps over markers that stand alone`.
2. Each page's content stream ended `Q\nendstream`, with no end-of-line before `endstream` (7.3.8.1, a "should"). qpdf and poppler accept it; the fix adds the line break outside `/Length`. Test: `gives every stream the length of its bytes`.

Also seen, not changed:

- Info-ZIP `unzip` on Linux shows a UTF-8 name as `caf├й-цЧецЬм.png`, even with bit 11 set and a UTF-8 locale (on Arch and Ubuntu); Python and bsdtar read it right. No user reaches it: download names go through `slugify`, ASCII only, and a new test holds every name to `[a-z0-9-]`, at most 60 characters, with no slash, drive letter or `..`.
- A CMYK JPEG renders 67,115,194 in poppler against 44,106,171 from sharp's decode: different colour management, not inverted channels (inverted would be near 211,149,84), so the `/Decode [1 0 1 0 1 0 1 0]` array is right. CMYK has no pixel check for this reason.
- The MS-DOS date clamp keeps month and day (1975-06-01 is stored as 1980-06-01). No real file date falls before 1980.
- A bare Ubuntu container has no locale, and bsdtar 3.7.2 then skips the UTF-8 name and exits 1. The readers run with `LC_ALL=C.UTF-8`.

**Seeded faults.** Each was made in `lib/export/pdf.ts` or `zip.ts`, run through the gate, then reverted. The same 11, with the same result, on Arch and in the Ubuntu 24.04 container (not run on CI's runner):

| Fault | Caught by | Output |
| --- | --- | --- |
| xref offset off by one | qpdf | `qpdf exited 3`; `WARNING: ... file is damaged` |
| content stream `/Length` one short | **missed by the gate** (qpdf and poppler both tolerate it) | caught by the unit test `gives every stream the length of its bytes` instead |
| image `/Width` one too wide | pdfimages | `image 1: read 302x157 ...; wrote 301x157` |
| MediaBox width and height swapped | pdfinfo | `page 1: 117.75 x 225.75 pts, not 225.75 x 117.75` |
| title without the UTF-16 byte order mark | pdfinfo | title read as `\u0000R\u0000é...` |
| greyscale image declared RGB | pdfimages, pdftoppm | `read ... 3 components; wrote ... 1`; `rendered centre pixel 255,255,255, the JPEG's is 106,106,106` |
| the old `jpegInfo` (standalone markers read as lengths) | the writer itself | `lib/export/pdf.ts couldn't write it: Error: JPEG without a frame header` |
| CRC-32 of the wrong bytes | unzip, Python | `unzip -t exited 2: ... bad CRC`; `bad CRC-32 in café-日本.png` |
| central directory offset off by one | unzip, Python | `unzip -t exited 12: ... missing 1 bytes in zipfile` |
| seconds stored whole, not halved | Python | `dated 2107-12-31-23-60-52, not 2107-12-31-23-59-58` |
| UTF-8 name flag cleared | Python | `UTF-8 name flag (bit 11) not set`; name read as `caf├⌐-µùÑµ£¼.png` |

10 of 11 caught by the gate; the 11th by a unit test.

After Neon's review of PR #20 (PASS, 3 minor findings, and a real-JPEG matrix in which the marker fix broke no valid file), each finding was fixed; the tests named fail on `6bb3c09`:

| Finding | Fix | Test (fails on `6bb3c09`) |
| --- | --- | --- |
| F1: `jpegInfo` read a length after EOI (FFD9) and SOS (FFDA), so `FF D8 FF D9 00 02 FF C0 ...` and `FF D8 FF DA 00 04 00 00 FF C0 ...` returned a frame; a repeated SOI (FFD8) was read as a length too | Stops at EOI or SOS (the frame header comes before both, T.81 B.2.1, Figure B.2) and throws `JPEG without a frame header`; steps over a repeated SOI (Table B.1) | `stops at the end of the image or its first scan`; `steps over a repeated start of image` |
| F2: `zipProblems` judged Python's JSON without its exit code, so a report printed before a failure passed | A non-zero exit is reported first, with the output's last line (a traceback's error) | `fails when Python exits non-zero, whatever it printed` |
| F3: the ledger said `multi.pdf` has 5 pages | It has 6 (5 JPEGs plus CMYK), and no title; the wording above is corrected | none (wording) |

**Not in this slice.** `lib/metadata-removal/` against C2PA, EXIF, PNG and WebP (step 3), the YouTube layouts (step 4: needs a signed-in browser session; not measurable here), and text layout. The plan asked for every conformance check inside `vitest run`; the file-level checks need qpdf, poppler and the ZIP readers installed, so they run as their own CI job, and the rules that need no reader (stream lengths, binary comment, page limits, standalone markers, safe names) are unit tests in `vitest run`.

Measured after (this branch): **2 / 5** modules checked by independent readers (`pdf.ts`, `zip.ts`), from 0; 2 spec divergences found and fixed; 11 seeded faults, 10 caught by the gate and 1 by a unit test; 125 test files (1,169 tests), all passing; `lib/` lines covered 67.92% (from 67.52%).

## Result (fill in after the run)

- After value:
- Real gain vs target:
- Why the gap:
- Review findings closed:
- Follow-ups:
