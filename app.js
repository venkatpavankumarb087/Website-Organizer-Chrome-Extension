/**
 * app.js
 * Main Application Orchestrator & Local Browser Storage
 * Loads categories, coordinates with the UI, handles import/export, and preset sharing.
 */

(function (window) {
  'use strict';

  const STORAGE_KEY = 'websiteOrganizerCategoriesV4';
  const QA_STORAGE_KEY = 'websiteOrganizerQuickAccessV2';

  function encodeUtf8Base64(value) {
    const bytes = new TextEncoder().encode(value);
    let binary = '';
    const chunkSize = 0x8000;
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
    }
    return btoa(binary);
  }

  function decodeUtf8Base64(value) {
    const binary = atob(value);
    const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  }

  // 5 Default Categories
  const defaultCategories = [
    ['work', 'Work', [['LinkedIn', 'https://www.linkedin.com/'], ['GitHub', 'https://github.com/']]],
    ['coding', 'Coding', [['LeetCode', 'https://leetcode.com/'], ['CodeChef', 'https://www.codechef.com/']]],
    ['ai-coding', 'AI Coding', [['Lovable AI', 'https://lovable.dev/'], ['Base44', 'https://base44.com/']]],
    ['typing', 'Typing', [['TypingClub', 'https://www.edclub.com/sportal/'], ['Monkeytype', 'https://monkeytype.com/']]],
    ['social', 'Social', [['YouTube', 'https://www.youtube.com/'], ['Twitter', 'https://twitter.com/']]]
  ].map(([id, name, sites]) => ({
    id: 'cat-' + id,
    name,
    links: sites.map(([siteName, url], index) => ({
      id: 'link-' + id + '-' + (index + 1),
      name: siteName,
      url,
      description: '',
      history: []
    }))
  }));

  // 5 Default Quick Access Logos (Requirement 2)
  const quickAccessNames = new Set(['LinkedIn', 'GitHub', 'LeetCode', 'Monkeytype', 'YouTube']);
  const defaultQuickAccess = defaultCategories.flatMap(category => category.links)
    .filter(link => quickAccessNames.has(link.name))
    .map(({ name, url }) => ({
      name,
      url,
      icon: 'https://www.google.com/s2/favicons?domain=' + encodeURIComponent(new URL(url).hostname) + '&sz=64'
    }));

  const App = {
    categories: [],
    quickAccessList: [],
    draggedQAIndex: null,

    init() {
      this.loadCategories();
      this.loadQuickAccess();
      this.initSavedTheme();

      // Initialize UI components
      try {
        localStorage.removeItem('website_organizer_cloud_session_v1');
        localStorage.removeItem('website_organizer_cloud_users_v1');
      } catch (e) {}
      if (window.UI) {
        window.UI.init();
        window.UI.render();
      }

      this.bindImportExport();
      this.bindSyncShare();
      window.FolderSync?.init();
    },

    loadCategories() {
      const keys = [
        STORAGE_KEY,
        'websiteOrganizerCategoriesV3',
        'websiteOrganizerCategoriesV2',
        'websiteOrganizerCategories',
        'website_organizer_data'
      ];

      for (const k of keys) {
        try {
          const raw = localStorage.getItem(k);
          if (raw !== null) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
              this.categories = parsed;
              return;
            }
            if (k === STORAGE_KEY) continue;
          }
        } catch (e) {
          if (k === STORAGE_KEY) continue;
        }
      }

      // Seed first-time sessions with the default categories.
      this.categories = JSON.parse(JSON.stringify(defaultCategories));
    },

    saveCategories() {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.categories));
      } catch (e) {
        console.warn('Could not save categories to local storage.', e);
      }
      window.FolderSync?.scheduleSave();
    },

    loadQuickAccess() {
      try {
        const primaryRaw = localStorage.getItem(QA_STORAGE_KEY);
        if (primaryRaw !== null) {
          const parsed = JSON.parse(primaryRaw);
          if (Array.isArray(parsed)) {
            this.quickAccessList = parsed.slice(0, 5);
            return;
          }
        }
      } catch (e) {}
      try {
        const legacyRaw = localStorage.getItem('websiteOrganizerQuickAccessV1');
        if (legacyRaw !== null) {
          const parsed = JSON.parse(legacyRaw);
          if (Array.isArray(parsed)) {
            this.quickAccessList = parsed.slice(0, 5);
            return;
          }
        }
      } catch (e) {}

      this.quickAccessList = [...defaultQuickAccess];
    },

    saveQuickAccess() {
      try {
        localStorage.setItem(QA_STORAGE_KEY, JSON.stringify(this.quickAccessList));
      } catch (e) {}
      window.FolderSync?.scheduleSave();
    },

    moveLink(source, link, destination, anchor = null, after = false) {
      if (!this.categories.includes(source) || !this.categories.includes(destination)) return false;
      const from = source.links.indexOf(link);
      const target = anchor === null ? destination.links.length : destination.links.indexOf(anchor);
      if (from < 0 || target < 0 || anchor === link) return false;

      const boundary = target + Number(anchor !== null && after);
      const sameCategory = source === destination;
      const to = boundary - Number(sameCategory && from < boundary);
      if (sameCategory && from === to) return false;

      source.links.splice(from, 1);
      destination.links.splice(to, 0, link);
      this.saveCategories();
      return true;
    },

    recordLinkHistory(link) {
      if (!link) return;
      if (!Array.isArray(link.history)) link.history = [];
      link.history.unshift(Date.now());
      link.totalClicks = (Number(link.totalClicks) || link.history.length - 1) + 1;
      if (link.history.length > 15) {
        link.history = link.history.slice(0, 15);
      }
      this.saveCategories();
    },

    
    // ── Security Hardening: Strict URL Validation (Section 5) ─────────

    isValidHttpUrl(rawUrl) {
      if (!rawUrl || typeof rawUrl !== 'string') return false;
      const trimmed = rawUrl.trim();
      // Block dangerous schemes explicitly
      if (/^(javascript|data|file|vbscript|about|blob):/i.test(trimmed)) {
        return false;
      }
      try {
        const formatted = /^https?:\/\//i.test(trimmed) ? trimmed : 'https://' + trimmed;
        const parsed = new URL(formatted);
        return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && (parsed.hostname.includes('.') || parsed.hostname === 'localhost');
      } catch (e) {
        return false;
      }
    },

    sanitizeHttpUrl(rawUrl) {
      if (!this.isValidHttpUrl(rawUrl)) return null;
      const trimmed = rawUrl.trim();
      return /^https?:\/\//i.test(trimmed) ? trimmed : 'https://' + trimmed;
    },

    sanitizeThemeImageUrl(rawUrl) {
      if (typeof rawUrl !== 'string') return '';
      const value = rawUrl.trim();
      if (!value || /[\u0000-\u001f\u007f]/.test(value)) return '';

      let safeValue;
      if (/^data:image\//i.test(value)) {
        if (!/^data:image\/[a-z0-9.+-]+(?:;[^,]*)?,[\s\S]+$/i.test(value)) return '';
        safeValue = value;
      } else {
        try {
          const parsed = new URL(value);
          if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname) return '';
          safeValue = parsed.href;
        } catch {
          return '';
        }
      }
      return safeValue.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    },

    cleanImportedCategories(categories) {
      if (!Array.isArray(categories)) return [];
      return categories.filter(cat => cat && typeof cat === 'object').map(cat => ({
        id: String(cat.id || 'cat-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4)),
        name: String(cat.name || 'Category').trim().slice(0, 100),
        accentColor: (typeof cat.accentColor === 'string' && /^#[0-9a-f]{3,8}$/i.test(cat.accentColor.trim())) ? cat.accentColor.trim() : '',
        links: Array.isArray(cat.links) ? cat.links.filter(l => l && this.isValidHttpUrl(l.url)).map(l => ({
          id: String(l.id || 'link-' + Date.now() + '-' + Math.random().toString(36).substr(2, 4)),
          name: String(l.name || 'Website').trim().slice(0, 100),
          url: this.sanitizeHttpUrl(l.url),
          createdAt: Number(l.createdAt) || Date.now(),
          description: String(l.description || '').slice(0, 500),
          history: Array.isArray(l.history) ? l.history.slice(0, 15) : [],
          totalClicks: Math.max(Number(l.totalClicks) || 0, Array.isArray(l.history) ? l.history.length : 0)
        })) : []
      }));
    },

    cleanImportedQuickAccess(qaList) {
      if (!Array.isArray(qaList)) return [];
      return qaList.filter(item => item && this.isValidHttpUrl(item.url)).map(item => ({
        name: String(item.name || 'Website').trim().slice(0, 50),
        url: this.sanitizeHttpUrl(item.url),
        icon: (item.icon && this.isValidHttpUrl(item.icon)) ? item.icon : ''
      })).slice(0, 5);
    },

    normalizeUrlKey(rawUrl) {
      try {
        const formatted = /^https?:\/\//i.test(rawUrl.trim()) ? rawUrl.trim() : 'https://' + rawUrl.trim();
        const u = new URL(formatted);
        return (u.hostname.replace(/^www\./i, '') + u.pathname.replace(/\/+$/, '') + u.search).toLowerCase();
      } catch (e) {
        return String(rawUrl || '').trim().toLowerCase();
      }
    },

    findDuplicateLink(rawUrl, excludeLink = null) {
      if (!this.isValidHttpUrl(rawUrl)) return null;
      const targetKey = this.normalizeUrlKey(rawUrl);
      for (const cat of this.categories) {
        for (const link of (cat.links || [])) {
          if (link === excludeLink) continue;
          if (this.normalizeUrlKey(link.url) === targetKey) {
            return { category: cat, link };
          }
        }
      }
      return null;
    },

    syncQuickAccessWithLink(oldUrl, updatedLink) {
      const oldKey = this.normalizeUrlKey(oldUrl);
      const newKey = this.normalizeUrlKey(updatedLink.url);
      let changed = false;
      this.quickAccessList.forEach(item => {
        const key = this.normalizeUrlKey(item.url);
        if (key === oldKey || key === newKey) {
          item.name = updatedLink.name;
          item.url = updatedLink.url;
          try {
            item.icon = 'https://www.google.com/s2/favicons?domain=' + encodeURIComponent(new URL(updatedLink.url).hostname) + '&sz=64';
          } catch (e) {}
          changed = true;
        }
      });
      if (changed) this.saveQuickAccess();
    },

    removeQuickAccessByUrl(url) {
      const targetKey = this.normalizeUrlKey(url);
      const before = this.quickAccessList.length;
      this.quickAccessList = this.quickAccessList.filter(item => this.normalizeUrlKey(item.url) !== targetKey);
      if (this.quickAccessList.length !== before) this.saveQuickAccess();
    },

    importCategoriesWithMode(rawCategories, mode = 'merge', rawQuickAccess = null) {
      const cleaned = this.cleanImportedCategories(rawCategories);
      if (!cleaned.length) return 0;

      if (mode === 'replace') {
        this.categories = cleaned;
        if (Array.isArray(rawQuickAccess)) {
          this.quickAccessList = this.cleanImportedQuickAccess(rawQuickAccess);
          this.saveQuickAccess();
        }
      } else {
        cleaned.forEach(impCat => {
          const existing = this.categories.find(c => c.name.trim().toLowerCase() === impCat.name.trim().toLowerCase());
          if (existing) {
            const existingKeys = new Set((existing.links || []).map(l => this.normalizeUrlKey(l.url)));
            impCat.links.forEach(l => {
              const key = this.normalizeUrlKey(l.url);
              if (!existingKeys.has(key)) {
                existing.links.push(l);
                existingKeys.add(key);
              }
            });
            if (!existing.accentColor && impCat.accentColor) existing.accentColor = impCat.accentColor;
          } else {
            if (this.categories.some(c => c.id === impCat.id)) {
              impCat.id = 'cat-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
            }
            this.categories.push(impCat);
          }
        });
        if (Array.isArray(rawQuickAccess) && this.quickAccessList.length < 5) {
          const cleanedQa = this.cleanImportedQuickAccess(rawQuickAccess);
          const qaKeys = new Set(this.quickAccessList.map(q => this.normalizeUrlKey(q.url)));
          cleanedQa.forEach(q => {
            if (this.quickAccessList.length < 5 && !qaKeys.has(this.normalizeUrlKey(q.url))) {
              this.quickAccessList.push(q);
              qaKeys.add(this.normalizeUrlKey(q.url));
            }
          });
          this.saveQuickAccess();
        }
      }

      this.saveCategories();
      if (window.UI) window.UI.render();
      return cleaned.length;
    },

    initSavedTheme() {
      try {
        const saved = localStorage.getItem('websiteOrganizerThemeSettingsV3');
        if (saved) {
          const theme = JSON.parse(saved);
          if (theme.type === 'color') {
            document.body.style.backgroundColor = theme.value;
            document.body.style.backgroundImage = 'none';
          } else if (theme.type === 'image') {
            document.body.style.backgroundColor = '#101820';
            const imageUrl = this.sanitizeThemeImageUrl(theme.value);
            document.body.style.backgroundImage = imageUrl
              ? `linear-gradient(rgba(16, 24, 32, .38), rgba(16, 24, 32, .38)), url("${imageUrl}")`
              : 'none';
          }
        }
        const appearance = JSON.parse(localStorage.getItem('websiteOrganizerAppearanceV1') || 'null');
        if (appearance) {
          if (appearance.accentTitle && appearance.accentDot) {
            document.documentElement.style.setProperty('--accent-title', appearance.accentTitle);
            document.documentElement.style.setProperty('--accent-dot', appearance.accentDot);
          }
          if (appearance.cardOpacity !== undefined) {
            const op = Math.min(0.65, Math.max(0.06, Number(appearance.cardOpacity) || 0.18));
            document.documentElement.style.setProperty('--card-bg', `rgba(25, 40, 50, ${op})`);
          }
        }
      } catch (e) {}
    },

    // ── Import & Export Data ──────────────────────────────────────────

    bindImportExport() {
      const exportBtn = document.getElementById('exportDataButton');
      const importBtn = document.getElementById('importDataButton');
      const fileInput = document.getElementById('importFileInput');

      exportBtn?.addEventListener('click', () => {
        window.UI?.closeActionMenu?.();
        const backup = {
          version: 2,
          exportedAt: new Date().toISOString(),
          categories: this.categories,
          quickAccess: this.quickAccessList
        };

        const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'websites-world-backup.json';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        window.UI?.showToast('✅ Backup downloaded.');
      });

      importBtn?.addEventListener('click', () => {
        window.UI?.closeActionMenu?.();
        if (fileInput) {
          fileInput.value = '';
          fileInput.click();
        }
      });

      fileInput?.addEventListener('change', () => {
        const file = fileInput.files[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = ev => {
          try {
            const data = JSON.parse(ev.target.result);
            const importedCats = Array.isArray(data) ? data : (data && Array.isArray(data.categories) ? data.categories : null);
            if (!importedCats || !importedCats.length) throw new Error('Empty JSON');
            const count = this.importCategoriesWithMode(importedCats, 'merge', data?.quickAccess);
            window.UI?.showToast(`✅ Restored ${count} categories.`);
          } catch (err) {
            window.UI?.showToast('❌ Could not read the backup JSON file.');
          }
        };
        reader.readAsText(file);
      });

    },

    // ── Preset Setup Modal Logic ───────────────────────────────────

    bindSyncShare() {
      const presetSetupBtn = document.getElementById('presetSetupButton');
      const overlay = document.getElementById('syncShareOverlay');
      const genBtn = document.getElementById('syncShareGenerateBtn');
      const loadBtn = document.getElementById('syncShareLoadBtn');
      const codeInput = document.getElementById('syncShareCodeInput');
      const codeDisplay = document.getElementById('syncShareCodeDisplay');
      const resultBox = document.getElementById('syncShareResultBox');
      const copyBtn = document.getElementById('syncShareCopyBtn');
      const statusEl = document.getElementById('syncShareLoadStatus');

      const setHubStatus = (ok, msg) => {
        if (!statusEl) return;
        statusEl.style.display = 'block';
        statusEl.style.color = ok ? '#4ade80' : '#f87171';
        statusEl.textContent = msg;
      };

      presetSetupBtn?.addEventListener('click', () => {
        if (window.UI) window.UI.closeActionMenu();
        if (window.UI && overlay) {
          window.UI.rememberModalTrigger(overlay, presetSetupBtn,
            () => document.getElementById('plusButton'));
        }
        if (overlay) overlay.hidden = false;
        if (codeInput) codeInput.value = '';
        if (resultBox) resultBox.style.display = 'none';
        if (statusEl) statusEl.style.display = 'none';
      });

      genBtn?.addEventListener('click', () => {
        genBtn.disabled = true;
        genBtn.innerHTML = '<span class="emoji-icon">⏳</span> Generating code...';

        try {
          const payload = this.categories.map(c => ({
            n: c.name,
            l: (c.links || []).map(l => ({ n: l.name, u: l.url, d: l.description || '' }))
          }));
          const token = encodeUtf8Base64(JSON.stringify(payload));
          if (codeDisplay) codeDisplay.textContent = token;
          if (resultBox) resultBox.style.display = 'flex';
        } catch (e) {
          setHubStatus(false, '❌ Could not generate share code.');
        } finally {
          genBtn.disabled = false;
          genBtn.innerHTML = '<span class="emoji-icon">⚡</span> Generate Share Code';
        }
      });

      copyBtn?.addEventListener('click', async () => {
        const code = codeDisplay ? codeDisplay.textContent : '';
        if (code) {
          try {
            await navigator.clipboard.writeText(code);
            copyBtn.innerHTML = '<span class="emoji-icon">✓</span> Copied!';
            setTimeout(() => { copyBtn.innerHTML = '<span class="emoji-icon">📋</span> Copy'; }, 2000);
          } catch (e) {
            setHubStatus(false, '❌ Clipboard copy unavailable.');
          }
        }
      });

      loadBtn?.addEventListener('click', () => {
        const code = codeInput ? codeInput.value.trim() : '';
        if (!code) {
          setHubStatus(false, 'Please enter a valid share code.');
          return;
        }

        try {
          const raw = decodeUtf8Base64(code.startsWith('WW-') ? code.slice(3) : code);
          const compact = JSON.parse(raw);
          if (!Array.isArray(compact)) throw new Error('Invalid format');
          const mapped = compact.filter(c => c && typeof c === 'object').map((c, i) => ({
            id: 'cat-' + Date.now() + '-' + i,
            name: c.n || 'Category ' + (i + 1),
            links: (Array.isArray(c.l) ? c.l : []).filter(l => l && typeof l === 'object').map((l, j) => ({
              id: 'link-' + Date.now() + '-' + i + '-' + j,
              name: l.n || 'Site',
              url: l.u,
              description: l.d || ''
            }))
          }));
          const count = this.importCategoriesWithMode(mapped, 'merge');
          setHubStatus(true, `✅ Share code loaded (${count} categories, merged).`);
        } catch (err) {
          setHubStatus(false, '❌ Failed to load preset. Check the code.');
        }
      });
    }
  };

  window.App = App;

  // Boot on DOM ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => App.init());
  } else {
    App.init();
  }

})(window);
