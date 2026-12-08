import { createResource, createSignal, createMemo, For, Show, onCleanup } from "solid-js";
import { mdiDownload, mdiPencil, mdiTrashCanOutline, mdiMagnify, mdiFolderOutline, mdiCellphone, mdiMusicNote, mdiFileVideoOutline, mdiCheckboxMultipleMarkedOutline, mdiClose, mdiFilterRemoveOutline, mdiFilterVariant, mdiFolderMoveOutline, mdiTelevisionPlay, mdiSubtitlesOutline } from "@mdi/js";
import { api, say, bytes, saveToDevice } from "./api";
import { settings, jobs, setPlaying } from "./state";
import { t, lang } from "./i18n";
import { Icon, ask } from "./ui";
import { AUDIO } from "./Player";
import Row, { vanish } from "./Row";
import SendToJellyfin from "./Jellyfin";

const fold = (s) => (s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

// edit distance, for typos
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/**
 * Every query word must match the text: as a substring (best), as letters in order within a short stretch
 * (skipped letters, "mtzoo"), or as a word with a typo or two ("zooo", "weihnachtsman"). 0 = no match.
 */
export function fuzzy(query, text) {
  const hay = fold(text);
  const words = hay.split(/[^a-z0-9äöüß]+/);
  let score = 0;
  for (const word of fold(query).split(/\s+/).filter(Boolean)) {
    if (hay.includes(word)) {
      score += 3;
      continue;
    }
    let i = -1, first = -1;
    for (const ch of word) {
      i = hay.indexOf(ch, i + 1);
      if (i < 0) break;
      if (first < 0) first = i;
    }
    if (i >= 0 && i - first <= word.length * 2) {
      score += 2;
      continue;
    }
    const typos = word.length >= 7 ? 2 : word.length >= 3 ? 1 : 0;
    // compare with whole words and with their starts, so a half-typed word with a typo still counts
    if (typos && words.some((w) => distance(word, w) <= typos || distance(word, w.slice(0, word.length)) <= typos)) {
      score += 1;
      continue;
    }
    return 0;
  }
  return score || 1;
}
// self-check, runs once on load
console.assert(fuzzy("zooo", "Me at the zoo") && fuzzy("weihnachtsman", "Der neue Weihnachtsmann") && fuzzy("tame", "Tame Impala") && !fuzzy("xyz", "Me at the zoo"), "fuzzy search");

const DAY = 86400;

export default function Library() {
  // refetch whenever a job finishes
  const [files, { mutate }] = createResource(() => jobs.filter((j) => j.status === "done").length, () => api("/files"));
  const [query, setQuery] = createSignal("");
  const [kind, setKind] = createSignal("all");
  const [place, setPlace] = createSignal("all");
  const [age, setAge] = createSignal("all");
  const [state, setState] = createSignal("all");
  const [editing, setEditing] = createSignal(null);
  const [sending, setSending] = createSignal(null); // the file in the Send to Jellyfin dialog
  const [selecting, setSelecting] = createSignal(false);
  const [picked, setPicked] = createSignal(new Set());
  const [showFilters, setShowFilters] = createSignal(false); // phones: the filters fold away behind a button

  const kindOf = (f) => (AUDIO.test(f.name) ? "audio" : "video");
  const placeOf = (f) => (f.target === "device" ? "device" : f.target);
  const where = (f) => (f.target === "device" ? t("This device") : f.target === "jellyfin" ? "Jellyfin" : settings.targets.find((tg) => tg.id === f.target)?.name || f.path.split("/").slice(-2, -1)[0]);

  // a memo, so each group stays the same object and count() can tell it apart from the others
  const filters = createMemo(() => [
    { title: t("Type"), value: kind, set: setKind, of: kindOf, options: [["all", t("All")], ["video", t("Video")], ["audio", t("Audio")]] },
    { title: t("Saved in"), value: place, set: setPlace, of: placeOf, space: true, options: [["all", t("All")], ...settings.targets.map((tg) => [tg.id, tg.name]), ["device", t("This device")]] },
    {
      title: t("Added"), value: age, set: setAge, options: [["all", t("Any time")], ["1", t("Today")], ["7", t("Last 7 days")], ["30", t("Last 30 days")]],
      test: (f, v) => Date.now() / 1000 - f.created < +v * DAY,
    },
    { title: t("Status"), value: state, set: setState, of: (f) => (f.exists ? "here" : "gone"), options: [["all", t("All")], ["here", t("Available")], ["gone", t("Removed")]] },
  ]);
  // disk space of the files still there: in total, and per destination (whatever else is filtered)
  const here = () => (files() || []).filter((f) => f.exists);
  const space = (list) => list.reduce((n, f) => n + (f.size || 0), 0);
  const spaceOf = (g, v) => space(here().filter((f) => v === "all" || g.of(f) === v));

  const filtered = () => filters().some((g) => g.value() !== "all");
  const passes = (f, g, v) => v === "all" || (g.test ? g.test(f, v) : g.of(f) === v);

  const shown = createMemo(() => {
    const q = query().trim();
    const list = (files() || []).filter((f) => filters().every((g) => passes(f, g, g.value())));
    if (!q) return list;
    return list
      .map((f) => [fuzzy(q, `${f.title} ${f.name} ${where(f)}`), f])
      .filter(([s]) => s)
      .sort((a, b) => b[0] - a[0]) // stable: equal scores keep newest first
      .map(([, f]) => f);
  });
  // how many a filter option would show, given the other filters
  const count = (g, v) => (files() || []).filter((f) => passes(f, g, v) && filters().every((o) => o === g || passes(f, o, o.value()))).length;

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

  async function move(list) {
    list = list.filter((f) => f.exists);
    // a single file's own folder is no choice
    const choices = settings.targets.filter((tg) => list.length > 1 || tg.id !== list[0]?.target).map((tg) => [tg.id, tg.name]);
    if (!list.length || !choices.length) return say(t("There is no other folder to move to."), true);
    const target = await ask({
      title: list.length === 1 ? t("Move this file?") : t("Move {n} files?").replace("{n}", list.length),
      text: list.length === 1 ? list[0].name : undefined,
      choices,
      ok: t("Move"),
    });
    if (!target) return;
    list = list.filter((f) => f.target !== target);
    const swap = (id, nf) => mutate((fs) => fs.map((x) => (x.id === id ? nf : x)));
    // shown as moved right away; copying between disks can take minutes, so it runs on in the background
    list.forEach((f) => swap(f.id, { ...f, target, moving: true }));
    setPicked(new Set());
    setSelecting(false);
    // one after another: parallel copies only fight over the same disks
    for (const f of list) {
      try {
        swap(f.id, await api(`/files/${f.id}/move`, { method: "POST", body: { target } }));
      } catch (e) {
        swap(f.id, f);
        say(`${f.name}: ${e.message}`, true);
      }
    }
  }

  async function syncSubs(f) {
    say(t("Syncing subtitles… this takes a minute or two."));
    try {
      const r = await api(`/files/${f.id}/subsync`, { method: "POST" });
      const failed = r.filter((x) => x.error);
      if (!r.length) say(t("There are no subtitles next to this file."), true);
      else if (failed.length) say(failed.map((x) => `${x.name}: ${x.error}`).join("\n"), true);
      else say(t("{n} subtitles synced").replace("{n}", r.length));
    } catch (e) {
      say(e.message, true);
    }
  }

  async function remove(list) {
    const one = list.length === 1;
    const ok = await ask({
      title: one ? t("Delete this file?") : t("Delete {n} files?").replace("{n}", list.length),
      text: one ? list[0].name : t("They are removed from the disk and the library."),
      ok: t("Delete"),
      danger: true,
    });
    if (!ok) return;
    const done = new Set();
    await Promise.all(list.map((f) => api(`/files/${f.id}`, { method: "DELETE" }).then(() => done.add(f.id), (e) => say(e.message, true))));
    vanish([...done].map((id) => "file-" + id), () => mutate((fs) => fs.filter((x) => !done.has(x.id))));
    setPicked(new Set());
    if (!one) setSelecting(false);
  }

  const toggle = (id) => {
    const s = new Set(picked());
    s.has(id) ? s.delete(id) : s.add(id);
    setPicked(s);
  };
  const allPicked = () => shown().length > 0 && shown().every((f) => picked().has(f.id));
  const stopSelecting = () => (setSelecting(false), setPicked(new Set()));
  let search;
  const onEsc = (e) => {
    // Cmd/Ctrl+F searches the library instead of the page
    if ((e.metaKey || e.ctrlKey) && e.key === "f" && search) {
      e.preventDefault();
      search.focus();
      search.select();
    }
    // Esc leaves selecting, unless a dialog is open (that one closes first)
    else if (e.key === "Escape" && selecting() && !document.querySelector(".modal")) stopSelecting();
  };
  document.addEventListener("keydown", onEsc);
  onCleanup(() => document.removeEventListener("keydown", onEsc));

  return (
    <section class="library">
      <aside class="filters" classList={{ open: showFilters() }}>
        <div class="usage">
          <b>{bytes(space(here())) || "0 B"}</b>
          <small>
            {t("used")} · {here().length} {t("files")}
          </small>
        </div>
        <For each={filters()}>
          {(g) => (
            <div class="filter">
              <h3>{g.title}</h3>
              <For each={g.options}>
                {([v, label], i) => (
                  <>
                    <button classList={{ on: g.value() === v }} onClick={() => g.set(v)} title={`${label}: ${g.space ? bytes(spaceOf(g, v)) || "0 B" : count(g, v)}`}>
                      <span>{label}</span>
                      <small>{g.space ? bytes(spaceOf(g, v)) || "0 B" : count(g, v)}</small>
                    </button>
                    {/* "all" first, then a line, then the real choices */}
                    <Show when={i() === 0}>
                      <hr />
                    </Show>
                  </>
                )}
              </For>
            </div>
          )}
        </For>
        {/* always there, so the sidebar never shifts; grayed out while nothing is filtered */}
        <button class="reset" disabled={!filtered()} onClick={() => filters().forEach((g) => g.set("all"))}>
          <Icon path={mdiFilterRemoveOutline} /> {t("Reset filters")}
        </button>
      </aside>

      <div class="library-main">
        <div class="lib-bar">
          <Show
            when={selecting()}
            fallback={
              <>
                <label class="search">
                  <Icon path={mdiMagnify} />
                  <input ref={search} class="input" type="search" title={t("Search the library") + " (⌘F)"} placeholder={t("Search the library")} value={query()} onInput={(e) => setQuery(e.currentTarget.value)} />
                </label>
                <button class="btn ghost icon-only filter-toggle" classList={{ on: showFilters() || filtered() }} onClick={() => setShowFilters(!showFilters())} title={t("Filters")} aria-expanded={showFilters()}>
                  <Icon path={mdiFilterVariant} />
                  <Show when={filtered()}>
                    <i class="dot" />
                  </Show>
                </button>
                <button class="btn ghost" onClick={() => setSelecting(true)} title={t("Select")}>
                  <Icon path={mdiCheckboxMultipleMarkedOutline} /> <span class="label">{t("Select")}</span>
                </button>
              </>
            }
          >
            <button class="btn ghost icon-only" onClick={stopSelecting} title={t("Cancel")}>
              <Icon path={mdiClose} />
            </button>
            <span class="picked">{t("{n} selected").replace("{n}", picked().size)}</span>
            <button class="btn ghost small" onClick={() => setPicked(allPicked() ? new Set() : new Set(shown().map((f) => f.id)))}>
              {allPicked() ? t("Select none") : t("Select all")}
            </button>
            <button class="btn ghost small" disabled={!picked().size} onClick={() => move(shown().filter((f) => picked().has(f.id)))}>
              <Icon path={mdiFolderMoveOutline} /> {t("Move")}
            </button>
            <button class="btn danger-fill small" disabled={!picked().size} onClick={() => remove(shown().filter((f) => picked().has(f.id)))}>
              <Icon path={mdiTrashCanOutline} /> {t("Delete")}
            </button>
          </Show>
        </div>

        <Show when={shown().length} fallback={
            <div class="empty">
              {files()?.length ? t("Nothing matches.") : t("No downloads yet.")}
              <Show when={files()?.length && (filtered() || query())}>
                <button class="btn ghost small" onClick={() => (filters().forEach((g) => g.set("all")), setQuery(""))}>{t("Reset filters")}</button>
              </Show>
            </div>
          }>
          <ul class="items">
            <For each={shown()}>
              {(f) => (
                <Row
                  key={"file-" + f.id}
                  class={"file" + (f.exists ? "" : " gone")}
                  thumbs={[f.thumb, f.exists && `/api/files/${f.id}/thumb`]}
                  fallback={kindOf(f) === "audio" ? mdiMusicNote : mdiFileVideoOutline}
                  tip={f.name}
                  selecting={selecting()}
                  selected={picked().has(f.id)}
                  onSelect={() => toggle(f.id)}
                  onOpen={f.exists && editing() !== f.id ? () => setPlaying(f) : undefined}
                  title={
                    <Show when={editing() === f.id} fallback={f.title || f.name}>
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
                  }
                  meta={
                    <>
                      <span><Icon path={f.target === "device" ? mdiCellphone : mdiFolderOutline} /> {where(f)}</span>
                      <Show when={f.moving}>
                        <span>{t("Moving…")}</span>
                      </Show>
                      <span>{f.exists ? bytes(f.size) : t("Removed from cache")}</span>
                      <span>{new Date(f.created * 1000).toLocaleDateString(lang(), { day: "numeric", month: "short" })}</span>
                    </>
                  }
                  actions={[
                    f.exists && { icon: mdiDownload, label: t("Save to device"), run: () => saveToDevice(f.id) },
                    f.exists && !f.moving && { icon: mdiPencil, label: t("Rename"), run: () => setEditing(f.id) },
                    f.exists && !f.moving && { icon: mdiFolderMoveOutline, label: t("Move"), run: () => move([f]) },
                    f.exists && !f.moving && kindOf(f) === "video" && { icon: mdiTelevisionPlay, label: t("Send to Jellyfin"), run: () => setSending(f) },
                    f.exists && !f.moving && kindOf(f) === "video" && { icon: mdiSubtitlesOutline, label: t("Sync subtitles"), run: () => syncSubs(f) },
                    !f.moving && { icon: mdiTrashCanOutline, label: t("Delete"), run: () => remove([f]), danger: true },
                  ].filter(Boolean)}
                />
              )}
            </For>
          </ul>
        </Show>
      </div>
      <Show when={sending()}>
        {(f) => <SendToJellyfin file={f()} onClose={() => setSending(null)} onSent={(nf) => mutate((fs) => fs.map((x) => (x.id === nf.id ? nf : x)))} />}
      </Show>
    </section>
  );
}
