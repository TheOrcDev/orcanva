import { RiAddLine, RiEditLine } from "@remixicon/react";
import Link from "next/link";
import type { ReactNode } from "react";

import { DropdownMenuItem } from "@/components/ui/dropdown-menu";

// What a design card's preview and name do: open the design or, on one of
// the viewer's templates (`onStart`), start a new design from it. That one
// is a button, not a link: it makes something, so there's no page to open in
// a new tab (Edit template in the menu is one). CardPreview's badge follows
// `data-start`.
export const CardOpener = ({
  children,
  className,
  disabled,
  href,
  label,
  onStart,
}: {
  children: ReactNode;
  className: string;
  disabled: boolean;
  href: string;
  // Read out instead of the children
  label?: string;
  onStart?: () => void;
}) =>
  onStart ? (
    <button
      type="button"
      data-start
      className={className}
      disabled={disabled}
      aria-label={label}
      onClick={onStart}
    >
      {children}
    </button>
  ) : (
    <Link href={href} className={className} aria-label={label}>
      {children}
    </Link>
  );

// The same at the top of the card's menu, where a template can also be
// opened to change the template itself
export const CardOpenItems = ({
  disabled,
  href,
  onStart,
}: {
  disabled: boolean;
  href: string;
  onStart?: () => void;
}) => (
  <>
    {onStart ? (
      <DropdownMenuItem disabled={disabled} onClick={onStart}>
        <RiAddLine />
        New design from this
      </DropdownMenuItem>
    ) : null}
    <DropdownMenuItem render={<Link href={href} />}>
      <RiEditLine />
      {onStart ? "Edit template" : "Open"}
    </DropdownMenuItem>
  </>
);
