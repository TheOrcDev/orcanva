import { confirmUpload, createUpload } from "@/lib/actions/assets";
import type { CreateUploadSource } from "@/lib/actions/assets";
import type { Point } from "@/lib/document/geometry";
import { MAX_ELEMENTS } from "@/lib/document/schema";
import { stopIfOutdated } from "@/lib/editor/outdated";
import type { EditorAsset, EditorStoreApi } from "@/lib/editor/store";
import { UploadError, prepareImage } from "@/lib/upload/prepare-image";
import type { PreparedImage } from "@/lib/upload/prepare-image";
import { placeUpload, recordSpot } from "@/lib/upload/upload-place";
import type { UploadSpot } from "@/lib/upload/upload-place";

// Multiple dropped files fan out so they don't stack exactly on top
const STACK_OFFSET = 24;

const putDirect = async (url: string, image: PreparedImage) => {
  const response = await fetch(url, {
    body: image.blob,
    headers: { "Content-Type": image.mimeType },
    method: "PUT",
  });
  if (!response.ok) {
    throw new Error(`Storage responded ${response.status}`);
  }
};

const putViaApp = async (assetId: string, image: PreparedImage) => {
  const response = await fetch(`/api/assets/${assetId}/file`, {
    body: image.blob,
    headers: { "Content-Type": image.mimeType },
    method: "PUT",
  });
  if (!response.ok) {
    throw new Error(`Upload failed with ${response.status}`);
  }
};

// Straight to the bucket when its CORS allows this origin; otherwise
// (e.g. dev server on another port) through the app's own upload route
const putToStorage = async (
  assetId: string,
  url: string,
  image: PreparedImage
) => {
  try {
    await putDirect(url, image);
  } catch {
    await putViaApp(assetId, image);
  }
};

// Reserve (or dedupe) → PUT straight to the bucket → confirm. Uploads are
// made from a design the person may edit. `source` links a derived image
// (e.g. a cutout) to the asset it was made from.
export const uploadImage = async (
  image: PreparedImage,
  designId: string,
  source?: CreateUploadSource
): Promise<EditorAsset> => {
  const result = await createUpload({
    designId,
    height: image.height,
    mimeType: image.mimeType,
    originalName: image.name,
    sha256: image.sha256,
    size: image.blob.size,
    source,
    width: image.width,
  });
  if (result.status === "exists") {
    return result.asset;
  }
  await putToStorage(result.assetId, result.uploadUrl, image);
  return confirmUpload(result.assetId);
};

interface UploadFailure {
  file: File;
  message: string;
}

const uploadAndPlace = async (
  store: EditorStoreApi,
  file: File,
  at: Point | undefined,
  spot: UploadSpot
): Promise<UploadFailure | null> => {
  try {
    const prepared = await prepareImage(file);
    const asset = await uploadImage(prepared, store.getState().designId);
    store.getState().addAsset(asset);
    const placed = placeUpload(store, spot, asset, prepared.name, at);
    return placed.status === "full"
      ? {
          file,
          message: `A design holds up to ${MAX_ELEMENTS} elements across its pages`,
        }
      : null;
  } catch (error) {
    // After a deploy the reload prompt says it all
    if (stopIfOutdated(store, error)) {
      return null;
    }
    return {
      file,
      message:
        error instanceof UploadError
          ? error.message
          : `Upload failed${error instanceof Error ? `: ${error.message}` : ""}`,
    };
  } finally {
    store.getState().adjustUploads(-1);
  }
};

// Uploads images to the library and places each on the page on screen now,
// whichever page is on screen when they finish, centered on `at` (page
// coordinates) or the page center. The first fills `targetId` (a frame or
// a mockup on that page) instead when given and still as it was by then
// (lib/upload/upload-place.ts). Resolves with any failures.
export const uploadImagesToCanvas = async (
  store: EditorStoreApi,
  files: readonly File[],
  at?: Point,
  targetId?: string
): Promise<UploadFailure[]> => {
  // A picture for the element whose crop or picture is being adjusted keeps
  // that adjustment first, so the target is recorded as it then is (a
  // reframe made while adjusting doesn't count as someone else's change)
  if (targetId && store.getState().cropTargetId === targetId) {
    store.getState().finishCrop(true);
  }
  // Before anything waits, so it's where the files were added
  const spot = recordSpot(store, targetId);
  store.getState().adjustUploads(files.length);
  const results = await Promise.all(
    files.map((file, index) =>
      uploadAndPlace(
        store,
        file,
        at && {
          x: at.x + index * STACK_OFFSET,
          y: at.y + index * STACK_OFFSET,
        },
        index === 0 ? spot : { ...spot, target: null }
      )
    )
  );
  return results.filter((result): result is UploadFailure => result !== null);
};
