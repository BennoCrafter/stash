import { Show, For, createSignal } from "solid-js";
import { mdiPlay, mdiCheck, mdiDotsVertical } from "@mdi/js";
import { t } from "./i18n";
import { Icon, Thumb } from "./ui";

/**
 * One row of the queue or the library: thumbnail, title, meta line, extras below, actions on the right.
 * With onOpen the whole row opens the player; while selecting, a click toggles the selection instead.
 * actions: [{ icon, label, run, danger }], icon buttons on wide screens, a ⋮ menu on phones.
 */
// rows on their way out, key ("file-3", "job-7") -> place in line; they animate before the list drops them
const [leaving, setLeaving] = createSignal(new Map());

/** Plays the exit animation on these rows, then runs `drop` to take them out of the list. */
export function vanish(keys, drop) {
  const next = new Map(leaving());
  keys.forEach((k, i) => next.set(k, Math.min(i, 10)));
  setLeaving(next);
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  setTimeout(() => {
    drop();
    const rest = new Map(leaving());
    keys.forEach((k) => rest.delete(k));
    setLeaving(rest);
  }, still ? 0 : 560 + Math.min(keys.length - 1, 10) * 45);
}

export default function Row(p) {
  const activate = () => (p.selecting ? p.onSelect?.() : p.onOpen?.());
  const clickable = () => p.selecting || !!p.onOpen;
  return (
    <li
      class={"item " + (p.class || "")}
      classList={{ openable: clickable(), selected: !!p.selected, leaving: leaving().has(p.key) }}
      style={{ "--out": leaving().get(p.key) ?? 0 }}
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
          <For each={p.actions}>
            {(a) => (
              <button class="btn ghost icon-only inline" classList={{ danger: a.danger }} title={a.label} onClick={a.run}>
                <Icon path={a.icon} />
              </button>
            )}
          </For>
          <Show when={p.actions?.length}>
            <Menu actions={p.actions} />
          </Show>
        </div>
      </Show>
    </li>
  );
}

function Menu(p) {
  const [open, setOpen] = createSignal(false);
  return (
    <div class="menu" onFocusOut={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)} onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
      <button class="btn ghost icon-only" title={t("More")} aria-haspopup="menu" aria-expanded={open()} onClick={() => setOpen(!open())}>
        <Icon path={mdiDotsVertical} />
      </button>
      <Show when={open()}>
        <div class="menu-list" role="menu" onMouseDown={(e) => e.preventDefault()}>
          <For each={p.actions}>
            {(a) => (
              <button role="menuitem" classList={{ danger: a.danger }} onClick={() => (setOpen(false), a.run())}>
                <Icon path={a.icon} /> {a.label}
              </button>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}
