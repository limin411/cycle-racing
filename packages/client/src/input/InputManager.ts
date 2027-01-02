/**
 * Unified input layer for PC keyboard, Gamepad API and mobile multi-touch
 * Pointer Events (01-gameplay-and-controls.md §1.2 / §4, 02 §3.3).
 *
 * Pure Vanilla TypeScript — no framework, no external runtime dependencies
 * besides the shared `PlayerInput` type + `clamp` helper. All browser globals
 * (`window`, `document`, `navigator`, `localStorage`, `AudioContext`) are
 * guarded so the module can be imported / instantiated in SSR or tests.
 */

import type { PlayerInput } from '@cycle-racing/shared';
import { clamp } from '@cycle-racing/shared';

export type MobileSteerMode = 'buttons' | 'joystick';

export interface InputManagerOptions {
  /** Optional touch-controls root; when supplied it is bound immediately. */
  container?: HTMLElement | null;
}

type KeyGroup = 'left' | 'right' | 'throttle' | 'brake' | 'boost' | 'hop' | 'lookback' | 'item1' | 'item2';

type TouchAction = 'steer-left' | 'steer-right' | 'brake' | 'item' | 'boost' | 'hop';
type TouchPointerKind = TouchAction | 'joystick';

interface TouchPointerState {
  kind: TouchPointerKind;
  element: HTMLElement;
}

/** PC key bindings (event.code canonical names, with keyboard-layout fallback). */
const KEY_GROUPS: Record<KeyGroup, readonly string[]> = {
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  throttle: ['KeyW', 'ArrowUp'],
  brake: ['KeyS', 'ArrowDown'],
  boost: ['ShiftLeft', 'ShiftRight', 'Shift', 'KeyJ', 'KeyK'],
  hop: ['Space', 'KeyX', 'KeyZ', 'KeyL'],
  lookback: ['KeyC', 'KeyB'],
  item1: ['Digit1', 'Numpad1', 'KeyE', 'Enter', 'NumpadEnter'],
  item2: ['Digit2', 'Numpad2'],
};

const TOGGLE_AUTO_KEY = 'KeyT';

const GAME_KEYS: ReadonlySet<string> = new Set<string>([
  ...KEY_GROUPS.left,
  ...KEY_GROUPS.right,
  ...KEY_GROUPS.throttle,
  ...KEY_GROUPS.brake,
  ...KEY_GROUPS.boost,
  ...KEY_GROUPS.hop,
  ...KEY_GROUPS.lookback,
  ...KEY_GROUPS.item1,
  ...KEY_GROUPS.item2,
  TOGGLE_AUTO_KEY,
]);

const TOUCH_ACTIONS: readonly TouchAction[] = ['steer-left', 'steer-right', 'brake', 'item', 'boost', 'hop'];

/** Smooth yet responsive arcade keyboard steering rates (0 -> 1 in ~83 ms, crisp reversal). */
const STEER_TURN_RATE_PER_SEC = 12;
const STEER_COUNTER_RATE_PER_SEC = 18;
const STEER_RETURN_RATE_PER_SEC = 15;
/** Direct analog steering tracks thumb/stick 1:1 with gentle micro-jitter damping. */
const ANALOG_SMOOTH_HZ = 38;
const ANALOG_RESPONSE_EXP = 1.25;
const GAMEPAD_DEADZONE = 0.14;
const JOYSTICK_DEADZONE = 0.08;
/** Reach full lock slightly inside the visual joystick rim so thumbs never strain. */
const JOYSTICK_FULL_LOCK_FRAC = 0.82;
/** Clamp sampling delta so tab-switch stalls never snap the steering wheel. */
const MAX_SAMPLE_DT_SEC = 0.1;
const MOBILE_STEER_STORAGE_KEY = 'cycle_racing_mobile_steer_mode_v1';

function applyAnalogCurve(raw: number, deadzone: number, fullLockFrac = 1): number {
  const safe = Number.isFinite(raw) ? raw : 0;
  const abs = Math.abs(safe);
  if (abs <= deadzone) return 0;
  const range = Math.max(fullLockFrac - deadzone, 0.05);
  const scaled = clamp((abs - deadzone) / range, 0, 1);
  return Math.sign(safe) * Math.pow(scaled, ANALOG_RESPONSE_EXP);
}

