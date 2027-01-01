/**
 * Track Leaderboards, Recent Matches & Player Profile / Optional Claim modal
 * (09-product-roadmap.md §3.1, 10-v0.2 §1).
 *
 * Uses CustomSelect (zero native <select>) and communicates exclusively with
 * the optional server HTTP API (`/api/leaderboards/*`, `/api/matches`,
 * `/api/profile/*`). Works identically against MemoryStore or PostgreSQL.
 */
import { CustomSelect } from './CustomSelect';
import { formatRaceTimeMs } from './hudState';
import { getTrackName, getVehicleName, t } from '../i18n';

export interface RecordsTrackOption {
  id: string;
  displayName: string;
}

export interface RecordsModalOptions {
  root: HTMLElement;
  tracks: RecordsTrackOption[];
  getProfileId: () => string | null;
  onProfileRecovered: (profileId: string, displayName: string) => void;
  onToast: (message: string, kind: 'info' | 'success' | 'warn') => void;
}

interface LeaderboardEntry {
  rank: number;
  playerName: string;
  vehicleId: string;
  timeMs: number;
  achievedAt: string;
}

interface MatchSummary {
  id: string;
  trackId: string;
  mode: string;
  laps: number;
  endedAt: string;
  winnerName: string;
  participantCount: number;
}

interface ProfileData {
  profileId: string;
  displayName: string;
  claimHandle: string | null;
  matchesPlayed: number;
  wins: number;
  cupsWon: number;
  bestLaps: Record<string, number>;
}

type TabKey = 'leaderboard' | 'matches' | 'profile';

export class RecordsModal {
  private readonly backdrop: HTMLElement;
  private readonly modal: HTMLElement;
  private readonly closeBtn: HTMLButtonElement;
  private readonly tabBtns: Map<TabKey, HTMLButtonElement> = new Map();
  private readonly panels: Map<TabKey, HTMLElement> = new Map();
  private readonly trackSelect: CustomSelect;
  private readonly typeSelect: CustomSelect;
  private readonly backendBadge: HTMLElement;
  private readonly leaderboardList: HTMLElement;
  private readonly matchesList: HTMLElement;
  private readonly profileStatsEl: HTMLElement;
  private readonly claimHandleInput: HTMLInputElement;
  private readonly claimSecretInput: HTMLInputElement;
  private readonly claimSubmitBtn: HTMLButtonElement;
  private readonly loginHandleInput: HTMLInputElement;
  private readonly loginSecretInput: HTMLInputElement;
  private readonly loginSubmitBtn: HTMLButtonElement;
  private readonly opts: RecordsModalOptions;

  private open = false;
  private activeTab: TabKey = 'leaderboard';
  private disposed = false;

