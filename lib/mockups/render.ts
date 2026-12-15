import { FULL_CROP, coverCrop } from "@/lib/document/crop";
import type { Size } from "@/lib/document/geometry";
import type { ImageCrop } from "@/lib/document/schema";
import {
  linkProgram,
  sharedGl,
  uniformLocation,
} from "@/lib/image-filters/renderer";
import type { Program } from "@/lib/image-filters/renderer";
import type { DeviceMockup } from "@/lib/mockups/catalog";
import { screenHomography } from "@/lib/mockups/homography";
import { DEVICE_MESSAGE } from "@/lib/mockups/messages";
import {
  EMPTY_SCREEN,
  MOCKUP_FRAGMENT_SHADER,
  MOCKUP_UNIFORMS,
  MOCKUP_UNITS,
  columnMajor,
} from "@/lib/mockups/shader";
import { sourceSize } from "@/lib/mockups/source-size";
import { MAX_IMAGE_SIDE } from "@/lib/upload/prepare-image";

export interface DeviceImages {
  base: ImageBitmap;
  mask: ImageBitmap;
  overlay: ImageBitmap;
}

export interface MockupSources extends DeviceImages {
  device: DeviceMockup;
  // Null shows EMPTY_SCREEN
  photo: CanvasImageSource | null;
  // Null is a cover fit of the photo on the screen
  crop: ImageCrop | null;
}

interface DeviceTextures {
  images: DeviceImages;
  base: WebGLTexture;
  mask: WebGLTexture;
  overlay: WebGLTexture;
}

interface PhotoTexture {
  texture: WebGLTexture;
  size: Size;
}

// What the mockup keeps on one shared context; a lost context brings a new
// one, and these go with the old
interface State {
  program: Program;
  devices: Map<string, DeviceTextures>;
  photos: Map<number, PhotoTexture>;
  empty: WebGLTexture;
  maxSide: number;
}

// Device art is large (three full-size layers), so only the devices in use
// stay on the GPU; photos follow the filters' cache size
const MAX_DEVICES = 3;
const MAX_PHOTOS = 6;

// null: the shader didn't compile on this context
const states = new WeakMap<WebGL2RenderingContext, State | null>();
const sourceIds = new WeakMap<object, number>();
let nextSourceId = 0;

const createTexture = (
  gl: WebGL2RenderingContext,
  minFilter: GLenum = gl.LINEAR
): WebGLTexture => {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, minFilter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  return texture;
};

const createState = (gl: WebGL2RenderingContext): State | null => {
  let program: Program;
  try {
    program = linkProgram(gl, MOCKUP_FRAGMENT_SHADER);
  } catch {
    return null;
  }
  // One opaque texel, so an empty screen goes through the same composite
  const empty = createTexture(gl);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA,
    1,
    1,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    new Uint8Array([EMPTY_SCREEN.r, EMPTY_SCREEN.g, EMPTY_SCREEN.b, 255])
  );
  const max = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  return {
    devices: new Map(),
    empty,
    maxSide: Math.min(
      MAX_IMAGE_SIDE,
      typeof max === "number" ? max : MAX_IMAGE_SIDE
    ),
    photos: new Map(),
    program,
  };
};

const stateFor = (gl: WebGL2RenderingContext): State | null => {
  if (!states.has(gl)) {
    states.set(gl, createState(gl));
  }
  return states.get(gl) ?? null;
};

// Drops the least recently used entries past `max` (maps keep insertion
// order, and a hit is re-inserted)
const trim = <Value>(
  entries: Map<number | string, Value>,
  max: number,
  release: (value: Value) => void
) => {
  for (const [key, value] of entries) {
    if (entries.size <= max) {
      return;
    }
    release(value);
    entries.delete(key);
  }
};

