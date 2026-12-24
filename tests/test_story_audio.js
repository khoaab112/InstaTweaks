const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '../scripts/content.js'), 'utf8');
function section(start, end) {
  const a = source.indexOf(start);
  const b = source.indexOf(end, a);
  assert(a >= 0 && b > a);
  return source.slice(a, b);
}

function video(options = {}) {
  return {
    tagName: 'VIDEO', isConnected: true, paused: false, ended: false,
    muted: true, volume: 0.8, _userMuted: false,
    closest: () => null, hasAttribute: () => false,
    getBoundingClientRect: () => ({ left: 350, right: 650, top: 20, bottom: 620, width: 300, height: 600 }),
    ...options
  };
}

function fixture() {
  const listeners = new Map();
  const context = vm.createContext({
    config: { autoUnmute: true, volume: 0.8 },
    navigator: { userActivation: { isActive: false } },
    window: { location: { pathname: '/stories/user/1/' }, innerWidth: 1000, innerHeight: 800,
      getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' }) },
    videos: [], isSoundSessionActive: false, hasSoundSessionChoice: true,
    document: {
      querySelectorAll: () => context.videos,
      addEventListener: (name, listener) => listeners.set(name, listener)
    },
    readInitialCache() {}, scanAndAttachStoryDownload() {}, hideStorySpeakerButtons() {},
    scanAndAttachStoryScrubber() {}, scanAndAttachVideoControllers() {},
    isPostViewingContext: () => false, cleanupIfPostClosed() {}
  });
  vm.runInContext(
    section('  function isStudioOrModalVideo(', '  function findVideoContainer(') +
    section('  function getActiveStoryVideo()', '  function getActiveStoryMediaElement(') +
    section("  document.addEventListener('play', (e) => {", '  const onUserGesture =') +
    section('  function scanAndAttachPlayers()', '  // --- 9.'), context);
  return {
    context,
    emit(name, target) { listeners.get(name)({ target }); },
    show(...videos) { context.videos = videos; },
    scan() { vm.runInContext('scanAndAttachPlayers()', context); }
  };
}

test('Story autoplay retains sound after transient activation expires, regardless of Feed mute', () => {
  const f = fixture();
  const first = video(); f.show(first);
  f.context.navigator.userActivation.isActive = true;
  f.emit('playing', first); assert.equal(first.muted, false);
  f.context.navigator.userActivation.isActive = false;
  for (let i = 2; i <= 4; i++) {
    const next = video({ volume: 0 }); f.show(next);
    f.context.window.location.pathname = `/stories/user/${i}/`;
    f.emit('playing', next);
    assert.equal(next.muted, false); assert.equal(next.volume, 0.8);
  }
  assert.equal(f.context.isSoundSessionActive, false);
});

test('Already audible native Story seeds session without gesture and survives reused element', () => {
  const f = fixture(); const item = video({ muted: false }); f.show(item);
  f.emit('playing', item);
  item.muted = true; item.volume = 0;
  f.emit('volumechange', item);
  assert.equal(item.muted, false); assert.equal(item.volume, 0.8);
});

test('Paused and offscreen preloads, Studio previews and explicitly muted video stay untouched', () => {
  const f = fixture(); const first = video({ muted: false }); f.show(first); f.emit('playing', first);
  const paused = video({ paused: true });
  const offscreen = video({ getBoundingClientRect: () => ({ left: 1100, right: 1400, top: 0, bottom: 600, width: 300, height: 600 }) });
  const studio = video({ closest: selector => selector === '#igt-studio-modal' ? {} : null });
  const userMuted = video({ _userMuted: true });
  f.show(paused, offscreen, studio, userMuted, first);
  for (const item of [paused, offscreen, studio, userMuted]) {
    f.emit('playing', item); assert.equal(item.muted, true);
  }
});

test('Disabled auto-unmute and a fresh unactivated muted Story do not force sound', () => {
  const f = fixture(); const first = video(); f.show(first); f.emit('playing', first);
  assert.equal(first.muted, true);
  f.context.navigator.userActivation.isActive = true;
  f.context.config.autoUnmute = false;
  f.emit('playing', first); assert.equal(first.muted, true);
});

test('Image gap and moving between Story owners keep session, leaving Story resets it', () => {
  const f = fixture(); const first = video({ muted: false }); f.show(first); f.emit('playing', first);
  f.show(); f.scan();
  f.context.window.location.pathname = '/stories/another-user/2/';
  const next = video(); f.show(next); f.emit('playing', next); assert.equal(next.muted, false);
  f.context.window.location.pathname = '/'; f.scan();
  f.context.window.location.pathname = '/stories/user/3/';
  const fresh = video(); f.show(fresh); f.emit('playing', fresh); assert.equal(fresh.muted, true);
});
