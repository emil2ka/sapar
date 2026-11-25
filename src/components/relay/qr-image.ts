/** QR frames → SVG paths. The library is loaded only when a code is shown. */

/** Modules of the code with the quiet zone, and one path with every dark module. */
export type QrImage = { size: number; path: string };

type Matrix = { size: number; data: ArrayLike<number> };

/** White margin required around a code, in modules. */
const QUIET = 4;

export async function renderFrames(frames: readonly string[]): Promise<QrImage[]> {
  const { create } = await import("qrcode");
  const codes = frames.map((frame) => create(frame, { errorCorrectionLevel: "M" }));
  // The last frame is shorter; one size for all keeps the picture from jumping in front of the camera.
  const version = Math.max(...codes.map((code) => code.version));
  return frames.map((frame, i) => {
    const code = codes[i].version === version ? codes[i] : create(frame, { errorCorrectionLevel: "M", version });
    return toImage(code.modules);
  });
}

export function toImage({ size, data }: Matrix): QrImage {
  let path = "";
  for (let y = 0; y < size; y += 1) {
    let x = 0;
    while (x < size) {
      if (!data[y * size + x]) {
        x += 1;
        continue;
      }
      let end = x;
      while (end < size && data[y * size + end]) end += 1;
      path += `M${x + QUIET} ${y + QUIET}h${end - x}v1h${x - end}z`;
      x = end;
    }
  }
  return { size: size + QUIET * 2, path };
}
