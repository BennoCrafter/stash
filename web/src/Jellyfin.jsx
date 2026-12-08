import { createSignal, createEffect, on, For, Show } from "solid-js";
import { createStore } from "solid-js/store";
import { mdiMagnify, mdiLoading, mdiFileVideoOutline } from "@mdi/js";
import { api, say } from "./api";
import { t } from "./i18n";
import { Icon, Seg, Modal, Thumb, closeTop } from "./ui";

/** Moves a library file into Jellyfin: the name is guessed from the file, TMDB (through the server) makes it canonical. */
export default function SendToJellyfin(p) {
  const [d, setD] = createStore({ kind: "movie", title: "", year: "", tmdb: null, season: 1, episode: 1, episode_title: "" });
  const [hits, setHits] = createSignal(null);
  const [searching, setSearching] = createSignal(false);
  const [preview, setPreview] = createSignal("");
  const [error, setError] = createSignal("");
  const [busy, setBusy] = createSignal(false);

  api(`/files/${p.file.id}/jellyfin`).then(
    (g) => {
      setD({ ...g, year: g.year || "", season: g.season ?? 1, episode: g.episode ?? 1 });
      if (g.title) search();
    },
    (e) => setError(e.message),
  );

  // where it would go, straight from the server's naming
  createEffect(
    on(
      () => JSON.stringify(d),
      (body) => api(`/files/${p.file.id}/jellyfin`, { method: "POST", body: { ...JSON.parse(body), preview: true } }).then((r) => setPreview(r.path), () => setPreview("")),
      { defer: true },
    ),
  );

  async function search() {
    if (!d.title.trim()) return;
    setSearching(true);
    setError("");
    try {
      setHits(await api("/tmdb?" + new URLSearchParams({ kind: d.kind, query: d.title, year: d.year || "" })));
    } catch (e) {
      setHits(null);
      setError(e.message);
    }
    setSearching(false);
  }

  async function send(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await api(`/files/${p.file.id}/jellyfin`, { method: "POST", body: { ...d } });
      p.onSent(r.file);
      say([t("Sent to Jellyfin."), ...r.warnings].join(" "));
      closeTop();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  // typing over a picked title means it is no longer that TMDB entry
  const edit = (k, v) => setD({ [k]: v, ...(k === "title" || k === "year" ? { tmdb: null } : {}) });

  return (
    <Modal onClose={p.onClose} class="dialog jellyfin">
      <form onSubmit={send}>
        <h2>{t("Send to Jellyfin")}</h2>
        <p class="hint">{p.file.name}</p>
        <Seg value={d.kind} onChange={(k) => (setD({ kind: k, tmdb: null }), search())} options={[["movie", t("Movie")], ["series", t("Series")]]} />
        <div class="row nowrap">
          <input class="input grow" aria-label={t("Title")} placeholder={t("Title")} value={d.title} onInput={(e) => edit("title", e.currentTarget.value)}
            onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), search())} />
          <input class="input year" aria-label={t("Year")} placeholder={t("Year")} inputmode="numeric" value={d.year} onInput={(e) => edit("year", e.currentTarget.value)} />
          <button type="button" class="btn ghost icon-only" title={t("Search TMDB")} disabled={searching() || !d.title.trim()} onClick={search}>
            <Icon path={searching() ? mdiLoading : mdiMagnify} class={searching() ? "spin" : ""} />
          </button>
        </div>
        <Show when={d.kind === "series"}>
          <div class="row nowrap">
            <input class="input year" type="number" min="0" aria-label={t("Season")} title={t("Season")} value={d.season} onInput={(e) => edit("season", e.currentTarget.value)} />
            <input class="input year" type="number" min="0" aria-label={t("Episode")} title={t("Episode")} value={d.episode} onInput={(e) => edit("episode", e.currentTarget.value)} />
            <input class="input grow" aria-label={t("Episode title")} placeholder={t("Episode title")} value={d.episode_title} onInput={(e) => edit("episode_title", e.currentTarget.value)} />
          </div>
        </Show>
        <Show when={hits()}>
          <ul class="hits">
            <For each={hits()} fallback={<li class="hint">{t("Nothing found on TMDB.")}</li>}>
              {(h) => (
                <li>
                  <button type="button" classList={{ on: d.tmdb === h.id }} onClick={() => setD({ title: h.title, year: h.year || "", tmdb: h.id })}>
                    <span class="poster"><Thumb srcs={[h.poster]} fallback={mdiFileVideoOutline} /></span>
                    <span>{h.title}</span>
                    <small>{h.year}</small>
                  </button>
                </li>
              )}
            </For>
          </ul>
        </Show>
        <Show when={preview()}>
          <code class="target-path">{preview()}</code>
        </Show>
        <Show when={error()}>
          <p class="error" role="alert">{error()}</p>
        </Show>
        <footer>
          <button type="button" class="btn ghost" onClick={closeTop}>{t("Cancel")}</button>
          <button class="btn primary" disabled={busy() || !preview()}>{busy() ? t("Moving…") : t("Send")}</button>
        </footer>
      </form>
    </Modal>
  );
}
