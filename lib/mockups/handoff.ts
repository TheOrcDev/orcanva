import { imageCropSchema } from "@/lib/document/schema";
import type { ImageCrop } from "@/lib/document/schema";
import { MAX_UPLOAD_BYTES } from "@/lib/storage/keys";

// The picture the mockups page hands to the editor ("Use in a design"), or
// to itself across a sign-up. It goes through IndexedDB because a blob
// can't ride in a URL and sessionStorage only holds strings. There is one
// slot: a new stash replaces the last, and reading it empties it.

export interface MockupHandoff {
  blob: Blob;
  name: string;
  deviceId: string;
  // The framing chosen on the page; null for cover fit
  crop: ImageCrop | null;
  // Date.now() when it was stashed
  createdAt: number;
}

// Where the one stash lives; tests pass a memory one
export interface HandoffStore {
  read: () => Promise<unknown>;
  write: (value: MockupHandoff) => Promise<void>;
  clear: () => Promise<void>;
}

// A stash older than this is someone's abandoned attempt, not this one
export const HANDOFF_MAX_AGE = 60 * 60 * 1000;

const DATABASE = "orcanva-mockups";
const TABLE = "handoff";
const KEY = "picture";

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

// One transaction per call, closed after: the page and the editor each
// touch it once
const withTable = async <T>(
  mode: IDBTransactionMode,
  run: (table: IDBObjectStore) => IDBRequest<T>
): Promise<T> => {
  const database = await openDatabase();
  try {
    return await settle(
      run(database.transaction(TABLE, mode).objectStore(TABLE))
    );
  } finally {
    database.close();
  }
};

const browserHandoffStore: HandoffStore = {
  clear: async () => {
    await withTable("readwrite", (table) => table.delete(KEY));
  },
  read: () => withTable("readonly", (table) => table.get(KEY)),
  write: async (value) => {
    await withTable("readwrite", (table) => table.put(value, KEY));
  },
};

const isHandoff = (value: unknown): value is MockupHandoff => {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const entry = value as Partial<Record<keyof MockupHandoff, unknown>>;
  return (
    entry.blob instanceof Blob &&
    typeof entry.name === "string" &&
    typeof entry.deviceId === "string" &&
    typeof entry.createdAt === "number" &&
    (entry.crop === null || imageCropSchema.safeParse(entry.crop).success)
  );
};

// Whether the editor can take the picture: it uploads it, and uploads stop
// at MAX_UPLOAD_BYTES (prepareImage), which would leave the design with an
// empty mockup and the picture gone. The page itself takes any size.
export const fitsInDesign = (blob: Blob): boolean =>
  blob.size <= MAX_UPLOAD_BYTES;

// Keeps the picture for the next page. Rejects when the browser has no
// IndexedDB (or refuses it, as some private windows do); callers carry on
// without it.
export const stashMockup = async (
  entry: Omit<MockupHandoff, "createdAt">,
  { now = Date.now(), store = browserHandoffStore } = {}
): Promise<void> => {
  await store.write({ ...entry, createdAt: now });
};

// The stash, if it's for `deviceId` and recent. It's emptied either way, so
// a picture is used once and never turns up in a later visit.
export const takeMockup = async (
  deviceId: string,
  { now = Date.now(), store = browserHandoffStore } = {}
): Promise<MockupHandoff | null> => {
  const value = await store.read();
  await store.clear();
  if (!isHandoff(value) || value.deviceId !== deviceId) {
    return null;
  }
  const age = now - value.createdAt;
  return age >= 0 && age <= HANDOFF_MAX_AGE ? value : null;
};
