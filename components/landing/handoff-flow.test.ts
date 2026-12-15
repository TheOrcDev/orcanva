import { describe, expect, it, vi } from "vitest";

import {
  askedOnReturn,
  goToDesign,
  goToSignUp,
  pickerStep,
  stashPicture,
  viewerOf,
} from "@/components/landing/handoff-flow";
import type { Stashed } from "@/components/landing/handoff-flow";
import { MAX_UPLOAD_BYTES } from "@/lib/storage/keys";

const TOKEN = "3b241101-e2bb-4255-8caf-4136c566a962";

const picture = (size = 4) => ({
  blob: new Blob([new Uint8Array(size)], { type: "image/png" }),
  crop: null,
  deviceId: "iphone-16",
  name: "shot.png",
});

describe("the viewer", () => {
  it("is pending until the session says, then signed in or a guest", () => {
    expect(viewerOf({ data: null, isPending: true })).toBe("pending");
    expect(viewerOf({ data: { user: { id: "a" } }, isPending: false })).toBe(
      "signed-in"
    );
    expect(viewerOf({ data: null, isPending: false })).toBe("guest");
  });
});

describe("use in a design, by who's viewing", () => {
  it("does nothing until asked", () => {
    expect(pickerStep(false, "pending")).toBe("idle");
    expect(pickerStep(false, "guest")).toBe("idle");
  });

  it("waits for a session still on its way rather than opening the picker", () => {
    expect(pickerStep(true, "pending")).toBe("waiting");
  });

  it("opens the picker for a signed-in viewer and sends a guest to sign up", () => {
    expect(pickerStep(true, "signed-in")).toBe("choosing");
    expect(pickerStep(true, "guest")).toBe("signing-up");
  });

  it("sends a guest asked while pending to sign up once the session resolves", () => {
    const asked = true;
    const steps = [
      pickerStep(asked, viewerOf({ data: null, isPending: true })),
      pickerStep(asked, viewerOf({ data: null, isPending: false })),
    ];
    expect(steps).toStrictEqual(["waiting", "signing-up"]);
  });

  it("leaves the open picker for sign-up when the session has no user after all", () => {
    const asked = true;
    const steps = [
      pickerStep(asked, viewerOf({ data: null, isPending: true })),
      pickerStep(asked, viewerOf({ data: { user: {} }, isPending: false })),
      pickerStep(asked, viewerOf({ data: null, isPending: false })),
    ];
    expect(steps).toStrictEqual(["waiting", "choosing", "signing-up"]);
  });
});

describe("sign-up while the picture taken back after signing up is restoring", () => {
  it("waits for the picture before sending a guest to sign up", () => {
    expect(pickerStep(true, "guest", true)).toBe("waiting");
    expect(pickerStep(true, "guest", false)).toBe("signing-up");
  });

  it("still opens the picker for a signed-in viewer, which waits for the picture", () => {
    expect(pickerStep(true, "signed-in", true)).toBe("choosing");
  });

  it("sends the reopened picker to sign-up only once its picture is back", () => {
    const asked = true;
    const steps = [
      pickerStep(asked, "signed-in", true),
      // Signed out while the picture is still being taken back: sign-up
      // would stash an empty mockup, so it waits
      pickerStep(asked, "guest", true),
      pickerStep(asked, "guest", false),
    ];
    expect(steps).toStrictEqual(["choosing", "waiting", "signing-up"]);
  });

  it("stays cancellable while it waits: dropping the ask leaves it idle", () => {
    expect(pickerStep(false, "guest", true)).toBe("idle");
  });
});

// The component's `asked` on a return: what askedOnReturn settles once
// the session says, then pickerStep as the session changes
const stepsOnReturn = (
  sessions: { data: { user?: unknown } | null; isPending: boolean }[]
) => {
  let asked = false;
  let settled = false;
  return sessions.map((session) => {
    const viewer = viewerOf(session);
    const ask = settled ? null : askedOnReturn(viewer);
    if (ask !== null) {
      settled = true;
    }
    // A guest's return leaves `asked` as it was (false, unless clicked)
    if (ask) {
      asked = true;
    }
    return pickerStep(asked, viewer);
  });
};

describe("back from signing up (?use=1)", () => {
  it("reopens the picker once the session says the viewer is signed in", () => {
    expect(
      stepsOnReturn([
        { data: null, isPending: true },
        { data: { user: {} }, isPending: false },
      ])
    ).toStrictEqual(["idle", "choosing"]);
  });

  it("sends the reopened picker to sign-up when its user goes", () => {
    expect(
      stepsOnReturn([
        { data: { user: {} }, isPending: false },
        { data: null, isPending: false },
      ])
    ).toStrictEqual(["choosing", "signing-up"]);
  });

  it("doesn't send a guest landing there to sign-up as the page loads", () => {
    expect(askedOnReturn("pending")).toBeNull();
    expect(askedOnReturn("guest")).toBe(false);
    expect(
      stepsOnReturn([
        { data: null, isPending: true },
        { data: null, isPending: false },
        // Signed in elsewhere later: the return was settled as a guest's
        { data: { user: {} }, isPending: false },
      ])
    ).toStrictEqual(["idle", "idle", "idle"]);
  });
});

