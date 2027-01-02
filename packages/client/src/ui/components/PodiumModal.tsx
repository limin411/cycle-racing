import { For, Show } from 'solid-js';
import { getVehicleName, t } from '../../i18n';
import { isHostPlayer, rankings } from '../../store/gameStore';
import { formatRaceTimeMs } from '../hudState';

export function PodiumModal(props: { onRematch(): void; onReturnLobby(): void }) {
  return (
    <div class="safe-pad flex h-full w-full items-center justify-center">
      <div class="ui-interactive glass-panel animate-pop-in w-full max-w-lg rounded-3xl p-5">
        <h2 class="mb-4 text-center text-3xl font-black text-amber-300">🏆 {t('results.title')}</h2>
        <div class="scroll-slim max-h-80 space-y-1.5 overflow-y-auto">
          <For each={rankings()}>
            {(row) => (
              <div class="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2">
                <div class="flex items-center gap-2.5">
                  <span class="w-6 text-center text-lg font-black text-amber-300">#{row.rank}</span>
                  <span class="h-3.5 w-3.5 rounded-full" style={{ background: row.color }} />
                  <div>
                    <div class="text-sm font-bold text-white">
                      {row.nameSnapshot} {row.isAi ? '🤖' : ''}
                    </div>
                    <div class="text-[11px] font-semibold text-slate-300">
                      {getVehicleName(row.vehicleId)} • {row.maxSpeedKmh} km/h
                    </div>
                  </div>
                </div>
                <div class="text-right font-mono text-xs font-bold text-slate-200">
                  <div>{row.finishTimeMs ? formatRaceTimeMs(row.finishTimeMs) : 'DNF'}</div>
                  <div class="text-emerald-300">+{row.points} pt</div>
                </div>
              </div>
            )}
          </For>
        </div>

        <Show when={isHostPlayer()}>
          <div class="mt-4 flex gap-2.5">
            <button
              type="button"
              onClick={props.onReturnLobby}
              class="candy-btn candy-btn-ghost flex-1 py-3 text-sm"
            >
              {t('results.returnLobby')}
            </button>
            <button
              type="button"
              onClick={props.onRematch}
              class="candy-btn candy-btn-primary flex-1 py-3 text-sm"
            >
              🔁 {t('results.rematch')}
            </button>
          </div>
        </Show>
      </div>
    </div>
  );
}
