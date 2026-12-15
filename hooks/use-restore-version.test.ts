// A restore refused because the design is newer than this tab's code puts
// the tab in the reload prompt, as a refused save does; other refusals only
// say the restore failed
import { afterEach, describe, expect, it, vi } from "vitest";

import { toast } from "@/components/ui/toast";
import { restoreIn } from "@/hooks/use-restore-version";
import { createDocument } from "@/lib/document/factories";
import { createEditorStore } from "@/lib/editor/store";

vi.mock("@/components/ui/toast", () => ({
  toast: { add: vi.fn(), close: vi.fn() },
}));

const VERSION = "44444444-4444-4444-8444-444444444444";

const storeOn = () =>
  createEditorStore({
    assets: [],
    designId: "11111111-1111-4111-8111-111111111111",
    document: createDocument({ height: 800, width: 800 }),
    hasThumbnail: false,
    libraryIds: [],
    name: "Test",
    role: "owner",
    viewer: null,
    visibility: "public",
  });

const answer = (body: object, status: number) =>
  vi.fn(() => Promise.resolve(Response.json(body, { status })));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.mocked(toast.add).mockClear();
});

describe("restoreIn", () => {
  it("shows the reload prompt when the design is newer than this tab", async () => {
    vi.stubGlobal("fetch", answer({ code: "outdated", error: "Reload" }, 409));
    const store = storeOn();
    await restoreIn(store, VERSION);
    expect(store.getState().outdated).toBe(true);
    expect(store.getState().restoring).toBe(false);
    expect(toast.add).not.toHaveBeenCalled();
  });

  it("only says the restore failed for other refusals", async () => {
    vi.stubGlobal("fetch", answer({ error: "Not found" }, 404));
    const store = storeOn();
    await restoreIn(store, VERSION);
    expect(store.getState().outdated).toBe(false);
    expect(toast.add).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Couldn't restore this version" })
    );
  });
});
