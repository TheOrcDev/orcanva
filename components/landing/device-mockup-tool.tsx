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
  UNKEPT_MESSAGE,
  askedOnReturn,
  goToDesign,
  goToSignUp,
  pickerStep,
  stashPicture,
  viewerOf,
} from "@/components/landing/handoff-flow";
import type { Stashed } from "@/components/landing/handoff-flow";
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
import {
  createLatestRequest,
  nextRestoring,
  restorePicture,
  startChoice,
} from "@/components/landing/picture-requests";
import type {
  Chosen,
  Restoring,
  RestoringEvent,
} from "@/components/landing/picture-requests";
import { UseInDesignDialog } from "@/components/landing/use-in-design-dialog";
import type {
  Choosing,
  HandoffPicture,
} from "@/components/landing/use-in-design-dialog";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { createMockupDesign } from "@/lib/actions/mockups";
import { authClient } from "@/lib/auth/client";
import { signUpUrl } from "@/lib/auth/redirect";
import type { Size } from "@/lib/document/geometry";
import type { ImageCrop } from "@/lib/document/schema";
import { DEFAULT_DEVICE, DEVICES, findDevice } from "@/lib/mockups/catalog";
import type { DeviceMockup } from "@/lib/mockups/catalog";
import { mockupDownloadName } from "@/lib/mockups/download-name";
import {
  fitsInDesign,
  isHandoffToken,
  newHandoffToken,
  stashMockup,
  takeMockup,
} from "@/lib/mockups/handoff";
import type { MockupHandoff } from "@/lib/mockups/handoff";
import { DECODE_MESSAGE, DOWNLOAD_MESSAGE } from "@/lib/mockups/messages";
import { initialCrop } from "@/lib/mockups/placement";
import {
  DEVICE_PARAM,
  HANDOFF_PARAM,
  USE_PARAM,
  mockupDesignPath,
  mockupPagePath,
} from "@/lib/routes";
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
// Back still leaves the page, and ?use= and ?handoff= have done their job
// by then.
const showDevice = (deviceId: string | null) => {
  const url = new URL(window.location.href);
  url.searchParams.delete(USE_PARAM);
  url.searchParams.delete(HANDOFF_PARAM);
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

// Signing up without the picture: back from it, the dialog says the
// picture didn't come back ("lost"), as for any stash that's gone
const signUpWithout = (shown: DeviceMockup) => {
  window.location.assign(signUpUrl(mockupPagePath(shown.id, { use: true })));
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
  // The viewer asked for "Use in a design" and hasn't closed it: the
  // picker once the session says they're signed in, sign-up for a guest
  // (pickerStep)
  const [asked, setAsked] = useState(false);
  const session = authClient.useSession();
  const viewer = viewerOf(session);

  const search = useSyncExternalStore(subscribeSearch, readSearch, noSearch);
  // An unknown id shows the gallery
  const device = deviceInSearch(search);
  // Back from signing up: the dialog opens once the session shows up, with
  // the picture stashed under ?handoff=
  const params = new URLSearchParams(search);
  const resumeUse = device !== undefined && params.get(USE_PARAM) === "1";
  const resumeToken = params.get(HANDOFF_PARAM);
  // Decided once, as the session first says who's back from signing up: a
  // signed-in viewer is asked as if they'd clicked, so the picker closes
  // and goes to sign-up the same way; a guest isn't sent to sign-up on load
  // and gets the page with the picture (askedOnReturn)
  const [returnSettled, setReturnSettled] = useState(false);
  if (resumeUse && !returnSettled) {
    const ask = askedOnReturn(viewer);
    if (ask !== null) {
      setReturnSettled(true);
    }
    if (ask) {
      setAsked(true);
    }
  }
  // ?use=1 takes back the picture stashed under ?handoff= before signing
  // up, and the dialog waits for it ("waiting") so a choice made meanwhile
  // can't leave with an empty mockup. Without one (another browser, no
  // IndexedDB, a reload after it was taken, a picture that won't open) the
  // dialog says so ("lost"), and the viewer can choose it again. A picture
  // the viewer chooses meanwhile overtakes it and ends the wait as it ends
  // (nextRestoring): it shows, or the dialog says it won't open. Sign-up
  // waits for it too (pickerStep), so it doesn't leave with an empty mockup.
  const [restoring, setRestoring] = useState<Restoring>("waiting");
  const step = pickerStep(asked, viewer, resumeUse && restoring === "waiting");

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

  // The picture being opened: only the newest choice shows, and none once
  // the tool is gone
  // oxlint-disable-next-line react/hook-use-state
  const [opening] = useState(createLatestRequest);
  useEffect(() => () => opening.cancel(), [opening]);
  // A guest's sign-up being stashed for: another picture or device, the
  // gallery, or a newer request drops it (goToSignUp)
  // oxlint-disable-next-line react/hook-use-state
  const [signingUp] = useState(createLatestRequest);
  useEffect(() => () => signingUp.cancel(), [signingUp]);

  // `crop` is the framing to start with, e.g. one handed back after a
  // sign-up; otherwise the picture covers the screen. `follow: false`
  // leaves focus where it is (a picture restored as the page loads).
  // `isLatest` is a request started earlier (a restoration, registered
  // before its stash was read, or the viewer's choice, which drops a
  // guest's sign-up as it starts); otherwise this one starts now. Resolves to
  // whether the picture shows, won't open, or was overtaken.
  const choose = async (
    file: Blob,
    name: string,
    {
      crop = null,
      follow = true,
      isLatest: started,
    }: {
      crop?: ImageCrop | null;
      follow?: boolean;
      isLatest?: () => boolean;
    } = {}
  ): Promise<Chosen> => {
    const isLatest = started ?? opening.start();
    try {
      const size = await readSize(file);
      // A picture chosen since (or the page left) wins: this one makes no
      // URL and changes nothing
      if (!isLatest()) {
        return "superseded";
      }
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
      return "shown";
    } catch {
      if (!isLatest()) {
        return "superseded";
      }
      // A replacement that will not open leaves the mockup as it was, with
      // the message under its controls.
      const onTool = deviceInSearch(readSearch()) !== undefined;
      setState((current) =>
        onTool && current.photo
          ? { ...current, notice: DECODE_MESSAGE }
          : { ...current, error: DECODE_MESSAGE }
      );
      return "failed";
    }
  };

  const settle = (event: RestoringEvent) =>
    setRestoring((current) => nextRestoring(current, event));

  // A picture the viewer picked, dropped or pasted: a guest's sign-up
  // stashing the one showing is dropped at once, not once this one decodes
  // (startChoice)
  const chooseFile = (file: File) => {
    choose(file, file.name, { isLatest: startChoice(opening, signingUp) })
      .then((result) => settle({ from: "choice", result }))
      .catch(() => null);
  };

  const chooseRef = useRef(choose);
  const chooseFileRef = useRef(chooseFile);
  useEffect(() => {
    chooseRef.current = choose;
    chooseFileRef.current = chooseFile;
  });
  // The stash is read once, as reading empties it; Strict Mode runs the
  // effect again, and that run waits on the same read
  const takeBack = useRef<Promise<MockupHandoff | null> | null>(null);
  const restored = useRef(false);
  const resumeDeviceId = resumeUse ? device.id : null;
  useEffect(() => {
    if (resumeDeviceId === null || restored.current) {
      return;
    }
    if (takeBack.current === null) {
      takeBack.current = isHandoffToken(resumeToken)
        ? takeMockup(resumeToken, resumeDeviceId)
        : Promise.resolve(null);
    }
    const reading = takeBack.current;
    // Registered with the pictures being opened before the read finishes,
    // so a picture chosen meanwhile wins. Overtaken, it changes nothing: the
    // newer picture, or the next run of this effect, decides.
    const resume = async () => {
      const result = await restorePicture(
        opening,
        () => reading,
        async (handoff, isLatest) =>
          (await chooseRef.current(handoff.blob, handoff.name, {
            crop: handoff.crop,
            follow: false,
            isLatest,
          })) === "shown"
      );
      if (result !== "superseded") {
        restored.current = true;
      }
      setRestoring((current) =>
        nextRestoring(current, { from: "restoration", result })
      );
    };
    resume().catch(() =>
      setRestoring((current) =>
        nextRestoring(current, { from: "restoration", result: "missing" })
      )
    );
  }, [opening, resumeDeviceId, resumeToken, takeBack]);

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
        chooseFileRef.current(image);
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
    signingUp.cancel();
    showDevice(id);
    setState((current) => ({ ...current, error: null, notice: null }));
  };

  const allMockups = () => {
    signingUp.cancel();
    setAsked(false);
    moveFocus.current = true;
    showDevice(null);
    setState((current) => ({ ...current, error: null, notice: null }));
  };

  // Back to the prompt on the same mockup
  const another = () => {
    opening.cancel();
    signingUp.cancel();
    setAsked(false);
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

  // The picture to hand on: the one showing. The dialog waits for one
  // being restored, so there's none only when the viewer goes on without.
  const pictureToHandOn = (): Omit<MockupHandoff, "createdAt"> | null => {
    const { photo } = state;
    return device && photo
      ? { blob: photo.file, crop, deviceId: device.id, name: photo.name }
      : null;
  };

  // What the dialog has to hand on. It opens without a picture only back
  // from signing up: while the stashed one is taken back, once it's gone,
  // or when one chosen meanwhile won't open.
  const handoffPicture = (): HandoffPicture => {
    if (state.photo) {
      return "ready";
    }
    if (restoring === "waiting") {
      return "waiting";
    }
    return restoring === "failed" ? "unreadable" : "lost";
  };

  // Bumped when the dialog closes, so only the latest choice navigates
  const leaving = useRef(0);

  // Opens or closes the dialog on its own state, dropping ?use= (done with
  // once the dialog has shown): closed, it stays closed, and left open as
  // the page goes, Back from the editor doesn't reopen it over a stash
  // that's been taken
  const keepDialog = (open: boolean) => {
    if (!open) {
      // A destination still on its way (a new design being made) no longer
      // takes the viewer anywhere
      leaving.current += 1;
    }
    setAsked(open);
    if (resumeUse && device) {
      showDevice(device.id);
    }
  };

  const refuseTooLarge = () => {
    keepDialog(false);
    setState((current) => ({ ...current, notice: TOO_LARGE_MESSAGE }));
  };

  // From the dialog, when the picture didn't come back: closes it and
  // opens the file picker, for "Use in a design" again once it shows
  const choosePictureAgain = () => {
    keepDialog(false);
    dropZone.current?.choose();
  };

  // The token of the handoff being made (lib/mockups/handoff.ts): one per
  // "Use in a design", kept through retries so a retried "New design" opens
  // the design the first try made (createMockupDesign). Back from the
  // editor starts a new one.
  const handoffToken = useRef<string | null>(null);
  useEffect(() => {
    const reset = (event: PageTransitionEvent) => {
      if (event.persisted) {
        handoffToken.current = null;
      }
    };
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);

  // Keeps the picture for the page `token` goes to, or without one (one
  // that didn't come back, which the dialog said, or `withPicture: false`,
  // the viewer going on without one the browser wouldn't keep) just the
  // device, for an empty mockup: the editor changes a design only for a
  // stash, never for a link alone. A picture the editor couldn't take
  // stays here (one pasted while the dialog was open), and so does one the
  // browser wouldn't keep ("unkept"); the caller says which, with a note.
  // Without IndexedDB a device alone isn't stashed, and a new design
  // keeps the empty mockup it was made with while one of the viewer's gets
  // none.
  const stash = (
    token: string,
    deviceId: string,
    withPicture: boolean
  ): Promise<Stashed> =>
    stashPicture(
      token,
      deviceId,
      withPicture ? pictureToHandOn() : null,
      stashMockup
    );

  // Stashes the picture and goes to the design, `null` for a new one made
  // for it, unless the dialog closes first (goToDesign). A design that
  // can't be made rejects, so the dialog lets the viewer try again.
  const leave = async (
    designId: string | null,
    withPicture: boolean
  ): Promise<Choosing> => {
    if (!device) {
      return "left";
    }
    const shown = device;
    leaving.current += 1;
    const choice = leaving.current;
    const token = handoffToken.current ?? newHandoffToken();
    handoffToken.current = token;
    const left = await goToDesign({
      create: () => createMockupDesign({ deviceId: shown.id, handoff: token }),
      destination: designId,
      go: (destination) => {
        if (resumeUse) {
          keepDialog(true);
        }
        window.location.assign(mockupDesignPath(destination, shown.id, token));
      },
      isCurrent: () => choice === leaving.current,
      stash: () => stash(token, shown.id, withPicture),
    });
    if (left === "too-large") {
      refuseTooLarge();
    }
    return left === "unkept" ? "unkept" : "left";
  };

  // Guests sign up first and come back to the dialog with their picture,
  // under a token of its own. One the browser wouldn't keep stays here,
  // with a note and the way to sign up without it. A later choice made
  // while it's stashed drops it (signingUp).
  const signUpFirst = async (shown: DeviceMockup) => {
    const token = newHandoffToken();
    const left = await goToSignUp({
      go: () =>
        window.location.assign(
          signUpUrl(mockupPagePath(shown.id, { handoff: token, use: true }))
        ),
      isCurrent: signingUp.start(),
      stash: () => stash(token, shown.id, true),
    });
    if (left === "too-large") {
      refuseTooLarge();
    } else if (left === "unkept") {
      setState((current) => ({ ...current, notice: UNKEPT_MESSAGE }));
    }
  };

  // A guest (or a picker left open when the session turns out to have no
  // user) goes to sign-up once the session says so, and once the picture
  // taken back after signing up shows (or is gone); until then the button
  // waits (pickerStep)
  const startSignUp = useRef<(() => void) | null>(null);
  useEffect(() => {
    startSignUp.current = () => {
      keepDialog(false);
      if (device) {
        signUpFirst(device).catch(() => null);
      }
    };
  });
  useEffect(() => {
    if (step === "signing-up") {
      startSignUp.current?.();
    }
  }, [step]);

  const openUseInDesign = () => {
    if (state.photo && !fitsInDesign(state.photo.file)) {
      refuseTooLarge();
      return;
    }
    if (!asked) {
      handoffToken.current = null;
    }
    // Trying again after the browser wouldn't keep the picture
    setState((current) =>
      current.notice === UNKEPT_MESSAGE ? { ...current, notice: null } : current
    );
    setAsked(true);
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
        aria-busy={step === "waiting"}
        onClick={openUseInDesign}
      >
        {step === "waiting" ? (
          <Spinner aria-hidden data-icon="inline-start" />
        ) : (
          <RiArtboard2Line data-icon="inline-start" />
        )}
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
      {state.notice === UNKEPT_MESSAGE ? (
        <Button
          variant="outline"
          className="col-span-2 w-full lg:col-span-1"
          onClick={() => signUpWithout(device)}
        >
          Sign up without the picture
        </Button>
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
        open={step === "choosing"}
        picture={handoffPicture()}
        onOpenChange={keepDialog}
        onChoose={leave}
        onChoosePicture={choosePictureAgain}
      />
    </div>
  );
};
