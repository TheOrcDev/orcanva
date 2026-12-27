"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

import { toast } from "@/components/ui/toast";
import { createDesignFromMyTemplate } from "@/lib/actions/templates";

// Makes a new design from one of the viewer's own templates and opens it in
// the editor. The template itself stays as it is.
export const useStartFromTemplate = () => {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const start = (templateId: string, name?: string) => {
    startTransition(async () => {
      try {
        const design = await createDesignFromMyTemplate({ name, templateId });
        router.push(`/design/${design.id}`);
      } catch {
        toast.add({
          description: "Check your connection and try again.",
          title: "Could not start from this template",
          type: "error",
        });
      }
    });
  };

  return { isPending, start };
};
