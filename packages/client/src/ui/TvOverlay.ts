/**
 * Standalone read-only /tv broadcast overlay (09-product-roadmap.md §3.3, 12-v0.4 §1.3).
 * Does not join as a player, renders no touch controls or join form, and stays
 * clean for projectors, living-room TVs and event LED walls.
 */
import type { PartyAward, RaceResultRow, RoomPhase, RoomState, TeamBattleSummary } from '@cycle-racing/shared';
import { getTrackName, t } from '../i18n';
import type { UiLanInfo } from './AppUI';

export type TvCameraMode = 'auto' | 'chase' | 'duel' | 'aerial' | 'hero';

export interface TvOverlayOptions {
  root: HTMLElement;
  lanInfo: UiLanInfo;
  bannerText?: string;
  onCameraModeChange(mode: TvCameraMode): void;
  onExitToPlayer?(): void;
}

export class TvOverlay {
  private readonly root: HTMLElement;
  private readonly onCameraModeChange: (mode: TvCameraMode) => void;
  private readonly onExitToPlayer?: () => void;
  private phase: RoomPhase = 'lobby';
  private cameraMode: TvCameraMode = 'auto';
  private room: RoomState | null = null;
  private bannerText = '';

  private readonly el: HTMLElement;
  private readonly bannerEl: HTMLElement;
  private readonly exitBtn: HTMLButtonElement;
  private readonly lobbyWrap: HTMLElement;
  private readonly lobbyQr: HTMLImageElement;
  private readonly lobbyUrl: HTMLElement;
  private readonly lobbyTrack: HTMLElement;
  private readonly lobbyPlayers: HTMLElement;
  private readonly lobbyBoard: HTMLElement;
  private readonly raceHud: HTMLElement;
  private readonly raceRankList: HTMLElement;
  private readonly raceCamLabel: HTMLElement;
  private readonly raceQr: HTMLImageElement;
  private readonly raceUrl: HTMLElement;
  private readonly resultsWrap: HTMLElement;
  private readonly resultsTitle: HTMLElement;
  private readonly resultsAwards: HTMLElement;
  private readonly onKeyDown: (e: KeyboardEvent) => void;
  private readonly onExitClick: () => void;

  constructor(options: TvOverlayOptions) {
    this.root = options.root;
    this.onCameraModeChange = options.onCameraModeChange;
    this.onExitToPlayer = options.onExitToPlayer;
    this.bannerText = (options.bannerText ?? '').trim();

    this.el = document.createElement('div');
    this.el.className = 'tv-overlay';
    this.el.dataset.phase = 'lobby';
    this.el.innerHTML = `
      <div class="tv-banner" hidden><span class="tv-banner-text"></span></div>
      <div class="tv-top-actions">
        <button type="button" class="tv-exit-btn" data-testid="tv-exit-btn">🎮 ${t('tv.exitToPlayer')}</button>
      </div>
      <div class="tv-lobby">
        <div class="tv-lobby-card">
          <div class="tv-eyebrow">📺 ${t('tv.badge')}</div>
          <h1 class="tv-title">Cycle Racing</h1>
          <p class="tv-track-label"></p>
          <div class="tv-players-wall"></div>
          <div class="tv-board-wrap">
            <h3>${t('tv.boardTitle')}</h3>
            <ol class="tv-board-list"></ol>
          </div>
        </div>
        <div class="tv-qr-card">
          <img class="tv-qr-img" alt="QR" />
          <div class="tv-qr-url"></div>
          <div class="tv-qr-hint">${t('tv.scanHint')}</div>
        </div>
      </div>
      <div class="tv-race-hud" hidden>
        <div class="tv-race-top-right">
          <div class="tv-cam-badge"></div>
          <ol class="tv-live-ranks"></ol>
        </div>
        <div class="tv-race-qr">
          <img class="tv-race-qr-img" alt="QR" />
          <span class="tv-race-qr-url"></span>
        </div>
      </div>
      <div class="tv-results-bar" hidden>
        <div class="tv-results-title"></div>
        <div class="tv-results-awards"></div>
      </div>
    `;
    this.root.appendChild(this.el);

    this.bannerEl = this.el.querySelector('.tv-banner')!;
    this.exitBtn = this.el.querySelector('.tv-exit-btn')!;
    if (this.bannerText) {
      this.bannerEl.hidden = false;
      this.el.classList.add('has-banner');
      this.bannerEl.querySelector('.tv-banner-text')!.textContent = this.bannerText;
    }
    this.onExitClick = () => {
      this.onExitToPlayer?.();
    };
    this.exitBtn.addEventListener('click', this.onExitClick);

    this.lobbyWrap = this.el.querySelector('.tv-lobby')!;
    this.lobbyQr = this.el.querySelector('.tv-qr-img')!;
    this.lobbyUrl = this.el.querySelector('.tv-qr-url')!;
    this.lobbyTrack = this.el.querySelector('.tv-track-label')!;
    this.lobbyPlayers = this.el.querySelector('.tv-players-wall')!;
    this.lobbyBoard = this.el.querySelector('.tv-board-list')!;
    this.raceHud = this.el.querySelector('.tv-race-hud')!;
    this.raceRankList = this.el.querySelector('.tv-live-ranks')!;
    this.raceCamLabel = this.el.querySelector('.tv-cam-badge')!;
    this.raceQr = this.el.querySelector('.tv-race-qr-img')!;
    this.raceUrl = this.el.querySelector('.tv-race-qr-url')!;
    this.resultsWrap = this.el.querySelector('.tv-results-bar')!;
    this.resultsTitle = this.el.querySelector('.tv-results-title')!;
    this.resultsAwards = this.el.querySelector('.tv-results-awards')!;

    this.setLanInfo(options.lanInfo);
    this.updateCameraLabel();

    this.onKeyDown = (e: KeyboardEvent) => {
      const map: Record<string, TvCameraMode> = {
        Digit0: 'auto',
        Digit1: 'chase',
        Digit2: 'duel',
        Digit3: 'aerial',
        Digit4: 'hero',
      };
      const next = map[e.code];
      if (!next) return;
      this.cameraMode = next;
      this.updateCameraLabel();
      this.onCameraModeChange(next);
    };
    window.addEventListener('keydown', this.onKeyDown);
  }

