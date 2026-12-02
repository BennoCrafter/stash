import { createSignal, For, Show } from "solid-js";
import { createStore, reconcile, unwrap } from "solid-js/store";
import { mdiPlus, mdiTrashCanOutline, mdiFolderOutline, mdiFolderPlusOutline, mdiArrowUp, mdiUpload, mdiUpdate, mdiCheck, mdiClose } from "@mdi/js";
import { api, say } from "./api";
import { settings, setSettings } from "./state";
import { t, lang, switchLang } from "./i18n";
import { Icon, Seg } from "./ui";

export default function Settings() {
  // edit a copy; the shared settings only change on save
  const [s, setS] = createStore(structuredClone(unwrap(settings)));
  const [password, setPassword] = createSignal(null);
  const [updating, setUpdating] = createSignal(false);
  const [picker, setPicker] = createSignal(null); // index of the destination being picked

  const applied = (r) => {
    setSettings(reconcile(r));
    setS(reconcile(structuredClone(r)));
  };

  async function save(e) {
    e.preventDefault();
    try {
      const body = { ...unwrap(s), concurrency: +s.concurrency, cache_gb: +s.cache_gb };
      if (password() !== null) body.new_password = password();
      applied(await api("/settings", { method: "PUT", body }));
      setPassword(null);
      say(t("Saved"));
    } catch (err) {
      say(err.message, true);
    }
  }

  function addTarget() {
    const id = "t" + Date.now().toString(36);
    setS("targets", (ts) => [...ts, { id, name: "", path: s.root }]);
    setPicker(s.targets.length - 1);
  }

  async function cookies(file) {
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    try {
      applied(await api("/cookies", { method: "POST", body: fd }));
    } catch (e) {
      say(e.message, true);
    }
  }

  async function update() {
    setUpdating(true);
    try {
      const r = await api("/update", { method: "POST" });
      say(t("Updated, restarting…") + " " + r.log);
      setTimeout(() => location.reload(), 4000);
    } catch (e) {
      say(e.message, true);
      setUpdating(false);
    }
  }

  return (
    <form class="settings" onSubmit={save}>
      <section class="card">
        <h2>{t("General")}</h2>
        <div class="grid">
          <label class="field">
            {t("Language")}
            <Seg value={lang()} onChange={switchLang} options={[["en", "English"], ["de", "Deutsch"]]} />
          </label>
          <label class="field">
            {t("Default download")}
            <Seg value={s.preset.kind} onChange={(v) => setS("preset", "kind", v)} options={[["video", t("Video")], ["audio", t("Audio")]]} />
          </label>
          <Show when={s.preset.kind === "video"}>
            <label class="field">
              {t("Quality")}
              <select class="input" onChange={(e) => setS("preset", "quality", e.currentTarget.value)}>
                <For each={["best", "2160", "1440", "1080", "720", "480"]}>{(q) => <option value={q} selected={s.preset.quality === q}>{q === "best" ? t("Best") : q + "p"}</option>}</For>
              </select>
            </label>
            <label class="field">
              {t("Container")}
              <Seg value={s.preset.container} onChange={(v) => setS("preset", "container", v)} options={[["mp4", "MP4"], ["mkv", "MKV"]]} />
            </label>
          </Show>
          <Show when={s.preset.kind === "audio"}>
            <label class="field">
              {t("Audio format")}
              <Seg value={s.preset.audio_format} onChange={(v) => setS("preset", "audio_format", v)} options={[["mp3", "MP3"], ["m4a", "M4A"], ["opus", "Opus"], ["flac", "FLAC"]]} />
            </label>
          </Show>
          <label class="field wide">
            {t("Filename template")}
            <input class="input mono" value={s.template} onInput={(e) => setS("template", e.currentTarget.value)} />
          </label>
          <label class="field">
            {t("Subtitle languages")}
            <input class="input" value={s.sub_langs} onInput={(e) => setS("sub_langs", e.currentTarget.value)} />
          </label>
        </div>
      </section>

      <section class="card">
        <h2>{t("Destinations")}</h2>
        <p class="hint">
          {t("Folders inside")} <code>{s.root}</code>. {t("Mount more host folders there in compose.yml.")}
        </p>
        <ul class="targets">
          <For each={s.targets}>
            {(tg, i) => (
              <li>
                <input type="radio" name="default" title={t("Default")} checked={s.default_target === tg.id} onChange={() => setS("default_target", tg.id)} />
                <input class="input" placeholder={t("Name")} value={tg.name} onInput={(e) => setS("targets", i(), "name", e.currentTarget.value)} required />
                <button type="button" class="btn ghost path" onClick={() => setPicker(i())}>
                  <Icon path={mdiFolderOutline} /> <span>{tg.path}</span>
                </button>
                <button type="button" class="btn ghost icon-only danger" title={t("Remove")} disabled={s.targets.length === 1} onClick={() => setS("targets", (ts) => ts.filter((x) => x.id !== tg.id))}>
                  <Icon path={mdiTrashCanOutline} />
                </button>
              </li>
            )}
          </For>
        </ul>
        <button type="button" class="btn ghost" onClick={addTarget}>
          <Icon path={mdiPlus} /> {t("Add destination")}
        </button>
      </section>

      <section class="card">
        <h2>{t("Limits")}</h2>
        <div class="grid">
          <label class="field">
            {t("Downloads at once")}
            <input class="input" type="number" min="1" max="8" value={s.concurrency} onInput={(e) => setS("concurrency", e.currentTarget.value)} />
          </label>
          <label class="field">
            {t("Rate limit")}
            <input class="input" placeholder={t("e.g. 5M, empty = none")} value={s.rate_limit} onInput={(e) => setS("rate_limit", e.currentTarget.value)} />
          </label>
          <label class="field">
            {t("Device cache (GB)")}
            <input class="input" type="number" min="0" step="1" value={s.cache_gb} onInput={(e) => setS("cache_gb", e.currentTarget.value)} />
          </label>
        </div>
        <p class="hint">{t("Files sent to a device stay here for history; the oldest go first.")}</p>
      </section>

      <section class="card">
        <h2>{t("Cookies")}</h2>
        <p class="hint">{t("For age-gated or members-only videos. Export cookies.txt from your browser.")}</p>
        <div class="row">
          <label class="btn ghost">
            <Icon path={mdiUpload} /> {t("Upload cookies.txt")}
            <input type="file" accept=".txt,text/plain" hidden onChange={(e) => cookies(e.currentTarget.files[0])} />
          </label>
          <Show when={s.cookies}>
            <span class="ok"><Icon path={mdiCheck} /> {t("Cookies set")}</span>
            <button type="button" class="btn ghost icon-only danger" title={t("Remove")} onClick={() => api("/cookies", { method: "DELETE" }).then(applied)}>
              <Icon path={mdiClose} />
            </button>
          </Show>
        </div>
      </section>

      <section class="card">
        <h2>{t("Advanced")}</h2>
        <div class="grid">
          <label class="field wide">
            {t("Extra yt-dlp arguments")}
            <input class="input mono" placeholder="--sponsorblock-remove sponsor" value={s.extra_args} onInput={(e) => setS("extra_args", e.currentTarget.value)} />
          </label>
          <label class="field">
            {t("Password")}
            <Show
              when={password() !== null || !s.password}
              fallback={
                <div class="row">
                  <span class="ok"><Icon path={mdiCheck} /> {t("Password set")}</span>
                  <button type="button" class="btn ghost small" onClick={() => setPassword("")}>{t("Change")}</button>
                </div>
              }
            >
              <input class="input" type="password" autocomplete="new-password" placeholder={t("Empty = no password")} value={password() || ""} onInput={(e) => setPassword(e.currentTarget.value)} />
            </Show>
          </label>
          <div class="field">
            yt-dlp {s.version}
            <button type="button" class="btn ghost" disabled={updating()} onClick={update}>
              <Icon path={mdiUpdate} class={updating() ? "spin" : ""} /> {updating() ? t("Updating…") : t("Update yt-dlp")}
            </button>
          </div>
        </div>
      </section>

      <div class="savebar">
        <button class="btn primary">{t("Save")}</button>
      </div>

      <Show when={picker() !== null}>
        <FolderPicker start={s.targets[picker()]?.path || s.root} onPick={(p) => {
          const i = picker();
          setS("targets", i, "path", p);
          if (!s.targets[i].name) setS("targets", i, "name", p.split("/").pop());
          setPicker(null);
        }} onClose={() => setPicker(null)} />
      </Show>
    </form>
  );
}

