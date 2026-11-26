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

function post(singleVideo, top = 0) {
  const bar = { classList: { contains: name => name === 'state-ready' } };
  const item = {
    singleVideo, bar, removed: 0,
    closest: () => null,
    contains: node => node === bar,
    querySelector: () => singleVideo ? null : bar,
    querySelectorAll: () => [{ remove() { item.removed++; } }],
    getBoundingClientRect: () => ({ top, bottom: top + 500, height: 500 })
  };
  bar.getBoundingClientRect = item.getBoundingClientRect;
  return item;
}

function fixture(posts, activePost) {
  let pauses = 0;
  let starts = 0;
  const context = vm.createContext({
    window: { location: { pathname: '/' }, innerHeight: 800 },
    document: { querySelector: () => null, querySelectorAll: () => posts },
    isSoundSessionActive: true,
    currentActive: activePost ? { wrapper: activePost.bar, badge: activePost.bar, audio: { paused: false } } : null,
    isPostViewingContext: () => true,
    getValidPostArticles: () => posts,
    isSingleVideoPost: item => item.singleVideo,
    readInitialCache() {}, scanAndAttachStoryDownload() {}, scanAndAttachVideoControllers() {},
    scanAndAttachStoryScrubber() {}, attachFloatingDownloadButton() {},
    cleanupIfPostClosed() {}, handleFeedPostInViewport() {},
    feedObserver: { observe() {} },
    pauseCurrentAudio() { pauses++; context.currentActive = null; }
  });
  for (const item of posts) {
    item.bar._startPlayFn = () => {
      starts++;
      context.currentActive = { wrapper: item.bar, badge: item.bar, audio: { paused: false } };
    };
  }
  vm.runInContext(section('  function scanAndAttachPlayers()', '  // --- 9.') +
    section('  function checkAutoplayOnScroll()', '  let scrollThrottleTimer'), context);
  return {
    context, pauses: () => pauses, starts: () => starts,
    scan: () => vm.runInContext('scanAndAttachPlayers()', context),
    autoplay: () => vm.runInContext('checkAutoplayOnScroll()', context)
  };
}

test('scanning preceding offscreen video does not stop current music post', () => {
  const video = post(true, -900), music = post(false, 150);
  const f = fixture([video, music], music); f.scan();
  assert.equal(f.pauses(), 0); assert.equal(f.context.currentActive.wrapper, music.bar);
});

test('preloaded video after current music post cannot stop its audio', () => {
  const music = post(false, 150), video = post(true, 1200);
  const f = fixture([music, video], music); f.scan();
  assert.equal(f.pauses(), 0); assert.equal(f.context.currentActive.wrapper, music.bar);
});

test('repeated DOM/cache scans preserve playback with videos on both sides', () => {
  const music = post(false, 150);
  const f = fixture([post(true, -900), music, post(true, 1200)], music);
  for (let i = 0; i < 20; i++) f.scan();
  assert.equal(f.pauses(), 0); assert.equal(f.context.currentActive.audio.paused, false);
});

test('removing music controls from their own video post stops only that audio', () => {
  const video = post(true, 150); const f = fixture([video], video); f.scan();
  assert.equal(f.pauses(), 1); assert.equal(f.context.currentActive, null); assert.equal(video.removed, 1);
});

test('autoplay still yields music when user scrolls to the centered video', () => {
  const music = post(false, -900), video = post(true, 150);
  const f = fixture([music, video], music); f.autoplay();
  assert.equal(f.pauses(), 1); assert.equal(f.context.currentActive, null);
});

test('video to music transition starts once and survives subsequent scans', () => {
  const music = post(false, 150);
  const f = fixture([post(true, -900), music, post(true, 1200)], null);
  f.autoplay(); f.scan(); f.autoplay(); f.scan();
  assert.equal(f.starts(), 1); assert.equal(f.pauses(), 0); assert.equal(f.context.currentActive.wrapper, music.bar);
});

test('home scan retains music carousel behavior', () => {
  const carousel = post(false, 150); const f = fixture([carousel], carousel); f.scan();
  assert.equal(f.pauses(), 0); assert.equal(carousel.removed, 0);
});
