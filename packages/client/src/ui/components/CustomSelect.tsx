/**
 * SolidJS candy-styled popup dropdown (zero native dropdown elements!).
 */
import { createSignal, For, onCleanup, onMount, Show } from 'solid-js';

export interface SelectOptionItem {
  value: string;
  label: string;
  badge?: string;
}

export function CustomSelect(props: {
  id?: string;
  label?: string;
  value: string;
  options: SelectOptionItem[];
  disabled?: boolean;
  onChange(value: string): void;
}) {
  const [open, setOpen] = createSignal(false);
  let containerRef: HTMLDivElement | undefined;

  const currentLabel = () => props.options.find((o) => o.value === props.value)?.label ?? props.value;

  const onDocClick = (e: MouseEvent) => {
    if (containerRef && !containerRef.contains(e.target as Node)) setOpen(false);
  };

  onMount(() => document.addEventListener('pointerdown', onDocClick));
  onCleanup(() => document.removeEventListener('pointerdown', onDocClick));

  return (
    <div ref={containerRef} class="relative w-full">
      <Show when={props.label}>
        <div class="mb-1 text-xs font-bold uppercase tracking-wider text-slate-300/90">{props.label}</div>
      </Show>
      <button
        id={props.id}
        type="button"
        disabled={props.disabled}
        aria-haspopup="listbox"
        aria-expanded={open()}
        onClick={() => setOpen((v) => !v)}
        class="flex w-full items-center justify-between gap-2 rounded-xl border border-white/20 bg-slate-900/70 px-3 py-2 text-left text-sm font-bold text-white transition hover:border-white/35 disabled:opacity-50"
      >
        <span class="truncate">{currentLabel()}</span>
        <span class="text-xs text-slate-300">{open() ? '▲' : '▼'}</span>
      </button>
      <Show when={open()}>
        <div
          role="listbox"
          class="scroll-slim absolute left-0 right-0 z-50 mt-1 max-h-56 overflow-y-auto rounded-xl border border-white/25 bg-slate-950/95 p-1 shadow-2xl backdrop-blur-xl"
        >
          <For each={props.options}>
            {(opt) => (
              <button
                type="button"
                role="option"
                aria-selected={opt.value === props.value}
                onClick={() => {
                  props.onChange(opt.value);
                  setOpen(false);
                }}
                class={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-sm font-semibold transition ${
                  opt.value === props.value
                    ? 'bg-gradient-to-r from-[#ff7e5f]/90 to-[#ff5436]/90 text-white'
                    : 'text-slate-200 hover:bg-white/10'
                }`}
              >
                <span class="truncate">{opt.label}</span>
                <Show when={opt.badge}>
                  <span class="ml-2 rounded-md bg-white/15 px-1.5 py-0.5 text-[10px] font-bold">
                    {opt.badge}
                  </span>
                </Show>
              </button>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}
