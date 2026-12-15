import type Konva from "konva";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createOffscreenRenderer } from "@/components/editor/canvas/static-page";
import {
  createDocument,
  createMockupElement,
  createTextElement,
} from "@/lib/document/factories";
import { setAssetResolver } from "@/lib/editor/image-cache";
import { createEditorStore } from "@/lib/editor/store";
import type { EditorAsset, EditorStoreApi } from "@/lib/editor/store";
import { renderPage } from "@/lib/export/render-page";
import { DEFAULT_DEVICE } from "@/lib/mockups/catalog";
import { photoEffectsScheduler } from "@/lib/photo-effects/scheduler";

vi.mock(import("@/lib/export/render-page"), async (original) => ({
  ...(await original()),
  renderPage: vi.fn(() => Promise.resolve(new Blob(["page"]))),
}));

// Node has no Image: a stand-in that decodes at once
vi.stubGlobal(
  "Image",
  class {
    decoding = "auto";
    src = "";
    decoded = false;

    decode() {
      this.decoded = true;
      return Promise.resolve();
    }
  }
);
vi.stubGlobal("requestAnimationFrame", (draw: () => void) => {
  draw();
  return 0;
});

const PAGE = { height: 720, width: 1280 };

const asset = (id: string): EditorAsset => ({
  height: 600,
  id,
  name: id,
  sourceAssetId: null,
  url: `/api/assets/${id}`,
  variant: null,
  width: 800,
});

const editorWithout = (): EditorStoreApi =>
  createEditorStore({
    assets: [],
    designId: "d",
    document: createDocument(PAGE),
    hasThumbnail: true,
    libraryIds: [],
    name: "Design",
    role: "owner",
    viewer: null,
    visibility: "private",
  });

// Draws a mockup showing `assetId` off screen, returning the store its copy
// of the page drew with and the asset ids it held when the page was drawn
const drawOffscreen = async (
  editor: EditorStoreApi,
  assetId: string
): Promise<{ drawnWith: string[]; store: EditorStoreApi | undefined }> => {
  const stores: EditorStoreApi[] = [];
  let drawnWith: string[] = [];
  vi.mocked(renderPage).mockImplementationOnce(() => {
    drawnWith = (stores.at(-1)?.getState().assets ?? []).map(({ id }) => id);
    return Promise.resolve(new Blob(["page"]));
  });
  const render = createOffscreenRenderer(editor, (update) => {
    const page = update(null);
    if (page) {
      stores.push(page.store);
      page.onPage({} as Konva.Group);
    }
  });
  const document = {
    ...createDocument(PAGE),
    // A device the catalog knows: an unknown one draws a grey box, so its
    // picture isn't fetched
    elements: [createMockupElement(PAGE, DEFAULT_DEVICE, assetId, PAGE)],
  };
  await render(document, { format: "png", pixelRatio: 1 });
  return { drawnWith, store: stores.at(-1) };
};

afterEach(() => {
  setAssetResolver(null);
});

describe("off-screen pages", () => {
  it("draws a picture whose asset is looked up once the job starts", async () => {
    const editor = editorWithout();
    // useAssetResolver's lookup: what it finds lands in the editor's store
    setAssetResolver(async (ids) => {
      await Promise.resolve();
      editor.getState().addAssets(ids.map(asset));
    });

    const { drawnWith } = await drawOffscreen(editor, "fresh");

    expect(renderPage).toHaveBeenCalled();
    expect(drawnWith).toEqual(["fresh"]);
  });

  it("draws a picture whose lookup only succeeds while the page is prepared", async () => {
    const editor = editorWithout();
    // The first lookup (before the page's copy of the store is made) fails;
    // preparation looks the picture up again and finds it
    let lookups = 0;
    setAssetResolver(async (ids) => {
      lookups += 1;
      await Promise.resolve();
      if (lookups === 1) {
        throw new Error("lookup failed");
      }
      editor.getState().addAssets(ids.map(asset));
    });

    const { drawnWith, store } = await drawOffscreen(editor, "late");

    expect(lookups).toBe(2);
    expect(drawnWith).toEqual(["late"]);
    // The job is over: its copy no longer follows the editor
    editor.getState().addAssets([asset("after")]);
    editor.getState().markAssetsMissing(["gone-after"]);
    expect(store?.getState().assets.map(({ id }) => id)).toEqual(["late"]);
    expect(store?.getState().missingAssetIds).toEqual([]);
  });

  it("draws a picture the server doesn't have as missing, not loading", async () => {
    const editor = editorWithout();
    setAssetResolver(async (ids) => {
      await Promise.resolve();
      editor.getState().markAssetsMissing(ids);
    });

    const { store } = await drawOffscreen(editor, "gone");

    expect(store?.getState().missingAssetIds).toEqual(["gone"]);
  });

  it("doesn't wait on another page's stalled work", async () => {
    const editor = editorWithout();
    const render = createOffscreenRenderer(editor, (update) => {
      update(null)?.onPage({} as Konva.Group);
    });
    // Effects of a photo on the page on screen, whose picture stalled
    const stalled = {};
    photoEffectsScheduler.hold(stalled, "photo-on-the-page-on-screen");
    const textPage = {
      ...createDocument(PAGE),
      elements: [createTextElement("heading", PAGE)],
    };
    // Well within the 10 s each paint wait allows
    const giveUp = Promise.withResolvers<"waiting">();
    const timer = setTimeout(() => giveUp.resolve("waiting"), 1000);
    try {
      const outcome = await Promise.race([
        render(textPage, { format: "png", pixelRatio: 1 }).then(
          () => "drawn" as const
        ),
        giveUp.promise,
      ]);
      expect(outcome).toBe("drawn");
    } finally {
      clearTimeout(timer);
      photoEffectsScheduler.release(stalled);
    }
  });
});
