"use client";

import { RiImageLine } from "@remixicon/react";
import Image from "next/image";
import { useEffect, useState } from "react";

import { FieldDescription, FieldLegend, FieldSet } from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Skeleton } from "@/components/ui/skeleton";
import { listMyTemplates } from "@/lib/actions/templates";
import type { MyTemplate } from "@/lib/actions/templates";
import { formatSize } from "@/lib/format";
import { cn } from "@/lib/utils";

const PLACEHOLDERS = ["first", "second", "third", "fourth"];
const COLUMNS = "grid-cols-2 sm:grid-cols-4";

// The viewer's own templates, whatever their size, read each time the
// dialog around it opens. Like the starter templates below, picking one only
// selects it; `value` is its id, or null when none is.
export const MyTemplatesPicker = ({
  disabled,
  idPrefix,
  onValueChange,
  value,
}: {
  disabled: boolean;
  idPrefix: string;
  onValueChange: (template: MyTemplate) => void;
  value: string | null;
}) => {
  const [templates, setTemplates] = useState<MyTemplate[] | null>(null);
  const [failed, setFailed] = useState(false);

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
        <div className={cn("grid gap-3", COLUMNS)} aria-busy>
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
      // Three rows, and a peek at a fourth
      <div className="-m-1 max-h-108 overflow-y-auto p-1">
        <RadioGroup
          aria-label="My templates"
          className={COLUMNS}
          disabled={disabled}
          value={value ?? ""}
          onValueChange={(next) => {
            const picked = templates.find((template) => template.id === next);
            if (picked) {
              onValueChange(picked);
            }
          }}
        >
          {templates.map((template) => (
            <label
              key={template.id}
              htmlFor={`${idPrefix}-mine-${template.id}`}
              className="hover:ring-ring has-data-checked:ring-primary flex min-w-0 cursor-pointer flex-col gap-1 rounded-xl transition-shadow hover:ring-2 has-data-checked:ring-2"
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
                  <RiImageLine className="text-muted-foreground" aria-hidden />
                )}
              </span>
              <span className="flex items-center justify-between gap-2 px-1.5 pb-1.5 text-xs">
                <span className="flex min-w-0 flex-col">
                  <span className="truncate font-medium">{template.name}</span>
                  <span className="text-muted-foreground truncate">
                    {formatSize(template.width, template.height)}
                  </span>
                </span>
                <RadioGroupItem
                  value={template.id}
                  id={`${idPrefix}-mine-${template.id}`}
                />
              </span>
            </label>
          ))}
        </RadioGroup>
      </div>
    );
  };

  return (
    <FieldSet className="min-w-0">
      <FieldLegend variant="label">My templates</FieldLegend>
      {content()}
    </FieldSet>
  );
};
