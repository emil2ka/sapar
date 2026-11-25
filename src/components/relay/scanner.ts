/**
 * Life of the camera scanner, without React and without a real camera, so it is tested with fakes.
 * The camera is released on every way out: stop, an error, a hidden page, a page that was left while the
 * permission question was still open.
 */
export type ScannerState =
  | "idle"
  | "starting"
  | "scanning"
  /** The app was hidden. It does not turn the camera on again by itself. */
  | "paused"
  | "denied"
  | "no_camera"
  | "busy"
  /** No camera API: an old browser or a page without HTTPS. */
  | "unsupported"
  | "failed";

export type Pixels = { data: Uint8ClampedArray; width: number; height: number };
export type Decode = (pixels: Pixels) => string | null;

type CameraTrack = { stop(): void; addEventListener(type: "ended", listener: () => void): void };
export type CameraStream = { getTracks(): CameraTrack[] };

export type ScannerDeps<Stream extends CameraStream> = {
  /** Asks for the camera. Rejects with a DOMException-like error. */
  openCamera(): Promise<Stream>;
  loadDecoder(): Promise<Decode>;
  /** Shows the stream, or takes it off the screen with null. */
  show(stream: Stream | null): Promise<void> | void;
  /** The page is in the background. */
  isHidden(): boolean;
  /** null while the video has no picture yet. */
  readFrame(): Pixels | null;
  /** Returns a function that cancels the call. */
  schedule(run: () => void, delayMs: number): () => void;
  onText(text: string): void;
  onState(state: ScannerState): void;
};

export type Scanner = {
  start(): Promise<void>;
  stop(next?: ScannerState): void;
  /**
   * The page was hidden. An open camera is released at once. An open permission question may hide the page
   * by itself, so a start is not cancelled: it checks `isHidden` when the answer comes.
   */
  pause(): void;
};

/** About eight looks per second: a frame is shown for half a second, and the phone stays cool. */
export const LOOK_EVERY_MS = 120;

export function createScanner<Stream extends CameraStream>(deps: ScannerDeps<Stream>): Scanner {
  /** Grows with every start and stop; work that belongs to an older number does nothing. */
  let session = 0;
  let active = false;
  let stream: Stream | null = null;
  let cancelNext: (() => void) | null = null;

  const release = () => {
    cancelNext?.();
    cancelNext = null;
    const current = stream;
    stream = null;
    if (current !== null) {
      stopTracks(current);
      void deps.show(null);
    }
  };

  const stop = (next: ScannerState = "idle") => {
    session += 1;
    active = false;
    release();
    deps.onState(next);
  };

  const look = (decode: Decode, own: number) => {
    if (own !== session) return;
    let text: string | null = null;
    try {
      const pixels = deps.readFrame();
      text = pixels === null ? null : decode(pixels);
    } catch {
      // One unreadable picture; the next one may be fine.
    }
    if (text !== null && text !== "") deps.onText(text);
    // `onText` may have stopped the scanner.
    if (own === session) cancelNext = deps.schedule(() => look(decode, own), LOOK_EVERY_MS);
  };

  return {
    async start() {
      if (active) return;
      active = true;
      session += 1;
      const own = session;
      deps.onState("starting");
      try {
        const decode = await deps.loadDecoder();
        if (own !== session) return;
        const opened = await deps.openCamera();
        if (own !== session) {
          // The page was left while the question was open.
          stopTracks(opened);
          return;
        }
        stream = opened;
        if (deps.isHidden()) {
          stop("paused");
          return;
        }
        for (const track of opened.getTracks()) {
          track.addEventListener("ended", () => {
            if (own === session) stop("failed");
          });
        }
        await deps.show(opened);
        if (own !== session) return;
        deps.onState("scanning");
        look(decode, own);
      } catch (error) {
        if (own === session) stop(cameraErrorState(error));
      }
    },
    stop,
    pause() {
      if (stream !== null) stop("paused");
    },
  };
}

function stopTracks(stream: CameraStream): void {
  for (const track of stream.getTracks()) track.stop();
}

/** Names of getUserMedia errors, including the old ones some WebViews still use. */
export function cameraErrorState(error: unknown): ScannerState {
  const name = typeof error === "object" && error !== null && "name" in error ? error.name : null;
  switch (name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
    case "SecurityError":
      return "denied";
    case "NotFoundError":
    case "DevicesNotFoundError":
    case "OverconstrainedError":
      return "no_camera";
    case "NotReadableError":
    case "TrackStartError":
    case "AbortError":
      return "busy";
    case "CameraUnsupportedError":
      return "unsupported";
    default:
      return "failed";
  }
}
