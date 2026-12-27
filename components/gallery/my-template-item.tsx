"use client";

import { RiLayoutMasonryLine } from "@remixicon/react";
import { useRouter } from "next/navigation";
import type { TransitionStartFunction } from "react";

import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { toast } from "@/components/ui/toast";
import { setDesignTemplate } from "@/lib/actions/templates";
import { MY_TEMPLATES_PATH } from "@/lib/routes";

// In the owner's design menu: keep the design as one of their templates, or
// stop. The card owns the transition: the menu closes on the click, and this
// goes with it.
export const MyTemplateItem = ({
  id,
  isPending,
  isTemplate,
  name,
  startTransition,
}: {
  id: string;
  isPending: boolean;
  isTemplate: boolean;
  name: string;
  startTransition: TransitionStartFunction;
}) => {
  const router = useRouter();

  const handleClick = () => {
    startTransition(async () => {
      try {
        await setDesignTemplate({ id, isTemplate: !isTemplate });
        toast.add(
          isTemplate
            ? { title: `“${name}” is no longer a template`, type: "success" }
            : {
                actionProps: {
                  children: "Show",
                  onClick: () => router.push(MY_TEMPLATES_PATH),
                },
                title: `“${name}” is in My templates`,
                type: "success",
              }
        );
      } catch {
        toast.add({ title: "Could not change your templates", type: "error" });
      }
    });
  };

  return (
    <DropdownMenuItem disabled={isPending} onClick={handleClick}>
      <RiLayoutMasonryLine />
      {isTemplate ? "Remove from My templates" : "Add to My templates"}
    </DropdownMenuItem>
  );
};
