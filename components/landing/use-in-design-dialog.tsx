"use client";

import { RiAddLine, RiImageLine } from "@remixicon/react";
import Image from "next/image";
import { useEffect, useState } from "react";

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
import type { DeviceMockup } from "@/lib/mockups/catalog";
import { mockupDesignPath, newMockupDesignPath } from "@/lib/routes";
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

// The dialog's body, mounted while it's open
const Choices = ({
  device,
  onChoose,
}: {
  device: DeviceMockup;
  onChoose: (href: string) => Promise<void>;
}) => {
  const designs = useRecentDesigns();
  // The tile that was chosen, while the picture is stashed and the next
  // page loads
  const [leaving, setLeaving] = useState<string | null>(null);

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

  const choose = (href: string) => {
    setLeaving(href);
    onChoose(href).catch(() => setLeaving(null));
  };

  const newHref = newMockupDesignPath(device.id);

  return (
    <div className="flex flex-col gap-4">
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <li>
          <button
            type="button"
            className={TILE_CLASS_NAME}
            disabled={leaving !== null}
            onClick={() => choose(newHref)}
          >
            <span className={cn(THUMBNAIL_CLASS_NAME, "bg-secondary")}>
              {leaving === newHref ? (
                <Spinner />
              ) : (
                <RiAddLine aria-hidden className="size-6" />
              )}
            </span>
            <span className="truncate px-1 font-medium">New design</span>
          </button>
        </li>
        {designs.status === "ready"
          ? designs.designs.map((design) => {
              const href = mockupDesignPath(design.id, device.id);
              return (
                <li key={design.id}>
                  <button
                    type="button"
                    className={TILE_CLASS_NAME}
                    disabled={leaving !== null}
                    onClick={() => choose(href)}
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
                      {leaving === href ? (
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
              );
            })
          : null}
      </ul>
      {designs.status === "loading" ? (
        <p className="text-muted-foreground flex items-center gap-2">
          <Spinner aria-hidden />
          Loading your designs…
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

// "Use in a design": a new design made for the mockup, or one of the
// viewer's recent ones. `onChoose` keeps the picture for the editor and
// goes there, or closes the dialog when the picture can't go; a rejection
// lets the viewer choose again.
export const UseInDesignDialog = ({
  device,
  open,
  onOpenChange,
  onChoose,
}: {
  device: DeviceMockup;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChoose: (href: string) => Promise<void>;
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
      {open ? <Choices device={device} onChoose={onChoose} /> : null}
    </DialogContent>
  </Dialog>
);
