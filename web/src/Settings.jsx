import { createSignal, createEffect, on, For, Show } from "solid-js";
import { createStore, reconcile, unwrap } from "solid-js/store";
import { mdiPlus, mdiTrashCanOutline, mdiFolderOutline, mdiFolderPlusOutline, mdiArrowUp, mdiUpload, mdiUpdate, mdiCheck, mdiClose, mdiStar } from "@mdi/js";
import { api, say } from "./api";
import { settings, setSettings } from "./state";
import { t, lang, switchLang } from "./i18n";
import { Icon, Seg, Modal, ask } from "./ui";
import { FormatPicks } from "./Grab";

const EDITABLE = ["targets", "default_target", "preset", "template", "sub_langs", "concurrency", "rate_limit", "extra_args", "cache_gb"];

export default function Settings() {
  // edit a copy and save it shortly after each change; the shared settings follow on success
  const [s, setS] = createStore(structuredClone(Object.fromEntries(EDITABLE.map((k) => [k, unwrap(settings)[k]]))));
  const [saved, setSaved] = createSignal(false);
  const [password, setPassword] = createSignal("");
  const [updating, setUpdating] = createSignal(false);
  const [picker, setPicker] = createSignal(null); // index of the destination being picked, -1 for a new one

  let timer;
  createEffect(
    on(
      () => JSON.stringify(s), // reads every field, so any edit triggers this
      (snapshot) => {
        setSaved(false);
        clearTimeout(timer);
        timer = setTimeout(() => save(JSON.parse(snapshot)), 600);
      },
      { defer: true },
    ),
  );

  async function save(body) {
    body.concurrency = Math.min(Math.max(+body.concurrency || 1, 1), 8);
    body.cache_gb = Math.max(+body.cache_gb || 0, 0);
    try {
      setSettings(reconcile(await api("/settings", { method: "PUT", body })));
      setSaved(true);
    } catch (e) {
      say(e.message, true);
    }
  }

  async function setPw(pw) {
    try {
      setSettings(reconcile(await api("/settings", { method: "PUT", body: { new_password: pw } })));
      setPassword("");
      say(pw ? t("Password set") : t("Password removed"));
    } catch (e) {
      say(e.message, true);
    }
  }

  async function removeTarget(tg) {
    if (!(await ask({ title: t("Remove this destination?"), text: t("The folder and its files stay where they are."), ok: t("Remove"), danger: true }))) return;
    setS("targets", (ts) => ts.filter((x) => x.id !== tg.id));
    if (s.default_target === tg.id) setS("default_target", s.targets[0].id);
  }

  function picked(path) {
    const i = picker();
    setPicker(null);
    const name = path.split("/").pop();
    if (i === -1) setS("targets", (ts) => [...ts, { id: "t" + Date.now().toString(36), name, path }]);
    else setS("targets", i, { path, name: s.targets[i].name || name });
  }

  async function cookies(file) {
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    try {
      setSettings(reconcile(await api("/cookies", { method: "POST", body: fd })));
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
    <div class="settings">
      <header class="section-head">
        <h2>{t("Settings")}</h2>
        <span class="autosave" classList={{ on: saved() }}>
          <Icon path={mdiCheck} /> {t("Saved")}
        </span>
      </header>

      <section class="card">
        <h2>{t("General")}</h2>
        <div class="grid">
          <div class="field">
            {t("Language")}
            <Seg value={lang()} onChange={switchLang} options={[["en", "English"], ["de", "Deutsch"]]} />
          </div>
          <div class="field wide">
            {t("Default download")}
            <div class="row">
              <Seg value={s.preset.kind} onChange={(v) => setS("preset", "kind", v)} options={[["video", t("Video")], ["audio", t("Audio")]]} />
              <FormatPicks o={s.preset} set={(k, v) => setS("preset", k, v)} />
            </div>
          </div>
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
        <p class="hint">{t("Where downloads are saved. You pick one each time; the default (★) is preselected. “This device” is always there too: the file goes straight to your browser.")}</p>
        <ul class="targets">
          <For each={s.targets}>
            {(tg, i) => (
              <li class="target" classList={{ default: s.default_target === tg.id }}>
                <span class="tile"><Icon path={mdiFolderOutline} /></span>
                <div class="info">
                  <input class="name" value={tg.name} placeholder={t("Name")} aria-label={t("Name")} onInput={(e) => setS("targets", i(), "name", e.currentTarget.value)} />
                  <button type="button" class="path" onClick={() => setPicker(i())} title={t("Change folder")}>
                    {tg.path}
                  </button>
                </div>
                <Show
                  when={s.default_target === tg.id}
                  fallback={
                    <button type="button" class="btn ghost small" onClick={() => setS("default_target", tg.id)}>
                      {t("Make default")}
                    </button>
                  }
                >
                  <span class="pill"><Icon path={mdiStar} /> {t("Default")}</span>
                </Show>
                <button type="button" class="btn ghost icon-only danger" title={t("Remove")} disabled={s.targets.length === 1} onClick={() => removeTarget(tg)}>
                  <Icon path={mdiTrashCanOutline} />
                </button>
              </li>
            )}
          </For>
        </ul>
        <button type="button" class="btn ghost" onClick={() => setPicker(-1)}>
          <Icon path={mdiPlus} /> {t("Add destination")}
        </button>
        <p class="hint small">
          {t("Folders come from")} <code>{settings.root}</code> {t("in the container. To offer more host folders, mount them there in compose.yml, e.g.")} <code>/path/to/music:{settings.root}/music</code>
        </p>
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
          <Show when={settings.cookies}>
            <span class="ok"><Icon path={mdiCheck} /> {t("Cookies set")}</span>
            <button type="button" class="btn ghost icon-only danger" title={t("Remove")} onClick={() => api("/cookies", { method: "DELETE" }).then((r) => setSettings(reconcile(r)))}>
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
          <div class="field">
            {t("Password")}
            <form class="row nowrap" onSubmit={(e) => (e.preventDefault(), password() && setPw(password()))}>
              <input class="input" type="password" autocomplete="new-password" placeholder={settings.password ? "••••••" : t("No password")} value={password()} onInput={(e) => setPassword(e.currentTarget.value)} />
              <Show when={password()}>
                <button class="btn primary small">{t("Set")}</button>
              </Show>
              <Show when={settings.password && !password()}>
                <button type="button" class="btn ghost small danger" onClick={() => setPw("")}>{t("Remove")}</button>
              </Show>
            </form>
          </div>
          <div class="field">
            yt-dlp {settings.version}
            <button type="button" class="btn ghost" disabled={updating()} onClick={update}>
              <Icon path={mdiUpdate} class={updating() ? "spin" : ""} /> {updating() ? t("Updating…") : t("Update yt-dlp")}
            </button>
          </div>
        </div>
      </section>

      <Show when={picker() !== null}>
        <FolderPicker start={s.targets[picker()]?.path || settings.root} onPick={picked} onClose={() => setPicker(null)} />
      </Show>
    </div>
  );
}

function FolderPicker(p) {
  const [dir, setDir] = createSignal(null);
  const open = (path) => api("/browse?path=" + encodeURIComponent(path)).then(setDir, () => api("/browse").then(setDir));
  open(p.start);

  async function mkdir() {
    const name = await ask({ title: t("New folder"), value: "" });
    if (!name) return;
    try {
      const r = await api("/mkdir", { method: "POST", body: { path: dir().path, name } });
      open(r.path);
    } catch (e) {
      say(e.message, true);
    }
  }

  return (
    <Modal onClose={p.onClose} class="picker">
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
              <For each={d().dirs} fallback={<li class="hint">{t("No subfolders")}</li>}>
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
    </Modal>
  );
}
