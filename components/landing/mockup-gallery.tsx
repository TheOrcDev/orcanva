import Image from "next/image";

import { DEVICES } from "@/lib/mockups/catalog";
import type { DeviceKind, DeviceMockup } from "@/lib/mockups/catalog";

// preview.webp's long side, in pixels (scripts/build-device-mockups.ts)
const PREVIEW_SIDE = 640;

const GROUPS: readonly { kind: DeviceKind; title: string }[] = [
  { kind: "phone", title: "Phones" },
  { kind: "laptop", title: "Laptops" },
];

// The preview's pixel size, which keeps its place while it loads. It's
// already small, so it's served as is.
export const previewSize = ({ size }: DeviceMockup) => {
  const scale = PREVIEW_SIDE / Math.max(size.width, size.height);
  return {
    height: Math.round(size.height * scale),
    width: Math.round(size.width * scale),
  };
};

// Every mockup with its sample screen, phones then laptops, each a button
// that opens it. Groups with nothing built yet are left out.
export const MockupGallery = ({
  onSelect,
}: {
  onSelect: (device: DeviceMockup) => void;
}) => (
  <div className="flex flex-col gap-10">
    {GROUPS.map(({ kind, title }) => {
      const devices = DEVICES.filter((device) => device.kind === kind);
      if (devices.length === 0) {
        return null;
      }
      return (
        <section
          key={kind}
          aria-labelledby={`mockups-${kind}`}
          className="flex flex-col gap-4"
        >
          <h2
            id={`mockups-${kind}`}
            className="text-muted-foreground text-sm font-medium"
          >
            {title}
          </h2>
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {devices.map((device) => (
              <li key={device.id}>
                <button
                  type="button"
                  onClick={() => onSelect(device)}
                  className="group bg-card ring-foreground/10 hover:ring-foreground/25 focus-visible:outline-ring flex w-full flex-col gap-3 rounded-3xl p-3 text-left shadow-sm ring-1 transition-shadow hover:shadow-lg focus-visible:outline-2 focus-visible:outline-offset-2"
                >
                  <span className="flex aspect-square items-center justify-center overflow-hidden rounded-2xl">
                    <Image
                      src={device.preview}
                      alt=""
                      unoptimized
                      {...previewSize(device)}
                      className="size-full object-contain transition-transform duration-200 group-hover:scale-[1.03]"
                    />
                  </span>
                  <span className="px-1 pb-1 text-sm font-medium">
                    {device.label}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      );
    })}
  </div>
);
