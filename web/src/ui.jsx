import { For } from "solid-js";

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
