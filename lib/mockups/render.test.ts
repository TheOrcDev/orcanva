import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { DeviceMockup } from "@/lib/mockups/catalog";
import { screenHomography } from "@/lib/mockups/homography";
import { DEVICE_MESSAGE } from "@/lib/mockups/messages";
import {
  drawEmptyDevice,
  loadDeviceImages,
  renderMockup,
} from "@/lib/mockups/render";
import type { MockupSources } from "@/lib/mockups/render";
import {
  EMPTY_SCREEN,
  MOCKUP_UNIFORMS,
  MOCKUP_UNITS,
  columnMajor,
} from "@/lib/mockups/shader";

// Record the WebGL boundary; shader output is verified in the browser.
const shared = vi.hoisted(() => ({
  current: null as { canvas: unknown; gl: unknown } | null,
}));

vi.mock("@/lib/image-filters/renderer", () => ({
  linkProgram: () => ({ locations: new Map(), program: { name: "mockup" } }),
  sharedGl: () => shared.current,
  // The uniform's name stands in for its location
  uniformLocation: (_gl: unknown, _program: unknown, name: string) => name,
}));

const TEXTURE0 = 0x84_c0;

const createGl = () => {
  const calls: [string, unknown[]][] = [];
  let textures = 0;
  // What the GPU reports next: errors queued by a test, a lost context
  const gpu = { errors: [] as string[], lost: false };
  const methods: Record<string, (...args: unknown[]) => unknown> = {
    createTexture: () => {
      textures += 1;
      return { texture: textures };
    },
    getError: () => gpu.errors.shift() ?? "NO_ERROR",
    getParameter: () => 4096,
    isContextLost: () => gpu.lost,
  };
  const gl = new Proxy(
    {},
    {
      get: (_target, key) => {
        if (key === "TEXTURE0") {
          return TEXTURE0;
        }
        if (typeof key === "string" && /^[A-Z]/u.test(key)) {
          return key;
        }
        return (...args: unknown[]) => {
          calls.push([String(key), args]);
          return methods[String(key)]?.(...args);
        };
      },
    }
  );
  const canvas = { height: 0, width: 0 };
  shared.current = { canvas, gl };
  const named = (name: string) =>
    calls.filter(([call]) => call === name).map(([, args]) => args);
  return { calls, canvas, gpu, named };
};

const createTarget = () => {
  const context = { clearRect: vi.fn(), drawImage: vi.fn() };
  const target = {
    getContext: () => context,
    height: 10,
    width: 10,
  } as unknown as HTMLCanvasElement;
  return { context, target };
};

const DEVICE: DeviceMockup = {
  base: "/mockup-files/test/base.webp",
  corners: [
    { x: 100, y: 100 },
    { x: 500, y: 120 },
    { x: 500, y: 880 },
    { x: 100, y: 900 },
  ],
  id: "test",
  kind: "phone",
  label: "Test",
  mask: "/mockup-files/test/mask.webp",
  overlay: "/mockup-files/test/overlay.webp",
  preview: "/mockup-files/test/preview.webp",
  screenAspect: 0.5,
  size: { height: 1000, width: 600 },
};

const bitmap = (size = DEVICE.size) =>
  ({ height: size.height, width: size.width }) as ImageBitmap;

const photo = (width: number, height: number) =>
  ({ naturalHeight: height, naturalWidth: width }) as HTMLImageElement;

const sources = (overrides: Partial<MockupSources> = {}): MockupSources => ({
  base: bitmap(),
  crop: null,
  device: DEVICE,
  mask: bitmap(),
  overlay: bitmap(),
  photo: null,
  ...overrides,
});

beforeEach(() => {
  shared.current = null;
});

