// The editor's restore call sends the document version its code reads, and
// tells a refusal for being older than the design from any other
import { afterEach, describe, expect, it, vi } from "vitest";

import { DOCUMENT_VERSION } from "@/lib/document/schema";
import { isOutdatedRefusal, requestRestore } from "@/lib/versions/api";

const DESIGN = "11111111-1111-4111-8111-111111111111";
const CLIENT = "22222222-2222-4222-8222-222222222222";
const VERSION = "44444444-4444-4444-8444-444444444444";

const answer = (body: object, status: number) =>
  vi.fn(() => Promise.resolve(Response.json(body, { status })));

const refusalOf = async (): Promise<unknown> => {
  try {
    await requestRestore(DESIGN, VERSION, CLIENT);
  } catch (error) {
    return error;
  }
  throw new Error("The restore wasn't refused");
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("requestRestore", () => {
  it("sends the document version this code reads", async () => {
    const fetch = answer({ restoreVersionId: VERSION, txid: "1" }, 200);
    vi.stubGlobal("fetch", fetch);
    await requestRestore(DESIGN, VERSION, CLIENT);
    const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({
      clientId: CLIENT,
      documentVersion: DOCUMENT_VERSION,
    });
  });

  it("tells a design newer than this tab from other refusals", async () => {
    vi.stubGlobal("fetch", answer({ code: "outdated", error: "Reload" }, 409));
    expect(isOutdatedRefusal(await refusalOf())).toBe(true);

    vi.stubGlobal("fetch", answer({ error: "Another version" }, 409));
    const unreadable = await refusalOf();
    expect(isOutdatedRefusal(unreadable)).toBe(false);
    expect(unreadable).toMatchObject({ message: "Another version" });

    vi.stubGlobal("fetch", answer({ error: "Not found" }, 404));
    expect(isOutdatedRefusal(await refusalOf())).toBe(false);
  });
});
