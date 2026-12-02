import { createSignal, createEffect, on, For, Show, onMount, onCleanup } from "solid-js";
import { createStore } from "solid-js/store";
import { mdiContentPaste, mdiDownload, mdiLoading, mdiPlaylistPlay, mdiAccount, mdiClockOutline, mdiFileVideoOutline } from "@mdi/js";
import { api, say, bytes, duration } from "./api";
import { settings, sendWhenDone } from "./state";
import { t } from "./i18n";
import { Icon, Seg, Toggle, Dropdown, Thumb } from "./ui";
import Queue from "./Queue";

/** Video or audio with its quality and format: the same picker here and for the default in Settings. */
export function FormatPicker(p) {
  const kinds = () => [["video", t("Video")], ["audio", t("Audio")], ...(p.withFormat ? [["format", t("Custom")]] : [])];
  const quality = () => [["best", t("Best available")], ["2160", "2160p · 4K"], ["1440", "1440p"], ["1080", "1080p"], ["720", "720p"], ["480", "480p"]];
  const audio = () => [["mp3", "MP3"], ["m4a", "M4A · AAC"], ["opus", "Opus"], ["flac", "FLAC · " + t("lossless")]];
  const bitrate = () => [["0", t("Best quality")], ["320K", "320 kbit/s"], ["256K", "256 kbit/s"], ["192K", "192 kbit/s"], ["128K", "128 kbit/s"]];
  return (
    <div class="row picks">
      <Seg value={p.o.kind} onChange={(v) => p.set("kind", v)} options={kinds()} />
      <Show when={p.o.kind === "video"}>
        <Dropdown value={p.o.quality} onChange={(v) => p.set("quality", v)} options={quality()} />
        <Dropdown value={p.o.container} onChange={(v) => p.set("container", v)} options={[["mp4", "MP4"], ["mkv", "MKV"]]} class="narrow" />
      </Show>
      <Show when={p.o.kind === "audio"}>
        <Dropdown value={p.o.audio_format} onChange={(v) => p.set("audio_format", v)} options={audio()} />
        <Show when={p.o.audio_format !== "flac"}>
          <Dropdown value={p.o.audio_quality ?? "0"} onChange={(v) => p.set("audio_quality", v)} options={bitrate()} />
        </Show>
      </Show>
    </div>
  );
}

// What the looked-up link offers, to warn before a download that can't match the choice.
const audioOnly = (i) => i.formats.length > 0 && i.formats.every((f) => f.vcodec === "none");
const maxHeight = (i) => Math.max(0, ...i.formats.map((f) => +(/(\d+)x(\d+)/.exec(f.res || "")?.[2] || 0)));

// Clip times: a bare number means minutes ("2" = 2:00), otherwise m:ss or h:mm:ss.
export const toSeconds = (v) => {
  v = String(v).trim();
  if (!v) return null;
  const parts = v.split(":").map(Number);
  if (parts.some((n) => isNaN(n) || n < 0)) return NaN;
  return parts.length === 1 ? parts[0] * 60 : parts.reduce((a, n) => a * 60 + n, 0);
};
const clock = (s) => (s === 0 ? "0:00" : duration(s));

// Side by side: the form column's width, dragged on the line between the columns; kept per device.
// It starts as wide as it goes, the queue beside it narrow.
const FORM_W = [300, 760, 760]; // min, default, max
const stored = () => {
  try {
    return +localStorage.getItem("stash.formWidth") || FORM_W[1];
  } catch {
    return FORM_W[1];
  }
};
function setFormWidth(w) {
  w = Math.round(Math.min(Math.max(w, FORM_W[0]), FORM_W[2]));
  document.documentElement.style.setProperty("--form-w", w + "px");
  try {
    localStorage.setItem("stash.formWidth", w);
  } catch {}
  return w;
}

function SplitHandle() {
  const [w, setW] = createSignal(setFormWidth(stored()));
  function drag(e) {
    const handle = e.currentTarget; // with pointer capture, every move lands here
    const form = handle.previousElementSibling.getBoundingClientRect();
    handle.setPointerCapture(e.pointerId);
    document.body.classList.add("resizing");
    const move = (ev) => setW(setFormWidth(ev.clientX - form.left));
    const up = () => {
      document.body.classList.remove("resizing");
      handle.removeEventListener("pointermove", move);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up, { once: true });
    handle.addEventListener("pointercancel", up, { once: true });
  }
  const key = (e) => {
    const step = { ArrowLeft: -20, ArrowRight: 20 }[e.key];
    if (step) (e.preventDefault(), setW(setFormWidth(w() + step)));
  };
  return (
    <div
      class="split-handle"
      role="separator"
      aria-orientation="vertical"
      aria-label={t("Drag to resize")}
      aria-valuemin={FORM_W[0]}
      aria-valuemax={FORM_W[2]}
      aria-valuenow={w()}
      tabindex="0"
      title={t("Drag to resize, double-click to reset")}
      onPointerDown={drag}
      onKeyDown={key}
      onDblClick={() => setW(setFormWidth(FORM_W[1]))}
    >
      <i />
    </div>
  );
}

