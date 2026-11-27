/**
 * Which elements are glass and where the scene is. Glass elements register themselves with a ref
 * (`glassRef`); a scene registers its <img> and canvas (`attachStage`). On a full-screen scene (data-float)
 * every glass element inside its canvas is drawn by WebGL and marked `data-glass-live`; on pages that scroll,
 * and everywhere else, the CSS glass stays. Browser-only; nothing here runs on the server.
 */
import type { ScenePhase } from "@/components/scene/phase";
import { CONTROL_KINDS, rgb, shapeOf, themeFor, type GlassKind } from "./glass-theme";
import { LiquidEngine, MAX_GLASS, type GlassShape } from "./liquid-engine";
import { attachLens } from "./svg-lens";

type Stage = { canvas: HTMLCanvasElement; image: HTMLImageElement; phase: ScenePhase; region: boolean };

const KINDS: ReadonlySet<string> = new Set<GlassKind>(["pane", "bar", "solid", "accent", "ghost", "lens"]);
const LIGHT: readonly [number, number] = [-0.66, -0.75];
/** How long the loop keeps measuring after the last event: CSS transitions move glass without events. */
const SETTLE_MS = 700;
/**
 * While the page scrolls, WebGL glass would be drawn a frame or two after the text moved, and the text would
 * slide out of its button. So the CSS glass, which scrolls with the text, stands in until scrolling stops.
 */
const SCROLL_IDLE_MS = 160;

const items = new Set<HTMLElement>();
let stage: Stage | null = null;
let engine: LiquidEngine | null = null;
/** A canvas keeps its context for life: a lost or released one cannot be asked for again. */
const engines = new WeakMap<HTMLCanvasElement, LiquidEngine>();
let imageReady = false;
/** The picture in the texture; while the <img> loads another one, nothing is drawn. */
let uploadedSrc = "";
let lastKey = "";
let sceneKey = "";
let activeUntil = 0;
let frame = 0;
let touch: [number, number, number] = [0, 0, 0];
let touchFade = 0;
let listening = false;
let moving = false;
let moveIdle = 0;
let moveUntil = 0;

/** Ref callback for any element with `data-glass`. Returns the cleanup React 19 calls on unmount. */
export function glassRef(element: HTMLElement | null): (() => void) | undefined {
  if (!element) return undefined;
  items.add(element);
  observe(element);
  const dropLens = attachLens(element);
  kick();
  return () => {
    dropLens?.();
    items.delete(element);
    unobserve(element);
    element.removeAttribute("data-glass-live");
    kick();
  };
}

export function attachStage(canvas: HTMLCanvasElement, image: HTMLImageElement, phase: ScenePhase, region: boolean): () => void {
  stage = { canvas, image, phase, region };
  imageReady = false;
  lastKey = "";
  sceneKey = "";
  if (prefersSolid()) return detach(canvas);
  try {
    engine = engines.get(canvas) ?? null;
    if (!engine) {
      engine = new LiquidEngine(canvas);
      engines.set(canvas, engine);
      canvas.addEventListener("webglcontextlost", lose, { once: true });
    }
  } catch {
    engine = null;
    return detach(canvas);
  }
  listen();
  observe(canvas);
  const load = () => {
    if (stage?.image !== image || !engine) return;
    image
      .decode()
      .then(() => {
        if (stage?.image !== image || !engine) return;
        engine.setImage(image);
        uploadedSrc = image.currentSrc;
        imageReady = true;
        lastKey = "";
        sceneKey = "";
        kick();
      })
      .catch(() => undefined);
  };
  if (image.complete && image.naturalWidth > 0) load();
  image.addEventListener("load", load);
  return () => {
    image.removeEventListener("load", load);
    unobserve(canvas);
    detach(canvas)();
  };
}

