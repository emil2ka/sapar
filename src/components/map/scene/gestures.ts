/**
 * Mouse, touch, pen and wheel on the canvas → moves of the camera. The same gestures as on the flat map: drag moves, the wheel and
 * a pinch zoom, the right button (or Ctrl) and two turning fingers rotate, two fingers sliding up or down tilt.
 */

export type GestureTarget = {
  pan: (dx: number, dy: number) => void;
  /** `x`, `y` = point of the picture that stays in place. */
  zoom: (factor: number, x: number, y: number) => void;
  rotate: (degrees: number) => void;
  tilt: (degrees: number) => void;
  /** Speed of the finger when it lets go, pixels per millisecond. */
  release: (vx: number, vy: number) => void;
  /** A person has touched the picture: the fly-through gives the camera back. */
  began: () => void;
  ended: () => void;
};

type Point = { x: number; y: number };

const ROTATE_PER_PX = 0.35;
const TILT_PER_PX = 0.3;
const TURN_THRESHOLD_DEG = 9;
const SPREAD_THRESHOLD_PX = 10;

export function listenGestures(element: HTMLElement, target: GestureTarget): () => void {
  const pointers = new Map<number, Point>();
  let mode: "pan" | "orbit" | "pinch" | "tilt" | "undecided" | null = null;
  let first: { a: Point; b: Point } | null = null;
  let turning = false;
  let trail: { x: number; y: number; time: number }[] = [];

  const pointOf = (event: PointerEvent | WheelEvent): Point => {
    const box = element.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };
  const pair = (): { a: Point; b: Point } => {
    const [a, b] = [...pointers.values()];
    return { a, b };
  };

  const down = (event: PointerEvent) => {
    if (event.pointerType === "mouse" && event.button === 1) return;
    element.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, pointOf(event));
    target.began();
    trail = [];
    if (pointers.size === 1) mode = event.pointerType === "mouse" && (event.button === 2 || event.ctrlKey) ? "orbit" : "pan";
    else if (pointers.size === 2) {
      mode = "undecided";
      first = pair();
      turning = false;
    }
  };

  const move = (event: PointerEvent) => {
    const before = pointers.get(event.pointerId);
    if (before === undefined) return;
    const now = pointOf(event);
    if (pointers.size === 1) {
      const dx = now.x - before.x;
      const dy = now.y - before.y;
      if (mode === "orbit") {
        target.rotate(dx * ROTATE_PER_PX);
        target.tilt(-dy * TILT_PER_PX);
      } else if (mode === "pan") {
        target.pan(dx, dy);
        trail.push({ ...now, time: event.timeStamp });
        while (trail.length > 1 && event.timeStamp - trail[0].time > 90) trail.shift();
      }
      pointers.set(event.pointerId, now);
      return;
    }
    if (pointers.size !== 2) return;
    const old = pair();
    pointers.set(event.pointerId, now);
    const next = pair();
    if (mode === "undecided" && first !== null) {
      const moveA = { x: next.a.x - first.a.x, y: next.a.y - first.a.y };
      const moveB = { x: next.b.x - first.b.x, y: next.b.y - first.b.y };
      const spread = Math.abs(span(next) - span(first));
      const vertical = (m: Point) => Math.abs(m.y) > 8 && Math.abs(m.y) > Math.abs(m.x) * 1.6;
      if (vertical(moveA) && vertical(moveB) && moveA.y * moveB.y > 0 && spread < SPREAD_THRESHOLD_PX * 2) mode = "tilt";
      else if (spread > SPREAD_THRESHOLD_PX || Math.abs(angle(first, next)) > TURN_THRESHOLD_DEG) mode = "pinch";
      if (mode === "undecided") return;
    }
    const middle = centre(next);
    const was = centre(old);
    if (mode === "tilt") {
      target.tilt(-(middle.y - was.y) * TILT_PER_PX);
      return;
    }
    if (mode !== "pinch") return;
    target.pan(middle.x - was.x, middle.y - was.y);
    const factor = span(old) / Math.max(1, span(next));
    if (Number.isFinite(factor) && factor > 0) target.zoom(factor, middle.x, middle.y);
    if (first !== null && Math.abs(angle(first, next)) > TURN_THRESHOLD_DEG) turning = true;
    if (turning) target.rotate(angle(old, next));
  };

  const up = (event: PointerEvent) => {
    if (!pointers.delete(event.pointerId)) return;
    if (pointers.size === 0) {
      const start = trail[0];
      const end = trail[trail.length - 1];
      if (mode === "pan" && event.type === "pointerup" && start !== undefined && end !== undefined && end.time > start.time && event.timeStamp - end.time < 60) {
        target.release((end.x - start.x) / (end.time - start.time), (end.y - start.y) / (end.time - start.time));
      }
      mode = null;
      target.ended();
    } else if (pointers.size === 1) {
      // The finger that stays must not throw the map.
      mode = "pan";
      trail = [];
    }
  };

  const wheel = (event: WheelEvent) => {
    event.preventDefault();
    target.began();
    const lines = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 24 : 1;
    const delta = Math.max(-160, Math.min(160, event.deltaY * lines));
    const { x, y } = pointOf(event);
    // A pinch on a trackpad arrives as a wheel with Ctrl and small numbers.
    target.zoom(Math.exp(delta * (event.ctrlKey ? 0.012 : 0.0022)), x, y);
    target.ended();
  };

  const doubleClick = (event: MouseEvent) => {
    event.preventDefault();
    const box = element.getBoundingClientRect();
    target.began();
    target.zoom(event.shiftKey ? 2 : 0.5, event.clientX - box.left, event.clientY - box.top);
    target.ended();
  };

  const menu = (event: Event) => event.preventDefault();

  element.addEventListener("pointerdown", down);
  element.addEventListener("pointermove", move);
  element.addEventListener("pointerup", up);
  element.addEventListener("pointercancel", up);
  element.addEventListener("wheel", wheel, { passive: false });
  element.addEventListener("dblclick", doubleClick);
  element.addEventListener("contextmenu", menu);
  return () => {
    element.removeEventListener("pointerdown", down);
    element.removeEventListener("pointermove", move);
    element.removeEventListener("pointerup", up);
    element.removeEventListener("pointercancel", up);
    element.removeEventListener("wheel", wheel);
    element.removeEventListener("dblclick", doubleClick);
    element.removeEventListener("contextmenu", menu);
  };
}