describe("renderMockup", () => {
  it("reports false without WebGL2", () => {
    const { target } = createTarget();
    expect(renderMockup(sources(), target)).toBe(false);
  });

  it("sets the shared context's state it relies on, then copies out at the device's size", () => {
    const { canvas, named } = createGl();
    const { context, target } = createTarget();
    expect(renderMockup(sources({ photo: photo(800, 400) }), target)).toBe(
      true
    );
    expect(canvas).toEqual({ height: 1000, width: 600 });
    expect([target.width, target.height]).toEqual([600, 1000]);
    expect(named("bindFramebuffer")).toContainEqual(["FRAMEBUFFER", null]);
    expect(named("bindVertexArray")).toEqual([[null]]);
    expect(named("disable")).toContainEqual(["BLEND"]);
    expect(named("pixelStorei")).toEqual([
      ["UNPACK_FLIP_Y_WEBGL", false],
      ["UNPACK_PREMULTIPLY_ALPHA_WEBGL", true],
    ]);
    expect(named("viewport")).toEqual([[0, 0, 600, 1000]]);
    expect(named("useProgram")).toEqual([[{ name: "mockup" }]]);
    for (const [layer, unit] of Object.entries(MOCKUP_UNITS)) {
      expect(named("uniform1i")).toContainEqual([
        MOCKUP_UNIFORMS[layer as keyof typeof MOCKUP_UNITS],
        unit,
      ]);
    }
    expect(named("uniform1f")).toEqual([[MOCKUP_UNIFORMS.straight, 1]]);
    expect(named("uniform2f")).toEqual([[MOCKUP_UNIFORMS.size, 600, 1000]]);
    const [[, transpose, matrix]] = named("uniformMatrix3fv");
    expect(transpose).toBe(false);
    expect(matrix).toEqual(
      columnMajor(screenHomography(DEVICE.corners).inverse)
    );
    expect(named("drawArrays")).toEqual([["TRIANGLE_STRIP", 0, 4]]);
    // Uploads that follow (filters, effects) go through unit 0 again
    expect(named("activeTexture").at(-1)).toEqual([TEXTURE0]);
    expect(context.drawImage).toHaveBeenCalledWith(canvas, 0, 0);
  });

  it("copies out at a smaller size when the mockup needs fewer pixels than the art", () => {
    const { canvas, named } = createGl();
    const { context, target } = createTarget();
    expect(
      renderMockup(sources({ photo: photo(800, 400) }), target, {
        height: 500,
        width: 300,
      })
    ).toBe(true);
    // The GPU draws the art's size; the node's canvas holds only what it needs
    expect(canvas).toEqual({ height: 1000, width: 600 });
    expect(named("viewport")).toEqual([[0, 0, 600, 1000]]);
    expect([target.width, target.height]).toEqual([300, 500]);
    expect(context.drawImage).toHaveBeenCalledWith(canvas, 0, 0, 300, 500);
  });

  it("covers the screen with a photo that has no crop", () => {
    const { named } = createGl();
    const { target } = createTarget();
    // A 2:1 photo on a 1:2 screen keeps the middle quarter of its width
    renderMockup(sources({ photo: photo(800, 400) }), target);
    expect(named("uniform4f")).toEqual([
      [MOCKUP_UNIFORMS.crop, 0.375, 0, 0.25, 1],
    ]);
  });

  it("uses the crop it's given", () => {
    const { named } = createGl();
    const { target } = createTarget();
    const crop = { height: 0.5, width: 0.25, x: 0.1, y: 0.2 };
    renderMockup(sources({ crop, photo: photo(800, 400) }), target);
    expect(named("uniform4f")).toEqual([
      [MOCKUP_UNIFORMS.crop, 0.1, 0.2, 0.25, 0.5],
    ]);
  });

  it("draws an empty screen from its own texel, the whole of it", () => {
    const { named } = createGl();
    const { target } = createTarget();
    renderMockup(
      sources({ crop: { height: 0.5, width: 0.5, x: 0, y: 0 } }),
      target
    );
    expect(named("uniform4f")).toEqual([[MOCKUP_UNIFORMS.crop, 0, 0, 1, 1]]);
    // The grey texel, then the three device layers; no photo
    const uploads = named("texImage2D");
    expect(uploads).toHaveLength(4);
    expect(uploads[0][8]).toBeInstanceOf(Uint8Array);
    expect(named("generateMipmap")).toHaveLength(0);
  });

  it("uploads a device once per id and a photo once per source", () => {
    const { named } = createGl();
    const { target } = createTarget();
    const first = sources({ photo: photo(800, 400) });
    renderMockup(first, target);
    // The empty texel, three layers, the photo
    expect(named("texImage2D")).toHaveLength(5);
    renderMockup(
      { ...first, crop: { height: 1, width: 0.5, x: 0, y: 0 } },
      target
    );
    expect(named("texImage2D")).toHaveLength(5);
    renderMockup({ ...first, photo: photo(800, 400) }, target);
    expect(named("texImage2D")).toHaveLength(6);
    // New decodes of the same device upload again
    renderMockup({ ...first, base: bitmap() }, target);
    expect(named("texImage2D")).toHaveLength(9);
  });

  it("reports a failed upload, copies nothing and keeps no texture from it", () => {
    const { gpu, named } = createGl();
    const { context, target } = createTarget();
    const picture = photo(800, 400);
    gpu.errors.push("OUT_OF_MEMORY");
    expect(renderMockup(sources({ photo: picture }), target)).toBe(false);
    expect(context.drawImage).not.toHaveBeenCalled();
    // The three layers and the photo go, so the next draw uploads them again
    expect(named("deleteTexture")).toHaveLength(4);
    const uploads = named("texImage2D").length;
    expect(renderMockup(sources({ photo: picture }), target)).toBe(true);
    expect(named("texImage2D")).toHaveLength(uploads + 4);
    expect(context.drawImage).toHaveBeenCalledOnce();
  });

  it("reports a lost context as a failed draw", () => {
    const { gpu } = createGl();
    const { context, target } = createTarget();
    gpu.lost = true;
    expect(renderMockup(sources({ photo: photo(800, 400) }), target)).toBe(
      false
    );
    expect(context.drawImage).not.toHaveBeenCalled();
  });

  it("refuses device images that don't match the device's size", () => {
    createGl();
    const { target } = createTarget();
    expect(() =>
      renderMockup(sources({ mask: bitmap({ height: 10, width: 10 }) }), target)
    ).toThrow(DEVICE_MESSAGE);
  });
});

