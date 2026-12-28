import { expect, it } from "vitest";

import { DEFAULT_PRESET } from "@/lib/document/presets";
import { templatesForPreset } from "@/lib/templates/lookup";
import { newDesignChoice } from "@/lib/templates/new-design-choice";
import type { NewDesignForm } from "@/lib/templates/new-design-choice";

const MINE = "11111111-1111-4111-8111-111111111111";
const [starter] = templatesForPreset(DEFAULT_PRESET.id);

const form = (changes: Partial<NewDesignForm> = {}): NewDesignForm => ({
  height: DEFAULT_PRESET.height,
  isPublic: false,
  myTemplateId: null,
  name: "",
  signedIn: true,
  templateId: null,
  width: DEFAULT_PRESET.width,
  ...changes,
});

it("uses the typed name and the Public switch for the viewer's own template", () => {
  expect(
    newDesignChoice(
      form({ isPublic: true, myTemplateId: MINE, name: " Episode 12 " })
    )
  ).toEqual({
    from: "my-template",
    name: "Episode 12",
    templateId: MINE,
    visibility: "public",
  });
});

it("is private and named by the server when nothing else is filled in", () => {
  expect(newDesignChoice(form({ myTemplateId: MINE }))).toEqual({
    from: "my-template",
    name: undefined,
    templateId: MINE,
    visibility: "private",
  });
});

it("takes the viewer's own template over a starter one, whatever the size says", () => {
  expect(
    newDesignChoice(
      form({ myTemplateId: MINE, templateId: starter?.id, width: null })
    )
  ).toMatchObject({ from: "my-template", templateId: MINE });
});

it("still makes starter templates and blank designs as before", () => {
  expect(starter).toBeDefined();
  expect(newDesignChoice(form({ templateId: starter?.id }))).toEqual({
    from: "template",
    name: starter?.name,
    templateId: starter?.id,
    visibility: "private",
  });
  // Picked for another size: it doesn't count
  expect(
    newDesignChoice(form({ height: 333, templateId: starter?.id, width: 444 }))
  ).toEqual({
    from: "blank",
    height: 333,
    name: "Untitled design",
    visibility: "private",
    width: 444,
  });
  expect(newDesignChoice(form({ signedIn: false }))).toMatchObject({
    name: DEFAULT_PRESET.label,
    visibility: "public",
  });
  expect(newDesignChoice(form({ height: null }))).toBeNull();
});
