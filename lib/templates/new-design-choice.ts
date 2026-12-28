import type { Visibility } from "@/lib/auth/access";
import { findPresetBySize } from "@/lib/document/presets";
import { findTemplate } from "@/lib/templates/lookup";

// What the New design dialog has filled in
export interface NewDesignForm {
  // One of the viewer's own templates, which brings its own size
  myTemplateId: string | null;
  name: string;
  isPublic: boolean;
  signedIn: boolean;
  // A starter template, or null for a blank design
  templateId: string | null;
  // Null while what's typed isn't a size
  width: number | null;
  height: number | null;
}

// What Create design makes of it
export type NewDesignChoice = { visibility: Visibility } & (
  | { from: "my-template"; name: string | undefined; templateId: string }
  | { from: "template"; name: string; templateId: string }
  | { from: "blank"; name: string; width: number; height: number }
);

// Null while there's nothing to create: no valid size, and no template of
// the viewer's own to take one from
export const newDesignChoice = ({
  height,
  isPublic,
  myTemplateId,
  name,
  signedIn,
  templateId,
  width,
}: NewDesignForm): NewDesignChoice | null => {
  const typed = name.trim();
  // Guests can only make public designs (ownerOfNewDesign)
  const visibility = isPublic || !signedIn ? "public" : "private";
  if (myTemplateId) {
    return {
      from: "my-template",
      // Without a name the server numbers it after the template
      name: typed || undefined,
      templateId: myTemplateId,
      visibility,
    };
  }
  if (width === null || height === null) {
    return null;
  }
  const preset = findPresetBySize(width, height);
  // The picker only shows a size's own templates, so one picked before the
  // size changed doesn't count
  const picked = templateId ? findTemplate(templateId) : undefined;
  if (picked && picked.presetId === preset?.id) {
    return {
      from: "template",
      name: typed || picked.name,
      templateId: picked.id,
      visibility,
    };
  }
  return {
    from: "blank",
    height,
    name: typed || preset?.label || "Untitled design",
    visibility,
    width,
  };
};
