import { imageCropSchema } from "@/lib/document/schema";
import type { ImageCrop } from "@/lib/document/schema";
import { MAX_UPLOAD_BYTES } from "@/lib/storage/keys";

// The picture the mockups page hands to the editor ("Use in a design"), or
// to itself across a sign-up. It goes through IndexedDB because a blob
// can't ride in a URL and sessionStorage only holds strings. Each handoff
// has its own token, which rides in the destination URL: tabs handing over
// different pictures at once keep their own stashes, and a page only takes
// the one its URL names. Taking it empties it, in the same transaction, so
// two readers can't both get it.

export interface MockupHandoff {
  blob: Blob;
  name: string;
  deviceId: string;
  // The framing chosen on the page; null for cover fit
  crop: ImageCrop | null;
  // Date.now() when it was stashed
  createdAt: number;
}

// A handoff without a picture (the viewer went on without one, from the
// dialog): just the device, for the editor to put an empty mockup of it.
// It's a stash all the same, so a design only changes for a handoff the
// mockups page made, never for a link alone.
interface DeviceHandoff {
  blob: null;
  deviceId: string;
  createdAt: number;
}

// What a stash holds
export type HandoffRecord = MockupHandoff | DeviceHandoff;

// What the mockups page stashes; the time is added then
type HandoffEntry =
  | Omit<MockupHandoff, "createdAt">
  | Omit<DeviceHandoff, "createdAt">;

// Where the stashes live, by token; tests pass a memory one
export interface HandoffStore {
  // Gets the stash under `token` and deletes it, atomically: undefined when
  // there's none
  take: (token: string) => Promise<unknown>;
  // Puts `value` under `token`, deleting the other stashes `isStale` picks
  write: (
    token: string,
    value: HandoffRecord,
    isStale: (stashed: unknown) => boolean
  ) => Promise<void>;
}

// A stash older than this is someone's abandoned attempt, not this one
export const HANDOFF_MAX_AGE = 60 * 60 * 1000;

// What crypto.randomUUID() makes; anything else in a URL isn't a handoff
const TOKEN_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

export const isHandoffToken = (value: string | null): value is string =>
  value !== null && TOKEN_PATTERN.test(value);

// A new handoff's token, for its stash and its destination URL
export const newHandoffToken = (): string => crypto.randomUUID();

const DATABASE = "orcanva-mockups";
const TABLE = "handoff";

const settle = <T>(request: IDBRequest<T>): Promise<T> => {
  const { promise, reject, resolve } = Promise.withResolvers<T>();
  request.addEventListener("success", () => resolve(request.result));
  request.addEventListener("error", () => reject(request.error));
  return promise;
};

const openDatabase = (): Promise<IDBDatabase> => {
  const request = indexedDB.open(DATABASE, 1);
  request.addEventListener("upgradeneeded", () => {
    request.result.createObjectStore(TABLE);
  });
  return settle(request);
};

// One transaction per call, closed after. `run` issues its requests and
// returns the one whose result to hand back, read once the transaction has
// committed; an aborted transaction rejects and changes nothing.
const transact = async <T>(
  mode: IDBTransactionMode,
  run: (table: IDBObjectStore) => IDBRequest<T>
): Promise<T> => {
  const database = await openDatabase();
  try {
    const transaction = database.transaction(TABLE, mode);
    const { promise, reject, resolve } = Promise.withResolvers<undefined>();
    transaction.addEventListener("complete", () => resolve(undefined));
    transaction.addEventListener("error", () => reject(transaction.error));
    transaction.addEventListener("abort", () => reject(transaction.error));
    const request = run(transaction.objectStore(TABLE));
    await promise;
    return request.result;
  } finally {
    database.close();
  }
};

