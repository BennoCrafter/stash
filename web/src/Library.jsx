import { createResource, createSignal, For, Show } from "solid-js";
import { mdiPlay, mdiDownload, mdiPencil, mdiTrashCanOutline, mdiClose, mdiMagnify, mdiFolderOutline, mdiCellphone, mdiMusicNote, mdiFileVideoOutline } from "@mdi/js";
import { api, say, bytes, saveToDevice } from "./api";
import { settings, jobs } from "./state";
import { t, lang } from "./i18n";
import { Icon } from "./ui";

const AUDIO = /\.(mp3|m4a|opus|flac|ogg|wav|aac)$/i;

export default function Library() {
  // refetch whenever a job finishes
  const [files, { mutate }] = createResource(() => jobs.filter((j) => j.status === "done").length, () => api("/files"));
  const [filter, setFilter] = createSignal("");
  const [playing, setPlaying] = createSignal(null);
  const [editing, setEditing] = createSignal(null);

  const shown = () => {
    const f = filter().toLowerCase();
    return (files() || []).filter((x) => !f || (x.title + x.name).toLowerCase().includes(f));
  };
  const where = (f) => (f.target === "device" ? t("This device") : settings.targets.find((tg) => tg.id === f.target)?.name || f.path.split("/").slice(-2, -1)[0]);

  async function rename(f, name) {
    setEditing(null);
    if (!name || name === f.name) return;
    try {
      const nf = await api(`/files/${f.id}`, { method: "PATCH", body: { name } });
      mutate((fs) => fs.map((x) => (x.id === f.id ? nf : x)));
    } catch (e) {
      say(e.message, true);
    }
  }

  async function remove(f) {
    if (!confirm(t("Delete this file?") + "\n" + f.name)) return;
    await api(`/files/${f.id}`, { method: "DELETE" }).catch((e) => say(e.message, true));
    mutate((fs) => fs.filter((x) => x.id !== f.id));
  }

  return (
    <section>
      <header class="section-head">
        <h2>{t("Library")}</h2>
        <label class="search">
          <Icon path={mdiMagnify} />
          <input class="input" type="search" placeholder={t("Search")} value={filter()} onInput={(e) => setFilter(e.currentTarget.value)} />
        </label>
      </header>
      <Show when={shown().length} fallback={<p class="empty">{t("No downloads yet.")}</p>}>
        <ul class="files">
          <For each={shown()}>
            {(f) => (
              <li class="file" classList={{ gone: !f.exists }}>
                <button class="cover" disabled={!f.exists} onClick={() => setPlaying(f)} title={t("Play")}>
                  <Show when={f.thumb} fallback={<Icon path={AUDIO.test(f.name) ? mdiMusicNote : mdiFileVideoOutline} class="ph" />}>
                    <img src={f.thumb} alt="" loading="lazy" referrerpolicy="no-referrer" />
                  </Show>
                  <Show when={f.exists}>
                    <span class="play"><Icon path={mdiPlay} /></span>
                  </Show>
                </button>
                <div class="body">
                  <Show when={editing() === f.id} fallback={<div class="title" title={f.name}>{f.title || f.name}</div>}>
                    <input class="input" value={f.name} ref={(el) => setTimeout(() => el.select())} onBlur={(e) => rename(f, e.currentTarget.value.trim())} onKeyDown={(e) => (e.key === "Enter" ? e.currentTarget.blur() : e.key === "Escape" && setEditing(null))} />
                  </Show>
                  <div class="meta">
                    <span><Icon path={f.target === "device" ? mdiCellphone : mdiFolderOutline} /> {where(f)}</span>
                    <span>{f.exists ? bytes(f.size) : t("Removed from cache")}</span>
                    <span>{new Date(f.created * 1000).toLocaleDateString(lang(), { day: "numeric", month: "short" })}</span>
                  </div>
                </div>
                <div class="actions">
                  <Show when={f.exists}>
                    <button class="btn ghost icon-only" title={t("Save to device")} onClick={() => saveToDevice(f.id)}><Icon path={mdiDownload} /></button>
                    <button class="btn ghost icon-only" title={t("Rename")} onClick={() => setEditing(f.id)}><Icon path={mdiPencil} /></button>
                  </Show>
                  <button class="btn ghost icon-only danger" title={t("Delete")} onClick={() => remove(f)}><Icon path={mdiTrashCanOutline} /></button>
                </div>
              </li>
            )}
          </For>
        </ul>
      </Show>

      <Show when={playing()}>
        {(f) => (
          <div class="modal" onClick={(e) => e.target === e.currentTarget && setPlaying(null)}>
            <div class="player">
              <header>
                <span class="title">{f().title || f().name}</span>
                <button class="btn ghost icon-only" onClick={() => setPlaying(null)} title={t("Back")}><Icon path={mdiClose} /></button>
              </header>
              <Show when={AUDIO.test(f().name)} fallback={<video src={`/api/files/${f().id}/raw`} controls autoplay playsinline />}>
                <Show when={f().thumb}><img src={f().thumb} alt="" referrerpolicy="no-referrer" /></Show>
                <audio src={`/api/files/${f().id}/raw`} controls autoplay />
              </Show>
            </div>
          </div>
        )}
      </Show>
    </section>
  );
}
