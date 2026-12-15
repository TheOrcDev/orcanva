"use client";

import { useEffect, useRef } from "react";

import { useEditorStoreApi } from "@/components/editor/editor-store-context";
import { toast } from "@/components/ui/toast";
import { createMockupElement } from "@/lib/document/factories";
import { insertElement } from "@/lib/editor/document-ops";
import { stopIfOutdated } from "@/lib/editor/outdated";
import type { EditorStoreApi } from "@/lib/editor/store";
import { selectDocument } from "@/lib/editor/store";
import type { DeviceMockup } from "@/lib/mockups/catalog";
import type { MockupHandoff } from "@/lib/mockups/handoff";
import {
  arrivingHandoff,
  hasHandoffParams,
} from "@/lib/mockups/handoff-arrival";
import { openMockupOf, putHandoffPicture } from "@/lib/mockups/handoff-target";
import type { HandoffTarget } from "@/lib/mockups/handoff-target";
import { HANDOFF_PARAM, MOCKUP_PARAM } from "@/lib/routes";
import { UploadError, prepareImage } from "@/lib/upload/prepare-image";
import { uploadImage } from "@/lib/upload/upload-images";

// An empty mockup to put the picture on: the page's own when it has one (a
// design made by "New design" on the mockups page), a new one in the middle
// otherwise. Returns where it is, for the picture to go there once it's
// uploaded, whatever page is on screen by then.
const placeMockup = (
  store: EditorStoreApi,
  device: DeviceMockup
): HandoffTarget => {
  const state = store.getState();
  const document = selectDocument(state);
  const pageId = state.activePageId;
  const existing = openMockupOf(document, device.id);
  if (existing) {
    state.select([existing.id]);
    return { deviceId: device.id, mockupId: existing.id, pageId };
  }
  const element = createMockupElement(
    { height: document.height, width: document.width },
    device
  );
  state.change((doc) => insertElement(doc, element));
  state.select([element.id]);
  return { deviceId: device.id, mockupId: element.id, pageId };
};

// Uploads the stashed picture into the design and puts it on the target
// mockup, or a new one beside it when that changed meanwhile
// (putHandoffPicture), as one undo step
const fillFromHandoff = async (
  store: EditorStoreApi,
  device: DeviceMockup,
  target: HandoffTarget,
  handoff: MockupHandoff
) => {
  store.getState().adjustUploads(1);
  try {
    const file = new File([handoff.blob], handoff.name, {
      type: handoff.blob.type,
    });
    const prepared = await prepareImage(file);
    const asset = await uploadImage(prepared, store.getState().designId);
    store.getState().addAsset(asset);
    putHandoffPicture(store, target, device, {
      assetId: asset.id,
      crop: handoff.crop,
      photo: { height: asset.height, width: asset.width },
    });
  } catch (error) {
    // After a deploy the reload prompt says it all
    if (stopIfOutdated(store, error)) {
      return;
    }
    toast.add({
      description:
        error instanceof UploadError
          ? error.message
          : "Drop it on the mockup to try again.",
      title: "Could not add your picture",
      type: "error",
    });
  } finally {
    store.getState().adjustUploads(-1);
  }
};

// Only a handoff the mockups page stashed under this URL's token changes
// the design (arrivingHandoff): a link alone, or one whose stash is gone,
// stale or for another device, does nothing. Another tab's stash for the
// same device stays for its own design.
const handOver = async (store: EditorStoreApi, search: URLSearchParams) => {
  const arrival = await arrivingHandoff(search);
  if (!arrival) {
    return;
  }
  const target = placeMockup(store, arrival.device);
  if (arrival.picture) {
    await fillFromHandoff(store, arrival.device, target, arrival.picture);
  }
};

// ?mockup=<device id>&handoff=<token> from "Use in a design" on the mockups
// page: puts the picture stashed under that token on the page's empty
// mockup of that device (or a new one), or just that empty mockup when the
// stash holds the device without a picture. The parameters go at once,
// without a navigation, so a reload doesn't add another, and they go
// whatever they hold.
export const useMockupHandoff = () => {
  const store = useEditorStoreApi();
  // Once per editor, Strict Mode's second effect run included
  const handled = useRef(false);

  useEffect(() => {
    if (handled.current) {
      return;
    }
    handled.current = true;
    const url = new URL(window.location.href);
    if (!hasHandoffParams(url.searchParams)) {
      return;
    }
    const search = new URLSearchParams(url.searchParams);
    url.searchParams.delete(MOCKUP_PARAM);
    url.searchParams.delete(HANDOFF_PARAM);
    window.history.replaceState(null, "", url);
    handOver(store, search).catch(() => null);
  }, [store]);
};
