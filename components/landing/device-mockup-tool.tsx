"use client";

import {
  RiArrowLeftLine,
  RiArtboard2Line,
  RiDownload2Line,
  RiImageAddLine,
  RiRefreshLine,
} from "@remixicon/react";
import Image from "next/image";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { DragEvent, ReactNode } from "react";

import {
  ImageDropZone,
  useObjectUrl,
} from "@/components/landing/image-drop-zone";
import type { ImageDropZoneHandle } from "@/components/landing/image-drop-zone";
import {
  MockupGallery,
  previewSize,
} from "@/components/landing/mockup-gallery";
import { MockupViewport } from "@/components/landing/mockup-viewport";
import type { MockupViewportHandle } from "@/components/landing/mockup-viewport";
import { UseInDesignDialog } from "@/components/landing/use-in-design-dialog";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth/client";
import { signUpUrl } from "@/lib/auth/redirect";
import type { Size } from "@/lib/document/geometry";
import type { ImageCrop } from "@/lib/document/schema";
import { DEFAULT_DEVICE, DEVICES, findDevice } from "@/lib/mockups/catalog";
import type { DeviceMockup } from "@/lib/mockups/catalog";
import { mockupDownloadName } from "@/lib/mockups/download-name";
import { fitsInDesign, stashMockup, takeMockup } from "@/lib/mockups/handoff";
import type { MockupHandoff } from "@/lib/mockups/handoff";
import { DECODE_MESSAGE, DOWNLOAD_MESSAGE } from "@/lib/mockups/messages";
import { initialCrop } from "@/lib/mockups/placement";
import { DEVICE_PARAM, USE_PARAM, mockupPagePath } from "@/lib/routes";
import { UPLOAD_MIME_TYPES } from "@/lib/storage/keys";

const ACCEPT = Object.keys(UPLOAD_MIME_TYPES).join(",");
const FORMATS = "JPG, PNG, WebP or GIF";
// The editor's upload limit (MAX_UPLOAD_BYTES), checked before a design is
// made for a picture it would refuse
const TOO_LARGE_MESSAGE =
  "Pictures over 25 MB can't go in a design. Download the mockup, or use a smaller picture.";

// The first picture of an accepted type, from a paste or a drop.
const acceptedImage = (files: FileList | null | undefined) =>
  [...(files ?? [])].find((file) =>
    Object.hasOwn(UPLOAD_MIME_TYPES, file.type)
  );

interface Photo {
  // Kept to hand to the editor ("Use in a design")
  file: Blob;
  url: string;
  size: Size;
  name: string;
}

interface State {
  // Kept on the way back to the gallery, so the next mockup shows it at once
  photo: Photo | null;
  // The photo's framing on one device; another device starts covered
  framing: { deviceId: string; crop: ImageCrop } | null;
  // Under the controls: a replacement that won't open, a failed download
  notice: string | null;
  // On the gallery or the prompt: a first picture that won't open
  error: string | null;
}

const INITIAL: State = {
  error: null,
  framing: null,
  notice: null,
  photo: null,
};

// The page's query is where the mockup showing lives (?device=, so one can
// be linked) and where ?use=1 asks to reopen "Use in a design" after
// signing up. The page is prerendered, so the server sees no query and the
// gallery shows until hydration reads it.
const searchListeners = new Set<() => void>();

const subscribeSearch = (listener: () => void) => {
  searchListeners.add(listener);
  window.addEventListener("popstate", listener);
  return () => {
    searchListeners.delete(listener);
    window.removeEventListener("popstate", listener);
  };
};

const readSearch = () => window.location.search;
const noSearch = () => "";

const deviceInSearch = (search: string): DeviceMockup | undefined => {
  const id = new URLSearchParams(search).get(DEVICE_PARAM);
  return id === null ? undefined : findDevice(id);
};

// Shows a mockup (null: the gallery). The URL is replaced, not pushed, so
// Back still leaves the page, and ?use= has done its job by then.
const showDevice = (deviceId: string | null) => {
  const url = new URL(window.location.href);
  url.searchParams.delete(USE_PARAM);
  if (deviceId === null) {
    url.searchParams.delete(DEVICE_PARAM);
  } else {
    url.searchParams.set(DEVICE_PARAM, deviceId);
  }
  if (url.href !== window.location.href) {
    window.history.replaceState(null, "", url);
  }
  for (const listener of searchListeners) {
    listener();
  }
};

