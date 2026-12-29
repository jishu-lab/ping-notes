export interface PickerOption {
  id: string;
  label: string;
  hint?: string;
  current?: boolean;
}

export interface SearchPicker {
  root: HTMLElement;
  setOptions(options: PickerOption[], value: string): void;
  getValue(): string;
  close(): boolean;
  focus(): void;
}

export function createSearchPicker(options: {
  id: string;
  ariaLabel: string;
  onChange: (value: string) => void;
}): SearchPicker {
  const root = document.createElement('div');
  root.className = 'search-picker';
  root.id = options.id;

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'search-picker-button';
  button.setAttribute('aria-haspopup', 'listbox');
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-label', options.ariaLabel);

  const panel = document.createElement('div');
  panel.className = 'search-picker-panel';
  panel.hidden = true;

  const search = document.createElement('input');
  search.type = 'text';
  search.className = 'search-picker-search';
  search.placeholder = 'Search';
  search.setAttribute('aria-label', `${options.ariaLabel} search`);
  search.autocomplete = 'off';

  const list = document.createElement('div');
  list.className = 'search-picker-list';
  list.setAttribute('role', 'listbox');

  panel.append(search, list);
  root.append(button, panel);

  let items: PickerOption[] = [];
  let value = '';
  let active = 0;
  let open = false;

  const selected = () => items.find((item) => item.id === value) ?? items[0];

  const renderButton = () => {
    const current = selected();
    const label = current?.label ?? '';
    button.textContent = label;
    button.title = label;
  };

  const filtered = () => {
    const query = search.value.trim().toLowerCase();
    if (!query) {
      return items;
    }
    return items.filter((item) => item.label.toLowerCase().includes(query) || item.id.toLowerCase().includes(query));
  };

  const renderList = () => {
    const rows = filtered();
    list.replaceChildren();
    if (rows.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'search-picker-empty';
      empty.textContent = 'No matches';
      list.append(empty);
      return;
    }
    active = Math.max(0, Math.min(active, rows.length - 1));
    rows.forEach((item, index) => {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'search-picker-option';
      row.setAttribute('role', 'option');
      row.dataset.id = item.id;
      if (item.id === value) {
        row.setAttribute('aria-selected', 'true');
      }
      if (index === active) {
        row.classList.add('active');
      }
      const label = document.createElement('span');
      label.className = 'search-picker-label';
      label.append(highlight(item.label, search.value.trim()));
      row.append(label);
      if (item.hint) {
        const hint = document.createElement('span');
        hint.className = 'search-picker-hint';
        hint.textContent = item.hint;
        row.append(hint);
      }
      row.addEventListener('mousedown', (event) => {
        event.preventDefault();
        choose(item.id);
      });
      list.append(row);
    });
    revealActive();
  };

  const revealActive = () => {
    const row = list.querySelector('.search-picker-option.active');
    if (row instanceof HTMLElement) {
      row.scrollIntoView({ block: 'nearest' });
    }
  };

  const placePanel = () => {
    const rect = button.getBoundingClientRect();
    const margin = 8;
    const width = Math.max(rect.width, 280);
    const left = Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin));
    panel.style.position = 'fixed';
    panel.style.left = `${left}px`;
    panel.style.minWidth = `${width}px`;
    panel.style.right = 'auto';
    const spaceBelow = window.innerHeight - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const openUp = spaceBelow < 220 && spaceAbove > spaceBelow;
    const available = Math.max(140, (openUp ? spaceAbove : spaceBelow) - 8);
    list.style.maxHeight = `${Math.min(280, available - 40)}px`;
    if (openUp) {
      panel.style.top = 'auto';
      panel.style.bottom = `${window.innerHeight - rect.top + 4}px`;
    } else {
      panel.style.bottom = 'auto';
      panel.style.top = `${rect.bottom + 4}px`;
    }
  };

  const openPanel = (seed?: string) => {
    open = true;
    panel.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    search.value = seed ?? '';
    active = Math.max(0, filtered().findIndex((item) => item.id === value));
    if (seed) {
      active = 0;
    }
    renderList();
    placePanel();
    search.focus();
    if (seed) {
      const end = search.value.length;
      search.setSelectionRange(end, end);
    } else {
      search.select();
    }
  };

  const closePanel = () => {
    if (!open) {
      return false;
    }
    open = false;
    panel.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    return true;
  };

  const choose = (id: string) => {
    value = id;
    renderButton();
    closePanel();
    options.onChange(id);
    button.focus();
  };

  button.addEventListener('click', () => {
    if (open) {
      closePanel();
      button.focus();
    } else {
      openPanel();
    }
  });
  button.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openPanel();
      return;
    }
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      openPanel(event.key);
    }
  });
  search.addEventListener('input', () => {
    active = 0;
    renderList();
  });
  search.addEventListener('keydown', (event) => {
    const rows = filtered();
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      active = Math.min(rows.length - 1, active + 1);
      renderList();
      revealActive();
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      active = Math.max(0, active - 1);
      renderList();
      revealActive();
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const choice = rows[active];
      if (choice) {
        choose(choice.id);
      }
      return;
    }
    if (event.key === 'Tab') {
      const choice = rows[active];
      if (choice) {
        value = choice.id;
        renderButton();
        options.onChange(choice.id);
      }
      closePanel();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closePanel();
      button.focus();
    }
  });
  document.addEventListener('mousedown', (event) => {
    if (open && event.target instanceof Node && !root.contains(event.target)) {
      closePanel();
    }
  });
  window.addEventListener('resize', () => {
    if (open) {
      placePanel();
    }
  });

  return {
    root,
    setOptions(next, nextValue) {
      items = next;
      value = next.some((item) => item.id === nextValue) ? nextValue : (next[0]?.id ?? '');
      renderButton();
      if (open) {
        renderList();
      }
    },
    getValue() {
      return value;
    },
    close() {
      const wasOpen = closePanel();
      if (wasOpen) {
        button.focus();
      }
      return wasOpen;
    },
    focus() {
      button.focus();
    },
  };
}

function highlight(label: string, query: string): DocumentFragment {
  const fragment = document.createDocumentFragment();
  if (!query) {
    fragment.append(label);
    return fragment;
  }
  const lower = label.toLowerCase();
  const needle = query.toLowerCase();
  let start = 0;
  let index = lower.indexOf(needle);
  while (index >= 0) {
    if (index > start) {
      fragment.append(label.slice(start, index));
    }
    const mark = document.createElement('mark');
    mark.textContent = label.slice(index, index + needle.length);
    fragment.append(mark);
    start = index + needle.length;
    index = lower.indexOf(needle, start);
  }
  if (start < label.length) {
    fragment.append(label.slice(start));
  }
  return fragment;
}
