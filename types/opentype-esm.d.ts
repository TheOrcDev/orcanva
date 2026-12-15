// opentype.js's ES build, imported by path in lib/export/server-fonts.ts so
// that Node and tsx load the same file a bundler does. It has the same API
// that @types/opentype.js describes for the package.
declare module "opentype.js/dist/opentype.mjs" {
  export { parse } from "opentype.js";
}
