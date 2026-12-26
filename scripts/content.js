/**
 * IG Web Music Player - Content Script (v2.5.0)
 * 
 * TÍNH NĂNG MỚI NỔI BẬT v2.5.0: THANH TRƯỢT MEDIA TOÀN DIỆN (Media Scrubber Slider):
 * 1. THANH TRƯỢT TUA CHO VIDEO BÀI VIẾT, REELS, MODAL POPUP:
 *    - Bổ sung thanh tiến trình timeline scrubber cho mọi video Instagram PC (Feed, Reels, Post Modal /p/).
 *    - Hỗ trợ click / drag để tua tới bất kỳ giây nào, xem thời gian thực (0:15 / 1:20), xem thanh buffer.
 *    - Tích hợp cụm nút tiện ích: Play/Pause, Tua lùi 5s (-5s), Tua tới 5s (+5s), Tốc độ phát (1x, 1.25x, 1.5x, 2x, 0.75x),
 *      thanh trượt Âm lượng (0 - 100%), Toàn màn hình (Fullscreen) và Tải video nhanh.
 *    - Tự động ẩn thông minh khi không rê chuột sau 2.2s (giữ 1 vạch mỏng thanh lịch ở đáy).
 *    - Hỗ trợ phím tắt khi hover: Space (Play/Pause), Mũi tên Trái/Phải (-5s/+5s), Lên/Xuống (Volume), M (Mute).
 * 2. THANH TRƯỢT TUA CHO STORY DẠNG VIDEO & HIGHLIGHTS (TIN NỔI BẬT):
 *    - Thanh điều khiển kính mờ Glassmorphism nổi tinh tế ở đáy màn hình Story / Highlights.
 *    - Cho phép tua ngược xem lại hoặc tua tới bất kỳ đoạn nào trong Story video & Tin nổi bật Highlights.
 *    - Hỗ trợ cả slide Story / Highlight dạng ảnh có chèn nhạc.
 *    - Nút tua nhanh -5s / +5s, nút tốc độ phát (1x, 1.5x, 2x) và hiển thị thời gian chính xác.
 * 3. THANH TRƯỢT NÂNG CẤP CHO BÀI VIẾT ẢNH CHÈN NHẠC (FEED BAR SCRUBBER):
 *    - Biến thanh tiến trình tĩnh dưới ảnh thành thanh trượt tương tác cao cấp (drag & click to seek).
 *    - Núm trượt tròn phát sáng khi hover, hiển thị tooltip thời gian khi rê chuột, đồng bộ thời gian chạy mượt mà.
 */

