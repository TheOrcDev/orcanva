const WINDOW_MS = 60_000;
const MAX_REQUESTS = 120;

interface Bucket {
  // Epoch ms of requests still inside the window, oldest first
  hits: number[];
}

const buckets = new Map<string, Bucket>();

const prune = (bucket: Bucket, now: number): void => {
  const cutoff = now - WINDOW_MS;
  while (bucket.hits[0] !== undefined && bucket.hits[0] <= cutoff) {
    bucket.hits.shift();
  }
};

// Cheap per-token limit for the hosted MCP endpoint. In-memory, so each
// isolate has its own count: enough to stop a runaway loop, not a global
// quota.
export const consumeTokenBudget = (
  tokenId: string,
  now = Date.now()
): boolean => {
  let bucket = buckets.get(tokenId);
  if (!bucket) {
    bucket = { hits: [] };
    buckets.set(tokenId, bucket);
  }
  prune(bucket, now);
  if (bucket.hits.length >= MAX_REQUESTS) {
    return false;
  }
  bucket.hits.push(now);
  return true;
};

export const resetTokenBudget = (tokenId?: string): void => {
  if (tokenId) {
    buckets.delete(tokenId);
    return;
  }
  buckets.clear();
};
