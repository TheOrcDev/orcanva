# 04. go study how the real thing works

Status: done (slice 1: the PDF and ZIP downloads read back by independent readers, PR #20; slice 2: metadata removal checked by exiftool, PR #21)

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

### Slice 2: metadata removal, read by exiftool

Re-measured at `2a4f38a` (latest `main`): **2 / 5** modules checked by an independent reader; `lib/metadata-removal/` tested only with byte-built files (`test-images.ts`) that "don't decode to pictures"; 125 test files.

What was studied, and the rules taken from it:

| Source | Clause | Rule | Orcanva |
| --- | --- | --- | --- |
| C2PA 2.2 ([spec](https://spec.c2pa.org/specifications/specifications/2.2/specs/C2PA_Specification.html)) | A.3.1 | JPEG: the manifest store in APP11 segments, contiguous, as many as it takes (64 KB each) | every APP11 dropped: right |
| C2PA 2.2 | A.3.2 | PNG: an ancillary `caBX` chunk, recommended before IDAT | dropped: right |
| C2PA 2.2 | A.3.6 | RIFF (WebP): a `C2PA` chunk at the end of the RIFF chunk | dropped: right |
| RFC 9649 (WebP, [rfc-editor](https://www.rfc-editor.org/rfc/rfc9649)) | 2.7, Figure 7 | VP8X flags `Rsv I L E X A R`: E (0x08) "Set if the file contains Exif metadata", X (0x04) XMP | cleared with the chunks: right |
| RFC 9649 | 2.7.1.6 | Unknown chunks: "Writers SHOULD preserve them ... (unless they specifically intend to modify these chunks)" | dropped on purpose: right |
| PNG 3rd edition ([W3C](https://www.w3.org/TR/png-3/)) | 11.3.4.5 | `eXIf`: one chunk, TIFF byte order first | dropped, with its orientation: see below |
| Exif 2.32 (CIPA DC-008-2019, [PDF](https://www.cipa.jp/std/documents/e/DC-X008-Translation-2019-E.pdf)) | 4.6.8, Table 17 | 0th IFD of a compressed image: YCbCrPositioning **M** ("shall be recorded"); 1 (centred) is the default a reader "shall assume" (4.6.4) | missing: **fixed** |
| JFIF 1.02 (ECMA TR/98, [PDF](https://www.ecma-international.org/wp-content/uploads/ECMA_TR-98_1st_edition_june_2009.pdf)) | 10 | APP0 `JFIF`: ... `Xthumbnail, Ythumbnail, (RGB)n`, a thumbnail of the picture | kept whole and not reported: **fixed** |

The colour profile (JPEG APP2 `ICC_PROFILE`, PNG `iCCP`, WebP `ICCP`) is kept on purpose: it decides the colours. Its text tags name the profile, not the photo.

**The gate.** `pnpm metadata:check` (`scripts/check-metadata.ts`, judging in `lib/quality/metadata-gates.ts`) runs in the **Format conformance** CI job. It writes every carrier with exiftool: EXIF with make, model, date, GPS and orientation 6; XMP with IPTC's `trainedAlgorithmicMedia` source type; IPTC; a JPEG comment; and a PNG text chunk. It adds a 150 KB C2PA manifest store where C2PA 2.2 Annex A.3 puts it (3 APP11 segments in JPEG, `caBX`, a WebP `C2PA` chunk) and a JFIF thumbnail. It then cleans each file with `cleanJpeg`, `cleanPng` or `cleanWebp` and fails when:

- The fixture lacked its metadata before cleaning, so a fixture that wasn't written can't pass.
- The cleaner didn't report a kind it removed.
- exiftool finds anything after cleaning but the picture's own tags, the colour profile, and the kept orientation.
- `exiftool -validate` warns.
- VP8X still flags EXIF or XMP.
- The orientation isn't what it should be.
- The pixels sharp decodes differ.

It needs exiftool; if exiftool is missing, the check fails rather than skipping. It passes with exiftool 13.68 (Arch) and 13.50 (Ubuntu 26.04, CI's OS, in a container). 13.50 reads only the first of a PNG's `caBX` and `eXIf` ("IFD0 pointer references previous JUMBFBox directory"), so the PNG manifest has a fixture of its own.

**Real C2PA files.** I ran 10 files from the C2PA reference SDK's test fixtures (`contentauth/c2pa-rs`, `sdk/tests/fixtures`) through the cleaners. They are not committed, since their licence isn't stated per file.

- They include 4 with an embedded manifest (`C.jpg`, `CA.jpg`, `CACA.jpg`, `exp-test1.png`) and 2 that link one from XMP (`libpng-test_with_url.png`, `test_xmp.webp`).
- Every file decodes to the same pixels after cleaning.
- Every manifest is reported as Content Credentials.
- On `main`'s cleaner output, exiftool finds nothing but picture tags, ICC and JFIF, and `-validate` reports nothing.
- `CACA.jpg` goes from 279,782 to 47,817 bytes; `exp-test1.png` goes from 5,884,439 to 2,444,293.

**What it found on `main`.** Two divergences, both fixed, each with a test that fails on `2a4f38a`:

1. The orientation-only EXIF that keeps a rotated JPEG upright had no YCbCrPositioning, which Exif 2.32 Table 17 marks Mandatory. `exiftool -validate` said "Missing required JPEG IFD0 tag 0x0213 YCbCrPositioning". It now writes 1 (centred), the default readers assume anyway, and still reads the one-tag EXIF it wrote before as orientation-only. Test: `writes the chroma position Exif requires next to the orientation`. The cleaned JPEG still shows rotated in Chromium 159 (48×64 from a 64×48 picture) and validates OK.
2. A JFIF header's thumbnail (a second, small copy of the picture) was kept whole and not reported. Now the header is kept with a 0×0 thumbnail, and "other" is reported. Test: `drops the thumbnail inside the JFIF header, keeping the header`.

**Waiting on the owner.** In Chromium 159, a PNG turns by its `eXIf` orientation (64×48 shows as 48×64) and a WebP doesn't turn by its EXIF. `cleanPng` drops `eXIf` with its orientation, so **a rotated PNG shows sideways after cleaning**. The JPEG path keeps the orientation for exactly this reason. Keeping it in PNGs too is a behaviour change, so the plan's guardrail says to ask first. The gate expects no orientation in the cleaned PNG until the owner decides.

**Seen, not changed:**

- Exif 2.32 Table 17 and 18 also mark XResolution, YResolution, ResolutionUnit, the Exif IFD pointer, and ExifVersion and its neighbours Mandatory. Writing them would mean inventing values. exiftool's validator, which follows Exif 3.0, asks only for YCbCrPositioning.
- RFC 9649 2.7.1.6 allows unknown chunks at the end of an animation frame (`ANMF`). `cleanWebp` keeps frames whole, so such a chunk would stay. No metadata carrier is known to use that place.

**Seeded faults.** Each was made in `lib/metadata-removal`, run through the gate, then reverted:

| Fault | Caught by |
| --- | --- |
| `main`'s `exif.ts` (no YCbCrPositioning) | `-validate`: `Missing required JPEG IFD0 tag 0x0213` |
| `main`'s `jpeg.ts` (JFIF thumbnail kept) | `JFIF:ThumbnailWidth, ThumbnailHeight, ThumbnailTIFF` left; "other" not reported |
| JPEG: APP11 kept | `JUMBF:JUMDLabel` left; Content Credentials not reported |
| JPEG: APP13 kept | `IPTC:Caption-Abstract` left |
| JPEG: COM kept | **missed at first** (exiftool files it under `File`); now `File:Comment` left |
| JPEG: orientation not written back | `orientation null after cleaning, not 6` |
| EXIF: GPS not noticed | location not reported (JPEG, PNG, WebP) |
| PNG: `tEXt` kept | `PNG:Comment, PNG:Make, PNG:Model` left |
| PNG: `caBX` kept | `JUMBF:JUMDLabel` left |
| PNG: `eXIf` kept | camera, GPS left; orientation 6 |
| WebP: `C2PA` kept | `JUMBF:JUMDLabel` left |
| WebP: `XMP ` kept | `XMP-iptcExt:DigitalSourceType` left |
| WebP: VP8X EXIF/XMP flags left set | **missed at first** (exiftool doesn't check them); now `VP8X still says the file has EXIF` |
| WebP: RIFF size 2 too big | `-validate`: `Incorrect RIFF chunk size`; first caught only by a crash, now reported |

14 of 14 caught by the final gate; the first version caught 12.

After Neon's review of PR #21 (PASS, 0 majors, 3 minor; Neon also ran 13 real files and variants and found pixels and ICC kept), each finding was fixed in the same PR:

| Finding | Fix | Proof |
| --- | --- | --- |
| F1: no ICC profile in `phone.png` or `phone.webp`, so dropping `iCCP`/`ICCP` passed; MPF, JFXX, IFD1 thumbnail, APP12, PNG `zTXt`/`tIME` and bytes after the end not planted | `phone.png` and `phone.webp` carry a P3 profile, and the gate fails a dropped profile. exiftool now writes an IFD1 thumbnail, an APP12 Ducky comment, a compressed `zTXt` and a `tIME` chunk. Marker text goes after the end of each file, and the gate fails if planted text survives in the cleaned bytes (exiftool can't see JPEG trailers). MPF and JFXX are not planted: exiftool can't write them | 8 new seeded faults, all caught: `iCCP` dropped, `ICCP` dropped, APP12 kept, `tIME` kept, `zTXt` kept, bytes after the end kept in JPEG, PNG and WebP |
| F2: tags of chunks kept on purpose failed the gate (`PNG:ProfileName`, APP14 `Adobe:*`, WebP alpha and animation tags) | Added to the allow-list, with a unit test | `passes the tags of what the cleaners keep` |
| F3: `ubuntu-latest` floats exiftool's version | The Format conformance job runs on `ubuntu-26.04`, and the gate fails on an exiftool major other than 13 | passes with 13.50 (Ubuntu 26.04) and 13.68 (Arch) |

Seeded faults after the review: **22 of 22 caught** (the 14 above, plus the 8 from F1).

Measured after (this branch): **3 / 5** modules checked by independent readers (`pdf.ts`, `zip.ts`, `lib/metadata-removal`); 2 more divergences fixed; 1 waiting on the owner; 126 test files (1,185 tests after the review), all passing; `lib/` lines covered 68.23%.

## Result (fill in after the run)

```
Prompt: go study how the real thing works
Baseline: 0 of 5 hand-rolled format and reference modules checked against an independent reader or a fresh measurement (re-measured at 271f28f)
After: 3 of 5 (PDF writer, ZIP writer, metadata removal), each read in CI by tools that share no code with it; 5 spec divergences found and fixed, 1 waiting on the owner; 33 seeded faults, 32 caught by the gates and 1 by a unit test
Target: every system Orcanva models, each rule cited and guarded. Real gain: 3 of 5; the YouTube layouts and text layout weren't studied
Why the gap: the YouTube home grid needs a signed-in browser (not measurable here), and text layout has no spec to read against, only Canva's behaviour
Reviewed by: Gemini 4 Neon, findings closed: 6 (PR #20: 3 minor; PR #21: 3 minor)
Tests added: 7 fail on old code (slice 1: 2; PR #20 review: 3; slice 2: 2), plus guard tests and lib/quality/{format,metadata}-gates.test.ts
```

- After value: **3 / 5** modules checked against independent readers, from 0.
  - `lib/export/pdf.ts`: qpdf and poppler.
  - `lib/export/zip.ts`: Info-ZIP, Python's zipfile and bsdtar.
  - `lib/metadata-removal`: exiftool, plus sharp for the pixels.
  - All three run in the CI job **Format conformance** on every pull request and on `main`. Sources are cited in the code and above: ISO 32000-1, ITU-T T.81, APPNOTE 6.3.10, Exif 2.32, JFIF 1.02, PNG 3rd edition, RFC 9649 and C2PA 2.2.
- Divergences: **5** fixed.
  - JPEG markers that stand alone broke the PDF export.
  - No end-of-line before `endstream`.
  - EOI and SOS before a frame header (found by Neon's review).
  - The orientation EXIF lacked YCbCrPositioning.
  - JFIF thumbnails were kept unreported.
  - **1** is waiting on the owner: PNG orientation is dropped, though Chromium turns PNGs by it.
- Seeded faults: **33** (11 + 22). 32 were caught by the gates, and 1 (a stream `/Length` one short, which qpdf and poppler tolerate) by a unit test. 2 were missed by the first metadata gate and caught after it was tightened; 8 more were added after PR #21's review.
- Real gain vs target: the target was every system. Real: 3 of 5, the three whose output users download.
- Not studied, stated plainly:
  - YouTube layouts (step 4): Home's 360 px is still not a measurement. It needs a signed-in session, which this machine doesn't have (by rule). Search, Up next and Mobile were measured signed-out on 2026-11-03 and not re-measured here. Protocol for whoever can: sign in at a 1440×900 window, open `youtube.com`, read the computed width of a home-grid thumbnail image in the browser's developer tools, and repeat signed-out for Search, Up next and a 390 px phone viewport. Record the date and window, and change `lib/youtube-preview/layout.ts` only with the owner's approval.
  - Text layout (`lib/text/`, `lib/editor/snapping.ts`): the baseline counted it, but the plan has no step for it, and there's no spec to check it against, only Canva's and Konva's behaviour.
- Why the gap: a signed-in browser isn't available here, and text layout has no external reference to be tested against.
- Review findings closed: PR #20 PASS with 3 minor findings, all fixed with tests that fail on `6bb3c09` (EOI and SOS before a frame header; Python's exit code; `multi.pdf` wording). PR #21 PASS with 3 minor findings, all fixed in the same PR (ICC profiles and more carriers planted, kept chunks' tags allowed, runner and exiftool major pinned).
- Follow-ups: the owner's call on PNG orientation; the YouTube measurements above.
