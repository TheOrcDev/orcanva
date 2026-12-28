import type { NavSession } from "@/components/landing/nav-session";

interface NavSessionModule {
  NavSession: typeof NavSession;
}

// The script that reads the session, "failed" when it couldn't be fetched.
// Every marketing page mounts its own nav, so this outlives them: only the
// first one waits. It holds code, never a person: who's signed in stays in
// the auth client's own store, which sign-in, sign-out and other tabs
// update. Only effects call loadNavSession, so on the server it stays unset.
let loaded: NavSessionModule | "failed" | undefined;

export const loadedNavSession = () => loaded;

export const loadNavSession = async () => {
  try {
    loaded = await import("@/components/landing/nav-session");
  } catch {
    loaded = "failed";
  }
  return loaded;
};