// The photo's framing on a device: the one chosen there, or covering its
// screen; null without a photo
const cropOn = (
  { framing, photo }: State,
  device: DeviceMockup
): ImageCrop | null => {
  if (!photo) {
    return null;
  }
  return framing?.deviceId === device.id
    ? framing.crop
    : initialCrop(photo.size, device.screenAspect);
};

const readSize = async (file: Blob): Promise<Size> => {
  const bitmap = await createImageBitmap(file);
  const size = { height: bitmap.height, width: bitmap.width };
  bitmap.close();
  return size;
};

// How long a download's blob URL stays alive, in milliseconds.
const SAVE_URL_LIFETIME = 30_000;

const save = (blob: Blob, name: string) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  // Some browsers start reading the file after click returns.
  setTimeout(() => URL.revokeObjectURL(url), SAVE_URL_LIFETIME);
};

// The device with its sample screen, where the photo will go
const DevicePreview = ({ device }: { device: DeviceMockup }) => (
  <div className="flex min-w-0 flex-1 flex-col gap-3">
    <div className="bg-card ring-foreground/10 flex items-center justify-center rounded-3xl p-4 shadow-xl ring-1 sm:p-8">
      <Image
        src={device.preview}
        alt={`${device.label} mockup with a sample screen`}
        unoptimized
        {...previewSize(device)}
        className="block h-auto max-h-[70svh] w-auto max-w-full rounded-lg"
      />
    </div>
  </div>
);

