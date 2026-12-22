const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

function fixture({ locale = 'en-US', cached, saved, failSave = false, events } = {}) {
  const cache = new Map(cached ? [['__igt_language__', cached]] : []);
  const persisted = { igt_language: saved };
  const listeners = [];
  const context = vm.createContext({
    ...(events ? { CustomEvent, addEventListener: events.addEventListener.bind(events), dispatchEvent: events.dispatchEvent.bind(events) } : {}),
    navigator: { language: locale, languages: [locale] },
    localStorage: { getItem: key => cache.get(key), setItem: (key, value) => cache.set(key, value) },
    chrome: {
      storage: {
        local: {
          get: async () => persisted,
          set: async values => {
            if (failSave) throw new Error('Storage unavailable');
            Object.assign(persisted, values);
          }
        },
        onChanged: { addListener: listener => listeners.push(listener) }
      }
    }
  });
  vm.runInContext(read('scripts/i18n_messages.js'), context);
  vm.runInContext(read('scripts/i18n.js'), context);
  return { context, api: context.IGT_I18N, cache, persisted, listeners };
}

test('first launch chooses Vietnamese for VN and English for other regions', async () => {
  for (const [locale, expected] of [['vi-VN', 'vi'], ['en-VN', 'vi'], ['vi', 'vi'], ['en-US', 'en'], ['fr-FR', 'en'], ['vi-US', 'en'], ['invalid_locale', 'en']]) {
    const { api } = fixture({ locale });
    await api.ready;
    assert.equal(api.language, expected, locale);
  }
});

test('saved manual choice wins over browser region and stale page cache', async () => {
  const { api, cache, persisted } = fixture({ locale: 'vi-VN', cached: 'vi', saved: 'en' });
  await api.ready;
  assert.equal(api.language, 'en');
  assert.equal(cache.get('__igt_language__'), 'en');
  await api.setLanguage('vi');
  assert.equal(api.language, 'vi');
  assert.equal(persisted.igt_language, 'vi');
  assert.equal(cache.get('__igt_language__'), 'vi');
  assert.equal(api.locale, 'vi-VN');
});

test('failed save preserves current language and invalid values are rejected', async () => {
  const { api, cache } = fixture({ saved: 'vi', failSave: true });
  await api.ready;
  await assert.rejects(api.setLanguage('en'), /Storage unavailable/);
  await assert.rejects(api.setLanguage('fr'), /Unsupported language/);
  assert.equal(api.language, 'vi');
  assert.equal(cache.get('__igt_language__'), 'vi');
});

test('dynamic values are substituted once and escaped for HTML', async () => {
  const { api, context } = fixture({ saved: 'en' });
  await api.ready;
  const key = Object.keys(context.IGT_I18N_MESSAGES).find(key => context.IGT_I18N_MESSAGES[key].vi === 'Phóng to {0}');
  assert.equal(api.t(key, 'Ảnh {1}'), 'Enlarge Ảnh {1}');
  assert.equal(api.html(key, '<img title="Ảnh"> &'), 'Enlarge &lt;img title=&quot;Ảnh&quot;&gt; &amp;');
  assert.equal(api.t('languageLabel'), 'Language');
  await api.setLanguage('vi');
  assert.equal(api.t(key, 'name'), 'Phóng to name');
});

test('storage changes synchronize language and MAIN world works without Chrome storage', async () => {
  const { api, listeners } = fixture({ saved: 'vi' });
  await api.ready;
  listeners[0]({ igt_language: { newValue: 'en' } }, 'local');
  assert.equal(api.language, 'en');
  const main = vm.createContext({ navigator: { language: 'en-US' }, localStorage: { getItem: () => 'vi', setItem() {} } });
  vm.runInContext(read('scripts/i18n_messages.js') + read('scripts/i18n.js'), main);
  await main.IGT_I18N.ready;
  assert.equal(main.IGT_I18N.language, 'vi');
});

