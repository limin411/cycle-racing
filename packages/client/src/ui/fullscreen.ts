/**
 * Cross-browser Fullscreen API helper with safe Safari/iOS/test fallbacks.
 */

export interface FullscreenDocumentLike {
  fullscreenEnabled?: boolean;
  webkitFullscreenEnabled?: boolean;
  fullscreenElement?: Element | null;
  webkitFullscreenElement?: Element | null;
  documentElement?: {
    requestFullscreen?: () => Promise<void> | void;
    webkitRequestFullscreen?: () => Promise<void> | void;
  } | null;
  exitFullscreen?: () => Promise<void> | void;
  webkitExitFullscreen?: () => Promise<void> | void;
  addEventListener?: (type: string, listener: EventListenerOrEventListenerObject) => void;
  removeEventListener?: (type: string, listener: EventListenerOrEventListenerObject) => void;
}

function defaultDoc(): FullscreenDocumentLike | null {
  return typeof document !== 'undefined' ? (document as unknown as FullscreenDocumentLike) : null;
}

export function isFullscreenSupported(doc: FullscreenDocumentLike | null = defaultDoc()): boolean {
  if (!doc) return false;
  const el = doc.documentElement;
  const canRequest = Boolean(el && (typeof el.requestFullscreen === 'function' || typeof el.webkitRequestFullscreen === 'function'));
  const enabledFlag = doc.fullscreenEnabled ?? doc.webkitFullscreenEnabled;
  if (enabledFlag === false) return false;
  return canRequest;
}

export function isFullscreenActive(doc: FullscreenDocumentLike | null = defaultDoc()): boolean {
  if (!doc) return false;
  return Boolean(doc.fullscreenElement ?? doc.webkitFullscreenElement);
}

export type FullscreenToggleResult = 'entered' | 'exited' | 'unsupported' | 'failed';

export async function toggleFullscreen(
  doc: FullscreenDocumentLike | null = defaultDoc(),
): Promise<FullscreenToggleResult> {
  if (!isFullscreenSupported(doc) || !doc) return 'unsupported';
  try {
    if (isFullscreenActive(doc)) {
      if (typeof doc.exitFullscreen === 'function') {
        await doc.exitFullscreen();
      } else if (typeof doc.webkitExitFullscreen === 'function') {
        await doc.webkitExitFullscreen();
      } else {
        return 'unsupported';
      }
      return 'exited';
    }
    const el = doc.documentElement;
    if (el && typeof el.requestFullscreen === 'function') {
      await el.requestFullscreen();
      return 'entered';
    }
    if (el && typeof el.webkitRequestFullscreen === 'function') {
      await el.webkitRequestFullscreen();
      return 'entered';
    }
    return 'unsupported';
  } catch {
    return 'failed';
  }
}

export function onFullscreenChange(
  listener: () => void,
  doc: FullscreenDocumentLike | null = defaultDoc(),
): () => void {
  if (!doc || typeof doc.addEventListener !== 'function' || typeof doc.removeEventListener !== 'function') {
    return () => {};
  }
  const handler = (): void => listener();
  doc.addEventListener('fullscreenchange', handler);
  doc.addEventListener('webkitfullscreenchange', handler);
  return () => {
    doc.removeEventListener?.('fullscreenchange', handler);
    doc.removeEventListener?.('webkitfullscreenchange', handler);
  };
}
