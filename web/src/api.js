import { createSignal } from "solid-js";
import { t } from "./i18n";

export const [needLogin, setNeedLogin] = createSignal(false);
export const [toast, setToast] = createSignal(null);
// raw error text + log, shown in a modal from a toast or a failed job
export const [details, setDetails] = createSignal(null);

// yt-dlp and server errors, in words people understand; the raw text stays one click away
const ERRORS = [
  [/requested format is not available|no video formats/i, "This quality or format isn't available for this link. Try “Best” or Audio."],
  [/unsupported url/i, "This site or link isn't supported."],
  [/sign in|log ?in|cookies|members[- ]only|age[- ]restricted|confirm your age/i, "This needs a login. Upload your browser cookies in Settings."],
  [/private video|is private/i, "This video is private."],
  [/not available in your country|geo.?restrict|blocked/i, "This isn't available in this country."],
  [/video unavailable|has been removed|no longer available/i, "This video is no longer available."],
  [/http error 404|not found/i, "Nothing found at this link. Is it still valid?"],
  [/http error 429|too many requests/i, "The site is limiting requests. Try again in a while."],
  [/http error 403|forbidden/i, "The site refused the download. Updating yt-dlp in Settings often helps."],
  [/timed out|connection|network|getaddrinfo|name resolution|unreachable/i, "Couldn't reach the site. Check the connection."],
  [/no space left/i, "The disk is full."],
  [/ffmpeg|postprocessing|conversion failed/i, "Converting the file failed."],
  [/not a link/i, "That doesn't look like a link."],
  [/clip/i, null], // our own messages are already readable
];

export function explain(raw) {
  raw = String(raw || "");
  const hit = ERRORS.find(([re]) => re.test(raw));
  if (hit) return hit[1] ? t(hit[1]) : raw;
  // unknown: short plain messages pass, anything technical gets the generic line
  const technical = !raw || raw.length > 100 || /error|exception|traceback|\[\w+\]/i.test(raw);
  return technical ? t("Something went wrong.") : raw;
}

let toastTimer;
/** A short note at the bottom. Errors get a friendly text; a click on them shows the raw message. */
export function say(text, bad = false) {
  const raw = String(text || "");
  setToast(bad ? { text: explain(raw), bad, raw } : { text: raw || t("Done"), bad });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => setToast(null), bad ? 7000 : 3500);
}

/** Copies text, also on plain http where navigator.clipboard is missing. */
export async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = Object.assign(document.createElement("textarea"), { value: text });
    document.body.append(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
  say(t("Copied"));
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
