"use client";

import {
  RiDeleteBinLine,
  RiFileCopy2Line,
  RiGlobalLine,
  RiLockLine,
  RiMoreLine,
  RiPencilLine,
  RiUserLine,
} from "@remixicon/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import type { FormEvent } from "react";

import { CardOpenItems, CardOpener } from "@/components/gallery/card-opener";
import { CardPreview } from "@/components/gallery/card-preview";
import { MyTemplateItem } from "@/components/gallery/my-template-item";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import { useCreateDesign } from "@/hooks/use-create-design";
import {
  deleteDesign,
  duplicateDesign,
  renameDesign,
  setDesignVisibility,
} from "@/lib/actions/designs";
import { createDesignFromMyTemplate } from "@/lib/actions/templates";
import type { Visibility } from "@/lib/auth/access";
import { signInUrl } from "@/lib/auth/redirect";
import { STUDIO_PATH } from "@/lib/routes";

export interface DesignCardProps {
  id: string;
  name: string;
  sizeLabel: string;
  editedLabel: string;
  thumbnailUrl: string | null;
  // Its preview shows the first page; a badge says how many there are
  pageCount: number;
  visibility: Visibility;
  ownerName: string | null;
  // The viewer owns it: rename, delete, and change visibility
  canManage: boolean;
  // One of the viewer's own templates: the card starts a new design from
  // it, and changing the template itself is in its menu
  isTemplate: boolean;
  // The owner, or an admin on a public design (canDeleteDesign)
  canDelete: boolean;
  // Copies belong to an account, so guests are sent to sign in first
  signedIn: boolean;
}

const deleteNote = (canManage: boolean, isTemplate: boolean): string => {
  if (!canManage) {
    return "You're deleting it as an admin: it's gone for everyone, its owner too, with its preview and version history. Images uploaded to it stay.";
  }
  return isTemplate
    ? "This removes the template and its preview. Designs you started from it stay, and so do uploaded images."
    : "This removes the design and its preview. Uploaded images stay in your library.";
};

