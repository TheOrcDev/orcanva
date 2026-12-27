"use client";

import { RiImageLine } from "@remixicon/react";
import Image from "next/image";
import { useEffect, useState } from "react";

import { FieldDescription, FieldLegend, FieldSet } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useStartFromTemplate } from "@/hooks/use-start-from-template";
import { listMyTemplates } from "@/lib/actions/templates";
import type { MyTemplate } from "@/lib/actions/templates";
import { formatSize } from "@/lib/format";
import { cn } from "@/lib/utils";

const PLACEHOLDERS = ["first", "second", "third", "fourth"];
const GRID_CLASS_NAME = "grid grid-cols-2 gap-3 sm:grid-cols-4";

// The viewer's own templates, whatever their size, read each time the
// dialog around it opens. Picking one makes the design at once: its size
// comes with it, so there's nothing else to choose. `name` is the new
// design's, when one was typed.
export const MyTemplatesPicker = ({ name }: { name: string }) => {
  const [templates, setTemplates] = useState<MyTemplate[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const { isPending, start } = useStartFromTemplate();

  useEffect(() => {
    let isCurrent = true;
    const load = async () => {
      try {
        const loaded = await listMyTemplates();
        if (isCurrent) {
          setTemplates(loaded);
        }
      } catch {
        if (isCurrent) {
          setFailed(true);
        }
      }
    };
    load();
    return () => {
      isCurrent = false;
    };
  }, []);

  const content = () => {
    if (failed) {
      return (
        <FieldDescription>
          Could not load your templates. Close this and try again.
        </FieldDescription>
      );
    }
    if (templates === null) {
      return (
        <div className={GRID_CLASS_NAME} aria-busy>
          <span className="sr-only">Loading your templates</span>
          {PLACEHOLDERS.map((key) => (
            <Skeleton key={key} className="aspect-video" />
          ))}
        </div>
      );
    }
    if (templates.length === 0) {
      return (
        <FieldDescription>
          None yet. Choose Add to My templates in the menu of any design of
          yours, and you can start from it here.
        </FieldDescription>
      );
    }
    return (
      <>
        <FieldDescription>
          Pick one to start a new private design from it, at its own size.
        </FieldDescription>
        {/* Three rows, and a peek at a fourth */}
        <ul
          className={cn(GRID_CLASS_NAME, "-m-1 max-h-108 overflow-y-auto p-1")}
        >
          {templates.map((template) => (
            <li key={template.id}>
              <button
                type="button"
                disabled={isPending}
                aria-label={`New design from ${template.name}`}
                onClick={() => {
                  setPickedId(template.id);
                  start(template.id, name.trim() || undefined);
                }}
                className="hover:ring-ring focus-visible:ring-ring flex w-full flex-col gap-1 rounded-xl text-left transition-shadow outline-none hover:ring-2 focus-visible:ring-2 disabled:cursor-wait"
              >
                <span className="bg-muted relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-xl">
                  {template.thumbnailUrl ? (
                    <Image
                      src={template.thumbnailUrl}
                      alt=""
                      fill
                      unoptimized
                      sizes="160px"
                      className="object-contain"
                    />
                  ) : (
                    <RiImageLine
                      className="text-muted-foreground"
                      aria-hidden
                    />
                  )}
                  {isPending && pickedId === template.id ? (
                    <span className="bg-background/60 absolute inset-0 flex items-center justify-center">
                      <Spinner />
                    </span>
                  ) : null}
                </span>
                <span className="flex flex-col px-1 pb-1 text-xs">
                  <span className="truncate font-medium">{template.name}</span>
                  <span className="text-muted-foreground truncate">
                    {formatSize(template.width, template.height)}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </>
    );
  };

  return (
    <FieldSet className="min-w-0">
      <FieldLegend variant="label">My templates</FieldLegend>
      {content()}
    </FieldSet>
  );
};
