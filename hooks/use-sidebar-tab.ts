"use client";

import { useSyncExternalStore } from "react";

// Asks the tools sidebar (or a phone's tab bar) to open a tab from
// anywhere in the editor, e.g. a mockup's "Replace picture" opening
// Uploads. Each request is a new object, so asking for the open tab again
// still counts.
interface SidebarRequest {
  tab: string;
  // The mockup the picture is for, which Uploads offers to fill
  mockupId: string | null;
}

let latest: SidebarRequest | null = null;
const listeners = new Set<() => void>();

export const requestSidebarTab = (
  tab: string,
  mockupId: string | null = null
) => {
  latest = { mockupId, tab };
  for (const listener of listeners) {
    listener();
  }
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const getSnapshot = () => latest;
const getServerSnapshot = () => null;

// The latest request, or null before any
export const useSidebarRequest = (): SidebarRequest | null =>
  useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
