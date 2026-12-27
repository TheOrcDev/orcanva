import { RiAddLine, RiImageLine, RiLayoutMasonryLine } from "@remixicon/react";
import Image from "next/image";

import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/spinner";

// What a design card shows inside its opener (CardOpener, whose
// `group/opener` the template's badge follows): the gallery preview, how
// many pages there are, and that it's a template, which on hover, focus and
// while it works says what a click does
export const CardPreview = ({
  isStarting,
  isTemplate,
  name,
  pageCount,
  thumbnailUrl,
}: {
  isStarting: boolean;
  isTemplate: boolean;
  name: string;
  pageCount: number;
  thumbnailUrl: string | null;
}) => (
  <>
    {thumbnailUrl ? (
      <Image
        src={thumbnailUrl}
        alt={`Preview of ${name}`}
        fill
        unoptimized
        sizes="(min-width: 1024px) 25vw, (min-width: 640px) 50vw, 100vw"
        className="object-contain"
      />
    ) : (
      <RiImageLine className="text-muted-foreground" aria-hidden />
    )}
    {pageCount > 1 ? (
      <span className="absolute right-2 bottom-2">
        <Badge variant="secondary">{pageCount} pages</Badge>
      </span>
    ) : null}
    {isTemplate ? (
      <span className="absolute bottom-2 left-2">
        <span className="group-hover/opener:hidden group-focus-visible/opener:hidden group-disabled/opener:hidden">
          <Badge variant="secondary">
            <RiLayoutMasonryLine />
            Template
          </Badge>
        </span>
        <span className="hidden group-hover/opener:block group-focus-visible/opener:block group-disabled/opener:block">
          <Badge>
            {isStarting ? <Spinner /> : <RiAddLine />}
            New design
          </Badge>
        </span>
      </span>
    ) : null}
  </>
);