const deviceTextures = (
  gl: WebGL2RenderingContext,
  state: State,
  { base, device, mask, overlay }: MockupSources
): DeviceTextures => {
  const { size } = device;
  const fits = (image: ImageBitmap) =>
    image.width === size.width &&
    image.height === size.height &&
    Math.max(size.width, size.height) <= state.maxSide;
  if (!(fits(base) && fits(mask) && fits(overlay))) {
    throw new Error(DEVICE_MESSAGE);
  }
  const cached = state.devices.get(device.id);
  state.devices.delete(device.id);
  const entry = cached ?? {
    base: createTexture(gl),
    images: { base, mask, overlay },
    mask: createTexture(gl),
    overlay: createTexture(gl),
  };
  const changed =
    !cached ||
    cached.images.base !== base ||
    cached.images.mask !== mask ||
    cached.images.overlay !== overlay;
  if (changed) {
    // ImageBitmaps arrive premultiplied, as loadDeviceImages decodes them
    for (const [texture, image] of [
      [entry.base, base],
      [entry.mask, mask],
      [entry.overlay, overlay],
    ] as const) {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        image
      );
    }
    entry.images = { base, mask, overlay };
  }
  state.devices.set(device.id, entry);
  trim(state.devices, MAX_DEVICES, (old) => {
    gl.deleteTexture(old.base);
    gl.deleteTexture(old.mask);
    gl.deleteTexture(old.overlay);
  });
  return entry;
};

// The picture, scaled into a canvas when it's larger than the GPU takes; the
// crop stays in fractions, so the smaller copy shows the same part
const uploadable = (
  source: CanvasImageSource,
  size: Size,
  maxSide: number
): TexImageSource => {
  const long = Math.max(size.width, size.height);
  if (long <= maxSide) {
    return source as TexImageSource;
  }
  const scale = maxSide / long;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(size.width * scale));
  canvas.height = Math.max(1, Math.round(size.height * scale));
  const context = canvas.getContext("2d");
  if (context) {
    context.imageSmoothingQuality = "high";
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
  }
  return canvas;
};

// One texture per picture object: callers pass a new object for a new
// picture. Mip levels keep a large photo on a small screen from shimmering.
const photoTexture = (
  gl: WebGL2RenderingContext,
  state: State,
  source: CanvasImageSource
): PhotoTexture => {
  let id = sourceIds.get(source);
  if (id === undefined) {
    id = nextSourceId;
    nextSourceId += 1;
    sourceIds.set(source, id);
  }
  const cached = state.photos.get(id);
  if (cached) {
    state.photos.delete(id);
    state.photos.set(id, cached);
    return cached;
  }
  const size = sourceSize(source);
  const texture = createTexture(gl, gl.LINEAR_MIPMAP_LINEAR);
  const pixels = uploadable(source, size, state.maxSide);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  gl.generateMipmap(gl.TEXTURE_2D);
  if (pixels !== source && "getContext" in pixels) {
    // Release the scratch copy's memory now rather than at GC
    pixels.width = 0;
    pixels.height = 0;
  }
  const entry = { size, texture };
  state.photos.set(id, entry);
  trim(state.photos, MAX_PHOTOS, (old) => gl.deleteTexture(old.texture));
  return entry;
};

// After a failed draw: what this draw used goes from the caches, since an
// upload that failed (out of memory, a lost context) leaves its texture
// without the pixels
const forgetTextures = (
  gl: WebGL2RenderingContext,
  state: State,
  deviceId: string,
  photo: CanvasImageSource | null
) => {
  const layers = state.devices.get(deviceId);
  if (layers) {
    gl.deleteTexture(layers.base);
    gl.deleteTexture(layers.mask);
    gl.deleteTexture(layers.overlay);
    state.devices.delete(deviceId);
  }
  const id = photo ? sourceIds.get(photo) : undefined;
  const picture = id === undefined ? undefined : state.photos.get(id);
  if (id !== undefined && picture) {
    gl.deleteTexture(picture.texture);
    state.photos.delete(id);
  }
};

const bindUnit = (
  gl: WebGL2RenderingContext,
  program: Program,
  unit: number,
  name: string,
  texture: WebGLTexture
) => {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.uniform1i(uniformLocation(gl, program, name), unit);
};

