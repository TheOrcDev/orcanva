import type { Metadata } from "next";

import { CardList } from "@/components/landing/card-list";
import { Container } from "@/components/landing/container";
import { DeviceMockupTool } from "@/components/landing/device-mockup-tool";
import { Faq } from "@/components/landing/faq";
import { PageIntro } from "@/components/landing/page-intro";
import { RelatedPages } from "@/components/landing/related-pages";
import { SiteFooter } from "@/components/landing/site-footer";
import { SiteNav } from "@/components/landing/site-nav";
import { JsonLd } from "@/components/seo/json-ld";
import { MOCKUPS_PATH } from "@/lib/routes";
import { pageStructuredData } from "@/lib/seo/structured-data";
import type { FaqEntry } from "@/lib/seo/structured-data";

const DESCRIPTION =
  "Put a screenshot on a phone or a laptop, free. It runs in your browser, so nothing is uploaded: no sign-up, no watermark.";

export const metadata: Metadata = {
  alternates: { canonical: MOCKUPS_PATH },
  description: DESCRIPTION,
  title: "Free device mockups, no sign-up",
};

const STEPS = [
  {
    body: "Phones and laptops, straight-on, at an angle, or in a hand. Each one shows a sample screen.",
    title: "Pick a mockup",
  },
  {
    body: "Choose a JPG, PNG, WebP or GIF, drop it on the box, or paste it. The picture fills the screen.",
    title: "Add a picture",
  },
  {
    body: "Drag to slide the picture. Scroll or pinch to zoom. Switch devices, or go back to all mockups, and the picture comes along.",
    title: "Frame it",
  },
  {
    body: "Save a PNG of the device with the picture on its screen, no watermark. Or use it in a design and keep editing it there.",
    title: "Download or use it",
  },
];

const FAQ: FaqEntry[] = [
  {
    answer:
      "Yes. Downloading needs no account, no credits, and leaves no watermark. Using a mockup in a design needs a free account.",
    question: "Is it really free?",
  },
  {
    answer:
      'Not to make the mockup: the browser reads the picture and draws it on the device, and nothing is sent to a server. Only "Use in a design" uploads it, into the design you choose.',
    question: "Is my image uploaded anywhere?",
  },
  {
    answer:
      "A PNG of the device at the device image's pixel size, with the picture on its screen.",
    question: "What do I get when I download?",
  },
  {
    answer:
      '"Use in a design" opens the mockup in the editor, in a new design sized to it or in one of yours. It stays a mockup there: reframe the picture, replace it, or switch to another device at any time, and add text and graphics around it.',
    question: "Can I keep editing the mockup?",
  },
  {
    answer:
      "A picture on a phone or a laptop screen, straight-on, at an angle, or in a hand. A GIF uses its first frame.",
    question: "What can I put on a device?",
  },
];

const STRUCTURED_DATA = pageStructuredData({
  application: {
    description: DESCRIPTION,
    features: [
      "Phone and laptop frames, straight-on and at an angle",
      "Drag and zoom to frame the picture in the screen",
      "PNG download, no upload, no sign-up, no watermark",
      "Use the mockup in a design and keep editing it",
    ],
    name: "Orcanva device mockups",
  },
  faq: FAQ,
  name: "Device mockups",
  path: MOCKUPS_PATH,
});

const DeviceMockupsPage = () => (
  <>
    <SiteNav />
    <main className="flex flex-col gap-20 pt-32 pb-20 md:gap-30 md:pt-36 md:pb-30">
      <Container className="flex flex-col gap-12">
        <PageIntro
          tag="Free · No sign-up · No watermark"
          title="See your picture on a phone or a laptop"
        >
          Pick a mockup and drop in a screenshot: it sits on the screen, even
          when the device is at an angle. It stays in your browser, the download
          has no watermark, and you can carry on in a design.
        </PageIntro>
        <DeviceMockupTool />
      </Container>
      <Container>
        <CardList heading="How it works" id="steps" items={STEPS} ordered />
      </Container>
      <Container>
        <Faq entries={FAQ} />
      </Container>
      <Container>
        <RelatedPages current={MOCKUPS_PATH} />
      </Container>
    </main>
    <SiteFooter />
    <JsonLd data={STRUCTURED_DATA} />
  </>
);

export default DeviceMockupsPage;
