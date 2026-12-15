import type { Point } from "@/lib/document/geometry";
import type { ImageCrop } from "@/lib/document/schema";
import type { Matrix3 } from "@/lib/mockups/homography";
import { screenHomography } from "@/lib/mockups/homography";
import { DEVICE_MESSAGE, GPU_MESSAGE } from "@/lib/mockups/messages";
import {
  MOCKUP_FRAGMENT_SHADER,
  MOCKUP_UNIFORMS,
  MOCKUP_UNITS,
  MOCKUP_VERTEX_SHADER,
  columnMajor,
} from "@/lib/mockups/shader";
import { MAX_IMAGE_SIDE } from "@/lib/upload/prepare-image";

type RasterSource =
  | HTMLCanvasElement
  | HTMLImageElement
  | ImageBitmap
  | OffscreenCanvas;

interface Raster {
  source: RasterSource;
  width: number;
  height: number;
}

interface Layers {
  base: WebGLTexture;
  mask: WebGLTexture;
  photo: WebGLTexture;
  overlay: WebGLTexture;
}

// More than WebGL has error flags, so draining them always ends
const MAX_GL_ERRORS = 8;

interface Slots {
  base: WebGLUniformLocation;
  mask: WebGLUniformLocation;
  photo: WebGLUniformLocation;
  overlay: WebGLUniformLocation;
  inverse: WebGLUniformLocation;
  crop: WebGLUniformLocation;
  size: WebGLUniformLocation;
  straight: WebGLUniformLocation;
}

const compile = (
  gl: WebGL2RenderingContext,
  type: number,
  source: string
): WebGLShader => {
  const shader = gl.createShader(type);
  if (!shader) {
    throw new Error(GPU_MESSAGE);
  }
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    throw new Error(GPU_MESSAGE);
  }
  return shader;
};

const link = (
  gl: WebGL2RenderingContext,
  vertex: WebGLShader,
  fragment: WebGLShader
): WebGLProgram => {
  const program = gl.createProgram();
  if (!program) {
    throw new Error(GPU_MESSAGE);
  }
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    throw new Error(GPU_MESSAGE);
  }
  return program;
};

const slot = (
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
  name: string
): WebGLUniformLocation => {
  const location = gl.getUniformLocation(program, name);
  if (!location) {
    throw new Error(GPU_MESSAGE);
  }
  return location;
};

const texture = (gl: WebGL2RenderingContext): WebGLTexture => {
  const created = gl.createTexture();
  if (!created) {
    throw new Error(GPU_MESSAGE);
  }
  gl.bindTexture(gl.TEXTURE_2D, created);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return created;
};

const createLayers = (gl: WebGL2RenderingContext): Layers => {
  const base = texture(gl);
  const mask = texture(gl);
  const photo = texture(gl);
  // The photo is shrunk onto the screen, so it reads from a mip chain as in
  // the editor; the device art is drawn 1:1
  gl.texParameteri(
    gl.TEXTURE_2D,
    gl.TEXTURE_MIN_FILTER,
    gl.LINEAR_MIPMAP_LINEAR
  );
  return { base, mask, overlay: texture(gl), photo };
};

// Whether the GPU did what was asked since the last check: the context is
// still there and no error flag is set. Every flag is cleared, so an old
// error doesn't fail the next check.
const glSucceeded = (gl: WebGL2RenderingContext): boolean => {
  let succeeded = !gl.isContextLost();
  for (let count = 0; count < MAX_GL_ERRORS; count += 1) {
    if (gl.getError() === gl.NO_ERROR) {
      break;
    }
    succeeded = false;
  }
  return succeeded;
};

// One WebGL2 context for a canvas. Drawing and the PNG snapshot happen in
// the same turn, so the context leaves preserveDrawingBuffer off.
export class MockupWarp {
  private readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;
  private readonly slots: Slots;
  // Null after the GPU failed them; setDevice makes new ones
  private layers: Layers | null;
  // Pictures uploaded since the GPU last confirmed a draw
  private unchecked = false;
  private readonly array: WebGLVertexArrayObject;
  private inverse: Matrix3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  private size = { height: 0, width: 0 };
  private readonly maxTexture: number;

