import { useSyncExternalStore } from "react";

const COARSE_QUERY = "(pointer: coarse)";

const subscribe = (onChange: () => void) => {
  const query = window.matchMedia(COARSE_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};

const isCoarsePointer = () => window.matchMedia(COARSE_QUERY).matches;

// The main pointer is a finger (phones, tablets), so handles on the canvas
// need to be bigger; false while rendering on the server
export const useCoarsePointer = (): boolean =>
  useSyncExternalStore(subscribe, isCoarsePointer, () => false);
