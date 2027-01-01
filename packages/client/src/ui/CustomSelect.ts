/**
 * Playful Candy-Party custom dropdown component replacing native <select>.
 *
 * Features:
 * - Zero native <select> elements — renders a styled <button role="combobox">
 *   trigger and a floating portal <ul role="listbox"> attached to document.body
 *   so cards with overflow/backdrop-filter never clip the menu.
 * - Smart upward/downward flip + viewport clamping for desktop and mobile.
 * - Full keyboard navigation (Enter/Space/ArrowUp/ArrowDown/Home/End/Escape).
 * - Only one dropdown open globally at a time.
 */

export interface CustomSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

let activeOpenSelect: CustomSelect | null = null;
let menuIdSeq = 0;

export function closeAnyOpenCustomSelect(): boolean {
  if (!activeOpenSelect) return false;
  activeOpenSelect.close(false);
  return true;
}

export class CustomSelect {
  readonly trigger: HTMLButtonElement;
  readonly wrapper: HTMLDivElement;
  private readonly labelEl: HTMLSpanElement;
  private readonly chevronEl: HTMLSpanElement;
  private readonly menu: HTMLUListElement;
  private readonly listeners = new Set<(value: string) => void>();

  private options: CustomSelectOption[] = [];
  private selectedValue = '';
  private highlightedIndex = -1;
  private openState = false;
  private disabledState = false;
  private disposed = false;

  constructor(trigger: HTMLButtonElement, initialOptions: CustomSelectOption[] = []) {
    this.trigger = trigger;
    this.trigger.type = 'button';
    this.trigger.setAttribute('role', 'combobox');
    this.trigger.setAttribute('aria-haspopup', 'listbox');
    this.trigger.setAttribute('aria-expanded', 'false');
    this.trigger.classList.add('candy-select-trigger');

    const parent = this.trigger.parentElement;
    this.wrapper = document.createElement('div');
    this.wrapper.className = 'candy-select';
    if (parent) {
      parent.insertBefore(this.wrapper, this.trigger);
    }
    this.wrapper.appendChild(this.trigger);

    this.trigger.textContent = '';
    this.labelEl = document.createElement('span');
    this.labelEl.className = 'candy-select-label';
    this.chevronEl = document.createElement('span');
    this.chevronEl.className = 'candy-select-chevron';
    this.chevronEl.setAttribute('aria-hidden', 'true');
    this.chevronEl.textContent = '▾';
    this.trigger.appendChild(this.labelEl);
    this.trigger.appendChild(this.chevronEl);

    menuIdSeq += 1;
    this.menu = document.createElement('ul');
    this.menu.id = `candy-select-menu-${menuIdSeq}`;
    this.menu.className = 'candy-select-menu';
    this.menu.setAttribute('role', 'listbox');
    this.menu.hidden = true;
    this.trigger.setAttribute('aria-controls', this.menu.id);

    this.setOptions(initialOptions);

    this.trigger.addEventListener('click', this.onTriggerClick);
    this.trigger.addEventListener('keydown', this.onKeyDown);
    this.menu.addEventListener('pointerdown', this.onMenuPointerDown);
    this.menu.addEventListener('click', this.onMenuClick);
  }

  get value(): string {
    return this.selectedValue;
  }

  set value(next: string) {
    this.selectedValue = next;
    this.wrapper.dataset.value = next;
    this.trigger.dataset.value = next;
    this.renderLabel();
    if (this.openState) this.renderMenuItems();
  }

  get disabled(): boolean {
    return this.disabledState;
  }

  set disabled(next: boolean) {
    this.disabledState = Boolean(next);
    this.trigger.disabled = this.disabledState;
    this.wrapper.classList.toggle('is-disabled', this.disabledState);
    if (this.disabledState && this.openState) this.close(false);
  }

  get isOpen(): boolean {
    return this.openState;
  }

