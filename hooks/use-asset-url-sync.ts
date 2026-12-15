"use client";

import { useEffect } from "react";

import { useEditorStoreApi } from "@/components/editor/editor-store-context";
import { watchEditorImages } from "@/lib/editor/editor-images";

// Keeps the export image-preloader's assetId → URL map current, and the
// images the open design's pages use decoded while the editor is open
export const useAssetUrlSync = () => {
  const store = useEditorStoreApi();

  useEffect(() => watchEditorImages(store), [store]);
};
