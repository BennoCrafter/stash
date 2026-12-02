// Page backgrounds, after bob-homeassistant-dashboard's core/background.js (palettes from the Timetable app).
// A background: { id, name, pattern, colors: [2-5, the first is the backdrop], grain 0-1, softness 0-1,
//   angle -180..180, image: { url, blur px, dim 0-1, tint 0-1 } | null }. Soft shapes are radial gradients,
//   not blur filters, so nothing is recomputed while the page scrolls over them.
import { Show } from "solid-js";

export const PATTERNS = ["bands", "glow", "aurora", "orbs", "linear"];

const preset = (id, name, pattern, colors, extra) => ({ id, name, pattern, colors, grain: 0.35, softness: 0.6, angle: 0, image: null, ...extra });
export const PRESETS = [
  preset("preset-sage", "Salbei", "bands", ["#4d7d5b", "#86ac83", "#1d4550"], { grain: 0.42 }),
  preset("preset-neon", "Neon", "glow", ["#2F5BEA", "#B84FE0", "#F2547D", "#FFA21F"]),
  preset("preset-aurora", "Aurora Night", "aurora", ["#0B1026", "#3A1C71", "#D76D77", "#FFAF7B"]),
  preset("preset-ocean", "Ocean", "linear", ["#00C6FF", "#0072FF", "#7F00FF"]),
  preset("preset-lagoon", "Lagoon", "glow", ["#134E5E", "#71B280", "#E8F5C8"]),
  preset("preset-peach", "Peach Orbs", "orbs", ["#FF5F6D", "#FFC371", "#FFF1C1"]),
  preset("preset-midnight", "Midnight", "aurora", ["#1A1A2E", "#16213E", "#0F3460", "#E94560"]),
  preset("preset-graphite", "Graphite", "linear", ["#000000", "#434343", "#C9D6FF"]),
];
export const PALETTES = PRESETS.map((p) => p.colors);
export const find = (id, list = []) => PRESETS.find((p) => p.id === id) || list.find((b) => b.id === id) || PRESETS[0];

// Fine noise, light and dark speckles (overlay blending leaves mid-grey unchanged, so both have to vary)
const NOISE = `url("data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="3" stitchTiles="stitch"/><feColorMatrix values="1.5 0 0 0 -0.25 1.5 0 0 0 -0.25 1.5 0 0 0 -0.25 0 0 0 0 1"/></filter><rect width="100%" height="100%" filter="url(#n)"/></svg>`,
)}")`;

// A colour fading out from its centre; softness moves where the fade starts
const spot = (w, h, x, y, color, softness) => `radial-gradient(${w}% ${h}% at ${x}% ${y}%, ${color} ${Math.round((1 - softness) * 45)}%, transparent 100%)`;

/** The pattern's CSS background, top layer first, drawn over colors[0]. */
export function paint({ pattern, colors, softness = 0.6, angle = 0 }) {
  const extra = colors.slice(1);
  if (pattern === "linear") return `linear-gradient(${180 + angle}deg, ${colors.join(", ")})`;
  if (pattern === "bands") {
    // BobHome: a soft vertical gradient with hard-edged bands in two corners (in the last colour)
    const band = colors.at(-1), body = colors.length > 2 ? colors.slice(0, -1) : colors;
    return `linear-gradient(${212 + angle}deg, ${band} 0 21%, transparent 21.1%), linear-gradient(${32 + angle}deg, ${band} 0 13%, transparent 13.1%), linear-gradient(175deg, ${body.join(", ")})`;
  }
  if (pattern === "orbs") {
    const at = [[20, 25], [85, 45], [35, 85], [75, 10]];
    return at.slice(0, Math.max(extra.length, 3)).map(([x, y], i) => spot(45, 72, x, y, extra[i % extra.length], softness)).reverse().join(", ");
  }
  if (pattern === "aurora") {
    const at = [[0, 0], [100, 10], [15, 100], [90, 95]];
    return extra.map((c, i) => spot(85, 85, ...at[i % at.length], c, softness)).join(", ");
  }
  // glow: stacked ellipses rising from the bottom, the later colours smaller and on top
  return extra
    .map((c, i) => {
      const t = (i + 1) / extra.length;
      return spot(55 * (1.1 - 0.45 * t), 50 * (1 - 0.35 * t), 50, 50 + 100 * (0.15 + 0.2 * t), c, softness);
    })
    .reverse()
    .join(", ");
}

/** Draws a background into a positioned box: the page itself (class "page-bg") or a gallery thumbnail. */
export function Backdrop(p) {
  const bg = () => p.bg;
  // rotated patterns get an oversized layer so the corners stay covered (bands and linear rotate their gradients)
  const rotated = () => !["linear", "bands"].includes(bg().pattern) && bg().angle;
  return (
    <div class={"backdrop " + (p.class || "")} style={{ "background-color": bg().colors[0] }} aria-hidden="true">
      <Show when={bg().image?.url}>
        <div class="bd-image" style={{ "background-image": `url("${bg().image.url}")`, filter: `blur(${bg().image.blur || 0}px)` }} />
        <div class="bd-layer" style={{ background: `rgba(0,0,0,${bg().image.dim || 0})` }} />
      </Show>
      <div
        class="bd-layer bd-pattern"
        style={{
          background: paint(bg()),
          opacity: bg().image?.url ? bg().image.tint ?? 0 : 1,
          ...(rotated() ? { inset: "-30%", transform: `rotate(${bg().angle}deg)` } : {}),
        }}
      />
      <Show when={bg().grain}>
        <div class="bd-layer bd-grain" style={{ "background-image": NOISE, opacity: bg().grain }} />
      </Show>
    </div>
  );
}
