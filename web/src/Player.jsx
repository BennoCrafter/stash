import { createSignal, onCleanup, Show } from "solid-js";
import { mdiClose, mdiMusicNote, mdiPlay, mdiPause, mdiRewind15, mdiFastForward15, mdiVolumeHigh, mdiVolumeOff, mdiFullscreen, mdiDownload } from "@mdi/js";
import { duration, saveToDevice } from "./api";
import { t } from "./i18n";
import { Icon, Modal, Thumb, closeTop } from "./ui";

export const AUDIO = /\.(mp3|m4a|opus|flac|ogg|wav|aac)$/i;

export default function Player(p) {
  const src = () => `/api/files/${p.file.id}/raw`;
  const [media, setMedia] = createSignal();
  return (
    <Modal onClose={p.onClose} class="player">
      <header>
        <span class="title">{p.file.title || p.file.name}</span>
        <button class="btn ghost small" onClick={() => saveToDevice(p.file.id)} title={t("Save to device")}>
          <Icon path={mdiDownload} /> {t("Download")}
        </button>
        <button class="btn ghost icon-only" onClick={closeTop} title={t("Back")}>
          <Icon path={mdiClose} />
        </button>
      </header>
      <Show when={AUDIO.test(p.file.name)} fallback={<video src={src()} autoplay playsinline ref={setMedia} onClick={(e) => (e.currentTarget.paused ? e.currentTarget.play() : e.currentTarget.pause())} />}>
        <Vinyl file={p.file} src={src()} ref={setMedia} />
      </Show>
      <Show when={media()}>{(m) => <Controls media={m()} video={!AUDIO.test(p.file.name)} />}</Show>
    </Modal>
  );
}

/** The app's own transport bar: ±15 s, play, seek, time, volume, speed (and fullscreen for video). */
function Controls(p) {
  const m = p.media;
  const [paused, setPaused] = createSignal(m.paused);
  const [time, setTime] = createSignal(0);
  const [length, setLength] = createSignal(0);
  const [muted, setMuted] = createSignal(m.muted);
  const toggleMute = () => {
    if (!m.stashMute) return (m.muted = !m.muted); // video: the element mutes itself
    m.stashMute(!muted());
    setMuted(!muted());
  };
  const [rate, setRate] = createSignal(1);
  const on = (ev, fn) => {
    m.addEventListener(ev, fn);
    onCleanup(() => m.removeEventListener(ev, fn));
  };
  on("play", () => setPaused(false));
  on("pause", () => setPaused(true));
  on("timeupdate", () => setTime(m.currentTime));
  on("durationchange", () => setLength(m.duration || 0));
  on("volumechange", () => !m.stashMute && setMuted(m.muted));

  const toggle = () => (m.paused ? m.play() : m.pause());
  const skip = (s) => (m.currentTime = Math.min(Math.max(m.currentTime + s, 0), length()));
  const RATES = [1, 1.25, 1.5, 2, 0.75];
  const nextRate = () => setRate((m.playbackRate = RATES[(RATES.indexOf(rate()) + 1) % RATES.length]));

  // space plays/pauses, arrows skip, as long as the player is open and no field has the focus
  const keys = (e) => {
    if (e.target.matches?.("input:not([type=range]), textarea")) return;
    if (e.key === " ") toggle();
    else if (e.key === "ArrowLeft") skip(-15);
    else if (e.key === "ArrowRight") skip(15);
    else if (e.key === "m") toggleMute();
    else return;
    e.preventDefault();
  };
  document.addEventListener("keydown", keys);
  onCleanup(() => document.removeEventListener("keydown", keys));

  const pct = () => (length() ? (time() / length()) * 100 : 0);
  return (
    <div class="controls">
      <button class="ctl" onClick={() => skip(-15)} title="-15 s (←)"><Icon path={mdiRewind15} /></button>
      <button class="ctl main" onClick={toggle} title={paused() ? t("Play") : t("Pause")}><Icon path={paused() ? mdiPlay : mdiPause} /></button>
      <button class="ctl" onClick={() => skip(15)} title="+15 s (→)"><Icon path={mdiFastForward15} /></button>
      <span class="time">{duration(time()) || "0:00"}</span>
      <input class="seek" type="range" min="0" max={length() || 0} step="0.1" value={time()} style={{ "--pct": pct() + "%" }} onInput={(e) => (m.currentTime = +e.currentTarget.value)} aria-label={t("Position")} />
      <span class="time">{duration(length()) || "0:00"}</span>
      <button class="ctl" onClick={toggleMute} title={t("Mute") + " (M)"}><Icon path={muted() ? mdiVolumeOff : mdiVolumeHigh} /></button>
      <button class="ctl rate" onClick={nextRate} title={t("Speed")}>{rate()}×</button>
      <Show when={p.video}>
        <button class="ctl" onClick={() => m.requestFullscreen?.() || m.webkitEnterFullscreen?.()} title={t("Fullscreen")}><Icon path={mdiFullscreen} /></button>
      </Show>
    </div>
  );
}

