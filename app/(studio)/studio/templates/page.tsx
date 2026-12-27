import { RiLayoutMasonryLine, RiLockLine, RiUserLine } from "@remixicon/react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";

import { DesignGrid, toDesignCards } from "@/components/gallery/design-grid";
import { PageBody, PageHeader } from "@/components/studio/page-header";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { signInUrl } from "@/lib/auth/redirect";
import { getViewer } from "@/lib/auth/server";
import { listOwnTemplates } from "@/lib/db/queries/designs";
import { MY_TEMPLATES_PATH, PRIVATE_DESIGNS_PATH } from "@/lib/routes";

export const metadata: Metadata = { title: "My templates" };

// The sidebar only links here for accounts; a guest can still have the URL
const SignInForTemplates = () => (
  <Empty>
    <EmptyHeader>
      <EmptyMedia variant="icon">
        <RiLayoutMasonryLine />
      </EmptyMedia>
      <EmptyTitle>Your templates need an account</EmptyTitle>
      <EmptyDescription>
        Sign in to keep designs of your own to start new ones from.
      </EmptyDescription>
    </EmptyHeader>
    <EmptyContent>
      <Button render={<Link href={signInUrl(MY_TEMPLATES_PATH)} />}>
        <RiUserLine data-icon="inline-start" />
        Sign in
      </Button>
    </EmptyContent>
  </Empty>
);

const NoTemplates = () => (
  <Empty>
    <EmptyHeader>
      <EmptyMedia variant="icon">
        <RiLayoutMasonryLine />
      </EmptyMedia>
      <EmptyTitle>No templates yet</EmptyTitle>
      <EmptyDescription>
        Choose Add to My templates in the menu of any design of yours. It shows
        up here, ready to start new designs from.
      </EmptyDescription>
    </EmptyHeader>
    <EmptyContent>
      <Button variant="outline" render={<Link href={PRIVATE_DESIGNS_PATH} />}>
        <RiLockLine data-icon="inline-start" />
        Your private designs
      </Button>
    </EmptyContent>
  </Empty>
);

const MyTemplatesPage = async () => {
  // Always read fresh from Neon; this page must never be prerendered
  await connection();
  const viewer = await getViewer();
  const designs = viewer ? await listOwnTemplates(viewer.id) : [];
  const cards = toDesignCards(designs, viewer?.id ?? null);

  return (
    <>
      <PageHeader title="My templates" />
      <PageBody>
        <p className="text-muted-foreground text-sm">
          Pick one to start a new private design from it. The template stays as
          it is; to change it, choose Edit template in its menu.
        </p>
        {viewer ? null : <SignInForTemplates />}
        {viewer && cards.length === 0 ? <NoTemplates /> : null}
        {cards.length > 0 ? <DesignGrid cards={cards} signedIn /> : null}
      </PageBody>
    </>
  );
};

export default MyTemplatesPage;
