// Whether the pictures on a page are ready to download: a mockup's, and an
// image's or a frame's photo. The editor shows them whatever their state, so
// the element stays visible: a mockup is a box while its device art loads,
// the device with an empty screen while its picture loads, a grey box named
// after the device when its art failed; a photo is a grey box while it loads
// and a red one when it failed or is gone. A download fails instead of
// shipping one of those (renderPage's failOnUnready); thumbnails and
// previews draw whatever is there.

// Why a mockup with a picture can't be downloaded yet:
// - loading: its device art or picture is still loading (or its composite
//   isn't drawn yet)
// - art-failed: its device art failed to load
// - picture-failed: its picture failed to load or decode, or is gone
// - undrawn: neither the GPU nor the CPU could draw it (paintMockup)
export type MockupProblem =
  | "loading"
  | "art-failed"
  | "picture-failed"
  | "undrawn";

// The picture assigned to a mockup: none (an empty screen, on purpose),
// loading, loaded, or failed (or gone)
export type PictureState = "none" | "loading" | "ready" | "error";

// The picture's state from its asset: none when the mockup has none; a
// picture that loaded draws even if its asset has since gone missing
export const mockupPictureState = ({
  assigned,
  missing,
  status,
}: {
  assigned: boolean;
  missing: boolean;
  status: "loading" | "ready" | "error";
}): PictureState => {
  if (!assigned) {
    return "none";
  }
  if (status === "ready") {
    return "ready";
  }
  return missing ? "error" : status;
};

// The composite a mockup's node shows: drawn with the node's picture, not
// drawn yet, or drawn with an empty screen because nothing could draw it
export type CompositeState = "drawn" | "pending" | "undrawn";

interface MockupState {
  art: "loading" | "ready" | "error";
  picture: PictureState;
  composite: CompositeState;
}

// A mockup with a known device and a picture is ready only once its
// composite was drawn with that picture. One without a picture is ready
// as it is: its empty screen (or, when its art failed, the grey box) is
// what it shows. An unknown device draws a grey box and isn't checked.
export const mockupProblem = ({
  art,
  composite,
  picture,
}: MockupState): MockupProblem | null => {
  if (picture === "none") {
    return null;
  }
  if (art === "error") {
    return "art-failed";
  }
  if (picture === "error") {
    return "picture-failed";
  }
  if (art === "loading" || picture === "loading" || composite === "pending") {
    return "loading";
  }
  return composite === "undrawn" ? "undrawn" : null;
};

// Mockup canvases showing the device with an empty screen because their
// picture couldn't be drawn (neither the GPU nor the CPU could)
const undrawn = new WeakSet<object>();

export const markMockupUndrawn = (canvas: object, isUndrawn: boolean) => {
  if (isUndrawn) {
    undrawn.add(canvas);
  } else {
    undrawn.delete(canvas);
  }
};

export const isUndrawnMockup = (image: unknown): boolean =>
  typeof image === "object" && image !== null && undrawn.has(image);

// Why a photo (an image's or a frame's) can't be downloaded yet, like a
// mockup's picture: still loading (past the export's wait), or failed to
// load or gone, which retrying can't fix
export type PhotoProblem = "photo-loading" | "photo-failed";

// What keeps a page from downloading
export type UnreadyProblem = MockupProblem | PhotoProblem;

// The problem of a photo still drawn as its placeholder, from its image and
// asset the way a mockup's picture is judged (mockupPictureState): a photo
// that loaded draws even if its asset has since gone missing
export const photoProblem = (picture: {
  missing: boolean;
  status: "loading" | "ready" | "error";
}): PhotoProblem | null => {
  const state = mockupPictureState({ assigned: true, ...picture });
  if (state === "loading") {
    return "photo-loading";
  }
  return state === "error" ? "photo-failed" : null;
};

// The problem of the Konva node each picture draws: a mockup's loading box,
// grey box or composite's image (kept by MockupNode and useMockupCanvas),
// and a photo's placeholder (PhotoNode). Konva nodes on the page, so the
// off-screen pages a multi-page download draws are checked the same way.
const nodeProblems = new WeakMap<object, UnreadyProblem>();

const markNode = (node: object | null, problem: UnreadyProblem | null) => {
  if (!node) {
    return;
  }
  if (problem) {
    nodeProblems.set(node, problem);
  } else {
    nodeProblems.delete(node);
  }
};

export const markMockupNode = (
  node: object | null,
  problem: MockupProblem | null
) => markNode(node, problem);

export const markPhotoNode = (
  node: object | null,
  problem: PhotoProblem | null
) => markNode(node, problem);

export const nodeProblem = (node: object): UnreadyProblem | null =>
  nodeProblems.get(node) ?? null;

// A mockup's node's mark (what its tests read)
export const mockupNodeProblem = (node: object): UnreadyProblem | null =>
  nodeProblem(node);

// Retrying can't fix failures, so they're named before anything loading
const SEVERITY: Record<UnreadyProblem, number> = {
  "art-failed": 2,
  loading: 0,
  "photo-failed": 3,
  "photo-loading": 0,
  "picture-failed": 3,
  undrawn: 1,
};

// The worst problem on a page, or null when everything is ready
export const worstProblem = (
  problems: Iterable<UnreadyProblem | null>
): UnreadyProblem | null => {
  let worst: UnreadyProblem | null = null;
  for (const problem of problems) {
    if (problem && (!worst || SEVERITY[problem] > SEVERITY[worst])) {
      worst = problem;
    }
  }
  return worst;
};

const MESSAGES: Record<UnreadyProblem, string> = {
  "art-failed":
    "A mockup's device couldn't be loaded. Check your connection and reload the page.",
  loading:
    "A mockup's device or picture is still loading. Try again in a moment.",
  "photo-failed":
    "A picture couldn't be loaded. Replace or remove the picture.",
  "photo-loading": "A picture is still loading. Try again in a moment.",
  "picture-failed":
    "A mockup's picture couldn't be loaded. Replace or remove the picture.",
  undrawn: "A mockup's picture couldn't be drawn in this browser.",
};

// A download refused because a picture on the page isn't ready (`problem`
// says why)
export class UnreadyPageError extends Error {
  readonly problem: UnreadyProblem;

  constructor(problem: UnreadyProblem) {
    super(MESSAGES[problem]);
    this.name = "UnreadyPageError";
    this.problem = problem;
  }
}
