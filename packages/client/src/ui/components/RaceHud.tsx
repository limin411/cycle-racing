import { Show } from 'solid-js';
import { tr, trItem, trSurface } from '../../i18n/reactive';
import { hudTelemetry, roomSnapshot, setSettingsOpen } from '../../store/gameStore';
import { formatRaceTimeMs } from '../hudState';

export function RaceHud(props: {
  onUseItemSlot(slot: 0 | 1): void;
  onEmote(emote: 'laugh' | 'cheer' | 'fire' | 'shock'): void;
  onBell(): void;
}) {
  const boostPct = () => Math.max(0, Math.min(100, Math.round(hudTelemetry().boostEnergy)));

  return (
    <div class="safe-pad pointer-events-none flex h-full w-full flex-col justify-between">
      {/* Top HUD */}
      <div class="flex items-start justify-between gap-2">
        <div class="glass-panel flex items-center gap-3 rounded-2xl px-3.5 py-2">
          <div class="text-center leading-none">
            <span class="text-3xl font-black text-amber-300">{hudTelemetry().rank}</span>
            <span class="text-xs font-bold text-slate-300">/{hudTelemetry().totalRacers}</span>
          </div>
          <div class="h-7 w-px bg-white/15" />
          <div class="text-xs font-bold">
            <div class="text-slate-300">
              {tr('hud.lap')}{' '}
              <span class="text-base font-black text-white">
                {hudTelemetry().lap}/{hudTelemetry().totalLaps}
              </span>
            </div>
            <div class="font-mono text-slate-300">{formatRaceTimeMs(hudTelemetry().raceTimeMs)}</div>
          </div>
        </div>

        <Show when={roomSnapshot().mode === 'crown_chase'}>
          <div class="glass-panel rounded-2xl px-3 py-1.5 text-center text-sm font-black text-amber-300">
            👑 {Math.ceil(roomSnapshot().crownRemainingSec)}s
          </div>
        </Show>

        <Show when={roomSnapshot().mode === 'team_battle'}>
          <div class="glass-panel flex items-center gap-3 rounded-2xl px-3.5 py-1.5 text-sm font-black">
            <span class="text-rose-400">
              {tr('team.red')} {roomSnapshot().teamRedScore}
            </span>
            <span class="text-sky-400">
              {tr('team.blue')} {roomSnapshot().teamBlueScore}
            </span>
          </div>
        </Show>

        <div class="ui-interactive flex items-center gap-2">
          <div class="glass-panel hidden rounded-xl px-2.5 py-1.5 text-[11px] font-mono font-bold text-emerald-300 sm:block">
            {hudTelemetry().fps} FPS • {hudTelemetry().drawCalls} DC • {hudTelemetry().rendererBackend}
          </div>
          <button
            type="button"
            aria-label={tr('global.settings')}
            title={tr('global.settings')}
            onClick={() => setSettingsOpen(true)}
            class="candy-btn candy-btn-ghost h-9 w-9 p-0 text-sm"
          >
            ⚙️
          </button>
        </div>
      </div>

      {/* Center Countdown / Wrong Way */}
      <div class="flex flex-col items-center justify-center">
        <Show when={roomSnapshot().phase === 'countdown' && roomSnapshot().countdownSec > 0}>
          <div class="animate-pop-in text-8xl font-black text-amber-300 drop-shadow-[0_10px_28px_rgba(0,0,0,0.75)]">
            {roomSnapshot().countdownSec}
          </div>
        </Show>
        <Show when={hudTelemetry().wrongWay}>
          <div class="animate-bounce rounded-2xl bg-rose-600/90 px-4 py-1.5 text-lg font-black text-white shadow-xl">
            ↩ {tr('hud.wrongWay')}
          </div>
        </Show>
      </div>

      {/* Bottom HUD */}
      <div class="flex items-end justify-between gap-2 pb-16 sm:pb-0">
        {/* Item Slots */}
        <div class="ui-interactive flex items-center gap-2">
          <button
            type="button"
            data-testid="item-slot-0"
            onClick={() => props.onUseItemSlot(0)}
            class={`glass-panel flex h-16 w-16 flex-col items-center justify-center rounded-2xl border-2 text-center transition ${
              hudTelemetry().heldItem ? 'border-amber-300 bg-amber-400/20' : 'border-white/15 opacity-70'
            }`}
          >
            <span class="text-[10px] font-bold text-slate-300">[1]</span>
            <span class="line-clamp-1 px-1 text-[11px] font-black text-white">
              {hudTelemetry().heldItem ? trItem(hudTelemetry().heldItem as any) : '—'}
            </span>
          </button>
          <button
            type="button"
            data-testid="item-slot-1"
            onClick={() => props.onUseItemSlot(1)}
            class={`glass-panel flex h-14 w-14 flex-col items-center justify-center rounded-2xl border-2 text-center transition ${
              hudTelemetry().heldItem2 ? 'border-sky-300 bg-sky-400/20' : 'border-white/15 opacity-70'
            }`}
          >
            <span class="text-[10px] font-bold text-slate-300">[2]</span>
            <span class="line-clamp-1 px-1 text-[10px] font-black text-white">
              {hudTelemetry().heldItem2 ? trItem(hudTelemetry().heldItem2 as any) : '—'}
            </span>
          </button>
        </div>

        {/* Emotes & Bell */}
        <div class="ui-interactive hidden items-center gap-1.5 sm:flex">
          <button type="button" onClick={props.onBell} class="candy-btn candy-btn-ghost h-9 w-9 p-0">
            🔔
          </button>
          <button
            type="button"
            onClick={() => props.onEmote('laugh')}
            class="candy-btn candy-btn-ghost h-9 w-9 p-0"
          >
            😂
          </button>
          <button
            type="button"
            onClick={() => props.onEmote('fire')}
            class="candy-btn candy-btn-ghost h-9 w-9 p-0"
          >
            🔥
          </button>
        </div>

        {/* Speed & Boost Meter */}
        <div class="glass-panel flex w-44 flex-col gap-1.5 rounded-2xl px-3.5 py-2.5">
          <div class="flex items-baseline justify-between">
            <span class="text-xs font-bold text-slate-300">{trSurface(hudTelemetry().surfaceTag)}</span>
            <span class="font-mono text-2xl font-black leading-none text-white">
              {Math.round(hudTelemetry().speedKmh)} <span class="text-xs font-bold text-slate-300">km/h</span>
            </span>
          </div>
          <div class="h-2.5 w-full overflow-hidden rounded-full bg-slate-900/80">
            <div
              class={`h-full rounded-full transition-all duration-75 ${
                hudTelemetry().boosting
                  ? 'bg-gradient-to-r from-amber-300 via-orange-400 to-rose-500'
                  : 'bg-gradient-to-r from-sky-400 to-emerald-400'
              }`}
              style={{ width: `${boostPct()}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
