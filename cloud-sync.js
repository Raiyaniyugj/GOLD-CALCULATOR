(function () {
  'use strict';

  const CONFIG = window.VALAM_FIREBASE_CONFIG;
  const CLIENT_ID_KEY = 'valam_client_id_v1';
  const SAVE_DEBOUNCE_MS = 750;
  const MAX_PAYLOAD_BYTES = 900 * 1024; // Safe margin under Firestore 1 MiB doc limit

  function getClientId() {
    try {
      let id = localStorage.getItem(CLIENT_ID_KEY);
      if (!id) {
        id = 'dev_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 9);
        localStorage.setItem(CLIENT_ID_KEY, id);
      }
      return id;
    } catch (_e) {
      return 'dev_' + Math.random().toString(36).slice(2, 10);
    }
  }

  const CLIENT_ID = getClientId();
  let auth = null;
  let db = null;
  let currentUser = null;
  let unsubscribeDoc = null;
  let pushTimer = null;
  let pendingState = null;
  let isApplyingRemote = false;
  let isReady = false;
  let syncMode = 'signed_out'; // 'signed_out' | 'connecting' | 'synced' | 'syncing' | 'offline' | 'error'
  let emailMode = 'signin'; // 'signin' | 'signup'
  let initialized = false;
  let lastSyncedAt = null;

  function $(id) {
    return document.getElementById(id);
  }

  function showToast(msg) {
    if (window.ValamApp && typeof window.ValamApp.showToast === 'function') {
      window.ValamApp.showToast(msg);
    }
  }

  function setSavedIndicator(text, title, variant) {
    const ind = $('savedIndicator');
    if (!ind) return;
    const txt = ind.querySelector('.saved-text');
    if (txt && text) txt.textContent = text;
    if (title) ind.title = title;
    ind.classList.remove('is-cloud', 'is-syncing', 'is-cloud-error');
    if (variant) ind.classList.add(variant);
  }

  function formatTimeShort(ts) {
    if (!ts) return '';
    try {
      const d = ts instanceof Date ? ts : new Date(ts);
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch (_e) {
      return '';
    }
  }

  function updateCloudUI() {
    const btn = $('btnCloudAuth');
    const signedOutView = $('authSignedOutView');
    const signedInView = $('authSignedInView');
    const accountEmail = $('cloudAccountEmail');
    const accountName = $('cloudAccountName');
    const accountAvatar = $('cloudAccountAvatar');
    const statusPill = $('cloudSyncStatus');
    const modalSub = $('authModalSub');

    if (currentUser) {
      const label = currentUser.displayName || currentUser.email || 'Account';
      const initial = (label.trim()[0] || 'U').toUpperCase();

      if (btn) {
        btn.classList.add('is-signed-in');
        btn.title = `Signed in as ${currentUser.email || label} — click to manage sync`;
        btn.innerHTML = `<span class="cloud-avatar-xs">${escapeHtml(initial)}</span><span class="cloud-btn-label">${escapeHtml(currentUser.displayName ? currentUser.displayName.split(' ')[0] : 'Account')}</span>`;
      }
      if (signedOutView) signedOutView.classList.add('hidden');
      if (signedInView) signedInView.classList.remove('hidden');
      if (accountEmail) accountEmail.textContent = currentUser.email || '';
      if (accountName) accountName.textContent = currentUser.displayName || 'Synced Account';
      if (accountAvatar) accountAvatar.textContent = initial;
      if (modalSub) modalSub.textContent = 'Your rates, profiles, bills & history stay synced across all devices.';

      const timeStr = lastSyncedAt ? ` · ${formatTimeShort(lastSyncedAt)}` : '';
      let statusLabel = 'Cloud synced' + timeStr;
      let statusClass = 'cloud-status-synced';
      let indText = 'Cloud synced';
      let indTitle = `Synced to ${currentUser.email || 'your account'}${timeStr}`;
      let indVariant = 'is-cloud';

      if (syncMode === 'connecting' || syncMode === 'syncing') {
        statusLabel = syncMode === 'connecting' ? 'Connecting to cloud…' : 'Syncing changes…';
        statusClass = 'cloud-status-syncing';
        indText = 'Syncing…';
        indTitle = 'Saving your changes to the cloud';
        indVariant = 'is-syncing';
      } else if (syncMode === 'offline') {
        statusLabel = 'Offline — will sync when online';
        statusClass = 'cloud-status-offline';
        indText = 'Offline (saved)';
        indTitle = 'Saved locally. Will sync to your cloud account when back online.';
        indVariant = 'is-cloud-error';
      } else if (syncMode === 'error') {
        statusLabel = 'Sync error — check connection';
        statusClass = 'cloud-status-error';
        indText = 'Sync error';
        indTitle = 'Could not sync to cloud. Saved locally in browser.';
        indVariant = 'is-cloud-error';
      }

      if (statusPill) {
        statusPill.textContent = statusLabel;
        statusPill.className = `cloud-status-pill ${statusClass}`;
      }
      setSavedIndicator(indText, indTitle, indVariant);
    } else {
      if (btn) {
        btn.classList.remove('is-signed-in');
        btn.title = 'Sign in to sync your rates, profiles & bills across devices';
        btn.innerHTML =
          '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z"/></svg><span class="cloud-btn-label">Sign in</span>';
      }
      if (signedOutView) signedOutView.classList.remove('hidden');
      if (signedInView) signedInView.classList.add('hidden');
      if (modalSub) modalSub.textContent = 'Sign in to keep the same rates, profiles, bills & history on every device.';

      if (window.ValamApp && typeof window.ValamApp.refreshStorageIndicator === 'function') {
        const ind = $('savedIndicator');
        if (ind) ind.classList.remove('is-cloud', 'is-syncing', 'is-cloud-error');
        window.ValamApp.refreshStorageIndicator();
      }
    }
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function setAuthMessage(msg, type) {
    const el = $('authMessage');
    if (!el) return;
    if (!msg) {
      el.textContent = '';
      el.className = 'auth-message hidden';
      return;
    }
    el.textContent = msg;
    el.className = `auth-message ${type === 'success' ? 'is-success' : 'is-error'}`;
  }

  function mapAuthError(err) {
    const code = (err && err.code) || '';
    switch (code) {
      case 'auth/invalid-email':
        return 'Please enter a valid email address.';
      case 'auth/user-not-found':
      case 'auth/wrong-password':
      case 'auth/invalid-credential':
        return 'Incorrect email or password.';
      case 'auth/email-already-in-use':
        return 'This email already has an account. Try signing in instead.';
      case 'auth/weak-password':
        return 'Password must be at least 6 characters.';
      case 'auth/too-many-requests':
        return 'Too many attempts. Please wait a moment and try again.';
      case 'auth/popup-closed-by-user':
        return 'Sign-in popup was closed before finishing.';
      case 'auth/popup-blocked':
        return 'Popup was blocked — redirecting to Google Sign-In...';
      case 'auth/network-request-failed':
        return 'Network error. Please check your internet connection.';
      case 'auth/unauthorized-domain':
        return `This domain (${location.hostname}) needs to be added to Firebase Authorized Domains.`;
      case 'auth/operation-not-allowed':
        return 'This sign-in method is not enabled yet in Firebase Console.';
      default:
        return (err && err.message) || 'Authentication failed. Please try again.';
    }
  }

  function getUserDocRef(uid) {
    return db.collection('users').doc(uid).collection('appData').doc('state');
  }

  function serializeState(stateObj) {
    const payload = JSON.stringify(stateObj);
    if (payload.length > MAX_PAYLOAD_BYTES) {
      // Trim oldest history records only if payload gets huge (>900 KB)
      const trimmed = JSON.parse(payload);
      while (Array.isArray(trimmed.history) && trimmed.history.length > 0 && JSON.stringify(trimmed).length > MAX_PAYLOAD_BYTES) {
        trimmed.history.pop();
      }
      return JSON.stringify(trimmed);
    }
    return payload;
  }

  async function pushStateNow(stateObj) {
    if (!currentUser || !db || isApplyingRemote) return false;
    const payload = serializeState(stateObj || (window.ValamApp && window.ValamApp.getState()));
    if (!payload) return false;

    if (!navigator.onLine) {
      pendingState = stateObj || (window.ValamApp && window.ValamApp.getState());
      syncMode = 'offline';
      updateCloudUI();
      return false;
    }

    pendingState = null;
    syncMode = 'syncing';
    updateCloudUI();

    try {
      await getUserDocRef(currentUser.uid).set({
        payload,
        clientId: CLIENT_ID,
        clientUpdatedAt: Date.now(),
        schemaVersion: 1,
        updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
      });
      lastSyncedAt = new Date();
      syncMode = 'synced';
      updateCloudUI();
      return true;
    } catch (err) {
      syncMode = navigator.onLine ? 'error' : 'offline';
      updateCloudUI();
      console.warn('Cloud push failed:', err);
      return false;
    }
  }

  function schedulePush(stateObj) {
    if (!currentUser || !isReady || isApplyingRemote) return;
    pendingState = stateObj;
    syncMode = navigator.onLine ? 'syncing' : 'offline';
    updateCloudUI();
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => {
      if (pendingState) pushStateNow(pendingState);
    }, SAVE_DEBOUNCE_MS);
  }

  function detachListener() {
    if (unsubscribeDoc) {
      unsubscribeDoc();
      unsubscribeDoc = null;
    }
    clearTimeout(pushTimer);
    pushTimer = null;
    pendingState = null;
    isReady = false;
  }

  function applyRemoteDoc(data, isInitial) {
    if (!data || typeof data.payload !== 'string') return;
    if (!isInitial && data.clientId === CLIENT_ID) return;
    let parsed;
    try {
      parsed = JSON.parse(data.payload);
    } catch (_e) {
      return;
    }
    if (!parsed || typeof parsed !== 'object') return;
    if (!window.ValamApp || typeof window.ValamApp.applyCloudState !== 'function') return;

    isApplyingRemote = true;
    try {
      window.ValamApp.applyCloudState(parsed);
    } finally {
      isApplyingRemote = false;
    }
    lastSyncedAt = data.updatedAt && typeof data.updatedAt.toDate === 'function'
      ? data.updatedAt.toDate()
      : new Date(data.clientUpdatedAt || Date.now());
    syncMode = 'synced';
    updateCloudUI();
    if (isInitial) {
      showToast('Synced from your cloud account.');
    } else {
      showToast('Updated from another device.');
    }
  }

  async function startUserSync(user) {
    detachListener();
    currentUser = user;
    syncMode = 'connecting';
    updateCloudUI();

    const docRef = getUserDocRef(user.uid);
    try {
      const snap = await docRef.get();
      if (!currentUser || currentUser.uid !== user.uid) return;

      if (snap.exists && snap.data() && snap.data().payload) {
        applyRemoteDoc(snap.data(), true);
      } else {
        // First time this account signs in: seed cloud with current local state
        const localState = window.ValamApp && window.ValamApp.getState ? window.ValamApp.getState() : null;
        if (localState) {
          await pushStateNow(localState);
          showToast('Local data backed up to your cloud account.');
        } else {
          lastSyncedAt = new Date();
          syncMode = 'synced';
          updateCloudUI();
        }
      }

      isReady = true;
      unsubscribeDoc = docRef.onSnapshot(
        (liveSnap) => {
          if (!liveSnap.exists || liveSnap.metadata.hasPendingWrites) return;
          applyRemoteDoc(liveSnap.data(), false);
        },
        (err) => {
          console.warn('Cloud listener error:', err);
          syncMode = navigator.onLine ? 'error' : 'offline';
          updateCloudUI();
        }
      );
    } catch (err) {
      console.warn('Cloud initial sync failed:', err);
      syncMode = navigator.onLine ? 'error' : 'offline';
      updateCloudUI();
      setAuthMessage('Signed in, but could not load cloud data yet. Check connection and tap Sync Now.', 'error');
    }
  }

  function openAuthModal() {
    const modal = $('authModal');
    if (!modal) return;
    setAuthMessage('');
    updateCloudUI();
    modal.classList.remove('hidden');
  }

  function closeAuthModal() {
    const modal = $('authModal');
    if (modal) modal.classList.add('hidden');
  }

  function setEmailAuthMode(mode) {
    emailMode = mode === 'signup' ? 'signup' : 'signin';
    const tabSignIn = $('tabAuthSignIn');
    const tabSignUp = $('tabAuthSignUp');
    const submitBtn = $('btnEmailAuthSubmit');
    const forgotBtn = $('btnForgotPassword');
    const passInput = $('authPassword');
    if (tabSignIn) tabSignIn.classList.toggle('active', emailMode === 'signin');
    if (tabSignUp) tabSignUp.classList.toggle('active', emailMode === 'signup');
    if (submitBtn) submitBtn.textContent = emailMode === 'signup' ? 'Create Account' : 'Sign In';
    if (forgotBtn) forgotBtn.classList.toggle('hidden', emailMode === 'signup');
    if (passInput) passInput.setAttribute('autocomplete', emailMode === 'signup' ? 'new-password' : 'current-password');
    setAuthMessage('');
  }

  function bindUi() {
    const openBtn = $('btnCloudAuth');
    if (openBtn) openBtn.addEventListener('click', openAuthModal);

    const closeBtn = $('btnCloseAuth');
    if (closeBtn) closeBtn.addEventListener('click', closeAuthModal);

    const modal = $('authModal');
    if (modal) {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) closeAuthModal();
      });
    }

    const tabIn = $('tabAuthSignIn');
    const tabUp = $('tabAuthSignUp');
    if (tabIn) tabIn.addEventListener('click', () => setEmailAuthMode('signin'));
    if (tabUp) tabUp.addEventListener('click', () => setEmailAuthMode('signup'));

    const googleBtn = $('btnGoogleSignIn');
    if (googleBtn) {
      googleBtn.addEventListener('click', async () => {
        if (!auth) {
          setAuthMessage('Cloud service is still loading or unavailable offline.', 'error');
          return;
        }
        setAuthMessage('');
        googleBtn.disabled = true;
        try {
          const provider = new firebase.auth.GoogleAuthProvider();
          provider.setCustomParameters({ prompt: 'select_account' });
          await auth.signInWithPopup(provider);
          closeAuthModal();
        } catch (err) {
          if (err && err.code === 'auth/popup-blocked') {
            setAuthMessage(mapAuthError(err), 'success');
            try {
              const provider = new firebase.auth.GoogleAuthProvider();
              await auth.signInWithRedirect(provider);
            } catch (redirErr) {
              setAuthMessage(mapAuthError(redirErr), 'error');
            }
          } else {
            setAuthMessage(mapAuthError(err), 'error');
          }
        } finally {
          googleBtn.disabled = false;
        }
      });
    }

    const form = $('emailAuthForm');
    if (form) {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!auth) {
          setAuthMessage('Cloud service is still loading or unavailable offline.', 'error');
          return;
        }
        const email = ($('authEmail').value || '').trim();
        const password = $('authPassword').value || '';
        const submitBtn = $('btnEmailAuthSubmit');
        setAuthMessage('');
        submitBtn.disabled = true;
        try {
          if (emailMode === 'signup') {
            await auth.createUserWithEmailAndPassword(email, password);
          } else {
            await auth.signInWithEmailAndPassword(email, password);
          }
          $('authPassword').value = '';
          closeAuthModal();
        } catch (err) {
          setAuthMessage(mapAuthError(err), 'error');
        } finally {
          submitBtn.disabled = false;
        }
      });
    }

    const forgotBtn = $('btnForgotPassword');
    if (forgotBtn) {
      forgotBtn.addEventListener('click', async () => {
        if (!auth) return;
        const email = ($('authEmail').value || '').trim();
        if (!email) {
          setAuthMessage('Enter your email above first, then click Forgot password.', 'error');
          $('authEmail').focus();
          return;
        }
        try {
          await auth.sendPasswordResetEmail(email);
          setAuthMessage('Password reset link sent to your email.', 'success');
        } catch (err) {
          setAuthMessage(mapAuthError(err), 'error');
        }
      });
    }

    const syncNowBtn = $('btnCloudSyncNow');
    if (syncNowBtn) {
      syncNowBtn.addEventListener('click', async () => {
        if (!currentUser || !db) return;
        syncNowBtn.disabled = true;
        setAuthMessage('');
        try {
          if (pendingState) {
            const ok = await pushStateNow(pendingState);
            if (ok) showToast('Changes synced to cloud.');
          } else {
            const snap = await getUserDocRef(currentUser.uid).get();
            if (snap.exists && snap.data() && snap.data().payload) {
              applyRemoteDoc(snap.data(), true);
            } else {
              await pushStateNow();
              showToast('Local data pushed to cloud.');
            }
          }
        } catch (err) {
          setAuthMessage(mapAuthError(err), 'error');
        } finally {
          syncNowBtn.disabled = false;
        }
      });
    }

    const signOutBtn = $('btnCloudSignOut');
    if (signOutBtn) {
      signOutBtn.addEventListener('click', async () => {
        if (!auth) return;
        try {
          if (pendingState) await pushStateNow(pendingState);
        } catch (_e) {
          // Proceed with sign out
        }
        detachListener();
        currentUser = null;
        await auth.signOut();
        syncMode = 'signed_out';
        updateCloudUI();
        closeAuthModal();
        showToast('Signed out. Data remains saved locally on this device.');
      });
    }

    window.addEventListener('online', () => {
      if (currentUser && pendingState) {
        pushStateNow(pendingState);
      } else if (currentUser) {
        syncMode = 'synced';
        updateCloudUI();
      }
    });

    window.addEventListener('offline', () => {
      if (currentUser) {
        syncMode = 'offline';
        updateCloudUI();
      }
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden' && currentUser && pendingState) {
        pushStateNow(pendingState);
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && modal && !modal.classList.contains('hidden')) {
        closeAuthModal();
      }
    });
  }

  function initFirebase() {
    if (initialized) return;
    initialized = true;
    bindUi();

    if (!CONFIG || !CONFIG.apiKey || !window.firebase || !window.firebase.auth || !window.firebase.firestore) {
      updateCloudUI();
      return;
    }

    try {
      if (!firebase.apps.length) {
        firebase.initializeApp(CONFIG);
      }
      auth = firebase.auth();
      db = firebase.firestore();

      auth.onAuthStateChanged((user) => {
        if (user) {
          startUserSync(user);
        } else {
          detachListener();
          currentUser = null;
          lastSyncedAt = null;
          syncMode = 'signed_out';
          updateCloudUI();
        }
      });
    } catch (err) {
      console.warn('Firebase init error:', err);
      updateCloudUI();
    }
  }

  window.ValamCloud = {
    schedulePush,
    pushNow: () => pushStateNow(pendingState || (window.ValamApp && window.ValamApp.getState())),
    isSignedIn: () => Boolean(currentUser),
    getUser: () => currentUser,
    openModal: openAuthModal,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initFirebase);
  } else {
    initFirebase();
  }
})();
