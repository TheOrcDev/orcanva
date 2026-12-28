import Image, { getImageProps } from "next/image";
import type { StaticImageData } from "next/image";
import { preload } from "react-dom";

import {
  SOFT_PLACEHOLDER,
  softThumbnail,
} from "@/components/landing/soft-placeholder";
import { WarmHiddenTheme } from "@/components/landing/warm-hidden-theme";
import { cn } from "@/lib/utils";

interface ThemedImageProps {
  alt: string;
  className?: string;
  dark: StaticImageData;
  // On the first screen: "high" for the picture the page is about, "auto"
  // for others. Leave it out further down.
  early?: "auto" | "high";
  fill?: boolean;
  light: StaticImageData;
  sizes: string;
}

const candidates = (
  src: StaticImageData,
  { alt, fill, sizes }: ThemedImageProps
) => {
  const { props } = getImageProps({ alt, fill, sizes, src });
  return { sizes, srcSet: props.srcSet ?? "" };
};

// A lazy image is only found once the stylesheet and layout are done; this
// lets the browser ask for it straight from the HTML. The page is static, so
// the choice of theme is the system's: right for every first visit. Someone
// who picked the other theme here before gets that one from their cache, or
// as before from the <img>, and the system's one early instead of after load
// (WarmHiddenTheme), so it's never an extra download.
const preloadFor = (
  scheme: "dark" | "light",
  { src }: StaticImageData,
  { sizes, srcSet }: ReturnType<typeof candidates>,
  fetchPriority: "auto" | "high"
) => {
  preload(src, {
    as: "image",
    fetchPriority,
    imageSizes: sizes,
    imageSrcSet: srcSet,
    media: `(prefers-color-scheme: ${scheme})`,
  });
};

// A picture with a day and a night version. The theme class decides which
// shows, so there's no flash on load. Both <img>s are lazy, which skips the
// hidden one, and a soft placeholder stands in until the visible one
// arrives. The hidden one is fetched once the page is idle, so switching
// themes doesn't wait for it.
export const ThemedImage = (props: ThemedImageProps) => {
  const { alt, className, dark, early, fill, light, sizes } = props;
  const lightCandidates = candidates(light, props);
  const darkCandidates = candidates(dark, props);
  if (early) {
    preloadFor("light", light, lightCandidates, early);
    preloadFor("dark", dark, darkCandidates, early);
  }
  return (
    <>
      <Image
        src={light}
        alt={alt}
        fill={fill}
        fetchPriority={early}
        sizes={sizes}
        style={{ "--soft": softThumbnail(light) }}
        className={cn("dark:hidden", SOFT_PLACEHOLDER, className)}
      />
      <Image
        src={dark}
        alt={alt}
        fill={fill}
        fetchPriority={early}
        sizes={sizes}
        style={{ "--soft": softThumbnail(dark) }}
        className={cn("hidden dark:block", SOFT_PLACEHOLDER, className)}
      />
      <WarmHiddenTheme light={lightCandidates} dark={darkCandidates} />
    </>
  );
};
