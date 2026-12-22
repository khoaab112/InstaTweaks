const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const core = read('scripts/v3_core.js');
const injected = read('scripts/injected.js');
const css = read('styles/v3_sidebar.css');

test('removed display features leave no runtime settings, controls, filters or observers', () => {
  assert.doesNotMatch(core + injected + css,
    /adblock|igt-ad-blocked|cleanFeedAds|videoSharpness|igt-video-sharpen|igt-sharp-video|igt-video-filter|injectSVGFilters|getSystemPerformanceDiagnosis|trackedSharpVideos|igt-v3-diag|igt-perf-badge|videoChanged/i);
});

test('media download extraction and sponsored-item exclusions are retained', () => {
  assert.match(injected, /if \(it\.is_ad \|\| it\.is_sponsored \|\| it\.sponsored_info\) continue/);
  assert.match(injected, /targetObj\.is_ad \|\| targetObj\.is_sponsored/);
  for (const call of ['extractMediaCollections(json, fallbackCode)', 'extractStoryItems(json)', 'extractHighlightsFromPayload(json)']) {
    assert(injected.includes(call), call);
  }
  assert(core.includes('igt-toggle-hd-avatar'));
  assert(core.includes('igt-toggle-ghost-story'));
  assert(core.includes('igt-toggle-ghost-dm'));
});

test('carousel video lookup reads the selected video only and ignores audio and chunks', () => {
  const section = (from, to) => {
    const start = injected.indexOf(from);
    const end = injected.indexOf(to, start);
    assert(start >= 0 && end > start);
    return injected.slice(start, end);
  };
  let resolveSlide;
  const document = { addEventListener: (_, fn) => { resolveSlide = fn; } };
  class HTMLVideoElement extends EventTarget {}
  vm.runInNewContext(
    section('  function isValidVideoMp4Url(', '  function recordVideoUrl(') +
    section('  function extractMediaFromPostNode(', '  function extractMediaCollections(') +
    section("  document.addEventListener('__IG_REQUEST_SLIDE_VIDEO__'", '  function findActiveVideoMedia('),
    { document, HTMLVideoElement, CustomEvent }
  );
  const target = new HTMLVideoElement();
  const url = 'https://example.org/selected.mp4';
  const media = { pk: '77', media_type: 2, video_versions: [
    { url: 'https://example.org/track_audio.mp4' }, { url: url + '?bytestart=50' }, { url }
  ] };
  target.__reactFiber$test = { memoizedProps: { media } };
  let result;
  target.addEventListener('__IG_SLIDE_VIDEO__', e => { result = e.detail; });
  resolveSlide({ target });
  assert.equal(result.url, url);
  assert.equal(result.mediaId, '77');
  media.video_versions.pop();
  resolveSlide({ target });
  assert.equal(result.url, undefined);
  assert.equal(result.mediaId, '77');
  result = null;
  target.__reactFiber$test.memoizedProps = { post: { carousel_media: [{ video_url: url }] } };
  resolveSlide({ target });
  assert.equal(result, null);
});

function settingsFixture() {
  const defaultsStart = core.indexOf('  const DEFAULT_SETTINGS =');
  const defaultsEnd = core.indexOf('  function loadSettings()', defaultsStart);
  const saveStart = core.indexOf('  function saveSettings(');
  const saveEnd = core.indexOf('  function syncSettingsToInjected()', saveStart);
  assert(defaultsStart >= 0 && defaultsEnd > defaultsStart && saveStart >= 0 && saveEnd > saveStart);
  const writes = [];
  const context = vm.createContext({
    localStorage: { setItem: (key, value) => writes.push([key, value]) },
    isExtensionValid: () => false,
    clearPendingArchiveMessages() {}, syncSettingsToInjected() {}, applyActiveSettings() {}
  });
  vm.runInContext(core.slice(defaultsStart, defaultsEnd) + core.slice(saveStart, saveEnd), context);
  return { context, writes };
}

test('old backups cannot recreate removed settings or unknown keys', () => {
  const { context, writes } = settingsFixture();
  vm.runInContext("saveSettings('videoSharpness', true); saveSettings('adblock', true); saveSettings('unknown', true)", context);
  assert.equal(writes.length, 0);
  assert.equal(vm.runInContext("Object.hasOwn(v3Settings, 'videoSharpness') || Object.hasOwn(v3Settings, 'adblock') || Object.hasOwn(v3Settings, 'unknown')", context), false);
});

test('supported privacy and avatar settings still save normally', () => {
  const { context, writes } = settingsFixture();
  vm.runInContext("saveSettings('ghostStory', false); saveSettings('ghostDM', false); saveSettings('hdAvatar', false)", context);
  assert.deepEqual(writes, [['__igt_ghost_story__', 'false'], ['__igt_ghost_dm__', 'false'], ['__igt_hd_avatar__', 'false']]);
});
