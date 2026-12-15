import type { Matrix3 } from "@/lib/mockups/homography";

// The mockup shader, shared by the landing page's own context (warp.ts) and
// the editor's shared one (render.ts), so the page, the editor and its
// exports draw a device the same way. raster.ts is the same composite on
// the CPU.

// One full-screen triangle from gl_VertexID, for a context with no vertex
// buffers (warp.ts). The editor's context draws its own full-screen pair.
export const MOCKUP_VERTEX_SHADER = `#version 300 es
void main() {
  float x = gl_VertexID == 1 ? 3.0 : -1.0;
  float y = gl_VertexID == 2 ? 3.0 : -1.0;
  gl_Position = vec4(x, y, 0.0, 1.0);
}`;

// Top-left pixels. The photo is sampled in crop space, then the mask and the
// glass are composited in the shader so the preview and the PNG match. Every
// texture is premultiplied, so filtering never bleeds the colour of
// transparent texels and source-over is a plain sum. The photo is read
// outside any branch so a mipmapped photo gets its derivatives everywhere.
// u_straight turns the result back into straight colour for a context
// without premultipliedAlpha.
export const MOCKUP_FRAGMENT_SHADER = `#version 300 es
precision highp float;
uniform sampler2D u_base;
uniform sampler2D u_mask;
uniform sampler2D u_photo;
uniform sampler2D u_overlay;
uniform mat3 u_inverse;
uniform vec4 u_crop;
uniform vec2 u_size;
uniform float u_straight;
out vec4 outColor;

void main() {
  vec2 pixel = vec2(gl_FragCoord.x, u_size.y - gl_FragCoord.y);
  vec2 deviceUv = pixel / u_size;
  vec4 base = texture(u_base, deviceUv);
  vec4 mask = texture(u_mask, deviceUv);
  vec4 glaze = texture(u_overlay, deviceUv);
  vec3 hom = u_inverse * vec3(pixel, 1.0);
  vec2 uv = hom.xy / hom.z;
  bool inside = uv.x >= 0.0 && uv.y >= 0.0 && uv.x <= 1.0 && uv.y <= 1.0;
  vec4 photo = texture(u_photo, u_crop.xy + clamp(uv, 0.0, 1.0) * u_crop.zw);
  vec4 screen = inside ? photo * mask.a : vec4(0.0);
  vec4 under = screen + base * (1.0 - screen.a);
  vec4 color = glaze + under * (1.0 - glaze.a);
  if (u_straight > 0.5) {
    color = color.a > 0.0 ? vec4(color.rgb / color.a, color.a) : vec4(0.0);
  }
  outColor = color;
}`;

// Uniform names, and the texture unit each picture is bound to
export const MOCKUP_UNIFORMS = {
  base: "u_base",
  crop: "u_crop",
  inverse: "u_inverse",
  mask: "u_mask",
  overlay: "u_overlay",
  photo: "u_photo",
  size: "u_size",
  straight: "u_straight",
} as const;

export const MOCKUP_UNITS = {
  base: 0,
  mask: 1,
  overlay: 3,
  photo: 2,
} as const;

// An empty screen's colour, straight sRGB 0-255: a light grey that reads as a
// blank display rather than a missing picture
export const EMPTY_SCREEN = { b: 228, g: 229, r: 231 } as const;

// The homography is row-major; WebGL consumes column-major matrices
export const columnMajor = (matrix: Matrix3): Float32Array =>
  Float32Array.from([
    matrix[0],
    matrix[3],
    matrix[6],
    matrix[1],
    matrix[4],
    matrix[7],
    matrix[2],
    matrix[5],
    matrix[8],
  ]);
