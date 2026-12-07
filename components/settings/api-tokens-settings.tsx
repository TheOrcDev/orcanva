"use client";

import { RiCheckLine, RiFileCopyLine, RiKey2Line } from "@remixicon/react";
import { useId, useState, useTransition } from "react";
import type { FormEvent } from "react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { toast } from "@/components/ui/toast";
import {
  createPersonalApiToken,
  revokePersonalApiToken,
} from "@/lib/actions/api-tokens";
import { MAX_API_TOKEN_NAME } from "@/lib/auth/api-token";
import { formatRelativeTime } from "@/lib/format";

export interface ApiTokenListItem {
  id: string;
  name: string;
  prefix: string;
  createdAt: Date;
  lastUsedAt: Date | null;
}

const CopyToken = ({ token }: { token: string }) => {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(token);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.add({ title: "Couldn't copy the token", type: "error" });
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <Input value={token} readOnly />
      <Button type="button" variant="outline" size="sm" onClick={copy}>
        {copied ? (
          <RiCheckLine data-icon="inline-start" />
        ) : (
          <RiFileCopyLine data-icon="inline-start" />
        )}
        {copied ? "Copied" : "Copy token"}
      </Button>
    </div>
  );
};

const CreateTokenCard = ({
  onCreated,
}: {
  onCreated: (token: string) => void;
}) => {
  const id = useId();
  const [name, setName] = useState("");
  const [isPending, startTransition] = useTransition();
  const trimmed = name.trim();

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!trimmed) {
      return;
    }
    startTransition(async () => {
      try {
        const created = await createPersonalApiToken(trimmed);
        setName("");
        onCreated(created.token);
        toast.add({ title: "Token created", type: "success" });
      } catch (error) {
        toast.add({
          title:
            error instanceof Error
              ? error.message
              : "Couldn't create the token",
          type: "error",
        });
      }
    });
  };

  return (
    <Card>
      <form onSubmit={handleSubmit} className="contents">
        <CardHeader>
          <CardTitle>New token</CardTitle>
          <CardDescription>
            The plaintext is shown once. Store it somewhere safe; Orcanva only
            keeps a hash.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
              <Input
                id={`${id}-name`}
                name="name"
                maxLength={MAX_API_TOKEN_NAME}
                required
                value={name}
                placeholder="Claude Code"
                onChange={(event) => setName(event.currentTarget.value)}
              />
              <FieldDescription>
                A label for this token, so you know which agent it belongs to.
              </FieldDescription>
            </Field>
          </FieldGroup>
        </CardContent>
        <CardFooter className="justify-end">
          <Button type="submit" disabled={isPending || !trimmed}>
            {isPending ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <RiKey2Line data-icon="inline-start" />
            )}
            Create token
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
};

const TokenRow = ({ token }: { token: ApiTokenListItem }) => {
  const [isPending, startTransition] = useTransition();

  const revoke = () => {
    startTransition(async () => {
      try {
        await revokePersonalApiToken(token.id);
        toast.add({ title: "Token revoked", type: "success" });
      } catch {
        toast.add({ title: "Couldn't revoke the token", type: "error" });
      }
    });
  };

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 border-b py-3 last:border-b-0">
      <div className="min-w-0">
        <p className="truncate font-medium">{token.name}</p>
        <p className="text-muted-foreground font-mono text-xs">
          {token.prefix}…
        </p>
        <p className="text-muted-foreground text-xs">
          {token.lastUsedAt
            ? `Last used ${formatRelativeTime(new Date(token.lastUsedAt))}`
            : "Never used"}
        </p>
      </div>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={isPending}
        onClick={revoke}
      >
        {isPending ? <Spinner data-icon="inline-start" /> : null}
        Revoke
      </Button>
    </li>
  );
};

export const ApiTokensSettings = ({
  tokens,
}: {
  tokens: ApiTokenListItem[];
}) => {
  const [plaintext, setPlaintext] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-6">
      {plaintext ? (
        <Card>
          <CardHeader>
            <CardTitle>Copy your token now</CardTitle>
            <CardDescription>
              This is the only time the full token is shown. Use it as{" "}
              <code>Authorization: Bearer</code> for the hosted MCP server.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <CopyToken token={plaintext} />
          </CardContent>
        </Card>
      ) : null}
      <CreateTokenCard onCreated={setPlaintext} />
      <Card>
        <CardHeader>
          <CardTitle>Your tokens</CardTitle>
          <CardDescription>
            Name, prefix and last used. Revoking stops that token immediately.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {tokens.length === 0 ? (
            <p className="text-muted-foreground text-sm">No tokens yet.</p>
          ) : (
            <ul>
              {tokens.map((token) => (
                <TokenRow key={token.id} token={token} />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
};
