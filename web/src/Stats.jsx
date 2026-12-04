import { createResource, createSignal, For, Show } from "solid-js";
import { mdiCheck, mdiAlertCircleOutline, mdiCancel, mdiProgressDownload } from "@mdi/js";
import { api, bytes } from "./api";
import { settings, jobs } from "./state";
import { t, lang } from "./i18n";
import { Icon, Seg } from "./ui";

const hours = (s) => {
  const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60);
  return h ? `${h} h ${m} min` : `${m} min`;
};

/** Horizontal bars: label, a bar sized to the largest value, the value as text. One hue unless a row brings its own. */
function HBars(p) {
  const max = () => Math.max(1, ...p.rows.map((r) => r.value));
  return (
    <Show when={p.rows.some((r) => r.value)} fallback={<p class="empty small">{t("Nothing yet.")}</p>}>
      <ul class="hbars">
        <For each={p.rows}>
          {(r) => (
            <li title={`${r.label}: ${r.text}`}>
              <span class="hb-label">
                <Show when={r.icon}>
                  <Icon path={r.icon} />
                </Show>
                {r.label}
              </span>
              <span class="hb-track">
                <i style={{ width: (r.value / max()) * 100 + "%", background: r.color }} />
              </span>
              <span class="hb-value">{r.text}</span>
            </li>
          )}
        </For>
      </ul>
    </Show>
  );
}

/** Downloads over time: one bar per day (or month), hover (or tap) shows its date and count. */
function Days(p) {
  const [hover, setHover] = createSignal(null);
  const max = () => Math.max(1, ...p.values);
  const date = (i) => p.date(i);
  return (
    <div class="days">
      <span class="days-max">{max()}</span>
      <div class="days-plot" onMouseLeave={() => setHover(null)}>
        <For each={p.values}>
          {(v, i) => (
            <button type="button" class="day" onMouseEnter={() => setHover(i())} onFocus={() => setHover(i())} onClick={() => setHover(i())} aria-label={`${date(i())}: ${v}`}>
              <i style={{ height: (v / max()) * 100 + "%" }} classList={{ zero: !v, on: hover() === i() }} />
            </button>
          )}
        </For>
        <Show when={hover() !== null}>
          <span class="tip" style={{ left: ((hover() + 0.5) / p.values.length) * 100 + "%" }}>
            <b>{p.values[hover()]}</b> {p.values[hover()] === 1 ? t("download") : t("downloads")} · {date(hover())}
          </span>
        </Show>
      </div>
      <div class="days-axis">
        <span>{date(0)}</span>
        <Show when={p.values.length > 2}>
          <span>{date(Math.floor(p.values.length / 2))}</span>
        </Show>
        <span>{p.last || date(p.values.length - 1)}</span>
      </div>
    </div>
  );
}

export default function Stats() {
  // fresh numbers whenever a job finishes
  const [s] = createResource(() => jobs.filter((j) => j.status === "done").length + 1, () => api("/stats"));
  const [range, setRange] = createSignal("30");
  const placeName = (id) => (id === "device" ? t("This device") : settings.targets.find((tg) => tg.id === id)?.name || id);

  return (
    <Show when={s()}>
      {(d) => (
        <section class="stats">
          <div class="kpis">
            <div class="kpi">
              <span>{t("Downloads")}</span>
              <b>{d().files}</b>
              <small>{d().here} {t("still there")}</small>
            </div>
            <div class="kpi">
              <span>{t("Space used")}</span>
              <b>{bytes(d().used) || "0 B"}</b>
              <small>{t("in the library")}</small>
            </div>
            <div class="kpi">
              <span>{t("Playing time")}</span>
              <b>{hours(d().seconds)}</b>
              <small>{t("of video and audio")}</small>
            </div>
            <div class="kpi">
              <span>{t("Average size")}</span>
              <b>{bytes(d().here ? d().used / d().here : 0) || "0 B"}</b>
              <small>{t("per file")}</small>
            </div>
          </div>

          <div class="card">
            <div class="card-head">
              <h2>{range() === "30" ? t("Downloads per day") : t("Downloads per month")}</h2>
              <Seg value={range()} onChange={setRange} options={[["30", t("Last 30 days")], ["all", t("All time")]]} />
            </div>
            <Show when={range() === "30"} fallback={
                <Show when={d().per_month.length} fallback={<p class="empty small">{t("Nothing yet.")}</p>}>
                  <Days
                    values={d().per_month.map(([, n]) => n)}
                    date={(i) => {
                      const [y, m] = d().per_month[i][0].split("-");
                      return new Date(y, m - 1).toLocaleDateString(lang(), { month: "short", year: "numeric" });
                    }}
                  />
                </Show>
              }>
              <Days values={d().per_day} last={t("Today")} date={(i) => new Date((d().first_day + i * 86400) * 1000).toLocaleDateString(lang(), { day: "numeric", month: "short" })} />
            </Show>
          </div>

          <div class="stat-grid">
            <div class="card">
              <h2>{t("Sources")}</h2>
              <HBars
                rows={(() => {
                  const top = d().sources.slice(0, 6), rest = d().sources.slice(6).reduce((n, [, c]) => n + c, 0);
                  return [...top.map(([name, c]) => ({ label: name === "?" ? t("Unknown") : name, value: c, text: c })), ...(rest ? [{ label: t("Other"), value: rest, text: rest }] : [])];
                })()}
              />
            </div>
            <div class="card">
              <h2>{t("Video and audio")}</h2>
              <HBars
                rows={[
                  { label: t("Video"), value: d().kinds.video.count, text: `${d().kinds.video.count} · ${bytes(d().kinds.video.bytes) || "0 B"}` },
                  { label: t("Audio"), value: d().kinds.audio.count, text: `${d().kinds.audio.count} · ${bytes(d().kinds.audio.bytes) || "0 B"}` },
                ]}
              />
            </div>
            <div class="card">
              <h2>{t("Space per destination")}</h2>
              <HBars rows={Object.entries(d().places).map(([id, n]) => ({ label: placeName(id), value: n, text: bytes(n) || "0 B" }))} />
            </div>
            <div class="card">
              <h2>{t("Jobs")}</h2>
              {/* status colours, always with icon and word */}
              <HBars
                rows={[
                  { label: t("done"), icon: mdiCheck, value: d().outcomes.done || 0, text: d().outcomes.done || 0, color: "var(--ok)" },
                  { label: t("error"), icon: mdiAlertCircleOutline, value: d().outcomes.error || 0, text: d().outcomes.error || 0, color: "var(--error)" },
                  { label: t("cancelled"), icon: mdiCancel, value: d().outcomes.cancelled || 0, text: d().outcomes.cancelled || 0, color: "rgba(255,255,255,0.4)" },
                  { label: t("In the queue"), icon: mdiProgressDownload, value: (d().outcomes.queued || 0) + (d().outcomes.running || 0), text: (d().outcomes.queued || 0) + (d().outcomes.running || 0), color: "var(--accent)" },
                ]}
              />
            </div>
          </div>
        </section>
      )}
    </Show>
  );
}