// Draws the mockup on the editor's shared WebGL2 context at the device
// art's pixel size, and copies it into `target` at `targetSize` (the art's
// size by default, or smaller in its proportions: mockupRasterSize).
// Returns false when this browser can't (no WebGL2, or the shader won't
// compile) or the GPU failed the draw (out of memory, a lost context), and
// then leaves `target` as it was; throws DEVICE_MESSAGE when the device's
// images don't match its size or the GPU's limit.
export const renderMockup = (
  sources: MockupSources,
  target: HTMLCanvasElement,
  targetSize: Size = sources.device.size
): boolean => {
  const shared = sharedGl();
  const context = target.getContext("2d");
  if (!(shared && context)) {
    return false;
  }
  const { canvas, gl } = shared;
  const state = stateFor(gl);
  if (!state) {
    return false;
  }
  const { crop, device, photo } = sources;
  const { size } = device;

  // Filters and photo effects share this context and set state as they go,
  // so set everything this draw relies on. Uploads go through unit 0.
  gl.activeTexture(gl.TEXTURE0);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  const layers = deviceTextures(gl, state, sources);
  const picture = photo ? photoTexture(gl, state, photo) : null;
  const shown = picture
    ? (crop ??
      coverCrop(picture.size, { height: 1, width: device.screenAspect }))
    : FULL_CROP;

  if (canvas.width !== size.width || canvas.height !== size.height) {
    canvas.width = size.width;
    canvas.height = size.height;
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  // The default vertex array holds the shared full-screen pair
  gl.bindVertexArray(null);
  gl.disable(gl.BLEND);
  gl.disable(gl.SCISSOR_TEST);
  gl.viewport(0, 0, size.width, size.height);
  const { program } = state;
  gl.useProgram(program.program);
  bindUnit(gl, program, MOCKUP_UNITS.base, MOCKUP_UNIFORMS.base, layers.base);
  bindUnit(gl, program, MOCKUP_UNITS.mask, MOCKUP_UNIFORMS.mask, layers.mask);
  bindUnit(
    gl,
    program,
    MOCKUP_UNITS.overlay,
    MOCKUP_UNIFORMS.overlay,
    layers.overlay
  );
  bindUnit(
    gl,
    program,
    MOCKUP_UNITS.photo,
    MOCKUP_UNIFORMS.photo,
    picture?.texture ?? state.empty
  );
  const at = (name: string) => uniformLocation(gl, program, name);
  gl.uniformMatrix3fv(
    at(MOCKUP_UNIFORMS.inverse),
    false,
    columnMajor(screenHomography(device.corners).inverse)
  );
  gl.uniform4f(
    at(MOCKUP_UNIFORMS.crop),
    shown.x,
    shown.y,
    shown.width,
    shown.height
  );
  gl.uniform2f(at(MOCKUP_UNIFORMS.size), size.width, size.height);
  // This context keeps straight colour; drawImage converts it
  gl.uniform1f(at(MOCKUP_UNIFORMS.straight), 1);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  gl.activeTexture(gl.TEXTURE0);
  // One check for the uploads and the draw. An error another user of the
  // context left only costs a CPU paint.
  if (gl.isContextLost() || gl.getError() !== gl.NO_ERROR) {
    forgetTextures(gl, state, device.id, photo);
    return false;
  }

  // Copy out while the drawing buffer is still valid (same task)
  const { height, width } = targetSize;
  if (target.width !== width || target.height !== height) {
    target.width = width;
    target.height = height;
  }
  context.clearRect(0, 0, width, height);
  if (width === size.width && height === size.height) {
    context.drawImage(canvas, 0, 0);
  } else {
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(canvas, 0, 0, width, height);
  }
  return true;
};

// The device with an empty screen at `size` (the art's by default), drawn
// in 2D as the shader composites it (the screen's shape filled grey over the device,
// then the glass over both)
export const drawEmptyDevice = (
  canvas: HTMLCanvasElement,
  device: DeviceMockup,
  { base, mask, overlay }: DeviceImages,
  { height, width }: Size = device.size
) => {
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) {
    return;
  }
  context.clearRect(0, 0, width, height);
  context.drawImage(mask, 0, 0, width, height);
  context.globalCompositeOperation = "source-in";
  context.fillStyle = `rgb(${EMPTY_SCREEN.r} ${EMPTY_SCREEN.g} ${EMPTY_SCREEN.b})`;
  context.fillRect(0, 0, width, height);
  // The device art is opaque under its screen, so it goes under the grey
  context.globalCompositeOperation = "destination-over";
  context.drawImage(base, 0, 0, width, height);
  context.globalCompositeOperation = "source-over";
  context.drawImage(overlay, 0, 0, width, height);
};

