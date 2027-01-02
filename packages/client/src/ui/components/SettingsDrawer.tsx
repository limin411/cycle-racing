import { Show } from 'solid-js';
import { BGM_TRACK_MODES } from '../../audio/BgmPlayer';
import { getBgmTrackLabel, LOCALE_LABELS, SUPPORTED_LOCALES, setLocale, t } from '../../i18n';
import {
  activeLocale,
  pushToast,
  type StoreSettings,
  setActiveLocale,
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
  const qualityOpts = [
    { value: 'low', label: 'Low (WebGL2 Fast)' },
    { value: 'medium', label: 'Medium (Mobile 60fps)' },
    { value: 'high', label: 'High (CSM + SMAA)' },
    { value: 'ultra', label: 'Ultra (4K KTX2 + N8AO)' },
  ];
  const backendOpts = [
    { value: 'webgl2', label: 'WebGL2 (Recommended / Safe)' },
    { value: 'webgpu', label: 'WebGPU + TSL (Experimental)' },
  ];
  const bgmOpts = BGM_TRACK_MODES.map((m) => ({ value: m, label: getBgmTrackLabel(m) }));
  const localeOpts = SUPPORTED_LOCALES.map((l) => ({ value: l, label: LOCALE_LABELS[l] }));

  return (
    <Show when={settingsOpen()}>
      <div class="ui-interactive fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-sm">
        <div class="glass-panel scroll-slim flex h-full w-full max-w-sm flex-col gap-3 overflow-y-auto p-5">
          <div class="flex items-center justify-between">
            <h3 class="text-lg font-black text-white">⚙️ {t('settings.title')}</h3>
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              class="candy-btn candy-btn-ghost h-8 w-8 p-0"
            >
              ×
            </button>
          </div>

          <CustomSelect
            id="settings-quality"
            label={t('settings.quality')}
            value={uiSettings().quality}
            options={qualityOpts}
            onChange={(q) => props.onUpdate({ quality: q as StoreSettings['quality'] })}
          />
          <CustomSelect
            id="settings-renderer"
            label="Renderer Backend"
            value={uiSettings().rendererBackend}
            options={backendOpts}
            onChange={(b) => {
              try {
                localStorage.setItem('cycle_racing_renderer_v2', b);
              } catch {
                /* ignore */
              }
              props.onUpdate({ rendererBackend: b as StoreSettings['rendererBackend'] });
              pushToast('Reload page to switch GPU backend', 'info');
            }}
          />
          <CustomSelect
            id="settings-locale"
            label={t('settings.aria')}
            value={activeLocale()}
            options={localeOpts}
            onChange={(l) => {
              setLocale(l as any);
              setActiveLocale(l as any);
            }}
          />

          <CandyToggle
            label={t('settings.autoCruise')}
            checked={uiSettings().autoCruise}
            onChange={(autoCruise) => props.onUpdate({ autoCruise })}
          />
          <CandyToggle
            label={t('settings.sound')}
            checked={uiSettings().soundEnabled}
            onChange={(soundEnabled) => props.onUpdate({ soundEnabled })}
          />
          <CandyToggle
            label={t('settings.bgm')}
            checked={uiSettings().bgmEnabled}
            onChange={(bgmEnabled) => props.onUpdate({ bgmEnabled })}
          />

          <div class="space-y-1">
            <div class="flex justify-between text-xs font-bold text-slate-300">
              <span>{t('settings.masterVolume')}</span>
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
              <span>{t('settings.bgmVolume')}</span>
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
            label={t('settings.bgmTrack')}
            value={uiSettings().bgmTrackMode}
            options={bgmOpts}
            onChange={(bgmTrackMode) => props.onUpdate({ bgmTrackMode: bgmTrackMode as any })}
          />

          <div class="mt-auto flex flex-col gap-2 pt-3">
            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              class="candy-btn candy-btn-ghost w-full py-2.5 text-xs"
            >
              ⛶ {isFullscreenActive() ? 'Exit Fullscreen' : 'Fullscreen'}
            </button>
            <button
              type="button"
              onClick={props.onClearHdCache}
              class="candy-btn candy-btn-ghost w-full py-2.5 text-xs text-amber-300"
            >
              🧹 Clear Ultra HD Cache
            </button>
          </div>
        </div>
      </div>
    </Show>
  );
}