  constructor(opts: RecordsModalOptions) {
    this.opts = opts;
    this.backdrop = document.createElement('div');
    this.backdrop.className = 'records-backdrop';
    this.backdrop.hidden = true;

    this.modal = document.createElement('aside');
    this.modal.className = 'records-modal glass-card';
    this.modal.hidden = true;
    this.modal.setAttribute('role', 'dialog');
    this.modal.setAttribute('aria-modal', 'true');
    this.modal.innerHTML = `
      <div class="records-header">
        <div class="records-title-wrap">
          <h3 class="records-title" data-rm-i18n="records.title"></h3>
          <span class="badge records-backend" id="rm-backend"></span>
        </div>
        <button id="rm-close-btn" type="button" class="icon-btn" aria-label="Close">×</button>
      </div>
      <div class="records-tabs">
        <button type="button" class="records-tab is-active" data-rm-tab="leaderboard" data-rm-i18n="records.tabLeaderboard"></button>
        <button type="button" class="records-tab" data-rm-tab="matches" data-rm-i18n="records.tabMatches"></button>
        <button type="button" class="records-tab" data-rm-tab="profile" data-rm-i18n="records.tabProfile"></button>
      </div>
      <div class="records-body">
        <div class="records-pane" data-rm-pane="leaderboard">
          <div class="records-filters">
            <button id="rm-track-select" type="button" class="select-input"></button>
            <button id="rm-type-select" type="button" class="select-input"></button>
          </div>
          <ol id="rm-leaderboard-list" class="records-list"></ol>
        </div>
        <div class="records-pane" data-rm-pane="matches" hidden>
          <ul id="rm-matches-list" class="records-list"></ul>
        </div>
        <div class="records-pane" data-rm-pane="profile" hidden>
          <div id="rm-profile-stats" class="records-profile-stats"></div>
          <div class="records-claim-box">
            <h4 class="records-subhead" data-rm-i18n="records.claimBindTitle"></h4>
            <p class="records-hint" data-rm-i18n="records.claimBindHint"></p>
            <div class="records-form-row">
              <input id="rm-claim-handle" class="text-input" type="text" maxlength="24" autocomplete="off" />
              <input id="rm-claim-secret" class="text-input" type="password" maxlength="64" autocomplete="new-password" />
              <button id="rm-claim-btn" type="button" class="btn btn-small btn-primary" data-rm-i18n="records.claimSave"></button>
            </div>
          </div>
          <div class="records-claim-box">
            <h4 class="records-subhead" data-rm-i18n="records.claimLoginTitle"></h4>
            <div class="records-form-row">
              <input id="rm-login-handle" class="text-input" type="text" maxlength="24" autocomplete="off" />
              <input id="rm-login-secret" class="text-input" type="password" maxlength="64" autocomplete="current-password" />
              <button id="rm-login-btn" type="button" class="btn btn-small btn-ghost" data-rm-i18n="records.claimLogin"></button>
            </div>
          </div>
        </div>
      </div>
    `;

    opts.root.appendChild(this.backdrop);
    opts.root.appendChild(this.modal);

    this.closeBtn = this.modal.querySelector('#rm-close-btn')!;
    this.backendBadge = this.modal.querySelector('#rm-backend')!;
    this.leaderboardList = this.modal.querySelector('#rm-leaderboard-list')!;
    this.matchesList = this.modal.querySelector('#rm-matches-list')!;
    this.profileStatsEl = this.modal.querySelector('#rm-profile-stats')!;
    this.claimHandleInput = this.modal.querySelector('#rm-claim-handle')!;
    this.claimSecretInput = this.modal.querySelector('#rm-claim-secret')!;
    this.claimSubmitBtn = this.modal.querySelector('#rm-claim-btn')!;
    this.loginHandleInput = this.modal.querySelector('#rm-login-handle')!;
    this.loginSecretInput = this.modal.querySelector('#rm-login-secret')!;
    this.loginSubmitBtn = this.modal.querySelector('#rm-login-btn')!;

    this.trackSelect = new CustomSelect(this.modal.querySelector('#rm-track-select')!);
    this.typeSelect = new CustomSelect(this.modal.querySelector('#rm-type-select')!);

    for (const btn of this.modal.querySelectorAll<HTMLButtonElement>('[data-rm-tab]')) {
      const key = btn.dataset.rmTab as TabKey;
      this.tabBtns.set(key, btn);
      btn.addEventListener('click', () => this.switchTab(key));
    }
    for (const pane of this.modal.querySelectorAll<HTMLElement>('[data-rm-pane]')) {
      this.panels.set(pane.dataset.rmPane as TabKey, pane);
    }

    this.closeBtn.addEventListener('click', () => this.setOpen(false));
    this.backdrop.addEventListener('click', () => this.setOpen(false));
    this.trackSelect.onChange(() => void this.loadLeaderboard());
    this.typeSelect.onChange(() => void this.loadLeaderboard());
    this.claimSubmitBtn.addEventListener('click', () => void this.submitClaim());
    this.loginSubmitBtn.addEventListener('click', () => void this.submitLogin());

    this.refreshLocale();
  }

  refreshLocale(): void {
    for (const el of this.modal.querySelectorAll<HTMLElement>('[data-rm-i18n]')) {
      const key = el.dataset.rmI18n as Parameters<typeof t>[0];
      if (key) el.textContent = t(key);
    }
    this.closeBtn.setAttribute('aria-label', t('common.close'));
    this.claimHandleInput.placeholder = t('records.handlePlaceholder');
    this.claimSecretInput.placeholder = t('records.secretPlaceholder');
    this.loginHandleInput.placeholder = t('records.handlePlaceholder');
    this.loginSecretInput.placeholder = t('records.secretPlaceholder');

    const prevTrack = this.trackSelect.value || this.opts.tracks[0]?.id || '';
    this.trackSelect.setOptions(
      this.opts.tracks.map((tr) => ({
        value: tr.id,
        label: getTrackName(tr.id, tr.displayName),
      })),
    );
    if (prevTrack) this.trackSelect.setValue(prevTrack);

    const prevType = this.typeSelect.value || 'best_lap';
    this.typeSelect.setOptions([
      { value: 'best_lap', label: t('records.typeBestLap') },
      { value: 'best_race', label: t('records.typeBestRace') },
    ]);
    this.typeSelect.setValue(prevType);
    if (this.open) void this.refreshActiveTab();
  }

