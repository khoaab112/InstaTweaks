// Shared by both content-script worlds and the background service worker.
(function () {
  'use strict';
  if (globalThis.IGT_I18N) return;

  const storageKey = 'igt_language';
  const cacheKey = '__igt_language__';
  const messages = globalThis.IGT_I18N_MESSAGES || {};
  const valid = value => value === 'vi' || value === 'en';

  function detectLanguage() {
    const locale = globalThis.navigator?.languages?.[0] || globalThis.navigator?.language || 'en';
    try {
      const parsed = new Intl.Locale(locale);
      if (parsed.region) return parsed.region === 'VN' ? 'vi' : 'en';
      return parsed.language === 'vi' ? 'vi' : 'en';
    } catch (_) {
      return /^vi(?:-|$)/i.test(locale) ? 'vi' : 'en';
    }
  }

  let language = detectLanguage();
  try {
    const cached = globalThis.localStorage?.getItem(cacheKey);
    if (valid(cached)) language = cached;
  } catch (_) { }

  function apply(value, announce = true) {
    if (!valid(value)) return;
    language = value;
    try { globalThis.localStorage?.setItem(cacheKey, value); } catch (_) { }
    // Storage events do not fire between script worlds in the same document.
    if (announce && typeof globalThis.CustomEvent === 'function') {
      globalThis.dispatchEvent?.(new CustomEvent('__IGT_I18N_LANGUAGE__', { detail: value }));
    }
  }

  const storage = globalThis.chrome?.storage;
  const ready = (async () => {
    if (!storage?.local) return;
    try {
      const stored = await storage.local.get(storageKey);
      if (valid(stored[storageKey])) apply(stored[storageKey]);
    } catch (_) { }
  })();

  storage?.onChanged?.addListener((changes, area) => {
    if (area === 'local' && changes[storageKey]) {
      apply(valid(changes[storageKey].newValue) ? changes[storageKey].newValue : detectLanguage());
    }
  });
  globalThis.addEventListener?.('storage', event => {
    if (event.key === cacheKey && valid(event.newValue)) apply(event.newValue);
  });
  globalThis.addEventListener?.('__IGT_I18N_LANGUAGE__', event => {
    if (valid(event.detail)) apply(event.detail, false);
  });

  function t(key, ...values) {
    const message = messages[key];
    if (!message) return key;
    return (message[language] || message.vi).replace(/\{(\d+)\}/g, (token, index) =>
      index < values.length ? String(values[index]) : token);
  }

  function html(key, ...values) {
    return t(key, ...values).replace(/[&<>"']/g, character => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[character]);
  }

  async function setLanguage(value) {
    if (!valid(value)) throw new TypeError('Unsupported language');
    await ready;
    // Persist before updating the shared cache or allowing the tab to reload.
    if (storage?.local) await storage.local.set({ [storageKey]: value });
    else if (globalThis.localStorage) globalThis.localStorage.setItem(cacheKey, value);
    apply(value);
  }

  globalThis.IGT_I18N = Object.freeze({
    t, html, ready, setLanguage, detectLanguage,
    get language() { return language; },
    get locale() { return language === 'vi' ? 'vi-VN' : 'en-US'; }
  });
})();
