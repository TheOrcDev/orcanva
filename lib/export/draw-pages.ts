import type { DesignDocument } from "@/lib/document/schema";

interface DownloadPage {
  document: DesignDocument;
  id: string;
}

// What a download reads from the editor
interface DownloadState {
  activePageId: string;
  pages: readonly { id: string; doc: { document: DesignDocument } }[];
  setEditingText: (id: null) => void;
}

interface DrawSteps {
  // Waits a frame, for the canvas to show what just changed
  frame: () => Promise<unknown>;
  // Loads and paints what a page draws (`prepareForRender`)
  prepare: (document: DesignDocument) => Promise<void>;
  // Draws the page on screen from the canvas, once it's prepared
  drawActive: (document: DesignDocument) => Promise<Blob>;
  // Draws another page off screen, which prepares it itself
  drawOffscreen: (document: DesignDocument) => Promise<Blob>;
  // Hears which page is being drawn
  onPage: (index: number, total: number) => void;
}

// Draws the page on screen, or every page, one at a time, each prepared
// once. Ending an in-progress text edit commits it; a frame passes so the
// canvas shows it before the pages are read.
export const drawDownloadPages = async (
  getState: () => DownloadState,
  allPages: boolean,
  steps: DrawSteps
): Promise<Blob[]> => {
  getState().setEditingText(null);
  await steps.frame();
  const state = getState();
  const pages: DownloadPage[] = (
    allPages
      ? state.pages
      : state.pages.filter((item) => item.id === state.activePageId)
  ).map((item) => ({ document: item.doc.document, id: item.id }));

  const blobs: Blob[] = [];
  for (const [index, page] of pages.entries()) {
    steps.onPage(index, pages.length);
    if (page.id === getState().activePageId) {
      // oxlint-disable-next-line no-await-in-loop -- one page at a time
      await steps.prepare(page.document);
      // oxlint-disable-next-line no-await-in-loop -- one page at a time
      blobs.push(await steps.drawActive(page.document));
    } else {
      // oxlint-disable-next-line no-await-in-loop -- one page at a time
      blobs.push(await steps.drawOffscreen(page.document));
    }
  }
  return blobs;
};
