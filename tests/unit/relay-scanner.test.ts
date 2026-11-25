import { describe, expect, it, vi } from "vitest";
import { cameraErrorState, createScanner, type Decode, LOOK_EVERY_MS, type ScannerState } from "@/components/relay/scanner";

class FakeTrack {
  stopped = 0;
  ended: () => void = () => {};
  stop() {
    this.stopped += 1;
  }
  addEventListener(_type: "ended", listener: () => void) {
    this.ended = listener;
  }
}

class FakeStream {
  readonly tracks = [new FakeTrack()];
  getTracks() {
    return this.tracks;
  }
}

function setup(options: { hidden?: () => boolean; open?: () => Promise<FakeStream>; decode?: Decode; load?: () => Promise<Decode>; frame?: boolean } = {}) {
  const world = {
    states: [] as ScannerState[],
    shown: [] as (FakeStream | null)[],
    texts: [] as string[],
    streams: [] as FakeStream[],
    timers: [] as { run: () => void; delayMs: number; cancelled: boolean }[],
    looks: 0,
  };
  const open =
    options.open ??
    (async () => {
      const stream = new FakeStream();
      world.streams.push(stream);
      return stream;
    });
  const decode: Decode =
    options.decode ??
    (() => {
      world.looks += 1;
      return null;
    });
  const scanner = createScanner<FakeStream>({
    openCamera: open,
    loadDecoder: options.load ?? (async () => decode),
    show: (stream) => {
      world.shown.push(stream);
    },
    isHidden: options.hidden ?? (() => false),
    readFrame: () => (options.frame === false ? null : { data: new Uint8ClampedArray(4), width: 1, height: 1 }),
    schedule: (run, delayMs) => {
      const timer = { run, delayMs, cancelled: false };
      world.timers.push(timer);
      return () => {
        timer.cancelled = true;
      };
    },
    onText: (text) => world.texts.push(text),
    onState: (state) => world.states.push(state),
  });
  const live = () => world.timers.filter((t) => !t.cancelled);
  const tick = () => {
    const due = live();
    world.timers = [];
    due.forEach((t) => t.run());
  };
  return { world, scanner, live, tick };
}

const domError = (name: string) => Object.assign(new Error(name), { name });