function detach(canvas: HTMLCanvasElement): () => void {
  return () => {
    if (stage?.canvas !== canvas) return;
    stage = null;
    imageReady = false;
    engine = null;
    canvas.style.visibility = "hidden";
    for (const element of items) element.removeAttribute("data-glass-live");
  };
}

function lose(this: HTMLCanvasElement): void {
  engines.delete(this);
  engine = null;
  imageReady = false;
  if (stage) stage.canvas.style.visibility = "hidden";
  for (const element of items) element.removeAttribute("data-glass-live");
}

function prefersSolid(): boolean {
  return window.matchMedia("(prefers-reduced-transparency: reduce)").matches;
}

const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => kick());
function observe(element: Element): void {
  resize?.observe(element);
}
function unobserve(element: Element): void {
  resize?.unobserve(element);
}

function listen(): void {
  if (listening) return;
  listening = true;
  const wake = () => kick();
  for (const type of ["resize", "transitionrun", "transitionend", "animationstart", "animationend", "pointermove", "pointerup", "keydown"]) {
    window.addEventListener(type, wake, { capture: true, passive: true });
  }
  // Capture also hears scrolling inside elements (a sheet, a dialog), which does not bubble.
  window.addEventListener("scroll", () => holdCss(SCROLL_IDLE_MS), { capture: true, passive: true });
  window.addEventListener(
    "pointerdown",
    (event) => {
      const target = event.target instanceof Element ? event.target.closest("[data-glass-live]") : null;
      if (!target || !stage) return kick();
      const box = stage.canvas.getBoundingClientRect();
      touch = [event.clientX - box.left, event.clientY - box.top, 1];
      touchFade = performance.now() + 450;
      kick();
    },
    { capture: true, passive: true },
  );
}

/** CSS glass for `ms` after the last call, then WebGL again. Also for entrances that move glass (landing.tsx). */
export function holdCss(ms: number): void {
  if (typeof window === "undefined") return;
  // A short hold (a scroll) never cuts a longer one (a page change) short.
  const until = performance.now() + ms;
  if (until > moveUntil) {
    moveUntil = until;
    window.clearTimeout(moveIdle);
    moveIdle = window.setTimeout(release, ms);
  }
  if (moving) return;
  moving = true;
  for (const element of items) element.removeAttribute("data-glass-live");
  if (stage) stage.canvas.style.opacity = "0";
}

/**
 * A new full-screen page (use-chrome.ts): the glass drawn for the previous page goes at once, and the new
 * page's glass fades in with the page instead of showing before its text.
 */
export function restartGlass(): void {
  if (typeof window === "undefined") return;
  if (stage) {
    stage.canvas.style.transition = "none";
    stage.canvas.style.opacity = "0";
  }
  for (const element of items) element.removeAttribute("data-glass-live");
  lastKey = "";
  kick();
}

function release(): void {
  moving = false;
  lastKey = "";
  kick();
}

/** Keeps measuring for a while; draws only when something moved. */
export function kick(ms = SETTLE_MS): void {
  if (typeof window === "undefined") return;
  activeUntil = Math.max(activeUntil, performance.now() + ms);
  if (!frame) frame = window.requestAnimationFrame(tick);
}

function tick(now: number): void {
  frame = 0;
  if (touch[2] > 0) touch = [touch[0], touch[1], Math.max(0, (touchFade - now) / 450)];
  draw();
  if (now < activeUntil || touch[2] > 0) frame = window.requestAnimationFrame(tick);
}

