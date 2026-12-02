import { For, Show } from "solid-js";
import { mdiClose, mdiRefresh, mdiTrashCanOutline, mdiCheck, mdiAlertCircleOutline, mdiDownload, mdiTrayFull, mdiFileVideoOutline } from "@mdi/js";
import { api, say, bytes, saveToDevice } from "./api";
import { jobs, setJobs, removeJob, setPlaying } from "./state";
import { t } from "./i18n";
import { Icon, Thumb } from "./ui";

const act = (path, method = "POST") => api(path, { method }).catch((e) => say(e.message, true));
const busy = (j) => j.status === "queued" || j.status === "running";

export default function Queue() {
  async function clear() {
    await act("/jobs", "DELETE");
    setJobs((js) => js.filter(busy));
  }

  // a finished single-file job opens in the player, like a library row
  const file = (j) => j.status === "done" && j.files.length && { ...j.files[0], name: j.files[0].path.split("/").pop(), title: j.title, thumb: j.thumb };
  const own = (fn) => (e) => {
    e.stopPropagation();
    fn();
  };

  return (
    <section class="queue">
      <header class="section-head">
        <h2>{t("Queue")}</h2>
        <Show when={jobs.some((j) => !busy(j))}>
          <button class="btn ghost small" onClick={clear}>
            {t("Clear finished")}
          </button>
        </Show>
      </header>
      <Show when={jobs.length} fallback={<p class="empty"><Icon path={mdiTrayFull} /> {t("Nothing queued yet.")}</p>}>
        <ul class="jobs">
          <For each={jobs}>
            {(j) => (
              <li class={"job " + j.status} classList={{ openable: !!file(j) }} onClick={() => file(j) && setPlaying(file(j))}>
                <div class="thumb">
                  <Thumb srcs={[j.thumb, j.files[0] && `/api/files/${j.files[0].id}/thumb`]} fallback={mdiFileVideoOutline} />
                </div>
                <div class="body">
                  <div class="title" title={j.url}>{j.title || j.url}</div>
                  <div class="meta">
                    <span class="status">
                      <Show when={j.status === "done"}><Icon path={mdiCheck} /></Show>
                      <Show when={j.status === "error"}><Icon path={mdiAlertCircleOutline} /></Show>
                      {j.status === "running" && j.progress >= 0.999 ? t("processing") : t(j.status)}
                    </span>
                    <Show when={j.status === "running" && j.progress < 0.999}>
                      <span>{Math.round(j.progress * 100)}%</span>
                      <Show when={j.speed}><span>{bytes(j.speed)}/s</span></Show>
                      <Show when={j.eta}><span>{Math.floor(j.eta / 60)}:{String(j.eta % 60).padStart(2, "0")}</span></Show>
                    </Show>
                    <Show when={j.item}><span>{j.item}</span></Show>
                    <span>{j.opts.target === "device" ? t("This device") : j.opts.kind === "audio" ? j.opts.audio_format?.toUpperCase() : j.opts.quality && (j.opts.quality === "best" ? t("Best") : j.opts.quality + "p")}</span>
                  </div>
                  <Show when={j.error}>
                    <div class="err">{j.error}</div>
                  </Show>
                  {/* stays through "done" so it visibly fills up, then fades out (CSS) */}
                  <Show when={busy(j) || j.status === "done"}>
                    <div class="bar">
                      <i style={{ transform: `scaleX(${j.status === "done" ? 1 : j.progress || 0})` }} />
                    </div>
                  </Show>
                </div>
                <div class="actions">
                  <Show when={j.status === "done" && j.files.length === 1}>
                    <button class="btn ghost icon-only" title={t("Save to device")} onClick={own(() => saveToDevice(j.files[0].id))}>
                      <Icon path={mdiDownload} />
                    </button>
                  </Show>
                  <Show when={busy(j)}>
                    <button class="btn ghost icon-only" title={t("Cancel")} onClick={own(() => act(`/jobs/${j.id}/cancel`))}>
                      <Icon path={mdiClose} />
                    </button>
                  </Show>
                  <Show when={j.status === "error" || j.status === "cancelled"}>
                    <button class="btn ghost icon-only" title={t("Retry")} onClick={own(() => act(`/jobs/${j.id}/retry`))}>
                      <Icon path={mdiRefresh} />
                    </button>
                  </Show>
                  <Show when={!busy(j)}>
                    <button class="btn ghost icon-only" title={t("Remove")} onClick={own(() => act(`/jobs/${j.id}`, "DELETE").then(() => removeJob(j.id)))}>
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
