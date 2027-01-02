import { getCatalog } from '@cycle-racing/shared';
import { createEffect, createMemo, createSignal, For, Show } from 'solid-js';
import { tr, trMode, trTrack, trVehicle } from '../../i18n/reactive';
import { recordsOpen, setRecordsOpen } from '../../store/gameStore';
import { formatRaceTimeMs } from '../hudState';
import { CustomSelect } from './CustomSelect';

export function RecordsModal() {
  const catalog = getCatalog();
  const trackOpts = createMemo(() =>
    catalog.tracks
      .filter((trEntry) => !trEntry.hidden)
      .map((trEntry) => ({ value: trEntry.id, label: trTrack(trEntry.id, trEntry.displayName) })),
  );
  const [tab, setTab] = createSignal<'leaderboard' | 'matches'>('leaderboard');
  const [trackId, setTrackId] = createSignal(catalog.tracks.find((x) => !x.hidden)?.id ?? 'sunny_seaside');
  const [entries, setEntries] = createSignal<any[]>([]);
  const [matches, setMatches] = createSignal<any[]>([]);
  const [backend, setBackend] = createSignal('memory');

  const refresh = async () => {
    try {
      if (tab() === 'leaderboard') {
        const res = await fetch(`/api/v2/leaderboards/${trackId()}?type=best_lap&laps=2`);
        const json = await res.json();
        setBackend(json.backend ?? 'memory');
        setEntries(Array.isArray(json.entries) ? json.entries : []);
      } else {
        const res = await fetch('/api/v2/matches');
        const json = await res.json();
        setBackend(json.backend ?? 'memory');
        setMatches(Array.isArray(json.matches) ? json.matches : []);
      }
    } catch {
      /* ignore offline fetch */
    }
  };

  createEffect(() => {
    if (recordsOpen()) {
      void refresh();
    }
  });

  return (
    <Show when={recordsOpen()}>
      <div class="ui-interactive fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
        <div class="glass-panel animate-pop-in flex max-h-[85vh] w-full max-w-lg flex-col rounded-3xl p-5">
          <div class="mb-3 flex items-center justify-between">
            <div class="flex items-center gap-2">
              <h3 class="text-lg font-black text-white">{tr('records.title')}</h3>
              <span class="rounded-md bg-white/15 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                {backend() === 'postgres' ? tr('records.backendPg') : tr('records.backendMemory')}
              </span>
            </div>
            <button
              type="button"
              aria-label={tr('common.close')}
              title={tr('common.close')}
              onClick={() => setRecordsOpen(false)}
              class="candy-btn candy-btn-ghost h-8 w-8 p-0"
            >
              ×
            </button>
          </div>

          <div class="mb-3 flex gap-2">
            <button
              type="button"
              onClick={() => setTab('leaderboard')}
              class={`candy-btn flex-1 py-2 text-xs ${tab() === 'leaderboard' ? 'candy-btn-primary' : 'candy-btn-ghost'}`}
            >
              {tr('records.tabLeaderboard')}
            </button>
            <button
              type="button"
              onClick={() => setTab('matches')}
              class={`candy-btn flex-1 py-2 text-xs ${tab() === 'matches' ? 'candy-btn-primary' : 'candy-btn-ghost'}`}
            >
              {tr('records.tabMatches')}
            </button>
          </div>

          <Show when={tab() === 'leaderboard'}>
            <div class="mb-3">
              <CustomSelect value={trackId()} options={trackOpts()} onChange={setTrackId} />
            </div>
            <div class="scroll-slim flex-1 space-y-1.5 overflow-y-auto">
              <Show
                when={entries().length > 0}
                fallback={<div class="py-8 text-center text-sm text-slate-400">{tr('records.emptyLeaderboard')}</div>}
              >
                <For each={entries()}>
                  {(e) => (
                    <div class="flex items-center justify-between rounded-xl bg-white/5 px-3 py-2 text-sm">
                      <span class="font-bold text-white">
                        #{e.rank} {e.playerName}
                        <span class="ml-2 text-xs text-slate-400">{trVehicle(e.vehicleId)}</span>
                      </span>
                      <span class="font-mono font-bold text-amber-300">{formatRaceTimeMs(e.timeMs)}</span>
                    </div>
                  )}
                </For>
              </Show>
            </div>
          </Show>

          <Show when={tab() === 'matches'}>
            <div class="scroll-slim flex-1 space-y-1.5 overflow-y-auto">
              <Show
                when={matches().length > 0}
                fallback={<div class="py-8 text-center text-sm text-slate-400">{tr('records.emptyMatches')}</div>}
              >
                <For each={matches()}>
                  {(m) => (
                    <div class="flex items-center justify-between rounded-xl bg-white/5 px-3 py-2 text-xs">
                      <div>
                        <div class="font-bold text-white">{trTrack(m.trackId)}</div>
                        <div class="text-slate-400">
                          {tr('records.matchesSummary', {
                            mode: trMode(m.mode),
                            count: m.participantCount,
                          })}
                        </div>
                      </div>
                      <div class="font-bold text-amber-300">🏆 {m.winnerName}</div>
                    </div>
                  )}
                </For>
              </Show>
            </div>
          </Show>
        </div>
      </div>
    </Show>
  );
}
