"use client";

import { RiAddLine, RiImageLine } from "@remixicon/react";
import Image from "next/image";
import { useEffect, useState } from "react";

import { UNKEPT_MESSAGE } from "@/components/landing/handoff-flow";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { listMockupTargets } from "@/lib/actions/mockups";
import type { MockupTarget } from "@/lib/actions/mockups";
import { DECODE_MESSAGE } from "@/lib/mockups/messages";
import { cn } from "@/lib/utils";

type Designs =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; designs: MockupTarget[] };

const TILE_CLASS_NAME =
  "group ring-foreground/10 hover:ring-foreground/25 focus-visible:outline-ring flex w-full flex-col gap-2 rounded-2xl p-2 text-left ring-1 transition-shadow hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 disabled:pointer-events-none disabled:opacity-60";

const THUMBNAIL_CLASS_NAME =
  "bg-muted relative flex aspect-video items-center justify-center overflow-hidden rounded-xl";

// The viewer's designs, fetched each time the dialog opens so a design made
// in another tab shows up
const useRecentDesigns = (): Designs => {
  const [designs, setDesigns] = useState<Designs>({ status: "loading" });
  useEffect(() => {
    let current = true;
    const load = async () => {
      try {
        const found = await listMockupTargets();
        if (current) {
          setDesigns({ designs: found, status: "ready" });
        }
      } catch {
        if (current) {
          setDesigns({ status: "error" });
        }
      }
    };
    load().catch(() => null);
    return () => {
      current = false;
    };
  }, []);
  return designs;
};

// Where the mockup goes: one of the viewer's designs by id, or null for a
// new design
type Destination = string | null;

// How a choice ended without leaving the dialog: "unkept" when the browser
// wouldn't keep the picture for the editor, which stays on the page; the
// viewer can go on without it. Otherwise "left": on the way, or the dialog
// closed.
export type Choosing = "left" | "unkept";

// Goes to `destination`, with the picture or (`withPicture: false`, the
// viewer's explicit choice) only the device
type OnChoose = (
  destination: Destination,
  withPicture: boolean
) => Promise<Choosing>;

// The picture the mockup takes: the one showing ("ready"), one still being
// taken back after signing up ("waiting": nothing can be chosen yet, or the
// design would get an empty mockup), one that didn't come back ("lost"), or
// one chosen while it was taken back that won't open ("unreadable")
export type HandoffPicture = "ready" | "waiting" | "lost" | "unreadable";

// Why there's no picture, and what the viewer can do about it
const MISSING_MESSAGES: Partial<Record<HandoffPicture, string>> = {
  lost: "Your picture didn't come back from signing up. Choose it again, or go on and add one in the editor.",
  unreadable: `${DECODE_MESSAGE} Choose another, or go on and add one in the editor.`,
};

// The tile for a new design, in `leaving`
const NEW_DESIGN = "new";

