import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { z } from "zod";

import { EditorLoader } from "@/components/editor/editor-loader";
import { roleFor } from "@/lib/auth/access";
import { isAdmin } from "@/lib/auth/admin";
import { getViewer } from "@/lib/auth/server";
import { COMMENT_PARAM } from "@/lib/comments/link";
import { threadIdOf } from "@/lib/comments/threads";
import { listDesignAssets, listLibrary } from "@/lib/db/queries/assets";
import { getBrandKit } from "@/lib/db/queries/brand-kit";
import { listDesignComments } from "@/lib/db/queries/comments";
import {
  getDesign,
  getDesignContent,
  getDesignRole,
  isDesignId,
  isDesignSharedWith,
} from "@/lib/db/queries/designs";
import { getLiveConfig } from "@/lib/realtime/server";

// The editor zooms the page itself (pinch on the canvas): on a phone the
// browser mustn't zoom the whole editor too, as Safari does when a small
// input takes focus
export const viewport: Viewport = {
  initialScale: 1,
  maximumScale: 1,
  width: "device-width",
};

const commentId = z.uuid();

// ?comment=<id> from a mention email: only ever a comment's id, which opens
// its thread (a reply's opens the reply's thread)
const linkedThread = (
  comments: Parameters<typeof threadIdOf>[0],
  param: string | string[] | undefined
): string | null =>
  commentId.safeParse(param).success && typeof param === "string"
    ? threadIdOf(comments, param)
    : null;

const loadDesign = async (id: string, commentParam?: string | string[]) => {
  await connection();
  // Everything loads alongside the access check (sealing is local crypto),
  // but only leaves the server once the check has passed
  const viewerLoad = getViewer();
  const [
    viewer,
    content,
    live,
    designAssets,
    library,
    isShared,
    brandKit,
    comments,
    admin,
  ] = await Promise.all([
    viewerLoad,
    getDesignContent(id),
    getLiveConfig(id),
    listDesignAssets(id),
    viewerLoad.then((found) => (found ? listLibrary(found.id) : [])),
    viewerLoad.then((found) => isDesignSharedWith(id, found?.id ?? null)),
    viewerLoad.then((found) => (found ? getBrandKit(found.id) : null)),
    isDesignId(id) ? listDesignComments(id) : [],
    viewerLoad.then((found) => isAdmin(found?.id ?? null)),
  ]);
  const role = content
    ? roleFor(content.row, viewer?.id ?? null, isShared)
    : null;
  if (!(content && role)) {
    notFound();
  }
  const [firstPage] = content.pages;
  if (!firstPage) {
    notFound();
  }
  // The viewer's library first, then what the design shows from others
  const libraryIds = new Set(library.map((asset) => asset.id));
  return {
    assets: [
      ...library,
      ...designAssets.filter((asset) => !libraryIds.has(asset.id)),
    ],
    brandKit,
    comments,
    designId: content.row.id,
    document: firstPage.document,
    hasThumbnail: content.row.thumbnailKey !== null,
    // Personal, so nobody else on the design is told
    isTemplate: role === "owner" && content.row.isTemplate,
    libraryIds: [...libraryIds],
    live,
    name: content.row.name,
    openThreadId: linkedThread(comments, commentParam),
    pages: content.pages,
    positions: firstPage.positions,
    restoreSeq: content.row.restoreSeq,
    role,
    viewer: viewer
      ? {
          id: viewer.id,
          image: viewer.image,
          isAdmin: admin,
          name: viewer.name,
        }
      : null,
    visibility: content.row.visibility,
  };
};

export const generateMetadata = async (
  props: PageProps<"/design/[id]">
): Promise<Metadata> => {
  const { id } = await props.params;
  const viewer = await getViewer();
  const [design, role] = await Promise.all([
    getDesign(id),
    getDesignRole(id, viewer?.id ?? null),
  ]);
  const visible = design && role;
  // The editor draws in the browser, so a crawler sees an empty page
  return {
    robots: { index: false },
    title: visible ? design.name : "Design not found",
  };
};

const DesignPage = async (props: PageProps<"/design/[id]">) => {
  const [{ id }, searchParams] = await Promise.all([
    props.params,
    props.searchParams,
  ]);
  const design = await loadDesign(id, searchParams[COMMENT_PARAM]);

  return <EditorLoader {...design} />;
};

export default DesignPage;
