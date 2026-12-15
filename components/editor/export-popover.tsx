"use client";

import { RiDownload2Line } from "@remixicon/react";
import { useId, useState, useTransition } from "react";

import { usePageNodeRef } from "@/components/editor/canvas-context";
import { usePageRenderer } from "@/components/editor/canvas/static-page";
import type { RenderOffscreen } from "@/components/editor/canvas/static-page";
import {
  useEditor,
  useEditorStoreApi,
} from "@/components/editor/editor-store-context";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Slider } from "@/components/ui/slider";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { canExportAt, slugify } from "@/lib/document/geometry";
import { selectDocument } from "@/lib/editor/store";
import type { EditorStoreApi } from "@/lib/editor/store";
import { drawDownloadPages } from "@/lib/export/draw-pages";
import { nextFrame, prepareForRender } from "@/lib/export/prepare";
import {
  EXPORT_EXTENSIONS,
  downloadBlob,
  renderPage,
} from "@/lib/export/render-page";
import type { ExportFormat, RenderOptions } from "@/lib/export/render-page";
import { formatSize } from "@/lib/format";
import { UnreadyPageError } from "@/lib/mockups/undrawn";

type DownloadFormat = ExportFormat | "pdf";
type PageScope = "this" | "all";

const FORMATS: { value: DownloadFormat; label: string }[] = [
  { label: "PNG", value: "png" },
  { label: "JPG", value: "jpeg" },
  { label: "WebP", value: "webp" },
  { label: "PDF", value: "pdf" },
];

const SCOPES: { value: PageScope; label: string }[] = [
  { label: "This page", value: "this" },
  { label: "All pages", value: "all" },
];

const MULTIPLIERS = [1, 2];
// A PDF's pages are pictures at twice their size (about 190 dpi), unless
// that's more than a download may draw
const PDF_MULTIPLIER = 2;

const isFormat = (value: unknown): value is DownloadFormat =>
  FORMATS.some((format) => format.value === value);

const isScope = (value: unknown): value is PageScope =>
  SCOPES.some((scope) => scope.value === value);

// "-01", "-02", … for one of several pages
const pageSuffix = (index: number) => `-${String(index + 1).padStart(2, "0")}`;

const bytesOf = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());

// The ZIP and PDF writers load only when a download needs them
const loadZip = () => import("@/lib/export/zip");
const loadPdf = () => import("@/lib/export/pdf");

// Draws the page on screen, or every page, and downloads them: one picture
// as it is, several in a ZIP, or all in a PDF. `onPage` hears which page of
// several is being drawn.
const downloadPages = async ({
  allPages,
  format,
  node,
  onPage,
  quality,
  render,
  size,
  store,
  transparent,
}: {
  allPages: boolean;
  format: DownloadFormat;
  node: Parameters<typeof renderPage>[0];
  onPage: (progress: { done: number; total: number } | null) => void;
  quality: number;
  render: RenderOffscreen;
  size: number;
  store: EditorStoreApi;
  transparent: boolean;
}): Promise<void> => {
  const state = store.getState();
  const { height, width } = selectDocument(state);
  const name = slugify(state.name);
  // Each page is prepared once: the one on screen just before it's drawn
  // from the canvas, the others by the off-screen render
  const drawPages = (options: RenderOptions) =>
    drawDownloadPages(() => store.getState(), allPages, {
      drawActive: (document) => renderPage(node, document, options),
      drawOffscreen: (document) => render(document, options),
      frame: nextFrame,
      onPage: (index, total) =>
        onPage(total > 1 ? { done: index, total } : null),
      prepare: prepareForRender,
    });

  if (format === "pdf") {
    const ratio = canExportAt({ height, width }, PDF_MULTIPLIER)
      ? PDF_MULTIPLIER
      : 1;
    const blobs = await drawPages({
      failOnUnready: true,
      format: "jpeg",
      pixelRatio: ratio,
      quality: quality / 100,
    });
    const { PT_PER_PX, pdfBlob } = await loadPdf();
    const pdfPages = await Promise.all(
      blobs.map(async (blob) => ({
        height: height * PT_PER_PX,
        jpeg: await bytesOf(blob),
        width: width * PT_PER_PX,
      }))
    );
    downloadBlob(
      pdfBlob(pdfPages, { title: state.name }),
      `${name}-${width}x${height}.pdf`
    );
    return;
  }

  const blobs = await drawPages({
    failOnUnready: true,
    format,
    pixelRatio: size,
    quality: format === "png" ? undefined : quality / 100,
    transparent,
  });
  const pixels = `${width * size}x${height * size}`;
  const extension = EXPORT_EXTENSIONS[format];
  const [only] = blobs;
  if (blobs.length === 1 && only) {
    downloadBlob(only, `${name}-${pixels}.${extension}`);
    return;
  }
  const { zipBlob } = await loadZip();
  const files = await Promise.all(
    blobs.map(async (blob, index) => ({
      data: await bytesOf(blob),
      name: `${name}-${pixels}${pageSuffix(index)}.${extension}`,
    }))
  );
  downloadBlob(zipBlob(files), `${name}-${pixels}.zip`);
};

