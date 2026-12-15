---
name: orcanva-exports-and-media
description: Use when changing what users download or upload in Orcanva, such as the PDF writer, the ZIP writer and its CRC-32, metadata removal (EXIF, XMP, IPTC, C2PA in JPEG, PNG and WebP), or the server-side PNG export. Lessons from plans 04, 01 and 08.
---

# Orcanva exports and media

Orcanva writes PDFs and ZIPs by hand and cleans metadata itself, so those writers are checked by readers that share no code with them. Each spec rule is cited in a code comment where the code relies on it, and in [plan 04's ledger](../../../plans/delusional/04-study-the-real-thing.md).

## Rules

- A change to `lib/export/pdf.ts`, `lib/export/zip.ts` or `lib/metadata-removal/` must pass `pnpm formats:check` or `pnpm metadata:check`. These write real files and read them back with qpdf, poppler, Info-ZIP, Python's zipfile, bsdtar and exiftool. A missing tool fails the check rather than skipping it (PRs #20 and #21, [format-gates.test.ts](../../../lib/quality/format-gates.test.ts)).
- In a JPEG, TEM and the restart markers stand alone, with no length after them (ITU-T T.81, Table B.1). Reading a length after every marker made a valid JPEG throw `JPEG without a frame header`, which broke the PDF export ([pdf.test.ts](../../../lib/export/pdf.test.ts) "steps over markers that stand alone", PR #20).
- Stop scanning for a JPEG's frame header at EOI or SOS, and step over a repeated SOI. Reading on found frames in bytes that aren't one (PR #20 review, F1; [pdf.test.ts](../../../lib/export/pdf.test.ts), "stops at the end of the image or its first scan" and "steps over a repeated start of image").
- Every PDF stream ends with an end-of-line before `endstream`, outside `/Length` (ISO 32000-1, clause 7.3.8.1). qpdf and poppler tolerate a `/Length` one short, so only the unit test catches that fault ([pdf.test.ts](../../../lib/export/pdf.test.ts) "gives every stream the length of its bytes", PR #20).
- Download names inside a ZIP are ASCII, `[a-z0-9-]`, at most 60 characters, with no slash, drive letter or `..`. Info-ZIP on Linux mangles UTF-8 names even with the UTF-8 flag set ([zip.test.ts](../../../lib/export/zip.test.ts), PR #20).
- Judge an external reader by its exit code first, then its output: a report printed before a crash once passed (PR #20 review, F2).
- Run the readers with `LC_ALL=C.UTF-8`. In a bare container with no locale, bsdtar 3.7.2 skipped the UTF-8 name and exited 1 ([check-formats.ts](../../../scripts/check-formats.ts), PR #20).
- A CMYK JPEG in a PDF gets no pixel check: poppler and sharp manage colour differently (67,115,194 against 44,106,171), and that isn't inverted channels (PR #20).
- The ZIP's CRC-32 works 8 bytes per step (slicing by 8), and its output must stay byte-identical. A test checks it against zlib at every length from 0 to 64, at offsets 0 to 7, and on 1 MB ([zip.test.ts](../../../lib/export/zip.test.ts), PR #26).
- Metadata removal drops every C2PA carrier (JPEG APP11, PNG `caBX`, WebP `C2PA`), EXIF, XMP, IPTC and comments, and clears WebP's VP8X EXIF and XMP flags. It keeps the colour profile on purpose, because it decides the colours ([metadata-gates.test.ts](../../../lib/quality/metadata-gates.test.ts), PR #21).
- A cleaned JPEG keeps its orientation, so the EXIF it writes back records YCbCrPositioning, which Exif 2.32 requires for compressed images. It was missing (PR #21).
- A JFIF APP0 header can hold a thumbnail, a second small copy of the photo. It was kept whole and not reported. Now the header stays with a 0×0 thumbnail and the removal is reported ([jpeg.test.ts](../../../lib/metadata-removal/jpeg.test.ts) "drops the thumbnail inside the JFIF header, keeping the header", PR #21).
- A metadata fixture must contain its metadata before cleaning, or a fixture that was never written would pass the gate. 2 seeded faults slipped past the gate's first version before it was tightened, and PR #21's review added 8 more, among them a dropped colour profile that went unnoticed because no fixture had one (PR #21).
- `export_png` renders through librsvg, which ignores `clip-path="inset(...)"`, so rounded image corners come out square. This was measured against a control while decision 0001 was argued; it's a known defect, not fixed yet ([decision 0001](../../../docs/decisions/0001-server-png-rendering.md), PR #19).
- When two models argue a decision blind, check the record with a model of the other family from the moderator. PR #19's review found the record graded a claim against the wrong side and tallied one-sidedly (PR #19).

## Open questions

- PNG orientation: should `cleanPng` keep a PNG's orientation, as the JPEG path does, or accept the drop? Chromium turns a PNG by its `eXIf` orientation, and `cleanPng` drops `eXIf` with it, so a rotated PNG shows sideways after cleaning. It's the owner's call; the current behaviour stays until then.
- Server PNG rendering (decision 0001): should it be prototyped, and with which candidate? It's argued and recorded but not decided, and it's the owner's call. Until then, don't build toward one option.
- Do the YouTube preview layouts and text layout match a reference? Neither was studied against one: Home's thumbnail width needs a signed-in browser, and text layout has no spec, only Canva's and Konva's behaviour.
