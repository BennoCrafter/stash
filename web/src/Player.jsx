import { createSignal, onCleanup, Show } from "solid-js";
import { mdiClose, mdiMusicNote } from "@mdi/js";
import { t } from "./i18n";
import { Icon, Modal, Thumb } from "./ui";

export const AUDIO = /\.(mp3|m4a|opus|flac|ogg|wav|aac)$/i;

export default function Player(p) {
  const src = () => `/api/files/${p.file.id}/raw`;
  return (
    <Modal onClose={p.onClose} class="player">
      <header>
        <span class="title">{p.file.title || p.file.name}</span>
        <button class="btn ghost icon-only" onClick={p.onClose} title={t("Back")}>
          <Icon path={mdiClose} />
        </button>
      </header>
      <Show when={AUDIO.test(p.file.name)} fallback={<video src={src()} controls autoplay playsinline />}>
        <Vinyl file={p.file} src={src()} />
      </Show>
    </Modal>
  );
}

/** A record that spins while it plays, with the cover as its label and a bar visualizer under it. */
function Vinyl(p) {
  const [playing, setPlaying] = createSignal(false);
  let canvas, ctx, frame;

  function setup(audio) {
    // the analyser taps the element's output; created on first play because browsers want a user gesture
    audio.addEventListener("play", () => {
      if (!ctx) {
        ctx = new AudioContext();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 128;
        analyser.smoothingTimeConstant = 0.82;
        ctx.createMediaElementSource(audio).connect(analyser).connect(ctx.destination);
        draw(analyser);
      }
      ctx.resume();
      setPlaying(true);
    });
    audio.addEventListener("pause", () => setPlaying(false));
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
      grad.addColorStop(0, "#c76a3c");
      grad.addColorStop(1, "#2aa7d6");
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
      <audio src={p.src} controls autoplay ref={setup} />
    </div>
  );
}
