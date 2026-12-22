if (typeof importScripts === 'function') importScripts('i18n_messages.js', 'i18n.js');
// scripts/background.js - Background Service Worker for Native Chrome Downloads
chrome.runtime.onInstalled.addListener(() => {
  console.log('[InstaTweaks] Background Service Worker đã khởi chạy.');
});

async function fetchArchiveAudio(input, limit) {
  if (typeof input !== 'string' || input.length > 4096 || !Number.isInteger(limit) || limit < 1 || limit > 12 * 1024 * 1024) return null;
  const url = new URL(input);
  if (url.origin !== 'https://cdn.fbsbx.com' || url.username || url.password ||
      !/^\/v\/t59\.3654-21\/(?:[\w.%~-]+\/)*[\w.%~-]+\.mp4$/i.test(url.pathname) ||
      !url.searchParams.get('oh') || !url.searchParams.get('oe')) return null;

  const response = await fetch(url.href, { credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(9500) });
  const mime = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (!response.ok || response.status === 206 || !['video/mp4', 'audio/mp4', 'audio/mpeg'].includes(mime) ||
      Number(response.headers.get('content-length')) > limit || !response.body) {
    await response.body?.cancel();
    return null;
  }

  const reader = response.body.getReader();
  const parts = [];
  let bytes = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) {
        await reader.cancel();
        return null;
      }
      // Tin nhắn nội bộ Chrome truyền JSON, nên mã hóa từng phần dữ liệu nhị phân.
      for (let i = 0; i < value.length; i += 32768) {
        parts.push(btoa(String.fromCharCode(...value.subarray(i, i + 32768))));
      }
    }
  } finally {
    reader.releaseLock();
  }
  return bytes ? { mime, parts } : null;
}

let releaseCheck;

async function getNewRelease() {
  const { igtReleaseCache: cache } = await chrome.storage.local.get('igtReleaseCache');
  let release = cache?.release;
  if (!cache || Date.now() >= cache.retryAt) {
    let ttl = 12 * 60 * 60 * 1000;
    try {
      const response = await fetch('https://api.github.com/repos/khoaab112/InstaTweaks/releases/latest', {
        credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(8000)
      });
      if (response.status === 404) {
        release = null;
      } else {
        if (!response.ok) throw Error('Release check failed');
        const data = await response.json();
        const version = /^v?(\d+(?:\.\d+){0,3})$/i.exec(data.tag_name)?.[1];
        release = version && !data.draft && !data.prerelease ? {
          version, tag: data.tag_name, notes: (data.body || data.name || '').trim().slice(0, 4000)
        } : null;
      }
    } catch {
      // Giữ thông báo đã lưu khi mất mạng hoặc GitHub giới hạn truy cập.
      ttl = 30 * 60 * 1000;
    }
    await chrome.storage.local.set({ igtReleaseCache: { release: release || null, retryAt: Date.now() + ttl } });
  }
  if (!release) return null;
  const installed = chrome.runtime.getManifest().version.split('.').map(Number);
  const latest = release.version.split('.').map(Number);
  for (let i = 0; i < 4; i++) {
    const diff = (latest[i] || 0) - (installed[i] || 0);
    if (diff) return diff > 0 ? release : null;
  }
  return null;
}

