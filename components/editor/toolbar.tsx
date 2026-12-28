"use client";

import {
  RiArrowGoBackLine,
  RiArrowGoForwardLine,
  RiArrowLeftLine,
  RiChat3Line,
  RiEyeLine,
  RiFullscreenLine,
  RiHistoryLine,
  RiLayoutMasonryLine,
  RiMore2Line,
  RiZoomInLine,
  RiZoomOutLine,
} from "@remixicon/react";
import type { RemixiconComponentType } from "@remixicon/react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import type { ReactNode } from "react";

import { LiveStatus } from "@/components/editor/collab/live-status";
import { PresenceAvatars } from "@/components/editor/collab/presence-avatars";
import { DesignNameInput } from "@/components/editor/design-name-input";
import {
  useEditor,
  useEditorStoreApi,
} from "@/components/editor/editor-store-context";
import { HistorySheet } from "@/components/editor/history/history-sheet";
import { SAVE_LABELS, SaveStatus } from "@/components/editor/save-status";
import { SharePopover } from "@/components/editor/share-popover";
import { useYouTubePreview } from "@/components/editor/youtube-preview-context";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { Toggle } from "@/components/ui/toggle";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { canManageHistory } from "@/lib/auth/access";
import { canRedo, canUndo } from "@/lib/editor/history";
import { STUDIO_PATH } from "@/lib/routes";

const ZOOM_STEP = 1.25;
const ZOOM_PRESETS = [0.25, 0.5, 1, 2];

const ToolbarButton = ({
  label,
  icon: Icon,
  onClick,
  disabled,
  size = "icon",
}: {
  label: string;
  icon: RemixiconComponentType;
  onClick: () => void;
  disabled?: boolean;
  // Bigger on phones, for a finger
  size?: "icon" | "icon-lg";
}) => (
  <Tooltip>
    <TooltipTrigger
      render={
        <Button
          variant="ghost"
          size={size}
          aria-label={label}
          disabled={disabled}
          onClick={onClick}
        />
      }
    >
      <Icon />
    </TooltipTrigger>
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>
);

const ZoomControls = () => {
  const store = useEditorStoreApi();
  const zoom = useEditor((state) => state.zoom);
  const { setZoom, zoomToFit } = store.getState();

  return (
    <div className="flex items-center">
      <ToolbarButton
        label="Zoom out (⌘−)"
        icon={RiZoomOutLine}
        onClick={() => setZoom(store.getState().zoom / ZOOM_STEP)}
      />
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="ghost" size="sm" className="w-16" />}
        >
          <span className="tabular-nums">{Math.round(zoom * 100)}%</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="center">
          <DropdownMenuGroup>
            <DropdownMenuItem onClick={zoomToFit}>
              Fit to screen
              <DropdownMenuShortcut>⌘0</DropdownMenuShortcut>
            </DropdownMenuItem>
            {ZOOM_PRESETS.map((preset) => (
              <DropdownMenuItem key={preset} onClick={() => setZoom(preset)}>
                {preset * 100}%
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <ToolbarButton
        label="Zoom in (⌘+)"
        icon={RiZoomInLine}
        onClick={() => setZoom(store.getState().zoom * ZOOM_STEP)}
      />
    </div>
  );
};

// Comment mode (C): clicks on the page place a comment's pin
const CommentModeToggle = () => {
  const store = useEditorStoreApi();
  const commentMode = useEditor((state) => state.commentMode);

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Toggle
            aria-label="Comment (C)"
            pressed={commentMode}
            onPressedChange={(pressed) =>
              store.getState().setCommentMode(pressed)
            }
          />
        }
      >
        <RiChat3Line />
      </TooltipTrigger>
      <TooltipContent>Comment (C)</TooltipContent>
    </Tooltip>
  );
};

