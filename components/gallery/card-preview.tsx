import { RiAddLine, RiImageLine, RiLayoutMasonryLine } from "@remixicon/react";
import Image from "next/image";

import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/spinner";

// What a design card shows inside its opener: the gallery preview, how many
// pages there are, and that it's a template. While either of the card's
// openers is pointed at, focused or working, and always on touch screens,
// which have no hover, that badge says what a click does instead.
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
        <span className="group-has-[[data-start]:disabled]/card:hidden group-has-[[data-start]:focus-visible]/card:hidden group-has-[[data-start]:hover]/card:hidden pointer-coarse:hidden">
          <Badge variant="secondary">
            <RiLayoutMasonryLine />
            Template
          </Badge>
        </span>
        <span className="hidden group-has-[[data-start]:disabled]/card:block group-has-[[data-start]:focus-visible]/card:block group-has-[[data-start]:hover]/card:block pointer-coarse:block">
          <Badge>
            {isStarting ? <Spinner /> : <RiAddLine />}
            New from template
          </Badge>
        </span>
      </span>
    ) : null}
  </>
);