test('saved Chrome choice reaches MAIN world when its local cache is empty', async () => {
  const events = new EventTarget();
  const main = vm.createContext({
    navigator: { language: 'vi-VN' },
    CustomEvent,
    addEventListener: events.addEventListener.bind(events),
    dispatchEvent: events.dispatchEvent.bind(events)
  });
  vm.runInContext(read('scripts/i18n_messages.js') + read('scripts/i18n.js'), main);
  assert.equal(main.IGT_I18N.language, 'vi');
  const isolated = fixture({ locale: 'vi-VN', saved: 'en', events });
  await isolated.api.ready;
  assert.equal(main.IGT_I18N.language, 'en');
  await isolated.api.setLanguage('vi');
  assert.equal(main.IGT_I18N.language, 'vi');
});

test('manifest loads shared translations before consumers in each script world', () => {
  const manifest = JSON.parse(read('manifest.json'));
  for (const script of manifest.content_scripts) {
    assert.deepEqual(script.js.slice(0, 2), ['scripts/i18n_messages.js', 'scripts/i18n.js']);
  }
  assert.equal(manifest.default_locale, 'en');
  for (const language of ['en', 'vi']) {
    const locale = JSON.parse(read('_locales/' + language + '/messages.json'));
    assert(locale.extensionDescription.message);
  }
  const { context } = fixture();
  for (const file of ['scripts/background.js', 'scripts/injected.js', 'scripts/v3_core.js', 'scripts/content.js']) {
    for (const match of read(file).matchAll(/IGT_I18N\.(?:t|html)\(["']([^"']+)["']/g)) {
      const message = context.IGT_I18N_MESSAGES[match[1]];
      assert(message?.vi && message?.en, `${file}: ${match[1]}`);
      assert.deepEqual((message.vi.match(/\{\d+\}/g) || []).sort(), (message.en.match(/\{\d+\}/g) || []).sort());
    }
  }
  assert.match(read('scripts/v3_core.js'), /txt === 'gửi'/);
});

test('release checks compare numeric versions and cache GitHub results', async () => {
  for (const [tag, expected] of [['v3.10.0', '3.10.0'], ['3.2', null], ['v3.1.99', null], ['v4.0-beta', null], [null, null]]) {
    let listener, requests = 0;
    const cache = {};
    const chrome = {
      runtime: {
        getManifest: () => ({ version: '3.2.0' }),
        onInstalled: { addListener() {} }, onMessage: { addListener(fn) { listener = fn; } }
      },
      storage: { local: { get: async () => cache, set: async values => Object.assign(cache, values) } }
    };
    vm.runInNewContext(read('scripts/background.js'), {
      chrome, AbortSignal, fetch: async () => {
        requests++;
        return { ok: !!tag, status: tag ? 200 : 404, json: async () => ({ tag_name: tag, body: 'Notes' }) };
      }
    });
    const check = () => new Promise(resolve => listener({ action: 'check_release' }, {}, resolve));
    for (const result of [...await Promise.all([check(), check()]), await check()]) {
      assert.equal(result?.version ?? null, expected);
    }
    assert.equal(requests, 1);
  }
});

test('service worker localizes notification chrome while preserving sender and message', async () => {
  const f = fixture({ saved: 'en' });
  await f.api.ready;
  let listener, notification;
  Object.assign(f.context.chrome, {
    runtime: { onInstalled: { addListener() {} }, onMessage: { addListener: callback => { listener = callback; } } },
    notifications: { create: value => { notification = value; } }
  });
  vm.runInContext(read('scripts/background.js'), f.context);
  await new Promise(resolve => listener({ action: 'show_desktop_notification', sender: 'Người dùng', text: 'Tin nhắn tiếng Việt' }, {}, resolve));
  assert.equal(notification.title, '⚠️ [InstaTweaks] A message was just unsent!');
  assert.equal(notification.message, 'Người dùng: "Tin nhắn tiếng Việt"');
  await new Promise(resolve => listener({ action: 'show_desktop_notification' }, {}, resolve));
  assert.equal(notification.message, 'The other person just unsent a message!');
});
