export function isMacApp(win = globalThis) {
  return win.marginaliaApp?.platform === 'darwin';
}

export function isMacUA(nav = globalThis.navigator) {
  return nav?.userAgentData?.platform === 'macOS' || /Mac/i.test(nav?.platform);
}

export function shortcutLabel(key, { mac = isMacUA() } = {}) {
  return mac ? '⌘' + key : 'Ctrl + ' + key;
}

export const PINCH_STEP = { mac: 36, other: 60 };
