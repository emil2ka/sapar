/**
 * Refraction for CSS glass over page content (the tab bar and clear buttons on pages that scroll under
 * them). The rounded edge is a convex lens (Snell's law, n = 1.5, squircle profile) written into an SVG
 * displacement map and used inside `backdrop-filter`. Only Chromium (Chrome, Android WebView) supports a
 * url() there; elsewhere the glass keeps its plain frost. The element gets `--lens`, globals.css uses it.
 */

const NS = "http://www.w3.org/2000/svg";
const INDEX = 1.5;

/** Width of the bent rim and depth of the lens per kind of glass, CSS pixels. */
const LENSES: Record<string, { bezel: number; depth: number }> = {
  bar: { bezel: 22, depth: 38 },
  ghost: { bezel: 14, depth: 24 },
};

let supported: boolean | null = null;
let serial = 0;

function refracts(): boolean {
  if (supported !== null) return supported;
  const brands = (navigator as Navigator & { userAgentData?: { brands: { brand: string }[] } }).userAgentData?.brands;
  supported = brands ? brands.some((b) => /Chromium/.test(b.brand)) : /Chrome\//.test(navigator.userAgent);
  return supported;
}

function filters(): SVGDefsElement {
  let defs = document.getElementById("glass-lenses") as SVGDefsElement | null;
  if (defs) return defs;
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("width", "0");
  svg.setAttribute("height", "0");
  svg.setAttribute("aria-hidden", "true");
  svg.style.position = "absolute";
  defs = document.createElementNS(NS, "defs");
  defs.id = "glass-lenses";
  svg.append(defs);
  document.body.append(svg);
  return defs;
}

/** Sideways shift of light at each point of the rim, from the edge (0) inwards (1). */
function rimShift(bezel: number, depth: number): Float32Array {
  const height = (x: number) => Math.pow(1 - Math.pow(1 - x, 4), 0.25);
  const out = new Float32Array(129);
  for (let i = 0; i < 128; i += 1) {
    const x = Math.max(0.006, i / 128);
    const a = Math.max(0, x - 0.002);
    const b = Math.min(1, x + 0.002);
    const incident = Math.atan(((height(b) - height(a)) / (b - a)) * (depth / bezel));
    out[i] = (height(x) * depth + depth * 0.25) * Math.tan(incident - Math.asin(Math.sin(incident) / INDEX));
  }
  return out;
}

/** Attaches a lens to `element` if its kind has one and the browser can use it. Returns the cleanup. */
export function attachLens(element: HTMLElement): (() => void) | undefined {
  const lens = LENSES[element.dataset.glass ?? ""];
  if (!lens || typeof ResizeObserver === "undefined" || !refracts()) return undefined;

  const id = `glass-lens-${++serial}`;
  const filter = document.createElementNS(NS, "filter");
  const image = document.createElementNS(NS, "feImage");
  const bend = document.createElementNS(NS, "feDisplacementMap");
  const shift = rimShift(lens.bezel, lens.depth);
  const top = Math.max(...shift);
  for (const [key, value] of Object.entries({ id, filterUnits: "userSpaceOnUse", primitiveUnits: "userSpaceOnUse", "color-interpolation-filters": "sRGB", x: "0", y: "0" })) {
    filter.setAttribute(key, value);
  }
  image.setAttribute("result", "map");
  image.setAttribute("preserveAspectRatio", "none");
  for (const [key, value] of Object.entries({ in: "SourceGraphic", in2: "map", xChannelSelector: "R", yChannelSelector: "G", scale: String(2 * top) })) {
    bend.setAttribute(key, value);
  }
  filter.append(image, bend);
  filters().append(filter);

  const canvas = document.createElement("canvas");
  let last = "";
  const draw = () => {
    const w = element.offsetWidth;
    const h = element.offsetHeight;
    const radius = Number.parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0;
    const key = `${w}x${h}r${radius}`;
    if (!w || !h || key === last) return;
    last = key;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const img = ctx.createImageData(w, h);
    const px = img.data;
    const hw = w / 2;
    const hh = h / 2;
    const r = Math.min(radius, hw, hh);
    for (let y = 0, o = 0; y < h; y += 1) {
      const py = y + 0.5 - hh;
      const qy = Math.abs(py) - (hh - r);
      for (let x = 0; x < w; x += 1, o += 4) {
        const pxx = x + 0.5 - hw;
        const qx = Math.abs(pxx) - (hw - r);
        const ox = Math.max(qx, 0);
        const oy = Math.max(qy, 0);
        const len = Math.hypot(ox, oy);
        const inside = r - len - Math.min(Math.max(qx, qy), 0);
        let dx = 0;
        let dy = 0;
        if (inside > -1 && inside < lens.bezel) {
          // Light bends inwards at a convex edge: the rim shows what lies a little further in.
          const s = -shift[Math.max(0, Math.min(128, Math.round((inside / lens.bezel) * 128)))] / top;
          if (len > 0.001) {
            dx = (ox / len) * Math.sign(pxx) * s;
            dy = (oy / len) * Math.sign(py) * s;
          } else if (qx > qy) dx = Math.sign(pxx) * s;
          else dy = Math.sign(py) * s;
        }
        px[o] = 128 + dx * 127;
        px[o + 1] = 128 + dy * 127;
        px[o + 2] = 128;
        px[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    for (const node of [filter, image]) {
      node.setAttribute("width", String(w));
      node.setAttribute("height", String(h));
    }
    image.setAttribute("href", canvas.toDataURL());
    element.style.setProperty("--lens", `url(#${id})`);
  };
  const observer = new ResizeObserver(draw);
  observer.observe(element);
  draw();
  return () => {
    observer.disconnect();
    filter.remove();
    element.style.removeProperty("--lens");
  };
}
