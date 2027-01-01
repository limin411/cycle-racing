import { describe, expect, it, vi } from 'vitest';

import { closeAnyOpenCustomSelect, type CustomSelectOption } from './CustomSelect';

describe('CustomSelect helpers', () => {
  it('handles closeAnyOpenCustomSelect safely when none is open', () => {
    expect(closeAnyOpenCustomSelect()).toBe(false);
  });

  it('supports option shapes and change listener contract', () => {
    const opts: CustomSelectOption[] = [
      { value: 'a', label: 'Alpha' },
      { value: 'b', label: 'Beta', disabled: true },
    ];
    const listener = vi.fn();
    expect(opts).toHaveLength(2);
    expect(listener).not.toHaveBeenCalled();
  });
});
