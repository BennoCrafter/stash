import { createSignal } from "solid-js";

// English text is the key; German maps it. Missing entries fall back to English.
const de = {
  Grab: "Download",
  Library: "Bibliothek",
  Settings: "Einstellungen",
  "Paste a link from YouTube or 1000+ other sites": "Link von YouTube oder 1000+ anderen Seiten einfügen",
  Paste: "Einfügen",
  "Looking it up…": "Wird gesucht…",
  Video: "Video",
  Audio: "Audio",
  Format: "Format",
  Best: "Beste",
  Subtitles: "Untertitel",
  Languages: "Sprachen",
  "Whole playlist": "Ganze Playlist",
  Items: "Einträge",
  "e.g. 1-5,8": "z. B. 1-5,8",
  Clip: "Ausschnitt",
  From: "Von",
  To: "Bis",
  "Save to": "Speichern in",
  "This device": "Dieses Gerät",
  Download: "Herunterladen",
  Queue: "Warteschlange",
  "Clear finished": "Erledigte löschen",
  "Nothing queued yet.": "Noch nichts in der Warteschlange.",
  queued: "wartet",
  running: "läuft",
  done: "fertig",
  error: "Fehler",
  cancelled: "abgebrochen",
  Cancel: "Abbrechen",
  Retry: "Wiederholen",
  Remove: "Entfernen",
  items: "Einträge",
  "No downloads yet.": "Noch keine Downloads.",
  Search: "Suchen",
  Play: "Abspielen",
  "Save to device": "Aufs Gerät laden",
  Rename: "Umbenennen",
  Delete: "Löschen",
  "Delete this file?": "Diese Datei löschen?",
  "Removed from cache": "Aus dem Cache entfernt",
  General: "Allgemein",
  Language: "Sprache",
  "Default download": "Standard-Download",
  Quality: "Qualität",
  Container: "Container",
  "Audio format": "Audioformat",
  "Filename template": "Dateinamen-Vorlage",
  "Subtitle languages": "Untertitel-Sprachen",
  Destinations: "Speicherorte",
  "Folders inside": "Ordner innerhalb von",
  "Mount more host folders there in compose.yml.": "Weitere Host-Ordner dort in compose.yml einhängen.",
  Name: "Name",
  Folder: "Ordner",
  Default: "Standard",
  "Add destination": "Speicherort hinzufügen",
  Choose: "Wählen",
  "New folder": "Neuer Ordner",
  "Use this folder": "Diesen Ordner nehmen",
  Limits: "Limits",
  "Downloads at once": "Gleichzeitige Downloads",
  "Rate limit": "Bandbreite",
  "e.g. 5M, empty = none": "z. B. 5M, leer = keins",
  "Device cache (GB)": "Geräte-Cache (GB)",
  "Files sent to a device stay here for history; the oldest go first.":
    "An Geräte gesendete Dateien bleiben hier für den Verlauf; die ältesten fliegen zuerst raus.",
  Cookies: "Cookies",
  "For age-gated or members-only videos. Export cookies.txt from your browser.":
    "Für altersbeschränkte oder Mitglieder-Videos. cookies.txt aus dem Browser exportieren.",
  "Upload cookies.txt": "cookies.txt hochladen",
  "Cookies set": "Cookies gesetzt",
  Advanced: "Erweitert",
  "Extra yt-dlp arguments": "Zusätzliche yt-dlp-Argumente",
  "Update yt-dlp": "yt-dlp aktualisieren",
  "Updating…": "Aktualisiere…",
  "Updated, restarting…": "Aktualisiert, starte neu…",
  Password: "Passwort",
  "Empty = no password": "Leer = kein Passwort",
  "Password set": "Passwort gesetzt",
  Change: "Ändern",
  Save: "Speichern",
  Saved: "Gespeichert",
  "Log in": "Anmelden",
  Back: "Zurück",
  "Link queued": "Link eingereiht",
};

function saved() {
  try {
    return localStorage.getItem("lang");
  } catch {}
}

export const [lang, setLang] = createSignal(saved() || (navigator.language.startsWith("de") ? "de" : "en"));

export function switchLang(l) {
  setLang(l);
  try {
    localStorage.setItem("lang", l);
  } catch {}
  document.documentElement.lang = l;
}

export const t = (s) => (lang() === "de" && de[s]) || s;
