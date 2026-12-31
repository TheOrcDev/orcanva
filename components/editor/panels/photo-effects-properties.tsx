"use client";

import { useEffect, useMemo, useRef } from "react";

import { useEditor } from "@/components/editor/editor-store-context";
import { ColorPicker } from "@/components/editor/panels/color-picker";
import { EffectToggle } from "@/components/editor/panels/effect-toggle";
import { PanelSection } from "@/components/editor/panels/panel-section";
import { TransactionSlider } from "@/components/editor/panels/transaction-slider";
import { useAssetImage } from "@/hooks/use-asset-image";
import { useDeviceImages } from "@/hooks/use-mockup-canvas";
import { useUpdateElement } from "@/hooks/use-selected-element";
import {
  MAX_PHOTO_EFFECT_SIZE,
  MAX_PHOTO_EFFECT_OFFSET,
} from "@/lib/document/schema";
import type {
  ImageCrop,
  EffectElement,
  MockupElement,
} from "@/lib/document/schema";
import type { DeviceMockup } from "@/lib/mockups/catalog";
import { findDevice } from "@/lib/mockups/catalog";
import { deviceCrop } from "@/lib/mockups/device-box";
import { createMockupPreview } from "@/lib/mockups/paint";
import { DEFAULT_EFFECTS, effectsAtSize } from "@/lib/photo-effects/geometry";
import { photoClip, effectSource } from "@/lib/photo-effects/mask";
import type { PhotoClip } from "@/lib/photo-effects/mask";
import {
  PHOTO_EFFECT_PRESETS,
  matchingPreset,
  presetEffects,
} from "@/lib/photo-effects/presets";
import type { PhotoEffectPreset } from "@/lib/photo-effects/presets";
import {
  EFFECT_PREVIEW_SIZE,
  drawEffectsPreview,
} from "@/lib/photo-effects/preview";
import type { PreviewPhoto } from "@/lib/photo-effects/preview";

const px = (value: number) => `${Math.round(value)}px`;

// Sliders reach a share of the photo's shorter side, and always as far as
// the current value (a photo scaled down keeps its thick outline)
const sliderMax = (
  side: number,
  share: number,
  value: number,
  limit = MAX_PHOTO_EFFECT_SIZE
) =>
  Math.min(
    limit,
    Math.max(10, Math.round(side * share), Math.ceil(Math.abs(value)))
  );

type TilePhoto = PreviewPhoto | (() => PreviewPhoto) | null;

const PresetTile = ({
  photo,
  preset,
  pressed,
  onPick,
}: {
  photo: TilePhoto;
  preset: PhotoEffectPreset;
  pressed: boolean;
  onPick: () => void;
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas && photo) {
      drawEffectsPreview(
        canvas,
        typeof photo === "function" ? photo() : photo,
        preset.effects
      );
    } else if (canvas) {
      canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    }
  }, [photo, preset]);

  return (
    <button
      type="button"
      aria-pressed={pressed}
      className="group flex min-w-0 flex-col gap-1 rounded-md text-xs"
      onClick={onPick}
    >
      <canvas
        ref={canvasRef}
        aria-hidden
        width={EFFECT_PREVIEW_SIZE}
        height={EFFECT_PREVIEW_SIZE}
        className="bg-muted ring-foreground/15 group-hover:ring-ring group-aria-pressed:ring-ring aspect-square w-full rounded-md ring-1 transition-shadow group-hover:ring-2 group-aria-pressed:ring-2"
      />
      <span className="text-muted-foreground group-aria-pressed:text-foreground truncate">
        {preset.name}
      </span>
    </button>
  );
};

// The photo as the page shows it (crop, flips, shape), for the tiles. It
// changes only when those do, so editing effects doesn't redraw them.
const usePreviewPhoto = (element: EffectElement): PreviewPhoto | null => {
  const { assetId, crop, flipX, flipY } = effectSource(element);
  const url = useEditor((state) =>
    assetId
      ? state.assets.find((asset) => asset.id === assetId)?.url
      : undefined
  );
  const { image } = useAssetImage(url);
  const ratio = Math.round((element.height / element.width) * 1000) / 1000;
  const shapeKey = JSON.stringify({ clip: photoClip(element), crop });
  return useMemo(() => {
    if (!image) {
      return null;
    }
    const shape = JSON.parse(shapeKey) as {
      clip: PhotoClip;
      crop: ImageCrop | null;
    };
    return {
      aspect: { height: ratio, width: 1 },
      clip: shape.clip,
      crop: shape.crop,
      flipX,
      flipY,
      source: image,
    };
  }, [image, ratio, shapeKey, flipX, flipY]);
};