// What the desktop toolbar shows that a phone's has no room for: zoom,
// comment mode, version history, the thumbnail preview, and whether the
// design is saved
const MoreMenu = () => {
  const store = useEditorStoreApi();
  const zoom = useEditor((state) => state.zoom);
  const commentMode = useEditor((state) => state.commentMode);
  const role = useEditor((state) => state.role);
  const saveStatus = useEditor((state) => state.saveStatus);
  const { setDialogOpen } = useYouTubePreview();
  const { setZoom, zoomToFit } = store.getState();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon-lg" aria-label="More" />}
      >
        <RiMore2Line />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel>{SAVE_LABELS[saveStatus]}</DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>Zoom {Math.round(zoom * 100)}%</DropdownMenuLabel>
          <DropdownMenuItem onClick={zoomToFit}>
            <RiFullscreenLine />
            Fit to screen
          </DropdownMenuItem>
          <DropdownMenuItem
            closeOnClick={false}
            onClick={() => setZoom(store.getState().zoom * ZOOM_STEP)}
          >
            <RiZoomInLine />
            Zoom in
          </DropdownMenuItem>
          <DropdownMenuItem
            closeOnClick={false}
            onClick={() => setZoom(store.getState().zoom / ZOOM_STEP)}
          >
            <RiZoomOutLine />
            Zoom out
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuCheckboxItem
            checked={commentMode}
            onCheckedChange={(checked) =>
              store.getState().setCommentMode(checked)
            }
          >
            <RiChat3Line />
            Comment mode
          </DropdownMenuCheckboxItem>
          {canManageHistory(role) ? (
            <DropdownMenuItem
              onClick={() => {
                // Ending a text edit commits it, so a version saved next
                // holds it
                store.getState().setEditingText(null);
                store.getState().setHistoryOpen(true);
              }}
            >
              <RiHistoryLine />
              Version history
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem
            onClick={() => {
              // Ending a text edit commits it, so the preview shows the words
              store.getState().setEditingText(null);
              setDialogOpen(true);
            }}
          >
            <RiEyeLine />
            Preview as a thumbnail
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

// Compact (phones): back, the name, undo and redo, `actions` (share and
// download), and a menu with the rest. Presence and live status are left
// out; the page still syncs.
export const EditorToolbar = ({
  flush,
  actions,
  compact = false,
}: {
  flush: () => Promise<void>;
  actions?: ReactNode;
  compact?: boolean;
}) => {
  const router = useRouter();
  const store = useEditorStoreApi();
  // Undo waits while a version preview hides the canvas, and while the
  // magic eraser steps through its own strokes
  const undoable = useEditor(
    (state) =>
      canUndo(state.history) &&
      state.previewVersionId === null &&
      state.eraseTargetId === null
  );
  const redoable = useEditor(
    (state) =>
      canRedo(state.history) &&
      state.previewVersionId === null &&
      state.eraseTargetId === null
  );
  const isTemplate = useEditor((state) => state.isTemplate);
  const [isLeaving, startLeaving] = useTransition();

  const leave = () => {
    startLeaving(async () => {
      await flush();
      router.push(STUDIO_PATH);
    });
  };

  if (compact) {
    return (
      <header className="bg-background relative flex h-14 shrink-0 items-center gap-0.5 border-b px-1.5">
        <Button
          variant="ghost"
          size="icon-lg"
          aria-label="Back to studio"
          disabled={isLeaving}
          onClick={leave}
        >
          {isLeaving ? <Spinner /> : <RiArrowLeftLine />}
        </Button>
        <DesignNameInput className="mr-1 w-auto min-w-0 flex-1" />
        <ToolbarButton
          label="Undo"
          icon={RiArrowGoBackLine}
          size="icon-lg"
          disabled={!undoable}
          onClick={() => store.getState().undo()}
        />
        <ToolbarButton
          label="Redo"
          icon={RiArrowGoForwardLine}
          size="icon-lg"
          disabled={!redoable}
          onClick={() => store.getState().redo()}
        />
        <HistorySheet showTrigger={false} />
        <SaveStatus compact onRetry={flush} />
        <SharePopover compact />
        {actions}
        <MoreMenu />
        {/* Hangs below the bar, over the canvas: the bar has no room for it */}
        {isTemplate ? (
          <span className="pointer-events-none absolute top-full left-2 z-10 mt-2">
            <Badge variant="secondary">
              <RiLayoutMasonryLine />
              Template
            </Badge>
          </span>
        ) : null}
      </header>
    );
  }

  return (
    <header className="bg-background flex h-14 shrink-0 items-center gap-2 border-b px-3">
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size="icon"
              aria-label="Back to studio"
              disabled={isLeaving}
              onClick={leave}
            />
          }
        >
          {isLeaving ? <Spinner /> : <RiArrowLeftLine />}
        </TooltipTrigger>
        <TooltipContent>Back to studio</TooltipContent>
      </Tooltip>
      <DesignNameInput />
      {/* Edits here change the template, not a design made from it */}
      {isTemplate ? <Badge variant="secondary">Template</Badge> : null}
      <Separator orientation="vertical" className="mx-1 h-6" />
      <ToolbarButton
        label="Undo (⌘Z)"
        icon={RiArrowGoBackLine}
        disabled={!undoable}
        onClick={() => store.getState().undo()}
      />
      <ToolbarButton
        label="Redo (⇧⌘Z)"
        icon={RiArrowGoForwardLine}
        disabled={!redoable}
        onClick={() => store.getState().redo()}
      />
      <HistorySheet />
      <CommentModeToggle />
      <div className="flex-1" />
      <PresenceAvatars />
      <LiveStatus />
      <SaveStatus onRetry={flush} />
      <ZoomControls />
      <SharePopover />
      {actions}
    </header>
  );
};
