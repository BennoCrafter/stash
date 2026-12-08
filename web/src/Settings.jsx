import { createSignal, createEffect, on, onCleanup, For, Show, Switch, Match } from "solid-js";
import { createStore, reconcile, unwrap } from "solid-js/store";
import { mdiPlus, mdiTrashCanOutline, mdiFolderOutline, mdiFolderPlusOutline, mdiArrowUp, mdiUpload, mdiUpdate, mdiCheck, mdiClose, mdiStar } from "@mdi/js";
import { api, say } from "./api";
import { settings, setSettings, setDraftBackground } from "./state";
import Backgrounds from "./Backgrounds";
import { t, lang, switchLang } from "./i18n";
import { Icon, Seg, Modal, Dropdown, Toggle, ask, closeTop } from "./ui";
import { FormatPicker } from "./Grab";

// [English, German] from the server's field list
const L = (x) => (Array.isArray(x) ? x[lang() === "de" ? 1 : 0] : x);

/** One plain setting, drawn from its entry in the server's FIELDS list (store.py). */
function Field(p) {
  const f = p.f;
  const set = (v) => p.set(f.key, v);
  return (
    <div class={"field" + (f.wide ? " wide" : "")}>
      <label for={"f-" + f.key}>{L(f.label)}</label>
      <Switch fallback={<input id={"f-" + f.key} class={"input" + (f.mono ? " mono" : "")} type={f.secret ? "password" : "text"} autocomplete={f.secret ? "off" : undefined} value={p.value ?? ""} placeholder={L(f.placeholder) || ""} onInput={(e) => set(e.currentTarget.value)} />}>
        <Match when={f.type === "number"}>
          <input id={"f-" + f.key} class="input" type="number" min={f.min} max={f.max} value={p.value} onInput={(e) => set(e.currentTarget.value)} />
        </Match>
        <Match when={f.type === "select"}>
          <Dropdown value={p.value} onChange={set} options={f.options.map(([v, l]) => [v, L(l)])} />
        </Match>
        <Match when={f.type === "toggle"}>
          <Toggle checked={p.value} onChange={set} />
        </Match>
      </Switch>
      <Show when={f.hint}>
        <small class="field-hint">{L(f.hint)}</small>
      </Show>
    </div>
  );
}

const Fields = (p) => <For each={settings.fields.filter((f) => f.section === p.section)}>{(f) => <Field f={f} value={p.s[f.key]} set={p.set} />}</For>;

export default function Settings() {
  // edit a copy and save it shortly after each change; the shared settings follow on success
  const keys = ["targets", "default_target", "preset", "background", "layout", ...settings.fields.map((f) => f.key)];
  const [s, setS] = createStore(structuredClone(Object.fromEntries(keys.map((k) => [k, unwrap(settings)[k]]))));
  const [password, setPassword] = createSignal("");
  const [updating, setUpdating] = createSignal(false);
  const [picker, setPicker] = createSignal(null); // index of the destination being picked, -1 for a new one

  // the page shows the background being edited right away
  setDraftBackground(s.background);
  onCleanup(() => setDraftBackground(null));

  let timer;
  createEffect(
    on(
      () => JSON.stringify(s), // reads every field, so any edit triggers this
      (snapshot) => {
        clearTimeout(timer);
        timer = setTimeout(() => save(JSON.parse(snapshot)), 600);
      },
      { defer: true },
    ),
  );

  async function save(body) {
    try {
      setSettings(reconcile(await api("/settings", { method: "PUT", body })));
      say(t("Saved"));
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

      <section class="card">
        <h2>{t("General")}</h2>
        <div class="grid">
          <div class="field wide">
            {t("Language")}
            <Seg value={lang()} onChange={switchLang} options={[["en", "English"], ["de", "Deutsch"]]} />
          </div>
          <div class="field wide">
            {t("Start page")}
            <div class="layouts">
              <For each={[["split", t("Side by side")], ["fixed", t("Form fixed")], ["scroll", t("Scrolls")]]}>
                {([v, label]) => (
                  <button type="button" class="layout-tile" classList={{ on: s.layout === v }} onClick={() => setS("layout", v)}>
                    {/* a tiny drawing of the page: form block and queue rows */}
                    <span class={"mini " + v}>
                      <i class="f" />
                      <i class="q" />
                      <i class="q" />
                      <i class="q" />
                    </span>
                    {label}
                  </button>
                )}
              </For>
            </div>
          </div>
          <div class="field wide">
            {t("Default download")}
            <FormatPicker o={s.preset} set={(k, v) => setS("preset", k, v)} />
          </div>
          <Fields section="general" s={s} set={setS} />
        </div>
      </section>

      <section class="card">
        <h2>{t("Background")}</h2>
        <Backgrounds value={s.background} set={(...a) => setS("background", ...a)} />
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
          <Fields section="limits" s={s} set={setS} />
        </div>
      </section>

      <section class="card">
        <h2>Jellyfin</h2>
        <p class="hint">
          {t("For “Send to Jellyfin” in the library: files move into")} <code>{settings.root}/jellyfin</code> {t("(movies/, shows/), named the way Jellyfin wants, and Jellyfin rescans.")}
        </p>
        <div class="grid">
          <Fields section="jellyfin" s={s} set={setS} />
        </div>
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
          <Fields section="advanced" s={s} set={setS} />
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
              <button type="button" class="btn ghost" onClick={closeTop}>{t("Cancel")}</button>
              <button type="button" class="btn primary" onClick={() => p.onPick(d().path)}>{t("Use this folder")}</button>
            </footer>
          </>
        )}
      </Show>
    </Modal>
  );
}
