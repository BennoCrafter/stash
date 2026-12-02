import { createResource, createSignal, For, Show } from "solid-js";
import { mdiPlay, mdiDownload, mdiPencil, mdiTrashCanOutline, mdiMagnify, mdiFolderOutline, mdiCellphone, mdiMusicNote, mdiFileVideoOutline } from "@mdi/js";
import { api, say, bytes, saveToDevice } from "./api";
import { settings, jobs, setPlaying } from "./state";
import { t, lang } from "./i18n";
import { Icon, Thumb, ask } from "./ui";
import { AUDIO } from "./Player";

export default function Library() {
  // refetch whenever a job finishes
  const [files, { mutate }] = createResource(() => jobs.filter((j) => j.status === "done").length, () => api("/files"));
  const [filter, setFilter] = createSignal("");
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
    if (!(await ask({ title: t("Delete this file?"), text: f.name, ok: t("Delete"), danger: true }))) return;
    await api(`/files/${f.id}`, { method: "DELETE" }).catch((e) => say(e.message, true));
    mutate((fs) => fs.filter((x) => x.id !== f.id));
  }

  // buttons and the rename field inside the row must not also open the player
  const own = (fn) => (e) => {
    e.stopPropagation();
    fn();
  };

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
              <li
                class="file"
                classList={{ gone: !f.exists }}
                tabindex={f.exists ? 0 : -1}
                role="button"
                aria-label={t("Play") + ": " + (f.title || f.name)}
                onClick={() => f.exists && editing() !== f.id && setPlaying(f)}
                onKeyDown={(e) => e.target === e.currentTarget && e.key === "Enter" && f.exists && setPlaying(f)}
                onMouseDown={(e) => e.target === e.currentTarget && e.preventDefault()} // no focus ring from a click
              >
                <div class="cover">
                  <Thumb srcs={[f.thumb, f.exists && `/api/files/${f.id}/thumb`]} fallback={AUDIO.test(f.name) ? mdiMusicNote : mdiFileVideoOutline} />
                  <Show when={f.exists}>
                    <span class="play"><Icon path={mdiPlay} /></span>
                  </Show>
                </div>
                <div class="body">
                  <Show when={editing() === f.id} fallback={<div class="title" title={f.name}>{f.title || f.name}</div>}>
                    <input
                      class="input"
                      value={f.name}
                      ref={(el) => setTimeout(() => el.select())}
                      onClick={(e) => e.stopPropagation()}
                      onBlur={(e) => rename(f, e.currentTarget.value.trim())}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === "Enter") e.currentTarget.blur();
                        else if (e.key === "Escape") setEditing(null);
                      }}
                    />
                  </Show>
                  <div class="meta">
                    <span><Icon path={f.target === "device" ? mdiCellphone : mdiFolderOutline} /> {where(f)}</span>
                    <span>{f.exists ? bytes(f.size) : t("Removed from cache")}</span>
                    <span>{new Date(f.created * 1000).toLocaleDateString(lang(), { day: "numeric", month: "short" })}</span>
                  </div>
                </div>
                <div class="actions">
                  <Show when={f.exists}>
                    <button class="btn ghost icon-only" title={t("Save to device")} onClick={own(() => saveToDevice(f.id))}><Icon path={mdiDownload} /></button>
                    <button class="btn ghost icon-only" title={t("Rename")} onClick={own(() => setEditing(f.id))}><Icon path={mdiPencil} /></button>
                  </Show>
                  <button class="btn ghost icon-only danger" title={t("Delete")} onClick={own(() => remove(f))}><Icon path={mdiTrashCanOutline} /></button>
                </div>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </section>
  );
}
