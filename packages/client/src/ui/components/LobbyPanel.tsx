import {
  AI_DIFFICULTIES,
  GAME_MODES,
  getCatalog,
  getVehicleStatBars,
  GUNDAM_VEHICLE_ID,
  isPlayerSelectableVehicle,
  LAYOUT_VARIANTS,
  MUTATOR_IDS,
  PARTY_PRESETS,
  resolveEffectiveVehicleId,
  SPACE_TRACK_ID,
} from '@cycle-racing/shared';
import { createMemo, For, Show } from 'solid-js';
import {
  tr,
  trAi,
  trMode,
  trMutator,
  trPreset,
  trTrack,
  trVariant,
  trVehicle,
} from '../../i18n/reactive';
import {
  isHostPlayer,
  lanInfo,
  localPlayerId,
  pushToast,
  roomSnapshot,
  setRecordsOpen,
  setSettingsOpen,
} from '../../store/gameStore';
import { CandyToggle } from './CandyToggle';
import { CustomSelect } from './CustomSelect';

export function LobbyPanel(props: {
  onConfigPatch(patch: Record<string, unknown>): void;
  onSelectVehicle(vehicleId: string): void;
  onReady(ready: boolean): void;
  onStartRace(): void;
  onCancelCountdown(): void;
  onStartVote(): void;
  onCastVote(candidateId: string): void;
  onKick(playerId: string): void;
}) {
  const catalog = getCatalog();
  const tracks = createMemo(() =>
    catalog.tracks
      .filter((trEntry) => !trEntry.hidden)
      .map((trEntry) => ({ value: trEntry.id, label: trTrack(trEntry.id, trEntry.displayName) })),
  );
  // Orbital track deploys every racer as a Gundam (no choice); every other track offers bikes only.
  const isSpaceTrack = createMemo(() => roomSnapshot().trackId === SPACE_TRACK_ID);
  const vehicles = createMemo(() =>
    catalog.vehicles
      .filter((v) => !v.hidden)
      .filter((v) => (isSpaceTrack() ? v.id === GUNDAM_VEHICLE_ID : isPlayerSelectableVehicle(v.id)))
      .map((v) => ({ value: v.id, label: trVehicle(v.id, v.displayName) })),
  );
  const modeOptions = createMemo(() => GAME_MODES.map((m) => ({ value: m, label: trMode(m) })));
  const variantOptions = createMemo(() =>
    LAYOUT_VARIANTS.map((v) => ({ value: v, label: trVariant(v) })),
  );
  const aiDiffOptions = createMemo(() =>
    AI_DIFFICULTIES.map((d) => ({ value: d, label: trAi(d) })),
  );

  const me = createMemo(() => roomSnapshot().players.find((p) => p.id === localPlayerId()));
  const myVehicleId = createMemo(() =>
    resolveEffectiveVehicleId(roomSnapshot().trackId, me()?.vehicleId ?? 'road_bike'),
  );
  const myStatBars = createMemo(() => getVehicleStatBars(myVehicleId()));

  const toggleMutator = (m: string) => {
    const cur = roomSnapshot().mutators;
    const next = cur.includes(m) ? cur.filter((x) => x !== m) : [...cur, m];
    props.onConfigPatch({ mutators: next });
  };

  const copyLanUrl = async () => {
    try {
      await navigator.clipboard.writeText(lanInfo().lanUrl);
      pushToast(tr('lan.copied'), 'success');
    } catch {
      pushToast(tr('lan.copyFailed'), 'warn');
    }
  };

  return (
    <div class="safe-pad flex h-full w-full flex-col gap-3 overflow-hidden">
      {/* Top Bar */}
      <div class="ui-interactive flex items-center justify-between gap-2">
        <div class="glass-panel flex items-center gap-2 rounded-2xl px-3.5 py-2">
          <span class="text-sm font-black text-amber-300">🏁 {trTrack(roomSnapshot().trackId)}</span>
          <span class="rounded-md bg-white/15 px-2 py-0.5 text-[11px] font-bold">
            {tr('lobby.engineBadge', {
              physicsHz: roomSnapshot().physicsHz,
              syncHz: roomSnapshot().syncHz,
            })}
          </span>
        </div>
        <div class="flex items-center gap-2">
          <button
            type="button"
            aria-label={tr('global.records')}
            title={tr('global.records')}
            onClick={() => setRecordsOpen(true)}
            class="candy-btn candy-btn-ghost px-3 py-2 text-xs"
          >
            🏆
          </button>
          <button
            type="button"
            aria-label={tr('global.settings')}
            title={tr('global.settings')}
            onClick={() => setSettingsOpen(true)}
            class="candy-btn candy-btn-ghost px-3 py-2 text-xs"
          >
            ⚙️
          </button>
        </div>
      </div>

      {/* Main Content Grid */}
      <div class="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto md:grid-cols-12 md:overflow-hidden">
        {/* Left: Players & Vehicle */}
        <div class="ui-interactive glass-panel scroll-slim flex flex-col gap-3 overflow-y-auto rounded-3xl p-4 md:col-span-4">
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-black uppercase tracking-wider text-slate-200">
              {tr('lobby.playersListTitle')} ({roomSnapshot().players.filter((p) => p.role === 'racer').length}
              )
            </h2>
          </div>

          <div class="space-y-1.5">
            <For each={roomSnapshot().players.filter((p) => p.role !== 'tv')}>
              {(p) => (
                <div class="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2">
                  <div class="flex min-w-0 items-center gap-2">
                    <span
                      class="h-3.5 w-3.5 shrink-0 rounded-full border border-white/50"
                      style={{ background: p.color }}
                    />
                    <span class="truncate text-sm font-bold text-white">{p.name}</span>
                    <Show when={p.isHost}>
                      <span class="rounded bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-black text-amber-300">
                        {tr('common.host')}
                      </span>
                    </Show>
                    <Show when={p.isAi}>
                      <span class="rounded bg-sky-400/20 px-1.5 py-0.5 text-[10px] font-black text-sky-300">
                        {tr('common.ai')}
                      </span>
                    </Show>
                  </div>
                  <div class="flex items-center gap-2">
                    <span class={`text-xs font-black ${p.ready ? 'text-emerald-400' : 'text-slate-400'}`}>
                      {p.ready ? '✓' : '…'}
                    </span>
                    <Show when={isHostPlayer() && !p.isHost && !p.isAi}>
                      <button
                        type="button"
                        aria-label={tr('lobby.kick')}
                        title={tr('lobby.kick')}
                        onClick={() => props.onKick(p.id)}
                        class="rounded-md bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-bold text-rose-300 hover:bg-rose-500/40"
                      >
                        ×
                      </button>
                    </Show>
                  </div>
                </div>
              )}
            </For>
          </div>

          <div class="border-t border-white/10 pt-3">
            <CustomSelect
              id="lobby-vehicle-select"
              label={tr('lobby.vehicleLabel')}
              value={myVehicleId()}
              options={vehicles()}
              disabled={isSpaceTrack()}
              onChange={props.onSelectVehicle}
            />
            <div class="mt-2 grid grid-cols-3 gap-2 text-[11px] font-bold text-slate-200">
              <div class="rounded-lg bg-white/5 p-1.5">
                <div class="mb-1 flex justify-between"><span>{tr('lobby.statSpeed')}</span><span>{myStatBars().speed}</span></div>
                <div class="h-1.5 rounded-full bg-slate-900/70"><div class="h-full rounded-full bg-amber-400" style={{ width: `${myStatBars().speed}%` }} /></div>
              </div>
              <div class="rounded-lg bg-white/5 p-1.5">
                <div class="mb-1 flex justify-between"><span>{tr('lobby.statStability')}</span><span>{myStatBars().stability}</span></div>
                <div class="h-1.5 rounded-full bg-slate-900/70"><div class="h-full rounded-full bg-emerald-400" style={{ width: `${myStatBars().stability}%` }} /></div>
              </div>
              <div class="rounded-lg bg-white/5 p-1.5">
                <div class="mb-1 flex justify-between"><span>{tr('lobby.statAir')}</span><span>{myStatBars().air}</span></div>
                <div class="h-1.5 rounded-full bg-slate-900/70"><div class="h-full rounded-full bg-sky-400" style={{ width: `${myStatBars().air}%` }} /></div>
              </div>
            </div>
          </div>

          <Show when={lanInfo().qrDataUrl}>
            <div class="mt-auto flex items-center gap-3 rounded-2xl border border-white/15 bg-black/35 p-2.5">
              <img src={lanInfo().qrDataUrl} alt={tr('lan.qrAlt')} class="h-16 w-16 rounded-lg bg-white p-1" />
              <div class="min-w-0 flex-1">
                <div class="truncate text-xs font-bold text-slate-200">{lanInfo().lanUrl}</div>
                <button
                  type="button"
                  onClick={copyLanUrl}
                  class="candy-btn candy-btn-ghost mt-1.5 px-2.5 py-1 text-[11px]"
                >
                  📋 {tr('lan.copy')}
                </button>
              </div>
            </div>
          </Show>
        </div>

        {/* Right: Host Config + Map Vote */}
        <div class="ui-interactive glass-panel scroll-slim flex flex-col gap-3 overflow-y-auto rounded-3xl p-4 md:col-span-5 md:col-start-8">
          <div class="flex flex-wrap gap-1.5">
            <For each={PARTY_PRESETS}>
              {(preset) => (
                <button
                  type="button"
                  disabled={!isHostPlayer()}
                  onClick={() => props.onConfigPatch({ partyPresetId: preset.id })}
                  class="candy-btn candy-btn-ghost px-2.5 py-1 text-[11px]"
                >
                  ⚡ {trPreset(preset.id)}
                </button>
              )}
            </For>
          </div>

          <div class="grid grid-cols-2 gap-2.5">
            <CustomSelect
              id="lobby-track-select"
              label={tr('lobby.track')}
              value={roomSnapshot().trackId}
              options={tracks()}
              disabled={!isHostPlayer()}
              onChange={(trackId) => props.onConfigPatch({ trackId })}
            />
            <CustomSelect
              id="lobby-mode-select"
              label={tr('lobby.mode')}
              value={roomSnapshot().mode}
              options={modeOptions()}
              disabled={!isHostPlayer()}
              onChange={(mode) => props.onConfigPatch({ mode })}
            />
            <CustomSelect
              id="lobby-variant-select"
              label={tr('lobby.layoutVariant')}
              value={roomSnapshot().layoutVariant}
              options={variantOptions()}
              disabled={!isHostPlayer()}
              onChange={(layoutVariant) => props.onConfigPatch({ layoutVariant })}
            />
            <CustomSelect
              id="lobby-ai-diff"
              label={tr('lobby.aiDifficulty')}
              value={roomSnapshot().aiDifficulty}
              options={aiDiffOptions()}
              disabled={!isHostPlayer()}
              onChange={(aiDifficulty) => props.onConfigPatch({ aiDifficulty })}
            />
          </div>

          <div class="flex flex-wrap gap-1.5">
            <For each={MUTATOR_IDS}>
              {(m) => (
                <button
                  type="button"
                  disabled={!isHostPlayer()}
                  onClick={() => toggleMutator(m)}
                  class={`rounded-lg border px-2 py-1 text-[11px] font-bold transition ${
                    roomSnapshot().mutators.includes(m)
                      ? 'border-amber-300 bg-amber-400/25 text-amber-200'
                      : 'border-white/15 bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  {trMutator(m)}
                </button>
              )}
            </For>
          </div>

          <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <CandyToggle
              label={tr('lobby.itemsToggle')}
              checked={roomSnapshot().itemsEnabled}
              disabled={!isHostPlayer()}
              onChange={(itemsEnabled) => props.onConfigPatch({ itemsEnabled })}
            />
            <CandyToggle
              label={tr('lobby.rubberBandToggle')}
              checked={roomSnapshot().rubberBandEnabled}
              disabled={!isHostPlayer()}
              onChange={(rubberBandEnabled) => props.onConfigPatch({ rubberBandEnabled })}
            />
            <CandyToggle
              label={tr('lobby.fairStatsToggle')}
              checked={roomSnapshot().fairStats}
              disabled={!isHostPlayer()}
              onChange={(fairStats) => props.onConfigPatch({ fairStats })}
            />
            <CandyToggle
              label={tr('lobby.aiFillToggle')}
              checked={roomSnapshot().aiEnabled}
              disabled={!isHostPlayer()}
              onChange={(aiEnabled) => props.onConfigPatch({ aiEnabled })}
            />
          </div>

          <Show when={roomSnapshot().voteActive}>
            <div class="rounded-2xl border border-amber-300/40 bg-amber-500/10 p-3">
              <div class="mb-2 text-xs font-black text-amber-300">🗺 {tr('vote.title')}</div>
              <div class="grid grid-cols-3 gap-2">
                <For each={roomSnapshot().voteCandidates}>
                  {(c) => (
                    <button
                      type="button"
                      onClick={() => props.onCastVote(c.id)}
                      class="rounded-xl border border-white/20 bg-slate-900/70 p-2 text-center text-xs font-bold hover:border-amber-300"
                    >
                      <div class="truncate">{trTrack(c.trackId)}</div>
                      <div class="mt-0.5 text-amber-300">{tr('vote.votes', { count: c.votes })}</div>
                    </button>
                  )}
                </For>
              </div>
            </div>
          </Show>

          <div class="mt-auto flex flex-wrap gap-2 pt-2">
            <button
              type="button"
              data-testid="ready-toggle-btn"
              onClick={() => props.onReady(!(me()?.ready ?? true))}
              class={`candy-btn flex-1 py-3 text-sm ${
                me()?.ready ? 'candy-btn-ghost' : 'bg-emerald-500 text-white'
              }`}
            >
              {me()?.ready ? `✓ ${tr('lobby.readyTag')}` : tr('lobby.ready')}
            </button>
            <Show when={isHostPlayer()}>
              <button
                type="button"
                aria-label={tr('vote.start')}
                title={tr('vote.start')}
                onClick={props.onStartVote}
                class="candy-btn candy-btn-ghost px-3 py-3 text-sm"
              >
                🗳
              </button>
              <Show
                when={roomSnapshot().phase === 'countdown'}
                fallback={
                  <button
                    type="button"
                    data-testid="start-race-btn"
                    onClick={props.onStartRace}
                    class="candy-btn candy-btn-primary flex-1 py-3 text-sm"
                  >
                    🚀 {tr('lobby.startRace')}
                  </button>
                }
              >
                <button
                  type="button"
                  onClick={props.onCancelCountdown}
                  class="candy-btn flex-1 bg-rose-500 py-3 text-sm text-white"
                >
                  ✕ {tr('countdown.cancel')} ({roomSnapshot().countdownSec}s)
                </button>
              </Show>
            </Show>
          </div>
        </div>
      </div>
    </div>
  );
}
