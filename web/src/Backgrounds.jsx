import { For, Show } from "solid-js";
import { mdiPlus, mdiClose, mdiDice5Outline, mdiContentCopy, mdiTrashCanOutline, mdiImageOutline } from "@mdi/js";
import { say } from "./api";
import { t } from "./i18n";
import { Icon, ask } from "./ui";
import { Backdrop, PATTERNS, PRESETS, PALETTES, find } from "./background";

const newId = () => Math.random().toString(36).slice(2, 10);
const NAMES = { bands: "Bands", glow: "Glow", aurora: "Aurora", orbs: "Orbs", linear: "Linear" };

// Scaled to fit 2560 px and re-encoded (WebP where the browser can) before it goes to the server
async function upload(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 2560 / Math.max(bitmap.width, bitmap.height));
  const canvas = Object.assign(document.createElement("canvas"), { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  let blob = await new Promise((r) => canvas.toBlob(r, "image/webp", 0.85));
  if (blob?.type !== "image/webp") blob = await new Promise((r) => canvas.toBlob(r, "image/jpeg", 0.85));
  const res = await fetch("/api/backgrounds", { method: "POST", headers: { "Content-Type": blob.type }, body: blob });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).detail || res.statusText);
  return (await res.json()).url;
}

const Slider = (p) => (
  <label class="slider">
    <span>{p.label}</span>
    <input type="range" min={p.min} max={p.max} step={p.step} value={p.value} style={{ "--pct": ((p.value - p.min) / (p.max - p.min)) * 100 + "%" }} onInput={(e) => p.set(+e.currentTarget.value)} />
    <small>{p.show ? p.show(p.value) : p.value}</small>
  </label>
);

