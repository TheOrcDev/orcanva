// The decisions behind "Use in a design" on the mockups page, kept apart
// from React so they can be tested on their own.

import { fitsInDesign } from "@/lib/mockups/handoff";
import type { MockupHandoff, stashMockup } from "@/lib/mockups/handoff";

// Said where the picture is still on the page when the browser wouldn't
// keep it for the editor (IndexedDB refused the write, e.g. over quota)
export const UNKEPT_MESSAGE =
  "Your browser couldn't keep the picture for the editor. Free some space, or download the mockup instead.";

// Who's viewing, as far as the session says so far
type Viewer = "pending" | "signed-in" | "guest";

export const viewerOf = ({
  data,
  isPending,
}: {
  data?: { user?: unknown } | null;
  isPending: boolean;
}): Viewer => {
  if (data?.user) {
    return "signed-in";
  }
  return isPending ? "pending" : "guest";
};

// Where "Use in a design" stands once the viewer asked for it: nothing
// asked ("idle"), waiting for the session to say who they are, the design
// picker (signed in), or sign-up first (a guest). A picker left open when
// the session turns out to have no user goes to sign-up too, but not while
// `restoring` the picture taken back after signing up: it waits for it, so
// sign-up stashes the picture rather than an empty mockup. The picker
// itself opens at once and waits for the picture.
type PickerStep = "idle" | "waiting" | "choosing" | "signing-up";

export const pickerStep = (
  asked: boolean,
  viewer: Viewer,
  restoring = false
): PickerStep => {
  if (!asked) {
    return "idle";
  }
  if (viewer === "pending") {
    return "waiting";
  }
  if (viewer === "signed-in") {
    return "choosing";
  }
  return restoring ? "waiting" : "signing-up";
};

// Back from signing up (?use=1), whether to ask for "Use in a design" as
// if the viewer had clicked it, once the session says who they are (null
// until then), so pickerStep governs the reopened picker like any other: a
// user lost while it's open sends it to sign-up. A guest landing there
// (signed out meanwhile, or a link passed on) isn't sent to sign-up as the
// page loads: the page shows the picture and "Use in a design".
export const askedOnReturn = (viewer: Viewer): boolean | null => {
  if (viewer === "pending") {
    return null;
  }
  return viewer === "signed-in";
};

// What a stash holds, without the time it's stashed at
type Entry = Parameters<typeof stashMockup>[1];
type Picture = Omit<MockupHandoff, "createdAt">;

// How stashing went: kept ("stashed"), a picture the editor would refuse
// ("too-large"), or one the browser wouldn't keep ("unkept"), which stays
// on the page for the viewer to download or go on without
export type Stashed = "stashed" | "too-large" | "unkept";

// Keeps `picture` under `token` with `write` (stashMockup), or without one
// (the viewer goes on without it) just the device. Only a picture's stash
// failing is reported: a device alone that can't be kept (no IndexedDB)
// leaves a new design with the empty mockup it's made with, and an
// existing one as it was.
export const stashPicture = async (
  token: string,
  deviceId: string,
  picture: Picture | null,
  write: (token: string, entry: Entry) => Promise<void>
): Promise<Stashed> => {
  if (picture === null) {
    await write(token, { blob: null, deviceId }).catch(() => null);
    return "stashed";
  }
  if (!fitsInDesign(picture.blob)) {
    return "too-large";
  }
  try {
    await write(token, picture);
    return "stashed";
  } catch {
    return "unkept";
  }
};

// How going to a design ended: on the way ("gone"), dropped because the
// dialog closed (or a later choice was made) meanwhile, or stopped by the
// stash
type Left = "gone" | "dropped" | Exclude<Stashed, "stashed">;

// Stashes, then makes the design when `destination` is null (a new one),
// then goes. `isCurrent` says whether this is still the choice to act on:
// it's checked after the stash, so a dialog closed meanwhile never makes a
// design, and again before going. A design that can't be made rejects.
export const goToDesign = async ({
  create,
  destination,
  go,
  isCurrent,
  stash,
}: {
  create: () => Promise<{ id: string }>;
  destination: string | null;
  go: (designId: string) => void;
  isCurrent: () => boolean;
  stash: () => Promise<Stashed>;
}): Promise<Left> => {
  const stashed = await stash();
  if (stashed !== "stashed") {
    return stashed;
  }
  if (!isCurrent()) {
    return "dropped";
  }
  let designId = destination;
  if (designId === null) {
    const made = await create();
    designId = made.id;
  }
  if (!isCurrent()) {
    return "dropped";
  }
  go(designId);
  return "gone";
};

// Stashes a guest's picture, then goes to sign-up. `isCurrent` says
// whether this is still the request to act on: another picture, device or
// request, or the gallery, replaces it while the picture is stashed, so
// it's checked after the stash, before going or saying how the stash went.
export const goToSignUp = async ({
  go,
  isCurrent,
  stash,
}: {
  go: () => void;
  isCurrent: () => boolean;
  stash: () => Promise<Stashed>;
}): Promise<Left> => {
  const stashed = await stash();
  if (!isCurrent()) {
    return "dropped";
  }
  if (stashed !== "stashed") {
    return stashed;
  }
  go();
  return "gone";
};
