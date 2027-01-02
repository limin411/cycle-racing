import { For, Show } from 'solid-js';
import { getTrackName, t } from '../../i18n';
import { eventConfig, lanInfo, roomSnapshot, setTvCameraMode, tvCameraMode } from '../../store/gameStore';

export function TvOverlay(props: { onExitToPlayer(): void }) {
  const cams: Array<'auto' | 'chase' | 'duel' | 'aerial' | 'hero'> = [
    'auto',
    'chase',
    'duel',
    'aerial',
    'hero',
  ];

  return (
    <div class="safe-pad flex h-full w-full flex-col justify-between" data-testid="tv-overlay">
      <div class="flex items-start justify-between gap-3">
        <div class="glass-panel rounded-2xl px-4 py-2.5">
          <div class="text-xs font-black uppercase tracking-widest text-amber-300">
            📺 {t('tv.badge')} • {eventConfig().title}
          </div>
          <div class="text-lg font-black text-white">{getTrackName(roomSnapshot().trackId)}</div>
        </div>
        <div class="ui-interactive flex items-center gap-2">
          <For each={cams}>
            {(m) => (
              <button
                type="button"
                onClick={() => setTvCameraMode(m)}
                class={`candy-btn px-2.5 py-1.5 text-xs uppercase ${
                  tvCameraMode() === m ? 'candy-btn-primary' : 'candy-btn-ghost'
                }`}
              >
                {m}
              </button>
            )}
          </For>
          <button
            type="button"
            data-testid="tv-exit-btn"
            onClick={props.onExitToPlayer}
            class="candy-btn candy-btn-ghost px-3 py-1.5 text-xs"
          >
            🎮 {t('tv.exitToPlayer')}
          </button>
        </div>
      </div>

      <div class="flex items-end justify-between gap-3">
        <Show when={lanInfo().qrDataUrl}>
          <div class="glass-panel flex items-center gap-3 rounded-2xl p-2.5">
            <img src={lanInfo().qrDataUrl} alt="Scan QR" class="h-20 w-20 rounded-lg bg-white p-1" />
            <div>
              <div class="text-xs font-black text-amber-300">{t('tv.scanHint')}</div>
              <div class="text-sm font-bold text-white">{lanInfo().lanUrl}</div>
            </div>
          </div>
        </Show>

        <div class="glass-panel min-w-52 rounded-2xl p-3">
          <div class="mb-1.5 text-xs font-black uppercase tracking-wider text-slate-300">
            Live Field ({roomSnapshot().players.filter((p) => p.role === 'racer').length})
          </div>
          <div class="space-y-1">
            <For
              each={roomSnapshot()
                .players.filter((p) => p.role === 'racer')
                .slice(0, 8)}
            >
              {(p, idx) => (
                <div class="flex items-center justify-between text-xs font-bold">
                  <span class="flex items-center gap-1.5">
                    <span class="w-4 text-amber-300">{idx() + 1}</span>
                    <span class="h-2.5 w-2.5 rounded-full" style={{ background: p.color }} />
                    <span class="truncate text-white">{p.name}</span>
                  </span>
                  <span class="text-slate-300">{p.points}pt</span>
                </div>
              )}
            </For>
          </div>
        </div>
      </div>
    </div>
  );
}