export default function Grab() {
  const [url, setUrl] = createSignal("");
  const [info, setInfo] = createSignal(null);
  const [looking, setLooking] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [o, setO] = createStore({ kind: "video", subs: false, playlist: false, items: "", clip: false, clip_start: "", clip_end: "", format_id: "" });

  // the defaults arrive with the settings, after the first render
  createEffect(on(() => settings.default_target, () => setO({ ...settings.preset, target: settings.default_target, sub_langs: settings.sub_langs })));

  let lookup = 0;
  createEffect(
    on(url, (u) => {
      setInfo(null);
      const n = ++lookup;
      if (!/^https?:\/\/\S+\.\S+/.test(u.trim())) return setLooking(false);
      setLooking(true);
      setTimeout(async () => {
        if (n !== lookup) return; // typed on
        try {
          const i = await api("/info?url=" + encodeURIComponent(u.trim()));
          if (n === lookup) {
            setInfo(i);
            setO({ playlist: i.playlist, format_id: "" });
            if (audioOnly(i) && o.kind === "video") setO("kind", "audio"); // nothing to watch: take the sound
          }
        } catch (e) {
          if (n === lookup) say(e.message, true);
        } finally {
          if (n === lookup) setLooking(false);
        }
      }, 400);
    }),
  );

  async function grab(e) {
    e?.preventDefault();
    if (!url().trim() || busy()) return;
    setBusy(true);
    try {
      const opts = { ...o };
      if (opts.clip) {
        const [a, b] = [toSeconds(o.clip_start), toSeconds(o.clip_end)];
        if (Number.isNaN(a) || Number.isNaN(b) || (a !== null && b !== null && b <= a)) throw new Error(t("Check the clip times"));
        opts.clip_start = a ?? "";
        opts.clip_end = b ?? "";
      } else opts.clip_start = opts.clip_end = "";
      if (opts.kind === "format" && !opts.format_id) opts.kind = "video";
      const job = await api("/jobs", { method: "POST", body: { url: url().trim(), opts, title: info()?.title, thumb: info()?.thumb } });
      if (opts.target === "device") sendWhenDone(job.id);
      setUrl("");
    } catch (e) {
      say(e.message, true);
    } finally {
      setBusy(false);
    }
  }

  async function paste() {
    try {
      setUrl(await navigator.clipboard.readText());
    } catch {
      document.getElementById("url").focus();
    }
  }

  // Ready to paste: focus the link field on open and whenever the window comes back, but not on phones (keyboard pops up).
  let input;
  const focus = () => !matchMedia("(pointer: coarse)").matches && !document.activeElement?.matches("input, textarea, [contenteditable]") && input?.focus();
  onMount(() => {
    focus();
    addEventListener("focus", focus);
    onCleanup(() => removeEventListener("focus", focus));
  });

  // Share sheet (PWA share target) lands on /?url=… or /?text=…: queue it right away with the defaults.
  onMount(() => {
    const p = new URLSearchParams(location.search);
    const shared = p.get("url") || (p.get("text") || "").match(/https?:\/\/\S+/)?.[0];
    if (!shared) return;
    history.replaceState(null, "", "/");
    api("/jobs", { method: "POST", body: { url: shared } }).then(
      () => say(t("Link queued")),
      (e) => say(e.message, true),
    );
  });

  const notice = () => {
    const i = info();
    if (!i) return null;
    if (audioOnly(i)) return t("This link only has audio, so it is saved as audio.");
    const top = maxHeight(i);
    if (o.kind === "video" && o.quality !== "best" && top && top < +o.quality) return t("This video goes up to {p}p; that is what you will get.").replace("{p}", top);
    return null;
  };

  // show what was understood: "2" becomes "2:00"
  const tidy = (k) => {
    const s = toSeconds(o[k]);
    if (s !== null && !Number.isNaN(s)) setO(k, clock(s));
  };
  const clipNote = () => {
    const a = toSeconds(o.clip_start) ?? 0, b = toSeconds(o.clip_end) ?? info()?.duration;
    if (Number.isNaN(a) || Number.isNaN(b)) return t("Use m:ss, e.g. 1:30");
    return b > a ? t("Length") + " " + clock(b - a) : b !== undefined ? t("End must be after start") : t("A plain number means minutes");
  };

  // video-only formats get the best audio merged in
  const pickFormat = (f) => setO("format_id", f.acodec === "none" ? `${f.id}+ba/${f.id}` : f.id);

  return (
    <>
      <form class="card grab" onSubmit={grab}>
        <div class="url-row">
          <input id="url" ref={input} class="input big" type="url" inputmode="url" autocomplete="off" placeholder={t("Paste a link")} value={url()} onInput={(e) => setUrl(e.currentTarget.value)} />
          <button type="button" class="btn ghost" onClick={paste} title={t("Paste")}>
            <Icon path={mdiContentPaste} />
          </button>
        </div>

        <Show when={looking()}>
          <div class="looking">
            <Icon path={mdiLoading} class="spin" /> {t("Looking it up…")}
          </div>
        </Show>
        <Show when={info()}>
          {(i) => (
            <div class="preview">
              <div class="thumb">
                <Thumb srcs={[i().thumb]} fallback={mdiFileVideoOutline} />
              </div>
              <div>
                <div class="title">{i().title}</div>
                <div class="meta">
                  <Show when={i().uploader}>
                    <span><Icon path={mdiAccount} /> {i().uploader}</span>
                  </Show>
                  <Show when={i().duration}>
                    <span><Icon path={mdiClockOutline} /> {duration(i().duration)}</span>
                  </Show>
                  <Show when={i().playlist}>
                    <span><Icon path={mdiPlaylistPlay} /> {i().count} {t("items")}</span>
                  </Show>
                </div>
              </div>
            </div>
          )}
        </Show>

        <div class="opts">
          <FormatPicker o={o} set={setO} withFormat={info()?.formats.length} />
          <Show when={notice()}>
            <p class="notice">{notice()}</p>
          </Show>
          <Show when={o.kind === "format"}>
            <div class="formats">
              <For each={[...info().formats].reverse()}>
                {(f) => (
                  <button type="button" classList={{ fmt: true, on: o.format_id.split("+")[0] === f.id }} onClick={() => pickFormat(f)}>
                    <b>{f.res || f.note}</b>
                    <span>{f.ext}</span>
                    <span>{[f.fps && f.fps + "fps", f.vcodec !== "none" && f.vcodec, f.acodec !== "none" && f.acodec].filter(Boolean).join(" · ")}</span>
                    <span class="size">{bytes(f.size)}</span>
                  </button>
                )}
              </For>
            </div>
          </Show>

          <div class="switches">
            <Toggle checked={o.subs} onChange={(v) => setO("subs", v)}>{t("Subtitles")}</Toggle>
            <Show when={info()?.playlist}>
              <Toggle checked={o.playlist} onChange={(v) => setO("playlist", v)}>{t("Whole playlist")}</Toggle>
            </Show>
            <Toggle checked={o.clip} onChange={(v) => setO("clip", v)}>{t("Clip")}</Toggle>
          </div>

          <Show when={o.subs || (o.playlist && info()?.playlist) || o.clip}>
            <div class="row extra">
              <Show when={o.subs}>
                <label class="field">
                  {t("Languages")}
                  <input class="input" value={o.sub_langs} onInput={(e) => setO("sub_langs", e.currentTarget.value)} placeholder="en,de" />
                </label>
              </Show>
              <Show when={o.playlist && info()?.playlist}>
                <label class="field">
                  {t("Items")}
                  <input class="input" value={o.items} onInput={(e) => setO("items", e.currentTarget.value)} placeholder={t("e.g. 1-5,8")} />
                </label>
              </Show>
              <Show when={o.clip}>
                <label class="field small">
                  {t("From")}
                  <input class="input" inputmode="numeric" value={o.clip_start} onInput={(e) => setO("clip_start", e.currentTarget.value)} onBlur={() => tidy("clip_start")} placeholder="0:00" />
                </label>
                <label class="field small">
                  {t("To")}
                  <input class="input" inputmode="numeric" value={o.clip_end} onInput={(e) => setO("clip_end", e.currentTarget.value)} onBlur={() => tidy("clip_end")} placeholder={duration(info()?.duration) || t("end")} />
                </label>
                <span class="clip-hint">{clipNote()}</span>
              </Show>
            </div>
          </Show>
        </div>

        <div class="go">
          <label class="field inline">
            {t("Save to")}
            <Dropdown value={o.target} onChange={(v) => setO("target", v)} options={[...settings.targets.map((tg) => [tg.id, tg.name]), ["device", t("This device")]]} />
          </label>
          <button class="btn primary" disabled={!url().trim() || busy()}>
            <Icon path={mdiDownload} /> {t("Download")}
          </button>
        </div>
      </form>

      <SplitHandle />
      <Queue />
    </>
  );
}