// One-tap looks previewed on this photo, sized for it
const PresetGrid = ({
  element,
  photo,
}: {
  element: EffectElement;
  photo: TilePhoto;
}) => {
  const update = useUpdateElement(element.id);
  const chosen = matchingPreset(element, element);

  return (
    <PanelSection title="Effects">
      <div className="grid grid-cols-3 gap-2">
        {PHOTO_EFFECT_PRESETS.map((preset) => (
          <PresetTile
            key={preset.id}
            photo={photo}
            preset={preset}
            pressed={chosen?.id === preset.id}
            onPick={() => update(presetEffects(preset, element))}
          />
        ))}
      </div>
    </PanelSection>
  );
};

const MockupPresets = ({
  element,
  device,
}: {
  element: MockupElement;
  device: DeviceMockup;
}) => {
  const images = useDeviceImages(device);
  const { assetId, crop } = element;
  const url = useEditor((state) =>
    assetId
      ? state.assets.find((asset) => asset.id === assetId)?.url
      : undefined
  );
  const { image } = useAssetImage(url);
  const ratio = element.height / element.width;
  const photo = useMemo<TilePhoto>(() => {
    if (images.status !== "ready") {
      return null;
    }
    const preview = createMockupPreview(
      {
        ...images.images,
        crop,
        device,
        photo: image ?? null,
      },
      EFFECT_PREVIEW_SIZE * 2
    );
    return () => ({
      aspect: { height: ratio, width: 1 },
      clip: { kind: "box", radius: 0 },
      crop: deviceCrop(device),
      flipX: false,
      flipY: false,
      source: preview(),
    });
  }, [images, device, image, crop, ratio]);
  return <PresetGrid element={element} photo={photo} />;
};

const ImagePresets = ({ element }: { element: EffectElement }) => {
  const photo = usePreviewPhoto(element);
  return <PresetGrid element={element} photo={photo} />;
};

const EffectPresets = ({ element }: { element: EffectElement }) => {
  if (element.type !== "mockup") {
    return <ImagePresets element={element} />;
  }
  const device = findDevice(element.deviceId);
  return device ? <MockupPresets element={element} device={device} /> : null;
};

// Outline, glow and shadow for an image, a frame’s photo or a device, in page px.
// Each slider scrub and colour-picker session is one undo step.
export const PhotoEffectsProperties = ({
  element,
}: {
  element: EffectElement;
}) => {
  const update = useUpdateElement(element.id);
  const { glow, outline, shadow } = element;
  const side = Math.min(element.width, element.height);
  const defaults = effectsAtSize(DEFAULT_EFFECTS, element);
  const offsetMax = sliderMax(
    side,
    0.25,
    Math.max(Math.abs(shadow?.offsetX ?? 0), Math.abs(shadow?.offsetY ?? 0)),
    MAX_PHOTO_EFFECT_OFFSET
  );

  return (
    <>
      <EffectPresets element={element} />
      <EffectToggle
        title="Outline"
        enabled={outline !== null}
        onToggle={(on) => update({ outline: on ? defaults.outline : null })}
      >
        {outline ? (
          <>
            <ColorPicker
              label="Outline color"
              value={outline.color}
              onChange={(color) => update({ outline: { ...outline, color } })}
            />
            <TransactionSlider
              label="Thickness"
              value={outline.width}
              min={0}
              max={sliderMax(side, 0.15, outline.width)}
              format={px}
              onChange={(width) => update({ outline: { ...outline, width } })}
            />
          </>
        ) : null}
      </EffectToggle>

      <EffectToggle
        title="Glow"
        enabled={glow !== null}
        onToggle={(on) => update({ glow: on ? defaults.glow : null })}
      >
        {glow ? (
          <>
            <ColorPicker
              label="Glow color"
              value={glow.color}
              onChange={(color) => update({ glow: { ...glow, color } })}
            />
            <TransactionSlider
              label="Size"
              value={glow.size}
              min={0}
              max={sliderMax(side, 0.4, glow.size)}
              format={px}
              onChange={(size) => update({ glow: { ...glow, size } })}
            />
          </>
        ) : null}
      </EffectToggle>

      <EffectToggle
        title="Drop shadow"
        enabled={shadow !== null}
        onToggle={(on) => update({ shadow: on ? defaults.shadow : null })}
      >
        {shadow ? (
          <>
            <ColorPicker
              label="Shadow color"
              value={shadow.color}
              onChange={(color) => update({ shadow: { ...shadow, color } })}
            />
            <TransactionSlider
              label="Blur"
              value={shadow.blur}
              min={0}
              max={sliderMax(side, 0.3, shadow.blur)}
              format={px}
              onChange={(blur) => update({ shadow: { ...shadow, blur } })}
            />
            <TransactionSlider
              label="Offset X"
              value={shadow.offsetX}
              min={-offsetMax}
              max={offsetMax}
              format={px}
              onChange={(offsetX) => update({ shadow: { ...shadow, offsetX } })}
            />
            <TransactionSlider
              label="Offset Y"
              value={shadow.offsetY}
              min={-offsetMax}
              max={offsetMax}
              format={px}
              onChange={(offsetY) => update({ shadow: { ...shadow, offsetY } })}
            />
          </>
        ) : null}
      </EffectToggle>
    </>
  );
};
