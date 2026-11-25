import { buildTerrain, type ReadPixels, type TerrainJob } from "./terrain-job";
import type { TerrainArrays } from "./heights";

export type TerrainReply =
  | { type: "progress"; done: number; total: number }
  | { type: "done"; terrain: TerrainArrays }
  | { type: "failed"; message: string };

// The DOM typings of the project describe a window; only this one method differs.
const post = (reply: TerrainReply, transfer: Transferable[] = []) =>
  (self as unknown as { postMessage: (message: TerrainReply, transfer: Transferable[]) => void }).postMessage(reply, transfer);

const readPixels: ReadPixels = async (url, width, height) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  // Elevations are stored as colours: nothing may adjust them on the way.
  const image = await createImageBitmap(await response.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
  const context = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true });
  if (context === null) throw new Error("no 2d context in the worker");
  context.drawImage(image, 0, 0, width, height);
  image.close();
  return context.getImageData(0, 0, width, height).data;
};

self.onmessage = async ({ data }: MessageEvent<TerrainJob>) => {
  try {
    const terrain = await buildTerrain(data, readPixels, (done, total) => post({ type: "progress", done, total }));
    post({ type: "done", terrain }, [
      ...terrain.heights.map((level) => level.buffer as ArrayBuffer),
      terrain.normals.buffer as ArrayBuffer,
      terrain.masks.buffer as ArrayBuffer,
      terrain.blockMin.buffer as ArrayBuffer,
      terrain.blockMax.buffer as ArrayBuffer,
    ]);
  } catch (error) {
    post({ type: "failed", message: error instanceof Error ? error.message : String(error) });
  }
};