const browserHandoffStore: HandoffStore = {
  take: (token) =>
    transact("readwrite", (table) => {
      const request = table.get(token);
      request.addEventListener("success", () => {
        if (request.result !== undefined) {
          table.delete(token);
        }
      });
      return request;
    }),
  write: async (token, value, isStale) => {
    await transact("readwrite", (table) => {
      const put = table.put(value, token);
      const cursor = table.openCursor();
      cursor.addEventListener("success", () => {
        const entry = cursor.result;
        if (!entry) {
          return;
        }
        if (entry.key !== token && isStale(entry.value)) {
          entry.delete();
        }
        entry.continue();
      });
      return put;
    });
  },
};

const isHandoff = (value: unknown): value is HandoffRecord => {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const entry = value as Partial<Record<keyof MockupHandoff, unknown>>;
  if (
    typeof entry.deviceId !== "string" ||
    typeof entry.createdAt !== "number"
  ) {
    return false;
  }
  if (entry.blob === null) {
    return true;
  }
  return (
    entry.blob instanceof Blob &&
    typeof entry.name === "string" &&
    (entry.crop === null || imageCropSchema.safeParse(entry.crop).success)
  );
};

// Within the hour of `now`, either way. A stash a little in the future
// isn't stale: tabs read the clock before IndexedDB opens, so a tab that
// read it first can write last and see a newer tab's stash as ahead of it
// (and a clock set back is no reason to lose a picture). One far ahead is
// from a clock that's since been fixed, and goes like an old one.
const isFresh = (handoff: HandoffRecord, now: number): boolean =>
  Math.abs(now - handoff.createdAt) <= HANDOFF_MAX_AGE;

// Whether the editor can take the picture: it uploads it, and uploads stop
// at MAX_UPLOAD_BYTES (prepareImage), which would leave the design with an
// empty mockup and the picture gone. The page itself takes any size.
export const fitsInDesign = (blob: Blob): boolean =>
  blob.size <= MAX_UPLOAD_BYTES;

// Keeps the picture (or just the device) for the page `token` goes to, and
// drops stashes nobody took within the hour (or that aren't stashes), never
// another tab's newer one (isFresh). Rejects when the browser has no
// IndexedDB (or refuses it, as some private windows do); callers carry on
// without it.
export const stashMockup = async (
  token: string,
  entry: HandoffEntry,
  { now = Date.now(), store = browserHandoffStore } = {}
): Promise<void> => {
  await store.write(
    token,
    { ...entry, createdAt: now },
    (stashed) => !(isHandoff(stashed) && isFresh(stashed, now))
  );
};

// The stash under `token`, if it's for `deviceId` and recent, with or
// without a picture. It's emptied either way, so a handoff is used once and
// never turns up in a later visit.
export const takeHandoff = async (
  token: string,
  deviceId: string,
  { now = Date.now(), store = browserHandoffStore } = {}
): Promise<HandoffRecord | null> => {
  const value = await store.take(token);
  if (!isHandoff(value) || value.deviceId !== deviceId) {
    return null;
  }
  return isFresh(value, now) ? value : null;
};

// The picture stashed under `token` (takeHandoff), or null, a stash without
// one included
export const takeMockup = async (
  token: string,
  deviceId: string,
  options: { now?: number; store?: HandoffStore } = {}
): Promise<MockupHandoff | null> => {
  const handoff = await takeHandoff(token, deviceId, options);
  return handoff?.blob ? handoff : null;
};

// The id of the design "New design" makes for a handoff: the same viewer
// and token always give the same id, so a retried or repeated request finds
// the design the first one made instead of making another. It's a UUID
// (version 8, from SHA-256), so it fits the designs' id column, and nobody
// can aim it at someone else's design without their account id.
export const handoffDesignId = async (
  viewerId: string,
  token: string
): Promise<string> => {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`orcanva-mockup-handoff:${viewerId}:${token}`)
  );
  const hex = [...new Uint8Array(digest).slice(0, 16)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  // RFC 9562: version 8 in the 13th digit, variant 10 in the 17th (8 to b)
  const variant = ((Number.parseInt(hex[16] ?? "0", 16) % 4) + 8).toString(16);
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `8${hex.slice(13, 16)}`,
    `${variant}${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join("-");
};
