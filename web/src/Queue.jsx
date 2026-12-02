import { For, Show } from "solid-js";
import { mdiClose, mdiRefresh, mdiTrashCanOutline, mdiCheck, mdiAlertCircleOutline, mdiDownload, mdiTrayFull, mdiFileVideoOutline, mdiTextBoxOutline } from "@mdi/js";
import { api, say, bytes, saveToDevice, explain, setDetails } from "./api";
import { jobs, setJobs, removeJob, setPlaying } from "./state";
import { t } from "./i18n";
import { Icon } from "./ui";
import Row, { vanish } from "./Row";

const act = (path, method = "POST") => api(path, { method }).catch((e) => say(e.message, true));
// the friendly line on top, then the raw error and yt-dlp's log
const showLog = (j) => setDetails({ title: j.title || j.url, text: [j.error, j.log].filter(Boolean).join("\n\n") });
const busy = (j) => j.status === "queued" || j.status === "running";

export default function Queue() {
  async function clear() {
    await act("/jobs", "DELETE");
    vanish(jobs.filter((j) => !busy(j)).map((j) => "job-" + j.id), () => setJobs((js) => js.filter(busy)));
  }

  // a finished job opens its (first) file in the player, like a library row
  const file = (j) => j.status === "done" && j.files.length && { ...j.files[0], name: j.files[0].path.split("/").pop(), title: j.title, thumb: j.thumb };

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
        <ul class="items">
          <For each={jobs}>
            {(j) => (
              <Row
                key={"job-" + j.id}
                class={"job " + j.status}
                thumbs={[j.thumb, j.files[0] && `/api/files/${j.files[0].id}/thumb`]}
                fallback={mdiFileVideoOutline}
                title={j.title || j.url}
                tip={j.url}
                onOpen={file(j) ? () => setPlaying(file(j)) : undefined}
                meta={
                  <>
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
                  </>
                }
                actions={[
                  j.status === "done" && j.files.length === 1 && { icon: mdiDownload, label: t("Save to device"), run: () => saveToDevice(j.files[0].id) },
                  busy(j) && { icon: mdiClose, label: t("Cancel"), run: () => act(`/jobs/${j.id}/cancel`) },
                  (j.status === "error" || j.status === "cancelled") && { icon: mdiRefresh, label: t("Retry"), run: () => act(`/jobs/${j.id}/retry`) },
                  j.log && { icon: mdiTextBoxOutline, label: t("Details"), run: () => showLog(j) },
                  !busy(j) && { icon: mdiTrashCanOutline, label: t("Remove"), run: () => act(`/jobs/${j.id}`, "DELETE").then(() => vanish(["job-" + j.id], () => removeJob(j.id))), danger: true },
                ].filter(Boolean)}
              >
                <Show when={j.error}>
                  <div class="err">
                    {explain(j.error)}{" "}
                    <button class="link" onClick={(e) => (e.stopPropagation(), showLog(j))}>{t("Details")}</button>
                  </div>
                </Show>
                {/* stays through "done" so it visibly fills up, then fades out (CSS) */}
                <Show when={busy(j) || j.status === "done"}>
                  <div class="bar">
                    <i style={{ transform: `scaleX(${j.status === "done" ? 1 : j.progress || 0})` }} />
                  </div>
                </Show>
              </Row>
            )}
          </For>
        </ul>
      </Show>
    </section>
  );
}
