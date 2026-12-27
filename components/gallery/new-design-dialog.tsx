"use client";

import { RiAddLine } from "@remixicon/react";
import { useId, useState } from "react";
import type { FormEvent, ReactElement, ReactNode } from "react";

import { SizePicker, parseCanvasDimension } from "@/components/size-picker";
import { MyTemplatesPicker } from "@/components/templates/my-templates-picker";
import { TemplatePicker } from "@/components/templates/template-picker";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldTitle,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { useCreateDesign } from "@/hooks/use-create-design";
import { createDesign } from "@/lib/actions/designs";
import {
  createDesignFromMyTemplate,
  createDesignFromTemplate,
} from "@/lib/actions/templates";
import type { MyTemplate } from "@/lib/actions/templates";
import { DEFAULT_PRESET, findPresetBySize } from "@/lib/document/presets";
import { formatSize } from "@/lib/format";
import { newDesignChoice } from "@/lib/templates/new-design-choice";
import type { NewDesignChoice } from "@/lib/templates/new-design-choice";

const createFrom = (choice: NewDesignChoice): Promise<{ id: string }> => {
  if (choice.from === "blank") {
    const { height, name, visibility, width } = choice;
    return createDesign({ height, name, visibility, width });
  }
  const { name, templateId, visibility } = choice;
  return choice.from === "template"
    ? createDesignFromTemplate({ name, templateId, visibility })
    : createDesignFromMyTemplate({ name, templateId, visibility });
};

// Opened by a plain "New design" button unless `render` and `children` give
// another trigger, like the sidebar's
export const NewDesignDialog = ({
  signedIn,
  render,
  children,
}: {
  // Guests can only make public designs (ownerOfNewDesign)
  signedIn: boolean;
  render?: ReactElement;
  children?: ReactNode;
}) => {
  const id = useId();
  const [name, setName] = useState("");
  const [width, setWidth] = useState(String(DEFAULT_PRESET.width));
  const [height, setHeight] = useState(String(DEFAULT_PRESET.height));
  // Private unless the owner opts in
  const [isPublic, setIsPublic] = useState(false);
  const { create, isPending } = useCreateDesign();
  // One of the templates for the chosen size, or null for a blank design
  const [templateId, setTemplateId] = useState<string | null>(null);

  // One of the viewer's own templates, which counts instead of the size and
  // the starter template
  const [mine, setMine] = useState<MyTemplate | null>(null);
  const choice = newDesignChoice({
    height: parseCanvasDimension(height),
    isPublic,
    myTemplateId: mine?.id ?? null,
    name,
    signedIn,
    templateId,
    width: parseCanvasDimension(width),
  });

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!choice) {
      return;
    }
    create(() => createFrom(choice), {
      // Guests may also have hit their hourly limit
      description: signedIn
        ? "Check your connection and try again."
        : "Check your connection and try again, or sign in.",
      title: "Could not create design",
    });
  };

  return (
    <Dialog
      onOpenChange={(open) => {
        // The list is read again, and the one picked last may be gone
        if (open) {
          setMine(null);
        }
      }}
    >
      <DialogTrigger render={render ?? <Button />}>
        {children ?? (
          <>
            <RiAddLine data-icon="inline-start" />
            New design
          </>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
        <form className="flex flex-col gap-6" onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>Create a design</DialogTitle>
            <DialogDescription>
              Pick a size, then start blank or from a template. You can resize
              the canvas later.
              {signedIn
                ? null
                : " It'll be public: anyone can find it and edit it with you. Sign in to keep designs private."}
            </DialogDescription>
          </DialogHeader>

          <FieldGroup>
            {signedIn ? (
              <MyTemplatesPicker
                disabled={isPending}
                idPrefix={id}
                value={mine?.id ?? null}
                onValueChange={setMine}
              />
            ) : null}
            <Field>
              <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
              <Input
                id={`${id}-name`}
                placeholder={mine?.name ?? "Untitled design"}
                value={name}
                maxLength={120}
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
            {signedIn ? (
              <Field orientation="horizontal">
                <FieldContent>
                  <FieldLabel htmlFor={`${id}-public`}>Public</FieldLabel>
                  <FieldDescription>
                    Anyone can find it in the gallery and edit it with you,
                    signed in or not.
                  </FieldDescription>
                </FieldContent>
                <Switch
                  id={`${id}-public`}
                  checked={isPublic}
                  onCheckedChange={setIsPublic}
                />
              </Field>
            ) : null}
            {mine ? (
              <Field orientation="horizontal">
                <FieldContent>
                  <FieldTitle>Size</FieldTitle>
                  <FieldDescription>
                    {formatSize(mine.width, mine.height)}, from “{mine.name}”
                  </FieldDescription>
                </FieldContent>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isPending}
                  onClick={() => setMine(null)}
                >
                  Pick a size instead
                </Button>
              </Field>
            ) : (
              <>
                <SizePicker
                  idPrefix={id}
                  width={width}
                  height={height}
                  onSizeChange={(nextWidth, nextHeight) => {
                    setWidth(nextWidth);
                    setHeight(nextHeight);
                  }}
                />
                <TemplatePicker
                  idPrefix={id}
                  presetId={
                    findPresetBySize(Number(width), Number(height))?.id ?? null
                  }
                  value={templateId}
                  onValueChange={setTemplateId}
                />
              </>
            )}
          </FieldGroup>

          <DialogFooter>
            <Button type="submit" disabled={isPending || !choice}>
              {isPending ? <Spinner data-icon="inline-start" /> : null}
              Create design
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
