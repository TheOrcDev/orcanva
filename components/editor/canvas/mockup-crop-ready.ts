import { readiness } from "@/lib/mockups/adjust-picture";

// Set by MockupCropOverlay and MockupCropToolbar while they're mounted
// (always, in the workspace, once their chunk is in), so adjusting a
// mockup's picture starts only when their keys, pinch and buttons work
export const mockupCropMounted = readiness(["overlay", "toolbar"]);