// Decoded device art, kept for the devices on the canvas plus the few last
// shown (as the GPU keeps their textures); idle ones past that are closed,
// since each device is three full-size bitmaps. Maps keep insertion order,
// and use re-inserts, so the first idle entry is the least recently used.
const deviceImages = new Map<string, Promise<DeviceImages>>();
const decodedImages = new Map<string, DeviceImages>();
// Mounted nodes showing each device
const users = new Map<string, number>();
let trimQueued = false;

const closeImages = ({ base, mask, overlay }: DeviceImages) => {
  base.close();
  mask.close();
  overlay.close();
};

const trimDeviceImages = () => {
  trimQueued = false;
  for (const [id, loading] of deviceImages) {
    if (deviceImages.size <= MAX_DEVICES) {
      return;
    }
    if (!users.has(id)) {
      deviceImages.delete(id);
      decodedImages.delete(id);
      loading.then(closeImages).catch(() => null);
    }
  }
};

// After the current task: a node that rendered with a device's images
// retains them when it commits, which mustn't find them closed
const queueTrim = () => {
  if (!trimQueued) {
    trimQueued = true;
    queueMicrotask(trimDeviceImages);
  }
};

const touch = (id: string) => {
  const loading = deviceImages.get(id);
  if (loading) {
    deviceImages.delete(id);
    deviceImages.set(id, loading);
  }
};

// A device's images once decoded, for a node to draw at once
export const decodedDeviceImages = (id: string): DeviceImages | undefined =>
  decodedImages.get(id);

// A mounted node shows the device: its images stay open until released
export const retainDeviceImages = (id: string) => {
  users.set(id, (users.get(id) ?? 0) + 1);
};

export const releaseDeviceImages = (id: string) => {
  const left = (users.get(id) ?? 1) - 1;
  if (left > 0) {
    users.set(id, left);
  } else {
    users.delete(id);
  }
  touch(id);
  queueTrim();
};

const loadLayer = async (src: string): Promise<ImageBitmap> => {
  const response = await fetch(src);
  if (!response.ok) {
    throw new Error(DEVICE_MESSAGE);
  }
  // Premultiplied, as the shader composites. Asking for it keeps every
  // browser the same; some default to straight alpha.
  return createImageBitmap(await response.blob(), {
    premultiplyAlpha: "premultiply",
  });
};

// All three layers or none: when one fails, the ones that decoded are
// closed now rather than left for the garbage collector
const loadLayers = async (device: DeviceMockup): Promise<DeviceImages> => {
  const results = await Promise.allSettled([
    loadLayer(device.base),
    loadLayer(device.mask),
    loadLayer(device.overlay),
  ]);
  const decoded: ImageBitmap[] = [];
  let failure: unknown = null;
  for (const result of results) {
    if (result.status === "fulfilled") {
      decoded.push(result.value);
    } else {
      failure ??= result.reason;
    }
  }
  const [base, mask, overlay] = decoded;
  if (failure !== null || !(base && mask && overlay)) {
    for (const layer of decoded) {
      layer.close();
    }
    throw failure ?? new Error(DEVICE_MESSAGE);
  }
  return { base, mask, overlay };
};

// A device's three layers, decoded once per id while kept (see
// deviceImages); a failed load is tried again next time
export const loadDeviceImages = (
  device: DeviceMockup
): Promise<DeviceImages> => {
  const cached = deviceImages.get(device.id);
  if (cached) {
    touch(device.id);
    return cached;
  }
  const loading = loadLayers(device);
  deviceImages.set(device.id, loading);
  loading
    .then((images) => {
      if (deviceImages.get(device.id) === loading) {
        decodedImages.set(device.id, images);
      }
      return images;
    })
    .catch(() => {
      if (deviceImages.get(device.id) === loading) {
        deviceImages.delete(device.id);
      }
    });
  queueTrim();
  return loading;
};
