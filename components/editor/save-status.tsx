"use client";

import { RiCheckLine, RiErrorWarningLine } from "@remixicon/react";

import { useEditor } from "@/components/editor/editor-store-context";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";

export const SAVE_LABELS = {
  error: "Not saved",
  saved: "Saved",
  saving: "Saving…",
  unsaved: "Unsaved changes",
} as const;

// Compact (phones): only a failed save shows, as a retry icon; the toolbar's
// menu says the rest
export const SaveStatus = ({
  onRetry,
  compact = false,
}: {
  onRetry: () => Promise<void>;
  compact?: boolean;
}) => {
  const status = useEditor((state) => state.saveStatus);

  if (status === "error") {
    const retry = () => {
      onRetry().catch(() =>
        toast.add({ title: "Still couldn't save", type: "error" })
      );
    };
    if (compact) {
      return (
        <Button
          variant="destructive"
          size="icon-lg"
          aria-label="Not saved · Retry"
          onClick={retry}
        >
          <RiErrorWarningLine />
        </Button>
      );
    }
    return (
      <Button variant="ghost" size="sm" onClick={retry}>
        <RiErrorWarningLine data-icon="inline-start" />
        Not saved · Retry
      </Button>
    );
  }
  if (compact) {
    return null;
  }

  const label = SAVE_LABELS[status];

  return (
    <output
      className="text-muted-foreground flex items-center gap-1.5 px-2 text-xs"
      aria-live="polite"
    >
      {status === "saved" ? <RiCheckLine aria-hidden /> : null}
      {status === "saving" ? <Spinner /> : null}
      {label}
    </output>
  );
};
