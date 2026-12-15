import { findDevice } from "@/lib/mockups/catalog";
import type { DeviceMockup } from "@/lib/mockups/catalog";
import { isHandoffToken, takeHandoff } from "@/lib/mockups/handoff";
import type { HandoffStore, MockupHandoff } from "@/lib/mockups/handoff";
import { HANDOFF_PARAM, MOCKUP_PARAM } from "@/lib/routes";

// What a design opened from "Use in a design" gets: a mockup of `device`,
// with `picture` on it when one was handed over
interface HandoffArrival {
  device: DeviceMockup;
  picture: MockupHandoff | null;
}

// Whether the URL carries the handoff's parameters, which leave it whatever
// they hold
export const hasHandoffParams = (search: URLSearchParams): boolean =>
  search.has(MOCKUP_PARAM) || search.has(HANDOFF_PARAM);

// What `?mockup=<device id>&handoff=<token>` hands the editor. Only a stash
// the mockups page made under that token, for that device, within the hour
// and not taken yet counts (takeHandoff, which empties it): a link alone,
// with a token that's missing, malformed, unknown, stale or used, or for
// another device, gives null, and the design doesn't change. A stash is
// taken only for a well-formed token and a known device. No IndexedDB is
// the same as no stash.
export const arrivingHandoff = async (
  search: URLSearchParams,
  options: { now?: number; store?: HandoffStore } = {}
): Promise<HandoffArrival | null> => {
  const device = findDevice(search.get(MOCKUP_PARAM) ?? "");
  const token = search.get(HANDOFF_PARAM);
  if (!(device && isHandoffToken(token))) {
    return null;
  }
  const handoff = await takeHandoff(token, device.id, options).catch(
    () => null
  );
  if (!handoff) {
    return null;
  }
  return { device, picture: handoff.blob ? handoff : null };
};