function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function canonicalKey(event: KeyboardEvent): string {
  const code = event.code;
  if (typeof code === 'string' && code.length > 0) return code;
  const key = event.key;
  if (typeof key !== 'string' || key.length === 0) return '';
  if (key === ' ' || key === 'Spacebar') return 'Space';
  if (key === 'Left') return 'ArrowLeft';
  if (key === 'Right') return 'ArrowRight';
  if (key === 'Up') return 'ArrowUp';
  if (key === 'Down') return 'ArrowDown';
  if (key === 'Shift') return 'Shift';
  if (key.length === 1) return `Key${key.toUpperCase()}`;
  return key;
}

function isTextEntryTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as HTMLElement;
  const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (el.isContentEditable === true) return true;
  if (typeof el.getAttribute === 'function') {
    try {
      const attr = el.getAttribute('contenteditable');
      if (attr !== null && attr !== 'false') return true;
    } catch {
      /* ignore cross-realm / detached nodes */
    }
  }
  return false;
}

function isUiActivationTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as HTMLElement;
  const tag = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
  if (tag === 'BUTTON' || tag === 'A') return true;
  if (typeof el.closest === 'function') {
    try {
      return el.closest('button, a, [role="button"]') !== null;
    } catch {
      return false;
    }
  }
  return false;
}

function isTouchAction(value: string | null): value is TouchAction {
  return value !== null && (TOUCH_ACTIONS as readonly string[]).includes(value);
}

function loadPersistedSteerMode(): MobileSteerMode {
  try {
    if (typeof localStorage !== 'undefined') {
      const stored = localStorage.getItem(MOBILE_STEER_STORAGE_KEY);
      if (stored === 'buttons' || stored === 'joystick') return stored;
    }
  } catch {
    /* storage may be blocked (private mode / sandboxed iframe) */
  }
  return 'buttons';
}

function persistSteerMode(mode: MobileSteerMode): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(MOBILE_STEER_STORAGE_KEY, mode);
    }
  } catch {
    /* ignore persistence failures */
  }
}

export class InputManager {
  // Keyboard
  private readonly pressedKeys = new Set<string>();
  private lastSteerKeyDir: -1 | 0 | 1 = 0;
  private keyboardAttached = false;

  // Sampled / predicted control state
  private autoCruise = true;
  private seq = 0;
  private itemUseSeq = 0;
  private itemUseSlot: 0 | 1 | undefined = undefined;
  private steer = 0;
  private targetSteer = 0;
  private steerEngaged = false;
  private lastSampleMs = nowMs();

  // Gamepad
  private gamepadSteer = 0;
  private gamepadBoost = false;
  private gamepadHop = false;
  private gamepadBrake = false;
  private gamepadItemPressed = false;

  // Touch
  private mobileSteerMode: MobileSteerMode = 'buttons';
  private touchContainer: HTMLElement | null = null;
  private touchBound = false;
  private readonly touchPointers = new Map<number, TouchPointerState>();
  private touchJoystickPointerId: number | null = null;
  private touchJoystickSteer = 0;
  private touchSteer = 0;
  private touchSteerEngaged = false;
  private touchBrakeActive = false;
  private touchBoostActive = false;
  private touchHopActive = false;
  private itemPulseTimer: ReturnType<typeof setTimeout> | null = null;

  // Audio
  private audioContext: AudioContext | null = null;

  private disposed = false;