function draw(): void {
  if (!stage || !engine || !imageReady || moving) return;
  const { canvas, image } = stage;
  if (image.naturalWidth === 0 || image.currentSrc !== uploadedSrc) return;
  const area = canvas.getBoundingClientRect();
  if (area.width < 1 || area.height < 1) return;

  // Pages that scroll keep the CSS glass, which moves with its text. WebGL glass is drawn after the page has
  // moved, and some browsers (Firefox) leave it where it was until the next event, so a button's text ended
  // up outside its glass. Only full-screen scenes (data-float: the landing, the trip) get the liquid glass.
  if (document.documentElement.dataset.float === undefined) {
    for (const element of items) element.removeAttribute("data-glass-live");
    // At once, not faded: the glass of the page just left must not linger over the new one.
    canvas.style.transition = "none";
    canvas.style.opacity = "0";
    lastKey = "";
    return;
  }

  const theme = themeFor(stage.phase, stage.region);
  const panes: GlassShape[] = [];
  const controls: GlassShape[] = [];
  const keys: string[] = [];
  // Panes first: a control lies on its pane and is drawn only when the pane is.
  const ordered = [...items].sort((x, y) => Number(CONTROL_KINDS.has(x.dataset.glass as GlassKind)) - Number(CONTROL_KINDS.has(y.dataset.glass as GlassKind)));
  for (const element of ordered) {
    const kind = element.dataset.glass ?? "";
    const rect = element.getBoundingClientRect();
    const control = CONTROL_KINDS.has(kind as GlassKind);
    const holder = element.parentElement?.closest<HTMLElement>("[data-glass]") ?? null;
    // A pane inside another piece of glass is a flat section of it (globals.css): no glass on glass.
    const nested = !control && holder !== null;
    // A control is drawn by WebGL only over glass that is drawn, or straight over the scene.
    const holderDrawn = !control || holder === null || holder.hasAttribute("data-glass-live");
    // A dialog lies in the top layer, above the canvas: glass drawn there would be hidden under it.
    const inDialog = element.closest("dialog") !== null;
    // The canvas covers the viewport, so glass half out of view is simply cut by its edge.
    const shown =
      KINDS.has(kind) &&
      !nested &&
      holderDrawn &&
      !inDialog &&
      rect.width >= 1 &&
      rect.height >= 1 &&
      rect.right > area.left &&
      rect.bottom > area.top &&
      rect.left < area.right &&
      rect.top < area.bottom &&
      (element.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) ?? true);
    const list = control ? controls : panes;
    if (!shown || list.length >= MAX_GLASS) {
      element.removeAttribute("data-glass-live");
      continue;
    }
    const style = getComputedStyle(element);
    const radius = Number.parseFloat(style.borderTopLeftRadius) || 0;
    const tint = rgb(style.getPropertyValue(kind === "accent" ? "--glass-accent" : "--glass-solid") || "#ffffff");
    const box = [rect.left - area.left, rect.top - area.top, rect.width, rect.height] as const;
    list.push(shapeOf(kind as GlassKind, box, radius, theme, tint));
    keys.push(`${kind}${box.map((n) => n.toFixed(1)).join(",")}${radius}${tint.join(",")}`);
    element.setAttribute("data-glass-live", "");
  }

  const key = `${area.width}x${area.height}|${stage.phase}|${touch.map((n) => n.toFixed(2)).join(",")}|${keys.join("|")}`;
  if (key === lastKey) return;
  lastKey = key;

  const dpr = Math.min(2, window.devicePixelRatio || 1);
  engine.resize(area.width, area.height, dpr);
  // The scene and its frost change only with the size or the picture, not when the page scrolls.
  const scene = `${area.width}x${area.height}@${dpr}|${image.currentSrc}`;
  if (scene !== sceneKey) {
    sceneKey = scene;
    // object-fit: cover; object-position: top, as the <img> under the canvas.
    const scale = Math.max(area.width / image.naturalWidth, area.height / image.naturalHeight);
    const width = image.naturalWidth * scale;
    const ground = rgb(getComputedStyle(document.documentElement).getPropertyValue("--color-ground") || "#07111f");
    engine.placeScene({ x: (area.width - width) / 2, y: 0, width, height: image.naturalHeight * scale }, [ground[0], ground[1], ground[2]]);
  }
  engine.draw(panes, controls, LIGHT, touch);
  canvas.style.visibility = "visible";
  canvas.style.transition = "";
  canvas.style.opacity = "1";
}
