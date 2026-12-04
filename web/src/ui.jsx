import { For, Show, createSignal, createEffect, onCleanup } from "solid-js";
import { Portal } from "solid-js/web";
import { mdiChevronDown, mdiCheck } from "@mdi/js";
import { t } from "./i18n";
import { details, setDetails, copy } from "./api";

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
  let list, button;
  const label = () => p.options.find(([v]) => v === p.value)?.[1] ?? "";

  createEffect(() => {
    if (open()) (list.querySelector('[aria-selected="true"]') || list.firstChild)?.focus();
  });

  // done with it: close and let go of the focus, so no focus ring stays behind
  function close() {
    setOpen(false);
    document.activeElement?.blur();
  }

  function key(e) {
    const opts = [...list?.children || []];
    const i = opts.indexOf(document.activeElement);
    if (e.key === "Escape" && open()) {
      e.stopPropagation(); // don't also close a modal around it
      setOpen(false);
      button.focus();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open()) return setOpen(true);
      opts[(i + (e.key === "ArrowDown" ? 1 : -1) + opts.length) % opts.length]?.focus();
    }
  }

  return (
    <div class={"dropdown " + (p.class || "")} classList={{ open: open() }} onKeyDown={key} onFocusOut={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
      <button
        type="button"
        ref={button}
        class="input dropdown-button"
        aria-haspopup="listbox"
        aria-expanded={open()}
        // an open list closes on this click, not on focusout first (Safari doesn't focus clicked buttons)
        onMouseDown={(e) => open() && e.preventDefault()}
        onClick={() => (open() ? close() : setOpen(true))}
      >
        <span>{label()}</span>
        <Icon path={mdiChevronDown} />
      </button>
      <Show when={open()}>
        <div class="dropdown-list" role="listbox" ref={list} onMouseDown={(e) => e.preventDefault()}>
          <For each={p.options}>
            {([v, l]) => (
              <button
                type="button"
                class="dropdown-option"
                role="option"
                aria-selected={v === p.value}
                onClick={() => {
                  close();
                  p.onChange(v);
                }}
              >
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

// open modals, topmost last: Esc only closes the top one
const stack = [];
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && stack.length) {
    e.preventDefault();
    stack.at(-1)();
  }
});

/** Closes the topmost modal, with its exit animation (for close buttons inside one). */
export const closeTop = () => stack.at(-1)?.();

/** Dimmed, blurred backdrop; Esc, a click outside or closeTop() fades it out, then calls onClose. */
export function Modal(p) {
  const [leaving, setLeaving] = createSignal(false);
  const close = () => {
    if (leaving()) return;
    setLeaving(true);
    setTimeout(() => p.onClose(), matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 180);
  };
  stack.push(close);
  onCleanup(() => stack.splice(stack.indexOf(close), 1));
  return (
    <Portal>
      <div class="modal" classList={{ leaving: leaving() }} onClick={(e) => e.target === e.currentTarget && close()}>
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

// ---------- confirm / prompt in the app's own style ----------
const [dialog, setDialog] = createSignal(null);

/** Resolves to true (confirm), the typed text (with `value`), the picked one (with `choices`: [value, label] pairs), or null when cancelled. */
export const ask = (opts) => new Promise((resolve) => setDialog({ ...opts, resolve }));

export function Dialogs() {
  return (
    <Show when={dialog()}>
      {(d) => {
        const [text, setText] = createSignal(d().value ?? "");
        const [choice, setChoice] = createSignal(d().choices?.[0]?.[0]);
        // read before closing: once the dialog is gone, d() throws (stale read)
        const { resolve } = d();
        const done = (result) => {
          setDialog(null);
          resolve(result);
        };
        const prompting = d().value !== undefined;
        return (
          <Modal onClose={() => done(null)} class="dialog">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (d().choices) return done(choice());
                if (!prompting) return done(true);
                if (text().trim()) done(text().trim());
              }}
            >
              <h2>{d().title}</h2>
              <Show when={d().text}>
                <p class="hint">{d().text}</p>
              </Show>
              <Show when={d().choices}>
                <Dropdown options={d().choices} value={choice()} onChange={setChoice} />
              </Show>
              <Show when={prompting}>
                <input class="input" value={text()} onInput={(e) => setText(e.currentTarget.value)} ref={(el) => setTimeout(() => el.select())} />
              </Show>
              <footer>
                <button type="button" class="btn ghost" onClick={closeTop}>
                  {t("Cancel")}
                </button>
                <button class={"btn " + (d().danger ? "danger-fill" : "primary")} ref={(el) => !prompting && setTimeout(() => el.focus())}>
                  {d().ok || "OK"}
                </button>
              </footer>
            </form>
          </Modal>
        );
      }}
    </Show>
  );
}

/** The raw error and log behind a friendly message, with a copy button. */
export function Details() {
  return (
    <Show when={details()}>
      {(d) => (
        <Modal onClose={() => setDetails(null)} class="details">
          <header>
            <span class="title">{d().title}</span>
            <button class="btn ghost small" onClick={() => copy(d().text)}>{t("Copy")}</button>
            <button class="btn ghost small" onClick={closeTop}>{t("Close")}</button>
          </header>
          <pre>{d().text}</pre>
        </Modal>
      )}
    </Show>
  );
}
