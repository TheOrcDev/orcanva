// Regression test for 9465076 (fix(meta)): share images and canonical URLs
// resolved against orcanva.vercel.app, a host that now redirects, instead of
// production's own address.
import { afterAll, describe, expect, it, vi } from "vitest";

const font = () => ({ variable: "" });

vi.mock("next/font/google", () => ({
  Figtree: font,
  Geist_Mono: font,
  Instrument_Sans: font,
}));
vi.mock("@vercel/analytics/next", () => ({ Analytics: () => null }));
vi.mock("@/components/theme-provider", () => ({ ThemeProvider: () => null }));
vi.mock("@/components/ui/toast", () => ({ Toaster: () => null }));
vi.mock("@/components/ui/tooltip", () => ({ TooltipProvider: () => null }));

// SITE_URL is read when the layout loads; clear it so the default applies
vi.stubEnv("SITE_URL", "");
const { metadata } = await import("@/app/layout");
afterAll(() => {
  vi.unstubAllEnvs();
});

describe("root layout metadata", () => {
  it("resolves share images and canonical URLs against www.orcanva.app", () => {
    expect(String(metadata.metadataBase)).toBe("https://www.orcanva.app/");
  });
});