/** A record that spins while it plays, with the cover as its label and a bar visualizer under it. */
function Vinyl(p) {
  const [playing, setPlaying] = createSignal(false);
  let canvas, ctx, frame;

  function setup(audio) {
    p.ref(audio);
    // Wire the analyser up before anything plays: rerouting a playing element is what crackled at the start.
    // The player opens from a click, so the browser allows the AudioContext here.
    ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 128;
    analyser.smoothingTimeConstant = 0.82;
    const gain = ctx.createGain(); // fade-in
    const volume = ctx.createGain(); // mute: the element's own muted flag lags once Web Audio has the sound
    ctx.createMediaElementSource(audio).connect(gain).connect(volume).connect(analyser).connect(ctx.destination);
    audio.stashMute = (on) => volume.gain.setTargetAtTime(on ? 0 : 1, ctx.currentTime, 0.01);
    draw(analyser);
    audio.addEventListener("play", () => {
      ctx.resume();
      // a short fade-in instead of a hard start
      gain.gain.setValueAtTime(0, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(1, ctx.currentTime + 0.15);
      setPlaying(true);
    });
    audio.addEventListener("pause", () => setPlaying(false));
    audio.addEventListener("canplay", () => audio.play().catch(() => {}), { once: true });
  }

  function draw(analyser) {
    const data = new Uint8Array(analyser.frequencyBinCount);
    const g = canvas.getContext("2d");
    const bars = 40;
    const tick = () => {
      const w = (canvas.width = canvas.clientWidth * devicePixelRatio);
      const h = (canvas.height = canvas.clientHeight * devicePixelRatio);
      analyser.getByteFrequencyData(data);
      const grad = g.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, "#7fd6a0");
      grad.addColorStop(1, "#5ac8fa");
      g.fillStyle = grad;
      const step = w / bars;
      for (let i = 0; i < bars; i++) {
        // skip the top bins: most music has little up there
        const v = data[Math.floor((i / bars) * data.length * 0.75)] / 255;
        const bh = Math.max(2 * devicePixelRatio, v * v * h);
        g.beginPath();
        g.roundRect(i * step + step * 0.2, (h - bh) / 2, step * 0.6, bh, step * 0.3);
        g.fill();
      }
      frame = requestAnimationFrame(tick);
    };
    tick();
  }

  onCleanup(() => {
    cancelAnimationFrame(frame);
    ctx?.close();
  });

  return (
    <div class="vinyl-stage">
      <div class="vinyl" classList={{ spinning: playing() }}>
        <div class="label">
          <Thumb srcs={[p.file.thumb, `/api/files/${p.file.id}/thumb`]} fallback={mdiMusicNote} />
        </div>
      </div>
      <canvas class="viz" ref={canvas} />
      <audio src={p.src} preload="auto" ref={setup} />
    </div>
  );
}