export const DeviceMockupTool = () => {
  const objectUrl = useObjectUrl();
  const viewport = useRef<MockupViewportHandle>(null);
  const dropZone = useRef<ImageDropZoneHandle>(null);
  const region = useRef<HTMLElement>(null);
  const [state, setState] = useState<State>(INITIAL);
  const [dialogOpen, setDialogOpen] = useState(false);
  const session = authClient.useSession();
  const signedIn = Boolean(session.data?.user);
  const isGuest = !(signedIn || session.isPending);

  const search = useSyncExternalStore(subscribeSearch, readSearch, noSearch);
  // An unknown id shows the gallery
  const device = deviceInSearch(search);
  // Back from signing up: the dialog opens once the session shows up
  const resumeUse =
    device !== undefined && new URLSearchParams(search).get(USE_PARAM) === "1";

  // Set by the actions that replace the gallery, the prompt or the mockup,
  // taking the focused button with them: focus moves to the tool rather
  // than falling back to the top of the page
  const moveFocus = useRef(false);
  useEffect(() => {
    if (moveFocus.current) {
      moveFocus.current = false;
      region.current?.focus();
    }
  });

  // `crop` is the framing to start with, e.g. one handed back after a
  // sign-up; otherwise the picture covers the screen. `follow: false`
  // leaves focus where it is (a picture restored as the page loads).
  const choose = async (
    file: Blob,
    name: string,
    {
      crop = null,
      follow = true,
    }: { crop?: ImageCrop | null; follow?: boolean } = {}
  ) => {
    try {
      const size = await readSize(file);
      const url = objectUrl(file);
      // A replacement keeps the device that is showing; from the gallery,
      // the picture goes on the first mockup.
      const showing = deviceInSearch(readSearch());
      const shown = showing ?? DEFAULT_DEVICE;
      if (!showing) {
        showDevice(shown.id);
      }
      // From the gallery or the prompt; a replacement keeps its controls
      if (follow && !(showing && state.photo)) {
        moveFocus.current = true;
      }
      setState({
        error: null,
        framing: crop ? { crop, deviceId: shown.id } : null,
        notice: null,
        photo: { file, name, size, url },
      });
    } catch {
      // A replacement that will not open leaves the mockup as it was, with
      // the message under its controls.
      const onTool = deviceInSearch(readSearch()) !== undefined;
      setState((current) =>
        onTool && current.photo
          ? { ...current, notice: DECODE_MESSAGE }
          : { ...current, error: DECODE_MESSAGE }
      );
    }
  };

  const chooseFile = (file: File) => {
    choose(file, file.name).catch(() => null);
  };

  const chooseRef = useRef(choose);
  useEffect(() => {
    chooseRef.current = choose;
  });

  // ?use=1 takes back the picture stashed before signing up. Without one
  // (another browser, no IndexedDB) the dialog still opens, for an empty
  // mockup.
  const resumed = useRef(false);
  // The picture taken back, until it shows: the stash is empty by then, so
  // leaving before it shows still hands this on
  const taken = useRef<MockupHandoff | null>(null);
  const resumeDeviceId = resumeUse ? device.id : null;
  useEffect(() => {
    if (resumeDeviceId === null || resumed.current) {
      return;
    }
    resumed.current = true;
    const resume = async () => {
      const handoff = await takeMockup(resumeDeviceId);
      if (!handoff) {
        return;
      }
      taken.current = handoff;
      // It doesn't reject: a picture that won't open becomes a message
      await chooseRef.current(handoff.blob, handoff.name, {
        crop: handoff.crop,
        follow: false,
      });
      taken.current = null;
    };
    resume().catch(() => null);
  }, [resumeDeviceId, taken]);

  // Outside the prompt, pasting a picture takes it the way the prompt's
  // drop zone does: on the gallery it opens the first mockup, and with a
  // picture showing it replaces it.
  const prompting = device !== undefined && state.photo === null;
  useEffect(() => {
    if (prompting) {
      return;
    }
    const onPaste = (event: ClipboardEvent) => {
      const image = acceptedImage(event.clipboardData?.files);
      if (image) {
        event.preventDefault();
        chooseRef.current(image, image.name).catch(() => null);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [prompting]);

  // Any drop is ours, so a file the tool can't use is ignored rather than
  // opened by the browser in place of the page. The prompt's drop zone
  // takes its own drops first.
  const onDrop = (event: DragEvent) => {
    if (event.defaultPrevented) {
      return;
    }
    event.preventDefault();
    const image = acceptedImage(event.dataTransfer.files);
    if (image) {
      chooseFile(image);
    }
  };

  // Opens a mockup, from the gallery or the device strip. A picture that's
  // showing covers the new screen, unless it was framed there before.
  const select = (id: string) => {
    // From the gallery; the device strip keeps its focus
    if (!device) {
      moveFocus.current = true;
    }
    showDevice(id);
    setState((current) => ({ ...current, error: null, notice: null }));
  };

  const allMockups = () => {
    moveFocus.current = true;
    showDevice(null);
    setState((current) => ({ ...current, error: null, notice: null }));
  };

  // Back to the prompt on the same mockup
  const another = () => {
    if (state.photo) {
      URL.revokeObjectURL(state.photo.url);
    }
    moveFocus.current = true;
    setState(INITIAL);
  };

  const crop = device ? cropOn(state, device) : null;

  const download = async () => {
    const { photo } = state;
    if (!(device && photo)) {
      return;
    }
    const blob = await viewport.current?.png();
    if (!blob) {
      setState((current) => ({ ...current, notice: DOWNLOAD_MESSAGE }));
      return;
    }
    save(blob, mockupDownloadName(photo.name, device.id));
    setState((current) => ({ ...current, notice: null }));
  };

  // The picture to hand on: the one showing, or one still being restored
  const pictureToHandOn = (): Omit<MockupHandoff, "createdAt"> | null => {
    const { photo } = state;
    if (device && photo) {
      return { blob: photo.file, crop, deviceId: device.id, name: photo.name };
    }
    const pending = taken.current;
    return pending
      ? {
          blob: pending.blob,
          crop: pending.crop,
          deviceId: pending.deviceId,
          name: pending.name,
        }
      : null;
  };

  // Opens or closes the dialog on its own state, dropping ?use= (done with
  // once the dialog has shown): closed, it stays closed, and left open as
  // the page goes, Back from the editor doesn't reopen it over a stash
  // that's been taken
  const keepDialog = (open: boolean) => {
    setDialogOpen(open);
    if (resumeUse && device) {
      showDevice(device.id);
    }
  };

  const refuseTooLarge = () => {
    keepDialog(false);
    setState((current) => ({ ...current, notice: TOO_LARGE_MESSAGE }));
  };

  // Keeps the picture for the next page, then goes there. Without
  // IndexedDB the editor still gets an empty mockup. A picture the editor
  // can't take stays here, with a note (one pasted while the dialog was
  // open).
  const leave = async (href: string) => {
    const entry = pictureToHandOn();
    if (entry && !fitsInDesign(entry.blob)) {
      refuseTooLarge();
      return;
    }
    if (entry) {
      await stashMockup(entry).catch(() => null);
    }
    if (resumeUse) {
      keepDialog(true);
    }
    window.location.assign(href);
  };

  // Guests sign up first and come back to the dialog with their picture
  const openUseInDesign = (shown: DeviceMockup) => {
    if (state.photo && !fitsInDesign(state.photo.file)) {
      refuseTooLarge();
      return;
    }
    if (isGuest) {
      leave(signUpUrl(mockupPagePath(shown.id, true))).catch(() => null);
      return;
    }
    setDialogOpen(true);
  };

  // One element around every view, which stays as they swap: what focus
  // moves to, named for screen readers
  const inRegion = (view: ReactNode) => (
    <section
      ref={region}
      tabIndex={-1}
      aria-label="Mockup maker"
      className="w-full outline-none"
    >
      {view}
    </section>
  );

  if (!device) {
    return inRegion(
      <div
        className="flex flex-col gap-6"
        onDragOver={(event) => event.preventDefault()}
        onDrop={onDrop}
      >
        <p className="text-muted-foreground text-sm">
          {state.photo
            ? "Pick a mockup for your picture."
            : "Pick a mockup, or drop or paste a picture to start with the first one."}
        </p>
        {state.error ? (
          <p role="alert" className="text-destructive text-sm">
            {state.error}
          </p>
        ) : null}
        <MockupGallery onSelect={(entry) => select(entry.id)} />
      </div>
    );
  }

  const { photo } = state;

  const controls = photo ? (
    <div className="grid w-full shrink-0 grid-cols-2 gap-2 lg:w-56 lg:grid-cols-1">
      <fieldset className="col-span-2 grid grid-cols-2 gap-2 border-0 p-0 lg:col-span-1 lg:grid-cols-1">
        <legend className="sr-only">Device</legend>
        {DEVICES.map((entry) => (
          <Button
            key={entry.id}
            className="w-full"
            variant={entry.id === device.id ? "default" : "outline"}
            aria-pressed={entry.id === device.id}
            onClick={() => select(entry.id)}
          >
            {entry.label}
          </Button>
        ))}
      </fieldset>
      <Button variant="outline" className="w-full" onClick={another}>
        <RiRefreshLine data-icon="inline-start" />
        Another image
      </Button>
      <Button
        className="w-full"
        onClick={() => {
          download().catch(() => {
            setState((current) => ({ ...current, notice: DOWNLOAD_MESSAGE }));
          });
        }}
      >
        <RiDownload2Line data-icon="inline-start" />
        Download
      </Button>
      <Button
        variant="secondary"
        className="col-span-2 w-full lg:col-span-1"
        onClick={() => openUseInDesign(device)}
      >
        <RiArtboard2Line data-icon="inline-start" />
        Use in a design
      </Button>
      {state.notice ? (
        <p
          role="alert"
          className="text-destructive col-span-2 text-sm lg:col-span-1"
        >
          {state.notice}
        </p>
      ) : null}
    </div>
  ) : (
    <ImageDropZone
      ref={dropZone}
      accept={ACCEPT}
      formats={FORMATS}
      onImage={chooseFile}
      className="aspect-auto w-full shrink-0 sm:aspect-auto lg:w-56"
    >
      <div className="flex flex-col items-center gap-3 p-6 text-center">
        <RiImageAddLine aria-hidden className="text-muted-foreground size-8" />
        <Button size="lg" onClick={() => dropZone.current?.choose()}>
          Choose your image
        </Button>
        <p className="text-muted-foreground text-sm">
          or drop one here, or paste it with ⌘V. {FORMATS}.
        </p>
        {state.error ? (
          <p role="alert" className="text-destructive text-sm">
            {state.error}
          </p>
        ) : null}
      </div>
    </ImageDropZone>
  );

  return inRegion(
    <div className="flex w-full flex-col gap-4">
      <div>
        <Button variant="ghost" onClick={allMockups}>
          <RiArrowLeftLine data-icon="inline-start" />
          All mockups
        </Button>
      </div>
      <div
        className="flex w-full flex-col gap-6 lg:flex-row lg:items-start"
        onDragOver={(event) => event.preventDefault()}
        onDrop={onDrop}
      >
        {controls}
        {photo && crop ? (
          <MockupViewport
            ref={viewport}
            crop={crop}
            device={device}
            photoUrl={photo.url}
            onCrop={(next) =>
              setState((current) => ({
                ...current,
                framing: { crop: next, deviceId: device.id },
              }))
            }
          />
        ) : (
          <DevicePreview device={device} />
        )}
      </div>
      <UseInDesignDialog
        device={device}
        open={dialogOpen || (resumeUse && signedIn)}
        onOpenChange={keepDialog}
        onChoose={leave}
      />
    </div>
  );
};