// Lắng nghe các yêu cầu tải file trực tiếp qua chrome.downloads API
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'check_release') {
    releaseCheck ??= getNewRelease().finally(() => { releaseCheck = null; });
    releaseCheck.then(sendResponse, () => sendResponse(null));
    return true;
  }

  if (message.action === 'fetch_archive_audio') {
    if (sender.id !== chrome.runtime.id || sender.origin !== 'https://www.instagram.com' || !sender.tab) {
      sendResponse(null);
      return false;
    }
    fetchArchiveAudio(message.url, message.limit).then(sendResponse, () => sendResponse(null));
    return true;
  }

  if (message.action === 'download_file') {
    const { url, filename } = message;
    if (!url) {
      sendResponse({ success: false, error: (IGT_I18N.t("VI_0001")) });
      return false;
    }

    try {
      chrome.downloads.download({
        url: url,
        filename: filename,
        saveAs: false,
        conflictAction: 'uniquify'
      }, (downloadId) => {
        if (chrome.runtime.lastError) {
          console.warn('[InstaTweaks] Download error:', chrome.runtime.lastError.message, filename);
          sendResponse({ success: false, error: chrome.runtime.lastError.message });
        } else {
          sendResponse({ success: true, downloadId });
        }
      });
    } catch (err) {
      console.warn('[InstaTweaks] Download exception:', err, filename);
      sendResponse({ success: false, error: err.message });
    }

    return true; // Giữ channel mở để sendResponse async
  }

  if (message.action === 'open_downloads_folder') {
    try {
      chrome.downloads.showDefaultFolder();
      sendResponse({ success: true });
    } catch (err) {
      sendResponse({ success: false, error: err.message });
    }
    return true;
  }

  if (message.action === 'reload_extension') {
    console.log('[InstaTweaks] Reloading extension via chrome.runtime.reload()...');
    chrome.runtime.reload();
    sendResponse({ success: true });
    return true;
  }

  // Thông báo Desktop Notification chuẩn của Windows / Chrome (Ảnh 1)
  if (message.action === 'show_desktop_notification') {
    const { title, text, sender } = message;
    IGT_I18N.ready.then(() => {
      try {
        chrome.notifications.create({
          type: 'basic',
          iconUrl: 'icons/icon128.png',
          title: title || IGT_I18N.t('VI_0002'),
          message: text ? `${sender || IGT_I18N.t('VI_0003')}: "${text}"` : IGT_I18N.t('VI_0004', sender || IGT_I18N.t('VI_0003')),
          priority: 2,
          requireInteraction: true
        });
        sendResponse({ success: true });
      } catch (e) {
        sendResponse({ success: false, error: e.message });
      }
    });
    return true;
  }

  // Tải ảnh hoặc âm thanh ngoài dạng Data URL (vượt qua kiểm tra Content Security Policy của Instagram)
  if (message.action === 'fetch_image_as_data_url' || message.action === 'fetch_audio_as_data_url') {
    const { url } = message;
    if (!url) {
      sendResponse({ success: false, error: 'Empty URL' });
      return false;
    }
    fetch(url)
      .then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const cType = res.headers.get('content-type') || '';
        return res.arrayBuffer().then(buf => ({ buf, cType }));
      })
      .then(({ buf, cType }) => {
        let mime = 'audio/mp4';
        if (message.action === 'fetch_image_as_data_url') {
          mime = cType.includes('png') ? 'image/png' : (cType.includes('webp') ? 'image/webp' : 'image/jpeg');
        } else {
          // Chuẩn hóa mọi âm thanh Apple/iTunes (audio/x-m4p, audio/aac, audio/m4a) về audio/mp4 chuẩn để Chrome giải mã
          if (cType.includes('mpeg') || cType.includes('mp3')) mime = 'audio/mpeg';
          else if (cType.includes('wav')) mime = 'audio/wav';
          else mime = 'audio/mp4';
        }
        const blob = new Blob([buf], { type: mime });
        const reader = new FileReader();
        reader.onloadend = () => {
          let dataUrl = reader.result;
          if (typeof dataUrl === 'string' && dataUrl.startsWith('data:audio/x-m4p')) {
            dataUrl = dataUrl.replace('data:audio/x-m4p', 'data:audio/mp4');
          }
          sendResponse({ success: true, dataUrl, mime });
        };
        reader.onerror = () => {
          sendResponse({ success: false, error: 'FileReader error' });
        };
        reader.readAsDataURL(blob);
      })
      .catch(err => {
        console.warn('[InstaTweaks Background] Fetch media error:', err.message, url);
        sendResponse({ success: false, error: err.message });
      });
    return true;
  }

  // Proxy tìm kiếm bài hát Apple Music / iTunes API (hoàn toàn miễn nhiễm với CSP connect-src của Instagram)
  if (message.action === 'proxy_itunes_search') {
    const { term, limit = 50, entity = 'song', country = 'VN' } = message;
    const apiUrl = `https://itunes.apple.com/search?term=${encodeURIComponent(term || '')}&entity=${entity}&limit=${limit}&country=${country}`;
    
    fetch(apiUrl)
      .then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then(data => {
        if (data && Array.isArray(data.results) && data.results.length > 0) {
          sendResponse({ success: true, results: data.results });
        } else {
          // Retry tìm kiếm toàn cầu nếu kho VN ít bài
          return fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(term || '')}&entity=${entity}&limit=${limit}`)
            .then(r2 => r2.json())
            .then(d2 => sendResponse({ success: true, results: (d2 && d2.results) || [] }));
        }
      })
      .catch(err => {
        // Fallback retry không kèm country code
        fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(term || '')}&entity=${entity}&limit=${limit}`)
          .then(r => r.json())
          .then(d => sendResponse({ success: true, results: (d && d.results) || [] }))
          .catch(e => sendResponse({ success: false, error: e.message, results: [] }));
      });
    return true;
  }
});
