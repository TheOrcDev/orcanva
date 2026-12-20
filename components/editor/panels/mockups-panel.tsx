"use client";

import Image from "next/image";

import {
  useEditor,
  useEditorStoreApi,
} from "@/components/editor/editor-store-context";
import { PanelSection } from "@/components/editor/panels/panel-section";
import { useInsertElement } from "@/hooks/use-insert-element";
import { useIsMobile } from "@/hooks/use-mobile";
import { createMockupElement } from "@/lib/document/factories";
import type { ImageElement } from "@/lib/document/schema";
import { findElement } from "@/lib/editor/document-ops";
import { mockupDropsLook, mockupFromImage } from "@/lib/editor/mockups";
import { selectDocument } from "@/lib/editor/store";
import type { EditorStore, EditorStoreApi } from "@/lib/editor/store";
import { changeAfterAdjusting } from "@/lib/mockups/adjust-picture";
import { DEVICES } from "@/lib/mockups/catalog";
import type { DeviceKind, DeviceMockup } from "@/lib/mockups/catalog";

const GROUPS: readonly { kind: DeviceKind; title: string }[] = [
  { kind: "phone", title: "Phones" },
  { kind: "laptop", title: "Laptops" },
];

// The catalog's devices by kind, in catalog order, leaving out empty kinds
export const DEVICE_GROUPS = GROUPS.flatMap((group) => {
  const devices = DEVICES.filter((device) => device.kind === group.kind);
  return devices.length > 0 ? [{ ...group, devices }] : [];
});

// Each device's preview (the device with its sample screen) as a button
// named after it. `selectedId` marks the current one, for a picker.
export const DevicePreviews = ({
  devices,
  disabled = false,
  label,
  onPick,
  selectedId,
}: {
  devices: readonly DeviceMockup[];
  disabled?: boolean;
  label: string;
  onPick: (device: DeviceMockup) => void;
  selectedId?: string;
}) => (
  <ul className="grid grid-cols-2 gap-2" aria-label={label}>
    {devices.map((device) => (
      <li key={device.id}>
        <button
          type="button"
          className="bg-muted hover:ring-ring focus-visible:ring-ring aria-pressed:ring-primary flex w-full flex-col items-center gap-1 rounded-xl p-2 transition-shadow outline-none hover:ring-2 focus-visible:ring-2 disabled:pointer-events-none disabled:opacity-50 aria-pressed:ring-2"
          aria-pressed={
            selectedId === undefined ? undefined : selectedId === device.id
          }
          disabled={disabled}
          onClick={() => onPick(device)}
        >
          <span className="relative block aspect-square w-full">
            <Image
              src={device.preview}
              alt=""
              fill
              unoptimized
              sizes="128px"
              className="pointer-events-none object-contain"
            />
          </span>
          <span className="text-xs">{device.label}</span>
        </button>
      </li>
    ))}
  </ul>
);

// The one image selected, when it can become a mockup
const selectedImage = (state: EditorStore): ImageElement | undefined => {
  const [id, ...others] = state.selectedIds;
  if (!id || others.length > 0) {
    return undefined;
  }
  const element = findElement(selectDocument(state), id);
  return element?.type === "image" && !element.locked ? element : undefined;
};

// Puts the image `imageId` on `device`, as an undo step of its own after a
// crop under way. The mockup keeps the image's id, so it stays selected.
// The image is checked again once the crop is kept (`mockupFromImage`): a
// collaborator's lock, held back during the crop, lands first and stops it.
export const putImageOnDevice = (
  store: EditorStoreApi,
  imageId: string,
  device: DeviceMockup
) =>
  changeAfterAdjusting(store, (doc) => mockupFromImage(doc, imageId, device));

// The Mockups tab: a device to add to the page, or to put the selected
// image on
export const MockupsPanel = () => {
  const store = useEditorStoreApi();
  const insert = useInsertElement();
  const image = useEditor(selectedImage);

  const isMobile = useIsMobile();
  let hint = isMobile
    ? "Pick a device, then tap Edit and Add picture. You can also select an image on the page first."
    : "Pick a device, then choose Add picture. You can also select an image on the page first.";
  if (image) {
    hint = mockupDropsLook(image)
      ? "Pick a device to put the selected image on its screen. The device shows the picture without its mirroring or filter."
      : "Pick a device to put the selected image on its screen.";
  }

  const pick = (device: DeviceMockup) => {
    if (image) {
      putImageOnDevice(store, image.id, device);
      return;
    }
    insert((page) => createMockupElement(page, device));
  };

  return (
    <>
      <p className="text-muted-foreground text-xs" aria-live="polite">
        {hint}
      </p>
      {DEVICE_GROUPS.map((group) => (
        <PanelSection key={group.kind} title={group.title}>
          <DevicePreviews
            devices={group.devices}
            label={group.title}
            onPick={pick}
          />
        </PanelSection>
      ))}
    </>
  );
};
