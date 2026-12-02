import { createSignal, onMount, Show, Switch, Match, onCleanup } from "solid-js";
import { mdiTrayArrowDown, mdiPlayBoxMultipleOutline, mdiCogOutline, mdiChartBoxOutline } from "@mdi/js";
import { api, needLogin, setNeedLogin, toast, say, setDetails } from "./api";
import { load, jobs, playing, setPlaying, settings, draftBackground } from "./state";
import { Backdrop, find } from "./background";
import { t, lang, switchLang } from "./i18n";
import { Icon, Dialogs, Details } from "./ui";
import Player from "./Player";
import Grab from "./Grab";
import Library from "./Library";
import Settings from "./Settings";
import Stats from "./Stats";

const TABS = [
  ["grab", "Grab", mdiTrayArrowDown],
  ["library", "Library", mdiPlayBoxMultipleOutline],
  ["stats", "Statistics", mdiChartBoxOutline],
  ["settings", "Settings", mdiCogOutline],
];

export default function App() {
  const tabFromHash = () => (TABS.some(([id]) => "#" + id === location.hash) ? location.hash.slice(1) : "grab");
  const [tab, setTab] = createSignal(tabFromHash());
  const [ready, setReady] = createSignal(false);
  const [scrolled, setScrolled] = createSignal(false);

  const start = () => load().then(() => setReady(true), (e) => e.message !== "login" && say(e.message, true));
  onMount(() => {
    switchLang(lang());
    start();
    const onHash = () => setTab(tabFromHash());
    const onScroll = () => setScrolled(scrollY > 8);
    addEventListener("hashchange", onHash);
    addEventListener("scroll", onScroll, { passive: true });
    onCleanup(() => (removeEventListener("hashchange", onHash), removeEventListener("scroll", onScroll)));
  });

  const active = () => jobs.filter((j) => j.status === "running" || j.status === "queued").length;

  const background = () => {
    const b = draftBackground() || settings.background;
    return find(b?.selected, b?.list);
  };

  return (
    <>
      <Backdrop bg={background()} class="page-bg" />
      <header class="top" classList={{ scrolled: scrolled() }}>
        <a class="brand" href="#grab">
          <img src="/icon.svg" alt="" /> Stash
        </a>
        <nav>
          {TABS.map(([id, label, icon]) => (
            <a href={"#" + id} classList={{ on: tab() === id }} aria-current={tab() === id ? "page" : undefined}>
              <Icon path={icon} />
              <span>{t(label)}</span>
              {id === "grab" && <Show when={active()}><b class="badge">{active()}</b></Show>}
            </a>
          ))}
        </nav>
      </header>

      <main>
        <Show when={!needLogin()} fallback={<Login onDone={() => (setNeedLogin(false), start())} />}>
          <Show when={ready()}>
            <div class="view" data-tab={tab()} data-layout={settings.layout || "fixed"}>
              <Switch>
                <Match when={tab() === "grab"}><Grab /></Match>
                <Match when={tab() === "library"}><Library /></Match>
                <Match when={tab() === "stats"}><Stats /></Match>
                <Match when={tab() === "settings"}><Settings /></Match>
              </Switch>
            </div>
          </Show>
        </Show>
      </main>

      <Show when={playing()} keyed>{(f) => <Player file={f} onClose={() => setPlaying(null)} />}</Show>
      <Dialogs />
      <Details />

      <Show when={toast()}>
        {(m) => (
          <div class="toast" classList={{ bad: m().bad, more: !!m().raw }} role="status" onClick={() => m().raw && setDetails({ title: m().text, text: m().raw })}>
            {m().text}
            <Show when={m().raw}>
              <span class="toast-more">{t("Details")}</span>
            </Show>
          </div>
        )}
      </Show>
    </>
  );
}

function Login(p) {
  const [pw, setPw] = createSignal("");
  async function submit(e) {
    e.preventDefault();
    try {
      await api("/login", { method: "POST", body: { password: pw() } });
      p.onDone();
    } catch (err) {
      say(err.message, true);
    }
  }
  return (
    <form class="card login" onSubmit={submit}>
      <img src="/icon.svg" alt="" />
      <input class="input big" type="password" autocomplete="current-password" placeholder={t("Password")} value={pw()} onInput={(e) => setPw(e.currentTarget.value)} autofocus />
      <button class="btn primary">{t("Log in")}</button>
    </form>
  );
}
