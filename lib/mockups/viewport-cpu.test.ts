// The /mockups page without WebGL2: it composites on the CPU instead of
// showing "This browser can't draw the mockup", so the preview and the PNG
// download still work
import { describe, expect, it, vi } from "vitest";

import type { ImageCrop } from "@/lib/document/schema";
import { DEFAULT_DEVICE } from "@/lib/mockups/catalog";
import { GPU_MESSAGE } from "@/lib/mockups/messages";
import {
  canvasPng,
  closeCpuMockup,
  createViewportWarp,
  paintViewportOnCpu,
} from "@/lib/mockups/viewport-cpu";
import type { CpuMockup } from "@/lib/mockups/viewport-cpu";
import type { MockupWarp } from "@/lib/mockups/warp";

const CROP: ImageCrop = { height: 0.5, width: 0.5, x: 0.25, y: 0.25 };

const bitmap = () => ({ close: vi.fn(), height: 1, width: 1 });

const cpuMockup = () =>
  ({
    base: bitmap(),
    device: DEFAULT_DEVICE,
    mask: bitmap(),
    overlay: bitmap(),
    photo: bitmap(),
  }) as unknown as CpuMockup;

const canvas = {} as HTMLCanvasElement;

describe("createViewportWarp", () => {
  it("draws on the CPU when the browser has no WebGL2", () => {
    const create = vi.fn(() => {
      throw new Error(GPU_MESSAGE);
    });
    expect(createViewportWarp(canvas, create)).toBeNull();
  });

  it("uses the GPU warp when there is one", () => {
    const warp = {} as MockupWarp;
    expect(createViewportWarp(canvas, () => warp)).toBe(warp);
  });
});

describe("paintViewportOnCpu", () => {
  it("composites the framing at the device's own size", () => {
    const render = vi.fn();
    const mockup = cpuMockup();
    expect(paintViewportOnCpu(canvas, mockup, CROP, render)).toBe(true);
    expect(render).toHaveBeenCalledWith(
      expect.objectContaining({ crop: CROP, photo: mockup.photo }),
      canvas,
      DEFAULT_DEVICE.size
    );
  });

  it("says when the CPU can't draw either", () => {
    const render = vi.fn(() => {
      throw new Error(GPU_MESSAGE);
    });
    expect(paintViewportOnCpu(canvas, cpuMockup(), CROP, render)).toBe(false);
  });
});

describe("closeCpuMockup", () => {
  it("lets go of every picture it kept", () => {
    const mockup = cpuMockup();
    closeCpuMockup(mockup);
    for (const image of [
      mockup.base,
      mockup.mask,
      mockup.overlay,
      mockup.photo,
    ]) {
      expect(image.close).toHaveBeenCalledOnce();
    }
    expect(() => closeCpuMockup(null)).not.toThrow();
  });
});

describe("canvasPng", () => {
  it("reads the canvas back as a PNG", async () => {
    const blob = new Blob(["png"], { type: "image/png" });
    const toBlob = vi.fn((done: BlobCallback) => done(blob));
    const target = { toBlob } as unknown as HTMLCanvasElement;
    await expect(canvasPng(target)).resolves.toBe(blob);
    expect(toBlob).toHaveBeenCalledWith(expect.any(Function), "image/png");
  });
});