(async function () {
  'use strict';
  await IGT_I18N.ready;

  const tracksByCode = new Map();
  const noAudioSet = new Set();
  const inspectQueue = new Set();
  const activeInspections = new Set();

  let currentActive = null;

  // Trạng thái âm thanh của phiên lướt web (Ghi nhớ nếu người dùng đã bật tiếng)
  // Không khôi phục trạng thái bật tiếng qua lần tải trang: Chrome cần tương tác người dùng mới cho phép phát có tiếng.
  let isSoundSessionActive = false;
  let hasSoundSessionChoice = false;

  // Cache các icon option ngay từ đầu để tránh lỗi 'Extension context invalidated' khi tiện ích được reload trong Chrome
  const CACHED_PROFILE_ICONS = {
    all: '',
    archive: '',
    story: '',
    highlight: '',
    video: '',
    photos: ''
  };
  try {
    if (typeof chrome !== 'undefined' && chrome.runtime?.getURL) {
      CACHED_PROFILE_ICONS.all = chrome.runtime.getURL('icons/opt_all.png');
      CACHED_PROFILE_ICONS.archive = chrome.runtime.getURL('icons/opt_archive.png');
      CACHED_PROFILE_ICONS.story = chrome.runtime.getURL('icons/opt_story.png');
      CACHED_PROFILE_ICONS.highlight = chrome.runtime.getURL('icons/opt_highlight.png');
      CACHED_PROFILE_ICONS.video = chrome.runtime.getURL('icons/opt_video.png');
      CACHED_PROFILE_ICONS.photos = chrome.runtime.getURL('icons/opt_photos.png');
    }
  } catch (_) { }

  const config = {
    autoplay: true,
    autoUnmute: true,
    volume: 0.8,
    loop: true,
    showBadge: true
  };

  const settingsReady = new Promise(resolve => {
    if (!chrome?.storage?.sync) return resolve();
    chrome.storage.sync.get(['autoplay', 'autoUnmute', 'volume', 'loop', 'showBadge'], (items) => {
      if (items.autoplay !== undefined) config.autoplay = items.autoplay;
      if (items.autoUnmute !== undefined) config.autoUnmute = items.autoUnmute;
      if (items.volume !== undefined) config.volume = items.volume;
      if (items.loop !== undefined) config.loop = items.loop;
      if (items.showBadge !== undefined) config.showBadge = items.showBadge;
      resolve();
    });

    chrome.storage.onChanged.addListener((changes) => {
      if (changes.autoplay) config.autoplay = changes.autoplay.newValue;
      if (changes.autoUnmute) config.autoUnmute = changes.autoUnmute.newValue;
      if (changes.volume) {
        config.volume = changes.volume.newValue;
        if (currentActive?.audio) currentActive.audio.volume = config.volume;
      }
      if (changes.loop) {
        config.loop = changes.loop.newValue;
        if (currentActive?.audio) currentActive.audio.loop = config.loop;
      }
    });
  });

  // --- 1. ĐỌC CACHE TỪ DOM VÀ LẮNG NGHE SỰ KIỆN TỪ INJECTED SCRIPT ---
  let lastTrackCache = '';
  function readInitialCache() {
    const cacheEl = document.getElementById('__ig_music_cache__');
    const serialized = cacheEl?.textContent;
    if (serialized && serialized !== lastTrackCache) {
      try {
        const list = JSON.parse(serialized);
        lastTrackCache = serialized;
        if (Array.isArray(list)) {
          list.forEach(saveTrackLocally);
        }
      } catch (_) { }
    }
  }

  function saveTrackLocally(track) {
    if (!track) return;
    if (track.code) tracksByCode.set(track.code, track);

    const pageShortcode = getPageShortcode();
    if (pageShortcode && !track.code) {
      track.code = pageShortcode;
      tracksByCode.set(pageShortcode, track);
    }
  }

  window.addEventListener('__IG_AUDIO_FOUND__', (event) => {
    const track = event.detail;
    saveTrackLocally(track);
    if (track?.code) {
      activeInspections.delete(track.code);
      inspectQueue.delete(track.code);
      updateFeedBarForPost(track.code, track, 'ready');
    }
    processInspectQueue();
    schedulePlayerScan();
  });

  window.addEventListener('__IG_AUDIO_NOT_FOUND__', (event) => {
    const { shortcode } = event.detail || {};
    if (shortcode) {
      noAudioSet.add(shortcode);
      activeInspections.delete(shortcode);
      inspectQueue.delete(shortcode);
      updateFeedBarForPost(shortcode, null, 'no-music');
    }
    processInspectQueue();
  });

  // --- 2. ICONS SVG ---
  const SVG_SPEAKER_ON = `
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>
      <path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path>
    </svg>`;

  const SVG_SPEAKER_MUTED = `
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
      <line x1="23" y1="9" x2="17" y2="15"></line>
      <line x1="17" y1="9" x2="23" y2="15"></line>
    </svg>`;

  const SVG_MUSIC_NOTE = `
    <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z"/>
    </svg>`;

  const SVG_DOWNLOAD = `
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
      <polyline points="7 10 12 15 17 10"></polyline>
      <line x1="12" y1="15" x2="12" y2="3"></line>
    </svg>`;

  const SVG_CHECKMARK = `
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#22c55e" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
      <polyline points="20 6 9 17 4 12"></polyline>
    </svg>`;

  const SVG_SPINNER = `
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-dasharray="32" stroke-dashoffset="10" style="animation: ig-feed-spin 0.8s linear infinite;">
      <circle cx="12" cy="12" r="10"></circle>
    </svg>
    <style>@keyframes ig-feed-spin { 100% { transform: rotate(360deg); } }</style>`;

  const SVG_PLAY = `
    <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
      <polygon points="6 3 20 12 6 21 6 3"></polygon>
    </svg>`;

  const SVG_PAUSE = `
    <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
      <rect x="6" y="4" width="4" height="16" rx="1"></rect>
      <rect x="14" y="4" width="4" height="16" rx="1"></rect>
    </svg>`;

  const SVG_REWIND_5 = `
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"></path>
      <polyline points="3 3 3 8 8 8"></polyline>
      <text x="12" y="15.5" font-size="8.5" font-weight="bold" fill="currentColor" stroke="none" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif">5</text>
    </svg>`;

  const SVG_FORWARD_5 = `
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"></path>
      <polyline points="21 3 21 8 16 8"></polyline>
      <text x="12" y="15.5" font-size="8.5" font-weight="bold" fill="currentColor" stroke="none" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif">5</text>
    </svg>`;

  const SVG_FULLSCREEN = `
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"></path>
    </svg>`;

  const SVG_FULLSCREEN_EXIT = `
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
      <path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3"></path>
    </svg>`;

  function formatTime(seconds) {
    const s = Math.floor(seconds || 0);
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${m}:${rem < 10 ? '0' : ''}${rem}`;
  }

  // --- 2.1. PURE JS ZIP CREATOR (STORE method, 0% CPU, 100% standard zip) ---
  const crcTable = (() => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) {
        c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      }
      table[i] = c >>> 0;
    }
    return table;
  })();

  function calculateCrc32(bytes) {
    let crc = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) {
      crc = (crc >>> 8) ^ crcTable[(crc ^ bytes[i]) & 0xFF];
    }
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  // Tính toán CRC32 dạng Stream theo từng chunk 64KB (Bộ nhớ RAM tiêu hao tối đa chỉ 64KB, Zero RAM Leak)
  async function calculateBlobCrc32(blob) {
    const reader = blob.stream().getReader();
    let crc = 0xFFFFFFFF;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      for (let i = 0; i < value.length; i++) {
        crc = (crc >>> 8) ^ crcTable[(crc ^ value[i]) & 0xFF];
      }
    }
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  // Đóng gói file ZIP từ các Blob trực tiếp (W3C Zero-Copy: Blob được lưu trên Disk Cache của trình duyệt, không copy vào V8 JS Heap, tiêu thụ < 50MB RAM kể cả với 100+ file video)
  function createZipBlobFromBlobs(fileRecords) {
    let offset = 0;
    const parts = [];

    for (const rec of fileRecords) {
      const localHeader = new Uint8Array(30 + rec.nameBytes.length);
      const view = new DataView(localHeader.buffer);
      view.setUint32(0, 0x04034b50, true);
      view.setUint16(4, 20, true);
      view.setUint16(6, 0x0800, true); // UTF-8 filename flag
      view.setUint16(8, 0, true); // STORE (0% CPU)
      view.setUint16(10, 0, true);
      view.setUint16(12, 0, true);
      view.setUint32(14, rec.crc, true);
      view.setUint32(18, rec.size, true);
      view.setUint32(22, rec.size, true);
      view.setUint16(26, rec.nameBytes.length, true);
      view.setUint16(28, 0, true);
      localHeader.set(rec.nameBytes, 30);

      rec.offset = offset;
      parts.push(localHeader);
      parts.push(rec.blob); // Đưa trực tiếp Blob vào: Zero Heap RAM overhead
      offset += localHeader.length + rec.size;
    }

    const cdOffset = offset;
    for (const rec of fileRecords) {
      const cd = new Uint8Array(46 + rec.nameBytes.length);
      const view = new DataView(cd.buffer);
      view.setUint32(0, 0x02014b50, true);
      view.setUint16(4, 20, true);
      view.setUint16(6, 20, true);
      view.setUint16(8, 0x0800, true);
      view.setUint16(10, 0, true);
      view.setUint16(12, 0, true);
      view.setUint16(14, 0, true);
      view.setUint32(16, rec.crc, true);
      view.setUint32(20, rec.size, true);
      view.setUint32(24, rec.size, true);
      view.setUint16(28, rec.nameBytes.length, true);
      view.setUint16(30, 0, true);
      view.setUint16(32, 0, true);
      view.setUint16(34, 0, true);
      view.setUint16(36, 0, true);
      view.setUint32(38, 0, true);
      view.setUint32(42, rec.offset, true);
      cd.set(rec.nameBytes, 46);
      parts.push(cd);
      offset += cd.length;
    }

    const cdSize = offset - cdOffset;
    const eocd = new Uint8Array(22);
    const eView = new DataView(eocd.buffer);
    eView.setUint32(0, 0x06054b50, true);
    eView.setUint16(4, 0, true);
    eView.setUint16(6, 0, true);
    eView.setUint16(8, fileRecords.length, true);
    eView.setUint16(10, fileRecords.length, true);
    eView.setUint32(12, cdSize, true);
    eView.setUint32(16, cdOffset, true);
    eView.setUint16(20, 0, true);
    parts.push(eocd);

    const zipBlob = new Blob(parts, { type: 'application/zip' });
    return zipBlob;
  }
  window.__IGT_CREATE_ZIP__ = createZipBlob;

  function createZipBlob(files) {
    const fileRecords = [];
    let offset = 0;
    const textEncoder = new TextEncoder();

    for (const file of files) {
      const nameBytes = textEncoder.encode(file.name);
      const dataBytes = file.data instanceof Uint8Array ? file.data : new Uint8Array(file.data);
      const crc = calculateCrc32(dataBytes);
      const size = dataBytes.length;

      const localHeader = new Uint8Array(30 + nameBytes.length);
      const view = new DataView(localHeader.buffer);
      view.setUint32(0, 0x04034b50, true);
      view.setUint16(4, 20, true);
      view.setUint16(6, 0x0800, true);
      view.setUint16(8, 0, true);
      view.setUint16(10, 0, true);
      view.setUint16(12, 0, true);
      view.setUint32(14, crc, true);
      view.setUint32(18, size, true);
      view.setUint32(22, size, true);
      view.setUint16(26, nameBytes.length, true);
      view.setUint16(28, 0, true);
      localHeader.set(nameBytes, 30);

      fileRecords.push({
        nameBytes,
        crc,
        size,
        offset,
        localHeader,
        dataBytes
      });

      offset += localHeader.length + dataBytes.length;
    }

    const cdOffset = offset;
    const cdRecords = [];

    for (const rec of fileRecords) {
      const cd = new Uint8Array(46 + rec.nameBytes.length);
      const view = new DataView(cd.buffer);
      view.setUint32(0, 0x02014b50, true);
      view.setUint16(4, 20, true);
      view.setUint16(6, 20, true);
      view.setUint16(8, 0x0800, true);
      view.setUint16(10, 0, true);
      view.setUint16(12, 0, true);
      view.setUint16(14, 0, true);
      view.setUint32(16, rec.crc, true);
      view.setUint32(20, rec.size, true);
      view.setUint32(24, rec.size, true);
      view.setUint16(28, rec.nameBytes.length, true);
      view.setUint16(30, 0, true);
      view.setUint16(32, 0, true);
      view.setUint16(34, 0, true);
      view.setUint16(36, 0, true);
      view.setUint32(38, 0, true);
      view.setUint32(42, rec.offset, true);
      cd.set(rec.nameBytes, 46);
      cdRecords.push(cd);
      offset += cd.length;
    }

    const cdSize = offset - cdOffset;

    const eocd = new Uint8Array(22);
    const eocdView = new DataView(eocd.buffer);
    eocdView.setUint32(0, 0x06054b50, true);
    eocdView.setUint16(4, 0, true);
    eocdView.setUint16(6, 0, true);
    eocdView.setUint16(8, files.length, true);
    eocdView.setUint16(10, files.length, true);
    eocdView.setUint32(12, cdSize, true);
    eocdView.setUint32(16, cdOffset, true);
    eocdView.setUint16(20, 0, true);

    const parts = [];
    for (const rec of fileRecords) {
      parts.push(rec.localHeader, rec.dataBytes);
    }
    for (const cd of cdRecords) {
      parts.push(cd);
    }
    parts.push(eocd);

    const zipBlob = new Blob(parts, { type: 'application/zip' });
    return zipBlob;
  }
  window.__IGT_CREATE_ZIP__ = createZipBlob;

  // --- 2.2. DOWNLOAD HELPERS ---
  // Kiểm tra cấu trúc MP4 để phân biệt chính xác 100% giữa Video thật (>= 24 FPS) và Ảnh kèm nhạc (1 FPS)
  function isMp41FpsPseudoVideo(arrayBuffer) {
    if (!arrayBuffer || arrayBuffer.byteLength < 64) return false;
    try {
      const view = new DataView(arrayBuffer);
      const len = arrayBuffer.byteLength;

      function findBox(start, end, targetType) {
        let p = start;
        while (p < end - 8) {
          const size = view.getUint32(p);
          if (size < 8) break;
          const type = String.fromCharCode(view.getUint8(p + 4), view.getUint8(p + 5), view.getUint8(p + 6), view.getUint8(p + 7));
          const boxEnd = size === 1 ? p + Number(view.getBigUint64(p + 8)) : p + size;
          if (type === targetType) {
            return {
              pos: p,
              size,
              end: Math.min(boxEnd, end),
              dataPos: size === 1 ? p + 16 : p + 8
            };
          }
          if (boxEnd <= p || boxEnd > end) break;
          p = boxEnd;
        }
        return null;
      }

      const moov = findBox(0, len, 'moov');
      if (!moov) return false;

      let p = moov.dataPos;
      while (p < moov.end - 8) {
        const trak = findBox(p, moov.end, 'trak');
        if (!trak) break;
        p = trak.end;

        const mdia = findBox(trak.dataPos, trak.end, 'mdia');
        if (!mdia) continue;

        const hdlr = findBox(mdia.dataPos, mdia.end, 'hdlr');
        if (hdlr) {
          const handler = String.fromCharCode(view.getUint8(hdlr.dataPos + 8), view.getUint8(hdlr.dataPos + 9), view.getUint8(hdlr.dataPos + 10), view.getUint8(hdlr.dataPos + 11));
          if (handler !== 'vide') continue;
        }

        const mdhd = findBox(mdia.dataPos, mdia.end, 'mdhd');
        let durationSec = 0;
        if (mdhd) {
          const ver = view.getUint8(mdhd.dataPos);
          const timescale = ver === 0 ? view.getUint32(mdhd.dataPos + 12) : view.getUint32(mdhd.dataPos + 20);
          const duration = ver === 0 ? view.getUint32(mdhd.dataPos + 16) : Number(view.getBigUint64(mdhd.dataPos + 24));
          if (timescale > 0) durationSec = duration / timescale;
        }

        const minf = findBox(mdia.dataPos, mdia.end, 'minf');
        if (!minf) continue;
        const stbl = findBox(minf.dataPos, minf.end, 'stbl');
        if (!stbl) continue;
        const stsz = findBox(stbl.dataPos, stbl.end, 'stsz');
        if (!stsz) continue;

        const sampleCount = view.getUint32(stsz.dataPos + 8);
        const fps = durationSec > 0 ? sampleCount / durationSec : 0;
        // Instagram tạo video wrapper 1 FPS cho ảnh kèm nhạc (1 sample/giây). Video thật luôn >= 24 FPS.
        return (fps > 0 && fps < 3) || (sampleCount > 0 && sampleCount <= 25 && durationSec >= 5);
      }
    } catch (_) { }
    return false;
  }

  // Tải chuẩn xác 1 trong 3 loại Story:
  // 1. Ảnh không kèm nhạc -> Tải file ảnh .jpg
  // 2. Ảnh kèm nhạc -> Nhận diện video 1-fps và tự động tải file ảnh .jpg gốc sắc nét nhất (tránh lỗi đen màn hình trên PC)
  // 3. Video -> Tải file video .mp4 chất lượng cao nhất (chuyển động + âm thanh)
  async function downloadStoryMedia({ videoUrl, imageUrl, username, timestamp }) {
    // A. Nếu có videoUrl: Tải dữ liệu video về để phân định thực tế
    if (videoUrl && !isDashAudioUrl(videoUrl)) {
      try {
        const res = await fetch(videoUrl, { credentials: 'omit' });
        if (res.ok) {
          const buffer = await res.arrayBuffer();
          const is1FpsPseudo = isMp41FpsPseudoVideo(buffer);

          if (is1FpsPseudo) {
            // ĐÂY LÀ "ẢNH KÈM NHẠC":
            // Video 1-fps này bị đen màn hình trên PC, do đó tải file ảnh .jpg gốc nét nhất:
            const bestImgUrl = imageUrl || getBestImageUrl(getActiveStoryImage());
            if (bestImgUrl) {
              const filename = `instagram_story_${username}_${timestamp}.jpg`;
              return await downloadUrlAsBlob(bestImgUrl, filename);
            }
          }

          // NẾU KHÔNG PHẢI 1-FPS PSEUDO VIDEO -> ĐÂY LÀ "VIDEO THẬT" 100%!
          // Tải file .mp4 chất lượng gốc:
          const blob = new Blob([buffer], { type: 'video/mp4' });
          const blobUrl = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = blobUrl;
          a.download = `instagram_story_${username}_${timestamp}.mp4`;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          setTimeout(() => URL.revokeObjectURL(blobUrl), 20000);
          return true;
        }
      } catch (err) {
        console.warn('[IG Story Downloader] Failed fetching video buffer:', err);
      }
    }

    // B. Nếu không có videoUrl hoặc fetch video lỗi:
    // Chắc chắn là "ẢNH KHÔNG KÈM NHẠC" hoặc Ảnh trong DOM -> Tải .jpg
    const bestImgUrl = imageUrl || getBestImageUrl(getActiveStoryImage());
    if (bestImgUrl) {
      const filename = `instagram_story_${username}_${timestamp}.jpg`;
      return await downloadUrlAsBlob(bestImgUrl, filename);
    }

    return false;
  }

  async function downloadUrlAsBlob(url, filename) {
    if (!url) return false;

    // 1. ƯU TIÊN 1: Tải qua Background Service Worker (chrome.downloads API)
    // Tải gốc thông qua browser download manager, bỏ qua CORS, tránh cấp phát dung lượng Blob vào RAM
    try {
      const bgSuccess = await new Promise((resolve) => {
        if (!chrome?.runtime?.sendMessage) return resolve(false);
        chrome.runtime.sendMessage({
          action: 'download_file',
          url: url,
          filename: filename
        }, (res) => {
          if (chrome.runtime.lastError || !res?.success) {
            resolve(false);
          } else {
            resolve(true);
          }
        });
      });
      if (bgSuccess) return true;
    } catch (_) {}

    // 2. DỰ PHÒNG: Tải qua Blob trực tiếp (có kiểm tra content-type và kích thước)
    try {
      const res = await fetch(url, { credentials: 'omit' });
      if (!res.ok) throw new Error('Fetch status ' + res.status);
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      // TUYỆT ĐỐI KHÔNG TẢI TRANG LỖI HTML (tránh lưu file 403 HTML gây hỏng video)
      if (ct.includes('text/html') || ct.includes('application/json')) {
        throw new Error('Invalid content-type (error page): ' + ct);
      }
      const blob = await res.blob();
      if (blob.size < 50000) {
        throw new Error((IGT_I18N.t("VI_0288") + " ") + blob.size);
      }
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 20000);
      return true;
    } catch (err) {
      console.warn('[IG Downloader] Direct download failed:', err);
      return false;
    }
  }

  function requestPostMedia(shortcode) {
    return new Promise((resolve) => {
      let done = false;
      const onFound = (e) => {
        if (e.detail?.shortcode === shortcode) {
          cleanup();
          resolve(e.detail.items || []);
        }
      };
      const onNotFound = (e) => {
        if (e.detail?.shortcode === shortcode) {
          cleanup();
          resolve([]);
        }
      };
      const timer = setTimeout(() => {
        cleanup();
        resolve([]);
      }, 2500);

      function cleanup() {
        if (done) return;
        done = true;
        clearTimeout(timer);
        window.removeEventListener('__IG_POST_MEDIA_FOUND__', onFound);
        window.removeEventListener('__IG_POST_MEDIA_NOT_FOUND__', onNotFound);
      }

      window.addEventListener('__IG_POST_MEDIA_FOUND__', onFound);
      window.addEventListener('__IG_POST_MEDIA_NOT_FOUND__', onNotFound);

      window.dispatchEvent(new CustomEvent('__IG_REQUEST_POST_MEDIA__', {
        detail: { shortcode }
      }));
    });
  }

  function requestActiveVideoMedia(shortcode, slideIndex = -1) {
    return new Promise((resolve) => {
      let done = false;
      const onResult = (e) => {
        cleanup();
        resolve(e.detail || null);
      };
      const timer = setTimeout(() => {
        cleanup();
        resolve(null);
      }, 2500);

      function cleanup() {
        if (done) return;
        done = true;
        clearTimeout(timer);
        window.removeEventListener('__IG_ACTIVE_VIDEO_URL_RESULT__', onResult);
      }

      window.addEventListener('__IG_ACTIVE_VIDEO_URL_RESULT__', onResult);
      window.dispatchEvent(new CustomEvent('__IG_REQUEST_ACTIVE_VIDEO_URL__', {
        detail: { 
          shortcode: shortcode || null,
          slideIndex: (typeof slideIndex === 'number' && !isNaN(slideIndex)) ? slideIndex : -1
        }
      }));
    });
  }

  function getCurrentSlideIndex(video, postContainer) {
    // 1. Ưu tiên 1: Lấy trực tiếp từ query param trên URL (?img_index=10)
    try {
      const searchParams = new URLSearchParams(window.location.search);
      const imgIndexVal = searchParams.get('img_index');
      if (imgIndexVal) {
        const idx = parseInt(imgIndexVal, 10);
        if (!isNaN(idx) && idx >= 1) {
          return idx - 1; // đổi 1-based thành 0-based index
        }
      }
    } catch (_) {}

    // 2. Ưu tiên 2: Tìm vị trí của slide li chứa video trong carousel ul > li
    if (video) {
      try {
        const slideLi = video.closest('ul li, li');
        if (slideLi && slideLi.parentElement) {
          const allSlides = Array.from(slideLi.parentElement.children);
          const liIdx = allSlides.indexOf(slideLi);
          if (liIdx !== -1 && allSlides.length > 1) {
            return liIdx;
          }
        }
      } catch (_) {}
    }

    // 3. Ưu tiên 3: Quét các chấm chỉ thị trang (Carousel Dots: div[role="tablist"])
    const post = postContainer || video?.closest('article, div[role="dialog"]');
    if (post) {
      try {
        const tablist = post.querySelector('div[role="tablist"]');
        if (tablist) {
          const tabs = Array.from(tablist.querySelectorAll('[role="tab"], div > div, div'));
          for (let i = 0; i < tabs.length; i++) {
            const tab = tabs[i];
            if (tab.getAttribute('aria-selected') === 'true' || 
                tab.getAttribute('tabindex') === '0' ||
                tab.classList.contains('active') ||
                window.getComputedStyle(tab).opacity === '1') {
              return i;
            }
          }
        }
      } catch (_) {}
    }

    return -1;
  }

  function getSlideVideoSource(video) {
    let source;
    const receive = event => { source = event.detail; };
    video.addEventListener('__IG_SLIDE_VIDEO__', receive);
    video.dispatchEvent(new CustomEvent('__IG_REQUEST_SLIDE_VIDEO__', { bubbles: true }));
    video.removeEventListener('__IG_SLIDE_VIDEO__', receive);
    for (const url of [source?.url, video.currentSrc, video.src, video.querySelector('source')?.src]) {
      if (typeof url !== 'string' || !/^https?:\/\//i.test(url) || isDashAudioUrl(url) ||
          /[?&]byte(start|end)=/i.test(url) || !/\.mp4(?:[?#]|$)|\/v\/t50\.|\/o1\/v\//i.test(url)) continue;
      return { url, mediaId: source?.mediaId };
    }
    return source?.mediaId ? { mediaId: source.mediaId } : null;
  }

  // Chụp trạng thái ngay khi bấm tải, trước khi chờ danh sách media trả về.
  function snapshotPostSlide(post, shortcode) {
    const pageIndex = shortcode && getPageShortcode() === shortcode
      ? Number(new URLSearchParams(location.search).get('img_index')) - 1 : -1;
    const tabs = Array.from(post?.querySelectorAll('[role="tablist"] [role="tab"]') || []);
    const tabIndex = tabs.findIndex(tab => tab.matches('[aria-selected="true"], [aria-current="true"]'));
    const slides = new Map();
    let active = null;
    let largest = 0;
    for (const el of post?.querySelectorAll('img, video') || []) {
      if (el.closest('header, aside, .ig-music-feed-bar')) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 160 || rect.height <= 160) continue;
      const video = el.tagName === 'VIDEO';
      const li = el.closest('li');
      const src = el.currentSrc || el.src;
      const best = el.srcset?.split(',').map(s => s.trim().split(/\s+/))
        .sort((a, b) => parseFloat(b[1]) - parseFloat(a[1]))[0]?.[0];
      const item = { type: video ? 'video' : 'image', url: best || src, src, poster: el.poster, li, el };
      const key = li || src || el;
      if (!slides.has(key) || video) slides.set(key, item);
      if (el.closest('[aria-hidden="true"]') || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;

      // Các slide đã nạp sẵn có thể ở ngoài vùng cắt nhưng vẫn có kích thước đầy đủ.
      let left = Math.max(0, rect.left), right = Math.min(innerWidth, rect.right);
      for (let p = el.parentElement; p && right > left; p = p.parentElement) {
        if (p === post || getComputedStyle(p).overflowX !== 'visible') {
          const box = p.getBoundingClientRect();
          left = Math.max(left, box.left);
          right = Math.min(right, box.right);
        }
        if (p === post) break;
      }
      const area = Math.max(0, right - left) * rect.height;
      const sameSlide = li && active?.li === li;
      if (sameSlide && active.type === 'video' && !video) continue;
      if (area > largest || (area && video && (area === largest || sameSlide))) {
        active = item;
        largest = area;
      }
    }
    const li = active?.li;
    if (active?.type === 'video') {
      const source = getSlideVideoSource(active.el);
      active.url = source?.url;
      active.mediaId = source?.mediaId;
      const preview = li?.querySelector('img');
      active.preview = preview?.currentSrc || preview?.src;
    }
    const position = Number(li?.getAttribute('aria-posinset')) - 1;
    const index = Number.isInteger(pageIndex) && pageIndex >= 0 ? pageIndex : tabIndex >= 0 ? tabIndex : position;
    const siblings = li ? Array.from(li.parentElement.children).filter(node => node.tagName === 'LI') : [];
    const files = Array.from(slides.values()).filter(item => item.url && !item.url.startsWith('blob:'));
    // Instagram có thể chỉ giữ 2–3 slide trong DOM. Đo vị trí trên cả dải thay vì đếm các li còn lại.
    let railIndex = -1, railCount = 0;
    if (li) {
      const rail = li.parentElement.getBoundingClientRect();
      const cell = li.getBoundingClientRect();
      const offset = (cell.left - rail.left) / cell.width;
      if (Number.isFinite(offset) && offset >= 0 && Math.abs(offset - Math.round(offset)) < 0.05) {
        railIndex = Math.round(offset);
        railCount = Math.round(rail.width / cell.width);
      }
    }
    return { index, active, files, count: siblings.length, offset: siblings.indexOf(li), railIndex, railCount };
  }

  function findCurrentPostItem(snapshot, items) {
    const { active, index, files, count, offset } = snapshot;
    if (items === files) return items.indexOf(active);
    const atSlide = n => items.findIndex((item, i) => (item.slideIndex ?? i) === n);
    if (index >= 0 && active?.type !== 'video') return atSlide(index);
    if (!active) return -1;

    // Trên feed, Instagram thường giữ lại vài slide quanh vị trí hiện tại.
    // Đối chiếu tên tệp CDN thay vì dùng thứ tự của nhóm slide đó.
    const filename = url => url?.split('?')[0].split('/').pop();
    const mediaId = value => String(value).split('_')[0];
    const names = new Set([active.src, active.url, active.poster, active.preview].map(filename).filter(Boolean));
    const matches = items.filter(item => (active.type !== 'video' || item.type === 'video') &&
      ((active.mediaId && mediaId(active.mediaId) === mediaId(item.mediaId)) ||
       names.has(filename(item.url)) || names.has(filename(item.poster))));
    if (matches.length === 1) return items.indexOf(matches[0]);
    if (index >= 0 && items[atSlide(index)]?.type === active.type) return atSlide(index);
    if (active.type === 'video' && active.url) return -1;
    if (count === items.length && offset >= 0 && items[atSlide(offset)]?.type === active.type) return atSlide(offset);
    if (active.type === 'video' && (snapshot.railIndex >= count || snapshot.railCount === items.length) &&
        items[atSlide(snapshot.railIndex)]?.type === 'video') {
      return atSlide(snapshot.railIndex);
    }
    const sameType = items.filter(item => item.type === active.type);
    return sameType.length === 1 ? items.indexOf(sameType[0]) : -1;
  }

  // --- TẢI FILE NÉN .ZIP ---
  async function executeZipDownload(shortcode, items, downloadBtn) {
    if (downloadBtn._isDownloading) return;
    downloadBtn._isDownloading = true;

    const originalHtml = downloadBtn.innerHTML;
    downloadBtn.innerHTML = SVG_SPINNER;
    downloadBtn.classList.add('downloading');

    try {
      const filesToZip = [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const isVideo = item.type === 'video' || item.url.includes('.mp4');
        const ext = isVideo ? 'mp4' : 'jpg';
        const filename = `instagram_${shortcode || 'post'}_${i + 1}.${ext}`;

        try {
          const res = await fetch(item.url, { credentials: 'omit' });
          if (res.ok) {
            const arrayBuf = await res.arrayBuffer();
            filesToZip.push({ name: filename, data: new Uint8Array(arrayBuf) });
          }
        } catch (_) { }
      }

      if (filesToZip.length > 0) {
        const zipBlob = createZipBlob(filesToZip);
        const blobUrl = URL.createObjectURL(zipBlob);
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = `instagram_${shortcode || 'post'}.zip`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(blobUrl), 25000);

        downloadBtn.innerHTML = SVG_CHECKMARK;
        downloadBtn.classList.remove('downloading');
        downloadBtn.classList.add('success');
        setTimeout(() => {
          downloadBtn.innerHTML = originalHtml;
          downloadBtn.classList.remove('success');
          downloadBtn._isDownloading = false;
        }, 2200);
      } else {
        downloadBtn.innerHTML = originalHtml;
        downloadBtn._isDownloading = false;
        downloadBtn.classList.remove('downloading');
      }
    } catch (err) {
      console.error('[IG ZIP Download] Error:', err);
      downloadBtn.innerHTML = originalHtml;
      downloadBtn._isDownloading = false;
      downloadBtn.classList.remove('downloading');
    }
  }

  // --- TẢI TỪNG FILE RIÊNG LẺ ---
  async function executeIndividualDownload(shortcode, items, downloadBtn, slideNumber = null) {
    if (downloadBtn._isDownloading) return;
    downloadBtn._isDownloading = true;

    const originalHtml = downloadBtn.innerHTML;
    downloadBtn.innerHTML = SVG_SPINNER;
    downloadBtn.classList.add('downloading');

    try {
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const isVideo = item.type === 'video' || item.url.includes('.mp4');
        const ext = isVideo ? 'mp4' : 'jpg';
        const filename = items.length === 1
          ? `instagram_${shortcode || 'post'}${slideNumber ? '_' + slideNumber : ''}.${ext}`
          : `instagram_${shortcode || 'post'}_${i + 1}.${ext}`;

        await downloadUrlAsBlob(item.url, filename);
        if (i < items.length - 1) {
          await new Promise(r => setTimeout(r, 350));
        }
      }

      downloadBtn.innerHTML = SVG_CHECKMARK;
      downloadBtn.classList.remove('downloading');
      downloadBtn.classList.add('success');

      setTimeout(() => {
        downloadBtn.innerHTML = originalHtml;
        downloadBtn.classList.remove('success');
        downloadBtn._isDownloading = false;
      }, 2200);
    } catch (err) {
      console.error('[IG Individual Download] Error:', err);
      downloadBtn.innerHTML = originalHtml;
      downloadBtn._isDownloading = false;
      downloadBtn.classList.remove('downloading');
    }
  }

  function showDownloadChoiceDialog({ shortcode, items, downloadBtn, currentIndex, activeVideo }) {
    document.querySelectorAll('.ig-download-dialog-overlay').forEach(el => el.remove());

    const overlay = document.createElement('div');
    overlay.className = 'ig-download-dialog-overlay';

    const zipIconUrl = chrome.runtime.getURL('icons/zip.png');
    const current = items[currentIndex] || activeVideo;
    const slideNumber = currentIndex < 0 ? null : (current?.slideIndex ?? currentIndex) + 1;
    const total = Math.max(items.length, (items.at(-1)?.slideIndex ?? -1) + 1);
    const description = current && !slideNumber ? IGT_I18N.html('onlyCurrentVideo') : current
      ? IGT_I18N.html(current.type === 'video' ? 'currentVideo' : 'currentPhoto', slideNumber, total)
      : IGT_I18N.html('currentUnknown');

    overlay.innerHTML = `
      <div class="ig-download-dialog" role="dialog" aria-modal="true">
        <div class="ig-download-dialog-header">
          <span class="ig-dl-title">${IGT_I18N.html("VI_0289", items.length)}</span>
          <button class="ig-dl-close-btn" type="button" title="${IGT_I18N.html("VI_0052")}">&times;</button>
        </div>
        <div class="ig-download-dialog-actions">
          <button class="ig-dl-choice-btn btn-current" type="button" ${current ? '' : 'disabled'}>
            ${SVG_DOWNLOAD}
            <div class="ig-choice-info">
              <strong>${IGT_I18N.html('downloadCurrent')}</strong>
              <small>${description}</small>
            </div>
          </button>
          <div class="ig-dl-all-heading">${IGT_I18N.html("VI_0290", items.length)}</div>
          <button class="ig-dl-choice-btn btn-zip" type="button">
            <img src="${zipIconUrl}" class="ig-choice-zip-icon" alt="ZIP">
            <div class="ig-choice-info">
              <strong>${IGT_I18N.html("VI_0291")}</strong>
              <small>${IGT_I18N.html("VI_0292")}</small>
            </div>
          </button>
          <button class="ig-dl-choice-btn btn-individual" type="button">
            <svg class="ig-choice-files-icon" width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#60a5fa" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
            </svg>
            <div class="ig-choice-info">
              <strong>${IGT_I18N.html("VI_0293")}</strong>
              <small>${IGT_I18N.html("VI_0294")}</small>
            </div>
          </button>
        </div>
      </div>
    `;

    const close = () => overlay.remove();

    overlay.querySelector('.ig-dl-close-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      close();
    });

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) close();
    });

    overlay.querySelector('.btn-current').addEventListener('click', (e) => {
      e.stopPropagation();
      if (!current) return;
      close();
      executeIndividualDownload(shortcode, [current], downloadBtn, slideNumber);
    });

    overlay.querySelector('.btn-zip').addEventListener('click', (e) => {
      e.stopPropagation();
      close();
      executeZipDownload(shortcode, items, downloadBtn);
    });

    overlay.querySelector('.btn-individual').addEventListener('click', (e) => {
      e.stopPropagation();
      close();
      executeIndividualDownload(shortcode, items, downloadBtn);
    });

    document.body.appendChild(overlay);
  }

  // --- HÀM TẢI BÀI VIẾT TỔNG HỢP ---
  async function downloadAllPostMedia(shortcode, postContainer, downloadBtn) {
    if (downloadBtn._isDownloading) return;
    downloadBtn._isDownloading = true;

    const originalHtml = downloadBtn.innerHTML;
    downloadBtn.innerHTML = SVG_SPINNER;
    downloadBtn.classList.add('downloading');

    try {
      const snapshot = snapshotPostSlide(postContainer, shortcode);
      let items = [];
      if (shortcode) {
        items = await requestPostMedia(shortcode);
      }

      if (!items || items.length === 0) {
        items = snapshot.files;
      }
      const activeVideo = snapshot.active?.type === 'video' && snapshot.active.url ? snapshot.active : null;
      const currentIndex = findCurrentPostItem(snapshot, items);

      downloadBtn.innerHTML = originalHtml;
      downloadBtn.classList.remove('downloading');
      downloadBtn._isDownloading = false;

      if (!items || items.length === 0) {
        console.warn('[IG Downloader] No media found for post:', shortcode);
        return;
      }

      if (items.length === 1 && snapshot.active?.type === 'video' && currentIndex < 0) {
        if (activeVideo) await executeIndividualDownload(shortcode, [activeVideo], downloadBtn);
        else showDownloadChoiceDialog({ shortcode, items, downloadBtn, currentIndex, activeVideo });
      } else if (items.length === 1) {
        // Chỉ có 1 file ảnh hoặc 1 video: Tải trực tiếp không cần hỏi
        await executeIndividualDownload(shortcode, items, downloadBtn);
      } else {
        showDownloadChoiceDialog({ shortcode, items, downloadBtn, currentIndex, activeVideo });
      }

    } catch (err) {
      console.error('[IG Downloader] Error:', err);
      downloadBtn._isDownloading = false;
      downloadBtn.innerHTML = originalHtml;
      downloadBtn.classList.remove('downloading');
    }
  }

  // --- 3. DỪNG NHẠC VÀ DỌN DẸP TRIỆT ĐỂ ---
  function pauseCurrentAudio() {
    if (currentActive) {
      try {
        currentActive.audio.pause();
        currentActive.audio.currentTime = 0;
      } catch (_) { }
      if (currentActive.updatePausedUI) {
        currentActive.updatePausedUI();
      }
      currentActive = null;
    }
  }

  function getActivePostDialog() {
    const dialogs = document.querySelectorAll('div[role="dialog"]');
    for (const d of dialogs) {
      if (d.getAttribute('aria-hidden') === 'true') continue;
      const rect = d.getBoundingClientRect();
      if (rect.width <= 150 || rect.height <= 150) continue;
      const style = window.getComputedStyle(d);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;

      if (d.querySelector('article, video') || d.querySelector('button[aria-label*="Next"], button[aria-label*="Tiếp"]') || d.querySelector('img[src*="instagram"], img[src*="fbcdn"]')) {
        return d;
      }
    }
    return null;
  }

  function isPostViewingContext() {
    const path = window.location.pathname;
    // Bỏ hoàn toàn tính năng phát nhạc ở tab Reels (/reels/ và /reel/) để tối ưu băng thông
    if (path.includes('/reels') || path.includes('/reel')) return false;
    if (path === '/') return true;
    if (path.includes('/p/')) return true;
    if (getActivePostDialog()) {
      if (path.includes('/reels') || path.includes('/reel')) return false;
      return true;
    }
    return false;
  }

  function isSingleVideoPost(postElement) {
    if (!postElement) return false;
    const video = postElement.querySelector('video');
    if (!video) return false;

    // 1. Nếu có tham số carousel ?img_index trên URL -> đây là Carousel
    if (window.location.search.includes('img_index=')) {
      return false;
    }

    // 2. Nếu có vùng chỉ thị trang dots (div[role="tablist"] chỉ có duy nhất ở Carousel)
    if (postElement.querySelector('div[role="tablist"], .coreSpriteMediaNavigationDot, ._acnb')) {
      return false;
    }

    // 3. Nếu có nút Next / Back / Previous điều hướng carousel
    const hasCarouselNav = Boolean(
      postElement.querySelector(
        'button[aria-label*="Next"], button[aria-label*="Previous"], button[aria-label*="Go back"], button[aria-label*="Tiếp"], button[aria-label*="Quay lại"], button[aria-label*="Sau"], button[aria-label*="Trước"], button._afxw'
      )
    );
    if (hasCarouselNav) return false;

    // 4. Nếu có container slide carousel
    const carouselSlides = postElement.querySelectorAll('div[role="region"] ul > li, ul[style*="transform"] > li');
    if (carouselSlides.length > 1) return false;

    return true;
  }

  // Kiểm tra bài nhạc đang phát có khớp với bài viết đang hiển thị trên màn hình hay không
  function verifyActiveAudioMatchesCurrentView() {
    if (!currentActive?.audio || currentActive.audio.paused) return;

    if (document.getElementById('igt-studio-modal')) {
      pauseCurrentAudio();
      return;
    }

    const path = window.location.pathname;
    const isDirectPost = path.includes('/p/');
    const isHome = path === '/';
    const activeDialog = getActivePostDialog();

    if (activeDialog && !activeDialog.contains(currentActive.wrapper)) {
      pauseCurrentAudio();
      return;
    }

    // 1. Nếu không ở Home Feed, không ở trang /p/, và không có Dialog nào mở (ví dụ: đang ở grid profile /reposts/):
    // -> Tắt ngay lập tức, không để nhạc chạy ngầm trên trang profile/reposts
    if (!isHome && !isDirectPost && !activeDialog) {
      pauseCurrentAudio();
      return;
    }

    // 2. Nếu đang xem trong Dialog:
    if (activeDialog) {
      // Chỉ tắt nhạc ngoài khi bài viết này thuần túy là 1 video đơn lẻ (Single Video Post)
      if (isSingleVideoPost(activeDialog)) {
        pauseCurrentAudio();
        return;
      }

      // Nếu shortcode bài viết trong dialog khác với mã bài đang phát -> tắt nhạc bài cũ ngay
      const dialogSc = getShortcodeFromPost(activeDialog) || getPageShortcode();
      if (dialogSc && currentActive.track?.code && dialogSc !== currentActive.track.code) {
        pauseCurrentAudio();
        return;
      }
    } else if (isDirectPost) {
      // 3. Nếu đang xem trang /p/ trực tiếp:
      const pageSc = getPageShortcode();
      if (pageSc && currentActive.track?.code && pageSc !== currentActive.track.code) {
        pauseCurrentAudio();
        return;
      }
      const mainPost = document.querySelector('main article, article');
      if (mainPost && isSingleVideoPost(mainPost)) {
        pauseCurrentAudio();
        return;
      }
    }
  }

  function cleanupIfPostClosed() {
    verifyActiveAudioMatchesCurrentView();

    if (!isPostViewingContext() || window.location.pathname.includes('/reels') || window.location.pathname.includes('/reel')) {
      pauseCurrentAudio();
      document.querySelectorAll('.ig-music-controls-container, .ig-music-feed-bar').forEach(el => el.remove());
      return;
    }

    if (currentActive) {
      if (!currentActive.wrapper?.isConnected || !document.body.contains(currentActive.wrapper)) {
        pauseCurrentAudio();
        return;
      }

      const parentDialog = currentActive.wrapper.closest('div[role="dialog"]');
      if (parentDialog && (parentDialog.getAttribute('aria-hidden') === 'true' || parentDialog.offsetWidth <= 0)) {
        pauseCurrentAudio();
        return;
      }

      if (parentDialog && isSingleVideoPost(parentDialog)) {
        pauseCurrentAudio();
        return;
      }
    }
  }

  // --- 4. HÀNG ĐỢI TRUY VẤN THEO MÀN HÌNH (Viewport Priority) ---
  function queuePostInspection(shortcode) {
    if (!shortcode || tracksByCode.has(shortcode) || noAudioSet.has(shortcode)) return;
    if (window.location.pathname.includes('/reels') || window.location.pathname.includes('/reel')) return;
    if (activeInspections.has(shortcode) || inspectQueue.has(shortcode)) return;

    inspectQueue.add(shortcode);
    processInspectQueue();
  }

  function processInspectQueue() {
    if (activeInspections.size >= 2 || inspectQueue.size === 0) return;

    const iterator = inspectQueue.values();
    const pageCode = getPageShortcode();
    const nextCode = inspectQueue.has(pageCode) ? pageCode : iterator.next().value;
    inspectQueue.delete(nextCode);
    activeInspections.add(nextCode);

    window.dispatchEvent(new CustomEvent('__IG_REQUEST_INSPECT_POST__', {
      detail: { shortcode: nextCode }
    }));
  }

  // --- 5. VỊ TRÍ CHÈN VÀ TỰ ĐỘNG BÙ TRỪ PADDING ---
  function findFeedInsertionPoint(postElement) {
    const section = postElement.querySelector('section');
    if (section && section.parentElement) {
      return { parent: section.parentElement, refNode: section };
    }

    const mediaFrame = findStableMediaFrame(postElement);
    if (mediaFrame && mediaFrame.parentElement) {
      return { parent: mediaFrame.parentElement, refNode: mediaFrame.nextSibling };
    }

    return null;
  }

  function adjustFeedBarWidth(bar, postElement) {
    if (!bar || !postElement) return;

    const isModalOrDirect = Boolean(postElement.closest('div[role="dialog"]') || window.location.pathname.includes('/p/'));
    if (isModalOrDirect) {
      bar.style.width = '100%';
      bar.style.maxWidth = '100%';
      bar.style.marginLeft = '0';
      bar.style.marginRight = '0';
      bar.style.boxSizing = 'border-box';
      return;
    }

    const parent = bar.parentElement;
    if (!parent) return;

    const postWidth = postElement.clientWidth || postElement.getBoundingClientRect().width;
    const parentWidth = parent.clientWidth || parent.getBoundingClientRect().width;

    if (postWidth > 0 && parentWidth > 0) {
      const diff = postWidth - parentWidth;
      if (diff > 0) {
        const half = Math.round(diff / 2);
        bar.style.setProperty('margin-left', `-${half}px`, 'important');
        bar.style.setProperty('margin-right', `-${half}px`, 'important');
        bar.style.setProperty('width', `${postWidth}px`, 'important');
        bar.style.setProperty('max-width', `${postWidth}px`, 'important');
        bar.style.setProperty('box-sizing', 'border-box', 'important');
      }
    }
  }

  // --- 6. TẠO THANH PHÁT NHẠC MẶC ĐỊNH (Áp dụng đồng bộ mọi trang) ---
  function createFeedBarElement(postShortcode) {
    const bar = document.createElement('div');
    bar.className = 'ig-music-feed-bar state-loading';
    bar.setAttribute('data-ig-shortcode', postShortcode);

    bar.innerHTML = `
      <button class="ig-feed-download-btn" type="button" title="${IGT_I18N.html("VI_0295")}">
        ${SVG_DOWNLOAD}
      </button>
      <div class="ig-feed-bar-left">
        <div class="ig-music-icon-box">
          <span class="ig-static-note">${SVG_MUSIC_NOTE}</span>
          <div class="ig-eq-wave">
            <span class="eq-bar bar-1"></span>
            <span class="eq-bar bar-2"></span>
            <span class="eq-bar bar-3"></span>
          </div>
        </div>
        <div class="ig-feed-content-area">
          <div class="ig-feed-loading-text">
            ${SVG_SPINNER} <span>${IGT_I18N.html("VI_0298")}</span>
          </div>
        </div>
      </div>
      <button class="ig-feed-speaker-btn" type="button" title="${IGT_I18N.html("VI_0296")}" disabled>
        ${SVG_SPEAKER_MUTED}
      </button>
      <div class="ig-progress-track" style="display: none;" title="${IGT_I18N.html("VI_0297")}">
        <div class="ig-progress-fill"></div>
        <div class="ig-progress-thumb"></div>
        <div class="ig-progress-tooltip">0:00</div>
      </div>
    `;

    const downloadBtn = bar.querySelector('.ig-feed-download-btn');
    downloadBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const postContainer = bar.closest('article') || bar.closest('div[role="dialog"]') || document.querySelector('main');
      downloadAllPostMedia(postShortcode, postContainer, downloadBtn);
    });

    return bar;
  }

  function updateFeedBarForPost(shortcode, track, state) {
    const bars = document.querySelectorAll(`.ig-music-feed-bar[data-ig-shortcode="${shortcode}"]`);
    bars.forEach(bar => {
      if (bar._hasAudioBinding && (state === 'ready' || state === 'no-music')) return;
      bar.classList.remove('state-loading', 'state-ready', 'state-no-music');
      bar.classList.add(`state-${state}`);

      const contentArea = bar.querySelector('.ig-feed-content-area');
      const speakerBtn = bar.querySelector('.ig-feed-speaker-btn');
      const progressTrack = bar.querySelector('.ig-progress-track');

      const postContainer = bar.closest('article') || bar.closest('div[role="dialog"]') || document.querySelector('main');
      if (postContainer) {
        adjustFeedBarWidth(bar, postContainer);
      }

      if (state === 'ready' && track) {
        const clipDurationSec = (track.clipDurationMs || 30000) / 1000;
        contentArea.innerHTML = `
          <div class="ig-track-info" title="${track.title} - ${track.artist}">
            <span class="ig-track-title">${track.title}</span>
            ${track.artist ? `<span class="ig-track-divider">•</span><span class="ig-track-artist">${track.artist}</span>` : ''}
            <div class="ig-feed-time-wrap">
              <span class="ig-feed-cur-time">0:00</span>
              <span class="ig-feed-time-sep">/</span>
              <span class="ig-clip-duration">${formatTime(clipDurationSec)}</span>
            </div>
          </div>
        `;
        speakerBtn.removeAttribute('disabled');
        progressTrack.style.display = 'block';

        bindAudioToFeedBar(bar, track);

        // NẾU Ở BẢNG TIN HOME & ÂM THANH ĐANG ACTIVE:
        // Tự động phát ngay nếu bài viết này đang nằm trong trung tâm màn hình!
        const isHomeFeed = (window.location.pathname === '/' && !document.querySelector('div[role="dialog"]'));
        if (isHomeFeed && isSoundSessionActive) {
          const rect = bar.getBoundingClientRect();
          if (rect.top > 0 && rect.bottom < window.innerHeight) {
            if (!currentActive && bar._startPlayFn) {
              bar._startPlayFn();
            }
          }
        }

        // Nếu ở Modal Dialog hoặc Trang đơn /p/ và có bật Autoplay:
        const isModalOrDirect = Boolean(bar.closest('div[role="dialog"]') || window.location.pathname.includes('/p/'));
        if (isModalOrDirect) {
          settingsReady.then(() => {
            if (!config.autoplay || !bar.isConnected || currentActive || !bar._audio.paused ||
                (hasSoundSessionChoice && !isSoundSessionActive)) return;
            const pageCode = getPageShortcode();
            if (pageCode && pageCode !== shortcode) return;
            const dialog = getActivePostDialog();
            if (dialog ? dialog.contains(bar) : pageCode === shortcode) speakerBtn.click();
          });
        }
      } else if (state === 'no-music') {
        contentArea.innerHTML = `
          <div class="ig-feed-no-music-text">
            <span>${IGT_I18N.html("VI_0299")}</span>
          </div>
        `;
        speakerBtn.setAttribute('disabled', 'true');
        speakerBtn.innerHTML = SVG_SPEAKER_MUTED;
        progressTrack.style.display = 'none';
      }
    });
  }

  function bindAudioToFeedBar(bar, track) {
    if (bar._hasAudioBinding) return;
    bar._hasAudioBinding = true;

    const speakerBtn = bar.querySelector('.ig-feed-speaker-btn');
    const barLeft = bar.querySelector('.ig-feed-bar-left');
    const progressTrack = bar.querySelector('.ig-progress-track');
    const progressFill = bar.querySelector('.ig-progress-fill');
    const progressThumb = bar.querySelector('.ig-progress-thumb');
    const progressTooltip = bar.querySelector('.ig-progress-tooltip');
    const curTimeEl = bar.querySelector('.ig-feed-cur-time');

    let isDraggingAudio = false;

    const startSec = (track.startTimeMs || 0) / 1000;
    const clipDurationSec = (track.clipDurationMs || 30000) / 1000;
    const endSec = startSec + clipDurationSec;

    const audio = new Audio();
    const warm = !document.hidden && !navigator.connection?.saveData && !(hasSoundSessionChoice && !isSoundSessionActive);
    const direct = getPageShortcode() === track.code || bar.closest('div[role="dialog"]');
    audio.preload = warm ? (direct && config.autoplay ? 'auto' : 'metadata') : 'none';
    audio.src = track.audioUrl;
    audio.volume = config.volume;

    const applyStartTime = () => {
      if (startSec > 0 && Math.abs(audio.currentTime - startSec) > 0.4) {
        try {
          audio.currentTime = startSec;
        } catch (_) { }
      }
    };
    audio.addEventListener('loadedmetadata', applyStartTime);

    const updatePausedUI = () => {
      speakerBtn.innerHTML = SVG_SPEAKER_MUTED;
      speakerBtn.classList.remove('playing');
      bar.classList.remove('playing');
    };

    const updatePlayingUI = () => {
      speakerBtn.innerHTML = SVG_SPEAKER_ON;
      speakerBtn.classList.add('playing');
      bar.classList.add('playing');
    };

    const startPlay = () => {
      if (!isPostViewingContext() || !bar.isConnected || !canPlayPostAudio(bar) || (hasSoundSessionChoice && !isSoundSessionActive)) return;

      pauseCurrentAudio();
      audio.volume = config.volume;
      applyStartTime();

      // KÍCH HOẠT PHÁT NHẠC ĐỒNG BỘ TRONG USER GESTURE
      const playPromise = audio.play();
      if (playPromise !== undefined) {
        playPromise.then(() => {
          if (!isPostViewingContext() || !bar.isConnected || !canPlayPostAudio(bar)) {
            audio.pause();
            return;
          }
          updatePlayingUI();
          currentActive = {
            audio,
            speakerBtn,
            badge: bar,
            wrapper: bar,
            track,
            updatePausedUI
          };
        }).catch((err) => {
          // Bỏ qua cảnh báo nếu là NotAllowedError (Chrome Autoplay Policy) hoặc AbortError (người dùng cuộn nhanh qua bài khác)
          if (err && err.name !== 'NotAllowedError' && err.name !== 'AbortError') {
            console.warn('[IG Music Player] Playback notice:', err.message || err);
          }
          updatePausedUI();
          const unlockAudio = () => {
            document.removeEventListener('click', unlockAudio);
            if (audio.paused && bar.isConnected && canPlayPostAudio(bar) && isPostViewingContext() && (!hasSoundSessionChoice || isSoundSessionActive)) {
              audio.play().then(updatePlayingUI).catch(() => { });
            }
          };
          document.addEventListener('click', unlockAudio, { once: true });
        });
      }
    };

    bar._startPlayFn = startPlay;
    bar._audio = audio;

    const togglePlay = (e) => {
      e?.preventDefault();
      e?.stopPropagation();
      if (currentActive?.audio === audio && !audio.paused) {
        // NGƯỜI DÙNG BẤM TẮT TIẾNG (MUTE): Dừng tự phát các bài sau
        setVideoSoundSessionActive(false);
      } else {
        // NGƯỜI DÙNG BẤM BẬT TIẾNG (ACTIVATE): Kích hoạt tự phát các bài tiếp theo!
        setVideoSoundSessionActive(true);
        startPlay();
      }
    };

    speakerBtn.addEventListener('click', togglePlay);
    barLeft.addEventListener('click', togglePlay);

    // --- THANH TRƯỢT TƯƠNG TÁC CHO BÀI VIẾT ẢNH CHÈN NHẠC (FEED SCRUBBER) ---
    const getAudioScrubPct = (e) => {
      if (!progressTrack) return 0;
      const rect = progressTrack.getBoundingClientRect();
      if (rect.width <= 0) return 0;
      const clientX = e.clientX ?? (e.touches && e.touches[0] ? e.touches[0].clientX : 0);
      return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    };

    const applyScrubAudio = (pct) => {
      const relativeSec = pct * clipDurationSec;
      const actualSec = startSec + relativeSec;
      audio.currentTime = actualSec;
      if (progressFill) progressFill.style.width = `${pct * 100}%`;
      if (progressThumb) progressThumb.style.left = `${pct * 100}%`;
      if (curTimeEl) curTimeEl.textContent = formatTime(relativeSec);
    };

    if (progressTrack) {
      progressTrack.addEventListener('pointerenter', () => {
        if (progressTooltip) progressTooltip.style.opacity = '1';
      });

      progressTrack.addEventListener('pointerleave', () => {
        if (!isDraggingAudio && progressTooltip) {
          progressTooltip.style.opacity = '0';
        }
      });

      const onAudioScrubEnd = (e) => {
        if (!isDraggingAudio) return;
        isDraggingAudio = false;
        progressTrack.classList.remove('is-dragging');
        if (e && e.pointerId !== undefined) {
          try {
            progressTrack.releasePointerCapture(e.pointerId);
          } catch (_) { }
        }
        window.removeEventListener('pointerup', onAudioScrubEnd, true);
        window.removeEventListener('pointercancel', onAudioScrubEnd, true);
        window.removeEventListener('mouseup', onAudioScrubEnd, true);
        window.removeEventListener('blur', onAudioScrubEnd, true);
        if (progressTooltip) progressTooltip.style.opacity = '0';
      };

      progressTrack.addEventListener('pointermove', (e) => {
        if (isDraggingAudio && (e.buttons === 0 || (e.buttons !== undefined && (e.buttons & 1) === 0))) {
          onAudioScrubEnd(e);
          return;
        }
        const pct = getAudioScrubPct(e);
        const relativeSec = pct * clipDurationSec;
        if (progressTooltip) {
          progressTooltip.textContent = formatTime(relativeSec);
          progressTooltip.style.left = `${(pct * 100).toFixed(1)}%`;
        }
        if (isDraggingAudio) {
          applyScrubAudio(pct);
        }
      });

      progressTrack.addEventListener('pointerdown', (e) => {
        if (e.button !== undefined && e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        isDraggingAudio = true;
        progressTrack.classList.add('is-dragging');
        try {
          progressTrack.setPointerCapture(e.pointerId);
        } catch (_) { }

        const pct = getAudioScrubPct(e);
        applyScrubAudio(pct);

        if (progressTooltip) {
          progressTooltip.style.opacity = '1';
          progressTooltip.textContent = formatTime(pct * clipDurationSec);
          progressTooltip.style.left = `${(pct * 100).toFixed(1)}%`;
        }

        // Tự động phát nếu đang pause
        if (audio.paused && !currentActive) {
          startPlay();
        }

        window.addEventListener('pointerup', onAudioScrubEnd, true);
        window.addEventListener('pointercancel', onAudioScrubEnd, true);
        window.addEventListener('mouseup', onAudioScrubEnd, true);
        window.addEventListener('blur', onAudioScrubEnd, true);
      });

      progressTrack.addEventListener('pointerup', onAudioScrubEnd);
      progressTrack.addEventListener('pointercancel', onAudioScrubEnd);
    }

    // KHI THAO TÁC BÀI VIẾT (NEXT ẢNH, LIKE, CLICK ẢNH): TỰ ĐỘNG PHÁT NHẠC & KÍCH HOẠT PHIÊN ÂM THANH
    const postContainer = bar.closest('article') || bar.closest('div[role="dialog"]');
    if (postContainer && !postContainer._hasPostInteractionListener) {
      postContainer._hasPostInteractionListener = true;

      postContainer.addEventListener('click', (e) => {
        if (e.target.closest('.ig-music-feed-bar, .ig-music-controls-container')) return;
        const link = e.target.closest('a');
        if (link && link.getAttribute('href') && !link.getAttribute('href').includes('/p/')) return;

        // Nếu bài viết này ĐÃ ĐANG PHÁT NHẠC: Bỏ qua ngay lập tức để Instagram chuyển ảnh siêu mượt!
        if (currentActive?.audio === audio && !audio.paused) return;
        if (hasSoundSessionChoice && !isSoundSessionActive) return;

        setVideoSoundSessionActive(true);
        startPlay();
      }, { passive: true });
    }

    audio.addEventListener('timeupdate', () => {
      if (!isPostViewingContext() || !bar.isConnected) {
        audio.pause();
        audio.currentTime = 0;
        cleanupIfPostClosed();
        return;
      }

      if (audio.currentTime >= endSec) {
        if (config.loop) {
          audio.currentTime = startSec;
          audio.play().catch(() => { });
        } else {
          audio.pause();
          audio.currentTime = startSec;
          updatePausedUI();
          if (currentActive?.audio === audio) currentActive = null;
        }
      }

      if (!isDraggingAudio) {
        const elapsed = Math.max(0, audio.currentTime - startSec);
        const percent = Math.min(100, (elapsed / clipDurationSec) * 100);
        if (progressFill) progressFill.style.width = `${percent.toFixed(1)}%`;
        if (progressThumb) progressThumb.style.left = `${percent.toFixed(1)}%`;
        if (curTimeEl) curTimeEl.textContent = formatTime(elapsed);
      }
    });
  }

  // --- 7. TRÍCH XUẤT SHORTCODE & KHUNG MEDIA ---
  function getPageShortcode() {
    const match = window.location.pathname.match(/\/(?:p|reel|reels)\/([A-Za-z0-9_-]+)/);
    if (!match) return null;
    const sc = match[1];
    if (['audio', 'videos', 'reels', 'comments', 'explore', 'stories'].includes(sc.toLowerCase())) return null;
    return sc;
  }

  function getShortcodeFromPost(post) {
    if (!post) return null;
    const timeAnchor = post.querySelector('a:has(time), a[href*="/p/"] time, a[href*="/reel/"] time, a[href*="/reels/"] time');
    if (timeAnchor) {
      const a = timeAnchor.closest('a');
      const m = a?.getAttribute('href')?.match(/\/(?:p|reel|reels)\/([A-Za-z0-9_-]+)/);
      if (m && m[1] && !['audio', 'videos', 'reels', 'comments', 'explore'].includes(m[1].toLowerCase())) return m[1];
    }

    const directLinks = Array.from(post.querySelectorAll('a[href*="/p/"], a[href*="/reel/"], a[href*="/reels/"]'));
    for (const link of directLinks) {
      const href = link.getAttribute('href') || '';
      if (href.includes('/audio/') || href.includes('/comments/') || href.includes('/liked_by/')) continue;
      const m = href.match(/\/(?:p|reel|reels)\/([A-Za-z0-9_-]+)/);
      if (m && m[1] && !['audio', 'videos', 'reels', 'comments', 'explore'].includes(m[1].toLowerCase())) return m[1];
    }
    return null;
  }

  function getReelOrPostShortcode(container, video) {
    if (!container && !video) return null;
    const post = (container || video)?.closest('article, div[role="dialog"]');
    let sc = post ? getShortcodeFromPost(post) : null;
    if (sc && !['audio', 'reels', 'videos', 'comments', 'explore'].includes(sc.toLowerCase())) return sc;

    let cur = (container || video);
    for (let depth = 0; cur && depth < 18; depth++, cur = cur.parentElement) {
      const reelLinks = Array.from(cur.querySelectorAll('a[href*="/reel/"], a[href*="/reels/"], a[href*="/p/"]'));
      for (const a of reelLinks) {
        const href = a.getAttribute('href') || '';
        if (href.includes('/audio/') || href.includes('/comments/') || href.includes('/liked_by/')) continue;
        const m = href.match(/\/(?:reels|reel|p)\/([A-Za-z0-9_-]+)/);
        if (m && m[1] && !['audio', 'reels', 'videos', 'comments', 'explore'].includes(m[1].toLowerCase())) {
          return m[1];
        }
      }
    }

    const pageSc = getPageShortcode();
    if (pageSc && !['audio', 'reels', 'videos', 'comments', 'explore'].includes(pageSc.toLowerCase())) {
      return pageSc;
    }

    return null;
  }

  function findStableMediaFrame(postElement) {
    const navBtn = postElement.querySelector(
      'button[aria-label*="Next"], button[aria-label*="Go back"], button[aria-label*="Tiếp"], button[aria-label*="Quay lại"]'
    );
    if (navBtn) {
      let cur = navBtn.parentElement;
      while (cur && cur !== postElement) {
        if (cur.querySelector('img, ul')) return cur;
        cur = cur.parentElement;
      }
    }

    const images = Array.from(postElement.querySelectorAll('img'))
      .filter(img => {
        if (img.closest('header') || img.closest('aside')) return false;
        const rect = img.getBoundingClientRect();
        return rect.width > 160 && rect.height > 160;
      })
      .sort((a, b) => {
        const rectA = a.getBoundingClientRect();
        const rectB = b.getBoundingClientRect();
        return rectA.top - rectB.top || (rectB.width * rectB.height) - (rectA.width * rectA.height);
      });

    if (images.length > 0) {
      let cur = images[0].parentElement;
      let best = cur;
      while (cur && cur !== postElement) {
        if (cur.tagName === 'ARTICLE' || cur.querySelector('section')) break;
        best = cur;
        if (cur.querySelector('ul') || cur.getAttribute('role') === 'button') break;
        cur = cur.parentElement;
      }
      return best;
    }

    return postElement.querySelector('div[role="button"]') || postElement;
  }

  function getValidPostArticles() {
    if (!isPostViewingContext()) return [];

    const path = window.location.pathname;
    if (path.includes('/reels') || path.includes('/reel')) return [];

    const activeDialog = getActivePostDialog();
    if (activeDialog) {
      const art = activeDialog.querySelector('article');
      return art ? [art] : [activeDialog];
    }

    if (path.includes('/p/')) {
      const art = document.querySelector('main article, article');
      if (art) return [art];
      const main = document.querySelector('main');
      if (main) return [main];
      return [];
    }

    if (path !== '/') return [];

    const articles = Array.from(document.querySelectorAll('main article, article'));
    return articles.filter(art => {
      if (art.closest('div[role="dialog"]') || art.closest('aside')) return false;
      return Boolean(art.querySelector('img, video'));
    });
  }

  // --- 7.1. NÚT DOWNLOAD NỔI CHO VIDEO ĐƠN LẺ (Single Video Posts) ---
  function attachFloatingDownloadButton(post) {
    // Trong v2.5.0: Video đơn lẻ đã có nút Download tích hợp ngay trong thanh điều khiển trượt lên,
    // không tạo thêm nút tròn nổi lẻ loi ở góc trái nữa để tránh trùng lặp và vướng giao diện.
    if (!post) return;
    const existing = post.querySelector('.ig-floating-download-btn');
    if (existing) existing.remove();
  }

  // --- 8. TỰ ĐỘNG BẬT TIẾNG & THANH ĐIỀU KHIỂN VIDEO (v2.5.0 - Tối ưu RAM & Hiệu năng) ---
  const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2];

  function isStudioOrModalVideo(video) {
    if (!video || !video.closest) return false;
    return Boolean(
      video.closest('#igt-studio-modal') ||
      video.closest('.igt-studio-root') ||
      video.closest('#igt-reorder-modal-overlay') ||
      video.closest('.igt-reorder-overlay') ||
      video.closest('.igt-reorder-card') ||
      video.closest('.igt-reorder-modal') ||
      video.closest('#igt-publish-modal-overlay') ||
      video.closest('.igt-publish-modal-overlay') ||
      video.closest('#igt-cull-modal-overlay') ||
      video.closest('[id^="igt-"]') ||
      video.classList?.contains('igt-studio-active-media') ||
      video.classList?.contains('igt-card-hover-preview')
    );
  }

  function isStoryOrHighlightVideo(video = null) {
    return Boolean(
      window.location.pathname.includes('/stories/') ||
      video?.hasAttribute?.('data-ig-target-story-video') ||
      video?.closest?.('[data-ig-target-story-video="true"]')
    );
  }

  function setVideoSoundSessionActive(active) {
    if (isStoryOrHighlightVideo()) return;
    isSoundSessionActive = Boolean(active);
    hasSoundSessionChoice = true;
    try {
      sessionStorage.setItem('__ig_sound_active__', isSoundSessionActive ? 'true' : 'false');
    } catch (_) { }

    const targetVolume = (typeof config.volume === 'number' && config.volume > 0) ? config.volume : 0.8;
    document.querySelectorAll('video').forEach((video) => {
      if (!video.isConnected || isStoryOrHighlightVideo(video) || isStudioOrModalVideo(video)) return;
      if (isSoundSessionActive && getPlayingDialogVideo() && !video.closest('[role="dialog"]')) return;
      if (isSoundSessionActive) {
        video._userMuted = false;
        video._igtAudioIntent = true;
        if (!video.paused) {
          video.muted = false;
          if (video.volume === 0) video.volume = targetVolume;
        }
      } else {
        video._igtAudioIntent = false;
        video.muted = true;
      }
    });

    if (!isSoundSessionActive) pauseCurrentAudio();
  }

  function preparePreloadedReelAudio() {
    if (!isSoundSessionActive || isStoryOrHighlightVideo()) return;
    const targetVolume = (typeof config.volume === 'number' && config.volume > 0) ? config.volume : 0.8;
    document.querySelectorAll('video').forEach((video) => {
      if (!video.isConnected || isStoryOrHighlightVideo(video) || isStudioOrModalVideo(video)) return;
      if (getPlayingDialogVideo() && !video.closest('[role="dialog"]')) return;
      try {
        video._userMuted = false;
        video._igtAudioIntent = true;
        if (!video.paused) {
          video.muted = false;
          if (video.volume === 0) video.volume = targetVolume;
        }
      } catch (_) { }
    });
  }

  // Stories use their own audio session, independent of the Feed/Reels mute choice.
  let storySoundSessionActive = false;

  function ensureStoryVideoUnmuted(video) {
    if (!window.location.pathname.includes('/stories/') || config.autoUnmute === false ||
        !video.isConnected || video.paused || video.ended || video._userMuted ||
        video !== getActiveStoryVideo()) return;

    // Remember successful audible playback, even after transient user activation expires.
    if (!video.muted && video.volume > 0) {
      storySoundSessionActive = true;
      return;
    }
    if (!storySoundSessionActive && !navigator.userActivation?.isActive) return;

    try {
      if (video.volume === 0) {
        video.volume = (typeof config.volume === 'number' && config.volume > 0) ? config.volume : 0.8;
      }
      if (video.muted) video.muted = false;
      if (!video.muted && video.volume > 0) storySoundSessionActive = true;
    } catch (_) { }
  }

  // Khi mở bài viết trong hộp thoại, ưu tiên video chi tiết hơn video nền.
  let lastPlaybackPath = window.location.pathname;
  let explorePreviewSizes = new WeakMap();

  function blockOldExplorePreview(video) {
    const oldSize = explorePreviewSizes.get(video);
    if (oldSize === undefined) return false;
    const rect = video.getBoundingClientRect();
    const centered = rect.left < innerWidth / 2 && rect.right > innerWidth / 2 &&
      rect.top < innerHeight / 2 && rect.bottom > innerHeight / 2;
    // Instagram có thể tái sử dụng cùng thẻ video cho màn chi tiết.
    if (centered && rect.width * rect.height > oldSize * 1.25) {
      explorePreviewSizes.delete(video);
      return false;
    }
    return true;
  }

  function handlePlaybackNavigation() {
    const path = window.location.pathname;
    if (path === lastPlaybackPath) return;
    const leavingExplore = /^\/explore(?:\/|$)/.test(lastPlaybackPath);
    lastPlaybackPath = path;
    explorePreviewSizes = new WeakMap();
    if (!leavingExplore || !/^\/(?:reels?|p)\//.test(path)) return;
    document.querySelectorAll('video').forEach(video => {
      if (isStudioOrModalVideo(video) || video.closest('[role="dialog"]')) return;
      const rect = video.getBoundingClientRect();
      explorePreviewSizes.set(video, rect.width * rect.height);
      if (!video.paused) video.pause();
    });
    pauseCurrentAudio();
  }

  function getPlayingDialogVideo() {
    return Array.from(document.querySelectorAll('[role="dialog"] video')).find(video =>
      video.isConnected && !video.paused && !video.ended && !isStudioOrModalVideo(video) &&
      video.getClientRects().length > 0
    ) || null;
  }

  function pauseVideosBehindPostDialog() {
    const dialog = getActivePostDialog();
    if (!dialog) return;
    document.querySelectorAll('video').forEach(video => {
      if (!video.paused && !dialog.contains(video) && !isStudioOrModalVideo(video)) video.pause();
    });
    if (currentActive && !dialog.contains(currentActive.wrapper)) pauseCurrentAudio();
  }

  function canPlayPostAudio(bar) {
    const dialog = getActivePostDialog();
    return !dialog || dialog.contains(bar);
  }

  function ensureVideoUnmuted(video, allowSessionRestore = false) {
    if (!video || video._userMuted) return;
    if (blockOldExplorePreview(video)) return;
    const dialogVideo = getPlayingDialogVideo();
    const postDialog = getActivePostDialog();
    if (postDialog && !postDialog.contains(video) && !isStudioOrModalVideo(video)) return;
    if (dialogVideo && !video.closest('[role="dialog"]') && !isStudioOrModalVideo(video)) return;
    if (isStudioOrModalVideo(video)) {
      return; // Tuyệt đối không can thiệp vào video/live photo bên trong InstaTweaks Studio hoặc Modal Sắp xếp slide
    }
    const isStoryVideo = isStoryOrHighlightVideo(video);
    if (isStoryVideo) {
      ensureStoryVideoUnmuted(video);
      return;
    }
    const shouldRespectSession = hasSoundSessionChoice;
    const canRestoreFromSession = shouldRespectSession && isSoundSessionActive && allowSessionRestore;
    if (shouldRespectSession && !isSoundSessionActive) return;
    // Tương tác bật tiếng có hiệu lực cho cả phiên lướt: Reel tiếp theo đã autoplay
    // muted nên có thể bỏ mute mà không gọi play() ngoài user activation.
    if (config.autoUnmute === false && !canRestoreFromSession && !navigator.userActivation?.isActive) return;
    if (!navigator.userActivation?.isActive && !canRestoreFromSession) return;

    const targetVolume = (typeof config.volume === 'number' && config.volume > 0) ? config.volume : 0.8;

    const applyUnmute = () => {
      if (!video || video._userMuted) return;
      try {
        if (video.muted) {
          video.muted = false;
        }
        if (video.volume === 0 || Math.abs(video.volume - targetVolume) > 0.3) {
          video.volume = targetVolume;
        }
        video._igtAudioIntent = true;
        if (!isStoryVideo && navigator.userActivation?.isActive && !video.muted && video.volume > 0) {
          setVideoSoundSessionActive(true);
        }
      } catch (_) { }
    };

    applyUnmute();
  }

  function findVideoContainer(video) {
    if (!video || isStudioOrModalVideo(video)) return null;
    // Đi tìm khung chứa bao quát cả video và các lớp overlay/nút bấm của Instagram
    let cur = video.parentElement;
    let best = video.parentElement;
    while (cur && cur.tagName !== 'ARTICLE' && !cur.getAttribute('role')?.includes('dialog') && cur.tagName !== 'BODY') {
      const cW = cur.offsetWidth || 0;
      const cH = cur.offsetHeight || 0;
      const vW = video.offsetWidth || 0;
      const vH = video.offsetHeight || 0;

      // Nếu chứa các nút điều khiển âm thanh mặc định của IG hoặc là khung tương tác chính
      const hasNativeControls = cur.querySelector(`
        button:not(.ig-vctl-btn):is([aria-label*="audio" i], [aria-label*="sound" i], [aria-label*="volume" i], [aria-label*="mute" i], [aria-label*="unmute" i], [aria-label*="tiếng" i], [aria-label*="âm thanh" i]),
        [role="button"]:not(.ig-vctl-btn):is([aria-label*="audio" i], [aria-label*="sound" i], [aria-label*="volume" i], [aria-label*="mute" i], [aria-label*="unmute" i], [aria-label*="tiếng" i], [aria-label*="âm thanh" i]),
        button:not(.ig-vctl-btn):has(svg:is([aria-label*="audio" i], [aria-label*="sound" i], [aria-label*="volume" i], [aria-label*="mute" i], [aria-label*="unmute" i], [aria-label*="tiếng" i], [aria-label*="âm thanh" i])),
        [role="button"]:not(.ig-vctl-btn):has(svg:is([aria-label*="audio" i], [aria-label*="sound" i], [aria-label*="volume" i], [aria-label*="mute" i], [aria-label*="unmute" i], [aria-label*="tiếng" i], [aria-label*="âm thanh" i]))
      `);
      if (hasNativeControls && cur.contains(video)) {
        return cur;
      }

      if (vW > 0 && vH > 0 && Math.abs(cW - vW) < 30 && Math.abs(cH - vH) < 30) {
        best = cur;
      }
      cur = cur.parentElement;
    }
    return best || video.parentElement;
  }

  function detachVideoController(video) {
    if (!video) return;
    if (video._controllerCleanup) {
      try {
        video._controllerCleanup();
      } catch (_) { }
      video._controllerCleanup = null;
    }
    if (video._controllerEl) {
      video._controllerEl.remove();
      video._controllerEl = null;
    }
    if (video._miniProgressEl) {
      video._miniProgressEl.remove();
      video._miniProgressEl = null;
    }
    if (video._vctlContainer) {
      try {
        video._vctlContainer.removeAttribute('data-ig-vctl-container');
        video._vctlContainer.classList.remove('vctl-active');
      } catch (_) { }
      video._vctlContainer = null;
    }
    video._hasCustomController = false;
  }

  function hideNodeTotally(node) {
    if (!node) return;
    if (window.location.pathname.includes('/stories/')) return;
    try {
      node.style.setProperty('display', 'none', 'important');
      node.style.setProperty('opacity', '0', 'important');
      node.style.setProperty('visibility', 'hidden', 'important');
      node.style.setProperty('pointer-events', 'none', 'important');
      node.style.setProperty('background', 'transparent', 'important');
      node.style.setProperty('width', '0', 'important');
      node.style.setProperty('height', '0', 'important');
      node.style.setProperty('min-width', '0', 'important');
      node.style.setProperty('min-height', '0', 'important');
      node.style.setProperty('max-width', '0', 'important');
      node.style.setProperty('max-height', '0', 'important');
      node.style.setProperty('margin', '0', 'important');
      node.style.setProperty('padding', '0', 'important');
      node.style.setProperty('border', 'none', 'important');
      node.style.setProperty('box-shadow', 'none', 'important');
      node.style.setProperty('position', 'absolute', 'important');
      node.style.setProperty('left', '-99999px', 'important');
      node.setAttribute('data-ig-native-audio-hidden', 'true');
    } catch (_) { }
  }

  // Ẩn triệt để toàn bộ cụm điều khiển âm thanh mặc định của Instagram trên feed video (không áp dụng trên Stories)
  function hideNativeAudioWidgets(scope = document) {
    if (window.location.pathname.includes('/stories/')) return;
    try {
      if (!scope) scope = document;

      // 1. Quét theo class và thuộc tính đặc thù của widget âm thanh gốc Instagram (.xbjudin, role="slider", etc.)
      const nativeContainers = scope.querySelectorAll('.xbjudin, [aria-label="Adjust volume"], div[role="slider"][aria-label*="volume" i], div[role="slider"][aria-label*="tiếng" i], div[role="slider"][aria-label*="âm thanh" i]');
      nativeContainers.forEach(container => {
        if (container.closest('.ig-video-controller')) return;
        hideNodeTotally(container);
      });

      // 2. Quét các nút bấm âm thanh độc lập và toàn bộ cụm cha bao ngoài
      const candidates = scope.querySelectorAll('button:not(.ig-vctl-btn):not(.ig-feed-speaker-btn), [role="button"]:not(.ig-vctl-btn):not(.ig-feed-speaker-btn)');
      candidates.forEach(el => {
        if (el.closest('.ig-video-controller') || el.closest('.ig-music-feed-bar')) return;
        const label = (
          (el.getAttribute('aria-label') || '') + ' ' +
          (el.querySelector('svg')?.getAttribute('aria-label') || '') + ' ' +
          (el.querySelector('title')?.textContent || '')
        ).toLowerCase();

        if (/audio|sound|volume|mute|unmute|âm thanh|tiếng|tắt tiếng|bật tiếng/i.test(label)) {
          const sliderWrapper = el.closest('[role="slider"], [aria-label*="volume" i], [aria-label*="tiếng" i], [aria-label*="âm thanh" i], .xbjudin');
          const nodesToHide = [el, el.parentElement, sliderWrapper].filter(Boolean);
          nodesToHide.forEach(node => {
            if (node.closest('.ig-video-controller') || node.closest('.ig-music-feed-bar')) return;
            if (node.tagName === 'ARTICLE' || node.tagName === 'MAIN' || node.tagName === 'BODY' || node.tagName === 'VIDEO') return;
            hideNodeTotally(node);
          });
        }
      });
    } catch (_) { }
  }

  function attachVideoController(video) {
    if (!video || video._hasCustomController || !video.isConnected) return;
    if (window.location.pathname.includes('/stories/')) return;

    const isDirectReelPage = /^\/reels?\//.test(window.location.pathname);
    const videoRect = video.getBoundingClientRect();
    const w = Math.max(video.offsetWidth || 0, video.videoWidth || 0, videoRect.width || 0);
    const h = Math.max(video.offsetHeight || 0, video.videoHeight || 0, videoRect.height || 0);
    if (w < 100 || h < 100) return;
    if ((!isDirectReelPage && (video.closest('header') || video.closest('nav') || video.closest('aside'))) || isStudioOrModalVideo(video)) return;

    const container = findVideoContainer(video) || (isDirectReelPage ? video.parentElement : null);
    if (!container) return;

    video._hasCustomController = true;
    video._vctlContainer = container;

    // Đánh dấu container để CSS kích hoạt slide-up/slide-down mượt mà
    container.setAttribute('data-ig-vctl-container', 'true');
    if (container.style.position === 'static' || !container.style.position) {
      container.style.position = 'relative';
    }

    container.querySelectorAll('.ig-video-controller, .ig-vctl-mini-progress').forEach(el => el.remove());

    // Ẩn triệt để nút loa và toàn bộ widget âm thanh gốc của Instagram
    hideNativeAudioWidgets(container);
    if (container.parentElement) hideNativeAudioWidgets(container.parentElement);
    setTimeout(() => {
      hideNativeAudioWidgets(container);
      if (container.parentElement) hideNativeAudioWidgets(container.parentElement);
    }, 250);

    // 1. Tạo vạch tiến trình mini (hiển thị mỏng ở đáy khi ẩn thanh điều khiển)
    const miniProgress = document.createElement('div');
    miniProgress.className = 'ig-vctl-mini-progress';
    miniProgress.innerHTML = `<div class="ig-vctl-mini-fill"></div>`;
    const miniFill = miniProgress.querySelector('.ig-vctl-mini-fill');
    container.appendChild(miniProgress);
    video._miniProgressEl = miniProgress;

    // 2. Tạo Controller chính
    const controller = document.createElement('div');
    controller.className = 'ig-video-controller';
    video._controllerEl = controller;

    controller.innerHTML = `
      <div class="ig-vctl-progress-container" title="${IGT_I18N.html("VI_0300")}">
        <div class="ig-vctl-progress-track">
          <div class="ig-vctl-progress-buffer"></div>
          <div class="ig-vctl-progress-hover"></div>
          <div class="ig-vctl-progress-fill"></div>
          <div class="ig-vctl-progress-thumb"></div>
        </div>
        <div class="ig-vctl-time-bubble">0:00</div>
      </div>
      <div class="ig-vctl-row">
        <div class="ig-vctl-left">
          <button class="ig-vctl-btn ig-vctl-play-btn" type="button" title="${IGT_I18N.html("VI_0301")}">
            ${video.paused ? SVG_PLAY : SVG_PAUSE}
          </button>
          <button class="ig-vctl-btn ig-vctl-rewind-btn" type="button" title="${IGT_I18N.html("VI_0302")}">
            ${SVG_REWIND_5}
          </button>
          <button class="ig-vctl-btn ig-vctl-forward-btn" type="button" title="${IGT_I18N.html("VI_0303")}">
            ${SVG_FORWARD_5}
          </button>
          <div class="ig-vctl-vol-group">
            <button class="ig-vctl-btn ig-vctl-vol-btn" type="button" title="${IGT_I18N.html("VI_0304")}">
              ${(video.muted || video.volume === 0) ? SVG_SPEAKER_MUTED : SVG_SPEAKER_ON}
            </button>
            <div class="ig-vctl-vol-slider-wrap">
              <input type="range" class="ig-vctl-vol-slider" min="0" max="1" step="0.05" value="${video.muted ? 0 : video.volume}">
            </div>
          </div>
          <div class="ig-vctl-time-display">
            <span class="ig-vctl-cur-time">${formatTime(video.currentTime || 0)}</span>
            <span class="ig-vctl-time-sep">/</span>
            <span class="ig-vctl-dur-time">${formatTime(video.duration || 0)}</span>
          </div>
        </div>
        <div class="ig-vctl-right">
          <select class="ig-vctl-speed-select" title="${IGT_I18N.html("VI_0305")}">
            ${SPEED_OPTIONS.map(spd => `<option value="${spd}" ${(video.playbackRate || 1) === spd ? 'selected' : ''}>${spd}x</option>`).join('')}
          </select>
          <button class="ig-vctl-btn ig-vctl-fullscreen-btn" type="button" title="${IGT_I18N.html("VI_0306")}">
            ${SVG_FULLSCREEN}
          </button>
          <button class="ig-vctl-btn ig-vctl-dl-btn" type="button" title="${IGT_I18N.html("VI_0307")}">
            ${SVG_DOWNLOAD}
          </button>
        </div>
      </div>
    `;

    container.appendChild(controller);

    const progressContainer = controller.querySelector('.ig-vctl-progress-container');
    const progressTrack = controller.querySelector('.ig-vctl-progress-track');
    const bufferBar = controller.querySelector('.ig-vctl-progress-buffer');
    const hoverBar = controller.querySelector('.ig-vctl-progress-hover');
    const fillBar = controller.querySelector('.ig-vctl-progress-fill');
    const thumbEl = controller.querySelector('.ig-vctl-progress-thumb');
    const timeBubble = controller.querySelector('.ig-vctl-time-bubble');

    const playBtn = controller.querySelector('.ig-vctl-play-btn');
    const rewindBtn = controller.querySelector('.ig-vctl-rewind-btn');
    const forwardBtn = controller.querySelector('.ig-vctl-forward-btn');
    const curTimeEl = controller.querySelector('.ig-vctl-cur-time');
    const durTimeEl = controller.querySelector('.ig-vctl-dur-time');

    const speedSelect = controller.querySelector('.ig-vctl-speed-select');
    const volBtn = controller.querySelector('.ig-vctl-vol-btn');
    const volSlider = controller.querySelector('.ig-vctl-vol-slider');
    const fullscreenBtn = controller.querySelector('.ig-vctl-fullscreen-btn');
    const dlBtn = controller.querySelector('.ig-vctl-dl-btn');

    let isDragging = false;
    let wasPlayingBeforeDrag = false;
    let wasAudibleBeforeDrag = false;
    let cachedTrackRect = null;
    let hideTimer = null;
    let savedVolume = video.volume > 0 ? video.volume : 0.8;

    const showControls = () => {
      container.classList.add('vctl-active');
      controller.classList.add('is-active');
      clearTimeout(hideTimer);
      if (!video.paused && !isDragging) {
        hideTimer = setTimeout(() => {
          if (!video.paused && !isDragging && !controller.matches(':hover') && !container.matches(':hover')) {
            container.classList.remove('vctl-active');
            controller.classList.remove('is-active');
          }
        }, 2200);
      }
    };

    const hideControlsImmediate = (e) => {
      clearTimeout(hideTimer);
      if (e?.relatedTarget && (container.contains(e.relatedTarget) || controller.contains(e.relatedTarget))) {
        return;
      }
      if (!video.paused && !isDragging) {
        container.classList.remove('vctl-active');
        controller.classList.remove('is-active');
      }
    };

    container.addEventListener('pointerenter', showControls);
    container.addEventListener('pointermove', showControls);
    container.addEventListener('pointerleave', hideControlsImmediate);
    video.addEventListener('pointerenter', showControls);
    video.addEventListener('pointermove', showControls);
    video.addEventListener('pointerleave', hideControlsImmediate);
    controller.addEventListener('pointerenter', showControls);
    controller.addEventListener('pointermove', showControls);
    controller.addEventListener('pointerleave', hideControlsImmediate);

    // Ngăn chặn sự kiện tương tác trên toolbar nổi bọt lên các lớp cha/overlay của Instagram
    const stopBubble = (e) => {
      // TUYỆT ĐỐI KHÔNG chặn pointerup, pointercancel, mouseup - để window luôn bắt được sự kiện nhả chuột!
      if (e.type === 'pointerup' || e.type === 'pointercancel' || e.type === 'mouseup') return;
      if (e.type === 'click') {
        e.stopPropagation();
        return;
      }
      e.stopPropagation();
    };
    controller.addEventListener('click', stopBubble);
    controller.addEventListener('pointerdown', stopBubble);
    controller.addEventListener('mousedown', stopBubble);
    controller.addEventListener('touchstart', stopBubble, { passive: true });

    // Nếu controller nằm trong thẻ <a> (thường gặp ở Home feed video post)
    // Đảm bảo click vào group controller KHÔNG BAO GIỜ bị nhảy link sang Reels,
    // trong khi click vào vùng trên của video (ngoài controller) vẫn nhảy link bình thường
    const enclosingLink = container.closest('a') || controller.closest('a');
    if (enclosingLink) {
      enclosingLink.addEventListener('click', (e) => {
        if (controller.contains(e.target)) {
          e.preventDefault();
        }
      }, true);
    }

    let rafTicker = null;
    let lastProgressTick = 0;
    const startTicker = () => {
      stopTicker();
      const tick = (now) => {
        if (!video.paused && !video.ended) {
          const interval = controller.classList.contains('is-active') ? 70 : 200;
          if (!lastProgressTick || (now - lastProgressTick >= interval)) {
            lastProgressTick = now;
            updateProgressUI();
          }
          rafTicker = requestAnimationFrame(tick);
        }
      };
      rafTicker = requestAnimationFrame(tick);
    };
    const stopTicker = () => {
      if (rafTicker) {
        cancelAnimationFrame(rafTicker);
        rafTicker = null;
      }
    };

    const updateProgressUI = () => {
      if (isDragging) return;
      const cur = video.currentTime || 0;
      const dur = video.duration || 0;
      const pct = dur > 0 ? Math.min(100, Math.max(0, (cur / dur) * 100)) : 0;

      fillBar.style.setProperty('width', `${pct}%`, 'important');
      thumbEl.style.setProperty('left', `${pct}%`, 'important');
      if (miniFill) miniFill.style.setProperty('width', `${pct}%`, 'important');

      // CHỈ CẬP NHẬT TEXT & BUFFER KHI CONTROLLER ĐANG MỞ (Tiết kiệm CPU & RAM tối đa)
      if (controller.classList.contains('is-active')) {
        curTimeEl.textContent = formatTime(cur);
        if (dur > 0) durTimeEl.textContent = formatTime(dur);

        if (video.buffered && video.buffered.length > 0 && dur > 0) {
          try {
            const bufEnd = video.buffered.end(video.buffered.length - 1);
            const bufPct = Math.min(100, Math.max(0, (bufEnd / dur) * 100));
            bufferBar.style.setProperty('width', `${bufPct}%`, 'important');
          } catch (_) { }
        }
      }
    };

    const getScrubPct = (clientX) => {
      const rect = cachedTrackRect || progressTrack.getBoundingClientRect();
      if (!rect || rect.width <= 0) return 0;
      return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    };

    const updateScrubDisplay = (pct) => {
      const dur = video.duration || 0;
      if (dur > 0) {
        try {
          video.currentTime = pct * dur;
        } catch (_) { }
      }
      const pctStr = `${(pct * 100).toFixed(2)}%`;
      fillBar.style.setProperty('width', pctStr, 'important');
      thumbEl.style.setProperty('left', pctStr, 'important');
      if (miniFill) miniFill.style.setProperty('width', pctStr, 'important');
      curTimeEl.textContent = formatTime(pct * dur);

      timeBubble.textContent = formatTime(pct * dur);
      timeBubble.style.setProperty('left', pctStr, 'important');
      timeBubble.style.opacity = '1';
    };

    const onScrubMove = (e) => {
      if (!isDragging) return;
      // QUAN TRỌNG NHẤT: Nếu chuột di chuyển mà không hề nhấn giữ phím chuột trái (e.buttons === 0),
      // ngay lập tức ngắt trạng thái kéo, tuyệt đối không để thanh trượt bám theo chuột!
      if (e.buttons === 0 || (e.buttons !== undefined && (e.buttons & 1) === 0)) {
        onScrubEnd(e);
        return;
      }
      const clientX = e.clientX ?? (e.touches && e.touches[0] ? e.touches[0].clientX : 0);
      const pct = getScrubPct(clientX);
      updateScrubDisplay(pct);
    };

    const onScrubEnd = (e) => {
      if (!isDragging) return;
      isDragging = false;
      controller.classList.remove('is-dragging');
      progressContainer.classList.remove('is-dragging');
      cachedTrackRect = null;

      if (e && e.pointerId !== undefined) {
        try { progressContainer.releasePointerCapture(e.pointerId); } catch (_) { }
      }

      window.removeEventListener('pointermove', onScrubMove, true);
      window.removeEventListener('pointerup', onScrubEnd, true);
      window.removeEventListener('pointercancel', onScrubEnd, true);
      window.removeEventListener('mouseup', onScrubEnd, true);
      window.removeEventListener('blur', onScrubEnd, true);
      progressContainer.removeEventListener('pointerup', onScrubEnd);
      progressContainer.removeEventListener('pointercancel', onScrubEnd);

      if (!progressContainer.matches(':hover')) {
        timeBubble.style.opacity = '0';
        if (hoverBar) hoverBar.style.setProperty('width', '0%', 'important');
      }

      const resumePlayback = wasPlayingBeforeDrag;
      const restoreAudio = wasAudibleBeforeDrag && !video._userMuted;
      wasPlayingBeforeDrag = false;
      wasAudibleBeforeDrag = false;
      const restoreVolume = () => {
        if (!restoreAudio || !video.isConnected || video._userMuted) return;
        if (video.muted || video.volume === 0) {
          video.muted = false;
          video.volume = savedVolume > 0 ? savedVolume : (config.volume || 0.8);
        }
        video._igtAudioIntent = true;
      };
      if (restoreAudio) {
        setVideoSoundSessionActive(true);
        preparePreloadedReelAudio();
        // Restore while pointerup still has user activation so Chrome does not pause the video.
        restoreVolume();
        video.addEventListener('seeked', restoreVolume, { once: true });
      }
      if (resumePlayback) {
        const resumePromise = video.play();
        if (resumePromise && typeof resumePromise.then === 'function') {
          resumePromise.then(restoreVolume).catch(() => { });
        }
      }

      showControls();
    };

    const onScrubStart = (e) => {
      // Chỉ nhận chuột trái (button === 0) hoặc touch
      if (e.button !== undefined && e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();

      isDragging = true;
      wasPlayingBeforeDrag = !video.paused;
      wasAudibleBeforeDrag = !video.muted && video.volume > 0 && !video._userMuted;
      if (wasAudibleBeforeDrag) {
        video._igtAudioIntent = true;
        setVideoSoundSessionActive(true);
      }
      if (wasPlayingBeforeDrag) {
        video.pause();
      }

      controller.classList.add('is-dragging');
      progressContainer.classList.add('is-dragging');
      cachedTrackRect = progressTrack.getBoundingClientRect();

      try {
        progressContainer.setPointerCapture(e.pointerId);
      } catch (_) { }

      const clientX = e.clientX ?? (e.touches && e.touches[0] ? e.touches[0].clientX : 0);
      const pct = getScrubPct(clientX);
      updateScrubDisplay(pct);

      // Đăng ký toàn cục ở capture phase để đón sự kiện nhả chuột dù chuột ở bất cứ đâu trên màn hình
      window.addEventListener('pointermove', onScrubMove, true);
      window.addEventListener('pointerup', onScrubEnd, true);
      window.addEventListener('pointercancel', onScrubEnd, true);
      window.addEventListener('mouseup', onScrubEnd, true);
      window.addEventListener('blur', onScrubEnd, true);
      progressContainer.addEventListener('pointerup', onScrubEnd);
      progressContainer.addEventListener('pointercancel', onScrubEnd);
    };

    progressContainer.addEventListener('pointerdown', onScrubStart);
    progressContainer.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    progressContainer.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });

    // Hover preview (vạch ghost mờ và bong bóng thời gian giống YouTube)
    progressContainer.addEventListener('pointerenter', () => {
      timeBubble.style.opacity = '1';
    });

    progressContainer.addEventListener('pointerleave', () => {
      if (!isDragging) {
        timeBubble.style.opacity = '0';
        if (hoverBar) hoverBar.style.setProperty('width', '0%', 'important');
      }
    });

    progressContainer.addEventListener('pointermove', (e) => {
      if (isDragging) return;
      const rect = progressTrack.getBoundingClientRect();
      if (rect.width <= 0) return;
      const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const dur = video.duration || 0;
      const pctStr = `${(pct * 100).toFixed(1)}%`;

      if (hoverBar) {
        hoverBar.style.setProperty('width', pctStr, 'important');
      }
      timeBubble.textContent = formatTime(pct * dur);
      timeBubble.style.setProperty('left', pctStr, 'important');
      timeBubble.style.opacity = '1';
    });

    playBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (video.paused) video.play().catch(() => { });
      else video.pause();
    });

    rewindBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      video.currentTime = Math.max(0, (video.currentTime || 0) - 5);
      showControls();
    });

    forwardBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const dur = video.duration || Infinity;
      video.currentTime = Math.min(dur, (video.currentTime || 0) + 5);
      showControls();
    });

    speedSelect.addEventListener('change', (e) => {
      e.stopPropagation();
      const newSpeed = parseFloat(speedSelect.value);
      video.playbackRate = newSpeed;
      showControls();
    });

    const updateVolumeUI = () => {
      const isMuted = video.muted || video.volume === 0;
      volBtn.innerHTML = isMuted ? SVG_SPEAKER_MUTED : SVG_SPEAKER_ON;
      volSlider.value = isMuted ? 0 : video.volume;
    };

    volBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (video.muted || video.volume === 0) {
        video._userMuted = false;
        video._igtAudioIntent = true;
        setVideoSoundSessionActive(true);
        preparePreloadedReelAudio();
        video.muted = false;
        video.volume = savedVolume > 0 ? savedVolume : (config.volume || 0.8);
      } else {
        video._userMuted = true;
        video._igtAudioIntent = false;
        setVideoSoundSessionActive(false);
        savedVolume = video.volume;
        video.muted = true;
      }
      updateVolumeUI();
      showControls();
    });

    volSlider.addEventListener('input', (e) => {
      e.stopPropagation();
      const val = parseFloat(volSlider.value);
      video.volume = val;
      if (val === 0) {
        video.muted = true;
        video._userMuted = true;
        video._igtAudioIntent = false;
        setVideoSoundSessionActive(false);
      } else {
        video.muted = false;
        video._userMuted = false;
        video._igtAudioIntent = true;
        setVideoSoundSessionActive(true);
        savedVolume = val;
        preparePreloadedReelAudio();
      }
      updateVolumeUI();
      showControls();
    });

    fullscreenBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const fsEl = document.fullscreenElement;
      if (!fsEl) {
        if (container.requestFullscreen) {
          container.requestFullscreen().catch(() => video.requestFullscreen?.());
        } else if (video.requestFullscreen) {
          video.requestFullscreen();
        }
      } else {
        document.exitFullscreen?.();
      }
    });

    dlBtn.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (dlBtn._isDownloading) return;
      dlBtn._isDownloading = true;

      const origHtml = dlBtn.innerHTML;
      dlBtn.innerHTML = SVG_SPINNER;
      dlBtn.classList.add('downloading');

      try {
        let shortcode = getReelOrPostShortcode(container, video);
        if (!shortcode) {
          shortcode = getPageShortcode();
        }
        const slideIndex = getCurrentSlideIndex(video, container);

        video.setAttribute('data-ig-target-video', 'true');
        const mediaRes = await requestActiveVideoMedia(shortcode, slideIndex);
        video.removeAttribute('data-ig-target-video');

        let videoUrl = mediaRes?.url;
        if (!shortcode && mediaRes?.shortcode) {
          shortcode = mediaRes.shortcode;
        }

        if (!videoUrl && shortcode) {
          const items = await requestPostMedia(shortcode);
          if (Array.isArray(items) && items.length > 0) {
            if (slideIndex >= 0 && slideIndex < items.length && items[slideIndex]?.type === 'video') {
              videoUrl = items[slideIndex].url;
            } else {
              const vidItem = items.find(i => i.type === 'video');
              if (vidItem?.url) videoUrl = vidItem.url;
            }
          }
        }

        if (!videoUrl) {
          try {
            const perfEntries = performance.getEntriesByType('resource');
            const mp4Entries = perfEntries.filter(entry => {
              const name = (entry.name || '').toLowerCase();
              if (!name.includes('.mp4') && !name.includes('/v/t50.')) return false;
              if (name.includes('bytestart')) return false;
              if (name.includes('audio') || name.includes('sound') || name.includes('music') || name.includes('dashinit') || name.includes('heaac') || name.includes('1172-')) return false;
              return true;
            });
            if (mp4Entries.length > 0) {
              videoUrl = mp4Entries[mp4Entries.length - 1].name;
            }
          } catch (_) { }
        }

        if (!videoUrl && video.currentSrc && !video.currentSrc.startsWith('blob:') && !video.currentSrc.includes('audio')) {
          videoUrl = video.currentSrc;
        }
        if (!videoUrl && video.src && !video.src.startsWith('blob:') && !video.src.includes('audio')) {
          videoUrl = video.src;
        }

        // Đảm bảo không tải nhầm file audio dashinit hoặc ảnh
        if (videoUrl && (
          videoUrl.includes('audio_dashinit') ||
          videoUrl.includes('_audio') ||
          videoUrl.includes('/audio/') ||
          videoUrl.includes('audio/mp4') ||
          videoUrl.includes('heaac') ||
          videoUrl.includes('t39.1172') ||
          /\.(jpg|jpeg|png|webp|mp3|m4a|aac)(\?|$)/i.test(videoUrl)
        )) {
          videoUrl = null;
        }

        if (videoUrl) {
          const cleanShortcode = (shortcode && !['audio', 'reels', 'videos', 'comments'].includes(shortcode.toLowerCase())) ? shortcode : (window.location.pathname.includes('/reels') ? 'reel' : 'video');
          const slideSuffix = slideIndex >= 0 ? `_slide_${slideIndex + 1}` : '';
          const filename = `instagram_${cleanShortcode}${slideSuffix}_${Date.now()}.mp4`;
          await downloadUrlAsBlob(videoUrl, filename);
          dlBtn.innerHTML = SVG_CHECKMARK;
          setTimeout(() => {
            dlBtn.innerHTML = origHtml;
            dlBtn.classList.remove('downloading');
            dlBtn._isDownloading = false;
          }, 2000);
        } else {
          dlBtn.innerHTML = origHtml;
          dlBtn.classList.remove('downloading');
          dlBtn._isDownloading = false;
        }
      } catch (err) {
        console.error('[IG Video Controller Download] Error:', err);
        video.removeAttribute('data-ig-target-video');
        dlBtn.innerHTML = origHtml;
        dlBtn.classList.remove('downloading');
        dlBtn._isDownloading = false;
      }
    });

    const onPlay = () => {
      playBtn.innerHTML = SVG_PAUSE;
      controller.classList.remove('is-paused');
      ensureVideoUnmuted(video);
      showControls();
      startTicker();
    };

    const onPause = () => {
      playBtn.innerHTML = SVG_PLAY;
      controller.classList.add('is-paused');
      controller.classList.add('is-active');
      stopTicker();
      updateProgressUI();
    };

    const onEnded = () => {
      playBtn.innerHTML = SVG_PLAY;
      controller.classList.add('is-paused');
      controller.classList.add('is-active');
      stopTicker();
      updateProgressUI();
    };

    let previousVideoTime = video.currentTime || 0;
    const onTimeUpdate = () => {
      const currentTime = video.currentTime || 0;
      const duration = video.duration;
      const loopedToStart = duration > 0 && previousVideoTime > duration - 0.75 && currentTime < 0.75;
      previousVideoTime = currentTime;
      if (loopedToStart && video._igtAudioIntent && !video._userMuted) {
        const restoreAudio = () => {
          if (!video.isConnected || !video._igtAudioIntent || video._userMuted) return;
          if (getPlayingDialogVideo() && !video.closest('[role="dialog"]') && !isStudioOrModalVideo(video)) return;
          if (video.muted || video.volume === 0) {
            video.muted = false;
            video.volume = savedVolume > 0 ? savedVolume : (config.volume || 0.8);
          }
        };
        restoreAudio();
      }
      if (video.paused || !rafTicker) {
        updateProgressUI();
      }
    };
    video.addEventListener('timeupdate', onTimeUpdate);
    video.addEventListener('progress', updateProgressUI);
    video.addEventListener('loadedmetadata', updateProgressUI);
    video.addEventListener('durationchange', updateProgressUI);
    video.addEventListener('play', onPlay);
    video.addEventListener('pause', onPause);
    video.addEventListener('ended', onEnded);
    video.addEventListener('volumechange', updateVolumeUI);
    // DỌN DẸP SẠCH SẼ TẤT CẢ EVENT LISTENER KHI VIDEO RA KHỎI VIEWPORT HOẶC BỊ HỦY (CHỐNG LEAK RAM)
    video._controllerCleanup = () => {
      stopTicker();
      if (isDragging) {
        onScrubEnd();
      }
      window.removeEventListener('pointermove', onScrubMove, true);
      window.removeEventListener('pointerup', onScrubEnd, true);
      window.removeEventListener('pointercancel', onScrubEnd, true);
      window.removeEventListener('mouseup', onScrubEnd, true);
      window.removeEventListener('blur', onScrubEnd, true);
      video.removeEventListener('timeupdate', onTimeUpdate);
      video.removeEventListener('progress', updateProgressUI);
      video.removeEventListener('loadedmetadata', updateProgressUI);
      video.removeEventListener('durationchange', updateProgressUI);
      video.removeEventListener('play', onPlay);
      video.removeEventListener('pause', onPause);
      video.removeEventListener('ended', onEnded);
      video.removeEventListener('volumechange', updateVolumeUI);
      video.removeEventListener('pointerenter', showControls);
      video.removeEventListener('pointermove', showControls);
      video.removeEventListener('pointerleave', hideControlsImmediate);
      container.removeEventListener('pointerenter', showControls);
      container.removeEventListener('pointermove', showControls);
      container.removeEventListener('pointerleave', hideControlsImmediate);
      controller.removeEventListener('pointerenter', showControls);
      controller.removeEventListener('pointermove', showControls);
      controller.removeEventListener('pointerleave', hideControlsImmediate);
      clearTimeout(hideTimer);
    };

    ensureVideoUnmuted(video);
    if (!video.paused) {
      startTicker();
    } else {
      controller.classList.add('is-paused');
      controller.classList.add('is-active');
    }
    updateProgressUI();
    updateVolumeUI();
  }

  // GLOBAL FULLSCREEN LISTENER (Chỉ đăng ký 1 lần duy nhất, không nhân bản theo từng video)
  const onGlobalFullscreenChange = () => {
    const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
    document.querySelectorAll('.ig-vctl-fullscreen-btn').forEach(btn => {
      const isFs = Boolean(fsEl && (fsEl.contains(btn) || btn.closest(fsEl.tagName)));
      btn.innerHTML = isFs ? SVG_FULLSCREEN_EXIT : SVG_FULLSCREEN;
      btn.title = isFs ? (IGT_I18N.t("VI_0308")) : (IGT_I18N.t("VI_0306"));
    });
    if (fsEl && fsEl.getAttribute('data-ig-vctl-container') === 'true') {
      const vid = fsEl.querySelector('video');
      if (vid) {
        vid.style.setProperty('object-fit', 'contain', 'important');
      }
    }
  };
  document.addEventListener('fullscreenchange', onGlobalFullscreenChange);
  document.addEventListener('webkitfullscreenchange', onGlobalFullscreenChange);

  // VIRTUAL SCROLLING OBSERVER CHO VIDEO (CHỈ GẮN CONTROLLER CHO VIDEO ĐANG Ở TRONG VIEWPORT)
  const videoIntersectionObserver = (typeof IntersectionObserver !== 'undefined')
    ? new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        const video = entry.target;
        if (entry.isIntersecting) {
          if (!video._hasCustomController && video.isConnected) {
            attachVideoController(video);
          }
        } else {
          // Reel mở trực tiếp có thể nằm trong vùng cuộn riêng; không tháo controller chỉ vì IO báo ngoài viewport.
          if (/^\/reels?\//.test(window.location.pathname)) return;
          // Khi video cuộn ra xa khỏi màn hình -> tháo gỡ controller giải phóng RAM tức thì!
          if (video._hasCustomController) {
            detachVideoController(video);
          }
        }
      });
    }, {
      rootMargin: '250px 0px 250px 0px',
      threshold: 0.05
    })
    : null;

  function attachDirectReelVideoController(video) {
    if (!video || !video.isConnected || video._hasCustomController) return;
    if (!video._igtDirectControllerReadyHandler) {
      video._igtDirectControllerReadyHandler = () => {
        if (video.isConnected && !video._hasCustomController) attachVideoController(video);
      };
      ['loadedmetadata', 'loadeddata', 'canplay', 'playing'].forEach(eventName => {
        video.addEventListener(eventName, video._igtDirectControllerReadyHandler);
      });
    }

    attachVideoController(video);
    if (!video._hasCustomController && !video._igtDirectControllerRetryTimer) {
      video._igtDirectControllerRetryTimer = setTimeout(() => {
        video._igtDirectControllerRetryTimer = null;
        if (video.isConnected && !video._hasCustomController) attachVideoController(video);
      }, 250);
    }
  }

  function scanAndAttachVideoControllers() {
    if (window.location.pathname.includes('/stories/')) {
      return;
    }

    hideNativeAudioWidgets();

    const isDirectReelPage = /^\/reels?\//.test(window.location.pathname);
    const videos = document.querySelectorAll('video');
    for (let i = 0; i < videos.length; i++) {
      const video = videos[i];
      if (video._isObservedByController) {
        if (video._hasCustomController && !video.isConnected) {
          detachVideoController(video);
        }
        if (isDirectReelPage && video.isConnected && !video._hasCustomController) {
          attachDirectReelVideoController(video);
        }
        continue;
      }

      if ((!isDirectReelPage && (video.closest('header') || video.closest('nav') || video.closest('aside'))) || isStudioOrModalVideo(video)) continue;

      video._isObservedByController = true;
      if (isDirectReelPage) {
        attachDirectReelVideoController(video);
      } else if (videoIntersectionObserver) {
        videoIntersectionObserver.observe(video);
      } else {
        attachVideoController(video);
      }
    }
  }

  // Ẩn nút Loa mặc định trong Header Story (do đã auto phát âm thanh/nhạc)
  function hideStorySpeakerButtons() {
    document.querySelectorAll('header button, div[role="dialog"] button, section header button, div[role="button"]').forEach(btn => {
      if (btn.classList.contains('ig-story-download-btn') || btn.classList.contains('ig-vctl-btn')) return;
      const rect = btn.getBoundingClientRect();
      if (rect.top >= 0 && rect.top < 240 && rect.width >= 10 && rect.height >= 10) {
        const aria = (btn.getAttribute('aria-label') || '').toLowerCase();
        const svgAria = (btn.querySelector('svg')?.getAttribute('aria-label') || '').toLowerCase();
        const title = (btn.getAttribute('title') || '').toLowerCase();
        const label = `${aria} ${svgAria} ${title}`;
        if (/audio|mute|sound|tiếng|âm thanh|loa/i.test(label)) {
          btn.style.setProperty('display', 'none', 'important');
          btn.style.setProperty('visibility', 'hidden', 'important');
          btn.style.setProperty('opacity', '0', 'important');
          btn.style.setProperty('pointer-events', 'none', 'important');
          btn.setAttribute('data-ig-story-speaker-hidden', 'true');
        }
      }
    });
  }

  // --- 8.1. THANH TRƯỢT STORY & HIGHLIGHTS (v2.5.0 - Thanh đỉnh sát viền mép trên cùng của Story) ---
  let activeStoryScrubber = null;

  function scanAndAttachStoryScrubber() {
    // 1. Dọn dẹp triệt để bất kỳ thanh đáy cũ và badge cũ nếu còn sót lại
    const oldBar = document.querySelector('.ig-story-scrubber-bar');
    if (oldBar) oldBar.remove();
    const oldTopTime = document.querySelector('.ig-story-top-time');
    if (oldTopTime) oldTopTime.remove();

    if (!window.location.pathname.includes('/stories/')) {
      if (activeStoryScrubber) {
        if (activeStoryScrubber.cleanup) activeStoryScrubber.cleanup();
        activeStoryScrubber = null;
      }
      const t = document.querySelector('.ig-story-header-time');
      if (t) t.remove();
      const topBar = document.querySelector('.ig-story-top-progress-bar');
      if (topBar) topBar.remove();
      return;
    }

    hideStorySpeakerButtons();

    const storyVideo = getActiveStoryVideo();
    if (!storyVideo) {
      const t = document.querySelector('.ig-story-header-time');
      if (t) t.style.display = 'none';
      const topBar = document.querySelector('.ig-story-top-progress-bar');
      if (topBar) topBar.style.display = 'none';
      return;
    }

    ensureVideoUnmuted(storyVideo);

    const progressContainer = findStoryProgressBarContainer();
    if (!progressContainer) return;

    const currentSlideIndex = getActiveStorySlideIndex();

    // Nếu đã gắn đúng video, progress container và slide index này thì chỉ cập nhật UI
    if (activeStoryScrubber &&
        activeStoryScrubber.video === storyVideo &&
        activeStoryScrubber.container === progressContainer &&
        activeStoryScrubber.slideIndex === currentSlideIndex) {
      if (activeStoryScrubber.updateUI) activeStoryScrubber.updateUI();
      return;
    }

    // Nếu video hoặc slide thay đổi -> gỡ bỏ listener cũ
    if (activeStoryScrubber?.cleanup) {
      activeStoryScrubber.cleanup();
    }

    // 2. Trả nguyên vạch - - - - gốc của Instagram về vị trí tự nhiên bên dưới
    progressContainer.classList.remove('ig-story-native-progress-hidden');
    progressContainer.style.removeProperty('display');
    progressContainer.style.removeProperty('visibility');
    progressContainer.style.removeProperty('opacity');
    progressContainer.style.removeProperty('height');
    progressContainer.style.removeProperty('position');
    progressContainer.style.removeProperty('top');
    progressContainer.style.removeProperty('margin-top');

    // 3. Đưa thanh tiến trình custom lên trên sát hẳn mép viền đỉnh của Story (top: 0)
    let topBar = document.querySelector('.ig-story-top-progress-bar');
    if (!topBar) {
      topBar = document.createElement('div');
      topBar.className = 'ig-story-top-progress-bar';
      topBar.title = (IGT_I18N.t("VI_0309"));
      topBar.innerHTML = `
        <div class="ig-story-top-track">
          <div class="ig-story-top-hover"></div>
          <div class="ig-story-top-fill"></div>
          <div class="ig-story-top-thumb"></div>
        </div>
        <div class="ig-story-top-tooltip">0:00</div>
      `;
    }
    topBar.style.display = 'flex';

    // Gắn trực tiếp lên container header của Story (vùng <div class="xoqlrxr...">)
    const targetHeader = progressContainer.closest('.xoqlrxr, [class*="xoqlrxr"]') ||
                         progressContainer.parentElement?.parentElement ||
                         progressContainer.parentElement;

    if (targetHeader) {
      const cs = window.getComputedStyle(targetHeader);
      if (cs.position === 'static') {
        targetHeader.style.setProperty('position', 'relative', 'important');
      }
      if (topBar.parentElement !== targetHeader) {
        targetHeader.appendChild(topBar);
      }
    }

    const track = topBar.querySelector('.ig-story-top-track');
    const hover = topBar.querySelector('.ig-story-top-hover');
    const fill = topBar.querySelector('.ig-story-top-fill');
    const thumb = topBar.querySelector('.ig-story-top-thumb');
    const tooltip = topBar.querySelector('.ig-story-top-tooltip');

    hideStorySpeakerButtons();

    // 5. Hiển thị thời gian trực tiếp trong hàng Action Header Story (nằm trước nút Play/Pause)
    const attachHeaderTime = () => {
      hideStorySpeakerButtons();
      const controls = findStoryControlsContainer();
      if (!controls || !controls.parent) return null;

      let timeEl = controls.parent.querySelector('.ig-story-header-time');
      if (!timeEl) {
        timeEl = document.createElement('div');
        timeEl.className = 'ig-story-header-time';
        timeEl.innerHTML = `<span class="ig-story-sc-cur">0:00</span><span class="ig-story-sc-sep">/</span><span class="ig-story-sc-dur">0:00</span>`;
      }

      // Đưa time vào trước nút Pause (hoặc trước Download / Options)
      const anchor = (controls.pauseBtn && controls.pauseBtn.parentElement === controls.parent) ? controls.pauseBtn :
                     (controls.optionsBtn && controls.optionsBtn.parentElement === controls.parent) ? controls.optionsBtn :
                     controls.parent.querySelector('.ig-story-download-btn') || controls.parent.firstElementChild;

      if (anchor && anchor !== timeEl) {
        if (timeEl.nextSibling !== anchor) {
          controls.parent.insertBefore(timeEl, anchor);
        }
      } else if (timeEl.parentElement !== controls.parent) {
        controls.parent.prepend(timeEl);
      }

      timeEl.style.display = 'inline-flex';
      return timeEl;
    };

    const timeBadge = attachHeaderTime();
    const curEl = timeBadge?.querySelector('.ig-story-sc-cur');
    const durEl = timeBadge?.querySelector('.ig-story-sc-dur');

    let isDraggingStory = false;

    // 6. Xử lý thao tác kéo hoặc bấm tua trên thanh đỉnh chuyên biệt
    const applyScrub = (clientX) => {
      const trackRect = track.getBoundingClientRect();
      if (trackRect.width <= 0) return;
      const rawPct = (clientX - trackRect.left) / trackRect.width;
      const pct = Math.max(0, Math.min(0.995, rawPct));
      const dur = storyVideo.duration || 0;
      if (dur > 0) {
        storyVideo.currentTime = pct * dur;
      }
      const pct100 = (pct * 100).toFixed(2) + '%';
      if (fill) fill.style.setProperty('width', pct100, 'important');
      if (thumb) thumb.style.setProperty('left', pct100, 'important');
      if (tooltip) {
        tooltip.style.setProperty('left', pct100, 'important');
        tooltip.textContent = formatTime(pct * dur);
        tooltip.style.opacity = '1';
      }
      const badge = attachHeaderTime();
      const currentCurEl = badge?.querySelector('.ig-story-sc-cur') || curEl;
      if (currentCurEl) currentCurEl.textContent = formatTime(pct * dur);
    };

    const onPointerDown = (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      e.stopPropagation();
      e.stopImmediatePropagation();
      e.preventDefault();

      isDraggingStory = true;
      topBar.classList.add('is-dragging');
      applyScrub(e.clientX);

      const onPointerMove = (moveEvt) => {
        if (!isDraggingStory) return;
        if (moveEvt.buttons === 0 || (moveEvt.buttons !== undefined && (moveEvt.buttons & 1) === 0)) {
          onPointerUp(moveEvt);
          return;
        }
        applyScrub(moveEvt.clientX);
      };

      const onPointerUp = () => {
        if (!isDraggingStory) return;
        isDraggingStory = false;
        topBar.classList.remove('is-dragging');
        if (tooltip && !topBar.matches(':hover')) tooltip.style.opacity = '0';
        window.removeEventListener('pointermove', onPointerMove, true);
        window.removeEventListener('pointerup', onPointerUp, true);
        window.removeEventListener('pointercancel', onPointerUp, true);
        window.removeEventListener('mouseup', onPointerUp, true);
        window.removeEventListener('blur', onPointerUp, true);
      };

      window.addEventListener('pointermove', onPointerMove, true);
      window.addEventListener('pointerup', onPointerUp, true);
      window.addEventListener('pointercancel', onPointerUp, true);
      window.addEventListener('mouseup', onPointerUp, true);
      window.addEventListener('blur', onPointerUp, true);
    };

    const onPointerHoverMove = (e) => {
      if (isDraggingStory) return;
      const trackRect = track.getBoundingClientRect();
      if (trackRect.width <= 0) return;
      const rawPct = (e.clientX - trackRect.left) / trackRect.width;
      const pct = Math.max(0, Math.min(1, rawPct));
      const dur = storyVideo.duration || 0;
      const pct100 = (pct * 100).toFixed(2) + '%';
      if (hover) hover.style.setProperty('width', pct100, 'important');
      if (tooltip) {
        tooltip.style.setProperty('left', pct100, 'important');
        tooltip.textContent = formatTime(pct * dur);
        tooltip.style.opacity = '1';
      }
    };

    const onPointerLeave = () => {
      if (!isDraggingStory) {
        if (hover) hover.style.setProperty('width', '0%', 'important');
        if (tooltip) tooltip.style.opacity = '0';
      }
    };

    const stopCapture = (e) => {
      e.stopPropagation();
      e.stopImmediatePropagation();
      e.preventDefault();
    };

    topBar.addEventListener('pointerdown', onPointerDown, true);
    topBar.addEventListener('mousedown', stopCapture, true);
    topBar.addEventListener('click', stopCapture, true);
    topBar.addEventListener('pointermove', onPointerHoverMove);
    topBar.addEventListener('pointerleave', onPointerLeave);

    const updateStoryUI = () => {
      const latestSlideIdx = getActiveStorySlideIndex();
      if (latestSlideIdx !== currentSlideIndex) {
        scanAndAttachStoryScrubber();
        return;
      }

      if (isDraggingStory) return;
      const cur = storyVideo.currentTime || 0;
      const dur = storyVideo.duration || 0;
      const pct = dur > 0 ? Math.min(100, Math.max(0, (cur / dur) * 100)) : 0;
      const pctStr = `${pct.toFixed(2)}%`;

      if (fill) fill.style.setProperty('width', pctStr, 'important');
      if (thumb) thumb.style.setProperty('left', pctStr, 'important');

      const badge = attachHeaderTime();
      const currentCurEl = badge?.querySelector('.ig-story-sc-cur') || curEl;
      const currentDurEl = badge?.querySelector('.ig-story-sc-dur') || durEl;

      if (currentCurEl) currentCurEl.textContent = formatTime(cur);
      if (currentDurEl && dur > 0) currentDurEl.textContent = formatTime(dur);
    };

    let storyRafTicker = null;
    let lastStoryTick = 0;
    const startStoryTicker = () => {
      stopStoryTicker();
      const tick = (now) => {
        if (!storyVideo.paused && !storyVideo.ended) {
          if (!lastStoryTick || (now - lastStoryTick >= 80)) {
            lastStoryTick = now;
            updateStoryUI();
          }
          storyRafTicker = requestAnimationFrame(tick);
        }
      };
      storyRafTicker = requestAnimationFrame(tick);
    };
    const stopStoryTicker = () => {
      if (storyRafTicker) {
        cancelAnimationFrame(storyRafTicker);
        storyRafTicker = null;
      }
    };

    const onStoryPlay = () => startStoryTicker();
    const onStoryPause = () => {
      stopStoryTicker();
      updateStoryUI();
    };

    storyVideo.addEventListener('play', onStoryPlay);
    storyVideo.addEventListener('pause', onStoryPause);
    storyVideo.addEventListener('ended', onStoryPause);
    storyVideo.addEventListener('timeupdate', () => {
      if (storyVideo.paused || !storyRafTicker) updateStoryUI();
    });
    storyVideo.addEventListener('loadedmetadata', updateStoryUI);
    storyVideo.addEventListener('durationchange', updateStoryUI);

    if (!storyVideo.paused) {
      startStoryTicker();
    }

    activeStoryScrubber = {
      video: storyVideo,
      container: progressContainer,
      slideIndex: currentSlideIndex,
      updateUI: updateStoryUI,
      cleanup: () => {
        stopStoryTicker();
        storyVideo.removeEventListener('play', onStoryPlay);
        storyVideo.removeEventListener('pause', onStoryPause);
        storyVideo.removeEventListener('ended', onStoryPause);
        storyVideo.removeEventListener('timeupdate', updateStoryUI);
        storyVideo.removeEventListener('loadedmetadata', updateStoryUI);
        storyVideo.removeEventListener('durationchange', updateStoryUI);

        topBar.removeEventListener('pointerdown', onPointerDown, true);
        topBar.removeEventListener('mousedown', stopCapture, true);
        topBar.removeEventListener('click', stopCapture, true);
        topBar.removeEventListener('pointermove', onPointerHoverMove);
        topBar.removeEventListener('pointerleave', onPointerLeave);

        progressContainer.classList.remove('ig-story-native-progress-hidden');
        progressContainer.style.removeProperty('position');
        progressContainer.style.removeProperty('top');
        progressContainer.style.removeProperty('margin-top');
        if (topBar) topBar.style.display = 'none';

        const timeElem = document.querySelector('.ig-story-header-time');
        if (timeElem) timeElem.style.display = 'none';
      }
    };

    updateStoryUI();
  }

  // LẮNG NGHE SỰ KIỆN PHÁT CỦA MỌI VIDEO TRÊN TRANG ĐỂ TỰ ĐỘNG BẬT TIẾNG (Feed, Reels, Dialog, Stories)
  document.addEventListener('play', (e) => {
    if (e.target && e.target.tagName === 'VIDEO') {
      const video = e.target;
      if (!isStudioOrModalVideo(video)) {
        if (blockOldExplorePreview(video)) {
          video.pause();
          return;
        }
        const dialog = getActivePostDialog();
        if (dialog && !dialog.contains(video)) {
          video.pause();
          return;
        }
        pauseVideosBehindPostDialog();
        if (video.closest('[role="dialog"]')) {
          document.querySelectorAll('video').forEach(other => {
            if (other !== video && !other.paused && !other.closest('[role="dialog"]') && !isStudioOrModalVideo(other)) {
              other.pause();
            }
          });
        } else if (getPlayingDialogVideo()) {
          video.pause();
          return;
        }
      }
      ensureVideoUnmuted(e.target);
    }
  }, { capture: true, passive: true });

  document.addEventListener('playing', (e) => {
    if (e.target && e.target.tagName === 'VIDEO') {
      ensureVideoUnmuted(e.target, true);
    }
  }, { capture: true, passive: true });

  // Instagram đôi khi mute lại video khi chuyển Reel; khôi phục âm thanh đang có chủ đích
  // trên video đã chạy, đồng thời không can thiệp nếu người dùng đã tự mute video đó.
  document.addEventListener('volumechange', (e) => {
    const video = e.target;
    if (!video || video.tagName !== 'VIDEO' || video.paused || video._userMuted) return;
    if (isStoryOrHighlightVideo(video)) {
      ensureVideoUnmuted(video, true);
      return;
    }
    if (!isSoundSessionActive || !video._igtAudioIntent) return;
    ensureVideoUnmuted(video, true);
  }, { capture: true, passive: true });

  // Đảm bảo kích hoạt âm thanh ngay khi người dùng tương tác lần đầu trên trang
  const onUserGesture = (event) => {
    const target = event?.target;
    if (isSoundSessionActive && !target?.closest?.('.ig-video-controller')) {
      preparePreloadedReelAudio();
    }
    document.querySelectorAll('video').forEach(vid => {
      if (!vid.paused && !vid._userMuted) {
        ensureVideoUnmuted(vid);
      }
    });
  };
  window.addEventListener('pointerdown', onUserGesture, { capture: true, passive: true });
  window.addEventListener('keydown', onUserGesture, { capture: true, passive: true });

  // --- 7.2. DOWNLOAD CHO INSTAGRAM STORIES ---
  function getBestImageUrl(img) {
    if (!img) return null;
    if (img.srcset) {
      const parts = img.srcset.split(',').map(s => s.trim().split(' '));
      const sorted = parts.sort((a, b) => parseInt(b[1] || '0') - parseInt(a[1] || '0'));
      if (sorted[0] && sorted[0][0]) return sorted[0][0];
    }
    return img.currentSrc || img.src || null;
  }

  // Tìm container chứa các vạch tiến trình (progress bar) trên Stories / Highlights
  function findStoryProgressBarContainer() {
    const existing = document.querySelector('[data-ig-story-progress="true"]');
    if (existing && existing.isConnected) return existing;

    const allDivs = Array.from(document.body.querySelectorAll('div')).filter(d => {
      if (d.closest('.ig-video-controller, .ig-music-feed-bar, .ig-story-scrubber-bar, .ig-story-top-progress-bar')) return false;
      const count = d.children.length;
      if (count < 1 || count > 100) return false;
      const r = d.getBoundingClientRect();
      // Vạch tiến trình Story luôn nằm ở đỉnh (top <= 140px) và có chiều cao mảnh (height <= 25px)
      if (r.top < 0 || r.top > 140) return false;
      if (r.width < 120 || r.height > 25 || r.height < 1) return false;
      if (count > 1) {
        const c0 = d.children[0].getBoundingClientRect();
        const c1 = d.children[1].getBoundingClientRect();
        return c1.left > c0.left;
      }
      const c0 = d.children[0].getBoundingClientRect();
      return c0.width > 80 && c0.height <= 25;
    });

    if (allDivs.length === 0) return null;
    allDivs.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
    return allDivs[0];
  }

  // Xác định số thứ tự (index) của Slide Story / Highlight đang xem dựa vào thanh tiến trình
  function getActiveStorySlideIndex() {
    const container = findStoryProgressBarContainer();
    if (!container) return 0;

    const segments = Array.from(container.children);
    const total = segments.length;
    if (total <= 1) return 0;

    // 1. Quy tắc Instagram: Segment đang active DUY NHẤT chứa thẻ con (thanh fill tiến trình đang chạy)
    const segmentsWithChild = [];
    for (let i = 0; i < total; i++) {
      if (segments[i].firstElementChild !== null || segments[i].children.length > 0) {
        segmentsWithChild.push(i);
      }
    }
    if (segmentsWithChild.length === 1) {
      return segmentsWithChild[0];
    }
    if (segmentsWithChild.length > 1) {
      // Nếu có nhiều vạch có thẻ con (vạch đã qua vẫn giữ element), tìm vạch đang animate (0 < scale < 0.999)
      for (const idx of segmentsWithChild) {
        const seg = segments[idx];
        const fill = seg.firstElementChild || seg;
        const inlineStyle = (fill.getAttribute('style') || '') + (seg.getAttribute('style') || '');
        const m = inlineStyle.match(/scaleX\(([0-9.]+)\)/i) || inlineStyle.match(/width:\s*([0-9.]+)%/i);
        if (m) {
          const val = parseFloat(m[1]);
          const norm = inlineStyle.includes('%') ? val / 100 : val;
          if (norm > 0.005 && norm < 0.995) return idx;
        }
      }
      return segmentsWithChild[segmentsWithChild.length - 1];
    }

    // 2. Dự phòng: Quét inline style / transform scaleX nếu không tìm thấy thẻ con
    for (let i = 0; i < total; i++) {
      const seg = segments[i];
      const fill = seg.firstElementChild || seg;
      const inlineStyle = (fill.getAttribute('style') || '') + (seg.getAttribute('style') || '');
      const m = inlineStyle.match(/scaleX\(([0-9.]+)\)/i) || inlineStyle.match(/width:\s*([0-9.]+)%/i);
      if (m) {
        const val = parseFloat(m[1]);
        const norm = inlineStyle.includes('%') ? val / 100 : val;
        if (norm > 0.005 && norm < 0.995) return i;
      }
      try {
        const cs = window.getComputedStyle(fill);
        const tr = cs.transform;
        if (tr && tr.startsWith('matrix')) {
          const match = tr.match(/matrix\(([0-9.-]+)/);
          if (match) {
            const scale = parseFloat(match[1]);
            if (scale > 0.005 && scale < 0.995) return i;
          }
        }
      } catch (_) { }
    }

    return 0;
  }

  // Kiểm tra xem Story đang xem có gắn sticker bài hát / âm thanh hay không
  function hasStoryMusicInHeader() {
    const header = document.querySelector('header');
    if (!header) return false;
    if (header.querySelector('a[href*="/audio/"], a[href*="/music/"], a[href*="/explore/audio/"]')) {
      return true;
    }
    const headerText = (header.textContent || '').toLowerCase();
    if (headerText.includes('♪') || headerText.includes('♫')) {
      return true;
    }
    const audioSvgs = header.querySelectorAll('svg[aria-label*="audio" i], svg[aria-label*="âm thanh" i], svg[aria-label*="music" i], svg[aria-label*="nhạc" i]');
    if (audioSvgs.length > 0) return true;
    return false;
  }

  // Tìm phần tử Ảnh của Story đang hiển thị ở TRUNG TÂM màn hình
  function getActiveStoryImage() {
    const screenCenterX = window.innerWidth / 2;

    const images = Array.from(document.querySelectorAll('img')).filter(img => {
      // 1. Loại trừ ảnh trong header, nav, aside (avatar, icon, navigation)
      if (img.closest('header') || img.closest('nav') || img.closest('aside')) return false;

      // 2. Không ẩn
      const style = window.getComputedStyle(img);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;

      // 3. Phải có kích thước lớn của Story (ảnh chính story luôn rộng > 120 và cao > 160)
      const r = img.getBoundingClientRect();
      const hasSize = (r.width >= 120 && r.height >= 160) || (img.naturalWidth >= 200 && img.naturalHeight >= 200);
      if (!hasSize) return false;

      // 4. Phải nằm trong viewport
      const inViewport = r.top < window.innerHeight && r.bottom > 0 && r.left < window.innerWidth && r.right > 0;
      if (!inViewport) return false;

      // 5. Phải có src hợp lệ
      return Boolean(img.currentSrc || img.src || img.srcset);
    });

    if (images.length === 0) return null;

    // Lấy ảnh có vị trí gần trung tâm màn hình nhất, nếu tương đương lấy ảnh có diện tích lớn nhất
    images.sort((a, b) => {
      const rA = a.getBoundingClientRect();
      const rB = b.getBoundingClientRect();
      const distA = Math.abs((rA.left + rA.width / 2) - screenCenterX);
      const distB = Math.abs((rB.left + rB.width / 2) - screenCenterX);
      if (Math.abs(distA - distB) > 80) return distA - distB;
      return (rB.width * rB.height) - (rA.width * rA.height);
    });

    return images[0];
  }

  // Tìm phần tử Video của Story đang hiển thị ở TRUNG TÂM màn hình
  function getActiveStoryVideo() {
    const screenCenterX = window.innerWidth / 2;

    const videos = Array.from(document.querySelectorAll('video')).filter(v => {
      if (isStudioOrModalVideo(v)) return false;
      const style = window.getComputedStyle(v);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;

      const r = v.getBoundingClientRect();
      if (r.width < 120 || r.height < 160) return false;

      const inViewport = r.top < window.innerHeight && r.bottom > 0 && r.left < window.innerWidth && r.right > 0;
      return inViewport;
    });

    if (videos.length === 0) return null;

    videos.sort((a, b) => {
      if (!a.paused && b.paused) return -1;
      if (a.paused && !b.paused) return 1;
      const rA = a.getBoundingClientRect();
      const rB = b.getBoundingClientRect();
      const distA = Math.abs((rA.left + rA.width / 2) - screenCenterX);
      const distB = Math.abs((rB.left + rB.width / 2) - screenCenterX);
      if (Math.abs(distA - distB) > 80) return distA - distB;
      return (rB.width * rB.height) - (rA.width * rA.height);
    });

    return videos[0];
  }

  // Định vị chính xác media (ảnh hoặc video) của Story ĐANG HIỂN THỊ TRÊN MÀN HÌNH
  function getActiveStoryMediaElement(btn) {
    if (!btn) return null;

    // 1. Quét tìm thẻ <video> đang hiển thị trong Story (kể cả đang play hay pause)
    const visibleVideos = Array.from(document.querySelectorAll('video')).filter(v => {
      const style = window.getComputedStyle(v);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      const r = v.getBoundingClientRect();
      const inView = r.width > 120 && r.height > 180 && r.top < window.innerHeight && r.bottom > 0;
      const hasSrc = Boolean(v.currentSrc || v.src);
      return inView && hasSrc;
    });

    if (visibleVideos.length > 0) {
      visibleVideos.sort((a, b) => {
        if (!a.paused && b.paused) return -1;
        if (a.paused && !b.paused) return 1;
        const rA = a.getBoundingClientRect();
        const rB = b.getBoundingClientRect();
        return (rB.width * rB.height) - (rA.width * rA.height);
      });
      return { type: 'video', el: visibleVideos[0] };
    }

    // 2. Nếu KHÔNG CÓ video trong viewport -> Quét tìm thẻ <img> đang hiển thị
    const visibleImages = Array.from(document.querySelectorAll('img')).filter(img => {
      if (img.closest('header') || img.closest('nav') || img.closest('aside')) return false;
      const style = window.getComputedStyle(img);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      const r = img.getBoundingClientRect();
      const inView = r.width > 120 && r.height > 180 && r.top < window.innerHeight && r.bottom > 0;
      const hasSize = (img.naturalWidth > 150 || r.width > 150) && (img.naturalHeight > 150 || r.height > 180);
      const hasSrc = Boolean(img.currentSrc || img.src || img.srcset);
      return inView && hasSize && hasSrc;
    });

    if (visibleImages.length > 0) {
      visibleImages.sort((a, b) => (b.naturalWidth * b.naturalHeight) - (a.naturalWidth * a.naturalHeight));
      return { type: 'image', el: visibleImages[0] };
    }

    return null;
  }

  function isDashAudioUrl(url) {
    if (!url || typeof url !== 'string') return false;
    if (
      url.includes('_audio') ||
      url.includes('dash_ln_heaac') ||
      url.includes('audio_dashinit') ||
      url.includes('dash_baseline_0_a') ||
      url.includes('baseline_0_a') ||
      url.includes('dash_r2evaac') ||
      url.includes('dash_r1gen2aac') ||
      url.includes('dash_aac') ||
      url.includes('heaac') ||
      url.includes('/audio/') ||
      url.includes('audio/mp4') ||
      url.includes('t39.1172') ||
      url.includes('/1172-') ||
      url.includes('audio_asset') ||
      url.includes('music_asset') ||
      url.includes('sound_asset')
    ) {
      return true;
    }
    const efgMatch = url.match(/[?&]efg=([a-zA-Z0-9_\-=]+)/);
    if (efgMatch) {
      try {
        const decoded = atob(efgMatch[1].replace(/-/g, '+').replace(/_/g, '/'));
        if (
          decoded.includes('audio') ||
          decoded.includes('dash_ln_heaac') ||
          decoded.includes('baseline_0_a') ||
          decoded.includes('dash_aac') ||
          decoded.includes('heaac')
        ) {
          return true;
        }
      } catch (_) { }
    }
    return false;
  }

  async function handleStoryDownload(btn) {
    if (btn._isDownloading) return;
    btn._isDownloading = true;

    const originalHtml = btn.innerHTML;
    btn.innerHTML = SVG_SPINNER;
    btn.classList.add('downloading');

    try {
      const path = window.location.pathname;
      let reelId = '';
      let username = '';
      let storyId = '';

      const highlightMatch = path.match(/\/stories\/highlights\/([^\/]+)/);
      if (highlightMatch) {
        reelId = highlightMatch[1];
        username = 'highlight';
      } else {
        const storyMatch = path.match(/\/stories\/([^\/]+)(?:\/(\d+))?/);
        if (storyMatch) {
          username = storyMatch[1];
          storyId = storyMatch[2] || '';
          reelId = username;
        }
      }

      if (!username || username === 'stories' || username === 'highlights' || username === 'highlight') {
        const header = btn.closest('header') || document.querySelector('header');
        if (header) {
          const userLinks = Array.from(header.querySelectorAll('a[href^="/"]'));
          for (const a of userLinks) {
            const href = a.getAttribute('href') || '';
            const m = href.match(/^\/([A-Za-z0-9._]+)\/?$/);
            if (m && m[1] && !['stories', 'explore', 'reels', 'direct', 'p'].includes(m[1].toLowerCase())) {
              username = m[1];
              break;
            }
          }
          if (!username || username === 'highlight' || username === 'stories' || username === 'highlights') {
            const userEl = header.querySelector('h2, span[dir="auto"], div[dir="auto"]');
            if (userEl && userEl.textContent.trim()) {
              username = userEl.textContent.trim().replace(/^@/, '');
            }
          }
        }
        if (!username || username === 'stories' || username === 'highlights' || username === 'highlight') {
          username = 'story';
        }
      }

      const timestamp = Date.now();
      const slideIndex = getActiveStorySlideIndex();

      // =========================================================================
      // BƯỚC 1: TRUY VẤN MEDIA TỪ INJECTED.JS (CHÍNH XÁC NHẤT THEO API & FIBER)
      // =========================================================================
      const activeVid = getActiveStoryVideo();
      if (activeVid) activeVid.setAttribute('data-ig-target-story-video', 'true');

      let mediaResult = await new Promise((resolve) => {
        const onResult = (e) => {
          window.removeEventListener('__IG_ACTIVE_STORY_MEDIA_RESULT__', onResult);
          resolve(e.detail);
        };
        window.addEventListener('__IG_ACTIVE_STORY_MEDIA_RESULT__', onResult);
        setTimeout(() => {
          window.removeEventListener('__IG_ACTIVE_STORY_MEDIA_RESULT__', onResult);
          resolve(null);
        }, 2500);

        window.dispatchEvent(new CustomEvent('__IG_GET_ACTIVE_STORY_MEDIA__', {
          detail: { reelId, username, storyId, slideIndex }
        }));
      });
      if (activeVid) activeVid.removeAttribute('data-ig-target-story-video');

      // =========================================================================
      // BƯỚC 1: XỬ LÝ KẾT QUẢ TỪ INJECTED.JS (CHÍNH XÁC NHẤT)
      // =========================================================================
      if (mediaResult) {
        const user = mediaResult.user || username;
        const videoUrl = mediaResult.videoUrl || (mediaResult.type === 'video' ? mediaResult.url : null);
        const imageUrl = mediaResult.imageUrl || (mediaResult.type === 'image' ? mediaResult.url : null);

        const ok = await downloadStoryMedia({
          videoUrl,
          imageUrl,
          username: user,
          timestamp
        });
        if (ok) {
          showDownloadSuccess(btn, originalHtml);
          return;
        }
      }

      // =========================================================================
      // BƯỚC 2: DỰ PHÒNG KHI INJECTED.JS CHƯA KỊP NẠP (DOM & RESOURCE TIMING)
      // =========================================================================
      let fallbackVideoUrl = null;

      // 2.1. Nếu có video trên màn hình
      if (activeVid) {
        activeVid.setAttribute('data-ig-target-story-video', 'true');
        const videoData = await new Promise((resolve) => {
          const onResult = (e) => {
            window.removeEventListener('__IG_ACTIVE_STORY_VIDEO_RESULT__', onResult);
            resolve(e.detail);
          };
          window.addEventListener('__IG_ACTIVE_STORY_VIDEO_RESULT__', onResult);
          setTimeout(() => {
            window.removeEventListener('__IG_ACTIVE_STORY_VIDEO_RESULT__', onResult);
            resolve(null);
          }, 1500);

          window.dispatchEvent(new CustomEvent('__IG_GET_ACTIVE_STORY_VIDEO__', {
            detail: { storyId, username, slideIndex }
          }));
        });
        activeVid.removeAttribute('data-ig-target-story-video');

        if (videoData?.url && !isDashAudioUrl(videoData.url)) {
          fallbackVideoUrl = videoData.url;
        } else {
          const directUrl = activeVid.getAttribute('src') || activeVid.currentSrc || activeVid.src || '';
          if (directUrl && !directUrl.startsWith('blob:') && directUrl.startsWith('http') && !isDashAudioUrl(directUrl)) {
            fallbackVideoUrl = directUrl;
          }
        }
      }

      // 2.2. Nếu chưa có video, quét Resource Timing
      if (!fallbackVideoUrl) {
        const perfEntries = (window.performance && typeof window.performance.getEntriesByType === 'function')
          ? window.performance.getEntriesByType('resource')
          : [];
        const videoEntries = perfEntries
          .filter(r => r.name && (r.name.includes('.mp4') || r.name.includes('/o1/v/') || r.name.includes('/v/t')) && (r.name.includes('fbcdn.net') || r.name.includes('cdninstagram.com')) && !isDashAudioUrl(r.name) && !r.name.includes('bytestart=') && !r.name.includes('byteend='))
          .sort((a, b) => b.startTime - a.startTime);

        if (videoEntries.length > 0) {
          fallbackVideoUrl = videoEntries[0].name;
        }
      }

      // 2.3. Lấy ảnh DOM nếu có
      const storyImg = getActiveStoryImage();
      const domImgUrl = storyImg ? getBestImageUrl(storyImg) : null;

      // 2.4. Thực hiện tải qua downloadStoryMedia (tự động phân biệt chính xác 100% Video thật vs Ảnh kèm nhạc)
      if (fallbackVideoUrl || domImgUrl) {
        const ok = await downloadStoryMedia({
          videoUrl: fallbackVideoUrl,
          imageUrl: domImgUrl,
          username,
          timestamp
        });
        if (ok) {
          showDownloadSuccess(btn, originalHtml);
          return;
        }
      }

      console.warn('[IG Story Downloader] Không tìm thấy media Story để tải');
      btn.innerHTML = originalHtml;
      btn._isDownloading = false;
      btn.classList.remove('downloading');

    } catch (err) {
      console.error('[IG Story Downloader] Download failed:', err);
      btn.innerHTML = originalHtml;
      btn._isDownloading = false;
      btn.classList.remove('downloading');
    }
  }

  function showDownloadSuccess(btn, originalHtml) {
    btn.innerHTML = SVG_CHECKMARK;
    btn.classList.remove('downloading');
    btn.classList.add('success');
    setTimeout(() => {
      btn.innerHTML = originalHtml;
      btn.classList.remove('success');
      btn._isDownloading = false;
    }, 2200);
  }

  function findStoryControlsContainer() {
    // Tuyệt đối không gắn nút download Story vào bên trong InstaTweaks Studio hoặc bất kỳ Modal nào của tiện ích
    if (document.getElementById('igt-studio-modal') ||
        document.getElementById('igt-reorder-modal-overlay') ||
        document.getElementById('igt-publish-modal-overlay') ||
        document.querySelector('.igt-reorder-overlay') ||
        document.querySelector('.igt-publish-modal-overlay')) {
      return null;
    }

    const allButtons = Array.from(document.querySelectorAll('header button, div[role="dialog"] button, section button, button, div[role="button"]'))
      .filter(btn => {
        if (btn.classList.contains('ig-story-download-btn')) return false;
        if (btn.closest('[id^="igt-"]') || btn.closest('[class*="igt-"]')) return false;
        const rect = btn.getBoundingClientRect();
        // Chỉ lấy các nút thuộc Story đang hiển thị trực tiếp trên màn hình (loại bỏ story tải ngầm ngoài mép trái/phải)
        const inTopHeader = rect.top >= 0 && rect.top < 220;
        const onScreen = rect.left >= 0 && rect.right <= window.innerWidth;
        return inTopHeader && onScreen && rect.width >= 10 && rect.height >= 10;
      });

    let pauseBtn = null;
    let speakerBtn = null;
    let optionsBtn = null;

    for (const btn of allButtons) {
      const aria = (btn.getAttribute('aria-label') || '').toLowerCase();
      const svgAria = (btn.querySelector('svg')?.getAttribute('aria-label') || '').toLowerCase();
      const title = (btn.getAttribute('title') || '').toLowerCase();
      const label = `${aria} ${svgAria} ${title}`;

      // Nút Pause hoặc Play (Dấu || hoặc tam giác)
      if (label.includes('pause') || label.includes('tạm dừng') || label.includes('play') || label.includes('phát') || btn.querySelector('svg polygon, svg rect')) {
        if (!label.includes('audio') && !label.includes('âm thanh')) {
          pauseBtn = btn;
        }
      }
      // Nút Loa / Audio / Mute
      else if (label.includes('audio') || label.includes('mute') || label.includes('sound') || label.includes('tiếng') || label.includes('âm thanh')) {
        speakerBtn = btn;
      }
      // Nút Ba chấm (...) hoặc Menu
      else if (label.includes('more') || label.includes('khác') || label.includes('options') || label.includes('tùy chọn') || label.includes('menu') || btn.getAttribute('aria-haspopup') === 'menu' || btn.querySelector('svg circle')) {
        optionsBtn = btn;
      }
    }

    const parent = pauseBtn?.parentElement || optionsBtn?.parentElement || speakerBtn?.parentElement || null;
    if (!parent) return null;

    let insertAfter = null;
    let insertBefore = null;

    // Thứ tự hiển thị chuẩn: [Time] -> [Pause] -> [DOWNLOAD] -> [Options ...]
    if (pauseBtn && pauseBtn.parentElement === parent) {
      insertAfter = pauseBtn;
    } else if (optionsBtn && optionsBtn.parentElement === parent) {
      insertBefore = optionsBtn;
    } else if (speakerBtn && speakerBtn.parentElement === parent) {
      insertAfter = speakerBtn;
    }

    return {
      parent,
      speakerBtn,
      pauseBtn,
      optionsBtn,
      insertAfter,
      insertBefore
    };
  }

  function scanAndAttachStoryDownload() {
    // Chỉ kích hoạt khi đang ở URL stories
    if (!window.location.pathname.includes('/stories/')) {
      document.querySelectorAll('.ig-story-download-btn').forEach(b => b.remove());
      return;
    }

    const controls = findStoryControlsContainer();
    if (!controls || !controls.parent) {
      return;
    }

    // Nếu thanh điều khiển này đã có nút tải thì không tạo thêm
    if (controls.parent.querySelector('.ig-story-download-btn')) {
      return;
    }

    // Dọn các nút cũ mồ côi nếu có trên trang
    document.querySelectorAll('.ig-story-download-btn').forEach(b => {
      if (!controls.parent.contains(b)) b.remove();
    });

    const btn = document.createElement('button');
    btn.className = 'ig-story-download-btn';
    btn.type = 'button';
    btn.title = (IGT_I18N.t("VI_0310"));
    btn.innerHTML = SVG_DOWNLOAD;

    btn.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      await handleStoryDownload(btn);
    });

    if (controls.insertAfter && controls.insertAfter.parentElement === controls.parent) {
      controls.insertAfter.insertAdjacentElement('afterend', btn);
    } else if (controls.insertBefore && controls.insertBefore.parentElement === controls.parent) {
      controls.parent.insertBefore(btn, controls.insertBefore);
    } else {
      controls.parent.appendChild(btn);
    }
  }

  // --- 7.3. TẢI TOÀN BỘ NỘI DUNG PROFILE (TẤT CẢ, ẢNH, VIDEO, STORY & HIGHLIGHTS) ---
  const nonProfileRoutes = new Set([
    'explore', 'reels', 'stories', 'direct', 'accounts', 'emails', 'developer',
    'about', 'legal', 'directory', 'lite', 'help', 'api', 'graphql', 'p', 'reel',
    'tv', 'home', 'settings', 'your_activity', 'archive', 'privacy', 'terms'
  ]);
  const profileTabs = new Set(['reels', 'saved', 'tagged', 'channel', 'reposts']);

  function getProfileUsername() {
    // Header của trang trước có thể vẫn còn trong DOM khi Instagram đổi URL.
    const [username, tab, extra] = location.pathname.split('/').filter(Boolean);
    if (!username || !/^[a-zA-Z0-9._]{1,35}$/.test(username) || nonProfileRoutes.has(username.toLowerCase())) return null;
    if (extra || (tab && !profileTabs.has(tab.toLowerCase()))) return null;
    return username;
  }

  function isProfileTarget(element) {
    return !element.closest('article, nav, [role="dialog"], [role="navigation"], [hidden], [aria-hidden="true"]') &&
      element.checkVisibility({ visibilityProperty: true });
  }

  function findProfileButtonAnchor(username) {
    const root = Array.from(document.querySelectorAll('main, [role="main"]')).find(isProfileTarget) || document;
    const name = username.toLowerCase();
    const matchesName = el => el.textContent.trim().replace(/^@/, '').toLowerCase() === name && isProfileTarget(el);
    const heading = Array.from(root.querySelectorAll(`h1, h2, [role="heading"], a[href="/${name}/" i]`)).find(matchesName) ||
      Array.from(root.querySelectorAll('span[dir="auto"]')).find(matchesName);

    // Chỉ tìm nút cài đặt trong header của profile, tránh menu của bài viết.
    const header = heading ? heading.closest('header') : Array.from(root.querySelectorAll('header')).find(isProfileTarget);
    if (header) {
      const options = Array.from(header.querySelectorAll('svg, button[aria-label], [role="button"][aria-label]')).find(el => {
        const label = el.getAttribute('aria-label') || el.querySelector('title')?.textContent || '';
        return /option|settings|tùy chọn|tuỳ chọn|cài đặt/i.test(label) && isProfileTarget(el);
      });
      if (options) {
        const menu = options.closest('button, a, [role="button"]') || options;
        const wrapper = menu.parentElement;
        // Khung chỉ đủ chỗ cho biểu tượng ba chấm có thể cắt mất toàn bộ nút tải.
        if (wrapper !== header && wrapper.clientWidth < 100 && getComputedStyle(wrapper).overflowX !== 'visible') {
          return wrapper;
        }
        return menu;
      }
    }

    // Một số bố cục chỉ có dòng tên hoặc liên kết chỉnh sửa, không có thẻ header.
    const target = heading || Array.from((header || root).querySelectorAll('a[href^="/accounts/edit"], a[href^="/archive/"]'))
      .find(isProfileTarget);
    if (target) return target.closest('a, button, [role="button"], [role="link"]') || target;

    return header && Array.from(header.querySelectorAll('button:not(.ig-profile-download-btn), [role="button"], section > div'))
      .find(isProfileTarget);
  }

  function scanAndAttachProfileDownload() {
    const username = getProfileUsername();
    const anchor = username && findProfileButtonAnchor(username);
    const existingBtn = document.querySelector('.ig-profile-download-btn');
    if (existingBtn) {
      if (anchor && existingBtn._igUsername === username && existingBtn.previousElementSibling === anchor) return;
      existingBtn.remove();
    }
    if (!anchor) return;

    const btn = document.createElement('button');
    btn.className = 'ig-profile-download-btn';
    btn.type = 'button';
    btn._igUsername = username;
    btn.title = (IGT_I18N.t("VI_0311", username));
    btn.innerHTML = `
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
        <polyline points="7 10 12 15 17 10"></polyline>
        <line x1="12" y1="15" x2="12" y2="3"></line>
      </svg>
      <span class="ig-profile-btn-text">${IGT_I18N.html("VI_0312")}</span>
    `;

    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      try {
        if (typeof chrome !== 'undefined' && !chrome.runtime?.id) {
          alert((IGT_I18N.t("VI_0287")));
          return;
        }
        openProfileDownloadDialog(username, btn.closest('header') || btn.closest('section, main, [role="main"]'));
      } catch (err) {
        if (String(err?.message || '').includes('Extension context invalidated')) {
          alert((IGT_I18N.t("VI_0287")));
          return;
        }
        console.error('[InstaTweaks] Lỗi khi mở hộp thoại:', err);
      }
    });

    anchor.after(btn);
  }

  function formatBytes(bytes) {
    if (!bytes || bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  }

  function openProfileDownloadDialog(username, profile) {
    const existingOverlay = document.querySelector('.ig-profile-modal-overlay');
    if (existingOverlay) existingOverlay.remove();

    const headerImg = profile?.querySelector('img[alt*="profile picture" i], img[alt*="ảnh đại diện" i]') ||
      profile?.closest('header')?.querySelector('img');
    const avatarSrc = headerImg ? (headerImg.currentSrc || headerImg.src) : '';

    let iconAllUrl = CACHED_PROFILE_ICONS.all || CACHED_PROFILE_ICONS.archive;
    let iconArchiveUrl = CACHED_PROFILE_ICONS.archive || CACHED_PROFILE_ICONS.all;
    let iconStoryUrl = CACHED_PROFILE_ICONS.story;
    let iconHighlightUrl = CACHED_PROFILE_ICONS.highlight;
    let iconVideoUrl = CACHED_PROFILE_ICONS.video;
    let iconPhotosUrl = CACHED_PROFILE_ICONS.photos;

    try {
      if (!iconArchiveUrl && typeof chrome !== 'undefined' && chrome.runtime?.getURL) {
        iconArchiveUrl = chrome.runtime.getURL('icons/opt_archive.png');
      }
      if (!iconAllUrl && typeof chrome !== 'undefined' && chrome.runtime?.getURL) {
        iconAllUrl = iconArchiveUrl || chrome.runtime.getURL('icons/opt_all.png');
      }
      if (!iconStoryUrl && typeof chrome !== 'undefined' && chrome.runtime?.getURL) {
        iconStoryUrl = chrome.runtime.getURL('icons/opt_story.png');
      }
      if (!iconHighlightUrl && typeof chrome !== 'undefined' && chrome.runtime?.getURL) {
        iconHighlightUrl = chrome.runtime.getURL('icons/opt_highlight.png');
      }
      if (!iconVideoUrl && typeof chrome !== 'undefined' && chrome.runtime?.getURL) {
        iconVideoUrl = chrome.runtime.getURL('icons/opt_video.png');
      }
      if (!iconPhotosUrl && typeof chrome !== 'undefined' && chrome.runtime?.getURL) {
        iconPhotosUrl = chrome.runtime.getURL('icons/opt_photos.png');
      }
    } catch (_) { }

    const overlay = document.createElement('div');
    overlay.className = 'ig-profile-modal-overlay';

    overlay.innerHTML = `
      <div class="ig-profile-modal">
        <div class="ig-profile-modal-header">
          <div class="ig-profile-header-user">
            ${avatarSrc ? `<img class="ig-profile-header-avatar" src="${avatarSrc}" alt="${username}">` : '<div class="ig-profile-header-avatar" style="display:flex;align-items:center;justify-content:center;font-size:20px;">👤</div>'}
            <div class="ig-profile-header-meta">
              <div class="ig-profile-header-title">@${username}</div>
              <div class="ig-profile-header-sub">${IGT_I18N.html("VI_0314")}</div>
            </div>
          </div>
          <button class="ig-profile-modal-close" type="button" title="${IGT_I18N.html("VI_0052")}">&times;</button>
        </div>

        <div class="ig-profile-options-grid">
          <div class="ig-profile-opt-card active" data-mode="all" style="grid-column: span 2;">
            <div class="ig-opt-card-top">
              <img src="${iconArchiveUrl}" class="ig-opt-icon-img" alt="${IGT_I18N.html("VI_0313")}">
              <span class="ig-opt-badge">${IGT_I18N.html("VI_0315")}</span>
            </div>
            <div class="ig-opt-title">${IGT_I18N.html("VI_0316")}</div>
            <div class="ig-opt-desc">${IGT_I18N.html("VI_0317")}</div>
          </div>

          <div class="ig-profile-opt-card" data-mode="story">
            <div class="ig-opt-card-top">
              <img src="${iconStoryUrl}" class="ig-opt-icon-img" alt="Story">
            </div>
            <div class="ig-opt-title">Story 24h</div>
            <div class="ig-opt-desc">${IGT_I18N.html("VI_0318")}</div>
          </div>

          <div class="ig-profile-opt-card" data-mode="highlight">
            <div class="ig-opt-card-top">
              <img src="${iconHighlightUrl}" class="ig-opt-icon-img" alt="${IGT_I18N.html("VI_0060")}">
            </div>
            <div class="ig-opt-title">${IGT_I18N.html("VI_0319")}</div>
            <div class="ig-opt-desc">${IGT_I18N.html("VI_0320")}</div>
          </div>

          <div class="ig-profile-opt-card" data-mode="videos">
            <div class="ig-opt-card-top">
              <img src="${iconVideoUrl}" class="ig-opt-icon-img" alt="Video">
            </div>
            <div class="ig-opt-title">File video (Videos & Reels)</div>
            <div class="ig-opt-desc">${IGT_I18N.html("VI_0321")}</div>
          </div>

          <div class="ig-profile-opt-card" data-mode="photos">
            <div class="ig-opt-card-top">
              <img src="${iconPhotosUrl}" class="ig-opt-icon-img" alt="${IGT_I18N.html("VI_0030")}">
            </div>
            <div class="ig-opt-title">${IGT_I18N.html("VI_0322")}</div>
            <div class="ig-opt-desc">${IGT_I18N.html("VI_0323")}</div>
          </div>
        </div>

        <div class="ig-profile-struct-section" style="margin-bottom: 12px;">
          <div class="ig-profile-struct-header">
            <span>${IGT_I18N.html("VI_0324")}</span>
            <span class="ig-profile-struct-badge">${IGT_I18N.html("VI_0325")}</span>
          </div>
          <div class="ig-profile-struct-grid">
            <div class="ig-struct-card active" data-struct="folders">
              <div class="ig-struct-card-top">
                <span class="ig-struct-icon">📁</span>
                <span class="ig-struct-radio-dot"></span>
              </div>
              <div class="ig-struct-title">${IGT_I18N.html("VI_0326")}</div>
              <div class="ig-struct-tooltip">
                ${IGT_I18N.html("VI_0327")}
              </div>
            </div>

            <div class="ig-struct-card" data-struct="bulk">
              <div class="ig-struct-card-top">
                <span class="ig-struct-icon">📦</span>
                <span class="ig-struct-radio-dot"></span>
              </div>
              <div class="ig-struct-title">${IGT_I18N.html("VI_0328")}</div>
              <div class="ig-struct-tooltip">
                ${IGT_I18N.html("VI_0329")}
              </div>
            </div>

            <div class="ig-struct-card" data-struct="flat">
              <div class="ig-struct-card-top">
                <span class="ig-struct-icon">🗂️</span>
                <span class="ig-struct-radio-dot"></span>
              </div>
              <div class="ig-struct-title">${IGT_I18N.html("profileSingleFolder")}</div>
              <div class="ig-struct-tooltip">${IGT_I18N.html("profileSingleFolderHint")}</div>
            </div>
          </div>
        </div>

        <div class="ig-profile-limit-row" style="margin-bottom: 18px;">
          <span>${IGT_I18N.html("VI_0330")}</span>
          <select class="ig-profile-limit-select">
            <option value="0" selected>${IGT_I18N.html("VI_0331")}</option>
            <option value="50">${IGT_I18N.html("VI_0332")}</option>
            <option value="30">${IGT_I18N.html("VI_0333")}</option>
            <option value="12">${IGT_I18N.html("VI_0334")}</option>
          </select>
        </div>

        <button class="ig-profile-start-btn" type="button">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
            <polyline points="7 10 12 15 17 10"></polyline>
            <line x1="12" y1="15" x2="12" y2="3"></line>
          </svg>
          <span>${IGT_I18N.html("VI_0335")}</span>
        </button>
      </div>
    `;

    document.body.appendChild(overlay);

    let selectedMode = 'all';

    const cards = overlay.querySelectorAll('.ig-profile-opt-card');
    cards.forEach(card => {
      card.addEventListener('click', () => {
        cards.forEach(c => c.classList.remove('active'));
        card.classList.add('active');
        selectedMode = card.getAttribute('data-mode') || 'all';
      });
    });

    let selectedExportStruct = 'folders';

    const structCards = overlay.querySelectorAll('.ig-struct-card');
    structCards.forEach(card => {
      card.addEventListener('click', () => {
        structCards.forEach(c => c.classList.remove('active'));
        card.classList.add('active');
        selectedExportStruct = card.getAttribute('data-struct') || 'folders';
      });
    });

    const closeBtn = overlay.querySelector('.ig-profile-modal-close');
    closeBtn.addEventListener('click', () => {
      if (overlay.__isDownloading && typeof overlay.__minimizeFn === 'function') {
        overlay.__minimizeFn();
      } else {
        overlay.remove();
      }
    });

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) {
        if (overlay.__isDownloading && typeof overlay.__minimizeFn === 'function') {
          overlay.__minimizeFn();
        } else {
          overlay.remove();
        }
      }
    });

    const startBtn = overlay.querySelector('.ig-profile-start-btn');
    startBtn.addEventListener('click', async () => {
      const limitSelect = overlay.querySelector('.ig-profile-limit-select');
      const postLimit = parseInt(limitSelect?.value || '0', 10);
      const zipFilename = `instagram_${username}_${selectedMode}_${Math.floor(Date.now() / 1000)}.zip`;

      let fileHandle = null;
      if (typeof window.showSaveFilePicker === 'function') {
        try {
          fileHandle = await window.showSaveFilePicker({
            suggestedName: zipFilename,
            types: [{
              description: (IGT_I18N.t("VI_0336")),
              accept: { 'application/zip': ['.zip'] }
            }]
          });
        } catch (err) {
          if (err.name === 'AbortError') {
            return; // Người dùng ấn Hủy (Cancel) trên hộp thoại lưu file
          }
          console.warn('[Profile Downloader] showSaveFilePicker not used:', err);
        }
      }

      startProfileBatchDownload(username, selectedMode, postLimit, overlay, selectedExportStruct, fileHandle, zipFilename);
    });
  }

  async function startProfileBatchDownload(username, selectedMode, postLimit, overlay, exportStruct = 'folders', fileHandle = null, zipFilename = null) {
    const modal = overlay.querySelector('.ig-profile-modal');
    if (!modal) return;

    if (!zipFilename) {
      zipFilename = `instagram_${username}_${selectedMode}_${Math.floor(Date.now() / 1000)}.zip`;
    }

    let isCancelled = false;
    let stopEarlyAndZip = false;
    const requestId = 'req_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);

    overlay.__isDownloading = true;

    const modeLabels = {
      all: (IGT_I18N.t("VI_0337")),
      story: 'Story 24h',
      stories: 'Story 24h',
      highlight: (IGT_I18N.t("VI_0319")),
      highlights: (IGT_I18N.t("VI_0319")),
      videos: 'File video (Videos & Reels)',
      photos: (IGT_I18N.t("VI_0322"))
    };

    modal.innerHTML = `
      <div class="ig-profile-modal-header">
        <div class="ig-profile-header-user">
          <div class="ig-profile-header-meta">
            <div class="ig-profile-header-title">${IGT_I18N.html("VI_0340", username)}</div>
            <div class="ig-profile-header-sub">${IGT_I18N.html("VI_0341", modeLabels[selectedMode] || selectedMode)}</div>
          </div>
        </div>
        <div class="ig-profile-modal-header-actions" style="display:flex;align-items:center;gap:6px;">
          <button class="ig-profile-modal-min ig-btn-minimize" type="button" title="${IGT_I18N.html("VI_0338")}" style="display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;background:rgba(255,255,255,0.08);border:1px solid rgba(255,255,255,0.15);color:rgba(255,255,255,0.8);border-radius:8px;cursor:pointer;transition:all 0.2s ease;">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="5" y1="12" x2="19" y2="12"></line></svg>
          </button>
          <button class="ig-profile-modal-close ig-btn-cancel-top" type="button" title="${IGT_I18N.html("VI_0339")}">&times;</button>
        </div>
      </div>

      <div class="ig-profile-progress-view">
        <div class="ig-progress-hero">
          <div class="ig-progress-hero-text">
            <div class="ig-progress-stage-title">${IGT_I18N.html("VI_0342")}</div>
            <div class="ig-progress-stage-sub">${IGT_I18N.html("VI_0343")}</div>
          </div>
          <div class="ig-progress-percentage-big">0%</div>
        </div>

        <div class="ig-progress-bar-track">
          <div class="ig-progress-bar-fill"></div>
        </div>

        <div class="ig-progress-stats-row">
          <div class="ig-stat-box">
            <span>${IGT_I18N.html("VI_0344")}</span>
            <strong class="ig-stat-files">0 / 0</strong>
          </div>
          <div class="ig-stat-box">
            <span>${IGT_I18N.html("VI_0345")}</span>
            <strong class="ig-stat-bytes">0 MB</strong>
          </div>
          <div class="ig-stat-box">
            <span>${IGT_I18N.html("VI_0346")}</span>
            <strong class="ig-stat-status">${IGT_I18N.html("VI_0178")}</strong>
          </div>
        </div>

        <div class="ig-progress-ticker">
          <div class="ig-ticker-dot"></div>
          <span class="ig-ticker-text">${IGT_I18N.html("VI_0347", username)}</span>
        </div>

        <div class="ig-progress-actions">
          <button class="ig-btn-stop-save" type="button" disabled>${IGT_I18N.html("VI_0348")}</button>
          <button class="ig-btn-cancel" type="button">${IGT_I18N.html("VI_0339")}</button>
        </div>
      </div>
    `;

    const percentEl = modal.querySelector('.ig-progress-percentage-big');
    const stageTitleEl = modal.querySelector('.ig-progress-stage-title');
    const stageSubEl = modal.querySelector('.ig-progress-stage-sub');
    const fillEl = modal.querySelector('.ig-progress-bar-fill');
    const statFilesEl = modal.querySelector('.ig-stat-files');
    const statBytesEl = modal.querySelector('.ig-stat-bytes');
    const statStatusEl = modal.querySelector('.ig-stat-status');
    const tickerTextEl = modal.querySelector('.ig-ticker-text');
    const stopSaveBtn = modal.querySelector('.ig-btn-stop-save');
    const cancelBtn = modal.querySelector('.ig-btn-cancel');
    const cancelTopBtn = modal.querySelector('.ig-btn-cancel-top');
    const minBtn = modal.querySelector('.ig-btn-minimize');

    let floatingPill = null;
    let currentPercent = 0;
    let currentStatusText = (IGT_I18N.t("VI_0349"));
    let currentFilesText = '0 / 0';

    function createOrUpdateFloatingPill(percent, statusText, filesText) {
      if (isCancelled) return;
      if (!floatingPill) {
        floatingPill = document.createElement('div');
        floatingPill.className = 'ig-profile-floating-pill';
        floatingPill.title = (IGT_I18N.t("VI_0350")) + username;
        floatingPill.innerHTML = `
          <div class="ig-floating-icon-wrap">
            <svg viewBox="0 0 24 24" fill="none" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
              <polyline points="7 10 12 15 17 10"></polyline>
              <line x1="12" y1="15" x2="12" y2="3"></line>
            </svg>
          </div>
          <div class="ig-floating-info">
            <div class="ig-floating-title-row">
              <span class="ig-floating-title">@${username}</span>
              <span class="ig-floating-percent">${percent}%</span>
            </div>
            <div class="ig-floating-status">${statusText || (IGT_I18N.t("VI_0354"))}</div>
            <div class="ig-floating-bar-track">
              <div class="ig-floating-bar-fill" style="width: ${percent}%;"></div>
            </div>
          </div>
          <div class="ig-floating-actions">
            <button class="ig-floating-btn-expand" type="button" title="${IGT_I18N.html("VI_0351")}">${IGT_I18N.html("VI_0353")}</button>
            <button class="ig-floating-btn-cancel" type="button" title="${IGT_I18N.html("VI_0352")}" style="display:flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:50%;background:rgba(255,255,255,0.12);border:none;color:rgba(255,255,255,0.8);cursor:pointer;font-size:14px;line-height:1;margin-left:4px;">&times;</button>
          </div>
        `;

        floatingPill.querySelector('.ig-floating-btn-cancel').addEventListener('click', (e) => {
          e.stopPropagation();
          cancelProcess();
        });

        floatingPill.addEventListener('click', (e) => {
          e.stopPropagation();
          restoreFromFloating();
        });

        document.body.appendChild(floatingPill);
      }

      const pEl = floatingPill.querySelector('.ig-floating-percent');
      const sEl = floatingPill.querySelector('.ig-floating-status');
      const bEl = floatingPill.querySelector('.ig-floating-bar-fill');

      if (pEl) pEl.textContent = `${percent}%`;
      if (sEl) sEl.textContent = statusText || (filesText ? `${filesText}` : (IGT_I18N.t("VI_0354")));
      if (bEl) bEl.style.width = `${percent}%`;
    }

    function minimizeToFloating() {
      if (isCancelled) return;
      overlay.classList.add('ig-minimized');
      createOrUpdateFloatingPill(currentPercent, currentStatusText, currentFilesText);
    }

    function restoreFromFloating() {
      if (floatingPill) {
        floatingPill.remove();
        floatingPill = null;
      }
      overlay.classList.remove('ig-minimized');
    }

    overlay.__minimizeFn = minimizeToFloating;

    if (minBtn) {
      minBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        minimizeToFloating();
      });
    }

    function cancelProcess() {
      if (isCancelled) return;
      isCancelled = true;
      overlay.__isDownloading = false;
      cleanupListeners();
      if (floatingPill) {
        floatingPill.remove();
        floatingPill = null;
      }
      overlay.remove();
    }

    cancelBtn.addEventListener('click', cancelProcess);
    cancelTopBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      minimizeToFloating();
    });

    stopSaveBtn.addEventListener('click', () => {
      stopEarlyAndZip = true;
      stopSaveBtn.disabled = true;
      stopSaveBtn.textContent = (IGT_I18N.t("VI_0355"));
      statStatusEl.textContent = (IGT_I18N.t("VI_0356"));
    });

    function setProgress(percent, stageTitle, stageSub, tickerText) {
      if (isCancelled) return;
      const cleanPct = Math.min(100, Math.max(0, Math.floor(percent)));
      currentPercent = cleanPct;
      if (stageTitle) currentStatusText = stageTitle;
      if (percentEl) percentEl.textContent = `${cleanPct}%`;
      if (fillEl) fillEl.style.width = `${cleanPct}%`;
      if (stageTitle && stageTitleEl) stageTitleEl.textContent = stageTitle;
      if (stageSub && stageSubEl) stageSubEl.textContent = stageSub;
      if (tickerText && tickerTextEl) tickerTextEl.textContent = tickerText;
      if (floatingPill) {
        createOrUpdateFloatingPill(currentPercent, currentStatusText, currentFilesText);
      }
    }

    const onScanProgress = (e) => {
      if (isCancelled) return;
      if (e.detail?.requestId !== requestId) return;
      const { stage, message, currentCount } = e.detail;
      if (currentCount !== undefined && statFilesEl) {
        statFilesEl.textContent = (IGT_I18N.t("VI_0357", currentCount));
      }
      if (message) {
        if (stageTitleEl) stageTitleEl.textContent = message;
        if (tickerTextEl) tickerTextEl.textContent = message;
      }
      if (stage === 'init') setProgress(5);
      else if (stage === 'profile_loaded') setProgress(10);
      else if (stage === 'scanning_posts') setProgress(15);
      else if (stage === 'scanning_stories') setProgress(20);
      else if (stage === 'scanning_highlights') setProgress(25);
    };

    window.addEventListener('__IG_PROFILE_SCAN_PROGRESS__', onScanProgress);

    const items = await new Promise((resolve) => {
      const onResult = (e) => {
        if (e.detail?.requestId !== requestId) return;
        cleanupResultListener();
        if (e.detail.error) {
          resolve({ error: e.detail.error });
        } else {
          resolve({ items: e.detail.items || [], user: e.detail.user });
        }
      };

      function cleanupResultListener() {
        window.removeEventListener('__IG_PROFILE_MEDIA_RESULT__', onResult);
      }

      window.addEventListener('__IG_PROFILE_MEDIA_RESULT__', onResult);

      window.dispatchEvent(new CustomEvent('__IG_REQUEST_PROFILE_MEDIA__', {
        detail: {
          requestId,
          username,
          options: {
            type: selectedMode,
            postLimit: postLimit,
            exportStruct: exportStruct === 'flat' ? 'bulk' : exportStruct,
            includePosts: (selectedMode === 'all' || selectedMode === 'videos' || selectedMode === 'photos'),
            includeStories: (selectedMode === 'all' || selectedMode === 'story' || selectedMode === 'stories'),
            includeHighlights: (selectedMode === 'all' || selectedMode === 'highlight' || selectedMode === 'highlights')
          }
        }
      }));
    });

    function cleanupListeners() {
      window.removeEventListener('__IG_PROFILE_SCAN_PROGRESS__', onScanProgress);
    }

    if (isCancelled) {
      cleanupListeners();
      return;
    }

    if (items.error) {
      cleanupListeners();
      restoreFromFloating();
      overlay.__isDownloading = false;
      modal.innerHTML = `
        <div class="ig-profile-modal-header">
          <div class="ig-profile-header-title">${IGT_I18N.html("VI_0358")}</div>
          <button class="ig-profile-modal-close" type="button">&times;</button>
        </div>
        <div style="padding: 20px 0; text-align: center; color: #ef4444; font-size: 14px; line-height: 1.5;">
          ${items.error}
        </div>
        <button class="ig-profile-start-btn" style="background:#3f3f46;" type="button">${IGT_I18N.html("VI_0052")}</button>
      `;
      modal.querySelector('.ig-profile-modal-close').addEventListener('click', () => overlay.remove());
      modal.querySelector('.ig-profile-start-btn').addEventListener('click', () => overlay.remove());
      return;
    }

    const mediaList = items.items || [];
    if (exportStruct === 'flat') {
      // Đánh số trước khi tải song song để cả hai cách ghi ZIP dùng cùng tên tệp.
      const digits = Math.max(4, String(mediaList.length).length);
      mediaList.forEach((item, index) => {
        const kind = item.filename.match(/^(Post|Reels|Story|Highlight)\//)?.[1] || 'Media';
        const extension = item.type === 'video' ? 'mp4' : 'jpg';
        item.filename = `${String(index + 1).padStart(digits, '0')}_${kind}.${extension}`;
      });
    }
    if (mediaList.length === 0) {
      cleanupListeners();
      restoreFromFloating();
      overlay.__isDownloading = false;
      modal.innerHTML = `
        <div class="ig-profile-modal-header">
          <div class="ig-profile-header-title">${IGT_I18N.html("VI_0359")}</div>
          <button class="ig-profile-modal-close" type="button">&times;</button>
        </div>
        <div style="padding: 20px 0; text-align: center; color: rgba(255,255,255,0.7); font-size: 13.5px; line-height: 1.5;">
          ${IGT_I18N.html("VI_0360", username)}
        </div>
        <button class="ig-profile-start-btn" style="background:#3f3f46;" type="button">${IGT_I18N.html("VI_0052")}</button>
      `;
      modal.querySelector('.ig-profile-modal-close').addEventListener('click', () => overlay.remove());
      modal.querySelector('.ig-profile-start-btn').addEventListener('click', () => overlay.remove());
      return;
    }

    // BẮT ĐẦU TẢI DỮ LIỆU MEDIA QUA STREAMING TRỰC TIẾP XUỐNG Ổ CỨNG HOẶC ZERO-COPY ZIP
    const rootFolder = `Instagram_${username}`;
    let totalDownloadedBytes = 0;
    const downloadedItems = [];
    let totalZipSizeMB = '0.0';

    let writable = null;
    if (fileHandle) {
      try {
        writable = await fileHandle.createWritable();
      } catch (err) {
        console.warn('[Profile Downloader] createWritable failed, fallback to memory:', err);
      }
    }

    if (writable) {
      // =========================================================================
      // CHẾ ĐỘ STREAMING TRỰC TIẾP XUỐNG Ổ CỨNG (FILE SYSTEM ACCESS API - RAM < 15MB)
      // Dữ liệu đọc từ mạng đến đâu ghi ngay từng chunk 64KB xuống ổ cứng đến đó.
      // Tuyệt đối không giữ video trong RAM -> RAM tab luôn giữ ở mức 10MB - 15MB.
      // =========================================================================
      setProgress(30, (IGT_I18N.t("VI_0361")), (IGT_I18N.t("VI_0362", mediaList.length)), (IGT_I18N.t("VI_0363")));
      statStatusEl.textContent = (IGT_I18N.t("VI_0364"));
      stopSaveBtn.disabled = false;
      stopSaveBtn.textContent = (IGT_I18N.t("VI_0365", mediaList.length));

      let downloadedCount = 0;
      let currentOffset = 0;
      const centralRecords = [];
      const textEncoder = new TextEncoder();

      for (let idx = 0; idx < mediaList.length; idx++) {
        if (isCancelled || stopEarlyAndZip) break;
        const item = mediaList[idx];
        let downloadUrl = item.url;
        let targetZipPath = `${rootFolder}/${item.filename}`;

        // Kiểm tra đối với Story: nếu là video nhưng có imageUrl dự phòng, kiểm tra buffer để nhận diện video 1-fps (ảnh kèm nhạc)
        if (item.category === 'story' && item.type === 'video' && item.imageUrl) {
          try {
            const probeRes = await fetch(item.url, { credentials: 'omit' });
            if (probeRes.ok) {
              const buf = await probeRes.arrayBuffer();
              if (isMp41FpsPseudoVideo(buf)) {
                // ĐÂY LÀ ẢNH KÈM NHẠC -> Tự động chuyển sang lưu ảnh gốc .jpg (tránh lỗi đen màn hình trên PC)
                downloadUrl = item.imageUrl;
                targetZipPath = targetZipPath.replace(/\.mp4$/i, '.jpg');
                item.type = 'image';
              }
            }
          } catch (_) { }
        }

        const nameBytes = textEncoder.encode(targetZipPath);
        const fileOffset = currentOffset;

        try {
          // 1. Ghi Local File Header với Flag Data Descriptor (0x0808)
          const lh = new Uint8Array(30 + nameBytes.length);
          const view = new DataView(lh.buffer);
          view.setUint32(0, 0x04034b50, true);
          view.setUint16(4, 20, true);
          view.setUint16(6, 0x0808, true); // bit 3 (data descriptor) + bit 11 (utf-8)
          view.setUint16(8, 0, true); // STORE
          view.setUint16(10, 0, true);
          view.setUint16(12, 0, true);
          view.setUint32(14, 0, true);
          view.setUint32(18, 0, true);
          view.setUint32(22, 0, true);
          view.setUint16(26, nameBytes.length, true);
          view.setUint16(28, 0, true);
          lh.set(nameBytes, 30);
          await writable.write(lh);
          currentOffset += lh.length;

          // 2. Fetch và Stream trực tiếp từng chunk 64KB xuống file (RAM < 15MB)
          const res = await fetch(downloadUrl);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const reader = res.body.getReader();
          let crc = 0xFFFFFFFF;
          let fileSize = 0;

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            fileSize += value.length;
            for (let i = 0; i < value.length; i++) {
              crc = (crc >>> 8) ^ crcTable[(crc ^ value[i]) & 0xFF];
            }
            await writable.write(value);
            currentOffset += value.length;
          }
          crc = (crc ^ 0xFFFFFFFF) >>> 0;

          // 3. Ghi 16-byte Data Descriptor
          const dd = new Uint8Array(16);
          const ddView = new DataView(dd.buffer);
          ddView.setUint32(0, 0x08074b50, true);
          ddView.setUint32(4, crc, true);
          ddView.setUint32(8, fileSize, true);
          ddView.setUint32(12, fileSize, true);
          await writable.write(dd);
          currentOffset += 16;

          centralRecords.push({
            nameBytes,
            crc,
            size: fileSize,
            offset: fileOffset
          });

          downloadedCount++;
          downloadedItems.push(item);
          totalDownloadedBytes += fileSize;

          const pct = 30 + Math.floor((downloadedCount / mediaList.length) * 65);
          const totalMB = (totalDownloadedBytes / (1024 * 1024)).toFixed(1);

          setProgress(
            pct,
            (IGT_I18N.t("VI_0366", downloadedCount, mediaList.length)),
            (IGT_I18N.t("VI_0367", totalMB, Math.round((downloadedCount / mediaList.length) * 100))),
            `✓ ${item.filename}`
          );

          if (statFilesEl) statFilesEl.textContent = `${downloadedCount} / ${mediaList.length}`;
          if (statBytesEl) statBytesEl.textContent = `${totalMB} MB`;
          if (stopSaveBtn) stopSaveBtn.textContent = (IGT_I18N.t("VI_0368", downloadedCount, mediaList.length));
        } catch (err) {
          console.warn('[Profile Downloader] stream write error:', item.url, err);
        }
      }

      if (isCancelled) {
        try { await writable.abort(); } catch (_) { }
        cleanupListeners();
        return;
      }

      if (centralRecords.length === 0) {
        try { await writable.abort(); } catch (_) { }
        cleanupListeners();
        restoreFromFloating();
        overlay.__isDownloading = false;
        alert((IGT_I18N.t("VI_0369")));
        overlay.remove();
        return;
      }

      // 4. Ghi Central Directory và End of Central Directory
      setProgress(98, (IGT_I18N.t("VI_0370")), (IGT_I18N.t("VI_0371", centralRecords.length)), (IGT_I18N.t("VI_0372")));

      const cdOffset = currentOffset;
      for (const rec of centralRecords) {
        const cd = new Uint8Array(46 + rec.nameBytes.length);
        const view = new DataView(cd.buffer);
        view.setUint32(0, 0x02014b50, true);
        view.setUint16(4, 20, true);
        view.setUint16(6, 20, true);
        view.setUint16(8, 0x0808, true);
        view.setUint16(10, 0, true);
        view.setUint16(12, 0, true);
        view.setUint16(14, 0, true);
        view.setUint32(16, rec.crc, true);
        view.setUint32(20, rec.size, true);
        view.setUint32(24, rec.size, true);
        view.setUint16(28, rec.nameBytes.length, true);
        view.setUint16(30, 0, true);
        view.setUint16(32, 0, true);
        view.setUint16(34, 0, true);
        view.setUint16(36, 0, true);
        view.setUint32(38, 0, true);
        view.setUint32(42, rec.offset, true);
        cd.set(rec.nameBytes, 46);
        await writable.write(cd);
        currentOffset += cd.length;
      }

      const cdSize = currentOffset - cdOffset;
      const eocd = new Uint8Array(22);
      const eView = new DataView(eocd.buffer);
      eView.setUint32(0, 0x06054b50, true);
      eView.setUint16(4, 0, true);
      eView.setUint16(6, 0, true);
      eView.setUint16(8, centralRecords.length, true);
      eView.setUint16(10, centralRecords.length, true);
      eView.setUint32(12, cdSize, true);
      eView.setUint32(16, cdOffset, true);
      eView.setUint16(20, 0, true);
      await writable.write(eocd);

      await writable.close();

      totalZipSizeMB = (totalDownloadedBytes / (1024 * 1024)).toFixed(1);
      setProgress(100, (IGT_I18N.t("VI_0373")), (IGT_I18N.t("VI_0374", totalZipSizeMB)), (IGT_I18N.t("VI_0375", centralRecords.length)));
      await new Promise(r => setTimeout(r, 350));
    } else {
      // Fallback: nếu không có fileHandle (người dùng từ chối cấp quyền hoặc trình duyệt không hỗ trợ)
      setProgress(30, (IGT_I18N.t("VI_0376")), (IGT_I18N.t("VI_0362", mediaList.length)), (IGT_I18N.t("VI_0377")));
      statStatusEl.textContent = (IGT_I18N.t("VI_0378"));
      stopSaveBtn.disabled = false;
      stopSaveBtn.textContent = (IGT_I18N.t("VI_0379", mediaList.length));

      let downloadedCount = 0;
      let fileIndex = 0;
      const concurrency = 2;
      const filesToZip = [];
      const textEncoder = new TextEncoder();

      async function downloadWorker() {
        while (fileIndex < mediaList.length) {
          if (isCancelled || stopEarlyAndZip) break;
          const idx = fileIndex++;
          const item = mediaList[idx];
          const targetZipPath = `${rootFolder}/${item.filename}`;

          try {
            const res = await fetch(item.url);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const blob = await res.blob();
            const crc = await calculateBlobCrc32(blob);

            totalDownloadedBytes += blob.size;
            downloadedCount++;
            downloadedItems.push(item);
            filesToZip.push({
              nameBytes: textEncoder.encode(targetZipPath),
              blob: blob,
              size: blob.size,
              crc: crc
            });

            if (isCancelled) break;

            const pct = 30 + Math.floor((downloadedCount / mediaList.length) * 62);
            const totalMB = (totalDownloadedBytes / (1024 * 1024)).toFixed(1);

            setProgress(
              pct,
              (IGT_I18N.t("VI_0366", downloadedCount, mediaList.length)),
              (IGT_I18N.t("VI_0380", totalMB, Math.round((downloadedCount / mediaList.length) * 100))),
              `✓ ${item.filename}`
            );

            if (statFilesEl) statFilesEl.textContent = `${downloadedCount} / ${mediaList.length}`;
            if (statBytesEl) statBytesEl.textContent = `${totalMB} MB`;
            if (stopSaveBtn) stopSaveBtn.textContent = (IGT_I18N.t("VI_0381", downloadedCount, mediaList.length));
          } catch (err) {
            console.warn('[Profile Downloader] fetch error:', item.url, err);
          }
        }
      }

      const workers = [];
      const numWorkers = Math.min(concurrency, mediaList.length);
      for (let w = 0; w < numWorkers; w++) {
        workers.push(downloadWorker());
      }

      await Promise.all(workers);

      if (isCancelled) {
        cleanupListeners();
        return;
      }

      if (filesToZip.length === 0) {
        cleanupListeners();
        restoreFromFloating();
        overlay.__isDownloading = false;
        alert((IGT_I18N.t("VI_0369")));
        overlay.remove();
        return;
      }

      setProgress(95, (IGT_I18N.t("VI_0382")), (IGT_I18N.t("VI_0383", filesToZip.length)), (IGT_I18N.t("VI_0384")));

      const zipBlob = createZipBlobFromBlobs(filesToZip);
      totalZipSizeMB = (zipBlob.size / (1024 * 1024)).toFixed(1);
      const blobUrl = URL.createObjectURL(zipBlob);

      await new Promise((resolve) => {
        if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
          chrome.runtime.sendMessage({
            action: 'download_file',
            url: blobUrl,
            filename: zipFilename
          }, (res) => {
            if (!res || !res.success) {
              const a = document.createElement('a');
              a.href = blobUrl;
              a.download = zipFilename;
              document.body.appendChild(a);
              a.click();
              document.body.removeChild(a);
            }
            resolve(true);
          });
        } else {
          const a = document.createElement('a');
          a.href = blobUrl;
          a.download = zipFilename;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          resolve(true);
        }
      });

      setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
      setProgress(100, (IGT_I18N.t("VI_0373")), (IGT_I18N.t("VI_0374", totalZipSizeMB)), (IGT_I18N.t("VI_0385", filesToZip.length)));
      await new Promise(r => setTimeout(r, 350));
    }

    restoreFromFloating();
    overlay.__isDownloading = false;

    // Thống kê chi tiết số lượng file theo từng thể loại
    let imageCount = 0;
    let videoCount = 0;
    let storyCount = 0;
    let highlightCount = 0;

    for (const f of downloadedItems) {
      const fn = f.filename || '';
      if (f.category === 'story' || fn.startsWith('Story/')) {
        storyCount++;
      } else if (f.category === 'highlight' || fn.startsWith('Highlight/')) {
        highlightCount++;
      } else if (f.type === 'video' || f.category === 'videos' || fn.startsWith('Reels/') || fn.endsWith('.mp4')) {
        videoCount++;
      } else {
        imageCount++;
      }
    }

    const iconPhotosUrl = CACHED_PROFILE_ICONS.photos || (typeof chrome !== 'undefined' && chrome.runtime?.getURL ? chrome.runtime.getURL('icons/opt_photos.png') : '');
    const iconVideoUrl = CACHED_PROFILE_ICONS.video || (typeof chrome !== 'undefined' && chrome.runtime?.getURL ? chrome.runtime.getURL('icons/opt_video.png') : '');
    const iconStoryUrl = CACHED_PROFILE_ICONS.story || (typeof chrome !== 'undefined' && chrome.runtime?.getURL ? chrome.runtime.getURL('icons/opt_story.png') : '');
    const iconHighlightUrl = CACHED_PROFILE_ICONS.highlight || (typeof chrome !== 'undefined' && chrome.runtime?.getURL ? chrome.runtime.getURL('icons/opt_highlight.png') : '');
    const iconArchiveUrl = CACHED_PROFILE_ICONS.archive || CACHED_PROFILE_ICONS.all || (typeof chrome !== 'undefined' && chrome.runtime?.getURL ? chrome.runtime.getURL('icons/opt_archive.png') : '');

    const statsSegments = [];
    if (selectedMode === 'all') {
      statsSegments.push(`<span><img src="${iconPhotosUrl}" class="ig-success-stat-icon" alt="${IGT_I18N.html("VI_0030")}"> <strong>${IGT_I18N.html('VI_0386', imageCount)}</strong></span>`);
      statsSegments.push(`<span>•</span>`);
      statsSegments.push(`<span><img src="${iconVideoUrl}" class="ig-success-stat-icon" alt="Video"> <strong>${videoCount}</strong> video</span>`);
      statsSegments.push(`<span>•</span>`);
      statsSegments.push(`<span><img src="${iconStoryUrl}" class="ig-success-stat-icon" alt="Story"> <strong>${storyCount}</strong> story</span>`);
      statsSegments.push(`<span>•</span>`);
      statsSegments.push(`<span><img src="${iconHighlightUrl}" class="ig-success-stat-icon" alt="Highlight"> <strong>${highlightCount}</strong> highlight</span>`);
      statsSegments.push(`<span>•</span>`);
    } else {
      if (imageCount > 0 || selectedMode === 'photos') {
        statsSegments.push(`<span><img src="${iconPhotosUrl}" class="ig-success-stat-icon" alt="${IGT_I18N.html("VI_0030")}"> <strong>${IGT_I18N.html('VI_0386', imageCount)}</strong></span>`);
        statsSegments.push(`<span>•</span>`);
      }
      if (videoCount > 0 || selectedMode === 'videos') {
        statsSegments.push(`<span><img src="${iconVideoUrl}" class="ig-success-stat-icon" alt="Video"> <strong>${videoCount}</strong> video</span>`);
        statsSegments.push(`<span>•</span>`);
      }
      if (storyCount > 0 || selectedMode === 'stories' || selectedMode === 'story') {
        statsSegments.push(`<span><img src="${iconStoryUrl}" class="ig-success-stat-icon" alt="Story"> <strong>${storyCount}</strong> story</span>`);
        statsSegments.push(`<span>•</span>`);
      }
      if (highlightCount > 0 || selectedMode === 'stories' || selectedMode === 'highlight' || selectedMode === 'highlights') {
        statsSegments.push(`<span><img src="${iconHighlightUrl}" class="ig-success-stat-icon" alt="Highlight"> <strong>${highlightCount}</strong> highlight</span>`);
        statsSegments.push(`<span>•</span>`);
      }
    }
    statsSegments.push(`<span><img src="${iconArchiveUrl}" class="ig-success-stat-icon" alt="${IGT_I18N.html("VI_0313")}"> <strong>${totalZipSizeMB} MB</strong></span>`);

    const typeSuccessTitle = (IGT_I18N.t("VI_0387", modeLabels[selectedMode] || (IGT_I18N.t("VI_0388"))));

    // MÀN HÌNH CHÚC MỪNG THÀNH CÔNG (CELEBRATION VIEW)
    modal.innerHTML = `
      <div class="ig-profile-success-view">
        <div class="ig-success-icon-wrap">
          <svg viewBox="0 0 24 24" fill="none" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="20 6 9 17 4 12"></polyline>
          </svg>
        </div>
        <div class="ig-success-title">${typeSuccessTitle}</div>
        <div class="ig-success-desc">
          ${IGT_I18N.html('VI_0389', username)}<br>
          <span style="font-size:12px;color:rgba(255,255,255,0.7);display:inline-block;margin-top:4px;">${IGT_I18N.html("VI_0390")} <code>${zipFilename}</code> (${totalZipSizeMB} MB)</span>
        </div>
        <div class="ig-success-stats-pill">
          ${statsSegments.join('\n          ')}
        </div>
        <button class="ig-success-close-btn" type="button" style="margin-top:16px !important;width:100%;">${IGT_I18N.html("VI_0391")}</button>
      </div>
    `;

    cleanupListeners();
    modal.querySelector('.ig-success-close-btn').addEventListener('click', () => overlay.remove());
  }

  // --- 8. QUAN SÁT THEO MÀN HÌNH (Viewport Priority) CHO HOME FEED ---
  const feedObserver = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        handleFeedPostInViewport(entry.target);
      }
    });
  }, {
    rootMargin: '250px 0px 250px 0px',
    threshold: 0.05
  });

  function handleFeedPostInViewport(post) {
    // Nếu trang hiện tại là Reels hoặc bài viết thuần túy là 1 video đơn lẻ (Single Video Post):
    // Tuyệt đối không chèn thanh phát nhạc để tránh phát đè và tiết kiệm băng thông (vẫn giữ thanh nhạc cho bài Carousel)
    if (window.location.pathname.includes('/reels') || 
        window.location.pathname.includes('/reel') || 
        isSingleVideoPost(post)) {
      post.querySelectorAll('.ig-music-controls-container, .ig-music-feed-bar').forEach(el => el.remove());
      attachFloatingDownloadButton(post);
      return;
    }
    if (post.querySelector('.ig-music-feed-bar')) return;

    const shortcode = getShortcodeFromPost(post) || getPageShortcode();
    if (!shortcode) return;

    const insertion = findFeedInsertionPoint(post);
    if (!insertion) return;

    const bar = createFeedBarElement(shortcode);
    insertion.parent.insertBefore(bar, insertion.refNode);

    adjustFeedBarWidth(bar, post);

    if (tracksByCode.has(shortcode)) {
      updateFeedBarForPost(shortcode, tracksByCode.get(shortcode), 'ready');
    } else if (noAudioSet.has(shortcode)) {
      updateFeedBarForPost(shortcode, null, 'no-music');
    } else {
      queuePostInspection(shortcode);
    }
  }

  // Ngăn chặn chuyển trang ngoài ý muốn khi tương tác trên controller video hoặc thanh tiến trình story
  document.addEventListener('click', (e) => {
    if (e.target && e.target.closest && e.target.closest('.ig-video-controller, .ig-story-top-progress-bar')) {
      const link = e.target.closest('a');
      if (link) {
        e.preventDefault();
      }
    }
  }, true);

  // Gộp các sự kiện nhạc cùng khung hình, tránh quét lại DOM cho từng bản ghi cache.
  let pendingPlayerScan = false;
  function schedulePlayerScan() {
    if (pendingPlayerScan) return;
    pendingPlayerScan = true;
    const schedule = getPageShortcode() ? queueMicrotask : requestAnimationFrame;
    schedule(() => {
      pendingPlayerScan = false;
      scanAndAttachPlayers();
    });
  }

  function scanAndAttachPlayers() {
    readInitialCache();
    scanAndAttachStoryDownload();
    if (window.location.pathname.includes('/stories/')) {
      hideStorySpeakerButtons();
      scanAndAttachStoryScrubber();
    } else {
      storySoundSessionActive = false;
      scanAndAttachVideoControllers();
    }

    if (!isPostViewingContext()) {
      cleanupIfPostClosed();
      return;
    }

    const posts = getValidPostArticles();
    const isHomeFeed = (window.location.pathname === '/');

    if (posts.length === 0) {
      cleanupIfPostClosed();
      return;
    }

    posts.forEach((post) => {
      if (window.location.pathname.includes('/reels') || 
          window.location.pathname.includes('/reel') || 
          isSingleVideoPost(post)) {
        // A background scan also visits offscreen/preloaded videos. Only stop audio
        // owned by the post whose music controls are being removed; viewport autoplay
        // decides when a different video should take over from the current music post.
        if (currentActive?.wrapper && post.contains(currentActive.wrapper)) {
          pauseCurrentAudio();
        }
        post.querySelectorAll('.ig-music-controls-container, .ig-music-feed-bar').forEach(el => el.remove());
        attachFloatingDownloadButton(post);
        return;
      }

      const postInDialog = Boolean(post.closest('div[role="dialog"]'));

      if (isHomeFeed && !postInDialog) {
        feedObserver.observe(post);
        return;
      }

      handleFeedPostInViewport(post);
    });
  }

  // --- 9. TỰ ĐỘNG PHÁT THÔNG MINH KHI CUỘN HOME FEED (Smart Continuous Autoplay) ---
  function checkAutoplayOnScroll() {
    if (!isPostViewingContext()) {
      pauseCurrentAudio();
      return;
    }

    const isHomeFeed = (window.location.pathname === '/' && !document.querySelector('div[role="dialog"]'));

    if (isHomeFeed && isSoundSessionActive) {
      const viewportCenter = window.innerHeight / 2;
      const feedPosts = Array.from(document.querySelectorAll('main article, article'));
      let activePost = null;
      let minDistance = Infinity;

      for (const post of feedPosts) {
        const rect = post.getBoundingClientRect();
        // Bài viết đang chiếm lĩnh khu vực trung tâm màn hình
        if (rect.bottom > 100 && rect.top < window.innerHeight - 100) {
          const postCenter = rect.top + rect.height / 2;
          const distance = Math.abs(postCenter - viewportCenter);
          if (distance < minDistance) {
            minDistance = distance;
            activePost = post;
          }
        }
      }

      if (activePost) {
        // Nếu bài viết này là Video đơn lẻ hoặc Reels: Nhường âm thanh cho video gốc
        if (isSingleVideoPost(activePost)) {
          pauseCurrentAudio();
          return;
        }

        const bar = activePost.querySelector('.ig-music-feed-bar');
        if (bar) {
          if (bar.classList.contains('state-ready') && bar._startPlayFn) {
            // Nếu bài viết này chưa phát: TỰ ĐỘNG PHÁT NGAY!
            if (currentActive?.badge !== bar) {
              bar._startPlayFn();
            }
          } else if (bar.classList.contains('state-no-music')) {
            pauseCurrentAudio();
          }
        }
        return;
      }
    }

    // Nếu âm thanh đang tắt hoặc bài đang phát trôi hẳn khỏi màn hình:
    if (currentActive?.wrapper) {
      const rect = currentActive.wrapper.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > window.innerHeight) {
        pauseCurrentAudio();
      }
    }
  }

  let scrollThrottleTimer = null;
  window.addEventListener('scroll', () => {
    if (scrollThrottleTimer) return;

    scrollThrottleTimer = setTimeout(() => {
      scrollThrottleTimer = null;
      checkAutoplayOnScroll();
    }, 120);
  }, { passive: true });

  // --- 10. SỰ KIỆN ĐIỀU HƯỚNG VÀ ĐÓNG BÀI VIẾT ---
  window.addEventListener('__IG_NAVIGATED__', () => {
    handlePlaybackNavigation();
    verifyActiveAudioMatchesCurrentView();
    cleanupIfPostClosed();
    scanAndAttachProfileDownload();
    schedulePlayerScan();
    setTimeout(scanAndAttachPlayers, 400);
  });

  window.addEventListener('popstate', () => {
    handlePlaybackNavigation();
    pauseCurrentAudio();
    setTimeout(cleanupIfPostClosed, 40);
    setTimeout(scanAndAttachProfileDownload, 60);
    schedulePlayerScan();
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      pauseCurrentAudio();
      setTimeout(cleanupIfPostClosed, 40);
      setTimeout(cleanupIfPostClosed, 150);
      return;
    }

    // Phím tắt điều khiển Video khi hover chuột qua video (Space, Mũi tên Trái/Phải, Lên/Xuống, M)
    const activeEl = document.activeElement;
    if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.isContentEditable)) {
      return;
    }

    const hoveredCtrl = document.querySelector('.ig-video-controller.is-active, .ig-video-controller:hover');
    const hoveredVideo = hoveredCtrl?.parentElement?.querySelector('video');
    if (hoveredVideo) {
      if (e.code === 'Space') {
        e.preventDefault();
        e.stopPropagation();
        if (hoveredVideo.paused) hoveredVideo.play().catch(() => { });
        else hoveredVideo.pause();
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        e.stopPropagation();
        hoveredVideo.currentTime = Math.max(0, (hoveredVideo.currentTime || 0) - 5);
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
        const dur = hoveredVideo.duration || Infinity;
        hoveredVideo.currentTime = Math.min(dur, (hoveredVideo.currentTime || 0) + 5);
      } else if (e.code === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        hoveredVideo.volume = Math.min(1, (hoveredVideo.volume || 0) + 0.1);
        hoveredVideo.muted = false;
        hoveredVideo._userMuted = false;
        setVideoSoundSessionActive(true);
      } else if (e.code === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        hoveredVideo.volume = Math.max(0, (hoveredVideo.volume || 0) - 0.1);
        if (hoveredVideo.volume === 0) {
          hoveredVideo.muted = true;
          hoveredVideo._userMuted = true;
          setVideoSoundSessionActive(false);
        }
      } else if (e.code === 'KeyM') {
        e.preventDefault();
        e.stopPropagation();
        hoveredVideo.muted = !hoveredVideo.muted;
        hoveredVideo._userMuted = hoveredVideo.muted;
        setVideoSoundSessionActive(!hoveredVideo.muted);
      }
    }
  });

  document.addEventListener('click', (e) => {
    const target = e.target;
    if (target) {
      const isCloseBtn = target.closest(
        'svg[aria-label*="Close"], svg[aria-label*="Đóng"], button[aria-label*="Close"], button[aria-label*="Đóng"]'
      );
      const isDialogBackdrop = target.getAttribute && target.getAttribute('role') === 'dialog';
      if (isCloseBtn || isDialogBackdrop) {
        pauseCurrentAudio();
        setTimeout(cleanupIfPostClosed, 30);
        setTimeout(cleanupIfPostClosed, 120);
      }
    }
  }, true);

  window.addEventListener('resize', () => {
    document.querySelectorAll('.ig-music-feed-bar').forEach(bar => {
      const post = bar.closest('article') || bar.closest('div[role="dialog"]');
      if (post) adjustFeedBarWidth(bar, post);
    });
  }, { passive: true });

  // Kiểm tra đồng bộ âm thanh liên tục (dừng ngay nếu người dùng đóng bài viết hoặc đổi bài)
  setInterval(() => {
    if (currentActive && !currentActive.audio?.paused) {
      verifyActiveAudioMatchesCurrentView();
    }
  }, 250);

  setInterval(() => {
    if (document.hidden) return;
    cleanupIfPostClosed();
    scanAndAttachStoryDownload();
    scanAndAttachProfileDownload();
    if (window.location.pathname.includes('/stories/')) {
      scanAndAttachStoryScrubber();
    } else {
      scanAndAttachVideoControllers();
    }
  }, 3500);

  // Lắng nghe thao tác chuyển slide (click hoặc phím mũi tên) trong Stories/Highlights để kiểm tra nút tải
  document.addEventListener('click', () => {
    if (window.location.pathname.includes('/stories/')) {
      setTimeout(scanAndAttachStoryDownload, 50);
      setTimeout(scanAndAttachStoryDownload, 200);
    }
  }, true);

  document.addEventListener('keydown', (e) => {
    if (window.location.pathname.includes('/stories/') && ['ArrowRight', 'ArrowLeft', ' '].includes(e.key)) {
      setTimeout(scanAndAttachStoryDownload, 50);
      setTimeout(scanAndAttachStoryDownload, 200);
    }
  }, true);

  let debounceTimer = null;
  let storyFastTimer = null;
  const observer = new MutationObserver((mutations) => {
    if (document.hidden) return;
    pauseVideosBehindPostDialog();
    // Chỉ kích hoạt khi có phần tử thực sự thêm/bớt trong DOM
    let hasStructuralChanges = false;
    for (let i = 0; i < mutations.length; i++) {
      if (mutations[i].addedNodes.length > 0 || mutations[i].removedNodes.length > 0) {
        hasStructuralChanges = true;
        break;
      }
    }
    if (!hasStructuralChanges) return;

    if (mutations.some(change => Array.from(change.addedNodes).some(node =>
      node.nodeType === 1 && (node.matches('article, [role="dialog"]') || node.querySelector('article, [role="dialog"]'))
    ))) schedulePlayerScan();

    if (window.location.pathname.includes('/stories/')) {
      if (!storyFastTimer) {
        storyFastTimer = setTimeout(() => {
          storyFastTimer = null;
          scanAndAttachStoryDownload();
        }, 50);
      }
    }

    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      if (document.hidden) return;
      cleanupIfPostClosed();
      scanAndAttachStoryDownload();
      scanAndAttachProfileDownload();
      if (window.location.pathname.includes('/stories/')) {
        scanAndAttachStoryScrubber();
      } else {
        scanAndAttachVideoControllers();
      }

      if ('requestIdleCallback' in window) {
        window.requestIdleCallback(scanAndAttachPlayers);
      } else {
        scanAndAttachPlayers();
      }
    }, 450);
  });

  observer.observe(document.body, { childList: true, subtree: true });

  // Chỉ báo sẵn sàng khi observer và các thành phần phát nhạc đã khởi tạo.
  readInitialCache();
  window.dispatchEvent(new CustomEvent('__IG_CONTENT_READY__'));
  schedulePlayerScan();
  setTimeout(scanAndAttachPlayers, 600);
  setTimeout(scanAndAttachProfileDownload, 200);
  setTimeout(scanAndAttachProfileDownload, 800);
})();