describe("stashing the picture", () => {
  it("keeps it", async () => {
    const write = vi.fn(() => Promise.resolve());
    expect(await stashPicture(TOKEN, "iphone-16", picture(), write)).toBe(
      "stashed"
    );
    expect(write).toHaveBeenCalledOnce();
  });

  it("reports a picture the browser wouldn't keep (over quota)", async () => {
    const write = vi.fn(() =>
      Promise.reject(new DOMException("Quota exceeded", "QuotaExceededError"))
    );
    expect(await stashPicture(TOKEN, "iphone-16", picture(), write)).toBe(
      "unkept"
    );
  });

  it("refuses a picture the editor would refuse, without writing it", async () => {
    const write = vi.fn(() => Promise.resolve());
    expect(
      await stashPicture(
        TOKEN,
        "iphone-16",
        picture(MAX_UPLOAD_BYTES + 1),
        write
      )
    ).toBe("too-large");
    expect(write).not.toHaveBeenCalled();
  });

  it("goes on without a picture even when the device can't be kept", async () => {
    const write = vi.fn(() => Promise.reject(new Error("no IndexedDB")));
    expect(await stashPicture(TOKEN, "iphone-16", null, write)).toBe("stashed");
    expect(write).toHaveBeenCalledWith(TOKEN, {
      blob: null,
      deviceId: "iphone-16",
    });
  });
});

// A flow whose steps settle when the test says
const flow = (destination: string | null, stashed: Stashed = "stashed") => {
  let current = true;
  const stash = Promise.withResolvers<Stashed>();
  const made = Promise.withResolvers<{ id: string }>();
  const create = vi.fn(() => made.promise);
  const go = vi.fn<(designId: string) => void>();
  const result = goToDesign({
    create,
    destination,
    go,
    isCurrent: () => current,
    stash: () => stash.promise,
  });
  return {
    close: () => {
      current = false;
    },
    create,
    go,
    made,
    result,
    stash: () => stash.resolve(stashed),
  };
};

describe("going to a design", () => {
  it("makes a new design after stashing and goes there", async () => {
    const leaving = flow(null);
    leaving.stash();
    await vi.waitFor(() => expect(leaving.create).toHaveBeenCalledOnce());
    leaving.made.resolve({ id: "made" });
    expect(await leaving.result).toBe("gone");
    expect(leaving.go).toHaveBeenCalledWith("made");
  });

  it("goes to one of the viewer's designs without making one", async () => {
    const leaving = flow("theirs");
    leaving.stash();
    expect(await leaving.result).toBe("gone");
    expect(leaving.create).not.toHaveBeenCalled();
    expect(leaving.go).toHaveBeenCalledWith("theirs");
  });

  it("makes no design when the dialog closed while the picture was stashed", async () => {
    const leaving = flow(null);
    leaving.close();
    leaving.stash();
    // Made at once if it's asked for, so the flow ends either way
    leaving.made.resolve({ id: "made" });
    expect(await leaving.result).toBe("dropped");
    expect(leaving.create).not.toHaveBeenCalled();
    expect(leaving.go).not.toHaveBeenCalled();
  });

  it("doesn't go when the dialog closed while the design was made", async () => {
    const leaving = flow(null);
    leaving.stash();
    await vi.waitFor(() => expect(leaving.create).toHaveBeenCalledOnce());
    leaving.close();
    leaving.made.resolve({ id: "made" });
    expect(await leaving.result).toBe("dropped");
    expect(leaving.go).not.toHaveBeenCalled();
  });

  it("stays, making nothing, when the picture couldn't be kept", async () => {
    const leaving = flow(null, "unkept");
    leaving.stash();
    expect(await leaving.result).toBe("unkept");
    expect(leaving.create).not.toHaveBeenCalled();
    expect(leaving.go).not.toHaveBeenCalled();
  });

  it("stays when the picture is too large for a design", async () => {
    const leaving = flow("theirs", "too-large");
    leaving.stash();
    expect(await leaving.result).toBe("too-large");
    expect(leaving.go).not.toHaveBeenCalled();
  });

  it("rejects when the new design can't be made", async () => {
    const leaving = flow(null);
    leaving.stash();
    await vi.waitFor(() => expect(leaving.create).toHaveBeenCalledOnce());
    leaving.made.reject(new Error("offline"));
    await expect(leaving.result).rejects.toThrow("offline");
    expect(leaving.go).not.toHaveBeenCalled();
  });
});

// A guest's sign-up whose stash settles when the test says
const signingUp = (stashed: Stashed = "stashed") => {
  let current = true;
  const stash = Promise.withResolvers<Stashed>();
  const go = vi.fn<() => void>();
  const result = goToSignUp({
    go,
    isCurrent: () => current,
    stash: () => stash.promise,
  });
  return {
    go,
    replace: () => {
      current = false;
    },
    result,
    stash: () => stash.resolve(stashed),
  };
};

describe("a guest going to sign-up", () => {
  it("goes once the picture is stashed", async () => {
    const guest = signingUp();
    guest.stash();
    expect(await guest.result).toBe("gone");
    expect(guest.go).toHaveBeenCalledOnce();
  });

  it("doesn't go when another choice was made while the picture was stashed", async () => {
    const guest = signingUp();
    guest.replace();
    guest.stash();
    expect(await guest.result).toBe("dropped");
    expect(guest.go).not.toHaveBeenCalled();
  });

  it("doesn't report a stash that failed after another choice was made", async () => {
    const guest = signingUp("unkept");
    guest.replace();
    guest.stash();
    expect(await guest.result).toBe("dropped");
  });

  it("stays, saying why, when the picture couldn't be kept", async () => {
    const guest = signingUp("unkept");
    guest.stash();
    expect(await guest.result).toBe("unkept");
    expect(guest.go).not.toHaveBeenCalled();
  });
});
