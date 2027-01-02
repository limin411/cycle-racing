import {
  AI_DIFFICULTIES,
  GAME_MODES,
  LAYOUT_VARIANTS,
  MUTATOR_IDS,
  PARTY_PRESETS,
  type SurfaceTag,
} from '@cycle-racing/shared';
import { createRoot } from 'solid-js';
import { describe, expect, it } from 'vitest';
import {
  changeLocale,
  resolveLocalizedEventText,
  tr,
  trMode,
  trMutator,
  trPreset,
  trQuality,
  trRendererBackend,
  trSurface,
  trTvCam,
  trVariant,
} from './reactive';

const ALL_SURFACES: SurfaceTag[] = [
  'asphalt',
  'concrete',
  'sand',
  'grass',
  'snow',
  'ice',
  'water_shallow',
  'boost_pad',
  'ramp',
  'conveyor_fwd',
  'conveyor_rev',
  'mud',
  'metal',
  'wood',
  'dirt',
  'offtrack',
];

describe('reactive i18n bindings', () => {
  it('switches labels immediately across en, zh-CN, and zh-TW', () => {
    createRoot((dispose) => {
      changeLocale('en');
      expect(tr('join.submit')).toBe('Join Room');
      expect(trMode('single')).toBe('Single Race');
      expect(trVariant('mirror')).toBe('Mirror');
      expect(trMutator('low_gravity')).toBe('Low Gravity');
      expect(trPreset('icebreaker')).toBe('Icebreaker');
      expect(trSurface('asphalt')).toBe('Asphalt');
      expect(trQuality('high')).toBe('High');
      expect(trTvCam('auto')).toBe('Auto Director');
      expect(trRendererBackend('webgl2')).toContain('WebGL2');
      expect(resolveLocalizedEventText('Cycle Racing v2', 'Rapier 3D • Colyseus Party Edition')).toEqual({
        title: 'Cycle Racing LAN Party',
        subtitle:
          'Scan on the same Wi-Fi to play · Slipstream drafting, sprint boosts & party items for arcade cycling fun!',
      });

      changeLocale('zh-CN');
      expect(tr('join.submit')).toBe('加入房间');
      expect(trMode('crown_chase')).toBe('抢皇冠大乱斗');
      expect(trVariant('reverse')).toBe('反向');
      expect(trMutator('all_ice')).toBe('全图滑冰模式');
      expect(trPreset('tv_crown')).toBe('大屏抢冠夜');
      expect(trSurface('asphalt')).toBe('柏油路');
      expect(trQuality('ultra')).toBe('极高（高清模型）');
      expect(trTvCam('aerial')).toBe('高空俯瞰');
      expect(trRendererBackend('webgpu')).toContain('实验性');
      expect(resolveLocalizedEventText('Cycle Racing v2', 'Rapier 3D • Colyseus Party Edition').title).toBe(
        'Cycle Racing 局域网派对',
      );
      expect(resolveLocalizedEventText('Custom Cup', 'My Event')).toEqual({
        title: 'Custom Cup',
        subtitle: 'My Event',
      });

      changeLocale('zh-TW');
      expect(tr('hud.wrongWay')).toBe('逆行警告！');
      expect(trSurface('conveyor_fwd')).toBe('順向輸送帶');
      expect(tr('common.language')).toBe('語言');

      dispose();
    });
  });

  it('covers every shared mode, variant, mutator, preset, AI level, and surface tag', () => {
    createRoot((dispose) => {
      changeLocale('zh-CN');
      for (const m of GAME_MODES) expect(trMode(m)).not.toBe(m);
      for (const v of LAYOUT_VARIANTS) expect(trVariant(v)).not.toBe(v);
      for (const mut of MUTATOR_IDS) expect(trMutator(mut)).not.toBe(mut);
      for (const p of PARTY_PRESETS) expect(trPreset(p.id)).not.toBe(p.id);
      for (const d of AI_DIFFICULTIES) expect(tr(`ai.${d}`)).not.toBe(`ai.${d}`);
      for (const s of ALL_SURFACES) expect(trSurface(s)).not.toBe(s);
      dispose();
    });
  });
});
