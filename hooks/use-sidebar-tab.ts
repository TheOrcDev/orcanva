"use client";

import { useSyncExternalStore } from "react";

// Asks the tools sidebar (or a phone's tab bar) to open a tab from
// anywhere in the editor, e.g. a mockup's "Replace picture" opening
// Uploads. Each request is a new object, so asking for the open tab again
// still counts.
interface SidebarRequest {
  tab: string;
}

let latest: SidebarRequest | null = null;
// The mockup the panel just opened picks a picture for, which Uploads
// offers to fill. It lasts that one visit: leaving the tab (or closing a
// phone's panel) or selecting anything else ends it, and a request
// without one (or opening the tab by hand) never carries one.
let pictureTarget: string | null = null;
const listeners = new Set<() => void>();

const notify = () => {
  for (const listener of listeners) {
    listener();
  }
};

export const requestSidebarTab = (
  tab: string,
  mockupId: string | null = null
) => {
  latest = { tab };
  pictureTarget = mockupId;
  notify();
};

// Ends the picture target: the sidebar left the tab, or the target (when
// given, only that one) is no longer what's selected
export const endPictureTarget = (mockupId?: string) => {
  if (
    pictureTarget === null ||
    (mockupId !== undefined && mockupId !== pictureTarget)
  ) {
    return;
  }
  pictureTarget = null;
  notify();
};

export const getPictureTarget = (): string | null => pictureTarget;

// Whether the target is still the one thing selected, and a mockup
const holdsPictureTarget = (
  mockupId: string,
  selectedIds: readonly string[],
  isMockup: (id: string) => boolean
): boolean =>
  selectedIds.length === 1 && selectedIds[0] === mockupId && isMockup(mockupId);

// Ends the target once the selection moved off it (deselected, another
// element selected, or the mockup deleted), so selecting it again later
// doesn't bring it back
export const syncPictureTarget = (
  selectedIds: readonly string[],
  isMockup: (id: string) => boolean
) => {
  if (
    pictureTarget !== null &&
    !holdsPictureTarget(pictureTarget, selectedIds, isMockup)
  ) {
    endPictureTarget(pictureTarget);
  }
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

// One sidebar or mobile tab bar owns the visit to Uploads. Leaving the
// editor or swapping layouts ends that visit even without a tab change.
// Individual picture controls can unmount while the visit continues.
const subscribeSidebar = (listener: () => void) => {
  const unsubscribe = subscribe(listener);
  return () => {
    unsubscribe();
    endPictureTarget();
  };
};

const getSnapshot = () => latest;
const getServerSnapshot = () => null;

// The latest request, or null before any
export const useSidebarRequest = (): SidebarRequest | null =>
  useSyncExternalStore(subscribeSidebar, getSnapshot, getServerSnapshot);

// The mockup Uploads picks a picture for, or null
export const usePictureTarget = (): string | null =>
  useSyncExternalStore(subscribe, getPictureTarget, getServerSnapshot);
