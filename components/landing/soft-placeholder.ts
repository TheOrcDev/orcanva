import type { StaticImageData } from "next/image";

// What shows until a picture arrives: its own few-pixel thumbnail, stretched,
// which the browser already smooths into a blur. next/image's
// placeholder="blur" also runs it through an SVG blur filter, and drawing
// that filter across a whole screen held up the page's first paint.
// SOFT_PLACEHOLDER draws the thumbnail it finds in --soft.
export const softThumbnail = ({ blurDataURL }: StaticImageData): string =>
  `url("${blurDataURL}")`;

export const SOFT_PLACEHOLDER =
  "bg-(image:--soft) bg-cover bg-center bg-no-repeat";
