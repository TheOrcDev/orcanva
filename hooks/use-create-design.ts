"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";

import { toast } from "@/components/ui/toast";
import { createTurn } from "@/lib/templates/one-at-a-time";

// Shared by every hook on the page, so a second click on another template
// while the first one opens doesn't make a second design
const turn = createTurn();

// Makes a design and opens it in the editor. `isPending` lasts until the
// editor shows, and until then nothing else here makes one.
export const useCreateDesign = () => {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const holder = useRef({});

  // Pending has ended: it opened, or failed
  useEffect(() => {
    if (!isPending) {
      turn.release(holder.current);
    }
  }, [isPending]);

  // Or this goes away first. Not a cleanup of the effect above, which would
  // also run as pending starts, and give the turn back too early.
  useEffect(() => {
    const { current } = holder;
    return () => turn.release(current);
  }, []);

  const create = (
    make: () => Promise<{ id: string }>,
    failed: { title: string; description: string }
  ) => {
    if (!turn.take(holder.current)) {
      return;
    }
    startTransition(async () => {
      try {
        const design = await make();
        // Its own transition, so pending covers loading the editor too
        startTransition(() => router.push(`/design/${design.id}`));
      } catch {
        toast.add({ ...failed, type: "error" });
      }
    });
  };

  return { create, isPending };
};
