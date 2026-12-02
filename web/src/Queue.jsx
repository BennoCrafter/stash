import { For, Show } from "solid-js";
import { mdiClose, mdiRefresh, mdiTrashCanOutline, mdiCheck, mdiAlertCircleOutline, mdiDownload, mdiTrayFull } from "@mdi/js";
import { api, say, bytes, saveToDevice } from "./api";
import { jobs, setJobs, removeJob } from "./state";
import { t } from "./i18n";
import { Icon } from "./ui";

const act = (path, method = "POST") => api(path, { method }).catch((e) => say(e.message, true));

export default function Queue() {
  const finished = () => jobs.some((j) => !["queued", "running"].includes(j.status));

  async function clear() {
    await act("/jobs", "DELETE");
    setJobs((js) => js.filter((j) => ["queued", "running"].includes(j.status)));
  }

  return (
    <section class="queue">
      <header class="section-head">
        <h2>{t("Queue")}</h2>
        <Show when={finished()}>
          <button class="btn ghost small" onClick={clear}>
            {t("Clear finished")}
          </button>
        </Show>
      </header>
      <Show when={jobs.length} fallback={<p class="empty"><Icon path={mdiTrayFull} /> {t("Nothing queued yet.")}</p>}>
        <ul class="jobs">
          <For each={jobs}>
            {(j) => (
              <li class={"job " + j.status}>
                <div class="thumb">
                  <Show when={j.thumb}>
                    <img src={j.thumb} alt="" loading="lazy" referrerpolicy="no-referrer" />
                  </Show>
                </div>
                <div class="body">
                  <div class="title" title={j.url}>{j.title || j.url}</div>
                  <div class="meta">
                    <span class="status">
                      <Show when={j.status === "done"}><Icon path={mdiCheck} /></Show>
                      <Show when={j.status === "error"}><Icon path={mdiAlertCircleOutline} /></Show>
                      {t(j.status)}
                    </span>
                    <Show when={j.status === "running"}>
                      <span>{Math.round(j.progress * 100)}%</span>
                      <Show when={j.item}><span>{j.item}</span></Show>
                      <Show when={j.speed}><span>{bytes(j.speed)}/s</span></Show>
                      <Show when={j.eta}><span>{Math.floor(j.eta / 60)}:{String(j.eta % 60).padStart(2, "0")}</span></Show>
                    </Show>
                    <span>{j.opts.target === "device" ? t("This device") : j.opts.kind === "audio" ? j.opts.audio_format : j.opts.quality && j.opts.quality + (j.opts.quality === "best" ? "" : "p")}</span>
                  </div>
                  <Show when={j.error}>
                    <div class="err">{j.error}</div>
                  </Show>
                  <Show when={j.status === "running" || j.status === "queued"}>
                    <div class="bar">
                      <i style={{ transform: `scaleX(${j.progress || 0})` }} />
                    </div>
                  </Show>
                </div>
                <div class="actions">
                  <Show when={j.status === "done" && j.files.length === 1}>
                    <button class="btn ghost icon-only" title={t("Save to device")} onClick={() => saveToDevice(j.files[0].id)}>
                      <Icon path={mdiDownload} />
                    </button>
                  </Show>
                  <Show when={j.status === "running" || j.status === "queued"}>
                    <button class="btn ghost icon-only" title={t("Cancel")} onClick={() => act(`/jobs/${j.id}/cancel`)}>
                      <Icon path={mdiClose} />
                    </button>
                  </Show>
                  <Show when={j.status === "error" || j.status === "cancelled"}>
                    <button class="btn ghost icon-only" title={t("Retry")} onClick={() => act(`/jobs/${j.id}/retry`)}>
                      <Icon path={mdiRefresh} />
                    </button>
                  </Show>
                  <Show when={j.status !== "running" && j.status !== "queued"}>
                    <button class="btn ghost icon-only" title={t("Remove")} onClick={() => act(`/jobs/${j.id}`, "DELETE").then(() => removeJob(j.id))}>
                      <Icon path={mdiTrashCanOutline} />
                    </button>
                  </Show>
                </div>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </section>
  );
}