describe("scanner", () => {
  it("opens the camera, looks at a calm pace and releases it", async () => {
    const { world, scanner, live, tick } = setup();
    await scanner.start();
    expect(world.states).toEqual(["starting", "scanning"]);
    expect(live().map((t) => t.delayMs)).toEqual([LOOK_EVERY_MS]);
    tick();
    tick();
    expect(world.looks).toBe(3);
    scanner.stop();
    expect(world.streams[0].tracks[0].stopped).toBe(1);
    expect(world.shown).toEqual([world.streams[0], null]);
    expect(live()).toEqual([]);
    expect(world.states.at(-1)).toBe("idle");
  });

  it("passes on what it reads", async () => {
    const answers = ["SPR1|a", null, "", "SPR1|b"];
    const { world, scanner, tick } = setup({ decode: () => answers.shift() ?? null });
    await scanner.start();
    for (let i = 0; i < 4; i += 1) tick();
    expect(world.texts).toEqual(["SPR1|a", "SPR1|b"]);
  });

  it("stops looking at once when the reader of the text stops it", async () => {
    const { world, scanner, live } = setup({ decode: () => "done" });
    const texts = world.texts;
    vi.spyOn(texts, "push").mockImplementation(() => {
      scanner.stop();
      return 1;
    });
    await scanner.start();
    expect(live()).toEqual([]);
    expect(world.streams[0].tracks[0].stopped).toBe(1);
  });

  it("waits for a picture and survives an unreadable one", async () => {
    const empty = setup({ frame: false });
    await empty.scanner.start();
    empty.tick();
    expect(empty.world.looks).toBe(0);
    expect(empty.live()).toHaveLength(1);

    let calls = 0;
    const broken = setup({
      decode: () => {
        calls += 1;
        if (calls === 1) throw new Error("bad picture");
        return "ok";
      },
    });
    await broken.scanner.start();
    broken.tick();
    expect(broken.world.texts).toEqual(["ok"]);
  });

  it("releases a camera that was allowed only after the page was left", async () => {
    let allow: (stream: FakeStream) => void = () => {};
    const { world, scanner, live } = setup({ open: () => new Promise((resolve) => (allow = resolve)) });
    const starting = scanner.start();
    await Promise.resolve();
    scanner.stop();
    const late = new FakeStream();
    allow(late);
    await starting;
    expect(late.tracks[0].stopped).toBe(1);
    expect(world.shown).toEqual([]);
    expect(world.states).toEqual(["starting", "idle"]);
    expect(live()).toEqual([]);
  });

  it("does not ask for the camera after it was stopped while loading", async () => {
    const open = vi.fn(async () => new FakeStream());
    let loaded: (decode: Decode) => void = () => {};
    const { scanner } = setup({ open, load: () => new Promise((resolve) => (loaded = resolve)) });
    const starting = scanner.start();
    scanner.stop("paused");
    loaded(() => null);
    await starting;
    expect(open).not.toHaveBeenCalled();
  });

  it("opens one camera for repeated starts and a new one after a stop", async () => {
    const { world, scanner } = setup();
    await Promise.all([scanner.start(), scanner.start()]);
    expect(world.streams).toHaveLength(1);
    scanner.stop("paused");
    expect(world.states.at(-1)).toBe("paused");
    await scanner.start();
    expect(world.streams).toHaveLength(2);
    expect(world.streams.map((s) => s.tracks[0].stopped)).toEqual([1, 0]);
  });

  it("releases an open camera when the page is hidden and does nothing when there is none", async () => {
    const { world, scanner, live } = setup();
    scanner.pause();
    expect(world.states).toEqual([]);
    await scanner.start();
    scanner.pause();
    expect(world.states.at(-1)).toBe("paused");
    expect(world.streams[0].tracks[0].stopped).toBe(1);
    expect(live()).toEqual([]);
    scanner.pause();
    expect(world.states.filter((s) => s === "paused")).toHaveLength(1);
  });

  it("does not cancel the permission question when it hides the page", async () => {
    let allow: (stream: FakeStream) => void = () => {};
    const { world, scanner } = setup({ open: () => new Promise((resolve) => (allow = resolve)) });
    const starting = scanner.start();
    await Promise.resolve();
    scanner.pause();
    allow(new FakeStream());
    await starting;
    expect(world.states).toEqual(["starting", "scanning"]);
  });

  it("releases a camera that was allowed while the page is in the background", async () => {
    const { world, scanner, live } = setup({ hidden: () => true });
    await scanner.start();
    expect(world.states).toEqual(["starting", "paused"]);
    expect(world.streams[0].tracks[0].stopped).toBe(1);
    expect(live()).toEqual([]);
  });

  it("says when another app takes the camera away", async () => {
    const { world, scanner, live } = setup();
    await scanner.start();
    world.streams[0].tracks[0].ended();
    expect(world.states.at(-1)).toBe("failed");
    expect(live()).toEqual([]);
  });

  it.each([
    ["NotAllowedError", "denied"],
    ["NotFoundError", "no_camera"],
    ["OverconstrainedError", "no_camera"],
    ["NotReadableError", "busy"],
    ["CameraUnsupportedError", "unsupported"],
    ["SomethingElse", "failed"],
  ] as const)("%s → %s, and it can be started again", async (name, state) => {
    let fail = true;
    const { world, scanner } = setup({
      open: async () => {
        if (fail) throw domError(name);
        return new FakeStream();
      },
    });
    await scanner.start();
    expect(world.states).toEqual(["starting", state]);
    fail = false;
    await scanner.start();
    expect(world.states.at(-1)).toBe("scanning");
  });

  it("reports a reader that could not be loaded", async () => {
    const { world, scanner } = setup({ load: () => Promise.reject(new Error("chunk")) });
    await scanner.start();
    expect(world.states.at(-1)).toBe("failed");
  });

  it("reads strange errors as a plain failure", () => {
    expect(cameraErrorState(null)).toBe("failed");
    expect(cameraErrorState("no")).toBe("failed");
  });
});
