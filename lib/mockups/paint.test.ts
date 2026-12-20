import { describe, expect, it, vi } from "vitest";

import type { DeviceMockup } from "@/lib/mockups/catalog";
import { paintMockup, createMockupPreview } from "@/lib/mockups/paint";
import type { MockupSources } from "@/lib/mockups/render";
import { isUndrawnMockup } from "@/lib/mockups/undrawn";

// The editor's shared GL context isn't there in Node
vi.mock("@/lib/image-filters/renderer", () => ({
  linkProgram: vi.fn(),
  sharedGl: () => null,
  uniformLocation: vi.fn(),
}));

const DEVICE = {
  id: "test",
  size: { height: 1000, width: 600 },
} as DeviceMockup;

const SIZE = { height: 500, width: 300 };

const sources = (photo: CanvasImageSource | null = null): MockupSources => ({
  base: {} as ImageBitmap,
  crop: null,
  device: DEVICE,
  mask: {} as ImageBitmap,
  overlay: {} as ImageBitmap,
  photo,
});

const PHOTO = {} as HTMLImageElement;

const target = () => ({}) as HTMLCanvasElement;

const painters = ({
  cpu = () => {},
  gpu = () => true,
}: {
  gpu?: () => boolean;
  cpu?: () => void;
}) => ({ cpu: vi.fn(cpu), empty: vi.fn(), gpu: vi.fn(gpu) });

describe("paintMockup", () => {
  it("paints one shared preset preview per picture and crop, including an empty screen", () => {
    const paint = vi.fn(() => "gpu" as const);
    const crop = { height: 0.5, width: 0.6, x: 0.2, y: 0.1 };
    for (const photo of [PHOTO, null]) {
      const look = { ...sources(photo), crop: photo ? crop : null };
      const preview = createMockupPreview(look, 200, target, paint);
      const canvas = preview();
      expect(preview()).toBe(canvas);
      expect(paint).toHaveBeenLastCalledWith(canvas, look, {
        height: 200,
        width: 120,
      });
    }
    expect(paint).toHaveBeenCalledTimes(2);
  });

  it("draws on the GPU when it can", () => {
    const used = painters({});
    const canvas = target();
    expect(paintMockup(canvas, sources(PHOTO), SIZE, used)).toBe("gpu");
    expect(used.gpu).toHaveBeenCalledWith(sources(PHOTO), canvas, SIZE);
    expect(used.cpu).not.toHaveBeenCalled();
    expect(used.empty).not.toHaveBeenCalled();
    expect(isUndrawnMockup(canvas)).toBe(false);
  });

  it("draws the picture on the CPU without WebGL2, rather than an empty screen", () => {
    const used = painters({ gpu: () => false });
    const canvas = target();
    expect(paintMockup(canvas, sources(PHOTO), SIZE, used)).toBe("cpu");
    expect(used.cpu).toHaveBeenCalledWith(sources(PHOTO), canvas, SIZE);
    expect(used.empty).not.toHaveBeenCalled();
    expect(isUndrawnMockup(canvas)).toBe(false);
  });

  it("draws on the CPU when the GPU can't take the device's art", () => {
    const used = painters({
      gpu: () => {
        throw new Error("past MAX_TEXTURE_SIZE");
      },
    });
    expect(paintMockup(target(), sources(PHOTO), SIZE, used)).toBe("cpu");
  });

  it("marks a picture neither can draw, so downloads refuse it, until it draws", () => {
    let cpuWorks = false;
    const used = painters({
      cpu: () => {
        if (!cpuWorks) {
          throw new Error("no 2D canvas");
        }
      },
      gpu: () => false,
    });
    const canvas = target();
    expect(paintMockup(canvas, sources(PHOTO), SIZE, used)).toBe("failed");
    expect(used.empty).toHaveBeenCalledWith(canvas, sources(PHOTO), SIZE);
    expect(isUndrawnMockup(canvas)).toBe(true);

    cpuWorks = true;
    expect(paintMockup(canvas, sources(PHOTO), SIZE, used)).toBe("cpu");
    expect(isUndrawnMockup(canvas)).toBe(false);
  });

  it("doesn't mark a mockup without a picture: its empty screen is right", () => {
    const used = painters({
      cpu: () => {
        throw new Error("no 2D canvas");
      },
      gpu: () => false,
    });
    const canvas = target();
    expect(paintMockup(canvas, sources(), SIZE, used)).toBe("failed");
    expect(isUndrawnMockup(canvas)).toBe(false);
  });

  it("falls back to the CPU by default when there's no WebGL2", () => {
    // The real painters: no shared GL context here, and a CPU path whose
    // device art doesn't match the device (so it throws)
    const canvas = {
      getContext: () => null,
      height: 0,
      width: 0,
    } as unknown as HTMLCanvasElement;
    const art = { height: 10, width: 10 } as ImageBitmap;
    const result = paintMockup(
      canvas,
      { ...sources(PHOTO), base: art, mask: art, overlay: art },
      SIZE
    );
    expect(result).toBe("failed");
    expect(isUndrawnMockup(canvas)).toBe(true);
  });
});
