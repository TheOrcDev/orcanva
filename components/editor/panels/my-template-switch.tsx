"use client";

import { useId, useTransition } from "react";

import {
  useEditor,
  useEditorStoreApi,
} from "@/components/editor/editor-store-context";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
} from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/ui/toast";
import { setDesignTemplate } from "@/lib/actions/templates";
import { stopIfOutdated } from "@/lib/editor/outdated";

// The owner keeps this design in My templates, or takes it out; nothing for
// anyone else
export const MyTemplateSwitch = () => {
  const store = useEditorStoreApi();
  const id = useId();
  const isOwner = useEditor((state) => state.role === "owner");
  const isTemplate = useEditor((state) => state.isTemplate);
  const designId = useEditor((state) => state.designId);
  const [isPending, startTransition] = useTransition();

  if (!isOwner) {
    return null;
  }

  const handleChange = (checked: boolean) => {
    startTransition(async () => {
      try {
        await setDesignTemplate({ id: designId, isTemplate: checked });
        store.getState().setIsTemplate(checked);
      } catch (error) {
        if (!stopIfOutdated(store, error)) {
          toast.add({
            title: "Could not change your templates",
            type: "error",
          });
        }
      }
    });
  };

  return (
    <Field orientation="horizontal">
      <FieldContent>
        <FieldLabel htmlFor={id}>In My templates</FieldLabel>
        <FieldDescription>
          {isTemplate
            ? "You're editing the template itself. To use it, start a new design from My templates."
            : "Keep this design to start new ones from."}
        </FieldDescription>
      </FieldContent>
      <Switch
        id={id}
        checked={isTemplate}
        disabled={isPending}
        onCheckedChange={handleChange}
      />
    </Field>
  );
};
