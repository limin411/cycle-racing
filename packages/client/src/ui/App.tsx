import { For, Match, Show, Switch } from 'solid-js';
import { tr } from '../i18n/reactive';
import { hdProgress, roomSnapshot, type StoreSettings, screenMode, toasts } from '../store/gameStore';
import { JoinScreen } from './components/JoinScreen';
import { LobbyPanel } from './components/LobbyPanel';
import { PodiumModal } from './components/PodiumModal';
import { RaceHud } from './components/RaceHud';
import { RecordsModal } from './components/RecordsModal';
import { SettingsDrawer } from './components/SettingsDrawer';
import { TouchControls } from './components/TouchControls';
import { TvOverlay } from './components/TvOverlay';

export interface AppActions {
  onJoin(payload: { name: string; color: string; hatId: string; device: 'pc' | 'mobile' }): void;
  onEnterTv(): void;
  onExitTv(): void;
  onConfigPatch(patch: Record<string, unknown>): void;
  onSelectVehicle(vehicleId: string): void;
  onReady(ready: boolean): void;
  onStartRace(): void;
  onCancelCountdown(): void;
  onStartVote(): void;
  onCastVote(candidateId: string): void;
  onKick(playerId: string): void;
  onRematch(): void;
  onReturnLobby(): void;
  onUseItemSlot(slot: 0 | 1): void;
  onEmote(emote: 'laugh' | 'cheer' | 'fire' | 'shock'): void;
  onBell(): void;
  onUpdateSettings(patch: Partial<StoreSettings>): void;
  onClearHdCache(): void;
  onTouchSteer(v: number): void;
  onTouchBrake(v: boolean): void;
  onTouchBoost(v: boolean): void;
  onTouchHop(): void;
}

export function App(props: { actions: AppActions }) {
  return (
    <div class="relative h-full w-full">
      <Switch>
        <Match when={screenMode() === 'tv'}>
          <TvOverlay onExitToPlayer={props.actions.onExitTv} />
        </Match>
        <Match when={screenMode() === 'join'}>
          <JoinScreen onJoin={props.actions.onJoin} onEnterTv={props.actions.onEnterTv} />
        </Match>
        <Match when={screenMode() === 'connected'}>
          <Switch>
            <Match when={roomSnapshot().phase === 'lobby' || roomSnapshot().phase === 'countdown'}>
              <Show
                when={roomSnapshot().phase === 'lobby'}
                fallback={
                  <RaceHud
                    onUseItemSlot={props.actions.onUseItemSlot}
                    onEmote={props.actions.onEmote}
                    onBell={props.actions.onBell}
                  />
                }
              >
                <LobbyPanel
                  onConfigPatch={props.actions.onConfigPatch}
                  onSelectVehicle={props.actions.onSelectVehicle}
                  onReady={props.actions.onReady}
                  onStartRace={props.actions.onStartRace}
                  onCancelCountdown={props.actions.onCancelCountdown}
                  onStartVote={props.actions.onStartVote}
                  onCastVote={props.actions.onCastVote}
                  onKick={props.actions.onKick}
                />
              </Show>
            </Match>
            <Match when={roomSnapshot().phase === 'racing'}>
              <RaceHud
                onUseItemSlot={props.actions.onUseItemSlot}
                onEmote={props.actions.onEmote}
                onBell={props.actions.onBell}
              />
              <TouchControls
                onSteerChange={props.actions.onTouchSteer}
                onBrakeChange={props.actions.onTouchBrake}
                onBoostChange={props.actions.onTouchBoost}
                onHop={props.actions.onTouchHop}
              />
            </Match>
            <Match when={roomSnapshot().phase === 'results'}>
              <PodiumModal onRematch={props.actions.onRematch} onReturnLobby={props.actions.onReturnLobby} />
            </Match>
          </Switch>
        </Match>
      </Switch>

      {/* Ultra HD Preload Progress Banner */}
      <Show when={hdProgress().active}>
        <div
          id="hd-progress-banner"
          class="glass-panel pointer-events-none fixed left-1/2 top-3 z-40 w-72 -translate-x-1/2 rounded-2xl px-4 py-2.5"
        >
          <div class="mb-1 flex justify-between text-xs font-bold text-amber-200">
            <span class="truncate">{hdProgress().label || tr('hd.downloading')}</span>
            <span>{hdProgress().percent}%</span>
          </div>
          <div class="h-1.5 w-full overflow-hidden rounded-full bg-white/15">
            <div
              class="h-full bg-gradient-to-r from-amber-300 to-rose-400 transition-all"
              style={{ width: `${hdProgress().percent}%` }}
            />
          </div>
        </div>
      </Show>

      {/* Toasts */}
      <div class="pointer-events-none fixed bottom-20 left-1/2 z-50 flex -translate-x-1/2 flex-col items-center gap-1.5">
        <For each={toasts()}>
          {(toast) => (
            <div
              class={`glass-panel animate-pop-in rounded-xl px-3.5 py-2 text-xs font-bold ${
                toast.kind === 'warn'
                  ? 'border-amber-300/40 text-amber-200'
                  : toast.kind === 'success'
                    ? 'border-emerald-300/40 text-emerald-200'
                    : 'text-white'
              }`}
            >
              {toast.text}
            </div>
          )}
        </For>
      </div>

      <SettingsDrawer
        onUpdate={props.actions.onUpdateSettings}
        onClearHdCache={props.actions.onClearHdCache}
      />
      <RecordsModal />
    </div>
  );
}
