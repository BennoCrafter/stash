import { For, Show } from "solid-js";
import { mdiClose, mdiTrashCanOutline, mdiCheck, mdiAlertCircleOutline, mdiDownload, mdiTrayFull, mdiFileVideoOutline, mdiTextBoxOutline, mdiFileRemoveOutline, mdiRefresh } from "@mdi/js";
import { api, say, bytes, duration, saveToDevice, explain, setDetails } from "./api";
import { jobs, setJobs, removeJob, setPlaying, justDone } from "./state";
import { t } from "./i18n";
import { Icon } from "./ui";
import Row, { vanish } from "./Row";

const act = (path, method = "POST") => api(path, { method }).catch((e) => say(e.message, true));
// the friendly line on top, then the raw error and yt-dlp's log
const showLog = (j) => setDetails({ title: j.title || j.url, text: [j.error, j.log].filter(Boolean).join("\n\n") });
// "Gelöscht" once a finished job's files are gone, "2 von 5 gelöscht" for part of a playlist
function statusText(j) {
  if (j.status === "running" && j.progress >= 0.999) return t("processing");
  if (j.status === "done" && j.missing) return j.missing >= j.nfiles ? t("Deleted") : t("{a} of {b} deleted").replace("{a}", j.missing).replace("{b}", j.nfiles);
  return t(j.status);
}

// same link, same options, as a new job on top; the old row slides out
async function again(j) {
  try {
    await api(`/jobs/${j.id}/again`, { method: "POST" });
    vanish(["job-" + j.id], () => removeJob(j.id));
  } catch (e) {
    say(e.message, true);
  }
}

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
                class={"job " + j.status + (j.status === "done" && j.files.length === 0 ? " gone" : "")}
                thumbs={[j.thumb, j.files[0] && `/api/files/${j.files[0].id}/thumb`]}
                fallback={mdiFileVideoOutline}
                title={j.title || j.url}
                tip={j.url}
                onOpen={file(j) ? () => setPlaying(file(j)) : undefined}
                meta={
                  <>
                    <span class="status">
                      <Show when={j.status === "done" && !j.missing}><Icon path={mdiCheck} /></Show>
                      <Show when={j.status === "done" && j.missing}><Icon path={mdiFileRemoveOutline} /></Show>
                      <Show when={j.status === "error"}><Icon path={mdiAlertCircleOutline} /></Show>
                      {statusText(j)}
                    </span>
                    <Show when={j.status === "running" && j.progress < 0.999}>
                      <span>{Math.round(j.progress * 100)}%</span>
                      <Show when={j.speed}><span>{bytes(j.speed)}/s</span></Show>
                      <Show when={j.eta}><span>{duration(j.eta)}</span></Show>
                    </Show>
                    <Show when={j.item}><span>{j.item}</span></Show>
                    <span>{j.opts.target === "device" ? t("This device") : j.opts.kind === "audio" ? j.opts.audio_format?.toUpperCase() : j.opts.quality && (j.opts.quality === "best" ? t("Best") : j.opts.quality + "p")}</span>
                  </>
                }
                actions={[
                  j.status === "done" && j.files.length === 1 && { icon: mdiDownload, label: t("Save to device"), run: () => saveToDevice(j.files[0].id) },
                  busy(j) && { icon: mdiClose, label: t("Cancel"), run: () => act(`/jobs/${j.id}/cancel`) },
                  // only where there's nothing (left) to keep: failed, cancelled, or the files are gone
                  (j.status === "error" || j.status === "cancelled" || (j.status === "done" && j.missing)) && { icon: mdiRefresh, label: t("Download again"), run: () => again(j) },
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
                <Show when={busy(j) || (j.status === "done" && justDone().has(j.id))}>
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
