import { createMemo, Show } from 'solid-js';
import { BGM_TRACK_MODES } from '../../audio/BgmPlayer';
import { LOCALE_LABELS, type Locale, SUPPORTED_LOCALES } from '../../i18n';
import { changeLocale, tr, trBgm, trQuality, trRendererBackend } from '../../i18n/reactive';
import {
  activeLocale,
  pushToast,
  type StoreSettings,
  setSettingsOpen,
  settingsOpen,
  uiSettings,
} from '../../store/gameStore';
import { isFullscreenActive, toggleFullscreen } from '../fullscreen';
import { CandyToggle } from './CandyToggle';
import { CustomSelect } from './CustomSelect';

export function SettingsDrawer(props: {
  onUpdate(patch: Partial<StoreSettings>): void;
  onClearHdCache(): void;
}) {
  const qualityOpts = createMemo(() => [
    { value: 'low', label: trQuality('low') },
    { value: 'medium', label: trQuality('medium') },
    { value: 'high', label: trQuality('high') },
    { value: 'ultra', label: trQuality('ultra') },
  ]);
  const backendOpts = createMemo(() => [
    { value: 'webgl2', label: trRendererBackend('webgl2') },
    { value: 'webgpu', label: trRendererBackend('webgpu') },
  ]);
  const bgmOpts = createMemo(() => BGM_TRACK_MODES.map((m) => ({ value: m, label: trBgm(m) })));
  const steerModeOpts = createMemo(() => [
    { value: 'buttons', label: tr('settings.steerButtons') },
    { value: 'joystick', label: tr('settings.steerJoystick') },
  ]);
  const localeOpts = SUPPORTED_LOCALES.map((l) => ({ value: l, label: LOCALE_LABELS[l] }));

  return (
    <Show when={settingsOpen()}>
      <div class="ui-interactive fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-sm">
        <div class="glass-panel scroll-slim flex h-full w-full max-w-sm flex-col gap-3 overflow-y-auto p-5">
          <div class="flex items-center justify-between">
            <h3 class="text-lg font-black text-white">{tr('settings.title')}</h3>
            <button
              type="button"
              aria-label={tr('common.close')}
              title={tr('common.close')}
              onClick={() => setSettingsOpen(false)}
              class="candy-btn candy-btn-ghost h-8 w-8 p-0"
            >
              ×
            </button>
          </div>

          <CustomSelect
            id="settings-quality"
            label={tr('settings.quality')}
            value={uiSettings().quality}
            options={qualityOpts()}
            onChange={(q) => props.onUpdate({ quality: q as StoreSettings['quality'] })}
          />
          <CustomSelect
            id="settings-renderer"
            label={tr('settings.rendererBackend')}
            value={uiSettings().rendererBackend}
            options={backendOpts()}
            onChange={(b) => {
              try {
                localStorage.setItem('cycle_racing_renderer_v2', b);
              } catch {
                /* ignore */
              }
              props.onUpdate({ rendererBackend: b as StoreSettings['rendererBackend'] });
              pushToast(tr('toast.reloadForBackend'), 'info');
            }}
          />
          <CustomSelect
            id="settings-locale"
            label={tr('common.language')}
            value={activeLocale()}
            options={localeOpts}
            onChange={(l) => changeLocale(l as Locale)}
          />

          <CandyToggle
            label={tr('settings.autoCruise')}
            checked={uiSettings().autoCruise}
            onChange={(autoCruise) => props.onUpdate({ autoCruise })}
          />
          <CustomSelect
            id="settings-steer-mode"
            label={tr('settings.steerMode')}
            value={uiSettings().mobileSteerMode}
            options={steerModeOpts()}
            onChange={(mode) => props.onUpdate({ mobileSteerMode: mode as StoreSettings['mobileSteerMode'] })}
          />
          <CandyToggle
            label={tr('settings.sound')}
            checked={uiSettings().soundEnabled}
            onChange={(soundEnabled) => props.onUpdate({ soundEnabled })}
          />
          <CandyToggle
            label={tr('settings.bgm')}
            checked={uiSettings().bgmEnabled}
            onChange={(bgmEnabled) => props.onUpdate({ bgmEnabled })}
          />

          <div class="space-y-1">
            <div class="flex justify-between text-xs font-bold text-slate-300">
              <span>{tr('settings.masterVolume')}</span>
              <span>{Math.round(uiSettings().masterVolume * 100)}%</span>
            </div>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={uiSettings().masterVolume}
              onInput={(e) => props.onUpdate({ masterVolume: Number(e.currentTarget.value) })}
              class="w-full accent-[#ff6b4a]"
            />
          </div>

          <div class="space-y-1">
            <div class="flex justify-between text-xs font-bold text-slate-300">
              <span>{tr('settings.bgmVolume')}</span>
              <span>{Math.round(uiSettings().bgmVolume * 100)}%</span>
            </div>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={uiSettings().bgmVolume}
              onInput={(e) => props.onUpdate({ bgmVolume: Number(e.currentTarget.value) })}
              class="w-full accent-[#38bdf8]"
            />
          </div>

          <CustomSelect
            id="settings-bgm-mode"
            label={tr('settings.bgmTrack')}
            value={uiSettings().bgmTrackMode}
            options={bgmOpts()}
            onChange={(bgmTrackMode) => props.onUpdate({ bgmTrackMode: bgmTrackMode as any })}
          />

          <div class="mt-auto flex flex-col gap-2 pt-3">
            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              class="candy-btn candy-btn-ghost w-full py-2.5 text-xs"
            >
              {isFullscreenActive() ? tr('settings.exitFullscreen') : tr('settings.enterFullscreen')}
            </button>
            <button
              type="button"
              onClick={props.onClearHdCache}
              class="candy-btn candy-btn-ghost w-full py-2.5 text-xs text-amber-300"
            >
              🧹 {tr('settings.clearHdCacheBtn')}
            </button>
          </div>
        </div>
      </div>
    </Show>
  );
}
