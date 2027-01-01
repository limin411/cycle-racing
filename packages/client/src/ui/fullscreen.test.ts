import { describe, expect, it, vi } from 'vitest';

import {
  isFullscreenActive,
  isFullscreenSupported,
  onFullscreenChange,
  toggleFullscreen,
  type FullscreenDocumentLike,
} from './fullscreen';

describe('fullscreen helper', () => {
  it('handles null or unsupported documents safely', async () => {
    expect(isFullscreenSupported(null)).toBe(false);
    expect(isFullscreenActive(null)).toBe(false);
    expect(await toggleFullscreen(null)).toBe('unsupported');
    expect(await toggleFullscreen({ fullscreenEnabled: false, documentElement: {} })).toBe('unsupported');
  });

  it('toggles standard Fullscreen API', async () => {
    let active: Element | null = null;
    const req = vi.fn(async () => {
      active = {} as Element;
    });
    const exit = vi.fn(async () => {
      active = null;
    });
    const doc: FullscreenDocumentLike = {
      fullscreenEnabled: true,
      get fullscreenElement() {
        return active;
      },
      documentElement: { requestFullscreen: req },
      exitFullscreen: exit,
    };
    expect(isFullscreenSupported(doc)).toBe(true);
    expect(await toggleFullscreen(doc)).toBe('entered');
    expect(req).toHaveBeenCalledTimes(1);
    expect(isFullscreenActive(doc)).toBe(true);
    expect(await toggleFullscreen(doc)).toBe('exited');
    expect(exit).toHaveBeenCalledTimes(1);
    expect(isFullscreenActive(doc)).toBe(false);
  });

  it('supports webkit prefixed fullscreen API and catches rejections', async () => {
    const req = vi.fn(() => Promise.reject(new Error('denied')));
    const doc: FullscreenDocumentLike = {
      webkitFullscreenEnabled: true,
      documentElement: { webkitRequestFullscreen: req },
    };
    expect(isFullscreenSupported(doc)).toBe(true);
    expect(await toggleFullscreen(doc)).toBe('failed');
  });

  it('subscribes and unsubscribes change listeners', () => {
    const listeners = new Map<string, EventListenerOrEventListenerObject>();
    const doc: FullscreenDocumentLike = {
      addEventListener: (type, fn) => listeners.set(type, fn),
      removeEventListener: (type) => listeners.delete(type),
    };
    const spy = vi.fn();
    const off = onFullscreenChange(spy, doc);
    expect(listeners.has('fullscreenchange')).toBe(true);
    expect(listeners.has('webkitfullscreenchange')).toBe(true);
    (listeners.get('fullscreenchange') as () => void)();
    expect(spy).toHaveBeenCalledTimes(1);
    off();
    expect(listeners.size).toBe(0);
  });
});
