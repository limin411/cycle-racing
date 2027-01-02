import { getCatalog } from '@cycle-racing/shared';
import { createMemo, createSignal, For } from 'solid-js';
import { getFunNames, LOCALE_LABELS, SUPPORTED_LOCALES } from '../../i18n';
import { changeLocale, resolveLocalizedEventText, tr, trHat } from '../../i18n/reactive';
import {
  activeLocale,
  eventConfig,
  isMobileDevice,
  lanInfo,
  setRecordsOpen,
  setSettingsOpen,
} from '../../store/gameStore';
import { CustomSelect } from './CustomSelect';

const COLORS = ['#ff5c5c', '#38bdf8', '#34d399', '#fbbf24', '#a78bfa', '#fb7185', '#22d3ee', '#f97316'];

function pickRandomName(): string {
  const list = getFunNames(activeLocale());
  return list[Math.floor(Math.random() * list.length)] ?? 'Racer';
}

export function JoinScreen(props: {
  onJoin(payload: { name: string; color: string; hatId: string; device: 'pc' | 'mobile' }): void;
  onEnterTv(): void;
}) {
  const catalog = getCatalog();
  const hats = createMemo(() => catalog.props.hats.map((h) => ({ value: h.id, label: trHat(h.id) })));
  const eventText = createMemo(() =>
    resolveLocalizedEventText(eventConfig().title, eventConfig().subtitle),
  );

  const [name, setName] = createSignal(
    (() => {
      try {
        const saved = localStorage.getItem('cycle_racing_name_v2');
        return saved && saved !== 'Racer' ? saved : '';
      } catch {
        return '';
      }
    })(),
  );
  const [color, setColor] = createSignal(COLORS[0]);
  const [hatId, setHatId] = createSignal(catalog.props.hats[0]?.id ?? 'hat_crown');

  const submit = (e: Event) => {
    e.preventDefault();
    const cleaned = name().trim().slice(0, 24) || pickRandomName();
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
            title={tr('nav.tvModeTitle')}
            onClick={props.onEnterTv}
            class="candy-btn candy-btn-ghost px-3 py-1.5 text-xs"
          >
            📺 {tr('nav.tvMode')}
          </button>
          <button
            type="button"
            data-testid="open-records-btn"
            onClick={() => setRecordsOpen(true)}
            class="candy-btn candy-btn-ghost px-3 py-1.5 text-xs"
          >
            {tr('records.title')}
          </button>
          <button
            type="button"
            data-testid="open-settings-btn"
            aria-label={tr('global.settings')}
            title={tr('global.settings')}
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
          <h1 class="text-balance bg-gradient-to-r from-amber-200 via-orange-300 to-rose-300 bg-clip-text text-2xl font-black tracking-tight text-transparent sm:text-3xl [@media(max-height:500px)]:text-2xl">
            {eventText().title}
          </h1>
          <p class="mt-0.5 text-xs font-semibold text-slate-300">{eventText().subtitle}</p>
        </div>

        <div class="space-y-3 [@media(max-height:500px)]:grid [@media(max-height:500px)]:grid-cols-2 [@media(max-height:500px)]:gap-3 [@media(max-height:500px)]:space-y-0">
          <div>
            <label class="mb-1 block text-xs font-bold uppercase tracking-wider text-slate-300">
              {tr('join.nickname')}
            </label>
            <div class="flex gap-2">
              <input
                type="text"
                maxlength={24}
                data-testid="join-name-input"
                value={name()}
                onInput={(e) => setName(e.currentTarget.value)}
                class="min-w-0 flex-1 rounded-xl border border-white/20 bg-slate-950/65 px-3.5 py-2.5 text-base font-bold text-white outline-none transition focus:border-coral-400 focus:ring-2 focus:ring-[#ff6b4a]/40"
                placeholder={tr('join.nicknamePlaceholder')}
              />
              <button
                type="button"
                onClick={() => setName(pickRandomName())}
                class="candy-btn candy-btn-ghost shrink-0 px-3 py-2 text-xs"
              >
                {tr('join.random')}
              </button>
            </div>
          </div>

          <div>
            <div class="mb-1.5 text-xs font-bold uppercase tracking-wider text-slate-300">
              {tr('join.teamColor')}
            </div>
            <div class="flex flex-wrap gap-2">
              <For each={COLORS}>
                {(c, idx) => (
                  <button
                    type="button"
                    aria-label={tr('join.teamColorAria', { index: idx() + 1 })}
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
            label={tr('join.hat')}
            value={hatId()}
            options={hats()}
            onChange={setHatId}
          />

          <div class="flex items-center justify-center gap-1.5 pt-1">
            <For each={SUPPORTED_LOCALES}>
              {(loc) => (
                <button
                  type="button"
                  data-testid={`locale-btn-${loc}`}
                  onClick={() => changeLocale(loc)}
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
            🚴 {tr('join.submit')}
          </button>
        </div>
      </form>

      <div class="ui-interactive text-center text-[11px] font-semibold text-slate-300/80">
        <span>{lanInfo().lanUrl}</span>
      </div>
    </div>
  );
}
