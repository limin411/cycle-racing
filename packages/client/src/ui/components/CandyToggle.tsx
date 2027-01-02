export function CandyToggle(props: {
  id?: string;
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange(checked: boolean): void;
}) {
  return (
    <button
      id={props.id}
      type="button"
      role="switch"
      aria-checked={props.checked}
      disabled={props.disabled}
      onClick={() => props.onChange(!props.checked)}
      class="flex w-full items-center justify-between gap-3 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-left transition hover:bg-white/10 disabled:opacity-50"
    >
      <span class="text-sm font-bold text-slate-100">{props.label}</span>
      <span
        class={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
          props.checked ? 'bg-gradient-to-r from-emerald-400 to-teal-500' : 'bg-slate-600/80'
        }`}
      >
        <span
          class={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
            props.checked ? 'translate-x-5.5' : 'translate-x-0.5'
          }`}
        />
      </span>
    </button>
  );
}
