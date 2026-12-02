import { Show } from "solid-js";
import { mdiPlay, mdiCheck } from "@mdi/js";
import { Icon, Thumb } from "./ui";

/**
 * One row of the queue or the library: thumbnail, title, meta line, extras below, actions on the right.
 * With onOpen the whole row opens the player; while selecting, a click toggles the selection instead.
 */
export default function Row(p) {
  const activate = () => (p.selecting ? p.onSelect?.() : p.onOpen?.());
  const clickable = () => p.selecting || !!p.onOpen;
  return (
    <li
      class={"item " + (p.class || "")}
      classList={{ openable: clickable(), selected: !!p.selected }}
      tabindex={clickable() ? 0 : undefined}
      role={clickable() ? "button" : undefined}
      aria-pressed={p.selecting ? !!p.selected : undefined}
      onClick={activate}
      onKeyDown={(e) => e.target === e.currentTarget && e.key === "Enter" && activate()}
      onMouseDown={(e) => e.target === e.currentTarget && e.preventDefault()} // no focus ring from a click
    >
      <Show when={p.selecting}>
        <span class="check"><Icon path={mdiCheck} /></span>
      </Show>
      <div class="thumb">
        <Thumb srcs={p.thumbs} fallback={p.fallback} />
        <Show when={p.onOpen && !p.selecting}>
          <span class="play"><Icon path={mdiPlay} /></span>
        </Show>
      </div>
      <div class="body">
        <div class="title" title={p.tip}>{p.title}</div>
        <div class="meta">{p.meta}</div>
        {p.children}
      </div>
      <Show when={!p.selecting}>
        {/* buttons here act on their own, never also open the row */}
        <div class="actions" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          {p.actions}
        </div>
      </Show>
    </li>
  );
}
