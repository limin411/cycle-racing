import { Show } from 'solid-js';
import { tr } from '../../i18n/reactive';
import { isMobileDevice, roomSnapshot, uiSettings } from '../../store/gameStore';

export function TouchControls(props: {
  onSteerChange(v: number): void;
  onBrakeChange(v: boolean): void;
  onBoostChange(v: boolean): void;
  onHop(): void;
}) {
  return (
    <Show when={isMobileDevice() && roomSnapshot().phase === 'racing'}>
      <div
        aria-label={tr('touch.aria')}
        class="safe-pad pointer-events-none fixed inset-x-0 bottom-0 z-20 flex items-end justify-between pb-3"
      >
        <div class="ui-interactive flex items-center gap-2.5">
          <button
            type="button"
            aria-label={tr('touch.left')}
            onPointerDown={() => props.onSteerChange(-1)}
            onPointerUp={() => props.onSteerChange(0)}
            onPointerCancel={() => props.onSteerChange(0)}
            onPointerLeave={() => props.onSteerChange(0)}
            class="glass-panel flex h-16 w-16 items-center justify-center rounded-2xl text-2xl font-black text-white active:scale-95"
          >
            ◀
          </button>
          <button
            type="button"
            aria-label={tr('touch.right')}
            onPointerDown={() => props.onSteerChange(1)}
            onPointerUp={() => props.onSteerChange(0)}
            onPointerCancel={() => props.onSteerChange(0)}
            onPointerLeave={() => props.onSteerChange(0)}
            class="glass-panel flex h-16 w-16 items-center justify-center rounded-2xl text-2xl font-black text-white active:scale-95"
          >
            ▶
          </button>
        </div>

        <div class="ui-interactive flex items-center gap-2">
          <button
            type="button"
            onPointerDown={() => props.onBrakeChange(true)}
            onPointerUp={() => props.onBrakeChange(false)}
            onPointerCancel={() => props.onBrakeChange(false)}
            class="glass-panel h-14 w-14 rounded-2xl text-xs font-black text-rose-300 active:scale-95"
          >
            {tr('touch.brake')}
          </button>
          <button
            type="button"
            onPointerDown={props.onHop}
            class="glass-panel h-14 w-14 rounded-2xl text-xs font-black text-sky-300 active:scale-95"
          >
            {tr('touch.hop')}
          </button>
          <button
            type="button"
            onPointerDown={() => props.onBoostChange(true)}
            onPointerUp={() => props.onBoostChange(false)}
            onPointerCancel={() => props.onBoostChange(false)}
            class="candy-btn candy-btn-primary h-16 w-16 rounded-2xl text-xs font-black"
          >
            {uiSettings().autoCruise ? tr('touch.boost') : tr('touch.go')}
          </button>
        </div>
      </div>
    </Show>
  );
}