// A device layer that says which it is
const layer = (name: string) =>
  ({ ...bitmap(), layer: name }) as unknown as ImageBitmap;

describe("drawEmptyDevice", () => {
  it("puts the grey screen over the device, as the shader does, and the glass over both", () => {
    const steps: string[] = [];
    let operation = "source-over";
    const context = {
      clearRect: vi.fn(),
      drawImage: (image: { layer: string }) => {
        steps.push(`${operation} ${image.layer}`);
      },
      fillRect: () => {
        steps.push(`${operation} ${context.fillStyle}`);
      },
      fillStyle: "",
      get globalCompositeOperation() {
        return operation;
      },
      set globalCompositeOperation(value: string) {
        operation = value;
      },
    };
    const canvas = {
      getContext: () => context,
      height: 0,
      width: 0,
    } as unknown as HTMLCanvasElement;
    drawEmptyDevice(canvas, DEVICE, {
      base: layer("base"),
      mask: layer("mask"),
      overlay: layer("overlay"),
    });
    expect([canvas.width, canvas.height]).toEqual([600, 1000]);
    drawEmptyDevice(
      canvas,
      DEVICE,
      { base: layer("base"), mask: layer("mask"), overlay: layer("overlay") },
      { height: 500, width: 300 }
    );
    expect([canvas.width, canvas.height]).toEqual([300, 500]);
    steps.splice(4);
    // The base art is opaque under the screen: drawn over the grey, it
    // would hide it
    expect(steps).toEqual([
      "source-over mask",
      `source-in rgb(${EMPTY_SCREEN.r} ${EMPTY_SCREEN.g} ${EMPTY_SCREEN.b})`,
      "destination-over base",
      "source-over overlay",
    ]);
  });
});

describe("loadDeviceImages", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("decodes a device's layers once, premultiplied, and retries a failure", async () => {
    const fetch = vi.fn((url: string) =>
      Promise.resolve({
        blob: () => Promise.resolve(new Blob([url])),
        ok: !url.includes("broken"),
      })
    );
    const createImageBitmap = vi.fn(() =>
      Promise.resolve({ ...bitmap(), close: vi.fn() } as ImageBitmap)
    );
    vi.stubGlobal("fetch", fetch);
    vi.stubGlobal("createImageBitmap", createImageBitmap);

    const images = await loadDeviceImages(DEVICE);
    expect(await loadDeviceImages(DEVICE)).toBe(images);
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      DEVICE.base,
      DEVICE.mask,
      DEVICE.overlay,
    ]);
    expect(createImageBitmap).toHaveBeenCalledWith(expect.any(Blob), {
      premultiplyAlpha: "premultiply",
    });

    const broken = { ...DEVICE, id: "broken", mask: "/broken/mask.webp" };
    await expect(loadDeviceImages(broken)).rejects.toThrow(DEVICE_MESSAGE);
    await expect(loadDeviceImages(broken)).rejects.toThrow(DEVICE_MESSAGE);
    expect(
      fetch.mock.calls.filter(([url]) => url.includes("broken"))
    ).toHaveLength(2);
  });
});

