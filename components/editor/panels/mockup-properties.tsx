"use client";

import {
  RiCropLine,
  RiDeleteBin2Line,
  RiImageAddLine,
  RiImageEditLine,
  RiUploadCloud2Line,
} from "@remixicon/react";
import { useEffect, useRef } from "react";

import { startCropping } from "@/components/editor/canvas/mockup-crop-controls";
import {
  useEditor,
  useEditorStoreApi,
} from "@/components/editor/editor-store-context";
import { DeleteImageEverywhere } from "@/components/editor/panels/delete-image-everywhere";
import {
  DEVICE_GROUPS,
  DevicePreviews,
} from "@/components/editor/panels/mockups-panel";
import { PanelSection } from "@/components/editor/panels/panel-section";
import { PhotoEffectsProperties } from "@/components/editor/panels/photo-effects-properties";
import { Button } from "@/components/ui/button";
import {
  requestSidebarTab,
  syncPictureTarget,
  usePictureTarget,
} from "@/hooks/use-sidebar-tab";
import { useUpload } from "@/hooks/use-upload";
import type { MockupElement } from "@/lib/document/schema";
import { findElement } from "@/lib/editor/document-ops";
import { clearMockup, switchDevice } from "@/lib/editor/mockups";
import { STARTS_ADJUSTING } from "@/lib/editor/panel-adjusting";
import { takesPicture } from "@/lib/editor/photo-drop";
import { selectDocument } from "@/lib/editor/store";
import type { EditorStore, EditorStoreApi } from "@/lib/editor/store";
import { changeAfterAdjusting } from "@/lib/mockups/adjust-picture";
import { findDevice } from "@/lib/mockups/catalog";
import type { DeviceMockup } from "@/lib/mockups/catalog";
import { UPLOAD_MIME_TYPES } from "@/lib/storage/keys";

const ACCEPT = Object.keys(UPLOAD_MIME_TYPES).join(",");

// The sidebar tab "Replace picture" opens
const UPLOADS_TAB = "uploads";

const choosePicture = (store: EditorStoreApi, id: string) => {
  store.getState().finishCrop(true);
  requestSidebarTab(UPLOADS_TAB, id);
};

export const MockupPictureProperties = ({
  element,
}: {
  element: MockupElement;
}) => {
  const store = useEditorStoreApi();
  const device = findDevice(element.deviceId);
  const { assetId, locked } = element;
  // Adjusting needs the picture's size, from its asset
  const known = useEditor(
    (state) =>
      assetId !== null && state.assets.some((asset) => asset.id === assetId)
  );
  const filled = assetId !== null;

  const remove = () =>
    changeAfterAdjusting(store, (doc) => clearMockup(doc, element.id));

  return (
    <>
      <PanelSection title="Mockup">
        {device ? null : (
          <p className="text-muted-foreground text-xs">
            This mockup’s device ({element.deviceId}) isn’t available here. Pick
            a device below to show it.
          </p>
        )}
        {filled ? (
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={locked || !(device && known)}
              onClick={() => startCropping(store, element.id)}
              {...{ [STARTS_ADJUSTING]: "" }}
            >
              <RiCropLine data-icon="inline-start" />
              Adjust picture
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={locked}
              onClick={() => choosePicture(store, element.id)}
            >
              <RiImageEditLine data-icon="inline-start" />
              Replace picture
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="col-span-2"
              disabled={locked}
              onClick={remove}
            >
              <RiDeleteBin2Line data-icon="inline-start" />
              Remove picture
            </Button>
          </div>
        ) : (
          <Button
            variant="outline"
            size="sm"
            disabled={locked}
            onClick={() => choosePicture(store, element.id)}
          >
            <RiImageAddLine data-icon="inline-start" />
            Add picture
          </Button>
        )}
        <p className="text-muted-foreground text-xs">
          {filled
            ? "Double-click the mockup to adjust its picture."
            : "Choose Add picture to use an upload or a file from your device."}
        </p>
      </PanelSection>
      {/* An admin's Delete for everyone, as images and frames have it: an
          upload shown only in a mockup can be taken down too */}
      {assetId ? <DeleteImageEverywhere assetId={assetId} /> : null}
    </>
  );
};

