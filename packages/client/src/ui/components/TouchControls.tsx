import { createSignal, onCleanup, Show } from 'solid-js';
import { tr } from '../../i18n/reactive';
import { isMobileDevice, roomSnapshot, uiSettings } from '../../store/gameStore';

const JOYSTICK_DEADZONE = 0.08;
const JOYSTICK_FULL_LOCK_FRAC = 0.82;
const JOYSTICK_RESPONSE_EXP = 1.25;

function applyJoystickCurve(raw: number): number {
  const safe = Number.isFinite(raw) ? raw : 0;
  const abs = Math.abs(safe);
  if (abs <= JOYSTICK_DEADZONE) return 0;
  const scaled = Math.max(
    0,
    Math.min(1, (abs - JOYSTICK_DEADZONE) / (JOYSTICK_FULL_LOCK_FRAC - JOYSTICK_DEADZONE)),
  );
  return Math.sign(safe) * scaled ** JOYSTICK_RESPONSE_EXP;
}

export function TouchControls(props: {
  onSteerChange(v: number): void;
  onBrakeChange(v: boolean): void;
  onBoostChange(v: boolean): void;
  onHop(): void;
}) {
  const steerPointers = new Map<number, -1 | 1>();
  let padRef: HTMLDivElement | undefined;
  let stickRef: HTMLDivElement | undefined;
  let stickPointerId: number | null = null;
  const [knobOffset, setKnobOffset] = createSignal(0);
  const [stickVal, setStickVal] = createSignal(0);
  const [leftActive, setLeftActive] = createSignal(false);
  const [rightActive, setRightActive] = createSignal(false);

  const syncButtonSteer = () => {
    let dir = 0;
    let hasLeft = false;
    let hasRight = false;
    for (const v of steerPointers.values()) {
      if (v === -1) hasLeft = true;
      else hasRight = true;
      dir = v; // last active touch wins cleanly
    }
    setLeftActive(hasLeft);
    setRightActive(hasRight);
    props.onSteerChange(steerPointers.size > 0 ? dir : 0);
  };

  const pickArrowDir = (clientX: number, clientY: number): -1 | 1 | null => {
    const el = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>('[data-steer-dir]');
    if (!el || !padRef?.contains(el)) return null;
    const raw = el.getAttribute('data-steer-dir');
    return raw === '-1' ? -1 : raw === '1' ? 1 : null;
  };

  const onPadPointerDown = (e: PointerEvent) => {
    const dir = pickArrowDir(e.clientX, e.clientY);
    if (dir === null) return;
    e.preventDefault();
    try {
      padRef?.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    steerPointers.set(e.pointerId, dir);
    syncButtonSteer();
  };

  const onPadPointerMove = (e: PointerEvent) => {
    if (!steerPointers.has(e.pointerId)) return;
    e.preventDefault();
    // Slide-steering across ◀ / ▶ switches direction smoothly without releasing the thumb.
    const dir = pickArrowDir(e.clientX, e.clientY);
    if (dir !== null && steerPointers.get(e.pointerId) !== dir) {
      steerPointers.set(e.pointerId, dir);
      syncButtonSteer();
    }
  };

  const onPadPointerEnd = (e: PointerEvent) => {
    if (!steerPointers.delete(e.pointerId)) return;
    try {
      padRef?.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    syncButtonSteer();
  };

  const updateStick = (e: PointerEvent) => {
    if (!stickRef) return;
    const rect = stickRef.getBoundingClientRect();
    const half = Math.max(rect.width / 2, 1);
    const raw = Math.max(-1, Math.min(1, (e.clientX - (rect.left + half)) / half));
    setKnobOffset(raw * rect.width * 0.34);
    const curved = applyJoystickCurve(raw);
    setStickVal(curved);
    props.onSteerChange(curved);
  };

  const onStickPointerDown = (e: PointerEvent) => {
    if (stickPointerId !== null) return;
    e.preventDefault();
    stickPointerId = e.pointerId;
    try {
      stickRef?.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    updateStick(e);
  };

  const onStickPointerMove = (e: PointerEvent) => {
    if (stickPointerId !== e.pointerId) return;
    e.preventDefault();
    updateStick(e);
  };

  const onStickPointerEnd = (e: PointerEvent) => {
    if (stickPointerId !== e.pointerId) return;
    try {
      stickRef?.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    stickPointerId = null;
    setKnobOffset(0);
    setStickVal(0);
    props.onSteerChange(0);
  };

  onCleanup(() => {
    steerPointers.clear();
    stickPointerId = null;
    props.onSteerChange(0);
    props.onBrakeChange(false);
    props.onBoostChange(false);
  });

  return (
    <Show when={isMobileDevice() && roomSnapshot().phase === 'racing'}>
      <fieldset
        aria-label={tr('touch.aria')}
        class="safe-pad pointer-events-none fixed inset-x-0 bottom-0 z-20 m-0 flex items-end justify-between border-0 p-0 pb-3"
      >
        <Show
          when={uiSettings().mobileSteerMode === 'joystick'}
          fallback={
            <div
              ref={padRef}
              onPointerDown={onPadPointerDown}
              onPointerMove={onPadPointerMove}
              onPointerUp={onPadPointerEnd}
              onPointerCancel={onPadPointerEnd}
              class="ui-interactive flex touch-none select-none items-center gap-2.5"
            >
              <button
                type="button"
                data-steer-dir="-1"
                aria-label={tr('touch.left')}
                class={`glass-panel flex h-16 w-16 items-center justify-center rounded-2xl text-2xl font-black text-white transition-transform ${
                  leftActive() ? 'scale-95 bg-white/25' : ''
                }`}
              >
                ◀
              </button>
              <button
                type="button"
                data-steer-dir="1"
                aria-label={tr('touch.right')}
                class={`glass-panel flex h-16 w-16 items-center justify-center rounded-2xl text-2xl font-black text-white transition-transform ${
                  rightActive() ? 'scale-95 bg-white/25' : ''
                }`}
              >
                ▶
              </button>
            </div>
          }
        >
          <div
            ref={stickRef}
            role="slider"
            tabIndex={0}
            aria-label={tr('touch.joystick')}
            aria-valuemin={-1}
            aria-valuemax={1}
            aria-valuenow={Math.round(stickVal() * 100) / 100}
            onPointerDown={onStickPointerDown}
            onPointerMove={onStickPointerMove}
            onPointerUp={onStickPointerEnd}
            onPointerCancel={onStickPointerEnd}
            class="glass-panel ui-interactive relative flex h-16 w-40 touch-none select-none items-center justify-center rounded-full"
          >
            <div class="h-1.5 w-28 rounded-full bg-white/20" />
            <div
              style={{ transform: `translateX(${knobOffset().toFixed(1)}px)` }}
              class="absolute h-12 w-12 rounded-full border-2 border-white/60 bg-white/30 shadow-lg"
            />
          </div>
        </Show>

        <div class="ui-interactive flex touch-none select-none items-center gap-2">
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              props.onBrakeChange(true);
            }}
            onPointerUp={() => props.onBrakeChange(false)}
            onPointerCancel={() => props.onBrakeChange(false)}
            class="glass-panel h-14 w-14 rounded-2xl text-xs font-black text-rose-300 active:scale-95"
          >
            {tr('touch.brake')}
          </button>
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              props.onHop();
            }}
            class="glass-panel h-14 w-14 rounded-2xl text-xs font-black text-sky-300 active:scale-95"
          >
            {tr('touch.hop')}
          </button>
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              props.onBoostChange(true);
            }}
            onPointerUp={() => props.onBoostChange(false)}
            onPointerCancel={() => props.onBoostChange(false)}
            class="candy-btn candy-btn-primary h-16 w-16 rounded-2xl text-xs font-black"
          >
            {uiSettings().autoCruise ? tr('touch.boost') : tr('touch.go')}
          </button>
        </div>
      </fieldset>
    </Show>
  );
}
