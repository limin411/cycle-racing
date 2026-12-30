import { describe, expect, it } from 'vitest';

import { InputManager } from './InputManager';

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
});
