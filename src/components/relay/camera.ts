/** Browser side of the scanner: the camera, the video picture and the QR reader. */
import type { Decode, Pixels } from "./scanner";

/** The picture is analysed at this size at most: enough for a 73×73 code, fast enough for a phone. */
const LOOK_SIZE = 640;

class CameraUnsupportedError extends Error {
  override readonly name = "CameraUnsupportedError";
}

export async function openBackCamera(): Promise<MediaStream> {
  // Absent on an old WebView and on a page without HTTPS.
  const devices = navigator.mediaDevices as MediaDevices | undefined;
  if (devices?.getUserMedia === undefined) throw new CameraUnsupportedError("no camera API");
  return devices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
  });
}

export async function loadQrDecoder(): Promise<Decode> {
  const { default: jsQR } = await import("jsqr");
  return ({ data, width, height }) => jsQR(data, width, height, { inversionAttempts: "dontInvert" })?.data ?? null;
}

export async function showStream(video: HTMLVideoElement | null, stream: MediaStream | null): Promise<void> {
  if (video === null) return;
  video.srcObject = stream;
  // Autoplay can be refused; the frame reader then waits, and the person sees a still picture.
  if (stream !== null) await video.play().catch(() => {});
}

/** Reads the middle square of the video, the same part the person sees on the screen. */
export function createFrameReader(getVideo: () => HTMLVideoElement | null): () => Pixels | null {
  let canvas: HTMLCanvasElement | null = null;
  return () => {
    const video = getVideo();
    if (video === null || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return null;
    const side = Math.min(video.videoWidth, video.videoHeight);
    if (side === 0) return null;
    const out = Math.min(side, LOOK_SIZE);
    canvas ??= document.createElement("canvas");
    if (canvas.width !== out) {
      canvas.width = out;
      canvas.height = out;
    }
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (context === null) return null;
    context.drawImage(video, (video.videoWidth - side) / 2, (video.videoHeight - side) / 2, side, side, 0, 0, out, out);
    return context.getImageData(0, 0, out, out);
  };
}