export const DesignCard = ({
  id,
  name,
  sizeLabel,
  editedLabel,
  thumbnailUrl,
  pageCount,
  visibility,
  ownerName,
  canManage,
  isTemplate,
  canDelete,
  signedIn,
}: DesignCardProps) => {
  const router = useRouter();
  const inputId = useId();
  const [renameOpen, setRenameOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [draftName, setDraftName] = useState(name);
  const [isPending, startTransition] = useTransition();
  const { create, isPending: isStarting } = useCreateDesign();
  const href = `/design/${id}`;
  const handleStart = isTemplate
    ? () =>
        create(() => createDesignFromMyTemplate({ templateId: id }), {
          description: "Check your connection and try again.",
          title: "Could not start from this template",
        })
    : undefined;

  const handleRename = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextName = draftName.trim();
    if (!nextName || nextName === name) {
      setRenameOpen(false);
      return;
    }
    startTransition(async () => {
      try {
        await renameDesign({ id, name: nextName });
        setRenameOpen(false);
      } catch {
        toast.add({ title: "Could not rename design", type: "error" });
      }
    });
  };

  const handleMakeCopy = () => {
    startTransition(async () => {
      try {
        const copy = await duplicateDesign(id);
        router.push(`/design/${copy.id}`);
      } catch {
        toast.add({ title: "Could not copy design", type: "error" });
      }
    });
  };

  const handleVisibility = () => {
    const next = visibility === "public" ? "private" : "public";
    startTransition(async () => {
      try {
        await setDesignVisibility({ id, visibility: next });
        toast.add({
          title:
            next === "public"
              ? `“${name}” is public: anyone can edit it`
              : `“${name}” is private`,
          type: "success",
        });
      } catch {
        toast.add({ title: "Could not change who can see it", type: "error" });
      }
    });
  };

  const handleDelete = () => {
    startTransition(async () => {
      try {
        await deleteDesign(id);
        setDeleteOpen(false);
        toast.add({ title: `Deleted “${name}”`, type: "success" });
      } catch {
        toast.add({ title: "Could not delete design", type: "error" });
      }
    });
  };

  return (
    <Card size="sm">
      <CardContent>
        <CardOpener
          href={href}
          onStart={handleStart}
          disabled={isStarting}
          className="bg-muted focus-visible:ring-ring relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-2xl outline-none focus-visible:ring-2"
          label={isTemplate ? `New design from ${name}` : `Open ${name}`}
        >
          <CardPreview
            isStarting={isStarting}
            isTemplate={isTemplate}
            name={name}
            pageCount={pageCount}
            thumbnailUrl={thumbnailUrl}
          />
        </CardOpener>
      </CardContent>
      <CardHeader>
        {/* Both shrink below their longest word, or the menu leaves the card */}
        <CardTitle className="min-w-0">
          <CardOpener
            href={href}
            onStart={handleStart}
            disabled={isStarting}
            className="focus-visible:ring-ring block max-w-full truncate rounded-sm outline-none focus-visible:ring-2"
            label={isTemplate ? `New design from ${name}` : undefined}
          >
            {name}
          </CardOpener>
        </CardTitle>
        <CardDescription className="wrap-anywhere">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {/* Among everyone's public designs, mark the viewer's own */}
            {canManage && visibility === "public" ? (
              <Badge variant="secondary">
                <RiUserLine />
                Yours
              </Badge>
            ) : null}
            <span>
              {sizeLabel} · Edited {editedLabel}
              {!canManage && ownerName ? ` · by ${ownerName}` : null}
            </span>
          </span>
        </CardDescription>
        <CardAction>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Actions for ${name}`}
                />
              }
            >
              <RiMoreLine />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-60">
              <DropdownMenuGroup>
                <CardOpenItems
                  disabled={isStarting}
                  href={href}
                  onStart={handleStart}
                />
                {/* New design from this is a template's copy */}
                {signedIn && !isTemplate ? (
                  <DropdownMenuItem
                    disabled={isPending}
                    onClick={handleMakeCopy}
                  >
                    <RiFileCopy2Line />
                    Make a copy
                  </DropdownMenuItem>
                ) : null}
                {signedIn ? null : (
                  <DropdownMenuItem
                    render={<Link href={signInUrl(STUDIO_PATH)} />}
                  >
                    <RiFileCopy2Line />
                    Sign in to make a copy
                  </DropdownMenuItem>
                )}
                {canManage ? (
                  <>
                    <DropdownMenuItem
                      onClick={() => {
                        setDraftName(name);
                        setRenameOpen(true);
                      }}
                    >
                      <RiPencilLine />
                      Rename
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={isPending}
                      onClick={handleVisibility}
                    >
                      {visibility === "public" ? (
                        <RiLockLine />
                      ) : (
                        <RiGlobalLine />
                      )}
                      {visibility === "public" ? "Make private" : "Make public"}
                    </DropdownMenuItem>
                    <MyTemplateItem
                      id={id}
                      isPending={isPending}
                      isTemplate={isTemplate}
                      name={name}
                      startTransition={startTransition}
                    />
                  </>
                ) : null}
              </DropdownMenuGroup>
              {canDelete ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuGroup>
                    <DropdownMenuItem
                      variant="destructive"
                      onClick={() => setDeleteOpen(true)}
                    >
                      <RiDeleteBinLine />
                      Delete
                    </DropdownMenuItem>
                  </DropdownMenuGroup>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </CardAction>
      </CardHeader>

      <Dialog open={renameOpen} onOpenChange={setRenameOpen}>
        <DialogContent>
          <form className="flex flex-col gap-6" onSubmit={handleRename}>
            <DialogHeader>
              <DialogTitle>Rename design</DialogTitle>
            </DialogHeader>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor={inputId}>Name</FieldLabel>
                <Input
                  id={inputId}
                  value={draftName}
                  maxLength={120}
                  onChange={(event) => setDraftName(event.target.value)}
                />
              </Field>
            </FieldGroup>
            <DialogFooter>
              <Button type="submit" disabled={isPending}>
                {isPending ? <Spinner data-icon="inline-start" /> : null}
                Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete “{name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteNote(canManage, isTemplate)}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={isPending}
              onClick={handleDelete}
            >
              {isPending ? <Spinner data-icon="inline-start" /> : null}
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
};
