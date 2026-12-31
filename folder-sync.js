/**
 * folder-sync.js
 * External folder persistence using the File System Access API + IndexedDB.
 * Keeps a single `website-organizer-data.json` file inside a user-selected folder
 * so data survives removing and reinstalling the extension.
 */

(function (window) {
  'use strict';

  const DB_NAME = 'websiteOrganizerFolderSyncDB';
  const STORE_NAME = 'handles';
  const HANDLE_KEY = 'dataFolder';
  const DATA_FILENAME = 'website-organizer-data.json';
  const UPDATED_KEY = 'websiteOrganizerLastUpdatedV1';

  const STORAGE_KEYS = {
    categories: 'websiteOrganizerCategoriesV4',
    quickAccess: 'websiteOrganizerQuickAccessV2',
    theme: 'websiteOrganizerThemeSettingsV3',
    appearance: 'websiteOrganizerAppearanceV1',
    fontPreference: 'websiteOrganizerFontPreference',
    importedFonts: 'websiteOrganizerCustomImportedFontsV1',
    nameFonts: 'websiteOrganizerNameFontsV1'
  };

  const LEGACY_CATEGORY_KEYS = [
    'websiteOrganizerCategoriesV3',
    'websiteOrganizerCategoriesV2',
    'websiteOrganizerCategories',
    'website_organizer_data'
  ];

  // Matches defaultCategories / defaultQuickAccess in app.js
  const DEFAULT_BOILERPLATE = [
    ['cat-work', 'Work', [
      ['link-work-1', 'LinkedIn', 'https://www.linkedin.com/'],
      ['link-work-2', 'GitHub', 'https://github.com/']
    ]],
    ['cat-coding', 'Coding', [
      ['link-coding-1', 'LeetCode', 'https://leetcode.com/'],
      ['link-coding-2', 'CodeChef', 'https://www.codechef.com/']
    ]],
    ['cat-ai-coding', 'AI Coding', [
      ['link-ai-coding-1', 'Lovable AI', 'https://lovable.dev/'],
      ['link-ai-coding-2', 'Base44', 'https://base44.com/']
    ]],
    ['cat-typing', 'Typing', [
      ['link-typing-1', 'TypingClub', 'https://www.edclub.com/sportal/'],
      ['link-typing-2', 'Monkeytype', 'https://monkeytype.com/']
    ]],
    ['cat-social', 'Social', [
      ['link-social-1', 'YouTube', 'https://www.youtube.com/'],
      ['link-social-2', 'Twitter', 'https://twitter.com/']
    ]]
  ];

  const DEFAULT_QA = [
    ['LinkedIn', 'https://www.linkedin.com/'],
    ['GitHub', 'https://github.com/'],
    ['LeetCode', 'https://leetcode.com/'],
    ['Monkeytype', 'https://monkeytype.com/'],
    ['YouTube', 'https://www.youtube.com/']
  ];

  const $ = id => document.getElementById(id);

  let dirHandle = null;
  let permissionState = 'none'; // 'none' | 'prompt' | 'granted' | 'denied'
  let bannerDismissed = false;
  let saveTimer = null;
  let pendingWrite = false;
  let writeQueue = Promise.resolve();
  let disconnecting = false;

  function isSupported() {
    return typeof window.showDirectoryPicker === 'function' && 'indexedDB' in window;
  }

  function toast(msg) {
    window.UI?.showToast?.(msg);
  }

  function readJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  function getLocalUpdatedAt() {
    try {
      return Number(localStorage.getItem(UPDATED_KEY)) || 0;
    } catch {
      return 0;
    }
  }

  function setLocalUpdatedAt(ts) {
    try {
      localStorage.setItem(UPDATED_KEY, String(Number(ts) || Date.now()));
    } catch {}
  }

  function isDefaultCategories(cats) {
    if (!Array.isArray(cats) || cats.length !== DEFAULT_BOILERPLATE.length) return false;
    return DEFAULT_BOILERPLATE.every(([id, name, defLinks], i) => {
      const cat = cats[i];
      if (!cat || cat.id !== id || cat.name !== name || cat.accentColor) return false;
      if (!Array.isArray(cat.links) || cat.links.length !== defLinks.length) return false;
      return defLinks.every(([lId, lName, lUrl], j) => {
        const l = cat.links[j];
        return Boolean(
          l &&
          l.id === lId &&
          l.name === lName &&
          l.url === lUrl &&
          !(l.description || '').trim()
        );
      });
    });
  }

  function isDefaultQuickAccess(qa) {
    if (!Array.isArray(qa) || qa.length !== DEFAULT_QA.length) return false;
    return DEFAULT_QA.every(([name, url], i) => {
      const item = qa[i];
      return Boolean(item && item.name === name && item.url === url);
    });
  }

  function hasUserEdits() {
    if (readJson(STORAGE_KEYS.theme, null) !== null) return true;
    if (readJson(STORAGE_KEYS.appearance, null) !== null) return true;

    try {
      const fp = localStorage.getItem(STORAGE_KEYS.fontPreference);
      if (fp && fp !== 'newsreader') return true;
    } catch {}

    const imported = readJson(STORAGE_KEYS.importedFonts, []);
    if (Array.isArray(imported) && imported.length > 0) return true;

    const nameFonts = readJson(STORAGE_KEYS.nameFonts, {});
    if (nameFonts && (nameFonts.website || nameFonts.category)) return true;

    for (const k of LEGACY_CATEGORY_KEYS) {
      try { if (localStorage.getItem(k) !== null) return true; } catch {}
    }

    try {
      const rawCats = localStorage.getItem(STORAGE_KEYS.categories);
      if (rawCats !== null) {
        const parsed = JSON.parse(rawCats);
        if (!isDefaultCategories(parsed)) return true;
      }
    } catch {
      return true;
    }

    try {
      if (localStorage.getItem('websiteOrganizerQuickAccessV1') !== null) return true;
      const rawQa = localStorage.getItem(STORAGE_KEYS.quickAccess);
      if (rawQa !== null) {
        const parsed = JSON.parse(rawQa);
        if (!isDefaultQuickAccess(parsed)) return true;
      }
    } catch {
      return true;
    }

    return false;
  }

  // ── IndexedDB Handle Storage ──────────────────────────────────────

  function openDb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE_NAME)) {
          req.result.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function getStoredHandle() {
    try {
      const db = await openDb();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(HANDLE_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
    } catch {
      return null;
    }
  }

  async function setStoredHandle(handle) {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const req = tx.objectStore(STORE_NAME).put(handle, HANDLE_KEY);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  async function clearStoredHandle() {
    try {
      const db = await openDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const req = tx.objectStore(STORE_NAME).delete(HANDLE_KEY);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch {}
  }

  // ── Payload & File I/O ────────────────────────────────────────────

  function buildPayload(updatedAt = getLocalUpdatedAt() || Date.now()) {
    return {
      version: 3,
      updatedAt,
      exportedAt: new Date(updatedAt).toISOString(),
      categories: window.App?.categories || [],
      quickAccess: window.App?.quickAccessList || [],
      settings: {
        theme: readJson(STORAGE_KEYS.theme, null),
        appearance: readJson(STORAGE_KEYS.appearance, null),
        fontPreference: (() => {
          try { return localStorage.getItem(STORAGE_KEYS.fontPreference) || null; } catch { return null; }
        })(),
        importedFonts: readJson(STORAGE_KEYS.importedFonts, []),
        nameFonts: readJson(STORAGE_KEYS.nameFonts, {})
      }
    };
  }

  function buildEmptyPayload(updatedAt = Date.now()) {
    return {
      version: 3,
      updatedAt,
      exportedAt: new Date(updatedAt).toISOString(),
      categories: [],
      quickAccess: [],
      settings: {
        theme: null,
        appearance: null,
        fontPreference: null,
        importedFonts: [],
        nameFonts: {}
      }
    };
  }

  async function readFolderData(handle) {
    try {
      const fileHandle = await handle.getFileHandle(DATA_FILENAME, { create: false });
      const file = await fileHandle.getFile();
      const text = await file.text();
      const data = JSON.parse(text);
      if (!data || typeof data !== 'object' || !Array.isArray(data.categories)) {
        throw new Error('Invalid data format in ' + DATA_FILENAME);
      }
      return { exists: true, data };
    } catch (err) {
      if (err?.name === 'NotFoundError') return { exists: false, data: null };
      throw err;
    }
  }

  async function writeFolderData(handle, payload) {
    const fileHandle = await handle.getFileHandle(DATA_FILENAME, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(JSON.stringify(payload, null, 2));
    await writable.close();
  }

  function syncAppearanceDOM(theme, appearance) {
    const colorsGrid = $('colorsGrid');
    const selectedColor = theme?.type === 'color' ? theme.value : null;
    colorsGrid?.querySelectorAll('.color-swatch-btn').forEach(btn => {
      const active = Boolean(selectedColor && btn.dataset.color === selectedColor);
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    const accentTitle = appearance?.accentTitle || '#aaf3df';
    $('accentColorsGrid')?.querySelectorAll('.accent-swatch-btn').forEach(btn => {
      const active = btn.dataset.title === accentTitle;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    const op = appearance?.cardOpacity !== undefined
      ? Math.min(0.65, Math.max(0.06, Number(appearance.cardOpacity) || 0.18))
      : 0.18;
    const slider = $('cardOpacitySlider');
    const label = $('cardOpacityValue');
    if (slider) slider.value = String(op);
    if (label) label.textContent = Math.round(op * 100) + '%';
  }

  function applyLoadedData(data) {
    if (!window.App || !data || !Array.isArray(data.categories)) {
      return { reloading: false };
    }

    const normFont = id => (!id || id === 'newsreader') ? null : id;
    const prevFonts = JSON.stringify({
      f: normFont((() => { try { return localStorage.getItem(STORAGE_KEYS.fontPreference) || null; } catch { return null; } })()),
      i: readJson(STORAGE_KEYS.importedFonts, []),
      n: readJson(STORAGE_KEYS.nameFonts, {})
    });

    // Replace categories & quick access completely (never merge with boilerplate)
    window.App.categories = window.App.cleanImportedCategories(data.categories);
    try {
      LEGACY_CATEGORY_KEYS.forEach(k => localStorage.removeItem(k));
      localStorage.setItem(STORAGE_KEYS.categories, JSON.stringify(window.App.categories));
    } catch {}

    window.App.quickAccessList = Array.isArray(data.quickAccess)
      ? window.App.cleanImportedQuickAccess(data.quickAccess)
      : [];
    try {
      localStorage.removeItem('websiteOrganizerQuickAccessV1');
      localStorage.setItem(STORAGE_KEYS.quickAccess, JSON.stringify(window.App.quickAccessList));
    } catch {}

    // Reset appearance & font keys first so nothing from boilerplate leaks in
    let appliedTheme = null;
    let appliedAppearance = null;
    try {
      localStorage.removeItem(STORAGE_KEYS.theme);
      localStorage.removeItem(STORAGE_KEYS.appearance);
      localStorage.removeItem(STORAGE_KEYS.fontPreference);
      localStorage.setItem(STORAGE_KEYS.importedFonts, JSON.stringify([]));
      localStorage.setItem(STORAGE_KEYS.nameFonts, JSON.stringify({}));
    } catch {}

    document.body.style.backgroundColor = '#101820';
    document.body.style.backgroundImage = 'var(--default-bg-image)';
    document.documentElement.style.setProperty('--accent-title', '#aaf3df');
    document.documentElement.style.setProperty('--accent-dot', '#e8b5ff');
    document.documentElement.style.setProperty('--card-bg', 'rgba(25, 40, 50, .18)');

    if (data.settings && typeof data.settings === 'object') {
      const s = data.settings;

      if (s.theme && s.theme.type === 'color' && typeof s.theme.value === 'string' && /^#[0-9a-f]{3,8}$/i.test(s.theme.value.trim())) {
        appliedTheme = { type: 'color', value: s.theme.value.trim() };
        try { localStorage.setItem(STORAGE_KEYS.theme, JSON.stringify(appliedTheme)); } catch {}
      } else if (s.theme && s.theme.type === 'image' && window.App.sanitizeThemeImageUrl(s.theme.value)) {
        appliedTheme = { type: 'image', value: s.theme.value.trim() };
        try { localStorage.setItem(STORAGE_KEYS.theme, JSON.stringify(appliedTheme)); } catch {}
      }

      if (s.appearance && typeof s.appearance === 'object') {
        const nextApp = {};
        if (typeof s.appearance.accentTitle === 'string' && /^#[0-9a-f]{3,8}$/i.test(s.appearance.accentTitle.trim())) {
          nextApp.accentTitle = s.appearance.accentTitle.trim();
        }
        if (typeof s.appearance.accentDot === 'string' && /^#[0-9a-f]{3,8}$/i.test(s.appearance.accentDot.trim())) {
          nextApp.accentDot = s.appearance.accentDot.trim();
        }
        if (s.appearance.cardOpacity !== undefined) {
          nextApp.cardOpacity = Math.min(0.65, Math.max(0.06, Number(s.appearance.cardOpacity) || 0.18));
        }
        if (Object.keys(nextApp).length) {
          appliedAppearance = nextApp;
          try { localStorage.setItem(STORAGE_KEYS.appearance, JSON.stringify(nextApp)); } catch {}
        }
      }

      if (typeof s.fontPreference === 'string' && s.fontPreference) {
        try { localStorage.setItem(STORAGE_KEYS.fontPreference, s.fontPreference); } catch {}
      }

      if (Array.isArray(s.importedFonts)) {
        const cleanFonts = s.importedFonts.filter(n => typeof n === 'string');
        try { localStorage.setItem(STORAGE_KEYS.importedFonts, JSON.stringify(cleanFonts)); } catch {}
      }

      if (s.nameFonts && typeof s.nameFonts === 'object') {
        const cleanMap = {};
        if (typeof s.nameFonts.website === 'string') cleanMap.website = s.nameFonts.website;
        if (typeof s.nameFonts.category === 'string') cleanMap.category = s.nameFonts.category;
        try { localStorage.setItem(STORAGE_KEYS.nameFonts, JSON.stringify(cleanMap)); } catch {}
      }
    }

    const nextFonts = JSON.stringify({
      f: normFont((() => { try { return localStorage.getItem(STORAGE_KEYS.fontPreference) || null; } catch { return null; } })()),
      i: readJson(STORAGE_KEYS.importedFonts, []),
      n: readJson(STORAGE_KEYS.nameFonts, {})
    });
    const fontsChanged = prevFonts !== nextFonts;

    setLocalUpdatedAt(Number(data.updatedAt) || Date.now());
    window.App.initSavedTheme?.();
    syncAppearanceDOM(appliedTheme, appliedAppearance);
    window.UI?.render?.();

    if (fontsChanged) {
      toast('✅ Loaded folder data — refreshing fonts…');
      setTimeout(() => window.location.reload(), 450);
      return { reloading: true };
    }
    return { reloading: false };
  }

  // ── UI Updates ────────────────────────────────────────────────────

  function setModalStatus(ok, msg) {
    const el = $('folderSyncStatus');
    if (!el) return;
    if (!msg) {
      el.style.display = 'none';
      return;
    }
    el.style.display = 'block';
    el.style.color = ok ? '#4ade80' : '#f87171';
    el.textContent = msg;
  }

  function updateStatusUI() {
    const menuBtn = $('folderSyncButton');
    const menuIcon = menuBtn?.querySelector('.emoji-icon');
    const menuLabel = menuBtn?.querySelector('.menu-label');
    const banner = $('folderSyncBanner');
    const bannerName = $('folderSyncBannerName');
    const stateText = $('folderSyncStateText');
    const folderNameEl = $('folderSyncFolderName');

    const connectBtn = $('folderSyncConnectBtn');
    const reconnectBtn = $('folderSyncReconnectBtn');
    const saveNowBtn = $('folderSyncSaveNowBtn');
    const reloadBtn = $('folderSyncReloadBtn');
    const disconnectBtn = $('folderSyncDisconnectBtn');

    const folderName = dirHandle?.name || '';

    if (menuIcon && menuLabel) {
      if (!isSupported()) {
        menuIcon.textContent = '📁';
        menuLabel.textContent = 'Data Folder';
      } else if (dirHandle && permissionState === 'granted') {
        menuIcon.textContent = '📂';
        menuLabel.textContent = 'Data Folder (On)';
      } else if (dirHandle) {
        menuIcon.textContent = '⚠️';
        menuLabel.textContent = 'Reconnect Folder';
      } else {
        menuIcon.textContent = '📁';
        menuLabel.textContent = 'Data Folder';
      }
    }

    if (banner) {
      const showBanner = Boolean(dirHandle && permissionState !== 'granted' && !bannerDismissed);
      banner.hidden = !showBanner;
      if (bannerName && folderName) bannerName.textContent = folderName;
    }

    if (stateText && folderNameEl) {
      if (!isSupported()) {
        stateText.textContent = 'Not supported in this browser';
        stateText.style.color = '#f87171';
        folderNameEl.textContent = 'Use desktop Chrome, Edge, or Opera — or stick with Backup / Restore (JSON).';
      } else if (!dirHandle) {
        stateText.textContent = 'Not connected';
        stateText.style.color = '#cbd5e1';
        folderNameEl.textContent = 'Browser storage only (wiped if extension is removed).';
      } else if (permissionState === 'granted') {
        stateText.textContent = 'Connected & auto-saving';
        stateText.style.color = '#4ade80';
        folderNameEl.textContent = `${folderName} / ${DATA_FILENAME}`;
      } else {
        stateText.textContent = 'Permission needed after restart';
        stateText.style.color = '#fde047';
        folderNameEl.textContent = `${folderName} / ${DATA_FILENAME}`;
      }
    }

    if (connectBtn) {
      connectBtn.hidden = !isSupported();
      connectBtn.textContent = dirHandle ? 'Change Folder' : 'Connect Data Folder';
    }
    if (reconnectBtn) reconnectBtn.hidden = !(dirHandle && permissionState !== 'granted');
    if (saveNowBtn) saveNowBtn.hidden = !(dirHandle && permissionState === 'granted');
    if (reloadBtn) reloadBtn.hidden = !(dirHandle && permissionState === 'granted');
    if (disconnectBtn) disconnectBtn.hidden = !dirHandle;
  }

  // ── Error Handling & Sync Logic ───────────────────────────────────

  async function handleFileError(err) {
    if (err?.name === 'NotAllowedError') {
      permissionState = 'prompt';
      bannerDismissed = false;
      updateStatusUI();
      setModalStatus(false, 'Permission paused. Click Reconnect Folder.');
      return;
    }
    if (err?.name === 'NotFoundError') {
      await clearStoredHandle();
      dirHandle = null;
      permissionState = 'none';
      updateStatusUI();
      toast('⚠️ Data folder was moved or deleted. Reconnect via + → Data Folder.');
      setModalStatus(false, 'Folder not found. Please pick it again.');
      return;
    }
    console.warn('Folder sync error:', err);
    toast('⚠️ Folder sync failed: ' + (err?.message || 'Unknown error'));
    setModalStatus(false, 'Sync error: ' + (err?.message || 'Check folder permissions.'));
  }

  async function syncWithFolder() {
    if (!dirHandle || permissionState !== 'granted' || disconnecting) return;
    try {
      const remote = await readFolderData(dirHandle);
      const localTs = getLocalUpdatedAt();

      if (!remote.exists) {
        const ts = localTs || Date.now();
        setLocalUpdatedAt(ts);
        await writeFolderData(dirHandle, buildPayload(ts));
        return;
      }

      const fileTs = Number(remote.data.updatedAt) || 0;
      if (fileTs > localTs || (!localTs && !hasUserEdits())) {
        applyLoadedData(remote.data);
      } else if (localTs > fileTs && fileTs > 0) {
        await writeFolderData(dirHandle, buildPayload(localTs));
      } else if (localTs > 0 && fileTs === 0) {
        await writeFolderData(dirHandle, buildPayload(localTs));
      }
    } catch (err) {
      await handleFileError(err);
    }
  }

  function flushSave() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (disconnecting || !pendingWrite) return writeQueue;
    pendingWrite = false;

    if (!dirHandle || permissionState !== 'granted') return writeQueue;
    const payload = buildPayload(getLocalUpdatedAt() || Date.now());
    const target = dirHandle;

    writeQueue = writeQueue.then(async () => {
      try {
        await writeFolderData(target, payload);
      } catch (err) {
        await handleFileError(err);
      }
    });
    return writeQueue;
  }

  // ── Public Actions ────────────────────────────────────────────────

  const FolderSync = {
    async init() {
      this.bindUI();
      if (!isSupported()) {
        updateStatusUI();
        return;
      }

      dirHandle = await getStoredHandle();
      if (!dirHandle) {
        permissionState = 'none';
        updateStatusUI();
        return;
      }

      try {
        permissionState = await dirHandle.queryPermission({ mode: 'readwrite' });
      } catch {
        permissionState = 'prompt';
      }
      updateStatusUI();

      if (permissionState === 'granted') {
        await syncWithFolder();
      }
    },

    scheduleSave() {
      if (disconnecting) return;
      setLocalUpdatedAt(Date.now());
      if (!dirHandle || permissionState !== 'granted') return;
      pendingWrite = true;
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => { flushSave(); }, 300);
    },

    async connectFolder() {
      if (disconnecting) return;
      if (!isSupported()) {
        toast('Folder sync requires desktop Chrome, Edge, or Opera. Use Backup / Restore (JSON).');
        return;
      }
      try {
        const picked = await window.showDirectoryPicker({
          id: 'website-organizer-data',
          mode: 'readwrite'
        });

        const remote = await readFolderData(picked);
        if (remote.exists) {
          if (hasUserEdits()) {
            const loadFromFolder = window.confirm(
              `Found existing "${DATA_FILENAME}" in "${picked.name}".\n\n` +
              'OK = Replace current browser data with the folder preset (no merging)\n' +
              'Cancel = Cancel connecting (nothing will be changed)'
            );
            if (!loadFromFolder) {
              setModalStatus(false, 'Canceled. Existing file in folder was left untouched.');
              return;
            }
          }
          clearTimeout(saveTimer);
          saveTimer = null;
          pendingWrite = false;
          await setStoredHandle(picked);
          dirHandle = picked;
          permissionState = 'granted';
          bannerDismissed = false;
          updateStatusUI();
          const res = applyLoadedData(remote.data);
          setModalStatus(true, `✅ Loaded data from "${picked.name}".`);
          if (!res.reloading) toast(`✅ Connected & loaded "${picked.name}".`);
        } else {
          // Brand-new empty folder: remove boilerplate if untouched, or confirm if user made edits
          const edited = hasUserEdits();
          if (edited) {
            const saveCurrent = window.confirm(
              `No "${DATA_FILENAME}" found in "${picked.name}".\n\n` +
              'OK = Save your current websites & settings into this new folder\n' +
              'Cancel = Cancel connecting (nothing will be changed)'
            );
            if (!saveCurrent) {
              setModalStatus(false, 'Canceled. New folder was left empty.');
              return;
            }
          }

          clearTimeout(saveTimer);
          saveTimer = null;
          pendingWrite = false;

          const ts = edited ? (getLocalUpdatedAt() || Date.now()) : Date.now();
          const payload = edited ? buildPayload(ts) : buildEmptyPayload(ts);
          await writeFolderData(picked, payload);
          setLocalUpdatedAt(ts);
          await setStoredHandle(picked);
          dirHandle = picked;
          permissionState = 'granted';
          bannerDismissed = false;
          updateStatusUI();

          if (!edited) {
            const res = applyLoadedData(payload);
            setModalStatus(true, `✅ Connected empty folder "${picked.name}". Boilerplate removed.`);
            if (!res.reloading) toast('✅ New folder connected — use + → New category to add your own.');
          } else {
            setModalStatus(true, `✅ Connected & saved ${DATA_FILENAME} in "${picked.name}".`);
            toast(`✅ Data folder connected: ${picked.name}`);
          }
        }
      } catch (err) {
        if (err?.name === 'AbortError') return;
        if (err?.name === 'SecurityError') {
          setModalStatus(false, 'Chrome blocks top-level folders (Documents, Downloads, Desktop). Pick a subfolder inside them.');
          toast('⚠️ Pick a subfolder (like Documents\\WebsiteOrganizer).');
          return;
        }
        await handleFileError(err);
      }
    },

    async reconnectFolder() {
      if (disconnecting || !dirHandle) return;
      try {
        const perm = await dirHandle.requestPermission({ mode: 'readwrite' });
        permissionState = perm;
        bannerDismissed = false;
        updateStatusUI();
        if (perm === 'granted') {
          await syncWithFolder();
          setModalStatus(true, '✅ Reconnected and synced.');
          toast('✅ Data folder reconnected.');
        } else {
          setModalStatus(false, 'Permission not granted. Click Reconnect to try again.');
        }
      } catch (err) {
        await handleFileError(err);
      }
    },

    async saveNow() {
      if (disconnecting || !dirHandle) return;
      try {
        if (permissionState !== 'granted') {
          permissionState = await dirHandle.requestPermission({ mode: 'readwrite' });
          updateStatusUI();
          if (permissionState !== 'granted') return;
        }
        const ts = Date.now();
        setLocalUpdatedAt(ts);
        pendingWrite = false;
        clearTimeout(saveTimer);
        await writeFolderData(dirHandle, buildPayload(ts));
        setModalStatus(true, `✅ Saved to ${dirHandle.name}/${DATA_FILENAME}.`);
        toast('✅ Saved to data folder.');
      } catch (err) {
        await handleFileError(err);
      }
    },

    async reloadFromFolder() {
      if (disconnecting || !dirHandle || permissionState !== 'granted') return;
      try {
        const remote = await readFolderData(dirHandle);
        if (!remote.exists) {
          setModalStatus(false, `${DATA_FILENAME} was not found in "${dirHandle.name}".`);
          return;
        }
        const res = applyLoadedData(remote.data);
        setModalStatus(true, `✅ Reloaded from "${dirHandle.name}".`);
        if (!res.reloading) toast('✅ Reloaded data from folder.');
      } catch (err) {
        await handleFileError(err);
      }
    },

    async disconnect() {
      if (disconnecting || !dirHandle) return;

      // Request write permission FIRST while the click gesture is active.
      if (permissionState !== 'granted') {
        try {
          permissionState = await dirHandle.requestPermission({ mode: 'readwrite' });
        } catch (err) {
          await handleFileError(err);
          setModalStatus(false, 'Permission check failed — nothing was cleared.');
          return;
        }
        updateStatusUI();
        if (permissionState !== 'granted') {
          setModalStatus(false, 'Permission needed to save before disconnecting. Nothing was cleared.');
          return;
        }
      }

      disconnecting = true;
      clearTimeout(saveTimer);
      saveTimer = null;

      const disconnectBtn = $('folderSyncDisconnectBtn');
      const originalLabel = disconnectBtn?.textContent || 'Disconnect';
      const otherButtons = [
        $('folderSyncConnectBtn'),
        $('folderSyncReconnectBtn'),
        $('folderSyncSaveNowBtn'),
        $('folderSyncReloadBtn'),
        $('folderSyncCloseBtn')
      ].filter(Boolean);

      const restoreUI = () => {
        disconnecting = false;
        if (disconnectBtn) {
          disconnectBtn.classList.remove('btn-loading');
          disconnectBtn.disabled = false;
          disconnectBtn.textContent = originalLabel;
        }
        otherButtons.forEach(btn => { btn.disabled = false; });
      };

      if (disconnectBtn) {
        const spinner = document.createElement('span');
        spinner.className = 'btn-spinner';
        spinner.setAttribute('aria-hidden', 'true');
        const label = document.createElement('span');
        label.textContent = 'Disconnecting…';
        disconnectBtn.replaceChildren(spinner, label);
        disconnectBtn.classList.add('btn-loading');
        disconnectBtn.disabled = true;
      }
      otherButtons.forEach(btn => { btn.disabled = true; });
      setModalStatus(true, 'Saving latest data to folder…');

      try {
        await new Promise(resolve => setTimeout(resolve, 300));
        await writeQueue;

        const ts = getLocalUpdatedAt() || Date.now();
        setLocalUpdatedAt(ts);
        await writeFolderData(dirHandle, buildPayload(ts));
      } catch (err) {
        await handleFileError(err);
        restoreUI();
        setModalStatus(false, 'Could not save to folder — local data was NOT cleared. ' + (err?.message || ''));
        return;
      }

      pendingWrite = false;
      await clearStoredHandle();
      dirHandle = null;
      permissionState = 'none';
      bannerDismissed = false;

      try {
        localStorage.clear();
      } catch {}

      window.location.reload();
    },

    bindUI() {
      const menuBtn = $('folderSyncButton');
      const overlay = $('folderSyncOverlay');
      const closeBtn = $('folderSyncCloseBtn');

      menuBtn?.addEventListener('click', () => {
        if (disconnecting) return;
        window.UI?.closeActionMenu?.();
        setModalStatus(true, '');
        updateStatusUI();
        if (overlay) {
          window.UI?.rememberModalTrigger?.(overlay, menuBtn, () => $('plusButton'));
          overlay.hidden = false;
        }
      });

      closeBtn?.addEventListener('click', () => {
        if (disconnecting) return;
        window.UI?.closeModal?.(overlay);
      });
      overlay?.addEventListener('click', e => {
        if (disconnecting) return;
        if (e.target === overlay) window.UI?.closeModal?.(overlay);
      });

      document.addEventListener('keydown', e => {
        if (disconnecting && e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
        }
      }, true);

      // Sync other open New Tabs when Disconnect clears localStorage,
      // and lock their flushSave() so pagehide cannot overwrite the folder.
      window.addEventListener('storage', e => {
        if (e.key === null) {
          disconnecting = true;
          clearTimeout(saveTimer);
          saveTimer = null;
          pendingWrite = false;
          window.location.reload();
        }
      });

      $('folderSyncConnectBtn')?.addEventListener('click', () => this.connectFolder());
      $('folderSyncReconnectBtn')?.addEventListener('click', () => this.reconnectFolder());
      $('folderSyncSaveNowBtn')?.addEventListener('click', () => this.saveNow());
      $('folderSyncReloadBtn')?.addEventListener('click', () => this.reloadFromFolder());
      $('folderSyncDisconnectBtn')?.addEventListener('click', () => this.disconnect());

      $('folderSyncBannerReconnectBtn')?.addEventListener('click', () => this.reconnectFolder());
      $('folderSyncBannerDismissBtn')?.addEventListener('click', () => {
        bannerDismissed = true;
        updateStatusUI();
      });

      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') flushSave();
      });
      window.addEventListener('pagehide', () => flushSave());
    }
  };

  window.FolderSync = FolderSync;

})(window);