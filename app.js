(function () {
  'use strict';

  const GP = window.GoldPricing;
  const STORAGE_KEY = 'golddesk_state_v1';

  const uid = () => 'id_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function createBlankItem(settings) {
    return {
      id: uid(),
      name: '',
      huid: '',
      qty: 1,
      purityId: '22K',
      customPurityPct: 83.3,
      weightMode: 'gross', // 'net' | 'gross'
      netWeight: '',
      grossWeight: '',
      diamonds: [],
      stones: [],
      wastageMode: 'none',
      wastageValue: 0,
      labourMode: settings.defaultLabour.mode,
      labourValue: settings.defaultLabour.value,
      hallmarkEnabled: false,
      hallmarkFee: 0,
      otherFee: 0,
      discountMode: 'none',
      discountValue: 0,
    };
  }

  function generateEstimateNo(settings, seq) {
    const prefix = (settings.shop.estimatePrefix || 'EST').trim().toUpperCase();
    const d = new Date();
    const yy = String(d.getFullYear()).slice(-2);
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${prefix}-${yy}${mm}${dd}-${String(seq || 1).padStart(3, '0')}`;
  }

  function normalizeSettings(rawSettings, defaults) {
    const src = rawSettings || {};
    const settings = {
      ...defaults,
      ...src,
      manualPurityRates: {
        ...defaults.manualPurityRates,
        ...(src.manualPurityRates || {}),
      },
      defaultWastage: { mode: 'none', value: 0 },
      defaultLabour: {
        ...defaults.defaultLabour,
        ...(src.defaultLabour || {}),
      },
      tax: {
        ...defaults.tax,
        ...(src.tax || {}),
      },
      shop: {
        ...defaults.shop,
        ...(src.shop || {}),
      },
    };
    if (!Array.isArray(settings.diamondProfiles) || settings.diamondProfiles.length === 0) {
      if (!Array.isArray(settings.diamondGrades)) {
        settings.diamondGrades = [];
      }
      settings.diamondProfiles = [
        { id: 'dia_prof_default', name: 'Default', grades: clone(settings.diamondGrades) },
      ];
    } else {
      settings.diamondProfiles = settings.diamondProfiles.map((p, i) => ({
        id: p.id || uid(),
        name: (p.name || `Diamond ${i + 1}`).trim(),
        grades: Array.isArray(p.grades) ? p.grades : [],
      }));
    }
    const activeDiaProf =
      settings.diamondProfiles.find((p) => p.id === settings.activeDiamondProfileId) || settings.diamondProfiles[0];
    settings.activeDiamondProfileId = activeDiaProf.id;
    settings.diamondGrades = activeDiaProf.grades;
    if (!Array.isArray(settings.centerStoneProfiles) || settings.centerStoneProfiles.length === 0) {
      if (!Array.isArray(settings.stonePresets)) {
        settings.stonePresets = [];
      }
      settings.centerStoneProfiles = [
        { id: 'stone_prof_default', name: 'Default', presets: clone(settings.stonePresets) },
      ];
    } else {
      settings.centerStoneProfiles = settings.centerStoneProfiles.map((p, i) => ({
        id: p.id || uid(),
        name: (p.name || `Center Stone ${i + 1}`).trim(),
        presets: Array.isArray(p.presets) ? p.presets : [],
      }));
    }
    const activeStoneProf =
      settings.centerStoneProfiles.find((p) => p.id === settings.activeStoneProfileId) ||
      settings.centerStoneProfiles[0];
    settings.activeStoneProfileId = activeStoneProf.id;
    settings.stonePresets = activeStoneProf.presets;
    if (!Array.isArray(settings.customTaxPresets)) {
      settings.customTaxPresets = [];
    }
    if (!settings.customFxRates || typeof settings.customFxRates !== 'object') {
      settings.customFxRates = {};
    }
    if (settings.tax.activePresetId === undefined) {
      settings.tax.activePresetId = null;
    }
    if (settings.tax.baseCompositeRate === undefined) {
      settings.tax.baseCompositeRate = settings.tax.compositeRate;
    }
    if (settings.tax.baseMetalRate === undefined) {
      settings.tax.baseMetalRate = settings.tax.metalRate;
    }
    if (settings.tax.baseLabourRate === undefined) {
      settings.tax.baseLabourRate = settings.tax.labourRate;
    }
    settings.tax.mode = 'composite';
    settings.tax.displayStyle = 'simple';
    settings.tax.activePresetId = null;
    settings.tax.inclusive = false;
    settings.defaultHallmarkEnabled = false;
    settings.defaultHallmarkPerPiece = 0;
    if (!settings.shop.name || settings.shop.name === 'Your Jewellery Store') {
      settings.shop.name = 'Valam Fine Jewellery';
    }
    return settings;
  }

  function hydrateState(parsed, defaults) {
    let profiles = [];
    if (Array.isArray(parsed.profiles) && parsed.profiles.length > 0) {
      profiles = parsed.profiles.map((p, i) => ({
        id: p.id || uid(),
        name: (p.name || `Profile ${i + 1}`).trim(),
        settings: normalizeSettings(p.settings, defaults),
        updatedAt: p.updatedAt || new Date().toISOString(),
      }));
    } else {
      const migrated = normalizeSettings(parsed.settings, defaults);
      profiles = [{ id: 'prof_default', name: 'Default', settings: migrated, updatedAt: new Date().toISOString() }];
    }

    const activeProfile = profiles.find((p) => p.id === parsed.activeProfileId) || profiles[0];
    const settings = activeProfile.settings;
    const estimateSeq = Math.max(1, Number(parsed.estimateSeq) || 1);
    const currentItem = parsed.currentItem
      ? {
          ...createBlankItem(settings),
          ...parsed.currentItem,
          hallmarkEnabled: false,
          hallmarkFee: 0,
          wastageMode: 'none',
          wastageValue: 0,
        }
      : createBlankItem(settings);
    const billItems = Array.isArray(parsed.billItems)
      ? parsed.billItems.map((it) => ({
          ...it,
          hallmarkEnabled: false,
          hallmarkFee: 0,
          wastageMode: 'none',
          wastageValue: 0,
        }))
      : [];
    return {
      profiles,
      activeProfileId: activeProfile.id,
      settings,
      currentItem,
      billItems,
      oldGoldLines: Array.isArray(parsed.oldGoldLines) ? parsed.oldGoldLines : [],
      customer: parsed.customer || { name: '', phone: '' },
      estimateSeq,
      estimateNo: parsed.estimateNo || generateEstimateNo(settings, estimateSeq),
      history: Array.isArray(parsed.history) ? parsed.history : [],
    };
  }

  function loadState() {
    const defaults = GP.createDefaultSettings();
    const makeFresh = () => {
      const pid = 'prof_default';
      const settings = normalizeSettings(defaults, defaults);
      return {
        profiles: [{ id: pid, name: 'Default', settings, updatedAt: new Date().toISOString() }],
        activeProfileId: pid,
        settings,
        currentItem: createBlankItem(settings),
        billItems: [],
        oldGoldLines: [],
        customer: { name: '', phone: '' },
        estimateSeq: 1,
        estimateNo: generateEstimateNo(settings, 1),
        history: [],
      };
    };

    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return makeFresh();
      return hydrateState(JSON.parse(raw), defaults);
    } catch (_e) {
      return makeFresh();
    }
  }

  let state = loadState();
  let editingBillItemId = null;
  let editingTaxPresetId = null;
  let toastTimer = null;
  let saveFlashTimer = null;
  const WEB_ONLY = Boolean(window.VALAM_WEB_ONLY);
  let pcStorageConnected = false;
  let pcStorageReady = false;
  let pcSaveTimer = null;
  let pcPendingFlush = false;
  let pcDataFilePath = 'data\\valam-data.json';
  let pcBackupCount = 0;

  function flashSavedIndicator(text, titleText) {
    const ind = document.getElementById('savedIndicator');
    if (!ind) return;
    if (text) {
      const txt = ind.querySelector('.saved-text');
      if (txt) txt.textContent = text;
    }
    if (titleText) ind.title = titleText;
    ind.classList.add('flash');
    clearTimeout(saveFlashTimer);
    saveFlashTimer = setTimeout(() => ind.classList.remove('flash'), 650);
  }

  function updatePcStorageUI() {
    const ind = document.getElementById('savedIndicator');
    const titleEl = document.getElementById('pcStorageTitle');
    const pathEl = document.getElementById('pcStoragePath');
    const openBtn = document.getElementById('btnOpenDataFolder');

    if (pcStorageConnected) {
      if (ind) {
        ind.classList.add('is-pc');
        const txt = ind.querySelector('.saved-text');
        if (txt) txt.textContent = 'Saved to PC';
        ind.title = `Auto-saved on your computer: ${pcDataFilePath} (click to open folder)`;
      }
      if (titleEl) titleEl.textContent = 'Saved on Computer (Auto-Backup)';
      if (pathEl) {
        const bText = pcBackupCount > 0 ? ` · ${pcBackupCount} daily backup${pcBackupCount === 1 ? '' : 's'}` : '';
        pathEl.textContent = `${pcDataFilePath}${bText}`;
      }
      if (openBtn) openBtn.classList.remove('hidden');
    } else {
      if (ind) {
        ind.classList.remove('is-pc');
        const txt = ind.querySelector('.saved-text');
        if (txt) txt.textContent = WEB_ONLY ? 'Saved in browser' : 'Saved locally';
        ind.title = WEB_ONLY
          ? 'All rates, profiles and bills auto-save in this browser.'
          : 'Run "Valam Fine Jewellery.bat" to auto-save directly inside the computer folder.';
      }
      if (titleEl) titleEl.textContent = WEB_ONLY ? 'Browser Storage (This Device)' : 'Browser Storage (Offline)';
      if (pathEl) pathEl.textContent = WEB_ONLY
        ? 'Auto-saved locally & works offline. Use Backup to move data.'
        : 'Launch "Valam Fine Jewellery.bat" for auto PC file saving';
      if (openBtn) openBtn.classList.add('hidden');
    }
  }

  function pushStateToPc(immediate) {
    if (!pcStorageConnected || !pcStorageReady) return;
    pcPendingFlush = true;
    clearTimeout(pcSaveTimer);
    const execSave = () => {
      pcPendingFlush = false;
      fetch('/api/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(state),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((res) => {
          if (res && res.ok) {
            if (res.dataFile) pcDataFilePath = res.dataFile;
            flashSavedIndicator('Saved to PC', `Auto-saved on your computer: ${pcDataFilePath}`);
          }
        })
        .catch(() => {
          // Keeps safe copy in localStorage if server stops
        });
    };
    if (immediate) {
      execSave();
    } else {
      pcSaveTimer = setTimeout(execSave, 200);
    }
  }

  function flushPendingSaveBeacon() {
    if (!pcStorageConnected || !pcPendingFlush || !navigator.sendBeacon) return;
    pcPendingFlush = false;
    try {
      const blob = new Blob([JSON.stringify(state)], { type: 'application/json' });
      navigator.sendBeacon('/api/state', blob);
    } catch (_e) {
      // ignore
    }
  }

  function connectPcStorage() {
    if (WEB_ONLY || (window.location.protocol !== 'http:' && window.location.protocol !== 'https:')) {
      updatePcStorageUI();
      return;
    }
    fetch('/api/state', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((res) => {
        if (!res || !res.ok) {
          updatePcStorageUI();
          return;
        }
        pcStorageConnected = true;
        pcStorageReady = true;
        if (res.dataFile) pcDataFilePath = res.dataFile;
        pcBackupCount = Number(res.backupCount) || 0;

        if (res.state && typeof res.state === 'object') {
          state = hydrateState(res.state, GP.createDefaultSettings());
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
          } catch (_e) {
            // ignore
          }
          updateCurrencySymbols();
          renderProfileControls();
          renderRateStrip();
          renderQuickChips();
          updateChargeModeLabels();
          syncCalculatorFormInputs();
          syncSettingsInputs();
          if (document.getElementById('tab-bill').classList.contains('active')) {
            renderBillTab();
          }
        } else if (res.freshInstall) {
          // Brand-new setup installation: ignore any old browser localStorage and start completely clean
          try {
            localStorage.removeItem(STORAGE_KEY);
          } catch (_e) {
            // ignore
          }
          state = loadState();
          updateCurrencySymbols();
          renderProfileControls();
          renderRateStrip();
          renderQuickChips();
          updateChargeModeLabels();
          syncCalculatorFormInputs();
          syncSettingsInputs();
          pushStateToPc(true);
        } else {
          // First run on PC storage (existing browser user): migrate localStorage into data/valam-data.json
          pushStateToPc(true);
        }
        updatePcStorageUI();
      })
      .catch(() => {
        pcStorageConnected = false;
        updatePcStorageUI();
      });
  }

  function getActiveProfile() {
    let p = state.profiles.find((x) => x.id === state.activeProfileId);
    if (!p) {
      p = state.profiles[0];
      state.activeProfileId = p.id;
    }
    return p;
  }

  function saveState() {
    const now = new Date().toISOString();
    state.settings.lastUpdated = now;
    const activeProfile = getActiveProfile();
    if (activeProfile) {
      activeProfile.settings = state.settings;
      activeProfile.updatedAt = now;
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      if (!window.ValamCloud || !window.ValamCloud.isSignedIn()) {
        flashSavedIndicator(pcStorageConnected ? 'Saved to PC' : (WEB_ONLY ? 'Saved in browser' : 'Saved locally'));
      }
    } catch (_e) {
      // Storage quota or private mode fallback ignored
    }
    pushStateToPc(false);
    if (window.ValamCloud && typeof window.ValamCloud.schedulePush === 'function') {
      window.ValamCloud.schedulePush(state);
    }
  }

  function applyCloudState(rawState) {
    state = hydrateState(rawState, GP.createDefaultSettings());
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_e) {
      // ignore
    }
    updateCurrencySymbols();
    renderProfileControls();
    renderRateStrip();
    renderQuickChips();
    updateChargeModeLabels();
    syncCalculatorFormInputs();
    syncSettingsInputs();
    if (document.getElementById('tab-bill').classList.contains('active')) {
      renderBillTab();
    }
    if (!document.getElementById('profilesModal').classList.contains('hidden')) {
      renderProfilesList();
    }
    pushStateToPc(true);
  }

  window.ValamApp = {
    getState: () => state,
    applyCloudState,
    refreshStorageIndicator: () => updatePcStorageUI(),
    showToast: (msg) => showToast(msg),
  };

  // ==================== PROFILES ====================
  function describeProfile(profile) {
    const s = profile.settings;
    const is10g = s.rateUnit === '10g';
    const goldVal = is10g ? GP.round2(s.gold24kPerGram * 10) : GP.round2(s.gold24kPerGram);
    const goldStr = `24K ${GP.formatMoney(goldVal, s.currency, 0)}/${is10g ? '10g' : 'g'}`;
    const sym = GP.getCurrencyMeta(s.currency).symbol.trim();
    const lab = s.defaultLabour;
    const labStr =
      lab.mode === 'none' || !Number(lab.value)
        ? 'No labour'
        : lab.mode === 'per_gram'
        ? `Labour ${sym}${lab.value}/g`
        : lab.mode === 'percent'
        ? `Labour ${lab.value}%`
        : `Labour ${sym}${lab.value} flat`;
    const tax = s.tax;
    const taxStr =
      Number(tax.compositeRate) > 0 ? `Margin ${tax.compositeRate}%` : 'No margin';
    return `${goldStr} · ${labStr} · ${taxStr}`;
  }

  function renderProfilePillBar(containerId) {
    const bar = document.getElementById(containerId);
    if (!bar) return;
    const active = getActiveProfile();
    bar.innerHTML =
      state.profiles
        .map((p, idx) => {
          const isActive = p.id === active.id;
          const shortcutHint = idx < 9 ? ` (Alt+${idx + 1})` : '';
          const tip = `${describeProfile(p)}${shortcutHint}`;
          return `<button type="button" class="profile-pill-btn ${isActive ? 'active' : ''}" data-pid="${escapeHtml(
            p.id
          )}" title="${escapeHtml(tip)}" aria-pressed="${isActive}">${escapeHtml(p.name)}</button>`;
        })
        .join('') +
      `<button type="button" class="profile-pill-btn add-new" data-action="new-profile" title="Create or manage profiles">+ New</button>`;

    bar.querySelectorAll('.profile-pill-btn[data-pid]').forEach((btn) => {
      btn.addEventListener('click', () => switchProfile(btn.dataset.pid));
    });
    const addBtn = bar.querySelector('[data-action="new-profile"]');
    if (addBtn) addBtn.addEventListener('click', openProfilesModal);
  }

  function renderProfileControls() {
    const active = getActiveProfile();
    const sel = document.getElementById('headerProfileSelect');
    if (sel) {
      sel.innerHTML = state.profiles
        .map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === active.id ? 'selected' : ''}>${escapeHtml(p.name)}</option>`)
        .join('');
    }
    renderProfilePillBar('calcProfileBar');
    renderProfilePillBar('ratesProfileBar');
  }

  function switchProfile(profileId) {
    const next = state.profiles.find((p) => p.id === profileId);
    if (!next || next.id === state.activeProfileId) return;

    const prevLabour = state.settings.defaultLabour;
    state.activeProfileId = next.id;
    state.settings = next.settings;

    // Sync active item's labour to new profile default when it matched the previous default
    if (
      state.currentItem.labourMode === prevLabour.mode &&
      Number(state.currentItem.labourValue) === Number(prevLabour.value)
    ) {
      state.currentItem.labourMode = state.settings.defaultLabour.mode;
      state.currentItem.labourValue = state.settings.defaultLabour.value;
    }

    updateCurrencySymbols();
    renderProfileControls();
    renderRateStrip();
    renderQuickChips();
    updateChargeModeLabels();
    syncCalculatorFormInputs();
    if (document.getElementById('tab-rates').classList.contains('active')) {
      syncSettingsInputs();
    }
    if (document.getElementById('tab-bill').classList.contains('active')) {
      renderBillTab();
    }
    renderProfilesList();
    saveState();
    showToast(`Switched to profile "${next.name}".`);
  }

  function createProfile(name, copyCurrent) {
    const clean = (name || '').trim();
    if (!clean) {
      showToast('Enter a profile name.');
      return;
    }
    const defaults = GP.createDefaultSettings();
    const baseSettings = copyCurrent ? clone(state.settings) : normalizeSettings(defaults, defaults);
    baseSettings.lastUpdated = new Date().toISOString();
    const newProfile = {
      id: uid(),
      name: clean,
      settings: baseSettings,
      updatedAt: baseSettings.lastUpdated,
    };
    state.profiles.push(newProfile);
    switchProfile(newProfile.id);
    showToast(`Created profile "${clean}".`);
  }

  function renderProfilesList() {
    const container = document.getElementById('profilesList');
    if (!container) return;
    const activeId = state.activeProfileId;

    container.innerHTML = state.profiles
      .map((p) => {
        const isActive = p.id === activeId;
        return `
        <div class="profile-item ${isActive ? 'active' : ''}" data-pid="${escapeHtml(p.id)}">
          <div class="profile-item-info">
            <div class="profile-item-head">
              <span class="profile-item-name">${escapeHtml(p.name)}</span>
              ${isActive ? '<span class="badge-mini">Active</span>' : ''}
            </div>
            <div class="profile-item-meta tabular">${escapeHtml(describeProfile(p))}</div>
          </div>
          <div class="profile-item-actions">
            ${isActive ? '' : `<button type="button" class="btn btn-outline btn-sm prof-switch-btn" data-pid="${escapeHtml(p.id)}">Use</button>`}
            <button type="button" class="btn btn-ghost btn-sm prof-rename-btn" data-pid="${escapeHtml(p.id)}">Rename</button>
            <button type="button" class="btn btn-ghost btn-sm prof-dup-btn" data-pid="${escapeHtml(p.id)}">Copy</button>
            <button type="button" class="icon-btn danger prof-del-btn" data-pid="${escapeHtml(p.id)}" title="Delete profile" ${
              state.profiles.length <= 1 ? 'disabled' : ''
            }>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>
            </button>
          </div>
        </div>`;
      })
      .join('');

    container.querySelectorAll('.prof-switch-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchProfile(btn.dataset.pid));
    });
    container.querySelectorAll('.prof-rename-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const prof = state.profiles.find((p) => p.id === btn.dataset.pid);
        if (!prof) return;
        const nextName = prompt('Rename profile:', prof.name);
        if (nextName === null) return;
        const clean = nextName.trim();
        if (!clean) return;
        prof.name = clean;
        renderProfileControls();
        renderProfilesList();
        saveState();
        showToast(`Renamed to "${clean}".`);
      });
    });
    container.querySelectorAll('.prof-dup-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const prof = state.profiles.find((p) => p.id === btn.dataset.pid);
        if (!prof) return;
        const newProf = {
          id: uid(),
          name: `${prof.name} Copy`,
          settings: clone(prof.settings),
          updatedAt: new Date().toISOString(),
        };
        state.profiles.push(newProf);
        renderProfileControls();
        renderProfilesList();
        saveState();
        showToast(`Duplicated "${prof.name}".`);
      });
    });
    container.querySelectorAll('.prof-del-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (state.profiles.length <= 1) return;
        const prof = state.profiles.find((p) => p.id === btn.dataset.pid);
        if (!prof) return;
        if (!confirm(`Delete profile "${prof.name}"?`)) return;
        state.profiles = state.profiles.filter((p) => p.id !== prof.id);
        if (state.activeProfileId === prof.id) {
          state.activeProfileId = state.profiles[0].id;
          state.settings = state.profiles[0].settings;
          updateCurrencySymbols();
          renderRateStrip();
          renderQuickChips();
          syncCalculatorFormInputs();
          syncSettingsInputs();
        }
        renderProfileControls();
        renderProfilesList();
        saveState();
        showToast(`Deleted profile "${prof.name}".`);
      });
    });
  }

  function openProfilesModal() {
    renderProfilesList();
    document.getElementById('profilesModal').classList.remove('hidden');
    const inp = document.getElementById('newProfileName');
    if (inp) inp.focus();
  }

  function closeProfilesModal() {
    document.getElementById('profilesModal').classList.add('hidden');
  }

  function showToast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
  }

  function money(amount, decimals = 2) {
    return GP.formatMoney(amount, state.settings.currency, decimals);
  }

  function currencySymbol() {
    return GP.getCurrencyMeta(state.settings.currency).symbol;
  }

  function getTaxSummaryLabel() {
    const rate = GP.clampNonNeg(state.settings.tax.compositeRate);
    return rate > 0 ? `Margin ${rate}%` : 'No Margin (0%)';
  }

  function formatModeSummary(mode, value) {
    if (mode === 'none' || !Number(value)) return 'Off';
    if (mode === 'percent') return `${value}%`;
    if (mode === 'per_gram') return `${currencySymbol()}${value}/g`;
    if (mode === 'grams') return `${value} g`;
    return `${currencySymbol()}${value} flat`;
  }

  function getEffectiveFxRate(code) {
    if (code === 'INR') return 1;
    const customInr = state && state.settings && state.settings.customFxRates && Number(state.settings.customFxRates[code]);
    if (customInr && customInr > 0) return 1 / customInr;
    return Number(fxRates[code]) || 0;
  }

  function getInrPerUnit(code) {
    if (code === 'INR') return 1;
    const customInr = state && state.settings && state.settings.customFxRates && Number(state.settings.customFxRates[code]);
    if (customInr && customInr > 0) return customInr;
    const r = Number(fxRates[code]);
    return r > 0 ? 1 / r : 0;
  }

  function formatFxPriceTag(code) {
    if (code === 'INR') return 'Base';
    const inrPerUnit = getInrPerUnit(code);
    if (!inrPerUnit || inrPerUnit <= 0) return '';
    return `₹${inrPerUnit >= 10 ? inrPerUnit.toFixed(2) : inrPerUnit.toFixed(3)}`;
  }

  function populateCurrencySelects() {
    const headerSel = document.getElementById('headerCurrencySelect');
    if (headerSel) {
      headerSel.innerHTML = GP.CURRENCIES.map((c) => {
        const tag = formatFxPriceTag(c.code);
        return `<option value="${c.code}">${escapeHtml(c.code)} (${escapeHtml(c.symbol.trim())})${tag ? ` — ${escapeHtml(tag)}` : ''}</option>`;
      }).join('');
      headerSel.value = state.settings.currency;
    }
    const curSel = document.getElementById('settingCurrency');
    if (curSel) {
      curSel.innerHTML = GP.CURRENCIES.map((c) => {
        const tag = formatFxPriceTag(c.code);
        return `<option value="${c.code}">${escapeHtml(c.name)}${tag ? ` — ${escapeHtml(tag)}` : ''}</option>`;
      }).join('');
      curSel.value = state.settings.currency;
    }
  }

  function updateCurrencySymbols() {
    const sym = currencySymbol();
    document.querySelectorAll('.currency-symbol').forEach((el) => {
      el.textContent = sym.trim();
    });
    populateCurrencySelects();
  }

  const FX_CACHE_KEY = 'valam_fx_rates_v1';
  const FX_API_URL = 'https://open.er-api.com/v6/latest/INR';
  // Live fallback snapshot (base INR = 1) in case user is offline
  const DEFAULT_FX_RATES = {
    INR: 1,
    USD: 0.010759,
    AED: 0.039512,
    GBP: 0.008418,
    EUR: 0.010063,
    SGD: 0.013987,
    CAD: 0.015451,
    AUD: 0.016502,
    SAR: 0.040346,
    QAR: 0.039162,
    OMR: 0.004137,
    KWD: 0.003354,
  };
  let fxRates = loadCachedFxRates();
  let fxRatesIsLive = false;

  function loadCachedFxRates() {
    try {
      const raw = localStorage.getItem(FX_CACHE_KEY);
      if (!raw) return { ...DEFAULT_FX_RATES };
      const parsed = JSON.parse(raw);
      if (parsed && parsed.rates && parsed.rates.INR === 1) {
        return { ...DEFAULT_FX_RATES, ...parsed.rates };
      }
    } catch (_e) {
      // ignore cache errors
    }
    return { ...DEFAULT_FX_RATES };
  }

  async function refreshLiveFxRates() {
    if (typeof fetch !== 'function' || !navigator.onLine) return fxRates;
    try {
      const res = await fetch(FX_API_URL, { cache: 'no-store' });
      if (!res.ok) return fxRates;
      const data = await res.json();
      if (data && data.result === 'success' && data.rates && data.rates.INR === 1) {
        fxRates = { ...DEFAULT_FX_RATES, ...data.rates };
        fxRatesIsLive = true;
        try {
          localStorage.setItem(FX_CACHE_KEY, JSON.stringify({ rates: fxRates, updatedAt: Date.now() }));
        } catch (_e) {
          // ignore storage quota
        }
        populateCurrencySelects();
      }
    } catch (_e) {
      // keep cached/fallback rates
    }
    return fxRates;
  }

  function convertAmount(val, ratio) {
    const n = Number(val);
    if (!Number.isFinite(n) || n === 0) return n;
    return GP.round2(n * ratio);
  }

  function convertItemMonetaryFields(item, ratio) {
    if (!item || typeof item !== 'object') return;
    if (Array.isArray(item.diamonds)) {
      item.diamonds.forEach((d) => {
        if (d.ratePerCt !== '' && d.ratePerCt !== null && d.ratePerCt !== undefined) {
          d.ratePerCt = convertAmount(d.ratePerCt, ratio);
        }
      });
    }
    if (Array.isArray(item.stones)) {
      item.stones.forEach((st) => {
        if (st.rate !== '' && st.rate !== null && st.rate !== undefined) {
          st.rate = convertAmount(st.rate, ratio);
        }
      });
    }
    if (item.labourMode === 'per_gram' || item.labourMode === 'flat') {
      item.labourValue = convertAmount(item.labourValue, ratio);
    }
    if (item.otherFee) item.otherFee = convertAmount(item.otherFee, ratio);
    if (item.hallmarkFee) item.hallmarkFee = convertAmount(item.hallmarkFee, ratio);
    if (item.discountMode === 'flat' && item.discountValue) {
      item.discountValue = convertAmount(item.discountValue, ratio);
    }
  }

  function getActiveDiamondProfile() {
    const s = state.settings;
    if (!Array.isArray(s.diamondProfiles) || s.diamondProfiles.length === 0) {
      s.diamondProfiles = [{ id: 'dia_prof_default', name: 'Default', grades: clone(s.diamondGrades || []) }];
    }
    let p = s.diamondProfiles.find((x) => x.id === s.activeDiamondProfileId);
    if (!p) {
      p = s.diamondProfiles[0];
      s.activeDiamondProfileId = p.id;
    }
    s.diamondGrades = p.grades;
    return p;
  }

  function renderDiamondProfileControls() {
    const profiles = state.settings.diamondProfiles || [];
    const active = getActiveDiamondProfile();
    const html = profiles
      .map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)} (${(p.grades || []).length})</option>`)
      .join('');
    ['calcDiamondProfileSelect', 'ratesDiamondProfileSelect'].forEach((id) => {
      const sel = document.getElementById(id);
      if (!sel) return;
      sel.innerHTML = html;
      sel.value = active.id;
    });
  }

  function switchDiamondProfile(profileId) {
    const profiles = state.settings.diamondProfiles || [];
    const target = profiles.find((p) => p.id === profileId);
    if (!target) return;
    state.settings.activeDiamondProfileId = target.id;
    state.settings.diamondGrades = target.grades;

    // Update untouched diamond rows in calculator if same grade name/id exists
    state.currentItem.diamonds.forEach((d) => {
      if (d.customRate) return;
      const byId = target.grades.find((g) => g.id === d.gradeId);
      const byName = !byId ? target.grades.find((g) => g.name.toLowerCase() === String(d.label || '').toLowerCase()) : null;
      const match = byId || byName;
      if (match) {
        d.gradeId = match.id;
        d.label = match.name;
        d.ratePerCt = match.ratePerCt;
      }
    });

    renderDiamondProfileControls();
    renderDiamondGradesTable();
    renderDiamondRows();
    renderQuickChips();
    renderRateStrip();
    updateCalculatorUI();
    renderDiaProfilesList();
    saveState();
    showToast(`Diamond profile: "${target.name}"`);
  }

  function renderDiaProfilesList() {
    const list = document.getElementById('diaProfilesList');
    if (!list) return;
    const profiles = state.settings.diamondProfiles || [];
    const active = getActiveDiamondProfile();
    const sym = currencySymbol().trim();

    list.innerHTML = profiles
      .map((p) => {
        const isActive = p.id === active.id;
        const count = (p.grades || []).length;
        const sample = p.grades && p.grades[0] ? `${p.grades[0].name}: ${sym}${p.grades[0].ratePerCt}/ct` : 'No grades';
        return `
        <div class="profile-row ${isActive ? 'active' : ''}" data-dp-id="${escapeHtml(p.id)}">
          <div class="profile-row-info">
            <div class="profile-row-title">
              <strong>${escapeHtml(p.name)}</strong>
              ${isActive ? '<span class="pill-badge">Active</span>' : ''}
            </div>
            <span class="profile-row-meta tabular">${count} grade${count === 1 ? '' : 's'} · ${escapeHtml(sample)}</span>
          </div>
          <div class="profile-row-actions">
            ${!isActive ? '<button type="button" class="btn btn-primary btn-xs dp-use">Use</button>' : ''}
            <button type="button" class="btn btn-outline btn-xs dp-rename">Rename</button>
            <button type="button" class="icon-btn danger dp-del" title="Delete diamond profile" ${profiles.length <= 1 ? 'disabled' : ''}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>
            </button>
          </div>
        </div>`;
      })
      .join('');

    list.querySelectorAll('.profile-row').forEach((row) => {
      const pid = row.dataset.dpId;
      const prof = profiles.find((x) => x.id === pid);
      if (!prof) return;
      const useBtn = row.querySelector('.dp-use');
      if (useBtn) useBtn.addEventListener('click', () => switchDiamondProfile(pid));
      row.querySelector('.dp-rename').addEventListener('click', () => {
        const next = prompt('Rename diamond profile:', prof.name);
        if (next && next.trim()) {
          prof.name = next.trim();
          renderDiamondProfileControls();
          renderDiaProfilesList();
          saveState();
          showToast(`Renamed to "${prof.name}".`);
        }
      });
      row.querySelector('.dp-del').addEventListener('click', () => {
        if (state.settings.diamondProfiles.length <= 1) return;
        if (!confirm(`Delete diamond profile "${prof.name}"?`)) return;
        state.settings.diamondProfiles = state.settings.diamondProfiles.filter((x) => x.id !== pid);
        if (state.settings.activeDiamondProfileId === pid) {
          switchDiamondProfile(state.settings.diamondProfiles[0].id);
        } else {
          renderDiamondProfileControls();
          renderDiaProfilesList();
          saveState();
        }
        showToast('Diamond profile deleted.');
      });
    });
  }

  function openDiaProfilesModal() {
    renderDiaProfilesList();
    const modal = document.getElementById('diaProfilesModal');
    if (modal) modal.classList.remove('hidden');
  }

  function closeDiaProfilesModal() {
    const modal = document.getElementById('diaProfilesModal');
    if (modal) modal.classList.add('hidden');
  }

  function getActiveStoneProfile() {
    const s = state.settings;
    if (!Array.isArray(s.centerStoneProfiles) || s.centerStoneProfiles.length === 0) {
      s.centerStoneProfiles = [{ id: 'stone_prof_default', name: 'Default', presets: clone(s.stonePresets || []) }];
    }
    let p = s.centerStoneProfiles.find((x) => x.id === s.activeStoneProfileId);
    if (!p) {
      p = s.centerStoneProfiles[0];
      s.activeStoneProfileId = p.id;
    }
    s.stonePresets = p.presets;
    return p;
  }

  function renderStoneProfileControls() {
    const profiles = state.settings.centerStoneProfiles || [];
    const active = getActiveStoneProfile();
    const html = profiles
      .map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)} (${(p.presets || []).length})</option>`)
      .join('');
    ['calcStoneProfileSelect', 'ratesStoneProfileSelect'].forEach((id) => {
      const sel = document.getElementById(id);
      if (!sel) return;
      sel.innerHTML = html;
      sel.value = active.id;
    });
  }

  function switchStoneProfile(profileId) {
    const profiles = state.settings.centerStoneProfiles || [];
    const target = profiles.find((p) => p.id === profileId);
    if (!target) return;
    state.settings.activeStoneProfileId = target.id;
    state.settings.stonePresets = target.presets;

    state.currentItem.stones.forEach((st) => {
      if (st.customRate) return;
      const byId = target.presets.find((p) => p.id === st.presetId);
      const byName = !byId ? target.presets.find((p) => p.name.toLowerCase() === String(st.name || '').toLowerCase()) : null;
      const match = byId || byName;
      if (match) {
        st.presetId = match.id;
        st.name = match.name;
        st.unit = match.unit || 'ct';
        st.rate = match.rate;
      }
    });

    renderStoneProfileControls();
    renderStonePresetsTable();
    renderStoneRows();
    renderQuickChips();
    updateCalculatorUI();
    renderStoneProfilesList();
    saveState();
    showToast(`Center stone profile: "${target.name}"`);
  }

  function renderStoneProfilesList() {
    const list = document.getElementById('stoneProfilesList');
    if (!list) return;
    const profiles = state.settings.centerStoneProfiles || [];
    const active = getActiveStoneProfile();
    const sym = currencySymbol().trim();

    list.innerHTML = profiles
      .map((p) => {
        const isActive = p.id === active.id;
        const count = (p.presets || []).length;
        const sample = p.presets && p.presets[0] ? `${p.presets[0].name}: ${sym}${p.presets[0].rate}/${p.presets[0].unit || 'ct'}` : 'No stones';
        return `
        <div class="profile-row ${isActive ? 'active' : ''}" data-sp-prof-id="${escapeHtml(p.id)}">
          <div class="profile-row-info">
            <div class="profile-row-title">
              <strong>${escapeHtml(p.name)}</strong>
              ${isActive ? '<span class="pill-badge">Active</span>' : ''}
            </div>
            <span class="profile-row-meta tabular">${count} stone${count === 1 ? '' : 's'} · ${escapeHtml(sample)}</span>
          </div>
          <div class="profile-row-actions">
            ${!isActive ? '<button type="button" class="btn btn-primary btn-xs sp-prof-use">Use</button>' : ''}
            <button type="button" class="btn btn-outline btn-xs sp-prof-rename">Rename</button>
            <button type="button" class="icon-btn danger sp-prof-del" title="Delete center stone profile" ${profiles.length <= 1 ? 'disabled' : ''}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>
            </button>
          </div>
        </div>`;
      })
      .join('');

    list.querySelectorAll('.profile-row').forEach((row) => {
      const pid = row.dataset.spProfId;
      const prof = profiles.find((x) => x.id === pid);
      if (!prof) return;
      const useBtn = row.querySelector('.sp-prof-use');
      if (useBtn) useBtn.addEventListener('click', () => switchStoneProfile(pid));
      row.querySelector('.sp-prof-rename').addEventListener('click', () => {
        const next = prompt('Rename center stone profile:', prof.name);
        if (next && next.trim()) {
          prof.name = next.trim();
          renderStoneProfileControls();
          renderStoneProfilesList();
          saveState();
          showToast(`Renamed to "${prof.name}".`);
        }
      });
      row.querySelector('.sp-prof-del').addEventListener('click', () => {
        if (state.settings.centerStoneProfiles.length <= 1) return;
        if (!confirm(`Delete center stone profile "${prof.name}"?`)) return;
        state.settings.centerStoneProfiles = state.settings.centerStoneProfiles.filter((x) => x.id !== pid);
        if (state.settings.activeStoneProfileId === pid) {
          switchStoneProfile(state.settings.centerStoneProfiles[0].id);
        } else {
          renderStoneProfileControls();
          renderStoneProfilesList();
          saveState();
        }
        showToast('Center stone profile deleted.');
      });
    });
  }

  function openStoneProfilesModal() {
    renderStoneProfilesList();
    const modal = document.getElementById('stoneProfilesModal');
    if (modal) modal.classList.remove('hidden');
  }

  function closeStoneProfilesModal() {
    const modal = document.getElementById('stoneProfilesModal');
    if (modal) modal.classList.add('hidden');
  }

  function convertAllStoneProfiles(settingsObj, ratio) {
    if (Array.isArray(settingsObj.centerStoneProfiles) && settingsObj.centerStoneProfiles.length > 0) {
      settingsObj.centerStoneProfiles.forEach((p) => {
        if (Array.isArray(p.presets)) {
          p.presets.forEach((st) => {
            st.rate = convertAmount(st.rate, ratio);
          });
        }
      });
      const activeProf =
        settingsObj.centerStoneProfiles.find((p) => p.id === settingsObj.activeStoneProfileId) ||
        settingsObj.centerStoneProfiles[0];
      settingsObj.stonePresets = activeProf.presets;
    } else if (Array.isArray(settingsObj.stonePresets)) {
      settingsObj.stonePresets.forEach((st) => {
        st.rate = convertAmount(st.rate, ratio);
      });
    }
  }

  function convertAllDiamondProfiles(settingsObj, ratio) {
    if (Array.isArray(settingsObj.diamondProfiles) && settingsObj.diamondProfiles.length > 0) {
      settingsObj.diamondProfiles.forEach((p) => {
        if (Array.isArray(p.grades)) {
          p.grades.forEach((g) => {
            g.ratePerCt = convertAmount(g.ratePerCt, ratio);
          });
        }
      });
      const activeProf =
        settingsObj.diamondProfiles.find((p) => p.id === settingsObj.activeDiamondProfileId) ||
        settingsObj.diamondProfiles[0];
      settingsObj.diamondGrades = activeProf.grades;
    } else if (Array.isArray(settingsObj.diamondGrades)) {
      settingsObj.diamondGrades.forEach((g) => {
        g.ratePerCt = convertAmount(g.ratePerCt, ratio);
      });
    }
  }

  function convertStateAmounts(fromCode, toCode) {
    const rFrom = getEffectiveFxRate(fromCode);
    const rTo = getEffectiveFxRate(toCode);
    if (!rFrom || !rTo || fromCode === toCode) return false;
    const ratio = rTo / rFrom;
    const s = state.settings;

    s.gold24kPerGram = convertAmount(s.gold24kPerGram, ratio);
    if (s.manualPurityRates && typeof s.manualPurityRates === 'object') {
      Object.keys(s.manualPurityRates).forEach((k) => {
        const v = s.manualPurityRates[k];
        if (v !== null && v !== undefined && v !== '') {
          s.manualPurityRates[k] = convertAmount(v, ratio);
        }
      });
    }
    convertAllDiamondProfiles(s, ratio);
    convertAllStoneProfiles(s, ratio);
    if (s.defaultLabour && (s.defaultLabour.mode === 'per_gram' || s.defaultLabour.mode === 'flat')) {
      s.defaultLabour.value = convertAmount(s.defaultLabour.value, ratio);
    }
    if (s.defaultCertFee) s.defaultCertFee = convertAmount(s.defaultCertFee, ratio);
    if (s.defaultHallmarkPerPiece) s.defaultHallmarkPerPiece = convertAmount(s.defaultHallmarkPerPiece, ratio);

    convertItemMonetaryFields(state.currentItem, ratio);
    if (Array.isArray(state.billItems)) {
      state.billItems.forEach((it) => convertItemMonetaryFields(it, ratio));
    }
    if (Array.isArray(state.oldGoldLines)) {
      state.oldGoldLines.forEach((og) => {
        if (og.customRatePerGram !== null && og.customRatePerGram !== undefined && og.customRatePerGram !== '') {
          og.customRatePerGram = convertAmount(og.customRatePerGram, ratio);
        }
      });
    }
    return ratio;
  }

  async function applyCurrencyChange(currencyCode) {
    if (!currencyCode) return;
    const oldCode = state.settings.currency || 'INR';
    if (currencyCode === oldCode) return;

    const headerSel = document.getElementById('headerCurrencySelect');
    const setSel = document.getElementById('settingCurrency');
    if (headerSel) headerSel.value = currencyCode;
    if (setSel) setSel.value = currencyCode;

    // Fetch latest live rate if not already fetched this session
    if (!fxRatesIsLive) {
      await refreshLiveFxRates();
    }

    const ratio = convertStateAmounts(oldCode, currencyCode);
    state.settings.currency = currencyCode;
    updateCurrencySymbols();
    renderProfileControls();
    renderRateStrip();
    renderQuickChips();
    updateChargeModeLabels();
    syncCalculatorFormInputs();
    syncSettingsInputs();
    updateCalculatorUI();
    renderBillTab();
    if (!document.getElementById('profilesModal').classList.contains('hidden')) {
      renderProfilesList();
    }
    saveState();

    const meta = GP.getCurrencyMeta(currencyCode);
    if (ratio) {
      const rateNote = `1 ${oldCode} = ${ratio >= 1 ? ratio.toFixed(2) : ratio.toFixed(4)} ${currencyCode}`;
      const isCustomUsed = Boolean(
        (state.settings.customFxRates && state.settings.customFxRates[oldCode]) ||
          (state.settings.customFxRates && state.settings.customFxRates[currencyCode])
      );
      showToast(`Converted ${oldCode} → ${meta.code} (${rateNote}${isCustomUsed ? ' · custom' : fxRatesIsLive ? ' · live' : ' · saved rate'})`);
    } else {
      showToast(`Currency changed to ${meta.name}`);
    }
  }

  function renderFxModal() {
    const list = document.getElementById('fxRatesList');
    if (!list) return;
    const customMap = (state.settings && state.settings.customFxRates) || {};
    list.innerHTML = GP.CURRENCIES.filter((c) => c.code !== 'INR')
      .map((c) => {
        const liveInr = Number(fxRates[c.code]) > 0 ? 1 / Number(fxRates[c.code]) : 0;
        const customInr = Number(customMap[c.code]);
        const isCustom = customInr > 0;
        const val = isCustom ? customInr : liveInr;
        const displayVal = val ? Number(val.toFixed(val >= 10 ? 2 : 3)) : '';
        const liveStr = liveInr ? `Live: ₹${liveInr >= 10 ? liveInr.toFixed(2) : liveInr.toFixed(3)}` : '';
        return `
        <div class="fx-rate-row">
          <div class="fx-rate-info">
            <strong>${escapeHtml(c.code)} (${escapeHtml(c.symbol.trim())})${isCustom ? ' <span class="fx-custom-badge">Custom</span>' : ''}</strong>
            <span>${escapeHtml(c.name.replace(/\s*\([^)]*\)$/, ''))}${liveStr ? ` · ${escapeHtml(liveStr)}` : ''}</span>
          </div>
          <div class="fx-rate-input-wrap">
            <span class="prefix">₹</span>
            <input type="number" class="fx-rate-input tabular" data-code="${escapeHtml(c.code)}" inputmode="decimal" step="any" min="0.0001" value="${escapeHtml(displayVal)}" aria-label="INR price for 1 ${escapeHtml(c.code)}" />
          </div>
        </div>`;
      })
      .join('');
  }

  function openFxModal() {
    const modal = document.getElementById('fxModal');
    if (!modal) return;
    renderFxModal();
    modal.classList.remove('hidden');
  }

  function closeFxModal() {
    const modal = document.getElementById('fxModal');
    if (modal) modal.classList.add('hidden');
  }

  // ==================== TABS ====================
  function switchTab(tabId) {
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      const active = btn.dataset.tab === tabId;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === `tab-${tabId}`);
    });
    if (tabId === 'rates') {
      syncSettingsInputs();
    } else if (tabId === 'bill') {
      renderBillTab();
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ==================== RATE STRIP ====================
  function renderRateStrip() {
    const s = state.settings;
    const is10g = s.rateUnit === '10g';
    document.querySelectorAll('.unit-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.unit === s.rateUnit);
    });
    document.querySelectorAll('.unit-label-text').forEach((el) => {
      el.textContent = is10g ? 'per 10g' : 'per 1g';
    });

    const quickGold = document.getElementById('quickGold24k');
    if (document.activeElement !== quickGold) {
      const displayVal = is10g ? GP.round2(s.gold24kPerGram * 10) : GP.round2(s.gold24kPerGram);
      quickGold.value = displayVal;
    }

    ['22K', '18K', '14K'].forEach((pid) => {
      const el = document.getElementById(`stripRate${pid}`);
      if (!el) return;
      const rPg = GP.getGoldRatePerGram(s, pid);
      const val = is10g ? rPg * 10 : rPg;
      el.textContent = money(val, 0);
    });

    const labUnitMap = { per_gram: '(/g)', percent: '(%)', flat: '(flat)', none: '(off)' };
    document.getElementById('stripLabourUnit').textContent = labUnitMap[s.defaultLabour.mode] || '';
    const quickLab = document.getElementById('quickLabourDefault');
    if (document.activeElement !== quickLab) {
      quickLab.value = s.defaultLabour.value;
    }

    document.getElementById('stripTaxSummary').textContent = getTaxSummaryLabel();
  }

  // ==================== CALCULATOR RENDERERS ====================
  function renderPuritySelector() {
    const container = document.getElementById('puritySelector');
    const items = [
      ...GP.PURITY_PRESETS.map((p) => ({ id: p.id, label: p.label, hallmark: p.hallmark })),
      { id: 'CUSTOM', label: 'Custom', hallmark: 'Touch %' },
    ];
    container.innerHTML = items
      .map(
        (p) => `
        <button type="button" class="purity-btn ${state.currentItem.purityId === p.id ? 'active' : ''}" data-purity-id="${p.id}" role="radio" aria-checked="${state.currentItem.purityId === p.id}">
          <span class="pk">${p.label}</span>
          <span class="ph">${p.hallmark}</span>
        </button>`
      )
      .join('');

    container.querySelectorAll('.purity-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.currentItem.purityId = btn.dataset.purityId;
        renderPuritySelector();
        updateCalculatorUI();
        saveState();
      });
    });

    const customRow = document.getElementById('customPurityRow');
    customRow.classList.toggle('hidden', state.currentItem.purityId !== 'CUSTOM');
  }

  function renderQuickChips() {
    const stChips = document.getElementById('stoneQuickChips');
    if (!stChips) return;
    stChips.innerHTML = state.settings.stonePresets
      .map(
        (p) =>
          `<button type="button" class="quick-chip" data-preset-id="${escapeHtml(p.id)}">+ ${escapeHtml(p.name)}</button>`
      )
      .join('');
    stChips.querySelectorAll('.quick-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const preset = state.settings.stonePresets.find((p) => p.id === chip.dataset.presetId);
        if (preset) addStoneRow(preset);
      });
    });
  }

  function addDiamondRow(grade) {
    const g = grade || state.settings.diamondGrades[0] || { id: 'custom', name: 'Custom', ratePerCt: 40000 };
    const newRow = {
      id: uid(),
      gradeId: g.id,
      label: g.name,
      weightCt: '',
      pcs: '',
      ratePerCt: g.ratePerCt,
      certFee: 0,
      deductWeight: true,
      customRate: false,
    };
    state.currentItem.diamonds.push(newRow);
    renderDiamondRows();
    updateCalculatorUI();
    saveState();
    const input = document.querySelector(`[data-dia-id="${newRow.id}"] .dia-weight-input`);
    if (input) input.focus();
  }

  function renderDiamondRows() {
    const container = document.getElementById('diamondRowsContainer');
    const empty = document.getElementById('diamondEmptyState');
    const rows = state.currentItem.diamonds;
    empty.classList.toggle('hidden', rows.length > 0);

    container.innerHTML = rows
      .map((row) => {
        const grades = state.settings.diamondGrades || [];
        if (grades.length > 0 && !grades.some((g) => g.id === row.gradeId)) {
          row.gradeId = grades[0].id;
          row.label = grades[0].name;
        }
        const gradeOptions = grades
          .map(
            (g) =>
              `<option value="${escapeHtml(g.id)}" ${row.gradeId === g.id ? 'selected' : ''}>${escapeHtml(g.name)}</option>`
          )
          .join('');
        return `
        <div class="line-row" data-dia-id="${escapeHtml(row.id)}">
          <div class="diamond-row-grid">
            <div class="mini-field">
              <label>Grade</label>
              <div class="dia-grade-edit-wrap">
                <select class="dia-grade-select">${gradeOptions}</select>
                <button type="button" class="icon-btn dia-grade-edit-btn" title="Edit grade name" aria-label="Edit grade name">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9" /><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>
                </button>
              </div>
            </div>
            <div class="mini-field">
              <label>Rate / ct (${escapeHtml(currencySymbol().trim())})</label>
              <input type="number" inputmode="decimal" step="any" min="0" value="${escapeHtml(row.ratePerCt)}" class="dia-rate-input tabular" />
            </div>
            <div class="mini-field">
              <label>Carat (ct)</label>
              <input type="number" inputmode="decimal" step="0.001" min="0" placeholder="0.000" value="${escapeHtml(row.weightCt)}" class="dia-weight-input tabular" />
            </div>
            <button type="button" class="icon-btn danger dia-remove-btn" title="Remove diamond" aria-label="Remove diamond">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
            </button>
          </div>
          <div class="line-row-foot">
            <span class="helper-text tabular" style="margin:0"><span class="dia-grams-text">0.000 g</span> (1 ct = 0.2 g)</span>
            <span class="line-row-amount dia-amount-text tabular">₹0.00</span>
          </div>
        </div>`;
      })
      .join('');

    container.querySelectorAll('.line-row').forEach((el) => {
      const id = el.dataset.diaId;
      const row = state.currentItem.diamonds.find((d) => d.id === id);
      if (!row) return;

      el.querySelector('.dia-grade-select').addEventListener('change', (e) => {
        const g = state.settings.diamondGrades.find((x) => x.id === e.target.value);
        if (g) {
          row.gradeId = g.id;
          row.label = g.name;
          row.ratePerCt = g.ratePerCt;
          row.customRate = false;
          el.querySelector('.dia-rate-input').value = g.ratePerCt;
          updateCalculatorUI();
          saveState();
        }
      });
      const editGradeBtn = el.querySelector('.dia-grade-edit-btn');
      if (editGradeBtn) {
        editGradeBtn.addEventListener('click', () => {
          const selectEl = el.querySelector('.dia-grade-select');
          const activeGradeId = selectEl ? selectEl.value : row.gradeId;
          const g = state.settings.diamondGrades.find((x) => x.id === activeGradeId);
          const currentName = g ? g.name : row.label || '';
          const next = prompt('Edit grade name:', currentName);
          if (next === null) return;
          const trimmed = next.trim();
          if (!trimmed) {
            showToast('Grade name cannot be empty.');
            return;
          }
          if (g) {
            g.name = trimmed;
            row.gradeId = g.id;
            row.label = trimmed;
            state.currentItem.diamonds.forEach((d) => {
              if (d.gradeId === g.id) d.label = trimmed;
            });
          } else {
            row.label = trimmed;
          }
          renderDiamondRows();
          renderDiamondGradesTable();
          renderDiamondProfileControls();
          renderQuickChips();
          renderRateStrip();
          updateCalculatorUI();
          saveState();
          showToast(`Renamed grade to "${trimmed}".`);
        });
      }
      el.querySelector('.dia-weight-input').addEventListener('input', (e) => {
        row.weightCt = e.target.value;
        updateCalculatorUI();
        saveState();
      });
      el.querySelector('.dia-rate-input').addEventListener('input', (e) => {
        row.ratePerCt = e.target.value;
        row.customRate = true;
        updateCalculatorUI();
        saveState();
      });
      el.querySelector('.dia-remove-btn').addEventListener('click', () => {
        state.currentItem.diamonds = state.currentItem.diamonds.filter((d) => d.id !== id);
        renderDiamondRows();
        updateCalculatorUI();
        saveState();
      });
    });
  }

  function addStoneRow(preset) {
    const p = preset || state.settings.stonePresets[0] || { id: 'custom', name: 'Center Stone', unit: 'ct', defaultWeight: '', rate: 0 };
    const newRow = {
      id: uid(),
      presetId: p.id || 'custom',
      name: p.name,
      unit: p.unit || 'ct',
      weight: p.unit === 'flat' ? '' : p.defaultWeight !== undefined && p.defaultWeight !== null ? p.defaultWeight : '',
      rate: p.rate || 0,
      deductWeight: (p.unit || 'ct') !== 'flat',
      customRate: false,
    };
    state.currentItem.stones.push(newRow);
    renderStoneRows();
    updateCalculatorUI();
    saveState();
    const input = document.querySelector(`[data-stone-id="${newRow.id}"] .st-weight-input`);
    if (input && newRow.unit !== 'flat') input.focus();
  }

  function renderStoneRows() {
    const container = document.getElementById('stoneRowsContainer');
    const empty = document.getElementById('stoneEmptyState');
    const rows = state.currentItem.stones;
    empty.classList.toggle('hidden', rows.length > 0);

    container.innerHTML = rows
      .map((row) => {
        const presets = state.settings.stonePresets || [];
        if (presets.length > 0 && !presets.some((p) => p.id === row.presetId)) {
          const byName = presets.find((p) => p.name.toLowerCase() === String(row.name || '').toLowerCase());
          const match = byName || presets[0];
          row.presetId = match.id;
          row.name = match.name;
        }
        const stoneOptions = presets.length > 0
          ? presets
              .map(
                (p) =>
                  `<option value="${escapeHtml(p.id)}" ${row.presetId === p.id ? 'selected' : ''}>${escapeHtml(p.name)}</option>`
              )
              .join('')
          : `<option value="custom">${escapeHtml(row.name || 'Center Stone')}</option>`;
        const unit = row.unit || 'ct';
        const rateLabel = unit === 'flat' ? `Flat (${currencySymbol().trim()})` : `Rate / ${unit} (${currencySymbol().trim()})`;
        const wtLabel = unit === 'g' ? 'Grams (g)' : unit === 'flat' ? 'Qty' : 'Carat (ct)';
        const footText = unit === 'flat'
          ? 'Flat amount (no weight deduction)'
          : unit === 'g'
          ? `<span class="st-grams-text">0.000 g</span> deducted from gross`
          : `<span class="st-grams-text">0.000 g</span> (1 ct = 0.2 g)`;
        return `
        <div class="line-row" data-stone-id="${escapeHtml(row.id)}">
          <div class="diamond-row-grid">
            <div class="mini-field">
              <label>Center Stone</label>
              <div class="dia-grade-edit-wrap">
                <select class="dia-grade-select st-preset-select">${stoneOptions}</select>
                <button type="button" class="icon-btn dia-grade-edit-btn st-name-edit-btn" title="Edit stone name" aria-label="Edit stone name">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9" /><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>
                </button>
              </div>
            </div>
            <div class="mini-field">
              <label>${escapeHtml(rateLabel)}</label>
              <input type="number" inputmode="decimal" step="any" min="0" value="${escapeHtml(row.rate)}" class="st-rate-input tabular" />
            </div>
            <div class="mini-field">
              <label>${escapeHtml(wtLabel)}</label>
              <input type="number" inputmode="decimal" step="0.001" min="0" placeholder="0.000" value="${escapeHtml(row.weight)}" class="st-weight-input tabular" ${unit === 'flat' ? 'disabled' : ''} />
            </div>
            <button type="button" class="icon-btn danger st-remove-btn" title="Remove center stone" aria-label="Remove center stone">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
            </button>
          </div>
          <div class="line-row-foot">
            <span class="helper-text tabular" style="margin:0">${footText}</span>
            <span class="line-row-amount st-amount-text tabular">₹0.00</span>
          </div>
        </div>`;
      })
      .join('');

    container.querySelectorAll('.line-row').forEach((el) => {
      const id = el.dataset.stoneId;
      const row = state.currentItem.stones.find((s) => s.id === id);
      if (!row) return;

      el.querySelector('.st-preset-select').addEventListener('change', (e) => {
        const p = (state.settings.stonePresets || []).find((x) => x.id === e.target.value);
        if (p) {
          row.presetId = p.id;
          row.name = p.name;
          row.unit = p.unit || 'ct';
          row.rate = p.rate;
          row.deductWeight = row.unit !== 'flat';
          row.customRate = false;
          if (p.defaultWeight !== undefined && p.defaultWeight !== null && p.defaultWeight !== '' && !row.weight) {
            row.weight = p.defaultWeight;
          }
          renderStoneRows();
          updateCalculatorUI();
          saveState();
        }
      });
      const editBtn = el.querySelector('.st-name-edit-btn');
      if (editBtn) {
        editBtn.addEventListener('click', () => {
          const selectEl = el.querySelector('.st-preset-select');
          const activeId = selectEl ? selectEl.value : row.presetId;
          const p = (state.settings.stonePresets || []).find((x) => x.id === activeId);
          const currentName = p ? p.name : row.name || '';
          const next = prompt('Edit center stone name:', currentName);
          if (next === null) return;
          const trimmed = next.trim();
          if (!trimmed) {
            showToast('Stone name cannot be empty.');
            return;
          }
          if (p) {
            p.name = trimmed;
            row.presetId = p.id;
            row.name = trimmed;
            state.currentItem.stones.forEach((s) => {
              if (s.presetId === p.id) s.name = trimmed;
            });
          } else {
            row.name = trimmed;
          }
          renderStoneRows();
          renderStonePresetsTable();
          renderStoneProfileControls();
          renderQuickChips();
          updateCalculatorUI();
          saveState();
          showToast(`Renamed stone to "${trimmed}".`);
        });
      }
      el.querySelector('.st-weight-input').addEventListener('input', (e) => {
        row.weight = e.target.value;
        updateCalculatorUI();
        saveState();
      });
      el.querySelector('.st-rate-input').addEventListener('input', (e) => {
        row.rate = e.target.value;
        row.customRate = true;
        updateCalculatorUI();
        saveState();
      });
      el.querySelector('.st-remove-btn').addEventListener('click', () => {
        state.currentItem.stones = state.currentItem.stones.filter((s) => s.id !== id);
        renderStoneRows();
        updateCalculatorUI();
        saveState();
      });
    });
  }

  function syncCalculatorFormInputs() {
    const it = state.currentItem;
    document.getElementById('inputCustomPurity').value = it.customPurityPct;
    document.getElementById('inputItemName').value = it.name;
    document.getElementById('inputQty').value = it.qty;
    document.getElementById('inputHuid').value = it.huid;
    document.getElementById('inputNetWeight').value = it.weightMode === 'net' ? it.netWeight : '';
    document.getElementById('inputGrossWeight').value = it.weightMode === 'gross' ? it.grossWeight : '';
    document.getElementById('inputLabourValue').value = it.labourValue;
    document.getElementById('inputOtherFee').value = it.otherFee;
    document.getElementById('inputDiscountMode').value = it.discountMode || 'none';
    document.getElementById('inputDiscountValue').value = it.discountValue || 0;
    document.getElementById('inputDiscountValue').disabled = (it.discountMode || 'none') === 'none';
    const quickTaxIncEl = document.getElementById('quickTaxInclusive');
    if (quickTaxIncEl) quickTaxIncEl.checked = false;

    document.querySelectorAll('[data-weight-mode]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.weightMode === it.weightMode);
    });
    document.querySelectorAll('#labourModeGroup .seg-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mode === it.labourMode);
    });

    const editBanner = document.getElementById('editingBanner');
    editBanner.classList.toggle('hidden', !editingBillItemId);
    const btnLabel = editingBillItemId ? 'Update Bill Item' : 'Add to Bill';
    document.getElementById('btnAddToBillLabel').textContent = btnLabel;
    document.getElementById('btnSidebarAddToBill').textContent = editingBillItemId ? 'Update Item' : 'Add to Bill';

    // Toggle Net vs Gross weight box visibility cleanly
    const isGross = it.weightMode === 'gross';
    document.getElementById('singleNetWeightWrap').classList.toggle('hidden', isGross);
    document.getElementById('grossWeightWrap').classList.toggle('hidden', !isGross);

    renderPuritySelector();
    renderDiamondRows();
    renderStoneRows();
    updateChargeModeLabels();
    updateCalculatorUI();
  }

  function updateChargeModeLabels() {
    const it = state.currentItem;
    const sym = currencySymbol().trim();

    const lMap = {
      per_gram: { suffix: `${sym}/g`, helper: 'Charged per gram of net gold weight', disabled: false },
      percent: { suffix: '%', helper: 'Percentage of base gold value', disabled: false },
      flat: { suffix: sym, helper: 'Fixed making fee per piece', disabled: false },
      none: { suffix: '—', helper: 'No making / labour charge', disabled: true },
    };
    const lm = lMap[it.labourMode] || lMap.per_gram;
    document.getElementById('labourSuffix').textContent = lm.suffix;
    document.getElementById('labourHelper').textContent = lm.helper;
    document.getElementById('inputLabourValue').disabled = lm.disabled;
  }

  function updateCalculatorUI() {
    const it = state.currentItem;
    const calc = GP.calculateItem(it, state.settings);

    document.getElementById('activeGoldRateBadge').textContent = `${money(calc.goldRatePerGram)} / g`;

    // Weight helper text
    if (it.weightMode === 'net') {
      document.getElementById('netWeightHelper').textContent =
        calc.totalDeductGrams > 0
          ? `Pure gold weight (Gross ≈ ${GP.formatWeight(calc.grossWeight)} g with stones)`
          : 'Pure gold weight charged at today’s rate.';
    } else {
      document.getElementById('grossWeightHelper').textContent =
        calc.totalDeductGrams > 0
          ? `Net gold = ${GP.formatWeight(calc.netWeight)} g (${GP.formatWeight(calc.totalDeductGrams)} g stones deducted)`
          : 'Enter total scale weight; diamond & stone weight deducts automatically.';
    }

    const warnEl = document.getElementById('weightWarning');
    if (calc.weightWarning) {
      warnEl.textContent = calc.weightWarning;
      warnEl.classList.remove('hidden');
    } else {
      warnEl.classList.add('hidden');
    }

    // Inline margin input + summary
    const marginRate = GP.clampNonNeg(state.settings.tax.compositeRate);
    const calcMarginEl = document.getElementById('calcMarginInput');
    if (calcMarginEl && document.activeElement !== calcMarginEl) {
      calcMarginEl.value = marginRate;
    }
    const taxEl = document.getElementById('calcTaxInfo');
    if (taxEl) {
      taxEl.textContent = marginRate > 0 ? `+${marginRate}% directly added` : 'No margin (0%)';
    }

    // Diamond row computed previews
    calc.diamonds.forEach((d) => {
      const rowEl = document.querySelector(`[data-dia-id="${d.id}"]`);
      if (!rowEl) return;
      rowEl.querySelector('.dia-grams-text').textContent = `${GP.formatWeight(d.calc.weightGrams)} g`;
      rowEl.querySelector('.dia-amount-text').textContent = money(d.calc.amount);
    });
    document.getElementById('diamondHeaderSummary').textContent =
      calc.diamondTotalCt > 0
        ? `${GP.formatWeight(calc.diamondTotalCt)} ct · ${money(calc.diamondValue / calc.qty, 0)}`
        : 'Optional';

    // Stone row computed previews
    calc.stones.forEach((s) => {
      const rowEl = document.querySelector(`[data-stone-id="${s.id}"]`);
      if (!rowEl) return;
      rowEl.querySelector('.st-grams-text').textContent = `${GP.formatWeight(s.calc.weightGrams)} g`;
      rowEl.querySelector('.st-amount-text').textContent = money(s.calc.amount);
    });
    document.getElementById('stoneHeaderSummary').textContent =
      calc.stoneTotalGrams > 0 ? `(${GP.formatWeight(calc.stoneTotalGrams)} g)` : '';

    document.getElementById('labourCalcPreview').textContent = money(calc.labourValue);

    // Sticky Obsidian Price Summary
    const itemTitle = it.name.trim() || 'Estimate';
    document.getElementById('receiptItemName').textContent = calc.qty > 1 ? `${itemTitle} × ${calc.qty}` : itemTitle;
    document.getElementById('receiptPurityBadge').textContent =
      calc.purity.id === 'CUSTOM' ? `Custom ${calc.purity.label}` : `${calc.purity.label} · ${calc.purity.hallmark}`;

    const wtStrip = document.getElementById('receiptWeightStrip');
    wtStrip.classList.toggle('hidden', calc.totalDeductGrams <= 0);
    document.getElementById('rcGrossWt').textContent = `${GP.formatWeight(calc.totalGrossWeight)} g`;
    document.getElementById('rcStoneWt').textContent = `${GP.formatWeight(calc.totalDeductGrams * calc.qty)} g`;
    document.getElementById('rcNetWt').textContent = `${GP.formatWeight(calc.totalNetWeight)} g`;

    const lines = [];
    if (calc.goldValue > 0 || (calc.diamondValue === 0 && calc.stoneValue === 0 && calc.labourValue === 0)) {
      lines.push({
        label: `Gold (${calc.purity.label})`,
        sub: `${GP.formatWeight(calc.totalNetWeight)} g × ${money(calc.goldRatePerGram)}`,
        val: money(calc.goldValue),
      });
    }

    if (calc.diamondValue > 0) {
      lines.push({
        label: 'Diamonds',
        sub: `${GP.formatWeight(calc.diamondTotalCt * calc.qty)} ct`,
        val: money(calc.diamondValue),
      });
    }

    if (calc.stoneValue > 0) {
      lines.push({
        label: 'Center Stone',
        sub: `${GP.formatWeight(calc.stoneTotalGrams * calc.qty)} g`,
        val: money(calc.stoneValue),
      });
    }

    if (calc.labourValue > 0) {
      lines.push({
        label: 'Labour / Making',
        sub: formatModeSummary(calc.labourMode, calc.labourInput),
        val: money(calc.labourValue),
      });
    }

    if (calc.otherFee > 0) {
      lines.push({
        label: 'Other / Misc Charges',
        sub: `${calc.qty} pc`,
        val: money(calc.otherFee),
      });
    }

    if (calc.discountAmount > 0) {
      const dLabel =
        calc.discountMode === 'labour_percent'
          ? `Discount (${calc.discountInput}% off labour)`
          : calc.discountMode === 'total_percent'
          ? `Discount (${calc.discountInput}% off subtotal)`
          : 'Discount (Flat)';
      lines.push({ label: dLabel, sub: '', val: `-${money(calc.discountAmount)}`, cls: 'discount' });
    }

    lines.push({
      label: calc.tax.inclusive ? 'Base Value (Ex-Margin)' : 'Subtotal Before Margin',
      sub: '',
      val: money(calc.tax.taxableTotal),
      cls: 'subtotal',
    });

    if (calc.tax.taxLines.length > 0) {
      calc.tax.taxLines.forEach((tl) => {
        lines.push({
          label: tl.label,
          sub: calc.tax.inclusive ? 'Included in price' : '',
          val: money(tl.amount),
          cls: 'tax',
        });
      });
    } else if (calc.tax.mode === 'none') {
      lines.push({ label: 'Margin', sub: 'Disabled (0%)', val: money(0), cls: 'tax' });
    }

    document.getElementById('receiptLines').innerHTML = lines
      .map(
        (l) => `
      <div class="r-line ${l.cls || ''}">
        <div class="r-line-left">
          <span class="r-label">${escapeHtml(l.label)}</span>
          ${l.sub ? `<span class="r-sub tabular">${escapeHtml(l.sub)}</span>` : ''}
        </div>
        <span class="r-val tabular">${escapeHtml(l.val)}</span>
      </div>`
      )
      .join('');

    document.getElementById('receiptTotalLabel').textContent = calc.tax.inclusive
      ? 'Total Price (Margin Incl.)'
      : 'Total Price';
    document.getElementById('receiptEffectiveRate').textContent =
      calc.totalNetWeight > 0 ? `${money(calc.effectiveRatePerGram, 0)} / g all-in` : '';
    document.getElementById('receiptGrandTotal').textContent = money(calc.finalTotal);

    renderMiniBill();
  }

  function renderMiniBill() {
    const bill = GP.calculateBill(state.billItems, state.oldGoldLines, state.settings);
    const badge = document.getElementById('navBillBadge');
    badge.textContent = state.billItems.length;
    badge.classList.toggle('hidden', state.billItems.length === 0);

    const card = document.getElementById('miniBillCard');
    card.classList.toggle('hidden', state.billItems.length === 0);

    document.getElementById('miniBillSub').textContent = `${state.billItems.length} item${
      state.billItems.length > 1 ? 's' : ''
    } · ${GP.formatWeight(bill.totalNetWeight)} g net`;
    document.getElementById('miniBillTotal').textContent = money(bill.netPayable, 0);

    const listEl = document.getElementById('miniBillItems');
    listEl.innerHTML = bill.itemResults
      .map(({ item, calc }) => {
        const title = item.name.trim() || `${calc.purity.label} Jewellery`;
        return `
        <div class="mini-bill-row">
          <div class="mini-bill-row-info">
            <span class="mini-bill-row-name">${escapeHtml(title)}</span>
            <span class="mini-bill-row-meta tabular">${calc.purity.label} · ${GP.formatWeight(calc.totalNetWeight)}g</span>
          </div>
          <span class="tabular" style="font-weight:700">${escapeHtml(money(calc.finalTotal, 0))}</span>
        </div>`;
      })
      .join('');

    document.getElementById('miniBillActions').classList.toggle('hidden', state.billItems.length === 0);
  }

  function handleAddOrUpdateItem() {
    const calc = GP.calculateItem(state.currentItem, state.settings);
    if (calc.finalTotal <= 0 && calc.netWeight <= 0) {
      showToast('Enter a gold weight or diamond/stone value first.');
      document.getElementById('inputNetWeight').focus();
      return;
    }

    const snapshot = clone(state.currentItem);
    if (!snapshot.name.trim()) {
      const hasDia = calc.diamondTotalCt > 0;
      snapshot.name = hasDia ? `${calc.purity.label} Diamond Jewellery` : `${calc.purity.label} Gold Jewellery`;
    }

    if (editingBillItemId) {
      const idx = state.billItems.findIndex((i) => i.id === editingBillItemId);
      if (idx >= 0) {
        snapshot.id = editingBillItemId;
        state.billItems[idx] = snapshot;
      }
      editingBillItemId = null;
      showToast('Updated item on bill.');
    } else {
      snapshot.id = uid();
      state.billItems.push(snapshot);
      showToast(`Added "${snapshot.name}" to bill.`);
    }

    // Keep purity & charge defaults ready for quick consecutive weighing
    const nextBlank = createBlankItem(state.settings);
    nextBlank.purityId = state.currentItem.purityId;
    nextBlank.customPurityPct = state.currentItem.customPurityPct;
    nextBlank.weightMode = state.currentItem.weightMode;
    nextBlank.labourMode = state.currentItem.labourMode;
    nextBlank.labourValue = state.currentItem.labourValue;
    state.currentItem = nextBlank;

    syncCalculatorFormInputs();
    saveState();
  }

  // ==================== RATES & TAX TAB ====================
  function syncSettingsInputs() {
    const s = state.settings;
    const is10g = s.rateUnit === '10g';
    document.getElementById('settingGold24k').value = is10g
      ? GP.round2(s.gold24kPerGram * 10)
      : GP.round2(s.gold24kPerGram);

    // Currency dropdowns
    populateCurrencySelects();

    s.tax.mode = 'composite';
    s.tax.displayStyle = 'simple';
    s.tax.inclusive = false;
    s.tax.activePresetId = null;
    document.getElementById('settingCompositeTax').value = s.tax.compositeRate;
    const calcMarginEl = document.getElementById('calcMarginInput');
    if (calcMarginEl) calcMarginEl.value = s.tax.compositeRate;
    document.getElementById('settingRoundOff').checked = Boolean(s.roundOff);

    document.getElementById('settingDefaultLabourMode').value = s.defaultLabour.mode;
    document.getElementById('settingDefaultLabourValue').value = s.defaultLabour.value;

    renderDiamondProfileControls();
    renderStoneProfileControls();
    renderPurityMasterTable();
    renderDiamondGradesTable();
    renderStonePresetsTable();
  }

  function renderCustomTaxPresets() {
    const container = document.getElementById('customTaxPresetsList');
    if (!container) return;
    const presets = state.settings.customTaxPresets || [];
    const activeId = state.settings.tax.activePresetId;

    container.innerHTML = presets
      .map((p) => {
        const desc =
          p.type === 'split'
            ? `${p.metalRate}% margin on metal/stones & ${p.labourRate}% on labour.`
            : `${p.compositeRate}% margin applied on total value.`;
        const checked = activeId === p.id;
        return `
        <div class="mode-option custom-tax-option">
          <label class="mode-option-main">
            <input type="radio" name="taxMode" value="preset:${escapeHtml(p.id)}" data-preset-id="${escapeHtml(p.id)}" ${checked ? 'checked' : ''} />
            <div>
              <strong>${escapeHtml(p.name)}</strong>
              <span>${escapeHtml(desc)}</span>
            </div>
          </label>
          <div class="tax-preset-actions">
            <button type="button" class="icon-btn tax-preset-edit" data-preset-id="${escapeHtml(p.id)}" title="Edit margin option" aria-label="Edit margin option">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9" /><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>
            </button>
            <button type="button" class="icon-btn danger tax-preset-del" data-preset-id="${escapeHtml(p.id)}" title="Delete margin option" aria-label="Delete margin option">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
            </button>
          </div>
        </div>`;
      })
      .join('');

    container.querySelectorAll('input[type="radio"]').forEach((r) => {
      r.addEventListener('change', () => {
        const p = presets.find((x) => x.id === r.dataset.presetId);
        if (!p) return;
        if (!state.settings.tax.activePresetId) {
          state.settings.tax.baseCompositeRate = state.settings.tax.compositeRate;
          state.settings.tax.baseMetalRate = state.settings.tax.metalRate;
          state.settings.tax.baseLabourRate = state.settings.tax.labourRate;
        }
        state.settings.tax.activePresetId = p.id;
        state.settings.tax.mode = p.type;
        if (p.type === 'split') {
          state.settings.tax.metalRate = GP.clampNonNeg(p.metalRate);
          state.settings.tax.labourRate = GP.clampNonNeg(p.labourRate);
          document.getElementById('settingMetalTax').value = state.settings.tax.metalRate;
          document.getElementById('settingLabourTax').value = state.settings.tax.labourRate;
        } else {
          state.settings.tax.compositeRate = GP.clampNonNeg(p.compositeRate);
          document.getElementById('settingCompositeTax').value = state.settings.tax.compositeRate;
        }
        document.getElementById('taxCompositeFields').classList.toggle('hidden', p.type !== 'composite');
        document.getElementById('taxSplitFields').classList.toggle('hidden', p.type !== 'split');
        renderRateStrip();
        updateCalculatorUI();
        saveState();
      });
    });

    container.querySelectorAll('.tax-preset-edit').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const pid = btn.dataset.presetId;
        const p = presets.find((x) => x.id === pid);
        if (!p) return;
        editingTaxPresetId = p.id;
        const box = document.getElementById('addTaxPresetBox');
        const typeSel = document.getElementById('newTaxPresetType');
        document.getElementById('newTaxPresetName').value = p.name || '';
        typeSel.value = p.type === 'split' ? 'split' : 'composite';
        document.getElementById('newTaxPresetRate').value = p.compositeRate ?? 0;
        document.getElementById('newTaxPresetMetal').value = p.metalRate ?? 0;
        document.getElementById('newTaxPresetLabour').value = p.labourRate ?? 0;
        const isSplit = typeSel.value === 'split';
        document.getElementById('newTaxSingleWrap').classList.toggle('hidden', isSplit);
        document.getElementById('newTaxSplitWrap').classList.toggle('hidden', !isSplit);
        document.getElementById('btnSaveTaxPreset').textContent = 'Update Margin Option';
        box.classList.remove('hidden');
        document.getElementById('newTaxPresetName').focus();
      });
    });

    container.querySelectorAll('.tax-preset-del').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const pid = btn.dataset.presetId;
        if (editingTaxPresetId === pid) {
          editingTaxPresetId = null;
          document.getElementById('addTaxPresetBox').classList.add('hidden');
          document.getElementById('btnSaveTaxPreset').textContent = 'Save Margin Option';
        }
        state.settings.customTaxPresets = (state.settings.customTaxPresets || []).filter((p) => p.id !== pid);
        if (state.settings.tax.activePresetId === pid) {
          state.settings.tax.activePresetId = null;
          state.settings.tax.mode = 'composite';
          state.settings.tax.compositeRate = state.settings.tax.baseCompositeRate ?? 3;
          state.settings.tax.metalRate = state.settings.tax.baseMetalRate ?? 3;
          state.settings.tax.labourRate = state.settings.tax.baseLabourRate ?? 5;
        }
        syncSettingsInputs();
        renderRateStrip();
        updateCalculatorUI();
        saveState();
        showToast('Removed margin option.');
      });
    });
  }

  function renderPurityMasterTable() {
    const tbody = document.getElementById('purityMasterTableBody');
    const s = state.settings;
    tbody.innerHTML = GP.PURITY_PRESETS.map((p) => {
      const autoRate = GP.round2(s.gold24kPerGram * p.factor);
      const manual = s.manualPurityRates[p.id];
      return `
      <tr>
        <td><strong>${p.label}</strong> <span class="opt">(${p.hallmark})</span></td>
        <td class="tabular">${(p.factor * 100).toFixed(1)}%</td>
        <td class="tabular auto-rate-cell" data-auto-pid="${p.id}">${escapeHtml(money(autoRate))}</td>
        <td>
          <input type="number" inputmode="decimal" step="any" min="0" placeholder="Auto" value="${
            manual !== null && manual !== undefined ? escapeHtml(manual) : ''
          }" class="purity-override-input tabular" data-pid="${p.id}" />
        </td>
      </tr>`;
    }).join('');

    tbody.querySelectorAll('.purity-override-input').forEach((inp) => {
      inp.addEventListener('input', (e) => {
        const pid = e.target.dataset.pid;
        const v = e.target.value.trim();
        state.settings.manualPurityRates[pid] = v === '' ? null : GP.clampNonNeg(v);
        renderRateStrip();
        updateCalculatorUI();
        saveState();
      });
    });
  }

  function refreshAutoRatesInMaster() {
    GP.PURITY_PRESETS.forEach((p) => {
      const cell = document.querySelector(`[data-auto-pid="${p.id}"]`);
      if (cell) {
        cell.textContent = money(GP.round2(state.settings.gold24kPerGram * p.factor));
      }
    });
  }

  function renderDiamondGradesTable() {
    const tbody = document.getElementById('diamondGradesTableBody');
    if (!state.settings.diamondGrades || state.settings.diamondGrades.length === 0) {
      tbody.innerHTML = `
      <tr>
        <td colspan="3" style="text-align:center;padding:22px 12px;color:var(--ink-muted);font-size:13px;">
          No grades in this diamond profile yet. Click <strong>+ Add Grade</strong> above to add rates.
        </td>
      </tr>`;
      return;
    }
    tbody.innerHTML = state.settings.diamondGrades
      .map(
        (g) => `
      <tr data-gid="${escapeHtml(g.id)}">
        <td><input type="text" value="${escapeHtml(g.name)}" class="dg-name" /></td>
        <td><input type="number" inputmode="decimal" step="any" min="0" value="${escapeHtml(g.ratePerCt)}" class="dg-rate tabular" /></td>
        <td class="col-action">
          <button type="button" class="icon-btn danger dg-del" title="Delete grade">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>
          </button>
        </td>
      </tr>`
      )
      .join('');

    tbody.querySelectorAll('tr').forEach((tr) => {
      const gid = tr.dataset.gid;
      const grade = state.settings.diamondGrades.find((g) => g.id === gid);
      if (!grade) return;
      tr.querySelector('.dg-name').addEventListener('input', (e) => {
        grade.name = e.target.value;
        renderQuickChips();
        renderRateStrip();
        saveState();
      });
      tr.querySelector('.dg-rate').addEventListener('input', (e) => {
        grade.ratePerCt = GP.clampNonNeg(e.target.value);
        // Sync untouched calculator diamond lines using this grade
        state.currentItem.diamonds.forEach((d) => {
          if (d.gradeId === gid && !d.customRate) {
            d.ratePerCt = grade.ratePerCt;
            const inp = document.querySelector(`[data-dia-id="${d.id}"] .dia-rate-input`);
            if (inp) inp.value = grade.ratePerCt;
          }
        });
        renderRateStrip();
        updateCalculatorUI();
        saveState();
      });
      tr.querySelector('.dg-del').addEventListener('click', () => {
        state.settings.diamondGrades = state.settings.diamondGrades.filter((g) => g.id !== gid);
        getActiveDiamondProfile().grades = state.settings.diamondGrades;
        renderDiamondProfileControls();
        renderDiamondGradesTable();
        renderQuickChips();
        renderDiamondRows();
        renderRateStrip();
        saveState();
      });
    });
  }

  function renderStonePresetsTable() {
    const tbody = document.getElementById('stonePresetsTableBody');
    if (!state.settings.stonePresets || state.settings.stonePresets.length === 0) {
      tbody.innerHTML = `
      <tr>
        <td colspan="5" style="text-align:center;padding:22px 12px;color:var(--ink-muted);font-size:13px;">
          No stones in this center stone profile yet. Click <strong>+ Add Stone</strong> above to add rates.
        </td>
      </tr>`;
      return;
    }
    tbody.innerHTML = state.settings.stonePresets
      .map(
        (p) => `
      <tr data-spid="${escapeHtml(p.id)}">
        <td><input type="text" value="${escapeHtml(p.name)}" class="sp-name" /></td>
        <td>
          <select class="sp-unit">
            <option value="ct" ${p.unit === 'ct' ? 'selected' : ''}>ct</option>
            <option value="g" ${p.unit === 'g' ? 'selected' : ''}>g</option>
            <option value="flat" ${p.unit === 'flat' ? 'selected' : ''}>flat</option>
          </select>
        </td>
        <td>
          <input type="number" inputmode="decimal" step="0.001" min="0" placeholder="${
            p.unit === 'flat' ? '—' : p.unit === 'g' ? '0.000 g' : '0.000 ct'
          }" value="${p.unit === 'flat' ? '' : escapeHtml(p.defaultWeight ?? '')}" class="sp-weight tabular" ${
            p.unit === 'flat' ? 'disabled' : ''
          } />
        </td>
        <td><input type="number" inputmode="decimal" step="any" min="0" placeholder="0" value="${escapeHtml(p.rate)}" class="sp-rate tabular" /></td>
        <td class="col-action">
          <button type="button" class="icon-btn danger sp-del" title="Delete preset">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>
          </button>
        </td>
      </tr>`
      )
      .join('');

    tbody.querySelectorAll('tr').forEach((tr) => {
      const id = tr.dataset.spid;
      const preset = state.settings.stonePresets.find((p) => p.id === id);
      if (!preset) return;
      tr.querySelector('.sp-name').addEventListener('input', (e) => {
        preset.name = e.target.value;
        renderQuickChips();
        saveState();
      });
      tr.querySelector('.sp-unit').addEventListener('change', (e) => {
        preset.unit = e.target.value;
        renderStonePresetsTable();
        saveState();
      });
      tr.querySelector('.sp-weight').addEventListener('input', (e) => {
        const v = e.target.value.trim();
        preset.defaultWeight = v === '' ? '' : GP.clampNonNeg(v);
        saveState();
      });
      tr.querySelector('.sp-rate').addEventListener('input', (e) => {
        preset.rate = GP.clampNonNeg(e.target.value);
        saveState();
      });
      tr.querySelector('.sp-del').addEventListener('click', () => {
        state.settings.stonePresets = state.settings.stonePresets.filter((p) => p.id !== id);
        getActiveStoneProfile().presets = state.settings.stonePresets;
        renderStoneProfileControls();
        renderStonePresetsTable();
        renderStoneRows();
        renderQuickChips();
        saveState();
      });
    });
  }

  // ==================== BILL & HISTORY TAB ====================
  function renderBillTab() {
    document.getElementById('billEstimateNo').value = state.estimateNo;
    document.getElementById('billCustomerName').value = state.customer.name || '';
    document.getElementById('billCustomerPhone').value = state.customer.phone || '';

    const bill = GP.calculateBill(state.billItems, state.oldGoldLines, state.settings);
    const hasItems = bill.itemResults.length > 0;
    document.getElementById('billEmptyState').classList.toggle('hidden', hasItems);
    document.getElementById('billTableWrap').classList.toggle('hidden', !hasItems);

    const tbody = document.getElementById('billTableBody');
    tbody.innerHTML = bill.itemResults
      .map(({ item, calc }, i) => {
        const title = item.name.trim() || `${calc.purity.label} Jewellery`;
        const subParts = [calc.purity.id === 'CUSTOM' ? `Custom ${calc.purity.label}` : `${calc.purity.label} (${calc.purity.hallmark})`];
        if (calc.qty > 1) subParts.push(`Qty ${calc.qty}`);
        if (item.huid) subParts.push(`HUID: ${item.huid}`);
        const diaStoneNote = [];
        if (calc.diamondTotalCt > 0) diaStoneNote.push(`${GP.formatWeight(calc.diamondTotalCt * calc.qty)} ct dia`);
        if (calc.stoneTotalGrams > 0) diaStoneNote.push(`${GP.formatWeight(calc.stoneTotalGrams * calc.qty)} g st`);
        return `
        <tr>
          <td class="tabular">${i + 1}</td>
          <td>
            <div class="bill-item-title">${escapeHtml(title)}</div>
            <div class="bill-item-sub">${escapeHtml(subParts.join(' · '))}</div>
          </td>
          <td class="num tabular">
            <div>${GP.formatWeight(calc.totalGrossWeight)} g</div>
            <div class="bill-item-sub">Net ${GP.formatWeight(calc.totalNetWeight)} g</div>
          </td>
          <td class="num tabular">${escapeHtml(money(calc.goldValue))}</td>
          <td class="num tabular">
            <div>${escapeHtml(money(calc.diamondValue + calc.stoneValue))}</div>
            ${diaStoneNote.length ? `<div class="bill-item-sub">${escapeHtml(diaStoneNote.join(', '))}</div>` : ''}
          </td>
          <td class="num tabular">${escapeHtml(money(calc.wastageValue + calc.labourValue + calc.extraCharges))}</td>
          <td class="num tabular"><strong>${escapeHtml(money(calc.tax.taxableTotal))}</strong></td>
          <td class="col-action">
            <button type="button" class="icon-btn bill-edit-btn" data-id="${escapeHtml(item.id)}" title="Edit in calculator">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 1 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
            </button>
            <button type="button" class="icon-btn bill-dup-btn" data-id="${escapeHtml(item.id)}" title="Duplicate item">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
            </button>
            <button type="button" class="icon-btn danger bill-del-btn" data-id="${escapeHtml(item.id)}" title="Remove item">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </td>
        </tr>`;
      })
      .join('');

    tbody.querySelectorAll('.bill-edit-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const found = state.billItems.find((x) => x.id === btn.dataset.id);
        if (!found) return;
        editingBillItemId = found.id;
        state.currentItem = clone(found);
        syncCalculatorFormInputs();
        const details = document.getElementById('moreOptionsDetails');
        if (details) {
          const hasExtras =
            (found.stones && found.stones.length > 0) ||
            Number(found.otherFee) > 0 ||
            (found.discountMode && found.discountMode !== 'none') ||
            found.huid ||
            Number(found.qty) > 1;
          details.open = Boolean(hasExtras);
        }
        switchTab('calculator');
      });
    });

    tbody.querySelectorAll('.bill-dup-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const found = state.billItems.find((x) => x.id === btn.dataset.id);
        if (!found) return;
        const copy = clone(found);
        copy.id = uid();
        state.billItems.push(copy);
        renderBillTab();
        renderMiniBill();
        saveState();
        showToast('Item duplicated.');
      });
    });

    tbody.querySelectorAll('.bill-del-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.billItems = state.billItems.filter((x) => x.id !== btn.dataset.id);
        if (editingBillItemId === btn.dataset.id) editingBillItemId = null;
        renderBillTab();
        renderMiniBill();
        saveState();
      });
    });

    renderOldGoldRows();
    updateBillSummary(bill);
    renderHistoryList();
  }

  function renderOldGoldRows() {
    const container = document.getElementById('oldGoldList');
    const empty = document.getElementById('oldGoldEmpty');
    empty.classList.toggle('hidden', state.oldGoldLines.length > 0);

    container.innerHTML = state.oldGoldLines
      .map(
        (line) => `
      <div class="line-row" data-og-id="${escapeHtml(line.id)}">
        <div class="old-gold-row-grid">
          <div class="mini-field og-desc-field">
            <label>Description</label>
            <input type="text" value="${escapeHtml(line.desc)}" placeholder="Old 22K Bangle" class="og-desc" />
          </div>
          <div class="mini-field">
            <label>Gross (g)</label>
            <input type="number" inputmode="decimal" step="0.001" min="0" value="${escapeHtml(line.grossWeight)}" placeholder="0.000" class="og-gross tabular" />
          </div>
          <div class="mini-field">
            <label>Stone (g)</label>
            <input type="number" inputmode="decimal" step="0.001" min="0" value="${escapeHtml(line.stoneWeight)}" placeholder="0.000" class="og-stone tabular" />
          </div>
          <button type="button" class="icon-btn danger og-del og-del-cell" title="Remove old gold line">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
          <div class="mini-field">
            <label>Purity %</label>
            <input type="number" inputmode="decimal" step="0.1" min="0" max="100" value="${escapeHtml(line.purityPct)}" class="og-purity tabular" />
          </div>
          <div class="mini-field">
            <label>Melt Loss %</label>
            <input type="number" inputmode="decimal" step="0.1" min="0" max="100" value="${escapeHtml(line.meltingLossPct)}" class="og-melt tabular" />
          </div>
          <div class="mini-field">
            <label>Custom /g (opt)</label>
            <input type="number" inputmode="decimal" step="any" min="0" value="${escapeHtml(line.customRatePerGram ?? '')}" placeholder="Auto 24K" class="og-rate tabular" />
          </div>
        </div>
        <div class="line-row-foot">
          <span class="og-meta tabular">Net 0.000 g · Fine 0.000 g</span>
          <span class="line-row-amount danger-text og-val tabular" style="color: var(--green) !important">-₹0.00</span>
        </div>
      </div>`
      )
      .join('');

    container.querySelectorAll('.line-row').forEach((el) => {
      const id = el.dataset.ogId;
      const line = state.oldGoldLines.find((l) => l.id === id);
      if (!line) return;

      const onEdit = () => {
        const bill = GP.calculateBill(state.billItems, state.oldGoldLines, state.settings);
        updateBillSummary(bill);
        renderMiniBill();
        saveState();
      };
      el.querySelector('.og-desc').addEventListener('input', (e) => {
        line.desc = e.target.value;
        saveState();
      });
      el.querySelector('.og-gross').addEventListener('input', (e) => {
        line.grossWeight = e.target.value;
        onEdit();
      });
      el.querySelector('.og-stone').addEventListener('input', (e) => {
        line.stoneWeight = e.target.value;
        onEdit();
      });
      el.querySelector('.og-purity').addEventListener('input', (e) => {
        line.purityPct = e.target.value;
        onEdit();
      });
      el.querySelector('.og-melt').addEventListener('input', (e) => {
        line.meltingLossPct = e.target.value;
        onEdit();
      });
      el.querySelector('.og-rate').addEventListener('input', (e) => {
        line.customRatePerGram = e.target.value.trim() === '' ? null : e.target.value;
        onEdit();
      });
      el.querySelector('.og-del').addEventListener('click', () => {
        state.oldGoldLines = state.oldGoldLines.filter((l) => l.id !== id);
        renderBillTab();
        renderMiniBill();
        saveState();
      });
    });
  }

  function updateBillSummary(bill) {
    bill.oldGoldResults.forEach(({ line, calc }) => {
      const el = document.querySelector(`[data-og-id="${line.id}"]`);
      if (!el) return;
      el.querySelector('.og-meta').textContent = `Net ${GP.formatWeight(calc.netWeight)} g · Fine ${GP.formatWeight(
        calc.effectiveFineWeight
      )} g (Eff. ${money(calc.effectiveRatePerNetGram, 0)}/g)`;
      el.querySelector('.og-val').textContent = `-${money(calc.value)}`;
    });

    document.getElementById('billSummaryMeta').textContent = `${bill.totalQty} pc${
      bill.totalQty === 1 ? '' : 's'
    } · ${GP.formatWeight(bill.totalNetWeight)} g net`;
    document.getElementById('billSummaryTaxBadge').textContent = getTaxSummaryLabel();

    const rows = [
      { label: 'Gold Value', val: money(bill.goldValue) },
      bill.diamondValue > 0
        ? { label: `Diamonds (${GP.formatWeight(bill.totalDiamondCt)} ct)`, val: money(bill.diamondValue) }
        : null,
      bill.stoneValue > 0 ? { label: 'Center Stone', val: money(bill.stoneValue) } : null,
      bill.labourValue > 0 ? { label: 'Labour / Making', val: money(bill.labourValue) } : null,
      bill.extraCharges > 0 ? { label: 'Other / Misc Charges', val: money(bill.extraCharges) } : null,
      bill.discountAmount > 0 ? { label: 'Total Discount', val: `-${money(bill.discountAmount)}`, cls: 'discount' } : null,
      { label: bill.tax.inclusive ? 'Base Value (Ex-Margin)' : 'Subtotal Before Margin', val: money(bill.tax.taxableTotal), cls: 'subtotal' },
      ...bill.tax.taxLines.map((tl) => ({ label: tl.label, val: money(tl.amount), cls: 'tax' })),
      bill.oldGoldTotal > 0 ? { label: 'Invoice Total (with Margin)', val: money(bill.invoiceTotal), cls: 'subtotal' } : null,
      bill.oldGoldTotal > 0 ? { label: 'Old Gold Exchange Credit', val: `-${money(bill.oldGoldTotal)}`, cls: 'discount' } : null,
    ].filter(Boolean);

    document.getElementById('billSummaryLines').innerHTML = rows
      .map(
        (r) => `
      <div class="r-line ${r.cls || ''}">
        <div class="r-line-left"><span class="r-label">${escapeHtml(r.label)}</span></div>
        <span class="r-val tabular">${escapeHtml(r.val)}</span>
      </div>`
      )
      .join('');

    document.getElementById('billSummaryRoundNote').textContent =
      bill.roundOffAmount !== 0 ? `Round-off ${bill.roundOffAmount > 0 ? '+' : ''}${money(bill.roundOffAmount)}` : '';
    document.getElementById('billSummaryNetPayable').textContent = money(bill.netPayable);
  }

  function renderHistoryList() {
    const container = document.getElementById('historyList');
    const q = (document.getElementById('historySearch').value || '').trim().toLowerCase();
    const filtered = state.history.filter((h) => {
      if (!q) return true;
      return (
        (h.estimateNo || '').toLowerCase().includes(q) ||
        (h.customer?.name || '').toLowerCase().includes(q) ||
        (h.customer?.phone || '').toLowerCase().includes(q)
      );
    });

    if (filtered.length === 0) {
      container.innerHTML = `<div class="empty-inline compact">No saved estimates yet. Click "Save to History" to keep a snapshot.</div>`;
      return;
    }

    container.innerHTML = filtered
      .map((h) => {
        const dt = new Date(h.savedAt).toLocaleString(GP.getCurrencyMeta(state.settings.currency).locale, {
          dateStyle: 'medium',
          timeStyle: 'short',
        });
        return `
        <div class="history-item">
          <div class="history-meta">
            <span class="history-title">${escapeHtml(h.estimateNo)} — ${escapeHtml(h.customer?.name || 'Walk-in Customer')}</span>
            <span class="history-sub">${escapeHtml(dt)} · ${h.billItems.length} item${h.billItems.length === 1 ? '' : 's'} · ${GP.formatWeight(h.totalNetWeight)} g net</span>
          </div>
          <div class="history-right">
            <span class="history-amount tabular">${escapeHtml(money(h.netPayable))}</span>
            <button type="button" class="btn btn-outline btn-sm hist-load-btn" data-id="${escapeHtml(h.id)}">Load</button>
            <button type="button" class="icon-btn danger hist-del-btn" data-id="${escapeHtml(h.id)}" title="Delete saved quote">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>
            </button>
          </div>
        </div>`;
      })
      .join('');

    container.querySelectorAll('.hist-load-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const found = state.history.find((h) => h.id === btn.dataset.id);
        if (!found) return;
        state.billItems = clone(found.billItems);
        state.oldGoldLines = clone(found.oldGoldLines || []);
        state.customer = clone(found.customer || { name: '', phone: '' });
        state.estimateNo = found.estimateNo;
        renderBillTab();
        renderMiniBill();
        saveState();
        showToast(`Loaded ${found.estimateNo}.`);
      });
    });

    container.querySelectorAll('.hist-del-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.history = state.history.filter((h) => h.id !== btn.dataset.id);
        renderHistoryList();
        saveState();
      });
    });
  }

  // ==================== EXPORT, COPY & PRINT ====================
  function copyText(text, successMsg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard
        .writeText(text)
        .then(() => showToast(successMsg))
        .catch(() => fallbackCopy(text, successMsg));
    } else {
      fallbackCopy(text, successMsg);
    }
  }

  function fallbackCopy(text, successMsg) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      showToast(successMsg);
    } catch (_e) {
      showToast('Copy failed — please copy manually.');
    }
    document.body.removeChild(ta);
  }

  function buildQuickQuoteText() {
    const it = state.currentItem;
    const c = GP.calculateItem(it, state.settings);
    const shop = state.settings.shop.name || 'Jewellery Estimate';
    const lines = [
      `*${shop} — Price Estimate*`,
      `${it.name.trim() || 'Jewellery Piece'} (${c.purity.label} · ${c.purity.hallmark})`,
      `Net Gold Wt: ${GP.formatWeight(c.totalNetWeight)} g @ ${money(c.goldRatePerGram)}/g = ${money(c.goldValue)}`,
    ];
    if (c.grossWeight !== c.netWeight) {
      lines.unshift(`Gross Wt: ${GP.formatWeight(c.totalGrossWeight)} g`);
    }
    if (c.diamondValue > 0) lines.push(`Diamonds (${GP.formatWeight(c.diamondTotalCt * c.qty)} ct): ${money(c.diamondValue)}`);
    if (c.stoneValue > 0) lines.push(`Stones: ${money(c.stoneValue)}`);
    if (c.labourValue > 0) {
      const labDetail = formatModeSummary(c.labourMode, c.labourInput);
      lines.push(`Labour / Making (${labDetail}): ${money(c.labourValue)}`);
    }
    if (c.extraCharges > 0) lines.push(`Other Charges: ${money(c.extraCharges)}`);
    if (c.discountAmount > 0) lines.push(`Discount: -${money(c.discountAmount)}`);
    lines.push(`Subtotal: ${money(c.tax.taxableTotal)}`);
    c.tax.taxLines.forEach((t) => lines.push(`${t.label}: ${money(t.amount)}`));
    lines.push(`*Total Estimate: ${money(c.finalTotal)}*`);
    return lines.join('\n');
  }

  function buildBillQuoteText() {
    const items = state.billItems.length > 0 ? state.billItems : [state.currentItem];
    const bill = GP.calculateBill(items, state.oldGoldLines, state.settings);
    const shop = state.settings.shop.name || 'Jewellery Estimate';
    const lines = [`*${shop}*`, `Estimate: ${state.estimateNo}`];
    if (state.customer.name) lines.push(`Customer: ${state.customer.name}`);
    lines.push('----------------');
    bill.itemResults.forEach(({ item, calc }, i) => {
      lines.push(
        `${i + 1}. ${item.name.trim() || `${calc.purity.label} Jewellery`} (${calc.purity.label}, ${GP.formatWeight(
          calc.totalNetWeight
        )}g) — ${money(calc.subtotalAfterDiscount)}`
      );
    });
    lines.push('----------------');
    lines.push(`Taxable Total: ${money(bill.tax.taxableTotal)}`);
    bill.tax.taxLines.forEach((t) => lines.push(`${t.label}: ${money(t.amount)}`));
    if (bill.oldGoldTotal > 0) {
      lines.push(`Invoice Total: ${money(bill.invoiceTotal)}`);
      lines.push(`Old Gold Credit: -${money(bill.oldGoldTotal)}`);
    }
    if (bill.roundOffAmount !== 0) {
      lines.push(`Round-off: ${bill.roundOffAmount > 0 ? '+' : ''}${money(bill.roundOffAmount)}`);
    }
    lines.push(`*Net Payable: ${money(bill.netPayable)}*`);
    return lines.join('\n');
  }

  function numberToWordsIndian(num) {
    const ones = [
      '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
      'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
      'Seventeen', 'Eighteen', 'Nineteen',
    ];
    const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

    const belowHundred = (n) => {
      if (n < 20) return ones[n];
      return tens[Math.floor(n / 10)] + (n % 10 ? ' ' + ones[n % 10] : '');
    };
    const belowThousand = (n) => {
      if (n < 100) return belowHundred(n);
      return ones[Math.floor(n / 100)] + ' Hundred' + (n % 100 ? ' ' + belowHundred(n % 100) : '');
    };

    const val = Math.abs(Number(num) || 0);
    const whole = Math.floor(val);
    const paise = Math.round((val - whole) * 100);

    const convertWhole = (n) => {
      if (n === 0) return 'Zero';
      const parts = [];
      const crore = Math.floor(n / 10000000);
      n %= 10000000;
      const lakh = Math.floor(n / 100000);
      n %= 100000;
      const thousand = Math.floor(n / 1000);
      n %= 1000;
      if (crore) parts.push(`${convertWhole(crore)} Crore`);
      if (lakh) parts.push(`${belowHundred(lakh)} Lakh`);
      if (thousand) parts.push(`${belowHundred(thousand)} Thousand`);
      if (n) parts.push(belowThousand(n));
      return parts.join(' ');
    };

    const convertIntl = (n) => {
      if (n === 0) return 'Zero';
      const parts = [];
      const billion = Math.floor(n / 1000000000);
      n %= 1000000000;
      const million = Math.floor(n / 1000000);
      n %= 1000000;
      const thousand = Math.floor(n / 1000);
      n %= 1000;
      if (billion) parts.push(`${belowThousand(billion)} Billion`);
      if (million) parts.push(`${belowThousand(million)} Million`);
      if (thousand) parts.push(`${belowThousand(thousand)} Thousand`);
      if (n) parts.push(belowThousand(n));
      return parts.join(' ');
    };

    const isINR = state.settings.currency === 'INR';
    const majorNames = {
      INR: 'Rupees',
      USD: 'Dollars',
      AED: 'Dirhams',
      GBP: 'Pounds',
      EUR: 'Euros',
      SGD: 'Dollars',
      CAD: 'Dollars',
      AUD: 'Dollars',
      SAR: 'Riyals',
      QAR: 'Riyals',
      OMR: 'Rials',
      KWD: 'Dinars',
    };
    const minorNames = {
      INR: 'Paise',
      GBP: 'Pence',
      AED: 'Fils',
      SAR: 'Halalas',
      QAR: 'Dirhams',
      OMR: 'Baisa',
      KWD: 'Fils',
    };
    const minorName = minorNames[state.settings.currency] || 'Cents';
    const words = isINR ? convertWhole(whole) : convertIntl(whole);
    const prefix = num < 0 ? 'Minus ' : '';
    const paiseStr = paise > 0 ? ` and ${belowHundred(paise)} ${minorName}` : '';
    return `${prefix}${majorNames[state.settings.currency] || ''} ${words}${paiseStr} Only`.trim();
  }

  function renderAndPrintInvoice() {
    const items = state.billItems.length > 0 ? state.billItems : [state.currentItem];
    const bill = GP.calculateBill(items, state.oldGoldLines, state.settings);
    const shop = state.settings.shop;
    const locale = GP.getCurrencyMeta(state.settings.currency).locale;
    const now = new Date();
    const todayStr = now.toLocaleDateString(locale, { dateStyle: 'medium' });
    const timeStr = now.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });

    const r24 = GP.getGoldRatePerGram(state.settings, '24K');
    const r22 = GP.getGoldRatePerGram(state.settings, '22K');
    const r18 = GP.getGoldRatePerGram(state.settings, '18K');
    const r14 = GP.getGoldRatePerGram(state.settings, '14K');

    const itemCardsHtml = bill.itemResults
      .map(({ item, calc }, idx) => {
        const desc = item.name.trim() || `${calc.purity.label} Jewellery`;
        const purityTag =
          calc.purity.id === 'CUSTOM'
            ? `Custom ${calc.purity.label}`
            : `${calc.purity.label} (${calc.purity.hallmark})`;
        const metaChips = [
          purityTag,
          calc.qty > 1 ? `Qty: ${calc.qty}` : '',
          item.huid ? `HUID: ${item.huid}` : '',
          calc.totalNetWeight > 0 ? `Net Gold: ${GP.formatWeight(calc.totalNetWeight)} g` : '',
          calc.diamondTotalCt > 0 ? `Diamonds: ${GP.formatWeight(calc.diamondTotalCt * calc.qty)} ct` : '',
        ]
          .filter(Boolean)
          .map((c) => `<span>${escapeHtml(c)}</span>`)
          .join('');

        const detailRows = [];

        // Gold row
        if (calc.goldValue > 0 || calc.totalNetWeight > 0) {
          detailRows.push(`
            <tr>
              <td><strong>Gold Value</strong> <span class="inv-muted">(${escapeHtml(purityTag)})</span></td>
              <td class="num tabular">${GP.formatWeight(calc.totalNetWeight)} g</td>
              <td class="num tabular">${escapeHtml(money(calc.goldRatePerGram))} / g</td>
              <td class="num tabular"><strong>${escapeHtml(money(calc.goldValue))}</strong></td>
            </tr>`);
        }

        // Each diamond line separately
        calc.diamonds.forEach((d) => {
          if (d.calc.weightCt <= 0 && d.calc.amount <= 0) return;
          const totalCt = GP.round3(d.calc.weightCt * calc.qty);
          const totalAmt = GP.round2(d.calc.amount * calc.qty);
          const gName = d.label || 'Diamond';
          const pcsNote = d.calc.pcs > 0 ? ` · ${d.calc.pcs * calc.qty} pcs` : '';
          detailRows.push(`
            <tr>
              <td><strong>Diamond</strong> — ${escapeHtml(gName)}<span class="inv-muted">${escapeHtml(pcsNote)}</span></td>
              <td class="num tabular">${GP.formatWeight(totalCt)} ct <span class="inv-muted">(${GP.formatWeight(GP.round3(totalCt * GP.CARAT_TO_GRAM))} g)</span></td>
              <td class="num tabular">${escapeHtml(money(d.calc.ratePerCt))} / ct</td>
              <td class="num tabular"><strong>${escapeHtml(money(totalAmt))}</strong></td>
            </tr>`);
        });

        // Each stone line separately
        calc.stones.forEach((s) => {
          if (s.calc.amount <= 0 && s.calc.weight <= 0) return;
          const totalAmt = GP.round2(s.calc.amount * calc.qty);
          const totalWt = GP.round3(s.calc.weight * calc.qty);
          const qtyCell =
            s.calc.unit === 'flat' ? `${calc.qty} pc` : `${GP.formatWeight(totalWt)} ${s.calc.unit}`;
          const rateCell =
            s.calc.unit === 'flat' ? 'Flat' : `${money(s.calc.rate)} / ${s.calc.unit}`;
          detailRows.push(`
            <tr>
              <td><strong>Center Stone</strong> — ${escapeHtml(s.name || 'Center Stone')}</td>
              <td class="num tabular">${escapeHtml(qtyCell)}</td>
              <td class="num tabular">${escapeHtml(rateCell)}</td>
              <td class="num tabular"><strong>${escapeHtml(money(totalAmt))}</strong></td>
            </tr>`);
        });

        // Labour / Making row (always clearly mentions per-gram rate!)
        if (calc.labourValue > 0) {
          let wtQty = calc.totalNetWeight > 0 ? `${GP.formatWeight(calc.totalNetWeight)} g` : `${calc.qty} pc`;
          let rateLabel = '';
          if (calc.labourMode === 'per_gram') {
            rateLabel = `${money(calc.labourInput)} / g`;
          } else if (calc.labourMode === 'percent') {
            const effPg = calc.totalNetWeight > 0 ? ` (${money(calc.labourValue / calc.totalNetWeight)}/g)` : '';
            rateLabel = `${calc.labourInput}% of Gold${effPg}`;
          } else if (calc.labourMode === 'flat') {
            const effPg = calc.totalNetWeight > 0 ? ` (${money(calc.labourValue / calc.totalNetWeight)}/g)` : '';
            rateLabel = `Flat${effPg}`;
          }
          detailRows.push(`
            <tr>
              <td><strong>Labour / Making Charges</strong></td>
              <td class="num tabular">${escapeHtml(wtQty)}</td>
              <td class="num tabular">${escapeHtml(rateLabel)}</td>
              <td class="num tabular"><strong>${escapeHtml(money(calc.labourValue))}</strong></td>
            </tr>`);
        }

        // Other Charges
        if (calc.otherFee > 0) {
          detailRows.push(`
            <tr>
              <td><strong>Other Charges</strong></td>
              <td class="num tabular">${calc.qty} pc</td>
              <td class="num tabular">${escapeHtml(money(item.otherFee))} / pc</td>
              <td class="num tabular"><strong>${escapeHtml(money(calc.otherFee))}</strong></td>
            </tr>`);
        }

        // Discount
        if (calc.discountAmount > 0) {
          const dLabel =
            calc.discountMode === 'labour_percent'
              ? `${calc.discountInput}% off Labour`
              : calc.discountMode === 'total_percent'
              ? `${calc.discountInput}% off Subtotal`
              : 'Flat Discount';
          detailRows.push(`
            <tr class="inv-discount-row">
              <td><strong>Discount</strong> <span class="inv-muted">(${escapeHtml(dLabel)})</span></td>
              <td class="num tabular">—</td>
              <td class="num tabular">—</td>
              <td class="num tabular"><strong>-${escapeHtml(money(calc.discountAmount))}</strong></td>
            </tr>`);
        }

        // Item subtotal footer
        const showItemFinal = bill.itemResults.length > 1;
        return `
        <div class="inv-item-card">
          <div class="inv-item-card-head">
            <div class="inv-item-card-title">
              <span class="inv-item-num">#${idx + 1}</span>
              <strong>${escapeHtml(desc)}</strong>
            </div>
            <div class="inv-item-chips tabular">${metaChips}</div>
          </div>
          <table class="inv-table inv-detail-table">
            <thead>
              <tr>
                <th>Particulars / Component</th>
                <th class="num">Weight / Qty</th>
                <th class="num">Rate</th>
                <th class="num">Amount</th>
              </tr>
            </thead>
            <tbody>
              ${detailRows.join('')}
            </tbody>
            <tfoot>
              <tr class="inv-item-subrow">
                <td colspan="3"><strong>${calc.tax.inclusive ? 'Item Base Value (Ex-Margin)' : 'Item Subtotal (Before Margin)'}</strong>${
                  showItemFinal && calc.tax.totalTax > 0
                    ? ` <span class="inv-muted">· Margin ${escapeHtml(money(calc.tax.totalTax))} · Item Total ${escapeHtml(money(calc.finalTotal))}</span>`
                    : ''
                }</td>
                <td class="num tabular"><strong>${escapeHtml(money(calc.tax.taxableTotal))}</strong></td>
              </tr>
            </tfoot>
          </table>
        </div>`;
      })
      .join('');

    const oldGoldHtml =
      bill.oldGoldResults.length > 0
        ? `
      <div class="inv-section-box">
        <div class="inv-section-title">Old Gold Exchange Deduction</div>
        <table class="inv-table">
          <thead>
            <tr>
              <th>Description</th>
              <th class="num">Net Wt (g)</th>
              <th class="num">Purity %</th>
              <th class="num">Melt Loss %</th>
              <th class="num">Fine Wt (g)</th>
              <th class="num">Eff. Rate/g</th>
              <th class="num">Credit</th>
            </tr>
          </thead>
          <tbody>
            ${bill.oldGoldResults
              .map(
                ({ line, calc }) => `
              <tr>
                <td>${escapeHtml(line.desc || 'Old Gold')}</td>
                <td class="num tabular">${GP.formatWeight(calc.netWeight)}</td>
                <td class="num tabular">${calc.purityPct}%</td>
                <td class="num tabular">${calc.meltingLossPct}%</td>
                <td class="num tabular">${GP.formatWeight(calc.effectiveFineWeight)}</td>
                <td class="num tabular">${escapeHtml(money(calc.effectiveRatePerNetGram))}</td>
                <td class="num tabular inv-credit"><strong>-${escapeHtml(money(calc.value))}</strong></td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>`
        : '';

    const componentLines = [
      { label: 'Total Gold Value', val: money(bill.goldValue) },
      bill.diamondValue > 0
        ? { label: `Total Diamonds (${GP.formatWeight(bill.totalDiamondCt)} ct)`, val: money(bill.diamondValue) }
        : null,
      bill.stoneValue > 0 ? { label: 'Total Center Stone', val: money(bill.stoneValue) } : null,
      bill.labourValue > 0 ? { label: 'Total Labour / Making', val: money(bill.labourValue) } : null,
      bill.extraCharges > 0 ? { label: 'Total Other Charges', val: money(bill.extraCharges) } : null,
      bill.discountAmount > 0 ? { label: 'Total Discount', val: `-${money(bill.discountAmount)}`, cls: 'inv-credit' } : null,
    ].filter(Boolean);

    const html = `
      <div class="inv-doc">
        <div class="inv-header">
          <div>
            <h1 class="inv-shop-name">${escapeHtml(shop.name || 'Valam Fine Jewellery')}</h1>
            <div class="inv-shop-sub">${escapeHtml(shop.tagline || 'Fine Gold & Diamond Jewellery')}</div>
            ${shop.address ? `<div class="inv-shop-sub">${escapeHtml(shop.address)}</div>` : ''}
            ${shop.phone || shop.gstin ? `<div class="inv-shop-sub">${shop.phone ? `Tel: ${escapeHtml(shop.phone)}` : ''}${shop.phone && shop.gstin ? ' &nbsp;|&nbsp; ' : ''}${shop.gstin ? `GSTIN: ${escapeHtml(shop.gstin)}` : ''}</div>` : ''}
          </div>
          <div class="inv-title-box">
            <div class="inv-doc-type">Detailed Price Estimate</div>
            <div class="inv-shop-sub tabular"><strong>Estimate No:</strong> ${escapeHtml(state.estimateNo)}</div>
            <div class="inv-shop-sub tabular"><strong>Date:</strong> ${escapeHtml(todayStr)} · ${escapeHtml(timeStr)}</div>
          </div>
        </div>

        <div class="inv-rate-bar tabular">
          <span><strong>Today&rsquo;s Rates:</strong></span>
          <span>24K: ${escapeHtml(money(r24 * 10, 0))}/10g (${escapeHtml(money(r24))}/g)</span>
          <span>22K: ${escapeHtml(money(r22))}/g</span>
          <span>18K: ${escapeHtml(money(r18))}/g</span>
          <span>14K: ${escapeHtml(money(r14))}/g</span>
        </div>

        <div class="inv-meta-grid">
          <div><strong>Customer:</strong> ${escapeHtml(state.customer.name || 'Walk-in Customer')}${
            state.customer.phone ? ` &nbsp;·&nbsp; ${escapeHtml(state.customer.phone)}` : ''
          }</div>
          <div class="tabular"><strong>Items:</strong> ${bill.totalQty} pc${bill.totalQty === 1 ? '' : 's'} &nbsp;|&nbsp; <strong>Total Net Gold:</strong> ${GP.formatWeight(bill.totalNetWeight)} g</div>
          <div><strong>Margin:</strong> ${escapeHtml(getTaxSummaryLabel())}</div>
        </div>

        ${itemCardsHtml}

        ${oldGoldHtml}

        <div class="inv-bottom-grid">
          <div class="inv-summary-left">
            <div class="inv-comp-box">
              <div class="inv-comp-title">Summary by Component</div>
              ${componentLines
                .map(
                  (c) => `
                <div class="inv-comp-row ${c.cls || ''}">
                  <span>${escapeHtml(c.label)}</span>
                  <span class="tabular">${escapeHtml(c.val)}</span>
                </div>`
                )
                .join('')}
            </div>
            <div class="inv-words-box">
              <span class="inv-words-label">Amount in Words</span>
              <strong class="inv-words-val">${escapeHtml(numberToWordsIndian(bill.netPayable))}</strong>
            </div>
          </div>

          <div class="inv-totals">
            <div class="inv-total-row">
              <span>${bill.tax.inclusive ? 'Base Value (Ex-Margin)' : 'Subtotal Before Margin'}</span>
              <span class="tabular">${escapeHtml(money(bill.tax.taxableTotal))}</span>
            </div>
            ${bill.tax.taxLines
              .map(
                (t) => `<div class="inv-total-row"><span>${escapeHtml(t.label)}</span><span class="tabular">${escapeHtml(money(t.amount))}</span></div>`
              )
              .join('')}
            ${bill.oldGoldTotal > 0 ? `<div class="inv-total-row inv-bold-row"><span>Invoice Total (Incl. Margin)</span><span class="tabular">${escapeHtml(money(bill.invoiceTotal))}</span></div>` : ''}
            ${bill.oldGoldTotal > 0 ? `<div class="inv-total-row inv-credit"><span>Old Gold Exchange Credit</span><span class="tabular">-${escapeHtml(money(bill.oldGoldTotal))}</span></div>` : ''}
            ${bill.roundOffAmount !== 0 ? `<div class="inv-total-row"><span>Round-off</span><span class="tabular">${bill.roundOffAmount > 0 ? '+' : ''}${escapeHtml(money(bill.roundOffAmount))}</span></div>` : ''}
            <div class="inv-total-row grand">
              <span>Net Payable</span>
              <span class="tabular">${escapeHtml(money(bill.netPayable))}</span>
            </div>
          </div>
        </div>

        <div class="inv-terms">
          <div class="inv-terms-text">
            <strong>Terms &amp; Notes:</strong><br/>
            ${escapeHtml(shop.terms || 'Prices are valid for the day of issue only. Subject to final weight & purity verification on billing.')}
          </div>
          <div class="inv-signs">
            <div class="inv-sign-box">Customer Signature</div>
            <div class="inv-sign-box">For ${escapeHtml(shop.name || 'Valam Fine Jewellery')}<br/><span style="font-weight:400;font-size:9.5px;color:#555">Authorised Signatory</span></div>
          </div>
        </div>
      </div>`;

    document.getElementById('printInvoice').innerHTML = html;
    window.print();
  }

  function exportCsv() {
    const items = state.billItems.length > 0 ? state.billItems : [state.currentItem];
    const bill = GP.calculateBill(items, state.oldGoldLines, state.settings);
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = [
      'Item',
      'Purity',
      'HUID',
      'Qty',
      'Gross Wt (g)',
      'Net Wt (g)',
      'Gold Rate/g',
      'Gold Value',
      'Diamond (ct)',
      'Diamond Value',
      'Stone Value',
      'Labour',
      'Other Charges',
      'Discount',
      'Taxable',
      'Tax',
      'Final Total',
    ];
    const rows = bill.itemResults.map(({ item, calc }) => [
      item.name || `${calc.purity.label} Jewellery`,
      calc.purity.label,
      item.huid || '',
      calc.qty,
      GP.formatWeight(calc.totalGrossWeight),
      GP.formatWeight(calc.totalNetWeight),
      calc.goldRatePerGram,
      calc.goldValue,
      GP.formatWeight(calc.diamondTotalCt * calc.qty),
      calc.diamondValue,
      calc.stoneValue,
      calc.labourValue,
      calc.extraCharges,
      calc.discountAmount,
      calc.tax.taxableTotal,
      calc.tax.totalTax,
      calc.finalTotal,
    ]);
    const csv = [header, ...rows].map((r) => r.map(esc).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${state.estimateNo || 'golddesk-estimate'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('CSV exported.');
  }

  // ==================== EVENT BINDINGS ====================
  function bindEvents() {
    // Tabs
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });
    document.getElementById('btnHeaderPrint').addEventListener('click', renderAndPrintInvoice);
    document.getElementById('quickTaxChip').addEventListener('click', () => switchTab('rates'));
    document.getElementById('btnJumpTaxSettingsTop').addEventListener('click', () => switchTab('rates'));
    document.getElementById('btnGoToBill').addEventListener('click', () => switchTab('bill'));
    document.getElementById('btnBackToCalcAdd').addEventListener('click', () => switchTab('calculator'));
    document.getElementById('btnEmptyGoCalc').addEventListener('click', () => switchTab('calculator'));

    // Gold unit toggles (both strip & settings)
    document.querySelectorAll('.unit-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.settings.rateUnit = btn.dataset.unit;
        renderRateStrip();
        if (document.getElementById('tab-rates').classList.contains('active')) {
          syncSettingsInputs();
        }
        saveState();
      });
    });

    // Quick inline Gold 24K rate edit
    document.getElementById('quickGold24k').addEventListener('input', (e) => {
      const val = GP.clampNonNeg(e.target.value);
      state.settings.gold24kPerGram = state.settings.rateUnit === '10g' ? val / 10 : val;
      renderRateStrip();
      refreshAutoRatesInMaster();
      updateCalculatorUI();
      saveState();
    });

    // Click purity pill in top strip to activate in calculator
    document.querySelectorAll('#quickPurityStrip .rate-pill').forEach((pill) => {
      pill.style.cursor = 'pointer';
      pill.title = 'Click to select this purity in calculator';
      pill.addEventListener('click', () => {
        state.currentItem.purityId = pill.dataset.purity;
        renderPuritySelector();
        updateCalculatorUI();
        saveState();
      });
    });

    // Quick labour default
    document.getElementById('quickLabourDefault').addEventListener('input', (e) => {
      const val = GP.clampNonNeg(e.target.value);
      state.settings.defaultLabour.value = val;
      const setLabEl = document.getElementById('settingDefaultLabourValue');
      if (setLabEl && document.activeElement !== setLabEl) setLabEl.value = val;
      if (!editingBillItemId) {
        state.currentItem.labourMode = state.settings.defaultLabour.mode;
        state.currentItem.labourValue = val;
        document.getElementById('inputLabourValue').value = val;
        updateChargeModeLabels();
      }
      updateCalculatorUI();
      saveState();
    });

    // Custom purity
    document.getElementById('inputCustomPurity').addEventListener('input', (e) => {
      state.currentItem.customPurityPct = e.target.value;
      updateCalculatorUI();
      saveState();
    });

    // Quick toggle between net gold weight and gross weight auto-deduct
    document.getElementById('btnToggleGrossHint').addEventListener('click', () => {
      const currentCalc = GP.calculateItem(state.currentItem, state.settings);
      state.currentItem.weightMode = 'gross';
      state.currentItem.grossWeight = currentCalc.grossWeight > 0 ? GP.formatWeight(currentCalc.grossWeight) : '';
      syncCalculatorFormInputs();
      saveState();
      document.getElementById('inputGrossWeight').focus();
    });
    document.getElementById('btnSwitchBackNet').addEventListener('click', () => {
      const currentCalc = GP.calculateItem(state.currentItem, state.settings);
      state.currentItem.weightMode = 'net';
      state.currentItem.netWeight = currentCalc.netWeight > 0 ? GP.formatWeight(currentCalc.netWeight) : '';
      syncCalculatorFormInputs();
      saveState();
      document.getElementById('inputNetWeight').focus();
    });

    // Weight mode toggle (inside More options)
    document.querySelectorAll('[data-weight-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.weightMode;
        const currentCalc = GP.calculateItem(state.currentItem, state.settings);
        state.currentItem.weightMode = mode;
        if (mode === 'net') {
          state.currentItem.netWeight = currentCalc.netWeight > 0 ? GP.formatWeight(currentCalc.netWeight) : '';
        } else {
          state.currentItem.grossWeight = currentCalc.grossWeight > 0 ? GP.formatWeight(currentCalc.grossWeight) : '';
        }
        syncCalculatorFormInputs();
        saveState();
      });
    });

    // Net weight input (switches to net mode automatically if user types here)
    document.getElementById('inputNetWeight').addEventListener('input', (e) => {
      if (state.currentItem.weightMode !== 'net') {
        state.currentItem.weightMode = 'net';
        document.querySelectorAll('[data-weight-mode]').forEach((b) =>
          b.classList.toggle('active', b.dataset.weightMode === 'net')
        );
      }
      state.currentItem.netWeight = e.target.value;
      updateCalculatorUI();
      saveState();
    });

    // Gross weight input (switches to gross auto-deduct mode automatically if user types here)
    document.getElementById('inputGrossWeight').addEventListener('input', (e) => {
      if (state.currentItem.weightMode !== 'gross') {
        state.currentItem.weightMode = 'gross';
        document.querySelectorAll('[data-weight-mode]').forEach((b) =>
          b.classList.toggle('active', b.dataset.weightMode === 'gross')
        );
      }
      state.currentItem.grossWeight = e.target.value;
      updateCalculatorUI();
      saveState();
    });

    // Item metadata
    document.getElementById('inputItemName').addEventListener('input', (e) => {
      state.currentItem.name = e.target.value;
      updateCalculatorUI();
      saveState();
    });
    document.getElementById('inputQty').addEventListener('input', (e) => {
      state.currentItem.qty = Math.max(1, Math.round(GP.toNum(e.target.value, 1)));
      updateCalculatorUI();
      saveState();
    });
    document.getElementById('inputHuid').addEventListener('input', (e) => {
      state.currentItem.huid = e.target.value.toUpperCase();
      saveState();
    });

    // Add diamond & stone lines
    document.getElementById('btnAddDiamond').addEventListener('click', () => addDiamondRow(null));
    document.getElementById('btnAddStone').addEventListener('click', () => addStoneRow(null));

    // Labour mode & value
    document.querySelectorAll('#labourModeGroup .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.currentItem.labourMode = btn.dataset.mode;
        document.querySelectorAll('#labourModeGroup .seg-btn').forEach((b) =>
          b.classList.toggle('active', b.dataset.mode === btn.dataset.mode)
        );
        updateChargeModeLabels();
        updateCalculatorUI();
        saveState();
      });
    });
    document.getElementById('inputLabourValue').addEventListener('input', (e) => {
      state.currentItem.labourValue = e.target.value;
      updateCalculatorUI();
      saveState();
    });

    // Apply board defaults button
    document.getElementById('btnApplyDefaultCharges').addEventListener('click', () => {
      state.currentItem.labourMode = state.settings.defaultLabour.mode;
      state.currentItem.labourValue = state.settings.defaultLabour.value;
      syncCalculatorFormInputs();
      saveState();
      showToast('Applied board defaults.');
    });

    // Other fee, discount
    document.getElementById('inputOtherFee').addEventListener('input', (e) => {
      state.currentItem.otherFee = e.target.value;
      updateCalculatorUI();
      saveState();
    });
    document.getElementById('inputDiscountMode').addEventListener('change', (e) => {
      state.currentItem.discountMode = e.target.value;
      document.getElementById('inputDiscountValue').disabled = e.target.value === 'none';
      if (e.target.value === 'none') {
        state.currentItem.discountValue = 0;
        document.getElementById('inputDiscountValue').value = 0;
      }
      updateCalculatorUI();
      saveState();
    });
    document.getElementById('inputDiscountValue').addEventListener('input', (e) => {
      state.currentItem.discountValue = e.target.value;
      updateCalculatorUI();
      saveState();
    });

    // Margin is always direct add-on (e.g. 1000 + 25% = 1250)
    const quickTaxIncBind = document.getElementById('quickTaxInclusive');
    if (quickTaxIncBind) {
      quickTaxIncBind.addEventListener('change', (e) => {
        state.settings.tax.inclusive = false;
        e.target.checked = false;
        renderRateStrip();
        updateCalculatorUI();
        saveState();
      });
    }

    // Action bar buttons
    document.getElementById('btnAddToBill').addEventListener('click', handleAddOrUpdateItem);
    document.getElementById('btnSidebarAddToBill').addEventListener('click', handleAddOrUpdateItem);
    document.getElementById('btnSidebarCopy').addEventListener('click', () =>
      copyText(buildQuickQuoteText(), 'Price quote copied!')
    );
    document.getElementById('btnResetItem').addEventListener('click', () => {
      editingBillItemId = null;
      state.currentItem = createBlankItem(state.settings);
      syncCalculatorFormInputs();
      saveState();
      document.getElementById('inputNetWeight').focus();
    });
    document.getElementById('btnCancelEdit').addEventListener('click', () => {
      editingBillItemId = null;
      state.currentItem = createBlankItem(state.settings);
      syncCalculatorFormInputs();
      saveState();
    });

    // ==================== RATES & TAX EVENTS ====================
    document.getElementById('settingGold24k').addEventListener('input', (e) => {
      const val = GP.clampNonNeg(e.target.value);
      state.settings.gold24kPerGram = state.settings.rateUnit === '10g' ? val / 10 : val;
      refreshAutoRatesInMaster();
      renderRateStrip();
      updateCalculatorUI();
      saveState();
    });

    const headerCurrencyEl = document.getElementById('headerCurrencySelect');
    if (headerCurrencyEl) {
      headerCurrencyEl.addEventListener('change', (e) => applyCurrencyChange(e.target.value));
    }
    document.getElementById('settingCurrency').addEventListener('change', (e) => {
      applyCurrencyChange(e.target.value);
    });

    // Currency Exchange Prices Editor Modal
    const btnEditFx = document.getElementById('btnEditCurrencyRates');
    if (btnEditFx) btnEditFx.addEventListener('click', openFxModal);
    const btnSettingsEditFx = document.getElementById('btnSettingsEditFx');
    if (btnSettingsEditFx) btnSettingsEditFx.addEventListener('click', openFxModal);
    const btnCloseFx = document.getElementById('btnCloseFx');
    if (btnCloseFx) btnCloseFx.addEventListener('click', closeFxModal);
    const btnCancelFx = document.getElementById('btnCancelFx');
    if (btnCancelFx) btnCancelFx.addEventListener('click', closeFxModal);
    const fxModal = document.getElementById('fxModal');
    if (fxModal) {
      fxModal.addEventListener('click', (e) => {
        if (e.target === fxModal) closeFxModal();
      });
    }
    const btnResetFxLive = document.getElementById('btnResetFxLive');
    if (btnResetFxLive) {
      btnResetFxLive.addEventListener('click', async () => {
        const curCode = state.settings.currency || 'INR';
        const oldInrPerCur = getInrPerUnit(curCode);
        state.settings.customFxRates = {};
        await refreshLiveFxRates();
        const newInrPerCur = getInrPerUnit(curCode);
        if (curCode !== 'INR' && oldInrPerCur > 0 && newInrPerCur > 0 && Math.abs(oldInrPerCur - newInrPerCur) > 0.0001) {
          // Keep underlying INR value identical when active rate changes
          const ratio = oldInrPerCur / newInrPerCur;
          const s = state.settings;
          s.gold24kPerGram = convertAmount(s.gold24kPerGram, ratio);
          if (s.manualPurityRates) Object.keys(s.manualPurityRates).forEach((k) => { if (s.manualPurityRates[k]) s.manualPurityRates[k] = convertAmount(s.manualPurityRates[k], ratio); });
          convertAllDiamondProfiles(s, ratio);
          convertAllStoneProfiles(s, ratio);
          if (s.defaultLabour && (s.defaultLabour.mode === 'per_gram' || s.defaultLabour.mode === 'flat')) s.defaultLabour.value = convertAmount(s.defaultLabour.value, ratio);
          convertItemMonetaryFields(state.currentItem, ratio);
          if (Array.isArray(state.billItems)) state.billItems.forEach((it) => convertItemMonetaryFields(it, ratio));
          if (Array.isArray(state.oldGoldLines)) state.oldGoldLines.forEach((og) => { if (og.customRatePerGram) og.customRatePerGram = convertAmount(og.customRatePerGram, ratio); });
        }
        renderFxModal();
        populateCurrencySelects();
        renderRateStrip();
        syncCalculatorFormInputs();
        syncSettingsInputs();
        updateCalculatorUI();
        renderBillTab();
        saveState();
        showToast('Reset to live market exchange rates.');
      });
    }
    const btnSaveFx = document.getElementById('btnSaveFx');
    if (btnSaveFx) {
      btnSaveFx.addEventListener('click', () => {
        const curCode = state.settings.currency || 'INR';
        const oldInrPerCur = getInrPerUnit(curCode);
        const nextCustom = {};
        document.querySelectorAll('#fxRatesList .fx-rate-input').forEach((inp) => {
          const code = inp.dataset.code;
          const val = parseFloat(inp.value);
          const liveInr = Number(fxRates[code]) > 0 ? 1 / Number(fxRates[code]) : 0;
          if (!Number.isFinite(val) || val <= 0) return;
          // Only mark as custom if user actually changed it from the live rate
          if (!liveInr || Math.abs(val - liveInr) > 0.005) {
            nextCustom[code] = val;
          }
        });
        state.settings.customFxRates = nextCustom;
        const newInrPerCur = getInrPerUnit(curCode);
        if (curCode !== 'INR' && oldInrPerCur > 0 && newInrPerCur > 0 && Math.abs(oldInrPerCur - newInrPerCur) > 0.0001) {
          const ratio = oldInrPerCur / newInrPerCur;
          const s = state.settings;
          s.gold24kPerGram = convertAmount(s.gold24kPerGram, ratio);
          if (s.manualPurityRates) Object.keys(s.manualPurityRates).forEach((k) => { if (s.manualPurityRates[k]) s.manualPurityRates[k] = convertAmount(s.manualPurityRates[k], ratio); });
          convertAllDiamondProfiles(s, ratio);
          convertAllStoneProfiles(s, ratio);
          if (s.defaultLabour && (s.defaultLabour.mode === 'per_gram' || s.defaultLabour.mode === 'flat')) s.defaultLabour.value = convertAmount(s.defaultLabour.value, ratio);
          convertItemMonetaryFields(state.currentItem, ratio);
          if (Array.isArray(state.billItems)) state.billItems.forEach((it) => convertItemMonetaryFields(it, ratio));
          if (Array.isArray(state.oldGoldLines)) state.oldGoldLines.forEach((og) => { if (og.customRatePerGram) og.customRatePerGram = convertAmount(og.customRatePerGram, ratio); });
        }
        populateCurrencySelects();
        renderRateStrip();
        syncCalculatorFormInputs();
        syncSettingsInputs();
        updateCalculatorUI();
        renderBillTab();
        saveState();
        closeFxModal();
        showToast('Saved custom currency prices.');
      });
    }

    const applyDirectMarginRate = (rawVal, source) => {
      const val = GP.clampNonNeg(rawVal);
      state.settings.tax.mode = 'composite';
      state.settings.tax.displayStyle = 'simple';
      state.settings.tax.inclusive = false;
      state.settings.tax.activePresetId = null;
      state.settings.tax.compositeRate = val;
      state.settings.tax.baseCompositeRate = val;
      const setEl = document.getElementById('settingCompositeTax');
      const calcEl = document.getElementById('calcMarginInput');
      if (source !== 'settings' && setEl) setEl.value = val;
      if (source !== 'calc' && calcEl) calcEl.value = val;
      renderRateStrip();
      updateCalculatorUI();
      saveState();
    };

    const settingMarginEl = document.getElementById('settingCompositeTax');
    if (settingMarginEl) {
      settingMarginEl.addEventListener('input', (e) => applyDirectMarginRate(e.target.value, 'settings'));
    }
    const calcMarginBindEl = document.getElementById('calcMarginInput');
    if (calcMarginBindEl) {
      calcMarginBindEl.addEventListener('input', (e) => applyDirectMarginRate(e.target.value, 'calc'));
    }
    const setTaxIncBind = document.getElementById('settingTaxInclusive');
    if (setTaxIncBind) {
      setTaxIncBind.addEventListener('change', (e) => {
        state.settings.tax.inclusive = false;
        e.target.checked = false;
        renderRateStrip();
        updateCalculatorUI();
        saveState();
      });
    }
    document.getElementById('settingRoundOff').addEventListener('change', (e) => {
      state.settings.roundOff = e.target.checked;
      renderMiniBill();
      saveState();
    });

    document.getElementById('btnAddDiamondGrade').addEventListener('click', () => {
      state.settings.diamondGrades.push({ id: uid(), name: 'New Grade', ratePerCt: 0 });
      getActiveDiamondProfile().grades = state.settings.diamondGrades;
      renderDiamondProfileControls();
      renderDiamondGradesTable();
      renderQuickChips();
      saveState();
    });

    // Diamond Profile switchers & modal
    ['calcDiamondProfileSelect', 'ratesDiamondProfileSelect'].forEach((id) => {
      const sel = document.getElementById(id);
      if (sel) sel.addEventListener('change', (e) => switchDiamondProfile(e.target.value));
    });
    ['btnOpenDiaProfilesCalc', 'btnOpenDiaProfilesRates'].forEach((id) => {
      const btn = document.getElementById(id);
      if (btn) btn.addEventListener('click', openDiaProfilesModal);
    });
    const btnCloseDia = document.getElementById('btnCloseDiaProfiles');
    if (btnCloseDia) btnCloseDia.addEventListener('click', closeDiaProfilesModal);
    const diaModal = document.getElementById('diaProfilesModal');
    if (diaModal) {
      diaModal.addEventListener('click', (e) => {
        if (e.target === diaModal) closeDiaProfilesModal();
      });
    }
    const createDiaForm = document.getElementById('createDiaProfileForm');
    if (createDiaForm) {
      createDiaForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const nameInput = document.getElementById('newDiaProfileName');
        const name = nameInput.value.trim();
        if (!name) return;
        const copyCurrent = document.getElementById('newDiaProfileCopyCurrent').checked;
        const active = getActiveDiamondProfile();
        const grades = copyCurrent
          ? clone(active.grades).map((g) => ({ ...g, id: uid() }))
          : [];
        const created = { id: uid(), name, grades };
        state.settings.diamondProfiles.push(created);
        nameInput.value = '';
        document.getElementById('newDiaProfileCopyCurrent').checked = false;
        switchDiamondProfile(created.id);
        showToast(copyCurrent ? `Created "${name}" (copied grades).` : `Created empty diamond profile "${name}".`);
      });
    }
    document.getElementById('btnAddStonePreset').addEventListener('click', () => {
      state.settings.stonePresets.push({ id: uid(), name: 'New Stone', unit: 'ct', defaultWeight: '', rate: 0 });
      getActiveStoneProfile().presets = state.settings.stonePresets;
      renderStoneProfileControls();
      renderStonePresetsTable();
      renderStoneRows();
      renderQuickChips();
      saveState();
    });

    // Center Stone Profile switchers & modal
    ['calcStoneProfileSelect', 'ratesStoneProfileSelect'].forEach((id) => {
      const sel = document.getElementById(id);
      if (sel) sel.addEventListener('change', (e) => switchStoneProfile(e.target.value));
    });
    ['btnOpenStoneProfilesCalc', 'btnOpenStoneProfilesRates'].forEach((id) => {
      const btn = document.getElementById(id);
      if (btn) btn.addEventListener('click', openStoneProfilesModal);
    });
    const btnCloseStone = document.getElementById('btnCloseStoneProfiles');
    if (btnCloseStone) btnCloseStone.addEventListener('click', closeStoneProfilesModal);
    const stoneModal = document.getElementById('stoneProfilesModal');
    if (stoneModal) {
      stoneModal.addEventListener('click', (e) => {
        if (e.target === stoneModal) closeStoneProfilesModal();
      });
    }
    const createStoneForm = document.getElementById('createStoneProfileForm');
    if (createStoneForm) {
      createStoneForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const nameInput = document.getElementById('newStoneProfileName');
        const name = nameInput.value.trim();
        if (!name) return;
        const copyCurrent = document.getElementById('newStoneProfileCopyCurrent').checked;
        const active = getActiveStoneProfile();
        const presets = copyCurrent ? clone(active.presets).map((p) => ({ ...p, id: uid() })) : [];
        const created = { id: uid(), name, presets };
        state.settings.centerStoneProfiles.push(created);
        nameInput.value = '';
        document.getElementById('newStoneProfileCopyCurrent').checked = false;
        switchStoneProfile(created.id);
        showToast(copyCurrent ? `Created "${name}" (copied stones).` : `Created empty center stone profile "${name}".`);
      });
    }

    document.getElementById('settingDefaultLabourMode').addEventListener('change', (e) => {
      state.settings.defaultLabour.mode = e.target.value;
      if (!editingBillItemId) {
        state.currentItem.labourMode = e.target.value;
        state.currentItem.labourValue = state.settings.defaultLabour.value;
        syncCalculatorFormInputs();
      }
      renderRateStrip();
      updateCalculatorUI();
      saveState();
    });
    document.getElementById('settingDefaultLabourValue').addEventListener('input', (e) => {
      const val = GP.clampNonNeg(e.target.value);
      state.settings.defaultLabour.value = val;
      if (!editingBillItemId) {
        state.currentItem.labourMode = state.settings.defaultLabour.mode;
        state.currentItem.labourValue = val;
        const inp = document.getElementById('inputLabourValue');
        if (inp) inp.value = val;
        updateChargeModeLabels();
      }
      renderRateStrip();
      updateCalculatorUI();
      saveState();
    });

    document.getElementById('btnResetSettings').addEventListener('click', () => {
      if (!confirm('Reset all rates, tax rules, and defaults back to factory defaults?')) return;
      state.settings = GP.createDefaultSettings();
      updateCurrencySymbols();
      syncSettingsInputs();
      renderRateStrip();
      renderQuickChips();
      updateChargeModeLabels();
      updateCalculatorUI();
      saveState();
      showToast('Defaults restored.');
    });

    // ==================== BILL & HISTORY EVENTS ====================
    document.getElementById('billEstimateNo').addEventListener('input', (e) => {
      state.estimateNo = e.target.value;
      saveState();
    });
    document.getElementById('billCustomerName').addEventListener('input', (e) => {
      state.customer.name = e.target.value;
      saveState();
    });
    document.getElementById('billCustomerPhone').addEventListener('input', (e) => {
      state.customer.phone = e.target.value;
      saveState();
    });
    document.getElementById('btnAddOldGold').addEventListener('click', () => {
      state.oldGoldLines.push({
        id: uid(),
        desc: 'Old 22K Gold',
        grossWeight: '',
        stoneWeight: '',
        purityPct: 91.6,
        meltingLossPct: 1.5,
        customRatePerGram: null,
      });
      renderBillTab();
      saveState();
    });
    document.getElementById('btnClearBill').addEventListener('click', () => {
      if (state.billItems.length === 0 && state.oldGoldLines.length === 0) return;
      if (!confirm('Clear all items and old gold exchange from the current bill?')) return;
      state.billItems = [];
      state.oldGoldLines = [];
      editingBillItemId = null;
      state.estimateSeq += 1;
      state.estimateNo = generateEstimateNo(state.settings, state.estimateSeq);
      renderBillTab();
      renderMiniBill();
      saveState();
      showToast('Bill cleared.');
    });
    document.getElementById('btnPrintBill').addEventListener('click', renderAndPrintInvoice);
    document.getElementById('btnCopyBillQuote').addEventListener('click', () =>
      copyText(buildBillQuoteText(), 'Bill summary copied for WhatsApp!')
    );
    document.getElementById('btnExportCsv').addEventListener('click', exportCsv);
    document.getElementById('btnSaveQuote').addEventListener('click', () => {
      if (state.billItems.length === 0) {
        showToast('Add at least one item to the bill before saving.');
        return;
      }
      const bill = GP.calculateBill(state.billItems, state.oldGoldLines, state.settings);
      const entry = {
        id: uid(),
        estimateNo: state.estimateNo,
        customer: clone(state.customer),
        billItems: clone(state.billItems),
        oldGoldLines: clone(state.oldGoldLines),
        totalNetWeight: bill.totalNetWeight,
        netPayable: bill.netPayable,
        savedAt: new Date().toISOString(),
      };
      state.history.unshift(entry);
      state.estimateSeq += 1;
      state.estimateNo = generateEstimateNo(state.settings, state.estimateSeq);
      document.getElementById('billEstimateNo').value = state.estimateNo;
      renderHistoryList();
      saveState();
      showToast(`Saved ${entry.estimateNo} to history.`);
    });
    document.getElementById('historySearch').addEventListener('input', renderHistoryList);

    // Profiles events
    document.getElementById('headerProfileSelect').addEventListener('change', (e) => {
      switchProfile(e.target.value);
    });
    document.getElementById('btnOpenProfiles').addEventListener('click', openProfilesModal);
    document.getElementById('btnRatesManageProfiles').addEventListener('click', openProfilesModal);
    document.getElementById('btnCloseProfiles').addEventListener('click', closeProfilesModal);
    document.getElementById('profilesModal').addEventListener('click', (e) => {
      if (e.target.id === 'profilesModal') closeProfilesModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeProfilesModal();
        return;
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey && /^[1-9]$/.test(e.key)) {
        const idx = Number(e.key) - 1;
        if (idx < state.profiles.length) {
          e.preventDefault();
          switchProfile(state.profiles[idx].id);
        }
      }
    });
    document.getElementById('createProfileForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const inp = document.getElementById('newProfileName');
      const copyCurrent = document.getElementById('newProfileCopyCurrent').checked;
      createProfile(inp.value, copyCurrent);
      inp.value = '';
    });

    // PC File Storage controls
    const openDataFolder = () => {
      if (!pcStorageConnected) {
        showToast('Run "Valam Fine Jewellery.bat" to use PC folder storage.');
        return;
      }
      fetch('/api/open-data-folder', { method: 'POST' })
        .then(() => showToast('Opened data folder in File Explorer.'))
        .catch(() => showToast('Could not open data folder.'));
    };
    document.getElementById('savedIndicator').addEventListener('click', () => {
      if (pcStorageConnected) openDataFolder();
    });
    document.getElementById('btnOpenDataFolder').addEventListener('click', openDataFolder);
    document.getElementById('btnDownloadBackup').addEventListener('click', () => {
      const stamp = new Date().toISOString().slice(0, 10);
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `valam-backup-${stamp}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('Backup file downloaded.');
    });
    document.getElementById('inputRestoreBackup').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result));
          if (!parsed || (!parsed.profiles && !parsed.settings)) {
            throw new Error('Invalid backup');
          }
          state = hydrateState(parsed, GP.createDefaultSettings());
          updateCurrencySymbols();
          renderProfileControls();
          renderRateStrip();
          renderQuickChips();
          updateChargeModeLabels();
          syncCalculatorFormInputs();
          syncSettingsInputs();
          renderBillTab();
          renderProfilesList();
          saveState();
          pushStateToPc(true);
          showToast(pcStorageConnected ? 'Backup restored & saved to PC.' : 'Backup restored & saved in browser.');
        } catch (_err) {
          showToast('Invalid backup JSON file.');
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    window.addEventListener('pagehide', flushPendingSaveBeacon);
    window.addEventListener('beforeunload', flushPendingSaveBeacon);
  }

  // ==================== INIT ====================
  function init() {
    updateCurrencySymbols();
    renderProfileControls();
    renderRateStrip();
    renderQuickChips();
    syncCalculatorFormInputs();
    syncSettingsInputs();
    bindEvents();
    connectPcStorage();
    refreshLiveFxRates();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