  constructor(options?: InputManagerOptions) {
    this.mobileSteerMode = loadPersistedSteerMode();
    this.attachKeyboardListeners();
    if (options?.container) this.bindTouchControls(options.container);
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /**
   * Sample the current control state.
   * `peek = true` returns the current snapshot without advancing `seq`.
   * Default (`peek = false`) behaves like sampling + incrementing `seq`.
   */
  getInput(peek = false): PlayerInput {
    this.sampleState();
    if (!peek) this.seq += 1;
    return this.buildInput(this.seq);
  }

  /** Sample the current state, advance `seq` and return the normalised input. */
  nextInput(): PlayerInput {
    return this.getInput(false);
  }

  isLookBack(): boolean {
    return this.isHeldGroup('lookback');
  }

  isAutoCruise(): boolean {
    return this.autoCruise;
  }

  setAutoCruise(v: boolean): void {
    this.autoCruise = Boolean(v);
  }

  /** Trigger an item use from UI click/tap (`slot` undefined = first held slot). */
  triggerItemUse(slot?: 0 | 1): void {
    if (this.disposed) return;
    this.itemUseSeq += 1;
    this.itemUseSlot = slot;
  }

  getMobileSteerMode(): MobileSteerMode {
    return this.mobileSteerMode;
  }

  setMobileSteerMode(mode: MobileSteerMode): void {
    if (mode !== 'buttons' && mode !== 'joystick') return;
    const changed = this.mobileSteerMode !== mode;
    this.mobileSteerMode = mode;
    if (changed) this.clearTouchPointers();
    if (this.touchContainer) this.touchContainer.dataset.steerMode = mode;
    persistSteerMode(mode);
  }

  /**
   * Bind delegated Pointer Event listeners to the mobile controls root.
   * The DOM contract (owned by AppUI) is:
   *  - buttons: `[data-touch-action="steer-left" | "steer-right" | "brake" | "item" | "boost"]`
   *  - optional joystick: `[data-touch-joystick="true"]` containing `#touch-stick-knob`
   */
  bindTouchControls(container: HTMLElement): void {
    if (this.disposed || !container) return;
    if (this.touchContainer === container && this.touchBound) {
      container.dataset.steerMode = this.mobileSteerMode;
      return;
    }
    this.unbindTouchControls();
    this.touchContainer = container;
    container.dataset.steerMode = this.mobileSteerMode;
    container.addEventListener('pointerdown', this.onPointerDown, { passive: false });
    container.addEventListener('pointermove', this.onPointerMove, { passive: false });
    container.addEventListener('pointerup', this.onPointerUp, { passive: false });
    container.addEventListener('pointercancel', this.onPointerCancel, { passive: false });
    if (typeof window !== 'undefined') {
      window.addEventListener('pointerup', this.onWindowPointerUp, { passive: false });
      window.addEventListener('pointercancel', this.onWindowPointerCancel, { passive: false });
    }
    this.touchBound = true;
  }

  /** Lazily create / resume the AudioContext from a user-gesture callback. */
  unlockAudio(): void {
    try {
      if (!this.audioContext) {
        if (typeof window === 'undefined') return;
        const w = window;
        const Ctor: typeof AudioContext | undefined =
          w.AudioContext ??
          (w as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) return;
        this.audioContext = new Ctor();
      }
      const ctx = this.audioContext;
      const state = ctx ? (ctx.state as string) : '';
      if (ctx && (state === 'suspended' || state === 'interrupted') && typeof ctx.resume === 'function') {
        const result = ctx.resume();
        if (result && typeof result.catch === 'function') result.catch(() => {});
      }
    } catch {
      /* AudioContext unavailable or blocked by autoplay policy */
    }
  }

  getAudioContext(): AudioContext | null {
    return this.audioContext;
  }

  vibrate(ms = 30): void {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(ms);
      }
    } catch {
      /* Vibration API unavailable (e.g. iOS Safari) */
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.keyboardAttached && typeof window !== 'undefined') {
      window.removeEventListener('keydown', this.onKeyDown);
      window.removeEventListener('keyup', this.onKeyUp);
      window.removeEventListener('blur', this.onWindowBlur);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', this.onVisibilityChange);
      }
    }
    this.keyboardAttached = false;
    this.unbindTouchControls();
    this.clearTouchPointers();
    if (this.itemPulseTimer !== null) {
      clearTimeout(this.itemPulseTimer);
      this.itemPulseTimer = null;
    }
    this.pressedKeys.clear();
    this.lastSteerKeyDir = 0;
    const ctx = this.audioContext;
    this.audioContext = null;
    if (ctx) {
      try {
        const result = ctx.close();
        if (result && typeof result.catch === 'function') result.catch(() => {});
      } catch {
        /* ignore close errors */
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Keyboard
  // ---------------------------------------------------------------------------

  private attachKeyboardListeners(): void {
    if (this.keyboardAttached || typeof window === 'undefined') return;
    window.addEventListener('keydown', this.onKeyDown, { passive: false });
    window.addEventListener('keyup', this.onKeyUp, { passive: false });
    window.addEventListener('blur', this.onWindowBlur);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibilityChange);
    }
    this.keyboardAttached = true;
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (this.disposed) return;
    if (isTextEntryTarget(event.target)) return;
    // Never hijack browser/OS shortcuts (Cmd+W, Ctrl+C, Alt+Tab, ...).
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const code = canonicalKey(event);
    if (!GAME_KEYS.has(code)) return;
    // Let Space/Enter activate a focused UI button/link instead of hopping or triggering an item.
    if (
      isUiActivationTarget(event.target) &&
      (code === 'Space' || code === 'Enter' || code === 'NumpadEnter')
    ) {
      return;
    }
    event.preventDefault();

    const wasDown = this.pressedKeys.has(code);
    this.pressedKeys.add(code);
    if (KEY_GROUPS.left.includes(code)) {
      if (!event.repeat) this.lastSteerKeyDir = -1;
    } else if (KEY_GROUPS.right.includes(code)) {
      if (!event.repeat) this.lastSteerKeyDir = 1;
    }
    if (code === TOGGLE_AUTO_KEY) {
      if (!event.repeat && !wasDown) this.autoCruise = !this.autoCruise;
      return;
    }
    if (KEY_GROUPS.item1.includes(code)) {
      // Edge-triggered: ignore OS key-repeat and duplicate downs while held.
      if (!event.repeat && !wasDown) {
        this.itemUseSeq += 1;
        this.itemUseSlot = code === 'Digit1' || code === 'Numpad1' ? 0 : undefined;
      }
    } else if (KEY_GROUPS.item2.includes(code)) {
      if (!event.repeat && !wasDown) {
        this.itemUseSeq += 1;
        this.itemUseSlot = 1;
      }
    }
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    if (this.disposed) return;
    const code = canonicalKey(event);
    if (!GAME_KEYS.has(code)) return;
    if (!isTextEntryTarget(event.target)) event.preventDefault();
    // Always release even if focus moved into a text field while held.
    this.pressedKeys.delete(code);
    const leftHeld = this.isHeldGroup('left');
    const rightHeld = this.isHeldGroup('right');
    if (leftHeld && !rightHeld) this.lastSteerKeyDir = -1;
    else if (rightHeld && !leftHeld) this.lastSteerKeyDir = 1;
    else if (!leftHeld && !rightHeld) this.lastSteerKeyDir = 0;
  };

  private readonly onWindowBlur = (): void => {
    this.pressedKeys.clear();
    this.lastSteerKeyDir = 0;
  };

  private readonly onVisibilityChange = (): void => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      this.pressedKeys.clear();
      this.lastSteerKeyDir = 0;
      this.clearTouchPointers();
    }
  };

  private isHeldGroup(group: KeyGroup): boolean {
    for (const code of KEY_GROUPS[group]) {
      if (this.pressedKeys.has(code)) return true;
    }
    return false;
  }

  // ---------------------------------------------------------------------------
  // Gamepad
  // ---------------------------------------------------------------------------

  private pollGamepad(): void {
    this.gamepadSteer = 0;
    this.gamepadBoost = false;
    this.gamepadBrake = false;

    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      this.gamepadItemPressed = false;
      return;
    }

    let pad: Gamepad | null = null;
    try {
      const pads = navigator.getGamepads();
      if (pads) {
        for (const candidate of pads) {
          if (candidate && candidate.connected !== false) {
            pad = candidate;
            break;
          }
        }
      }
    } catch {
      pad = null;
    }

    if (!pad) {
      this.gamepadItemPressed = false;
      return;
    }

    const rawAxis = pad.axes && typeof pad.axes[0] === 'number' ? pad.axes[0] : 0;
    this.gamepadSteer = applyAnalogCurve(rawAxis, GAMEPAD_DEADZONE);

    const buttons = pad.buttons ?? [];
    const button = (index: number): GamepadButton | undefined => buttons[index];
    const pressed = (index: number): boolean => {
      const b = button(index);
      return !!b && (b.pressed === true || (typeof b.value === 'number' && b.value > 0.5));
    };

    // A / RT => boost hold; B / LT => optional brake; Y / RB => bunny-hop.
    this.gamepadBoost = button(0)?.pressed === true || (button(7)?.value ?? 0) > 0.5;
    this.gamepadBrake = pressed(1) || pressed(6);
    this.gamepadHop = pressed(3) || pressed(5);

    // X / LB => item use (smart: slot 1 if held, else slot 2), rising edge only.
    const itemPressed = pressed(2) || pressed(4);
    if (itemPressed && !this.gamepadItemPressed) {
      this.itemUseSeq += 1;
      this.itemUseSlot = undefined;
    }
    this.gamepadItemPressed = itemPressed;
  }

  // ---------------------------------------------------------------------------
  // Touch (Pointer Events, per-pointerId multi-touch)
  // ---------------------------------------------------------------------------

  private unbindTouchControls(): void {
    const container = this.touchContainer;
    if (container && this.touchBound) {
      container.removeEventListener('pointerdown', this.onPointerDown);
      container.removeEventListener('pointermove', this.onPointerMove);
      container.removeEventListener('pointerup', this.onPointerUp);
      container.removeEventListener('pointercancel', this.onPointerCancel);
    }
    if (this.touchBound && typeof window !== 'undefined') {
      window.removeEventListener('pointerup', this.onWindowPointerUp);
      window.removeEventListener('pointercancel', this.onWindowPointerCancel);
    }
    this.touchBound = false;
    this.clearTouchPointers();
    this.touchContainer = null;
  }

  private clearTouchPointers(): void {
    for (const pointer of this.touchPointers.values()) {
      if (pointer.kind === 'joystick') this.resetKnob(pointer.element);
    }
    this.touchPointers.clear();
    this.touchJoystickPointerId = null;
    this.touchJoystickSteer = 0;
    this.updateTouchDerived();
  }

  private hasTouchPointerKind(kind: TouchPointerKind): boolean {
    for (const pointer of this.touchPointers.values()) {
      if (pointer.kind === kind) return true;
    }
    return false;
  }

  private syncTouchVisuals(): void {
    const container = this.touchContainer;
    if (!container) return;
    const activeKinds = new Set<TouchPointerKind>();
    for (const pointer of this.touchPointers.values()) activeKinds.add(pointer.kind);
    const buttons = container.querySelectorAll<HTMLElement>('[data-touch-action]');
    for (const btn of buttons) {
      const action = btn.getAttribute('data-touch-action') as TouchAction | null;
      if (!action || action === 'item') continue;
      btn.classList.toggle('is-pressed', activeKinds.has(action));
    }
    const joystick = container.querySelector<HTMLElement>('[data-touch-joystick="true"]');
    if (joystick) {
      joystick.classList.toggle('is-active', activeKinds.has('joystick'));
    }
  }

  private updateTouchDerived(): void {
    let left = false;
    let right = false;
    let brake = false;
    let boost = false;
    let hop = false;
    for (const pointer of this.touchPointers.values()) {
      switch (pointer.kind) {
        case 'steer-left':
          left = true;
          break;
        case 'steer-right':
          right = true;
          break;
        case 'brake':
          brake = true;
          break;
        case 'boost':
          boost = true;
          break;
        case 'hop':
          hop = true;
          break;
        case 'item':
        case 'joystick':
          break;
      }
    }

    if (this.mobileSteerMode === 'joystick') {
      const active =
        this.touchJoystickPointerId !== null && this.touchPointers.has(this.touchJoystickPointerId);
      this.touchSteerEngaged = active;
      this.touchSteer = active ? clamp(this.touchJoystickSteer, -1, 1) : 0;
    } else {
      this.touchSteerEngaged = left || right;
      this.touchSteer = (right ? 1 : 0) - (left ? 1 : 0);
    }
    this.touchBrakeActive = brake;
    this.touchBoostActive = boost;
    this.touchHopActive = hop;
    this.syncTouchVisuals();
  }

  private capturePointer(container: HTMLElement, pointerId: number): void {
    try {
      if (typeof container.setPointerCapture === 'function') {
        container.setPointerCapture(pointerId);
      }
    } catch {
      /* pointer capture can fail for already-released pointers */
    }
  }

  private releasePointer(container: HTMLElement | null, pointerId: number): void {
    if (!container) return;
    try {
      if (typeof container.releasePointerCapture === 'function') {
        container.releasePointerCapture(pointerId);
      }
    } catch {
      /* ignore */
    }
  }

  private resetKnob(joystickEl: HTMLElement): void {
    const knob = joystickEl.querySelector<HTMLElement>('#touch-stick-knob');
    if (knob) knob.style.transform = 'translate(0px, 0px)';
  }

  private updateJoystickFromPointer(event: PointerEvent, joystickEl: HTMLElement): void {
    const rect = joystickEl.getBoundingClientRect();
    const halfWidth = Math.max(rect.width / 2, 1);
    const centerX = rect.left + rect.width / 2;
    const raw = (event.clientX - centerX) / halfWidth;
    const clampedRaw = clamp(Number.isFinite(raw) ? raw : 0, -1, 1);
    this.touchJoystickSteer = applyAnalogCurve(
      clampedRaw,
      JOYSTICK_DEADZONE,
      JOYSTICK_FULL_LOCK_FRAC,
    );

    const knob = joystickEl.querySelector<HTMLElement>('#touch-stick-knob');
    if (knob) {
      const travel = Math.max(rect.width * 0.34, 0);
      const offset = clampedRaw * travel;
      knob.style.transform = `translate(${offset.toFixed(1)}px, 0px)`;
    }
  }

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (this.disposed) return;
    const container = this.touchContainer;
    if (!container) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (this.touchPointers.has(event.pointerId)) return;

    const target = event.target instanceof Element ? event.target : null;
    const actionEl = target ? target.closest<HTMLElement>('[data-touch-action]') : null;
    const joystickEl = target ? target.closest<HTMLElement>('[data-touch-joystick="true"]') : null;
    const actionAttr = actionEl?.getAttribute('data-touch-action') ?? null;
    const action = isTouchAction(actionAttr) ? actionAttr : null;
    const actionInside = actionEl && container.contains(actionEl) && action ? actionEl : null;
    const joystickInside =
      joystickEl && container.contains(joystickEl) ? joystickEl : null;

    // Joystick mode: left-hand joystick captures a dedicated pointerId.
    if (this.mobileSteerMode === 'joystick' && joystickInside && !actionInside) {
      if (this.touchJoystickPointerId !== null) return;
      event.preventDefault();
      this.capturePointer(container, event.pointerId);
      this.touchPointers.set(event.pointerId, { kind: 'joystick', element: joystickInside });
      this.touchJoystickPointerId = event.pointerId;
      this.updateJoystickFromPointer(event, joystickInside);
      this.updateTouchDerived();
      return;
    }

    if (!actionInside || !action) return;
    // In joystick mode the left/right arrow buttons are replaced by the stick.
    if ((action === 'steer-left' || action === 'steer-right') && this.mobileSteerMode !== 'buttons') {
      return;
    }

    event.preventDefault();
    this.capturePointer(container, event.pointerId);
    const boostWasActive = this.hasTouchPointerKind('boost');
    this.touchPointers.set(event.pointerId, { kind: action, element: actionInside });

    if (action === 'item') {
      // Item use is a one-shot edge on pointerdown; the pointer is still tracked
      // until release so a second finger cannot re-trigger this same pointer.
      this.itemUseSeq += 1;
      this.itemUseSlot = undefined;
      actionInside.classList.add('is-pressed');
      if (this.itemPulseTimer !== null) clearTimeout(this.itemPulseTimer);
      this.itemPulseTimer = setTimeout(() => {
        this.itemPulseTimer = null;
        actionInside.classList.remove('is-pressed');
      }, 130);
      this.vibrate(25);
    } else if (action === 'boost' && !boostWasActive) {
      this.vibrate(25);
    }
    this.updateTouchDerived();
  };

  private readonly onPointerMove = (event: PointerEvent): void => {
    if (this.disposed) return;
    const state = this.touchPointers.get(event.pointerId);
    if (!state) return;
    event.preventDefault();
    if (state.kind === 'joystick' && this.touchJoystickPointerId === event.pointerId) {
      this.updateJoystickFromPointer(event, state.element);
      this.updateTouchDerived();
      return;
    }
    // Slide-steering on mobile arrow buttons: dragging a thumb from Left onto
    // Right seamlessly flips direction instead of sticking to the captured button.
    if (
      this.mobileSteerMode === 'buttons' &&
      (state.kind === 'steer-left' || state.kind === 'steer-right') &&
      this.touchContainer &&
      typeof document !== 'undefined' &&
      typeof document.elementFromPoint === 'function'
    ) {
      const hit = document.elementFromPoint(event.clientX, event.clientY);
      const nextBtn = hit ? hit.closest<HTMLElement>('[data-touch-action]') : null;
      const nextAction = nextBtn?.getAttribute('data-touch-action') ?? null;
      if (
        nextBtn &&
        this.touchContainer.contains(nextBtn) &&
        (nextAction === 'steer-left' || nextAction === 'steer-right') &&
        nextAction !== state.kind
      ) {
        state.kind = nextAction;
        state.element = nextBtn;
        this.updateTouchDerived();
      }
    }
  };

  private handlePointerRelease(event: PointerEvent): void {
    if (this.disposed) return;
    const state = this.touchPointers.get(event.pointerId);
    if (!state) return;
    event.preventDefault();
    this.touchPointers.delete(event.pointerId);
    this.releasePointer(this.touchContainer, event.pointerId);
    if (state.kind === 'joystick') {
      if (this.touchJoystickPointerId === event.pointerId) {
        this.touchJoystickPointerId = null;
        this.touchJoystickSteer = 0;
      }
      this.resetKnob(state.element);
    }
    this.updateTouchDerived();
  }

  private readonly onPointerUp = (event: PointerEvent): void => {
    this.handlePointerRelease(event);
  };

  private readonly onPointerCancel = (event: PointerEvent): void => {
    this.handlePointerRelease(event);
  };

  // Window fallback in case a pointer is released outside the container.
  private readonly onWindowPointerUp = (event: PointerEvent): void => {
    this.handlePointerRelease(event);
  };

  private readonly onWindowPointerCancel = (event: PointerEvent): void => {
    this.handlePointerRelease(event);
  };

  // ---------------------------------------------------------------------------
  // Sampling
  // ---------------------------------------------------------------------------

  private computeTargetSteer(): { target: number; analog: boolean } {
    if (this.touchSteerEngaged) {
      return {
        target: clamp(this.touchSteer, -1, 1),
        analog: this.mobileSteerMode === 'joystick',
      };
    }
    if (this.gamepadSteer !== 0) {
      return { target: clamp(this.gamepadSteer, -1, 1), analog: true };
    }
    const left = this.isHeldGroup('left');
    const right = this.isHeldGroup('right');
    // Last-key-wins (SOCD) so overlapping A->D taps snap cleanly across lanes.
    if (left && right) {
      return { target: this.lastSteerKeyDir, analog: false };
    }
    return { target: (right ? 1 : 0) - (left ? 1 : 0), analog: false };
  }

  private sampleState(): void {
    this.pollGamepad();
    this.updateTouchDerived();
    const { target, analog } = this.computeTargetSteer();
    this.targetSteer = target;

    const now = nowMs();
    let dt = (now - this.lastSampleMs) / 1000;
    this.lastSampleMs = now;
    if (!Number.isFinite(dt) || dt < 0) dt = 0;
    if (dt > MAX_SAMPLE_DT_SEC) dt = MAX_SAMPLE_DT_SEC;

    this.steerEngaged = Math.abs(this.targetSteer) > 1e-4;
    if (dt > 0) {
      if (analog) {
        // Direct 1:1 analog feel for joystick & gamepad sticks.
        const blend = 1 - Math.exp(-ANALOG_SMOOTH_HZ * dt);
        this.steer += (this.targetSteer - this.steer) * blend;
      } else {
        const delta = this.targetSteer - this.steer;
        const reversing =
          this.steerEngaged && this.steer !== 0 && Math.sign(this.targetSteer) !== Math.sign(this.steer);
        const rate = !this.steerEngaged
          ? STEER_RETURN_RATE_PER_SEC
          : reversing
            ? STEER_COUNTER_RATE_PER_SEC
            : STEER_TURN_RATE_PER_SEC;
        const maxStep = rate * dt;
        if (Math.abs(delta) <= maxStep) {
          this.steer = this.targetSteer;
        } else {
          this.steer += Math.sign(delta) * maxStep;
        }
      }
    }
    if (!this.steerEngaged && Math.abs(this.steer) < 1e-4) this.steer = 0;
    this.steer = clamp(this.steer, -1, 1);
  }

  private buildInput(seq: number): PlayerInput {
    const throttle: 0 | 1 = this.autoCruise || this.isHeldGroup('throttle') ? 1 : 0;
    const brake: 0 | 1 =
      this.isHeldGroup('brake') || this.gamepadBrake || this.touchBrakeActive ? 1 : 0;
    const boost: 0 | 1 =
      this.isHeldGroup('boost') || this.gamepadBoost || this.touchBoostActive ? 1 : 0;
    const hop: 0 | 1 =
      this.isHeldGroup('hop') || this.gamepadHop || this.touchHopActive ? 1 : 0;
    return {
      seq,
      steer: clamp(this.steer, -1, 1),
      throttle,
      brake,
      boost,
      hop,
      itemUseSeq: this.itemUseSeq,
      ...(this.itemUseSlot !== undefined ? { itemUseSlot: this.itemUseSlot } : {}),
    };
  }
}
