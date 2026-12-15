// The restore route passes the tab's document version to the statement
// (version 2 for tabs from before it was sent, as saves count it) and
// answers a tab older than the design with 409 "outdated", not 404
import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "@/app/api/designs/[id]/versions/[versionId]/restore/route";
import { restoreVersion } from "@/lib/db/queries/versions";
import { LEGACY_CLIENT_VERSION } from "@/lib/document/changes-payload";
import { DOCUMENT_VERSION } from "@/lib/document/schema";

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("@/lib/db/client", () => ({ getDb: vi.fn() }));
vi.mock("@/lib/auth/server", () => ({
  getViewer: vi.fn(() =>
    Promise.resolve({
      id: "33333333-3333-4333-8333-333333333333",
      name: "Owner",
    })
  ),
}));
vi.mock("@/lib/db/queries/versions", () => ({
  finishSnapshot: vi.fn(),
  restoreVersion: vi.fn(),
}));

const DESIGN = "11111111-1111-4111-8111-111111111111";
const CLIENT = "22222222-2222-4222-8222-222222222222";
const VERSION = "44444444-4444-4444-8444-444444444444";

const restore = vi.mocked(restoreVersion);

const post = (body: object) =>
  POST(
    new Request("http://localhost/restore", {
      body: JSON.stringify(body),
      method: "POST",
    }),
    { params: Promise.resolve({ id: DESIGN, versionId: VERSION }) }
  );

beforeEach(() => {
  restore.mockReset();
  restore.mockResolvedValue({
    restoreVersionId: VERSION,
    status: "restored",
    txid: "1",
  });
});

describe("POST /api/designs/[id]/versions/[versionId]/restore", () => {
  it("checks the design against the tab's document version", async () => {
    await post({ clientId: CLIENT, documentVersion: DOCUMENT_VERSION });
    expect(restore).toHaveBeenCalledWith(
      expect.objectContaining({ clientVersion: DOCUMENT_VERSION })
    );
  });

  it("takes a restore without one as from a tab from before it was sent", async () => {
    await post({ clientId: CLIENT });
    expect(restore).toHaveBeenCalledWith(
      expect.objectContaining({ clientVersion: LEGACY_CLIENT_VERSION })
    );
  });

  it("answers a tab older than the design with 409 outdated", async () => {
    restore.mockResolvedValue({ status: "outdated" });
    const response = await post({ clientId: CLIENT, documentVersion: 2 });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "outdated" });
  });

  it("answers a version this code can't read with 409 and no outdated code", async () => {
    restore.mockResolvedValue({ status: "unreadable" });
    const response = await post({ clientId: CLIENT });
    expect(response.status).toBe(409);
    expect(await response.json()).not.toHaveProperty("code");
  });

  it("answers gone or no access with 404", async () => {
    restore.mockResolvedValue({ status: "not-found" });
    const response = await post({ clientId: CLIENT });
    expect(response.status).toBe(404);
  });
});
