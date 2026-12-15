import { DOCUMENT_VERSION } from "@/lib/document/schema";
import type { EditorAsset } from "@/lib/editor/store";
import type { VersionContent } from "@/lib/versions/content";
import type { VersionSummary } from "@/lib/versions/schema";

// The editor's calls to the version history routes
// (app/api/designs/[id]/versions)

// The server's 409 to a tab whose code is older than the design it's on
const CONFLICT = 409;
const OUTDATED_CODE = "outdated";

class VersionRequestError extends Error {
  // The server's answer; null when it couldn't be reached
  readonly status: number | null;
  // The `code` in the server's answer, if any
  readonly code: string | null;

  constructor(message: string, status: number | null, code: string | null) {
    super(message);
    this.name = "VersionRequestError";
    this.status = status;
    this.code = code;
  }
}

// Whether the server refused because the design is stored with a newer
// document version than this tab's code reads: the tab must reload
export const isOutdatedRefusal = (error: unknown): boolean =>
  error instanceof VersionRequestError &&
  error.status === CONFLICT &&
  error.code === OUTDATED_CODE;

const refusalOf = async (
  response: Response
): Promise<{ message: string; code: string | null }> => {
  const fallback = `Request failed with ${response.status}`;
  try {
    const body: unknown = await response.json();
    if (typeof body === "object" && body !== null) {
      return {
        code:
          "code" in body && typeof body.code === "string" ? body.code : null,
        message:
          "error" in body && typeof body.error === "string"
            ? body.error
            : fallback,
      };
    }
  } catch {
    // Not JSON: fall through to the status
  }
  return { code: null, message: fallback };
};

const send = async (url: string, init?: RequestInit): Promise<Response> => {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch {
    throw new VersionRequestError("Couldn't reach the server", null, null);
  }
  if (!response.ok) {
    const { code, message } = await refusalOf(response);
    throw new VersionRequestError(message, response.status, code);
  }
  return response;
};

const versionsUrl = (designId: string) => `/api/designs/${designId}/versions`;

interface VersionPage {
  versions: VersionSummary[];
  // Pass as `before` for the next page; null on the last
  next: string | null;
}

export const fetchVersions = async (
  designId: string,
  before: string | null = null
): Promise<VersionPage> => {
  const query = before ? `?before=${encodeURIComponent(before)}` : "";
  const response = await send(`${versionsUrl(designId)}${query}`);
  return response.json();
};

export const saveVersion = async (
  designId: string,
  name: string
): Promise<{ id: string }> => {
  const response = await send(versionsUrl(designId), {
    body: JSON.stringify({ name }),
    headers: { "Content-Type": "application/json" },
    method: "POST",
  });
  return response.json();
};

// A picture of the version, unless it already has one (409, ignored)
export const uploadVersionThumbnail = async (
  designId: string,
  versionId: string,
  picture: Blob
): Promise<void> => {
  await send(`${versionsUrl(designId)}/${versionId}/thumbnail`, {
    body: picture,
    headers: { "Content-Type": "image/jpeg" },
    method: "PUT",
  });
};

interface VersionPreviewData {
  version: VersionSummary;
  content: VersionContent;
  // The images it shows that the server has
  assets: EditorAsset[];
}

export const fetchVersion = async (
  designId: string,
  versionId: string
): Promise<VersionPreviewData> => {
  const response = await send(`${versionsUrl(designId)}/${versionId}`);
  return response.json();
};

export const deleteVersion = async (
  designId: string,
  versionId: string
): Promise<void> => {
  await send(`${versionsUrl(designId)}/${versionId}`, { method: "DELETE" });
};

// Puts the design back to the version for everyone; `restoreVersionId` is
// the version holding what it replaced (Undo restore restores that one).
// Sends the document version this code reads, as saves do, so a design
// that's newer than this tab refuses (isOutdatedRefusal) rather than lose
// what the tab can't see.
export const requestRestore = async (
  designId: string,
  versionId: string,
  clientId: string
): Promise<{ txid: string; restoreVersionId: string }> => {
  const response = await send(`${versionsUrl(designId)}/${versionId}/restore`, {
    body: JSON.stringify({ clientId, documentVersion: DOCUMENT_VERSION }),
    headers: { "Content-Type": "application/json" },
    method: "POST",
  });
  return response.json();
};
