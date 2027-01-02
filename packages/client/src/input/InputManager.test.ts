import { afterEach, describe, expect, it, vi } from 'vitest';

import { InputManager } from './InputManager';

afterEach(() => {
  vi.useRealTimers();
});

describe('InputManager (pure logic, no DOM)', () => {
  it('defaults to auto-cruise with normalised PlayerInput fields', () => {
    const input = new InputManager();
    expect(input.isAutoCruise()).toBe(true);
    expect(input.isLookBack()).toBe(false);
    expect(input.getMobileSteerMode()).toBe('buttons');

    const first = input.getInput();
    expect(first).toEqual({
      seq: 1,
      steer: 0,
      throttle: 1,
      brake: 0,
      boost: 0,
      hop: 0,
      itemUseSeq: 0,
    });

    // peek does not advance seq
    const peek1 = input.getInput(true);
    const peek2 = input.getInput(true);
    expect(peek1.seq).toBe(1);
    expect(peek2.seq).toBe(1);

    // nextInput advances seq exactly once
    const second = input.nextInput();
    expect(second.seq).toBe(2);
    expect(input.getInput(true).seq).toBe(2);

    input.dispose();
  });

  it('toggles auto-cruise throttle between 1 and 0', () => {
    const input = new InputManager();
    input.setAutoCruise(false);
    expect(input.isAutoCruise()).toBe(false);
    expect(input.nextInput().throttle).toBe(0);
    input.setAutoCruise(true);
    expect(input.isAutoCruise()).toBe(true);
    expect(input.nextInput().throttle).toBe(1);
    input.dispose();
  });

  it('switches mobile steer mode and tolerates missing DOM/storage', () => {
    const input = new InputManager();
    input.setMobileSteerMode('joystick');
    expect(input.getMobileSteerMode()).toBe('joystick');
    input.setMobileSteerMode('buttons');
    expect(input.getMobileSteerMode()).toBe('buttons');
    expect(() => input.unlockAudio()).not.toThrow();
    expect(() => input.vibrate(30)).not.toThrow();
    expect(() => input.dispose()).not.toThrow();
    expect(() => input.dispose()).not.toThrow();
  });

  it('uses last-key-wins SOCD priority and fast counter-steer/return ramps', () => {
    vi.useFakeTimers();
    const listeners = new Map<string, Array<(e: unknown) => void>>();
    const fakeWindow = {
      addEventListener: (type: string, fn: (e: unknown) => void) => {
        const list = listeners.get(type) ?? [];
        list.push(fn);
        listeners.set(type, list);
      },
      removeEventListener: (type: string, fn: (e: unknown) => void) => {
        listeners.set(
          type,
          (listeners.get(type) ?? []).filter((entry) => entry !== fn),
        );
      },
    };
    const prevWindow = globalThis.window;
    (globalThis as unknown as { window: unknown }).window = fakeWindow;
    const emitKey = (type: 'keydown' | 'keyup', code: string) => {
      for (const fn of listeners.get(type) ?? []) {
        fn({ code, key: code, repeat: false, preventDefault: () => {} });
      }
    };
    try {
      const input = new InputManager();
      emitKey('keydown', 'KeyA');
      vi.advanceTimersByTime(90);
      expect(input.nextInput().steer).toBeCloseTo(-1, 3);

      // Overlap KeyD while KeyA is still held -> snaps right immediately.
      emitKey('keydown', 'KeyD');
      vi.advanceTimersByTime(70);
      const midReverse = input.nextInput().steer;
      expect(midReverse).toBeGreaterThan(0);

      // Releasing KeyD while KeyA is still held falls back to left.
      emitKey('keyup', 'KeyD');
      vi.advanceTimersByTime(110);
      expect(input.nextInput().steer).toBeCloseTo(-1, 3);

      // Releasing KeyA centers cleanly within ~75 ms.
      emitKey('keyup', 'KeyA');
      vi.advanceTimersByTime(75);
      expect(input.nextInput().steer).toBe(0);
      input.dispose();
    } finally {
      (globalThis as unknown as { window: unknown }).window = prevWindow;
    }
  });

  it('binds Space to hop and Digit1/Digit2 to explicit item slots', () => {
    const listeners = new Map<string, Array<(e: unknown) => void>>();
    const fakeWindow = {
      addEventListener: (type: string, fn: (e: unknown) => void) => {
        const list = listeners.get(type) ?? [];
        list.push(fn);
        listeners.set(type, list);
      },
      removeEventListener: (type: string, fn: (e: unknown) => void) => {
        listeners.set(
          type,
          (listeners.get(type) ?? []).filter((entry) => entry !== fn),
        );
      },
    };
    const prevWindow = globalThis.window;
    (globalThis as unknown as { window: unknown }).window = fakeWindow;
    const emitKey = (type: 'keydown' | 'keyup', code: string, target?: unknown) => {
      for (const fn of listeners.get(type) ?? []) {
        fn({ code, key: code, repeat: false, target, preventDefault: () => {} });
      }
    };
    try {
      const input = new InputManager();
      emitKey('keydown', 'Space');
      let snap = input.nextInput();
      expect(snap.hop).toBe(1);
      expect(snap.itemUseSeq).toBe(0);
      emitKey('keyup', 'Space');
      expect(input.nextInput().hop).toBe(0);

      // Space on a focused button must not trigger hop.
      emitKey('keydown', 'Space', { tagName: 'BUTTON' });
      expect(input.nextInput().hop).toBe(0);

      // Digit1 selects slot 0, Digit2 selects slot 1, KeyE uses smart fallback.
      emitKey('keydown', 'Digit1');
      snap = input.nextInput();
      expect(snap.itemUseSeq).toBe(1);
      expect(snap.itemUseSlot).toBe(0);
      emitKey('keyup', 'Digit1');

      emitKey('keydown', 'Digit2');
      snap = input.nextInput();
      expect(snap.itemUseSeq).toBe(2);
      expect(snap.itemUseSlot).toBe(1);
      emitKey('keyup', 'Digit2');

      emitKey('keydown', 'KeyE');
      snap = input.nextInput();
      expect(snap.itemUseSeq).toBe(3);
      expect(snap.itemUseSlot).toBeUndefined();
      emitKey('keyup', 'KeyE');

      input.triggerItemUse(1);
      snap = input.nextInput();
      expect(snap.itemUseSeq).toBe(4);
      expect(snap.itemUseSlot).toBe(1);
      input.dispose();
    } finally {
      (globalThis as unknown as { window: unknown }).window = prevWindow;
    }
  });
});
