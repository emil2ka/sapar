import jsQR from "jsqr";
import { create } from "qrcode";
import { describe, expect, it } from "vitest";
import { renderFrames, toImage, type QrImage } from "@/components/relay/qr-image";
import { signOwn } from "@/components/relay/device-key";
import { signedRelay as codec } from "@/components/relay/signed-relay";
import { createDeviceKeyPair } from "@/domain/relay";
import type { TravelEvent } from "@/domain/types";

const drafts = Array.from(
  { length: 9 },
  (_, i): TravelEvent => ({
    id: `0b8a5f7e-6f0d-4f7e-9c55-0f6f3c1a2b3${i}:0`,
    poiId: ["charyn", "kolsai-1", "medeu"][i % 3],
    type: i % 2 === 0 ? "parking" : "toilet",
    severity: "warning",
    status: "unverified",
    confidence: 0.4,
    observedAt: `2026-11-26T06:0${i}:00Z`,
    expiresAt: "2026-11-26T08:00:00Z",
    source: "community",
    description: `Парковка забита, ждали ${30 + i * 7} минут. Орын жоқ, дәретхана жабық №${i}`,
  }),
);
// Hops are not signed: a relay counts them on the way.
const events = (await signOwn(drafts, await createDeviceKeyPair())).map((one, i) => ({ ...one, hops: i % 3 }));

/** Draws the SVG path the way a browser would, `scale` pixels per module, black on white. */
function draw({ size, path }: QrImage, scale: number): { data: Uint8ClampedArray; side: number } {
  const side = size * scale;
  const data = new Uint8ClampedArray(side * side * 4).fill(255);
  for (const [, x, y, width] of path.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
    for (let py = Number(y) * scale; py < (Number(y) + 1) * scale; py += 1) {
      for (let px = Number(x) * scale; px < (Number(x) + Number(width)) * scale; px += 1) {
        data.fill(0, (py * side + px) * 4, (py * side + px) * 4 + 3);
      }
    }
  }
  return { data, side };
}

describe("QR pictures", () => {
  it("events survive encode → picture → jsQR → decode", async () => {
    const frames = await codec.encodeRelay(events);
    expect(frames.length).toBeGreaterThan(1);
    const images = await renderFrames(frames);
    const decoder = codec.createRelayDecoder();
    for (const image of images) {
      const { data, side } = draw(image, 4);
      const text = jsQR(data, side, side, { inversionAttempts: "dontInvert" })?.data;
      expect(text).toBeDefined();
      decoder.push(text ?? "");
    }
    const back = await decoder.result();
    expect(back).toEqual([...events].sort((a, b) => (a.event.id < b.event.id ? -1 : 1)));
  });

  it("all pictures of one transfer have the same size", async () => {
    const images = await renderFrames(await codec.encodeRelay(events));
    expect(new Set(images.map((image) => image.size)).size).toBe(1);
  });

  it("a full frame is at most 65 modules, plus the quiet zone", async () => {
    const [longest] = [...(await codec.encodeRelay(events))].sort((a, b) => b.length - a.length);
    expect(longest.length).toBeLessThanOrEqual(271);
    expect((await renderFrames(["A".repeat(271)]))[0].size).toBeLessThanOrEqual(65 + 8);
  });

  it("the path has exactly the dark modules", () => {
    const { modules } = create("SAPAR", { errorCorrectionLevel: "M" });
    const { path, size } = toImage(modules);
    expect(size).toBe(modules.size + 8);
    const dark = [...path.matchAll(/h(\d+)v1/g)].reduce((sum, [, width]) => sum + Number(width), 0);
    expect(dark).toBe([...modules.data].filter(Boolean).length);
  });
});