  private constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", {
      alpha: true,
      premultipliedAlpha: true,
    });
    if (!gl) {
      throw new Error(GPU_MESSAGE);
    }
    this.gl = gl;
    const max = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    this.maxTexture = typeof max === "number" ? max : MAX_IMAGE_SIDE;
    const vertex = compile(gl, gl.VERTEX_SHADER, MOCKUP_VERTEX_SHADER);
    const fragment = compile(gl, gl.FRAGMENT_SHADER, MOCKUP_FRAGMENT_SHADER);
    this.program = link(gl, vertex, fragment);
    const at = (name: string) => slot(gl, this.program, name);
    this.slots = {
      base: at(MOCKUP_UNIFORMS.base),
      crop: at(MOCKUP_UNIFORMS.crop),
      inverse: at(MOCKUP_UNIFORMS.inverse),
      mask: at(MOCKUP_UNIFORMS.mask),
      overlay: at(MOCKUP_UNIFORMS.overlay),
      photo: at(MOCKUP_UNIFORMS.photo),
      size: at(MOCKUP_UNIFORMS.size),
      straight: at(MOCKUP_UNIFORMS.straight),
    };
    const array = gl.createVertexArray();
    if (!array) {
      throw new Error(GPU_MESSAGE);
    }
    gl.bindVertexArray(array);
    this.array = array;
    this.layers = createLayers(gl);
  }

  static create(canvas: HTMLCanvasElement): MockupWarp {
    return new MockupWarp(canvas);
  }

  get lost(): boolean {
    return this.gl.isContextLost();
  }

  // Whether there's a device and a photo the GPU took, to draw again
  get ready(): boolean {
    return this.layers !== null && this.size.width > 0 && !this.lost;
  }

  setDevice(
    base: Raster,
    mask: Raster,
    overlay: Raster,
    corners: readonly [Point, Point, Point, Point]
  ) {
    const { width, height } = base;
    const fits = (image: Raster) =>
      image.width === width &&
      image.height === height &&
      Math.max(width, height) <= this.maxTexture &&
      width > 0 &&
      height > 0;
    if (!(fits(base) && fits(mask) && fits(overlay))) {
      throw new Error(DEVICE_MESSAGE);
    }
    this.layers ??= createLayers(this.gl);
    this.size = { height, width };
    const { canvas } = this.gl;
    canvas.width = width;
    canvas.height = height;
    this.inverse = screenHomography(corners).inverse;
    this.upload(this.layers.base, base.source);
    this.upload(this.layers.mask, mask.source);
    this.upload(this.layers.overlay, overlay.source);
    this.unchecked = true;
  }

  setPhoto(image: Raster) {
    const { layers } = this;
    if (!layers) {
      throw new Error(GPU_MESSAGE);
    }
    this.unchecked = true;
    const long = Math.max(image.width, image.height);
    const limit = Math.min(MAX_IMAGE_SIDE, this.maxTexture);
    if (long <= limit) {
      this.upload(layers.photo, image.source);
      this.gl.generateMipmap(this.gl.TEXTURE_2D);
      return;
    }
    const scale = limit / long;
    const copy = document.createElement("canvas");
    copy.width = Math.max(1, Math.round(image.width * scale));
    copy.height = Math.max(1, Math.round(image.height * scale));
    const context = copy.getContext("2d");
    if (!context) {
      throw new Error(GPU_MESSAGE);
    }
    context.drawImage(image.source, 0, 0, copy.width, copy.height);
    this.upload(layers.photo, copy);
    this.gl.generateMipmap(this.gl.TEXTURE_2D);
  }

  // False when nothing was drawn or the GPU failed the new pictures (out of
  // memory, a lost context): their textures are deleted, and nothing draws
  // until setDevice and setPhoto again. getError waits for the GPU, so only
  // the first draw after an upload asks it; png asks again.
  draw(crop: ImageCrop): boolean {
    const { gl, layers } = this;
    if (!layers || this.size.width === 0 || gl.isContextLost()) {
      return false;
    }
    gl.viewport(0, 0, this.size.width, this.size.height);
    gl.useProgram(this.program);
    this.bind(MOCKUP_UNITS.base, layers.base, this.slots.base);
    this.bind(MOCKUP_UNITS.mask, layers.mask, this.slots.mask);
    this.bind(MOCKUP_UNITS.photo, layers.photo, this.slots.photo);
    this.bind(MOCKUP_UNITS.overlay, layers.overlay, this.slots.overlay);
    gl.uniformMatrix3fv(this.slots.inverse, false, columnMajor(this.inverse));
    gl.uniform4f(this.slots.crop, crop.x, crop.y, crop.width, crop.height);
    gl.uniform2f(this.slots.size, this.size.width, this.size.height);
    // This context is premultiplied, so the colour stays as it is
    gl.uniform1f(this.slots.straight, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (this.unchecked) {
      return this.confirm();
    }
    return true;
  }

  // Copies the drawing buffer before yielding, then encodes that copy. Null
  // when the GPU failed the draw, so a blank or stale screen never ships.
  png(crop: ImageCrop): Promise<Blob | null> {
    if (!(this.draw(crop) && this.confirm())) {
      return Promise.resolve(null);
    }
    const copy = new OffscreenCanvas(this.size.width, this.size.height);
    const context = copy.getContext("2d");
    if (!context) {
      return Promise.resolve(null);
    }
    context.drawImage(this.gl.canvas, 0, 0);
    return copy.convertToBlob({ type: "image/png" });
  }

  dispose() {
    // React may set up another renderer on this same canvas after cleanup.
    // Release our resources without destroying the canvas's shared context.
    const { gl } = this;
    this.forget();
    gl.deleteVertexArray(this.array);
    gl.deleteProgram(this.program);
  }

  // Checks the GPU took everything since the last check; if not, a failed
  // upload left its texture without the pictures, so all of them go.
  private confirm(): boolean {
    this.unchecked = false;
    if (glSucceeded(this.gl)) {
      return true;
    }
    this.forget();
    this.size = { height: 0, width: 0 };
    return false;
  }

  private forget() {
    const { gl, layers } = this;
    if (!layers) {
      return;
    }
    gl.deleteTexture(layers.base);
    gl.deleteTexture(layers.mask);
    gl.deleteTexture(layers.photo);
    gl.deleteTexture(layers.overlay);
    this.layers = null;
  }

  private upload(target: WebGLTexture, source: TexImageSource) {
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D, target);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    // ImageBitmaps arrive premultiplied and ignore this; it premultiplies the
    // canvas a large photo is scaled into.
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  }

  private bind(
    unit: number,
    target: WebGLTexture,
    uniform: WebGLUniformLocation
  ) {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, target);
    gl.uniform1i(uniform, unit);
  }
}