type ClosableBitmap = ImageBitmap & { close: ReturnType<typeof vi.fn> };

const withId = (id: string): DeviceMockup => ({ ...DEVICE, id });

const isClosed = (images: { base: ImageBitmap }) =>
  (images.base as ClosableBitmap).close.mock.calls.length > 0;

// Lets the trim queued after a load or a release run
const settle = async () => {
  await Promise.resolve();
};

// A fresh module, so no device is decoded or retained yet
const freshRender = async () => {
  vi.resetModules();
  const render = await import("@/lib/mockups/render");
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) =>
      Promise.resolve({
        blob: () => Promise.resolve(new Blob([url])),
        ok: true,
      })
    )
  );
  const created: ClosableBitmap[] = [];
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(() => {
      const image = { ...bitmap(), close: vi.fn() } as ClosableBitmap;
      created.push(image);
      return Promise.resolve(image);
    })
  );
  return { created, render };
};

describe("a device whose layers partly fail", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("closes the layers that decoded and loads none", async () => {
    const { created, render } = await freshRender();
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        Promise.resolve({
          blob: () => Promise.resolve(new Blob([url])),
          ok: url !== DEVICE.mask,
        })
      )
    );

    await expect(render.loadDeviceImages(DEVICE)).rejects.toThrow(
      DEVICE_MESSAGE
    );
    // The base and the overlay decoded; the mask never got that far
    expect(created).toHaveLength(2);
    for (const image of created) {
      expect(image.close).toHaveBeenCalledOnce();
    }
    expect(render.decodedDeviceImages(DEVICE.id)).toBeUndefined();
  });
});

describe("device images kept", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("closes the least recently used idle device past three", async () => {
    const { created, render } = await freshRender();
    const a = await render.loadDeviceImages(withId("a"));
    expect(render.decodedDeviceImages("a")).toBe(a);
    const b = await render.loadDeviceImages(withId("b"));
    await render.loadDeviceImages(withId("c"));
    // Using "a" again leaves "b" the oldest
    await render.loadDeviceImages(withId("a"));
    await render.loadDeviceImages(withId("d"));
    await settle();
    expect(created).toHaveLength(12);
    for (const image of [b.base, b.mask, b.overlay]) {
      expect((image as ClosableBitmap).close).toHaveBeenCalledOnce();
    }
    expect(render.decodedDeviceImages("b")).toBeUndefined();
    expect(isClosed(a)).toBe(false);
    expect(render.decodedDeviceImages("a")).toBe(a);
  });

  it("never closes a device a node shows, and decodes a closed one again", async () => {
    const { created, render } = await freshRender();
    render.retainDeviceImages("a");
    const a = await render.loadDeviceImages(withId("a"));
    await render.loadDeviceImages(withId("b"));
    await render.loadDeviceImages(withId("c"));
    await render.loadDeviceImages(withId("d"));
    await settle();
    expect(isClosed(a)).toBe(false);
    expect(render.decodedDeviceImages("a")).toBe(a);
    expect(render.decodedDeviceImages("b")).toBeUndefined();

    // Released, "a" is the most recently used idle device, so the next one
    // past the limit closes "c"
    render.releaseDeviceImages("a");
    await render.loadDeviceImages(withId("e"));
    await settle();
    expect(isClosed(a)).toBe(false);
    expect(render.decodedDeviceImages("c")).toBeUndefined();

    const decodes = created.length;
    const again = await render.loadDeviceImages(withId("b"));
    expect(created).toHaveLength(decodes + 3);
    expect(isClosed(again)).toBe(false);
  });
});