  isOpen(): boolean {
    return this.open;
  }

  setOpen(open: boolean): void {
    this.open = open;
    this.backdrop.hidden = !open;
    this.modal.hidden = !open;
    this.modal.classList.toggle('is-open', open);
    if (open) {
      this.refreshLocale();
      void this.refreshActiveTab();
    }
  }

  private switchTab(tab: TabKey): void {
    this.activeTab = tab;
    for (const [key, btn] of this.tabBtns.entries()) {
      btn.classList.toggle('is-active', key === tab);
    }
    for (const [key, pane] of this.panels.entries()) {
      pane.hidden = key !== tab;
    }
    void this.refreshActiveTab();
  }

  private async refreshActiveTab(): Promise<void> {
    if (!this.open || this.disposed) return;
    if (this.activeTab === 'leaderboard') await this.loadLeaderboard();
    else if (this.activeTab === 'matches') await this.loadMatches();
    else await this.loadProfile();
  }

  private setBackendLabel(backend: string | undefined): void {
    this.backendBadge.textContent =
      backend === 'postgres' ? t('records.backendPg') : t('records.backendMemory');
  }

  private async loadLeaderboard(): Promise<void> {
    const trackId = this.trackSelect.value || this.opts.tracks[0]?.id || 'sunny_seaside';
    const recordType = this.typeSelect.value === 'best_race' ? 'best_race' : 'best_lap';
    this.leaderboardList.innerHTML = `<li class="records-empty">${t('records.loading')}</li>`;
    try {
      const res = await fetch(
        `/api/leaderboards/${encodeURIComponent(trackId)}?type=${encodeURIComponent(recordType)}&laps=2&limit=20`,
      );
      if (!res.ok) throw new Error('bad status');
      const data = (await res.json()) as { backend?: string; entries?: LeaderboardEntry[] };
      this.setBackendLabel(data.backend);
      const entries = Array.isArray(data.entries) ? data.entries : [];
      this.leaderboardList.innerHTML = '';
      if (entries.length === 0) {
        this.leaderboardList.innerHTML = `<li class="records-empty">${t('records.emptyLeaderboard')}</li>`;
        return;
      }
      for (const entry of entries) {
        const li = document.createElement('li');
        li.className = 'records-row';
        const rank = document.createElement('span');
        rank.className = 'records-rank';
        rank.textContent = entry.rank <= 3 ? ['🥇', '🥈', '🥉'][entry.rank - 1]! : `#${entry.rank}`;
        const name = document.createElement('span');
        name.className = 'records-name';
        name.textContent = entry.playerName;
        const bike = document.createElement('span');
        bike.className = 'records-sub';
        bike.textContent = getVehicleName(entry.vehicleId, entry.vehicleId);
        const time = document.createElement('strong');
        time.className = 'records-time';
        time.textContent = formatRaceTimeMs(entry.timeMs);
        li.append(rank, name, bike, time);
        this.leaderboardList.appendChild(li);
      }
    } catch {
      this.leaderboardList.innerHTML = `<li class="records-empty">${t('records.loadError')}</li>`;
    }
  }

