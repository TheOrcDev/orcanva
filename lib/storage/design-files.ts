import { purgeStorageCache } from "@/lib/storage/cdn";
import { deleteObject } from "@/lib/storage/s3";

export interface DesignFileKeys {
  thumbnailKey: string | null;
  versionKeys: readonly string[];
}

// Thumbnail objects the editor's delete removes: the gallery preview and
// every version snapshot's picture. CDN copies go with them.
export const removeDesignFiles = async ({
  thumbnailKey,
  versionKeys,
}: DesignFileKeys): Promise<void> => {
  if (thumbnailKey) {
    await deleteObject(thumbnailKey);
  }
  await Promise.allSettled(versionKeys.map((key) => deleteObject(key)));
  await purgeStorageCache([
    ...(thumbnailKey ? [thumbnailKey] : []),
    ...versionKeys,
  ]).catch(() => null);
};
