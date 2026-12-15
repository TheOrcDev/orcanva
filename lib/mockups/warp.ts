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

// One WebGL2 context for a canvas. Drawing and the PNG snapshot happen in
// the same turn, so the context leaves preserveDrawingBuffer off.
export class MockupWarp {
  private readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;
  private readonly slots: Slots;
  private readonly base: WebGLTexture;
  private readonly mask: WebGLTexture;
  private readonly photo: WebGLTexture;
  private readonly overlay: WebGLTexture;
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
    this.base = texture(gl);
    this.mask = texture(gl);
    this.photo = texture(gl);
    // The photo is shrunk onto the screen, so it reads from a mip chain as in
    // the editor; the device art is drawn 1:1
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      gl.LINEAR_MIPMAP_LINEAR
    );
    this.overlay = texture(gl);
  }

  static create(canvas: HTMLCanvasElement): MockupWarp {
    return new MockupWarp(canvas);
  }

  get lost(): boolean {
    return this.gl.isContextLost();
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
    this.size = { height, width };
    const { canvas } = this.gl;
    canvas.width = width;
    canvas.height = height;
    this.inverse = screenHomography(corners).inverse;
    this.upload(this.base, base.source);
    this.upload(this.mask, mask.source);
    this.upload(this.overlay, overlay.source);
  }

  setPhoto(image: Raster) {
    const long = Math.max(image.width, image.height);
    const limit = Math.min(MAX_IMAGE_SIDE, this.maxTexture);
    if (long <= limit) {
      this.upload(this.photo, image.source);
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
    this.upload(this.photo, copy);
    this.gl.generateMipmap(this.gl.TEXTURE_2D);
  }

  draw(crop: ImageCrop) {
    if (this.size.width === 0 || this.gl.isContextLost()) {
      return;
    }
    const { gl } = this;
    gl.viewport(0, 0, this.size.width, this.size.height);
    gl.useProgram(this.program);
    this.bind(MOCKUP_UNITS.base, this.base, this.slots.base);
    this.bind(MOCKUP_UNITS.mask, this.mask, this.slots.mask);
    this.bind(MOCKUP_UNITS.photo, this.photo, this.slots.photo);
    this.bind(MOCKUP_UNITS.overlay, this.overlay, this.slots.overlay);
    gl.uniformMatrix3fv(this.slots.inverse, false, columnMajor(this.inverse));
    gl.uniform4f(this.slots.crop, crop.x, crop.y, crop.width, crop.height);
    gl.uniform2f(this.slots.size, this.size.width, this.size.height);
    // This context is premultiplied, so the colour stays as it is
    gl.uniform1f(this.slots.straight, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // Copies the drawing buffer before yielding, then encodes that copy.
  png(crop: ImageCrop): Promise<Blob | null> {
    if (this.gl.isContextLost() || this.size.width === 0) {
      return Promise.resolve(null);
    }
    this.draw(crop);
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
    gl.deleteTexture(this.base);
    gl.deleteTexture(this.mask);
    gl.deleteTexture(this.photo);
    gl.deleteTexture(this.overlay);
    gl.deleteVertexArray(this.array);
    gl.deleteProgram(this.program);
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