  private async loadMatches(): Promise<void> {
    this.matchesList.innerHTML = `<li class="records-empty">${t('records.loading')}</li>`;
    try {
      const res = await fetch('/api/matches?limit=15');
      if (!res.ok) throw new Error('bad status');
      const data = (await res.json()) as { backend?: string; matches?: MatchSummary[] };
      this.setBackendLabel(data.backend);
      const matches = Array.isArray(data.matches) ? data.matches : [];
      this.matchesList.innerHTML = '';
      if (matches.length === 0) {
        this.matchesList.innerHTML = `<li class="records-empty">${t('records.emptyMatches')}</li>`;
        return;
      }
      for (const m of matches) {
        const li = document.createElement('li');
        li.className = 'records-row records-match-row';
        const title = document.createElement('span');
        title.className = 'records-name';
        const modeTag = m.mode === 'grand_prix' ? '🏆 ' : '';
        title.textContent = `${modeTag}${getTrackName(m.trackId, m.trackId)} · ${m.laps}L`;
        const winner = document.createElement('span');
        winner.className = 'records-sub';
        winner.textContent = `🥇 ${m.winnerName || '—'}`;
        const count = document.createElement('span');
        count.className = 'records-sub';
        count.textContent = `${m.participantCount}P`;
        li.append(title, winner, count);
        this.matchesList.appendChild(li);
      }
    } catch {
      this.matchesList.innerHTML = `<li class="records-empty">${t('records.loadError')}</li>`;
    }
  }

  private async loadProfile(): Promise<void> {
    const profileId = this.opts.getProfileId();
    if (!profileId) {
      this.profileStatsEl.innerHTML = `<p class="records-empty">${t('records.noProfileYet')}</p>`;
      return;
    }
    try {
      const res = await fetch(`/api/profile/${encodeURIComponent(profileId)}`);
      if (!res.ok) {
        this.profileStatsEl.innerHTML = `<p class="records-empty">${t('records.noProfileYet')}</p>`;
        return;
      }
      const data = (await res.json()) as { backend?: string; profile?: ProfileData };
      this.setBackendLabel(data.backend);
      const p = data.profile;
      if (!p) return;
      this.profileStatsEl.innerHTML = '';
      const grid = document.createElement('div');
      grid.className = 'records-stat-grid';
      const cells: Array<[string, string]> = [
        [t('records.statMatches'), String(p.matchesPlayed)],
        [t('records.statWins'), String(p.wins)],
        [t('records.statCups'), String(p.cupsWon)],
        [t('records.statClaim'), p.claimHandle ?? t('records.unclaimed')],
      ];
      for (const [label, val] of cells) {
        const box = document.createElement('div');
        box.className = 'records-stat-cell';
        const l = document.createElement('span');
        l.textContent = label;
        const v = document.createElement('strong');
        v.textContent = val;
        box.append(l, v);
        grid.appendChild(box);
      }
      this.profileStatsEl.appendChild(grid);
    } catch {
      this.profileStatsEl.innerHTML = `<p class="records-empty">${t('records.loadError')}</p>`;
    }
  }

  private async submitClaim(): Promise<void> {
    const profileId = this.opts.getProfileId();
    if (!profileId) {
      this.opts.onToast(t('records.noProfileYet'), 'warn');
      return;
    }
    const handle = this.claimHandleInput.value.trim();
    const secret = this.claimSecretInput.value;
    try {
      const res = await fetch('/api/profile/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ profileId, handle, secret }),
      });
      const data = (await res.json()) as { error?: string; profile?: ProfileData };
      if (!res.ok) {
        this.opts.onToast(data.error || t('records.claimFailed'), 'warn');
        return;
      }
      this.claimSecretInput.value = '';
      this.opts.onToast(t('records.claimSaved'), 'success');
      await this.loadProfile();
    } catch {
      this.opts.onToast(t('records.claimFailed'), 'warn');
    }
  }

  private async submitLogin(): Promise<void> {
    const handle = this.loginHandleInput.value.trim();
    const secret = this.loginSecretInput.value;
    try {
      const res = await fetch('/api/profile/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ handle, secret }),
      });
      const data = (await res.json()) as { error?: string; profile?: ProfileData };
      if (!res.ok || !data.profile) {
        this.opts.onToast(data.error || t('records.loginFailed'), 'warn');
        return;
      }
      this.loginSecretInput.value = '';
      this.opts.onProfileRecovered(data.profile.profileId, data.profile.displayName);
      this.opts.onToast(t('records.loginSuccess', { name: data.profile.displayName }), 'success');
      await this.loadProfile();
    } catch {
      this.opts.onToast(t('records.loginFailed'), 'warn');
    }
  }

  dispose(): void {
    this.disposed = true;
    this.trackSelect.dispose();
    this.typeSelect.dispose();
    this.backdrop.remove();
    this.modal.remove();
  }
}