// Compact (phones): the button is just its icon
export const ExportPopover = ({ compact = false }: { compact?: boolean }) => {
  const id = useId();
  const store = useEditorStoreApi();
  const pageNodeRef = usePageNodeRef();
  const render = usePageRenderer();
  const width = useEditor((state) => selectDocument(state).width);
  const height = useEditor((state) => selectDocument(state).height);
  const pageCount = useEditor((state) => state.pages.length);
  const [format, setFormat] = useState<DownloadFormat>("png");
  const [scope, setScope] = useState<PageScope>("this");
  const [quality, setQuality] = useState(92);
  const [multiplier, setMultiplier] = useState(1);
  const [transparent, setTransparent] = useState(false);
  const [isExporting, startExport] = useTransition();
  // Which page is being drawn, while several are
  const [progress, setProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);

  const page = { height, width };
  const isPdf = format === "pdf";
  const effectiveMultiplier = canExportAt(page, multiplier) ? multiplier : 1;
  const supportsTransparency = format === "png" || format === "webp";
  const allPages = pageCount > 1 && scope === "all";

  const download = () => {
    startExport(async () => {
      const node = pageNodeRef.current;
      if (!node) {
        return;
      }
      try {
        await downloadPages({
          allPages,
          format,
          node,
          onPage: setProgress,
          quality,
          render,
          size: effectiveMultiplier,
          store,
          transparent: supportsTransparency && transparent,
        });
      } catch (error) {
        toast.add({
          // Say why when a picture isn't ready: still loading (try again),
          // failed, or a mockup this browser couldn't draw
          description:
            error instanceof UnreadyPageError ? error.message : undefined,
          title: "Export failed",
          type: "error",
        });
      }
      setProgress(null);
    });
  };

  const label = FORMATS.find((item) => item.value === format)?.label;
  let action = `Download ${label}`;
  if (allPages && !isPdf) {
    action = `Download ${pageCount} ${label}s (ZIP)`;
  }

  return (
    <Popover>
      <PopoverTrigger
        render={<Button size={compact ? "icon-lg" : "default"} />}
      >
        <RiDownload2Line data-icon="inline-start" />
        {compact ? <span className="sr-only">Download</span> : "Download"}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80">
        <PopoverHeader>
          <PopoverTitle>Download</PopoverTitle>
          <PopoverDescription>
            {isPdf
              ? "Each page as a sharp picture, at twice its pixel size."
              : "Exported at exact pixel size from the canvas."}
          </PopoverDescription>
        </PopoverHeader>
        <FieldGroup>
          {pageCount > 1 ? (
            <Field>
              <FieldLabel>Pages</FieldLabel>
              <ToggleGroup
                variant="outline"
                value={[scope]}
                onValueChange={(value) => {
                  const [next] = value;
                  if (isScope(next)) {
                    setScope(next);
                  }
                }}
              >
                {SCOPES.map((item) => (
                  <ToggleGroupItem key={item.value} value={item.value}>
                    {item.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              {scope === "all" && !isPdf ? (
                <FieldDescription>
                  One file per page, together in a ZIP.
                </FieldDescription>
              ) : null}
            </Field>
          ) : null}
          <Field>
            <FieldLabel>File type</FieldLabel>
            <ToggleGroup
              variant="outline"
              value={[format]}
              onValueChange={(value) => {
                const [next] = value;
                if (isFormat(next)) {
                  setFormat(next);
                }
              }}
            >
              {FORMATS.map((item) => (
                <ToggleGroupItem key={item.value} value={item.value}>
                  {item.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </Field>
          {isPdf ? null : (
            <Field>
              <FieldLabel>Size</FieldLabel>
              <ToggleGroup
                variant="outline"
                value={[String(effectiveMultiplier)]}
                onValueChange={(value) => {
                  const next = Number(value[0]);
                  if (MULTIPLIERS.includes(next)) {
                    setMultiplier(next);
                  }
                }}
              >
                {MULTIPLIERS.map((item) => (
                  <ToggleGroupItem
                    key={item}
                    value={String(item)}
                    disabled={!canExportAt(page, item)}
                  >
                    {item}× · {formatSize(width * item, height * item)}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </Field>
          )}
          {format === "png" ? null : (
            <Field>
              <div className="flex items-center justify-between">
                <FieldLabel>Quality</FieldLabel>
                <span className="text-muted-foreground text-xs tabular-nums">
                  {quality}%
                </span>
              </div>
              <Slider
                aria-label="Quality"
                value={[quality]}
                min={40}
                max={100}
                onValueChange={(value) =>
                  setQuality(
                    typeof value === "number" ? value : (value[0] ?? 92)
                  )
                }
              />
            </Field>
          )}
          {supportsTransparency ? (
            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor={`${id}-transparent`}>
                  Transparent background
                </FieldLabel>
                <FieldDescription>Leave out the page fill.</FieldDescription>
              </FieldContent>
              <Switch
                id={`${id}-transparent`}
                checked={transparent}
                onCheckedChange={setTransparent}
              />
            </Field>
          ) : null}
          <Button disabled={isExporting} onClick={download}>
            {isExporting ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <RiDownload2Line data-icon="inline-start" />
            )}
            {progress
              ? `Drawing page ${progress.done + 1} of ${progress.total}…`
              : action}
          </Button>
        </FieldGroup>
      </PopoverContent>
    </Popover>
  );
};
