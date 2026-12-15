"use client";

import { useCallback } from "react";

import { useEditorStoreApi } from "@/components/editor/editor-store-context";
import type { Size } from "@/lib/document/geometry";
import type { DesignElement } from "@/lib/document/schema";
import { insertAfterAdjusting } from "@/lib/editor/outside-changes";

// Builds an element for the current page size, adds it on top, selects it;
// a crop under way is kept first, so the insert is an undo step of its own
export const useInsertElement = () => {
  const store = useEditorStoreApi();
  return useCallback(
    (build: (page: Size) => DesignElement) =>
      insertAfterAdjusting(store, build),
    [store]
  );
};
