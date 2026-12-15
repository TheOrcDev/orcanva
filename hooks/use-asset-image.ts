"use client";

import { useEffect, useState } from "react";

import { getLoadedImage, watchImage } from "@/lib/editor/image-cache";

type AssetImageState =
  | { status: "loading"; image: undefined }
  | { status: "ready"; image: HTMLImageElement }
  | { status: "error"; image: undefined };

interface UrlState {
  url?: string;
  value: AssetImageState;
}

const LOADING: AssetImageState = { image: undefined, status: "loading" };
const ERROR: AssetImageState = { image: undefined, status: "error" };

const initialState = (url: string | undefined): AssetImageState => {
  const image = url ? getLoadedImage(url) : undefined;
  return image ? { image, status: "ready" } : LOADING;
};

// The state after a load reported `image` (null: it failed); the same
// object when nothing changed, so React skips the render
const reported = (
  previous: UrlState,
  url: string,
  image: HTMLImageElement | null
): UrlState => {
  const value: AssetImageState = image ? { image, status: "ready" } : ERROR;
  const same =
    previous.url === url &&
    previous.value.status === value.status &&
    previous.value.image === value.image;
  return same ? previous : { url, value };
};

export const useAssetImage = (url: string | undefined): AssetImageState => {
  const [state, setState] = useState<UrlState>(() => ({
    url,
    value: initialState(url),
  }));

  // Reset synchronously when the URL changes (derived state, not an effect)
  let current = state;
  if (state.url !== url) {
    current = { url, value: initialState(url) };
    setState(current);
  }

  // Watches the URL while mounted, so a picture that failed and then loads
  // for someone else (an export's retry) shows here too
  useEffect(() => {
    if (!url) {
      return;
    }
    return watchImage(url, (image) => {
      setState((previous) => reported(previous, url, image));
    });
  }, [url]);

  return current.value;
};
