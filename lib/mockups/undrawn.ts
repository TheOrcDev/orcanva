// Whether a mockup on the page is ready to download. The editor shows a
// mockup whatever its state, so the element stays visible: a box while its
// device art loads, the device with an empty screen while its picture
// loads, a grey box named after the device when its art failed. A download
// fails instead of shipping one of those (renderPage's failOnUndrawnMockups);
// thumbnails and previews draw whatever is there.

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

// The problem of the Konva node each mockup draws (its loading box, its
// grey box, or its composite's image), kept up to date by MockupNode and
// useMockupCanvas. Konva nodes on the page, so the off-screen pages a
// multi-page download draws are checked the same way.
const nodeProblems = new WeakMap<object, MockupProblem>();

export const markMockupNode = (
  node: object | null,
  problem: MockupProblem | null
) => {
  if (!node) {
    return;
  }
  if (problem) {
    nodeProblems.set(node, problem);
  } else {
    nodeProblems.delete(node);
  }
};

export const mockupNodeProblem = (node: object): MockupProblem | null =>
  nodeProblems.get(node) ?? null;

// Retrying can't fix these, so they're named before a mockup still loading
const SEVERITY: Record<MockupProblem, number> = {
  "art-failed": 2,
  loading: 0,
  "picture-failed": 3,
  undrawn: 1,
};

// The worst problem among a page's mockups, or null when all are ready
export const worstMockupProblem = (
  problems: Iterable<MockupProblem | null>
): MockupProblem | null => {
  let worst: MockupProblem | null = null;
  for (const problem of problems) {
    if (problem && (!worst || SEVERITY[problem] > SEVERITY[worst])) {
      worst = problem;
    }
  }
  return worst;
};

const MESSAGES: Record<MockupProblem, string> = {
  "art-failed":
    "A mockup's device couldn't be loaded. Check your connection and reload the page.",
  loading:
    "A mockup's device or picture is still loading. Try again in a moment.",
  "picture-failed":
    "A mockup's picture couldn't be loaded. Replace or remove the picture.",
  undrawn: "A mockup's picture couldn't be drawn in this browser.",
};

// A download refused because a mockup isn't ready (`problem` says why)
export class UndrawnMockupError extends Error {
  readonly problem: MockupProblem;

  constructor(problem: MockupProblem) {
    super(MESSAGES[problem]);
    this.name = "UndrawnMockupError";
    this.problem = problem;
  }
}
