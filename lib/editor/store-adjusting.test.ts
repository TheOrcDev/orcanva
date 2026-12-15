import { describe, expect, it } from "vitest";

import { createBoxElement, createDocument } from "@/lib/document/factories";
import { updateElement } from "@/lib/editor/document-ops";
import { createEditorStore, selectDocument } from "@/lib/editor/store";

const PAGE = { height: 720, width: 1280 };

const box = (id: string, x = 0) => ({
  ...createBoxElement("rect", PAGE),
  id,
  x,
});

// One page holding a and b, as the server has them
const setup = () => {
  const document = { ...createDocument(PAGE), elements: [box("a"), box("b")] };
  return createEditorStore({
    assets: [],
    designId: "d",
    document,
    hasThumbnail: false,
    libraryIds: [],
    name: "Test",
    pages: [
      { document, id: "d", position: "a0", positions: { a: "a0", b: "a1" } },
    ],
    role: "owner",
    viewer: null,
    visibility: "public",
  });
};

type Store = ReturnType<typeof setup>;

const xOf = (store: Store, id: string) =>
  selectDocument(store.getState()).elements.find((element) => element.id === id)
    ?.x;

const moveTo = (store: Store, id: string, x: number) =>
  store.getState().change((doc) => updateElement(doc, id, { x }));

// Someone else moves a
const remoteMove = (store: Store, x: number) =>
  store.getState().applyLiveElements([
    { data: box("a", x), id: "a", page_id: "d", position: "a0" },
    { data: box("b"), id: "b", page_id: "d", position: "a1" },
  ]);

describe("starting an adjustment while another is under way", () => {
  it("keeps and lets go of the first crop, so others' moves of it show", () => {
    const store = setup();
    store.getState().startCrop("a");
    store.getState().startCrop("b");

    expect(store.getState().cropTargetId).toBe("b");
    expect([...store.getState().held]).toEqual(["b"]);
    remoteMove(store, 40);
    expect(xOf(store, "a")).toBe(40);

    store.getState().finishCrop(true);
    expect(store.getState().held.size).toBe(0);
  });

  it("makes each crop an undo step of its own", () => {
    const store = setup();
    store.getState().startCrop("a");
    moveTo(store, "a", 5);
    store.getState().startCrop("b");
    moveTo(store, "b", 7);
    store.getState().finishCrop(true);

    store.getState().undo();
    expect(xOf(store, "b")).toBe(0);
    expect(xOf(store, "a")).toBe(5);
    store.getState().undo();
    expect(xOf(store, "a")).toBe(0);
    store.getState().redo();
    expect(xOf(store, "a")).toBe(5);
    expect(xOf(store, "b")).toBe(0);
  });

  it("cancelling the second crop leaves the first one kept", () => {
    const store = setup();
    store.getState().startCrop("a");
    moveTo(store, "a", 5);
    store.getState().startCrop("b");
    moveTo(store, "b", 7);
    store.getState().finishCrop(false);

    expect(xOf(store, "a")).toBe(5);
    expect(xOf(store, "b")).toBe(0);
    expect(store.getState().held.size).toBe(0);
  });

  it("leaves a crop of the same element running as it is", () => {
    const store = setup();
    store.getState().startCrop("a");
    moveTo(store, "a", 5);
    store.getState().startCrop("a");
    moveTo(store, "a", 6);

    expect([...store.getState().held]).toEqual(["a"]);
    expect(store.getState().history.past).toHaveLength(0);
    // One transaction: cancelling takes back both moves
    store.getState().finishCrop(false);
    expect(xOf(store, "a")).toBe(0);
    expect(store.getState().held.size).toBe(0);
  });

  it("lets go of the image the magic eraser was on when it opens on another", () => {
    const store = setup();
    store.getState().startErase("a");
    store.getState().startErase("b");

    expect(store.getState().eraseTargetId).toBe("b");
    expect([...store.getState().held]).toEqual(["b"]);
    remoteMove(store, 40);
    expect(xOf(store, "a")).toBe(40);

    store.getState().finishErase();
    expect(store.getState().held.size).toBe(0);
  });
});
