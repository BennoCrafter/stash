import { createSignal } from "solid-js";

export const [needLogin, setNeedLogin] = createSignal(false);
export const [toast, setToast] = createSignal(null);

let toastTimer;
export function say(text, bad = false) {
  setToast({ text, bad });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => setToast(null), 3500);
}

export async function api(path, { method = "GET", body } = {}) {
  const opts = { method };
  if (body instanceof FormData) opts.body = body;
  else if (body !== undefined) {
    opts.body = JSON.stringify(body);
    opts.headers = { "Content-Type": "application/json" };
  }
  const r = await fetch("/api" + path, opts);
  if (r.status === 401) {
    setNeedLogin(true);
    throw new Error("login");
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.detail || r.statusText);
  return data;
}

export const bytes = (n) => {
  if (!n) return "";
  const u = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(Math.floor(Math.log(n) / Math.log(1000)), 4);
  return (n / 1000 ** i).toFixed(i > 1 ? 1 : 0) + " " + u[i];
};

export const duration = (s) => {
  if (!s) return "";
  s = Math.round(s);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`;
};

export function saveToDevice(fileId) {
  const a = document.createElement("a");
  a.href = `/api/files/${fileId}/raw?download=1`;
  a.download = "";
  a.click();
}
