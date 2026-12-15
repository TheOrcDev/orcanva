const EXTENSION = /\.[^.]+$/u;

// photo.jpg + phone-front → photo-phone-front.png. A bare extension becomes
// image.
export const mockupDownloadName = (
  fileName: string,
  deviceId: string
): string => {
  const stem = fileName.replace(EXTENSION, "") || "image";
  return `${stem}-${deviceId}.png`;
};