function span({ a, b }: { a: Point; b: Point }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function centre({ a, b }: { a: Point; b: Point }): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** Degrees from one pair of fingers to the next, clockwise on the screen. */
function angle(from: { a: Point; b: Point }, to: { a: Point; b: Point }): number {
  const direction = (p: { a: Point; b: Point }) => Math.atan2(p.b.y - p.a.y, p.b.x - p.a.x);
  const degrees = ((direction(to) - direction(from)) * 180) / Math.PI;
  return ((degrees + 540) % 360) - 180;
}

/** Keys on the focused picture, the same as on the flat map. Returns whether the key was used. */
export function handleKey(event: KeyboardEvent, target: Pick<GestureTarget, "pan" | "rotate" | "tilt" | "began"> & { step: (factor: number) => void }): boolean {
  if (event.altKey || event.ctrlKey || event.metaKey) return false;
  const move = 90;
  const actions: Record<string, () => void> = event.shiftKey
    ? {
        ArrowLeft: () => target.rotate(-15),
        ArrowRight: () => target.rotate(15),
        ArrowUp: () => target.tilt(8),
        ArrowDown: () => target.tilt(-8),
        "+": () => target.step(0.5),
        "_": () => target.step(2),
      }
    : {
        ArrowLeft: () => target.pan(move, 0),
        ArrowRight: () => target.pan(-move, 0),
        ArrowUp: () => target.pan(0, move),
        ArrowDown: () => target.pan(0, -move),
        "+": () => target.step(0.5),
        "=": () => target.step(0.5),
        "-": () => target.step(2),
      };
  const action = actions[event.key];
  if (action === undefined) return false;
  event.preventDefault();
  target.began();
  action();
  return true;
}
