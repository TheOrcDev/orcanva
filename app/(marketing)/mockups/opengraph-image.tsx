import { renderShareImage } from "@/lib/seo/share-image";

export {
  SHARE_IMAGE_SIZE as size,
  SHARE_IMAGE_TYPE as contentType,
} from "@/lib/seo/share-image";

export const alt = "Orcanva: Free device mockups.";

const OpengraphImage = () =>
  renderShareImage({
    subtitle: "On a phone or a laptop, in your browser. No sign-up.",
    title: "Free device mockups.",
  });

export default OpengraphImage;
