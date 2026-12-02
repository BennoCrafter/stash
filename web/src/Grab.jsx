import { createSignal, createEffect, on, For, Show, onMount, onCleanup } from "solid-js";
import { createStore } from "solid-js/store";
import { mdiContentPaste, mdiDownload, mdiLoading, mdiPlaylistPlay, mdiAccount, mdiClockOutline, mdiFileVideoOutline } from "@mdi/js";
import { api, say, bytes, duration } from "./api";
import { settings, sendWhenDone } from "./state";
import { t } from "./i18n";
import { Icon, Seg, Toggle, Dropdown, Thumb } from "./ui";
import Queue from "./Queue";

/** Video quality + container, or audio format: the same dropdowns here and in Settings. o has kind/quality/container/audio_format. */
export function FormatPicks(p) {
  const quality = () => [["best", t("Best available")], ["2160", "2160p · 4K"], ["1440", "1440p"], ["1080", "1080p"], ["720", "720p"], ["480", "480p"]];
  const audio = () => [["mp3", "MP3"], ["m4a", "M4A · AAC"], ["opus", "Opus"], ["flac", "FLAC · " + t("lossless")]];
  return (
    <div class="row picks">
      <Show when={p.o.kind === "video"}>
        <Dropdown value={p.o.quality} onChange={(v) => p.set("quality", v)} options={quality()} />
        <Dropdown value={p.o.container} onChange={(v) => p.set("container", v)} options={[["mp4", "MP4"], ["mkv", "MKV"]]} class="narrow" />
      </Show>
      <Show when={p.o.kind === "audio"}>
        <Dropdown value={p.o.audio_format} onChange={(v) => p.set("audio_format", v)} options={audio()} />
      </Show>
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
      if (!opts.clip) opts.clip_start = opts.clip_end = "";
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

  // video-only formats get the best audio merged in
  const pickFormat = (f) => setO("format_id", f.acodec === "none" ? `${f.id}+ba/${f.id}` : f.id);

  return (
    <>
      <form class="card grab" onSubmit={grab}>
        <div class="url-row">
          <input id="url" ref={input} class="input big" type="url" inputmode="url" autocomplete="off" placeholder={t("Paste a link from YouTube or 1000+ other sites")} value={url()} onInput={(e) => setUrl(e.currentTarget.value)} />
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
              <div class="cover">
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
          <div class="row">
            <Seg value={o.kind} onChange={(v) => setO("kind", v)} options={[["video", t("Video")], ["audio", t("Audio")], ...(info()?.formats.length ? [["format", t("Format")]] : [])]} />
            <FormatPicks o={o} set={setO} />
          </div>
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
                  <input class="input" value={o.clip_start} onInput={(e) => setO("clip_start", e.currentTarget.value)} placeholder="0:00" />
                </label>
                <label class="field small">
                  {t("To")}
                  <input class="input" value={o.clip_end} onInput={(e) => setO("clip_end", e.currentTarget.value)} placeholder={duration(info()?.duration) || "1:30"} />
                </label>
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

      <Queue />
    </>
  );
}