/** The background gallery and editor. value: { selected, list }, set(...path, value) writes into it. */
export default function Backgrounds(p) {
  const custom = () => p.value.list.find((b) => b.id === p.value.selected);
  const index = () => p.value.list.findIndex((b) => b.id === p.value.selected);
  const edit = (...path) => p.set("list", index(), ...path);

  function add(from) {
    const bg = from
      ? { ...structuredClone(from), id: newId(), name: from.name + " " + t("(copy)"), image: null }
      : { ...structuredClone(PRESETS[(p.value.list.length + 1) % PRESETS.length]), id: newId(), name: t("Background") + " " + (p.value.list.length + 1) };
    p.set("list", (l) => [...l, bg]);
    p.set("selected", bg.id);
  }

  async function remove() {
    if (!(await ask({ title: t("Delete this background?"), text: custom().name, ok: t("Delete"), danger: true }))) return;
    const id = custom().id;
    p.set("selected", PRESETS[0].id);
    p.set("list", (l) => l.filter((b) => b.id !== id));
  }

  async function pickImage(file) {
    if (!file) return;
    try {
      edit("image", { url: await upload(file), blur: 0, dim: 0.25, tint: 0.3 });
    } catch (e) {
      say(e.message, true);
    }
  }

  const Tile = (q) => (
    <button type="button" class="bg-tile" classList={{ on: p.value.selected === q.bg.id }} onClick={() => p.set("selected", q.bg.id)}>
      <Backdrop bg={q.bg} class="bg-thumb" />
      <span>{q.bg.name}</span>
    </button>
  );

  return (
    <div class="bgs">
      <h3>{t("Built in")}</h3>
      <div class="bg-gallery">
        <For each={PRESETS}>{(bg) => <Tile bg={bg} />}</For>
      </div>
      <h3>{t("Yours")}</h3>
      <div class="bg-gallery">
        <For each={p.value.list}>{(bg) => <Tile bg={bg} />}</For>
        <button type="button" class="bg-tile" onClick={() => add()}>
          <div class="bg-thumb bg-new"><Icon path={mdiPlus} /></div>
          <span>{t("New")}</span>
        </button>
      </div>

      <Show
        when={custom()}
        fallback={
          <div class="bg-preset">
            <span>{t("Built-in backgrounds can't be changed. Copy one to make it your own.")}</span>
            <button type="button" class="btn ghost" onClick={() => add(find(p.value.selected))}>
              <Icon path={mdiContentCopy} /> {t("Copy and edit")}
            </button>
          </div>
        }
      >
        {(bg) => (
          <div class="bg-editor">
            <div class="row">
              <input class="input bg-name" value={bg().name} onInput={(e) => edit("name", e.currentTarget.value)} aria-label={t("Name")} />
              <button type="button" class="btn ghost icon-only danger" title={t("Delete")} onClick={remove}>
                <Icon path={mdiTrashCanOutline} />
              </button>
            </div>

            <div class="bg-patterns">
              <For each={PATTERNS}>
                {(pattern) => (
                  <button type="button" class="bg-tile small" classList={{ on: bg().pattern === pattern }} onClick={() => edit("pattern", pattern)}>
                    <Backdrop bg={{ ...bg(), pattern, image: null }} class="bg-thumb" />
                    <span>{t(NAMES[pattern])}</span>
                  </button>
                )}
              </For>
            </div>

            <div class="bg-colors">
              <For each={bg().colors}>
                {(c, i) => (
                  <span class="bg-color">
                    <label class="swatch" style={{ background: c }} title={c}>
                      <input type="color" value={c} onInput={(e) => edit("colors", i(), e.currentTarget.value)} />
                    </label>
                    <Show when={bg().colors.length > 2}>
                      <button type="button" class="swatch-x" title={t("Remove colour")} onClick={() => edit("colors", (cs) => cs.filter((_, k) => k !== i()))}>
                        <Icon path={mdiClose} />
                      </button>
                    </Show>
                  </span>
                )}
              </For>
              <Show when={bg().colors.length < 5}>
                <button type="button" class="swatch add" title={t("Add colour")} onClick={() => edit("colors", (cs) => [...cs, cs.at(-1)])}>
                  <Icon path={mdiPlus} />
                </button>
              </Show>
              <button type="button" class="btn ghost icon-only" title={t("Random palette")} onClick={() => edit("colors", [...PALETTES[Math.floor(Math.random() * PALETTES.length)]])}>
                <Icon path={mdiDice5Outline} />
              </button>
            </div>

            <div class="bg-sliders">
              <Slider label={t("Grain")} min={0} max={1} step={0.01} value={bg().grain} set={(v) => edit("grain", v)} show={(v) => Math.round(v * 100) + "%"} />
              <Slider label={t("Softness")} min={0} max={1} step={0.01} value={bg().softness} set={(v) => edit("softness", v)} show={(v) => Math.round(v * 100) + "%"} />
              <Slider label={t("Angle")} min={-180} max={180} step={1} value={bg().angle} set={(v) => edit("angle", v)} show={(v) => v + "°"} />
            </div>

            <div class="bg-image">
              <label class="btn ghost">
                <Icon path={mdiImageOutline} /> {bg().image ? t("Other image") : t("Add image")}
                <input type="file" accept="image/*" hidden onChange={(e) => pickImage(e.currentTarget.files[0])} />
              </label>
              <Show when={bg().image}>
                <button type="button" class="btn ghost small danger" onClick={() => edit("image", null)}>{t("Remove image")}</button>
                <div class="bg-sliders">
                  <Slider label={t("Blur")} min={0} max={40} step={1} value={bg().image.blur} set={(v) => edit("image", "blur", v)} show={(v) => v + " px"} />
                  <Slider label={t("Darken")} min={0} max={0.9} step={0.01} value={bg().image.dim} set={(v) => edit("image", "dim", v)} show={(v) => Math.round(v * 100) + "%"} />
                  <Slider label={t("Colour on top")} min={0} max={1} step={0.01} value={bg().image.tint} set={(v) => edit("image", "tint", v)} show={(v) => Math.round(v * 100) + "%"} />
                </div>
              </Show>
            </div>
          </div>
        )}
      </Show>
    </div>
  );
}