export const MockupAppearanceProperties = ({
  element,
}: {
  element: MockupElement;
}) => {
  const store = useEditorStoreApi();
  const device = findDevice(element.deviceId);
  const { locked } = element;
  // Same centre and width; the picture covers the new screen. The device
  // showing stays as it is, framing and all. These keep an adjustment of
  // the picture under way first, so cancelling it leaves them.
  const switchTo = (next: DeviceMockup) => {
    if (next.id === device?.id) {
      return;
    }
    changeAfterAdjusting(store, (doc) => switchDevice(doc, element.id, next));
  };

  return (
    <>
      {device ? <PhotoEffectsProperties element={element} /> : null}
      <PanelSection title="Device">
        {DEVICE_GROUPS.map((group) => (
          <DevicePreviews
            key={group.kind}
            devices={group.devices}
            disabled={locked}
            label={group.title}
            selectedId={device?.id}
            onPick={switchTo}
          />
        ))}
      </PanelSection>
    </>
  );
};

const isMockupIn = (state: EditorStore) => (id: string) =>
  findElement(selectDocument(state), id)?.type === "mockup";

// The mockup Uploads is picking a picture for: the one whose "Replace
// picture" (or "Add picture") opened it, for as long as it stays the only
// thing selected. Selecting anything else ends it for good, as leaving the
// tab does (the sidebar and the phone's tab bar end it there).
export const useMockupPictureTarget = (): MockupElement | undefined => {
  const store = useEditorStoreApi();
  const mockupId = usePictureTarget();
  useEffect(() => {
    if (mockupId === null) {
      return;
    }
    const check = () => {
      const state = store.getState();
      syncPictureTarget(state.selectedIds, isMockupIn(state));
    };
    check();
    return store.subscribe(check);
  }, [mockupId, store]);
  return useEditor((state) => {
    const [id, ...others] = state.selectedIds;
    if (mockupId === null || id !== mockupId || others.length > 0) {
      return;
    }
    const element = findElement(selectDocument(state), mockupId);
    return element?.type === "mockup" ? element : undefined;
  });
};

// Stay within the existing tool row. Selecting a device on touch-down
// must not change the workspace height and refit the page under a finger.
export const MobileAddPicture = () => {
  const store = useEditorStoreApi();
  const target = usePictureTarget();
  const mockupId = useEditor((state) => {
    const [id] = state.selectedIds;
    if (!id || state.selectedIds.length !== 1 || id === target) {
      return null;
    }
    const element = findElement(selectDocument(state), id);
    return element?.type === "mockup" &&
      element.visible &&
      !element.locked &&
      !element.assetId
      ? id
      : null;
  });
  return mockupId ? (
    <Button
      size="lg"
      className="ml-1"
      onClick={() => choosePicture(store, mockupId)}
    >
      <RiImageAddLine data-icon="inline-start" />
      Add picture
    </Button>
  ) : null;
};

// Over the Uploads panel while it picks a picture for a mockup: how to put
// one on it, and a button that uploads one straight onto it (a phone can't
// drag from the panel, but tapping a picture below fills it too). A hidden
// mockup takes a picture from here but can't be dropped on.
export const MockupPictureHint = () => {
  const mockup = useMockupPictureTarget();
  const upload = useUpload();
  const inputRef = useRef<HTMLInputElement>(null);

  if (!mockup) {
    return null;
  }
  const takes = takesPicture(mockup, "panel");
  let hint = "Unlock the mockup to put a picture on it.";
  if (takes) {
    hint = mockup.visible
      ? "Click a picture below to put it on the mockup, or upload one for it."
      : "Click a picture below to put it on the hidden mockup, or upload one for it.";
  }
  return (
    <div className="bg-muted flex flex-col gap-2 rounded-xl p-3">
      <p className="text-sm">{hint}</p>
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        className="sr-only"
        aria-label="Upload a picture for the mockup"
        onChange={(event) => {
          const [file] = event.target.files ?? [];
          // Reset so picking the same file again still fires onChange
          event.target.value = "";
          if (file) {
            upload([file], undefined, mockup.id).catch(() => null);
          }
        }}
      />
      <Button
        variant="outline"
        size="sm"
        disabled={!takes}
        onClick={() => inputRef.current?.click()}
      >
        <RiUploadCloud2Line data-icon="inline-start" />
        Upload a picture
      </Button>
    </div>
  );
};
