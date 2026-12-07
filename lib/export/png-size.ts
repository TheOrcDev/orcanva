// PNG IHDR: 8-byte signature, then a chunk (4 length + 4 "IHDR" + 8 size)
export const pngSize = (
  bytes: Uint8Array
): { width: number; height: number } => {
  if (bytes.byteLength < 24) {
    throw new Error("Not a PNG");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(12) !== 0x49_48_44_52) {
    throw new Error("Not a PNG");
  }
  return { height: view.getUint32(20), width: view.getUint32(16) };
};