function FolderPicker(p) {
  const [dir, setDir] = createSignal(null);
  const open = (path) => api("/browse?path=" + encodeURIComponent(path)).then(setDir, () => api("/browse").then(setDir));
  open(p.start);

  async function mkdir() {
    const name = prompt(t("New folder"));
    if (!name) return;
    try {
      const r = await api("/mkdir", { method: "POST", body: { path: dir().path, name } });
      open(r.path);
    } catch (e) {
      say(e.message, true);
    }
  }

  return (
    <div class="modal" onClick={(e) => e.target === e.currentTarget && p.onClose()}>
      <div class="picker card">
        <Show when={dir()}>
          {(d) => (
            <>
              <header>
                <button type="button" class="btn ghost icon-only" disabled={!d().parent} onClick={() => open(d().parent)} title={t("Back")}>
                  <Icon path={mdiArrowUp} />
                </button>
                <code>{d().path}</code>
                <button type="button" class="btn ghost icon-only" onClick={mkdir} title={t("New folder")}>
                  <Icon path={mdiFolderPlusOutline} />
                </button>
              </header>
              <ul>
                <For each={d().dirs}>
                  {(name) => (
                    <li>
                      <button type="button" onClick={() => open(d().path + "/" + name)}>
                        <Icon path={mdiFolderOutline} /> {name}
                      </button>
                    </li>
                  )}
                </For>
              </ul>
              <footer>
                <button type="button" class="btn ghost" onClick={p.onClose}>{t("Cancel")}</button>
                <button type="button" class="btn primary" onClick={() => p.onPick(d().path)}>{t("Use this folder")}</button>
              </footer>
            </>
          )}
        </Show>
      </div>
    </div>
  );
}
