export const THEMES = Object.freeze([
  { id: 'lumen', name: '晨光', description: '浅白纸面' },
  { id: 'obsidian', name: '墨夜', description: '黑底白字' },
  { id: 'pine', name: '松烟', description: '墨绿纸面、黄白字' },
  { id: 'walnut', name: '褐卷', description: '棕色纸面、白字' },
].map(Object.freeze));

const storageKey = 'marginalia.theme';
const valid = id => id === 'auto' || THEMES.some(theme => theme.id === id);
let preference;
let system;

function setResolvedTheme() {
  const id = currentTheme();
  if (globalThis.document) {
    document.documentElement.dataset.theme = id === 'auto' ? (system?.matches ? 'obsidian' : 'lumen') : id;
  }
}

/** Return the saved preference, including "auto". The root holds the resolved palette. */
export function currentTheme() {
  if (preference) return preference;
  try {
    const saved = globalThis.localStorage?.getItem(storageKey);
    if (valid(saved)) return saved;
  } catch { /* Storage may be disabled. */ }
  return 'lumen';
}

export function applyTheme(id) {
  preference = valid(id) ? id : 'lumen';
  system?.removeEventListener('change', setResolvedTheme);
  system = preference === 'auto' ? globalThis.matchMedia?.('(prefers-color-scheme: dark)') : undefined;
  system?.addEventListener('change', setResolvedTheme);
  setResolvedTheme();
  try {
    globalThis.localStorage?.setItem(storageKey, preference);
  } catch { /* The current window can still apply the preference. */ }
}