  setLanInfo(info: UiLanInfo): void {
    if (info.qrDataUrl) {
      this.lobbyQr.src = info.qrDataUrl;
      this.raceQr.src = info.qrDataUrl;
    }
    this.lobbyUrl.textContent = info.lanUrl;
    this.raceUrl.textContent = info.lanUrl;
  }

  setEventTheme(opts: { title?: string; announcement?: string }): void {
    const titleEl = this.el.querySelector('.tv-title');
    if (titleEl && opts.title) {
      titleEl.textContent = opts.title;
    }
    if (!this.bannerText && opts.announcement) {
      this.bannerText = opts.announcement;
      this.bannerEl.hidden = false;
      this.el.classList.add('has-banner');
      const textEl = this.bannerEl.querySelector('.tv-banner-text');
      if (textEl) textEl.textContent = opts.announcement;
    }
  }

  setRoom(room: RoomState): void {
    this.room = room;
    this.setPhase(room.phase);
    const trackName = getTrackName(room.config.trackId, room.config.trackId);
    this.lobbyTrack.textContent = `${trackName} · ${room.players.length}/8`;
    this.lobbyPlayers.innerHTML = '';
    for (const p of room.players) {
      const chip = document.createElement('span');
      chip.className = 'tv-player-chip';
      chip.style.borderColor = p.color;
      chip.textContent = p.name;
      this.lobbyPlayers.appendChild(chip);
    }
    if (room.phase === 'lobby') {
      void this.loadLeaderboard(room.config.trackId);
    }
  }

  private lastBoardTrack = '';
  private async loadLeaderboard(trackId: string): Promise<void> {
    if (!trackId || trackId === this.lastBoardTrack) return;
    this.lastBoardTrack = trackId;
    try {
      const res = await fetch(`/api/leaderboards/${encodeURIComponent(trackId)}?type=best_lap&limit=5`);
      if (!res.ok) return;
      const data = (await res.json()) as {
        entries?: Array<{ rank: number; playerName: string; timeMs: number }>;
      };
      this.lobbyBoard.innerHTML = '';
      for (const entry of data.entries ?? []) {
        const li = document.createElement('li');
        const sec = (entry.timeMs / 1000).toFixed(2);
        li.textContent = `#${entry.rank} ${entry.playerName} · ${sec}s`;
        this.lobbyBoard.appendChild(li);
      }
      if ((data.entries ?? []).length === 0) {
        const li = document.createElement('li');
        li.textContent = t('tv.noRecords');
        this.lobbyBoard.appendChild(li);
      }
    } catch {
      /* ignore transient fetch errors */
    }
  }

  setPhase(phase: RoomPhase): void {
    this.phase = phase;
    this.el.dataset.phase = phase;
    this.lobbyWrap.hidden = phase !== 'lobby';
    this.raceHud.hidden = phase !== 'racing' && phase !== 'countdown';
    this.resultsWrap.hidden = phase !== 'results';
  }

  updateLiveStandings(rows: Array<{ name: string; color: string; lap: number; rank: number; eliminated?: boolean }>): void {
    if (this.phase !== 'racing' && this.phase !== 'countdown') return;
    this.raceRankList.innerHTML = '';
    const sorted = [...rows].sort((a, b) => a.rank - b.rank).slice(0, 8);
    for (const row of sorted) {
      const li = document.createElement('li');
      li.className = row.eliminated ? 'is-eliminated' : '';
      const dot = document.createElement('span');
      dot.className = 'tv-dot';
      dot.style.background = row.color;
      const txt = document.createElement('span');
      txt.textContent = `#${row.rank} ${row.name} · L${row.lap}`;
      li.appendChild(dot);
      li.appendChild(txt);
      this.raceRankList.appendChild(li);
    }
  }

  setResults(rankings: RaceResultRow[], awards: PartyAward[], teamBattle?: TeamBattleSummary): void {
    this.setPhase('results');
    const champ = rankings[0];
    if (teamBattle) {
      const key =
        teamBattle.winner === 'red'
          ? 'team.redWin'
          : teamBattle.winner === 'blue'
            ? 'team.blueWin'
            : 'team.draw';
      this.resultsTitle.textContent = `${t(key)} · ${teamBattle.red} : ${teamBattle.blue}`;
    } else if (champ) {
      this.resultsTitle.textContent = `🏆 ${champ.name}`;
    }
    this.resultsAwards.textContent = awards.map((a) => `${a.title}: ${a.playerName}`).join(' · ');
  }

  private updateCameraLabel(): void {
    const labelMap: Record<TvCameraMode, string> = {
      auto: t('tv.camAuto'),
      chase: t('tv.camChase'),
      duel: t('tv.camDuel'),
      aerial: t('tv.camAerial'),
      hero: t('tv.camHero'),
    };
    this.raceCamLabel.textContent = `🎥 ${labelMap[this.cameraMode]} [0-4]`;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    this.exitBtn.removeEventListener('click', this.onExitClick);
    this.el.remove();
  }
}