  onChange(listener: (value: string) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  setOptions(options: CustomSelectOption[]): void {
    this.options = options.map((o) => ({
      value: String(o.value),
      label: String(o.label),
      disabled: Boolean(o.disabled),
    }));
    const hasCurrent = this.options.some((o) => o.value === this.selectedValue);
    if (!hasCurrent && this.options.length > 0) {
      this.selectedValue = this.options[0].value;
      this.wrapper.dataset.value = this.selectedValue;
      this.trigger.dataset.value = this.selectedValue;
    }
    this.renderLabel();
    if (this.openState) this.renderMenuItems();
  }

  ensureOption(value: string, label: string): void {
    if (this.options.some((o) => o.value === value)) return;
    this.options.push({ value, label });
    this.renderLabel();
    if (this.openState) this.renderMenuItems();
  }

  setValue(value: string, fallbackLabel?: string): void {
    if (!value) {
      if (this.options.some((o) => o.value === '')) {
        this.value = '';
      }
      return;
    }
    if (fallbackLabel && !this.options.some((o) => o.value === value)) {
      this.ensureOption(value, fallbackLabel);
    }
    if (this.selectedValue !== value) {
      this.value = value;
    } else {
      this.renderLabel();
    }
  }

  open(): void {
    if (this.disposed || this.disabledState || this.openState || this.options.length === 0) return;
    if (activeOpenSelect && activeOpenSelect !== this) {
      activeOpenSelect.close(false);
    }
    activeOpenSelect = this;
    this.openState = true;
    this.highlightedIndex = Math.max(
      0,
      this.options.findIndex((o) => o.value === this.selectedValue && !o.disabled),
    );
    this.wrapper.classList.add('is-open');
    this.trigger.setAttribute('aria-expanded', 'true');
    if (!this.menu.parentElement && typeof document !== 'undefined') {
      document.body.appendChild(this.menu);
    }
    this.renderMenuItems();
    this.menu.hidden = false;
    this.positionMenu();

    document.addEventListener('pointerdown', this.onOutsidePointerDown, true);
    document.addEventListener('keydown', this.onDocumentKeyDown, true);
    window.addEventListener('resize', this.onViewportChange);
    window.addEventListener('scroll', this.onViewportChange, true);
  }

  close(returnFocus = false): void {
    if (!this.openState) return;
    this.openState = false;
    if (activeOpenSelect === this) activeOpenSelect = null;
    this.wrapper.classList.remove('is-open');
    this.trigger.setAttribute('aria-expanded', 'false');
    this.menu.hidden = true;
    this.menu.remove();

    document.removeEventListener('pointerdown', this.onOutsidePointerDown, true);
    document.removeEventListener('keydown', this.onDocumentKeyDown, true);
    window.removeEventListener('resize', this.onViewportChange);
    window.removeEventListener('scroll', this.onViewportChange, true);

    if (returnFocus && !this.disposed) {
      this.trigger.focus({ preventScroll: true });
    }
  }

  toggle(): void {
    if (this.openState) this.close(false);
    else this.open();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.close(false);
    this.trigger.removeEventListener('click', this.onTriggerClick);
    this.trigger.removeEventListener('keydown', this.onKeyDown);
    this.menu.removeEventListener('pointerdown', this.onMenuPointerDown);
    this.menu.removeEventListener('click', this.onMenuClick);
    this.listeners.clear();
  }

  private renderLabel(): void {
    const selected = this.options.find((o) => o.value === this.selectedValue);
    this.labelEl.textContent = selected ? selected.label : (this.options[0]?.label ?? '');
  }

  private renderMenuItems(): void {
    this.menu.textContent = '';
    this.options.forEach((opt, index) => {
      const li = document.createElement('li');
      li.className = 'candy-select-option';
      li.setAttribute('role', 'option');
      li.dataset.index = String(index);
      li.dataset.value = opt.value;
      const selected = opt.value === this.selectedValue;
      li.setAttribute('aria-selected', selected ? 'true' : 'false');
      if (selected) li.classList.add('is-selected');
      if (index === this.highlightedIndex) li.classList.add('is-highlighted');
      if (opt.disabled) {
        li.classList.add('is-disabled');
        li.setAttribute('aria-disabled', 'true');
      }

      const text = document.createElement('span');
      text.className = 'candy-select-option-label';
      text.textContent = opt.label;
      li.appendChild(text);

      if (selected) {
        const check = document.createElement('span');
        check.className = 'candy-select-check';
        check.setAttribute('aria-hidden', 'true');
        check.textContent = '✓';
        li.appendChild(check);
      }
      this.menu.appendChild(li);
    });
  }

  private positionMenu(): void {
    if (!this.openState) return;
    const rect = this.trigger.getBoundingClientRect();
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 720;
    const margin = 8;
    const minWidth = Math.max(rect.width, 176);
    const maxWidth = Math.max(120, vw - margin * 2);
    const width = Math.min(minWidth, maxWidth);

    this.menu.style.width = `${Math.round(width)}px`;
    this.menu.style.maxHeight = `${Math.min(280, Math.max(120, vh - margin * 2))}px`;

    const menuHeight = this.menu.offsetHeight || Math.min(240, this.options.length * 40 + 12);
    const spaceBelow = vh - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const openUp = spaceBelow < Math.min(menuHeight, 180) && spaceAbove > spaceBelow;

    let left = rect.left;
    if (left + width > vw - margin) left = vw - width - margin;
    if (left < margin) left = margin;

    if (openUp) {
      this.menu.classList.add('is-above');
      const maxH = Math.max(100, Math.min(280, spaceAbove - 4));
      this.menu.style.maxHeight = `${Math.round(maxH)}px`;
      const actualH = Math.min(menuHeight, maxH);
      this.menu.style.top = `${Math.max(margin, Math.round(rect.top - actualH - 6))}px`;
    } else {
      this.menu.classList.remove('is-above');
      const maxH = Math.max(100, Math.min(280, spaceBelow - 4));
      this.menu.style.maxHeight = `${Math.round(maxH)}px`;
      this.menu.style.top = `${Math.round(rect.bottom + 6)}px`;
    }
    this.menu.style.left = `${Math.round(left)}px`;
  }

  private selectIndex(index: number): void {
    const opt = this.options[index];
    if (!opt || opt.disabled) return;
    const changed = opt.value !== this.selectedValue;
    this.selectedValue = opt.value;
    this.wrapper.dataset.value = opt.value;
    this.trigger.dataset.value = opt.value;
    this.renderLabel();
    this.close(true);
    if (changed) {
      for (const listener of this.listeners) listener(opt.value);
    }
  }

  private moveHighlight(delta: number): void {
    if (this.options.length === 0) return;
    let idx = this.highlightedIndex;
    for (let i = 0; i < this.options.length; i++) {
      idx = (idx + delta + this.options.length) % this.options.length;
      if (!this.options[idx].disabled) {
        this.highlightedIndex = idx;
        this.renderMenuItems();
        const active = this.menu.querySelector<HTMLElement>(`[data-index="${idx}"]`);
        active?.scrollIntoView?.({ block: 'nearest' });
        return;
      }
    }
  }

  private readonly onTriggerClick = (event: MouseEvent): void => {
    event.preventDefault();
    event.stopPropagation();
    this.toggle();
  };

  private readonly onMenuPointerDown = (event: PointerEvent): void => {
    // Keep focus stable and prevent outside-close listener from cancelling click.
    event.stopPropagation();
  };

  private readonly onMenuClick = (event: MouseEvent): void => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const item = target.closest<HTMLElement>('.candy-select-option');
    if (!item) return;
    const index = Number.parseInt(item.dataset.index ?? '', 10);
    if (Number.isFinite(index)) {
      event.preventDefault();
      event.stopPropagation();
      this.selectIndex(index);
    }
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (this.disabledState) return;
    switch (event.key) {
      case 'Enter':
      case ' ':
        event.preventDefault();
        event.stopPropagation();
        if (this.openState) this.selectIndex(this.highlightedIndex);
        else this.open();
        break;
      case 'ArrowDown':
        event.preventDefault();
        event.stopPropagation();
        if (!this.openState) this.open();
        else this.moveHighlight(1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        event.stopPropagation();
        if (!this.openState) this.open();
        else this.moveHighlight(-1);
        break;
      case 'Home':
        if (this.openState) {
          event.preventDefault();
          this.highlightedIndex = -1;
          this.moveHighlight(1);
        }
        break;
      case 'End':
        if (this.openState) {
          event.preventDefault();
          this.highlightedIndex = this.options.length;
          this.moveHighlight(-1);
        }
        break;
      case 'Escape':
        if (this.openState) {
          event.preventDefault();
          event.stopPropagation();
          this.close(true);
        }
        break;
      default:
        break;
    }
  };

  private readonly onDocumentKeyDown = (event: KeyboardEvent): void => {
    if (!this.openState) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.close(true);
    }
  };

  private readonly onOutsidePointerDown = (event: PointerEvent): void => {
    if (!this.openState) return;
    const target = event.target as Node | null;
    if (target && (this.wrapper.contains(target) || this.menu.contains(target))) return;
    this.close(false);
  };

  private readonly onViewportChange = (): void => {
    if (!this.openState) return;
    this.positionMenu();
  };
}