// The dialog's body, mounted while it's open
const Choices = ({
  picture,
  onChoose,
  onChoosePicture,
}: {
  picture: HandoffPicture;
  onChoose: OnChoose;
  onChoosePicture: () => void;
}) => {
  const designs = useRecentDesigns();
  // The tile that was chosen (a design's id or NEW_DESIGN), while the
  // picture is stashed and the next page loads
  const [leaving, setLeaving] = useState<string | null>(null);
  // The last choice didn't get there (the new design couldn't be made)
  const [failed, setFailed] = useState(false);
  // Where the last choice was going when the browser wouldn't keep the
  // picture, for "Continue without the picture"
  const [unkept, setUnkept] = useState<{ destination: Destination } | null>(
    null
  );

  // Back from the editor out of the back/forward cache brings this state
  // back as it was left, tiles disabled; the viewer can choose again
  useEffect(() => {
    const reset = (event: PageTransitionEvent) => {
      if (event.persisted) {
        setLeaving(null);
      }
    };
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);

  const waiting = picture === "waiting";
  const disabled = waiting || leaving !== null;
  const missing = MISSING_MESSAGES[picture];

  const choose = (destination: Destination, withPicture = true) => {
    if (disabled) {
      return;
    }
    setLeaving(destination ?? NEW_DESIGN);
    setFailed(false);
    setUnkept(null);
    const go = async () => {
      try {
        // Unless the picture stays, the next page is on its way or the
        // dialog closed
        if ((await onChoose(destination, withPicture)) === "unkept") {
          setLeaving(null);
          setUnkept({ destination });
        }
      } catch {
        setLeaving(null);
        setFailed(true);
      }
    };
    go().catch(() => null);
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Always there, so screen readers announce what comes and goes */}
      <output className="block empty:hidden">
        {waiting ? (
          <span className="text-muted-foreground flex items-center gap-2">
            <Spinner aria-hidden />
            Getting your picture…
          </span>
        ) : null}
      </output>
      {missing ? (
        <div
          role="alert"
          className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between"
        >
          <p className="text-destructive">{missing}</p>
          <Button
            variant="outline"
            className="shrink-0"
            onClick={onChoosePicture}
          >
            Choose your picture
          </Button>
        </div>
      ) : null}
      {unkept ? (
        <div
          role="alert"
          className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between"
        >
          <p className="text-destructive">{UNKEPT_MESSAGE}</p>
          <Button
            variant="outline"
            className="shrink-0"
            disabled={disabled}
            onClick={() => choose(unkept.destination, false)}
          >
            Continue without the picture
          </Button>
        </div>
      ) : null}
      <ul aria-busy={waiting} className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <li>
          <button
            type="button"
            className={TILE_CLASS_NAME}
            disabled={disabled}
            onClick={() => choose(null)}
          >
            <span className={cn(THUMBNAIL_CLASS_NAME, "bg-secondary")}>
              {leaving === NEW_DESIGN ? (
                <Spinner />
              ) : (
                <RiAddLine aria-hidden className="size-6" />
              )}
            </span>
            <span className="truncate px-1 font-medium">New design</span>
          </button>
        </li>
        {designs.status === "ready"
          ? designs.designs.map((design) => (
              <li key={design.id}>
                <button
                  type="button"
                  className={TILE_CLASS_NAME}
                  disabled={disabled}
                  onClick={() => choose(design.id)}
                >
                  <span className={THUMBNAIL_CLASS_NAME}>
                    {design.thumbnailUrl ? (
                      <Image
                        src={design.thumbnailUrl}
                        alt=""
                        fill
                        unoptimized
                        sizes="10rem"
                        className="object-contain"
                      />
                    ) : (
                      <RiImageLine
                        aria-hidden
                        className="text-muted-foreground"
                      />
                    )}
                    {leaving === design.id ? (
                      <span className="bg-background/70 absolute inset-0 flex items-center justify-center">
                        <Spinner />
                      </span>
                    ) : null}
                  </span>
                  <span className="truncate px-1 font-medium">
                    {design.name}
                  </span>
                </button>
              </li>
            ))
          : null}
      </ul>
      {designs.status === "loading" ? (
        <p className="text-muted-foreground flex items-center gap-2">
          <Spinner aria-hidden />
          Loading your designs…
        </p>
      ) : null}
      {failed ? (
        <p role="alert" className="text-destructive">
          That didn&apos;t work. Check your connection and try again.
        </p>
      ) : null}
      {designs.status === "error" ? (
        <p role="alert" className="text-destructive">
          Your designs couldn&apos;t be loaded. You can still start a new one.
        </p>
      ) : null}
    </div>
  );
};

// "Use in a design": a new design made for the mockup (null), or one of
// the viewer's recent ones (its id). `onChoose` keeps the picture for the
// editor and goes there, or closes the dialog when the picture can't go; a
// picture the browser wouldn't keep ("unkept") stays, and the dialog
// offers to go on without it; a rejection lets the viewer choose again.
// `onChoosePicture` closes it to pick the picture again, when it's "lost"
// or "unreadable".
export const UseInDesignDialog = ({
  open,
  picture,
  onOpenChange,
  onChoose,
  onChoosePicture,
}: {
  open: boolean;
  picture: HandoffPicture;
  onOpenChange: (open: boolean) => void;
  onChoose: OnChoose;
  onChoosePicture: () => void;
}) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>Use in a design</DialogTitle>
        <DialogDescription>
          Put the mockup, picture and all, in a new design or one of yours. In
          the editor you can still reframe the picture, replace it, or switch to
          another device.
        </DialogDescription>
      </DialogHeader>
      {open ? (
        <Choices
          picture={picture}
          onChoose={onChoose}
          onChoosePicture={onChoosePicture}
        />
      ) : null}
    </DialogContent>
  </Dialog>
);
