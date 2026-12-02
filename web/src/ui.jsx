import { For, Show, createSignal, createEffect, onCleanup } from "solid-js";
import { Portal } from "solid-js/web";
import { mdiChevronDown, mdiCheck } from "@mdi/js";

export const Icon = (p) => (
  <svg class={"icon " + (p.class || "")} viewBox="0 0 24 24" aria-hidden="true">
    <path d={p.path} />
  </svg>
);

/** Segmented control: options are [value, label] pairs. */
export const Seg = (p) => (
  <div class="seg" role="radiogroup">
    <For each={p.options}>
      {([value, label]) => (
        <button type="button" role="radio" aria-checked={p.value === value} classList={{ on: p.value === value }} onClick={() => p.onChange(value)}>
          {label}
        </button>
      )}
    </For>
  </div>
);

export const Toggle = (p) => (
  <label class="toggle">
    <input type="checkbox" checked={p.checked} onChange={(e) => p.onChange(e.currentTarget.checked)} />
    <span class="track" />
    {p.children}
  </label>
);

/** bob-style dropdown: a styled list instead of the browser's <select>. options are [value, label] pairs. */
export function Dropdown(p) {
  const [open, setOpen] = createSignal(false);
  let list;
  const label = () => p.options.find(([v]) => v === p.value)?.[1] ?? "";

  createEffect(() => {
    if (!open()) return;
    (list.querySelector('[aria-selected="true"]') || list.firstChild)?.focus();
  });

  function pick(v) {
    setOpen(false);
    p.onChange(v);
  }

  function key(e) {
    const opts = [...list.children];
    const i = opts.indexOf(document.activeElement);
    if (e.key === "Escape" && open()) {
      e.stopPropagation(); // don't also close a modal around it
      setOpen(false);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open()) return setOpen(true);
      opts[(i + (e.key === "ArrowDown" ? 1 : -1) + opts.length) % opts.length]?.focus();
    }
  }

  return (
    <div class={"dropdown " + (p.class || "")} classList={{ open: open() }} onKeyDown={key} onFocusOut={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
      <button type="button" class="input dropdown-button" aria-haspopup="listbox" aria-expanded={open()} onClick={() => setOpen(!open())}>
        <span>{label()}</span>
        <Icon path={mdiChevronDown} />
      </button>
      <Show when={open()}>
        {/* mousedown keeps focus inside: Safari doesn't focus clicked buttons, so focusout would close it first */}
        <div class="dropdown-list" role="listbox" ref={list} onMouseDown={(e) => e.preventDefault()}>
          <For each={p.options}>
            {([v, l]) => (
              <button type="button" class="dropdown-option" role="option" aria-selected={v === p.value} onClick={() => pick(v)}>
                {l}
                <Show when={v === p.value}>
                  <Icon path={mdiCheck} />
                </Show>
              </button>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}

/** Dimmed, blurred backdrop; Esc or a click outside closes it. */
export function Modal(p) {
  const onKey = (e) => e.key === "Escape" && p.onClose();
  document.addEventListener("keydown", onKey);
  onCleanup(() => document.removeEventListener("keydown", onKey));
  return (
    <Portal>
      <div class="modal" onClick={(e) => e.target === e.currentTarget && p.onClose()}>
        <div class={"sheet " + (p.class || "")} role="dialog" aria-modal="true">
          {p.children}
        </div>
      </div>
    </Portal>
  );
}

/** Tries each image source in turn (remote thumbnail, then one cut from the file), else shows the fallback icon. */
export function Thumb(p) {
  const [i, setI] = createSignal(0);
  const srcs = () => p.srcs.filter(Boolean);
  return (
    <Show when={i() < srcs().length} fallback={<Icon path={p.fallback} class="ph" />}>
      <img src={srcs()[i()]} alt="" loading="lazy" referrerpolicy="no-referrer" onError={() => setI(i() + 1)} />
    </Show>
  );
}
