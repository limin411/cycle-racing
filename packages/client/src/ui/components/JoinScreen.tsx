import { getCatalog } from '@cycle-racing/shared';
import { createSignal, For } from 'solid-js';
import { getHatLabel, LOCALE_LABELS, SUPPORTED_LOCALES, setLocale, t } from '../../i18n';
import {
  activeLocale,
  eventConfig,
  isMobileDevice,
  lanInfo,
  setActiveLocale,
  setRecordsOpen,
  setSettingsOpen,
} from '../../store/gameStore';
import { CustomSelect } from './CustomSelect';

const COLORS = ['#ff5c5c', '#38bdf8', '#34d399', '#fbbf24', '#a78bfa', '#fb7185', '#22d3ee', '#f97316'];

export function JoinScreen(props: {
  onJoin(payload: { name: string; color: string; hatId: string; device: 'pc' | 'mobile' }): void;
  onEnterTv(): void;
}) {
  const catalog = getCatalog();
  const hats = catalog.props.hats.map((h) => ({ value: h.id, label: getHatLabel(h.id) }));

  const [name, setName] = createSignal(
    (() => {
      try {
        return localStorage.getItem('cycle_racing_name_v2') || 'Racer';
      } catch {
        return 'Racer';
      }
    })(),
  );
  const [color, setColor] = createSignal(COLORS[0]);
  const [hatId, setHatId] = createSignal(hats[0]?.value ?? 'hat_crown');

  const submit = (e: Event) => {
    e.preventDefault();
    const cleaned = name().trim().slice(0, 24) || 'Racer';
    try {
      localStorage.setItem('cycle_racing_name_v2', cleaned);
    } catch {
      /* ignore */
    }
    props.onJoin({
      name: cleaned,
      color: color(),
      hatId: hatId(),
      device: isMobileDevice() ? 'mobile' : 'pc',
    });
  };

  return (
    <div class="safe-pad flex h-full w-full flex-col items-center justify-between overflow-y-auto">
      <div class="ui-interactive flex w-full max-w-5xl items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <span class="rounded-full border border-white/25 bg-black/40 px-3 py-1 text-xs font-extrabold tracking-wide text-amber-300 backdrop-blur">
            v2.0 • Rapier 3D • Colyseus
          </span>
        </div>
        <div class="flex items-center gap-2">
          <button
            type="button"
            data-testid="enter-tv-btn"
            onClick={props.onEnterTv}
            class="candy-btn candy-btn-ghost px-3 py-1.5 text-xs"
          >
            📺 /tv
          </button>
          <button
            type="button"
            data-testid="open-records-btn"
            onClick={() => setRecordsOpen(true)}
            class="candy-btn candy-btn-ghost px-3 py-1.5 text-xs"
          >
            {t('records.title')}
          </button>
          <button
            type="button"
            data-testid="open-settings-btn"
            onClick={() => setSettingsOpen(true)}
            class="candy-btn candy-btn-ghost px-3 py-1.5 text-xs"
          >
            ⚙️
          </button>
        </div>
      </div>

      <form
        onSubmit={submit}
        class="ui-interactive glass-panel animate-pop-in my-auto w-full max-w-md rounded-3xl p-4 sm:p-6 [@media(max-height:500px)]:max-w-2xl [@media(max-height:500px)]:p-3.5"
      >
        <div class="mb-3 text-center [@media(max-height:500px)]:mb-2">
          <h1 class="bg-gradient-to-r from-amber-200 via-orange-300 to-rose-300 bg-clip-text text-3xl font-black tracking-tight text-transparent sm:text-4xl [@media(max-height:500px)]:text-2xl">
            {eventConfig().title}
          </h1>
          <p class="mt-0.5 text-xs font-semibold text-slate-300">{eventConfig().subtitle}</p>
        </div>

        <div class="space-y-3 [@media(max-height:500px)]:grid [@media(max-height:500px)]:grid-cols-2 [@media(max-height:500px)]:gap-3 [@media(max-height:500px)]:space-y-0">
          <div>
            <label class="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-300">
              {t('join.nickname')}
            </label>
            <input
              type="text"
              maxlength={24}
              data-testid="join-name-input"
              value={name()}
              onInput={(e) => setName(e.currentTarget.value)}
              class="w-full rounded-xl border border-white/20 bg-slate-950/65 px-3.5 py-2.5 text-base font-bold text-white outline-none transition focus:border-coral-400 focus:ring-2 focus:ring-[#ff6b4a]/40"
              placeholder="Racer"
            />
          </div>

          <div>
            <div class="mb-1.5 text-xs font-bold uppercase tracking-wider text-slate-300">
              {t('join.teamColor')}
            </div>
            <div class="flex flex-wrap gap-2">
              <For each={COLORS}>
                {(c) => (
                  <button
                    type="button"
                    aria-label={c}
                    onClick={() => setColor(c)}
                    style={{ background: c }}
                    class={`h-8 w-8 rounded-full border-2 transition ${
                      color() === c ? 'scale-110 border-white shadow-lg' : 'border-white/25 opacity-80'
                    }`}
                  />
                )}
              </For>
            </div>
          </div>

          <CustomSelect
            id="join-hat-select"
            label={t('join.hat')}
            value={hatId()}
            options={hats}
            onChange={setHatId}
          />

          <div class="flex items-center justify-center gap-1.5 pt-1">
            <For each={SUPPORTED_LOCALES}>
              {(loc) => (
                <button
                  type="button"
                  onClick={() => {
                    setLocale(loc);
                    setActiveLocale(loc);
                  }}
                  class={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                    activeLocale() === loc ? 'bg-white/25 text-white' : 'text-slate-300 hover:bg-white/10'
                  }`}
                >
                  {LOCALE_LABELS[loc]}
                </button>
              )}
            </For>
          </div>

          <button
            type="submit"
            data-testid="join-submit-btn"
            class="candy-btn candy-btn-primary mt-2 w-full py-3.5 text-base shadow-xl [@media(max-height:500px)]:col-span-2 [@media(max-height:500px)]:mt-0 [@media(max-height:500px)]:py-2.5"
          >
            🚴 {t('join.submit')}
          </button>
        </div>
      </form>

      <div class="ui-interactive text-center text-[11px] font-semibold text-slate-300/80">
        <span>{lanInfo().lanUrl}</span>
      </div>
    </div>
  );
}
