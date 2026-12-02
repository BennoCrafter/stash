import { createSignal } from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import { api, saveToDevice } from "./api";

export const [jobs, setJobs] = createStore([]);
export const [settings, setSettings] = createStore({ targets: [], preset: {} });
// the file open in the player, from the queue or the library
export const [playing, setPlaying] = createSignal(null);
// the background being edited in Settings, shown live before it is saved
export const [draftBackground, setDraftBackground] = createSignal(null);

// Jobs started from this tab with "This device": their files get pushed to the browser when done.
const forDevice = new Set();
export const sendWhenDone = (id) => forDevice.add(id);

// jobs that finished while this page was open: only they show the bar filling up and fading out
export const [justDone, setJustDone] = createSignal(new Set());

function upsert(job) {
  const i = jobs.findIndex((j) => j.id === job.id);
  if (job.status === "done" && i >= 0 && jobs[i].status !== "done") setJustDone(new Set([...justDone(), job.id]));
  // reconcile keeps the row's identity, so a progress tick doesn't re-mount (and re-animate) it
  if (i < 0) setJobs((js) => [job, ...js]);
  else setJobs(i, reconcile(job));
  if (job.status === "done" && forDevice.delete(job.id)) job.files.forEach((f) => saveToDevice(f.id));
}

export async function load() {
  setSettings(reconcile(await api("/settings")));
  setJobs(reconcile(await api("/jobs")));
  const es = new EventSource("/api/events");
  es.onmessage = (e) => upsert(JSON.parse(e.data));
  // the browser reconnects by itself; refetch so nothing missed in between is lost
  es.onopen = () => api("/jobs").then((js) => setJobs(reconcile(js)));
}

export function removeJob(id) {
  setJobs((js) => js.filter((j) => j.id !== id));
}
