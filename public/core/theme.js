import { t } from './i18n.js';
export const THEMES = Object.freeze([
  { id: 'lumen', name: t('晨光'), description: t('浅白纸面'), dark: false },
  { id: 'obsidian', name: t('墨夜'), description: t('黑底白字'), dark: true },
  { id: 'pine', name: t('松烟'), description: t('墨绿纸面、黄白字'), dark: true },
  { id: 'walnut', name: t('褐卷'), description: t('棕色纸面、白字'), dark: true },
  { id: 'ginkgo', name: t('银杏'), description: t('暖白纸面、蓝字金叶'), dark: false },
].map(Object.freeze));

const storageKey = 'marginalia.theme';
const valid = id => id === 'auto' || THEMES.some(theme => theme.id === id);
let preference;
let system;

function setResolvedTheme() {
  if (!globalThis.document) return;
  const id = currentTheme();
  const resolved = id === 'auto' ? (system?.matches ? 'obsidian' : 'lumen') : id;
  const theme = THEMES.find(theme => theme.id === resolved);
  document.documentElement.dataset.theme = resolved;
  if (!document.body || !globalThis.marginaliaApp?.setTheme) return;
  const rgb = getComputedStyle(document.body).backgroundColor.match(/^rgb\((\d+), (\d+), (\d+)\)$/);
  if (!rgb) return;
  const background = '#' + rgb.slice(1).map(channel => Number(channel).toString(16).padStart(2, '0')).join('');
  globalThis.marginaliaApp?.setTheme?.({ dark: theme.dark, background });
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
