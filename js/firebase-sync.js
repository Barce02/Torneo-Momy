// Torneo Momy - Sincronizzazione Firebase Realtime Database & Auth (v1.5.0)
(function (global) {
  const App = global.App;
  if (!App) return;

  Object.assign(App.prototype, {
    encodeEmailKey(email) {
      return (email || "").toLowerCase().trim().replace(/[.#$\[\]/]/g, "_");
    },

    updateSyncStatus(status, text) {
      const dot = document.getElementById("cloud-sync-dot");
      const label = document.getElementById("cloud-sync-text");
      const badge = document.getElementById("cloud-sync-badge");
      if (badge) {
        badge.classList.add("hidden");
        badge.style.display = "none";
      }
      if (!dot || !label) return;

      label.textContent = text;
      dot.className = "w-2.5 h-2.5 rounded-full";

      if (status === "online") {
        dot.className = "w-2.5 h-2.5 rounded-full bg-emerald-400 shadow-sm shadow-emerald-400/50";
      } else if (status === "connecting" || status === "syncing") {
        dot.className = "w-2.5 h-2.5 rounded-full bg-amber-400 animate-pulse";
      } else if (status === "error") {
        dot.className = "w-2.5 h-2.5 rounded-full bg-rose-500";
      }
    },

    getSecondaryAuth() {
      if (typeof firebase === "undefined" || !firebase.auth) return null;
      try {
        let secondaryApp = firebase.apps.find(a => a.name === "TorneoMomySecondaryAuth");
        if (!secondaryApp) {
          secondaryApp = firebase.initializeApp(FIREBASE_CONFIG, "TorneoMomySecondaryAuth");
        }
        return secondaryApp.auth();
      } catch (e) {
        console.warn("[Auth] Impossibile inizializzare secondary auth:", e);
        return null;
      }
    },

    async createFirebaseAuthUserAsAdmin(email, password) {
      const secAuth = this.getSecondaryAuth();
      if (!secAuth) {
        throw new Error("Firebase Auth non disponibile");
      }
      const cred = await secAuth.createUserWithEmailAndPassword(email, password);
      const uid = cred && cred.user ? cred.user.uid : null;
      try {
        await secAuth.signOut();
      } catch (e) {}
      return uid;
    },

    sanitizeCategoryGroupsForRemote(categoryGroups) {
      if (!categoryGroups || typeof categoryGroups !== "object") return categoryGroups;
      const clean = {};
      Object.keys(categoryGroups).forEach(cat => {
        const grp = categoryGroups[cat];
        if (!grp || typeof grp !== "object") return;
        const single = grp.single || grp.sinner || grp.alcaraz || {
          id: "single",
          name: `Girone Unico (${cat})`,
          playerIds: [],
          matches: []
        };
        clean[cat] = { single };
      });
      return clean;
    },

    sanitizeStateForRemote(state) {
      if (!state || typeof state !== "object") return state;
      const copy = { ...state };
      if (copy.categoryGroups) {
        copy.categoryGroups = this.sanitizeCategoryGroupsForRemote(copy.categoryGroups);
      }
      return copy;
    },

    sanitizeAccountForRemote(account) {
      if (!account || typeof account !== "object") return account;
      const clean = { ...account };
      if (clean.migratedToAuth) {
        delete clean.password;
      }
      return clean;
    },

    getStateValueAtPath(stateObj, path) {
      if (!stateObj || !path) return undefined;
      const parts = String(path).split("/").filter(Boolean);
      let cur = stateObj;
      for (let i = 0; i < parts.length; i++) {
        if (cur === null || cur === undefined || typeof cur !== "object") return undefined;
        cur = cur[parts[i]];
      }
      return cur;
    },

    buildStatePatch(paths) {
      const cleanState = this.sanitizeStateForRemote(this.state);
      const patch = {};
      (paths || []).forEach(rawPath => {
        const cleanPath = String(rawPath || "").replace(/^\/+|\/+$/g, "");
        if (!cleanPath) return;
        const val = this.getStateValueAtPath(cleanState, cleanPath);
        patch[cleanPath] = val === undefined ? null : val;
      });
      return patch;
    },

    async ensureFirebaseLocalPersistence() {
      if (this.auth && typeof firebase !== "undefined" && firebase.auth && firebase.auth.Auth && firebase.auth.Auth.Persistence) {
        try {
          await this.auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL);
        } catch (e) {}
      }
    },

    hasPasswordAuthSession() {
      return !!(this.auth && this.auth.currentUser && !this.auth.currentUser.isAnonymous);
    },

    async fetchSingleAccountFromFirebase(email) {
      const cleanEmail = (email || "").toLowerCase().trim();
      const key = this.encodeEmailKey(cleanEmail);
      if (!key) return null;

      try {
        if (this.db && this.auth && this.auth.currentUser) {
          try {
            const snap = await this.db.ref(`torneo_momy/accounts/${key}`).once("value");
            if (snap && snap.exists()) return snap.val();
          } catch (sdkErr) {
            console.warn("[FetchAccount] SDK once fallito, uso REST:", sdkErr);
          }
        }

        const token = await this.ensureFirebaseAuthToken();
        const authParam = token ? `?auth=${token}` : "";
        const res = await fetch(`${FIREBASE_CONFIG.databaseURL}/torneo_momy/accounts/${key}.json${authParam}`, {
          cache: "no-store"
        });
        if (res.ok) {
          const data = await res.json();
          if (data && typeof data === "object") return data;
        }
      } catch (e) {
        console.warn("fetchSingleAccountFromFirebase exception:", e);
      }
      return null;
    },

    async pushSingleAccountToFirebase(email, account) {
      if (this.isRemoteUpdate || !email || !account) return;
      try {
        const key = this.encodeEmailKey(email);
        if (!key) return;

        const cleanAccount = this.sanitizeAccountForRemote(account);
        const token = await this.ensureFirebaseAuthToken();

        if (this.db && this.auth && this.auth.currentUser) {
          try {
            await this.db.ref(`torneo_momy/accounts/${key}`).set(cleanAccount);
            return;
          } catch (sdkErr) {
            console.warn("[Push] SDK set account fallito, uso REST:", sdkErr);
          }
        }

        const authParam = token ? `?auth=${token}` : "";
        await fetch(`${FIREBASE_CONFIG.databaseURL}/torneo_momy/accounts/${key}.json${authParam}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(cleanAccount)
        });
      } catch (e) {
        console.warn("pushSingleAccountToFirebase exception:", e);
      }
    },

    pushAccountsToFirebase(accounts) {
      if (!this.db || this.isRemoteUpdate || !this.isRealAdmin || !this.initialAccountsLoaded) return;
      if (!this.hasPasswordAuthSession()) return;
      try {
        const sanitized = {};
        Object.entries(accounts || {}).forEach(([email, acc]) => {
          if (acc && acc.email) {
            const key = this.encodeEmailKey(email);
            sanitized[key] = this.sanitizeAccountForRemote(acc);
          }
        });
        if (Object.keys(sanitized).length > 0) {
          this.db.ref("torneo_momy/accounts").update(sanitized).catch(err => {
            console.warn("Errore aggiornamento account su Firebase:", err);
            if (err.message && err.message.toLowerCase().includes("permission")) {
              this.updateSyncStatus("error", "Permesso negato");
            }
          });
        }
      } catch (e) {
        console.warn("pushAccountsToFirebase exception:", e);
      }
    },

    async pushStatePatch(paths) {
      if (this.isRemoteUpdate || !this.initialStateLoaded || !this.isRealAdmin) return;
      if (!paths || !Array.isArray(paths) || paths.length === 0) {
        return this.pushStateToFirebase(this.state);
      }
      const patch = this.buildStatePatch(paths);
      if (Object.keys(patch).length === 0) return;

      try {
        const token = await this.ensureFirebaseAuthToken();
        if (this.db && this.hasPasswordAuthSession()) {
          try {
            await this.db.ref("torneo_momy/state").update(patch);
            return;
          } catch (sdkErr) {
            console.warn("[PushPatch] SDK update fallito, uso REST PATCH:", sdkErr);
          }
        }

        const authParam = token ? `?auth=${token}` : "";
        const res = await fetch(`${FIREBASE_CONFIG.databaseURL}/torneo_momy/state.json${authParam}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch)
        });
        if (!res.ok && (res.status === 401 || res.status === 403) && this.isRealAdmin && !this.hasPasswordAuthSession()) {
          this.updateSyncStatus("error", "Permesso negato");
          if (!this._warnedExpiredCloudWrite) {
            this._warnedExpiredCloudWrite = true;
            this.showToast("Sessione cloud non attiva su questo dispositivo: esci e rientra una volta per salvare le modifiche su Firebase.", "warning", 5500);
          }
        }
      } catch (e) {
        console.warn("pushStatePatch exception:", e);
      }
    },

    async pushStateToFirebase(state) {
      if (this.isRemoteUpdate || !this.initialStateLoaded || !this.isRealAdmin) return;
      const cleanState = this.sanitizeStateForRemote(state);
      try {
        const token = await this.ensureFirebaseAuthToken();
        if (this.db && this.hasPasswordAuthSession()) {
          try {
            await this.db.ref("torneo_momy/state").set(cleanState);
            return;
          } catch (sdkErr) {
            console.warn("[Push] SDK set state fallito, uso REST:", sdkErr);
          }
        }

        const authParam = token ? `?auth=${token}` : "";
        const res = await fetch(`${FIREBASE_CONFIG.databaseURL}/torneo_momy/state.json${authParam}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(cleanState)
        });
        if (!res.ok && (res.status === 401 || res.status === 403) && this.isRealAdmin && !this.hasPasswordAuthSession()) {
          this.updateSyncStatus("error", "Permesso negato");
          if (!this._warnedExpiredCloudWrite) {
            this._warnedExpiredCloudWrite = true;
            this.showToast("Sessione cloud non attiva su questo dispositivo: esci e rientra una volta per salvare le modifiche su Firebase.", "warning", 5500);
          }
        }
      } catch (e) {
        console.warn("pushStateToFirebase exception:", e);
      }
    },

    detachFirebaseListeners() {
      if (this._accountsListenerRef && this._accountsListenerCb) {
        try {
          this._accountsListenerRef.off("value", this._accountsListenerCb);
        } catch (e) {}
      }
      if (this._stateListenerRef && this._stateListenerCb) {
        try {
          this._stateListenerRef.off("value", this._stateListenerCb);
        } catch (e) {}
      }
      this._accountsListenerRef = null;
      this._accountsListenerCb = null;
      this._stateListenerRef = null;
      this._stateListenerCb = null;
    },

    refreshFirebaseListeners() {
      if (!this.db) return;
      this.detachFirebaseListeners();
      this.setupRealtimeSync();
    },

    initFirebase() {
      try {
        if (typeof firebase === "undefined") {
          console.warn("Firebase SDK non caricato");
          this.updateSyncStatus("error", "SDK non caricato");
          return;
        }

        if (!firebase.apps.length) {
          firebase.initializeApp(FIREBASE_CONFIG);
        }
        this.auth = firebase.auth ? firebase.auth() : null;
        this.db = firebase.database();
        this.updateSyncStatus("connecting", "Connessione...");

        let syncStarted = false;
        let initialRefreshTriggered = false;
        const startSync = () => {
          if (!syncStarted) {
            syncStarted = true;
            this.setupRealtimeSync();
          }
          if (!initialRefreshTriggered) {
            initialRefreshTriggered = true;
            setTimeout(() => {
              this.forceCloudRefresh(true);
            }, 200);
          }
        };

        if (this.auth) {
          this.ensureFirebaseLocalPersistence();
          this.auth.onAuthStateChanged((fbUser) => {
            if (!fbUser) {
              // Forza riautenticazione SOLO una tantum per vecchie sessioni pre-v1.5 non ancora migrate.
              // Chi ha già effettuato il login con Email/Password (migratedToAuth === true) resta connesso finché non fa Logout.
              if (this.user && this.user.email && this.user.email !== "ospite@torneo.it" && !this.user.migratedToAuth) {
                this.forceSecurityRelogin();
              }
              if ((!this.user || this.user.email === "ospite@torneo.it") && !this._anonAuthUnavailable) {
                this.auth.signInAnonymously().catch(err => {
                  console.warn("Autenticazione anonima non riuscita o disabilitata:", err);
                  this._anonAuthUnavailable = true;
                  startSync();
                });
              } else {
                startSync();
              }
              return;
            }

            if (!fbUser.isAnonymous && fbUser.email) {
              this._warnedExpiredCloudWrite = false;
              const fbEmail = fbUser.email.toLowerCase().trim();
              if (this.user && this.user.email && this.user.email.toLowerCase().trim() === fbEmail) {
                if (!this.user.migratedToAuth || !this.user.authUid) {
                  this.user.migratedToAuth = true;
                  this.user.authUid = fbUser.uid;
                  delete this.user.password;
                  try { localStorage.setItem(USER_KEY, JSON.stringify(this.user)); } catch (e) {}
                }
              }
              if (syncStarted) {
                this.refreshFirebaseListeners();
              } else {
                startSync();
              }
            } else {
              // Sessione Firebase anonima: NON disconnettere utenti già autenticati con Email/Password (migratedToAuth)
              if (this.user && this.user.email && this.user.email !== "ospite@torneo.it" && !this.user.migratedToAuth && !this._isCompletingAuthLogin) {
                this.forceSecurityRelogin();
              }
              startSync();
            }
          });
        } else {
          startSync();
        }
      } catch (err) {
        console.error("Errore inizializzazione Firebase:", err);
        this.updateSyncStatus("error", "Errore Firebase");
      }
    },

    setupRealtimeSync() {
      const hasPasswordAuth = this.hasPasswordAuthSession();
      const canReadAllAccounts = this.isRealAdmin && hasPasswordAuth;
      const ownEmail = (this.user && this.user.email && this.user.email !== "ospite@torneo.it")
        ? this.user.email.toLowerCase().trim()
        : null;

      // 1. Sincronizzazione Realtime ACCOUNTS (completa per Admin, solo proprio profilo per Atleta)
      if (canReadAllAccounts) {
        const accountsRef = this.db.ref("torneo_momy/accounts");
        const accountsCb = (snapshot) => {
          const val = snapshot.val();
          const localAccounts = this.loadAccounts();
          const cloudAccounts = {};

          if (val) {
            Object.values(val).forEach(acc => {
              if (acc && acc.email) {
                cloudAccounts[acc.email.toLowerCase().trim()] = acc;
              }
            });
          }

          const merged = { ...localAccounts };
          Object.entries(cloudAccounts).forEach(([em, cAcc]) => {
            if (!merged[em]) {
              merged[em] = cAcc;
            } else {
              const localCat = merged[em].category;
              const cloudCat = cAcc.category;
              merged[em] = { ...cAcc, ...merged[em] };
              if (cAcc.migratedToAuth) {
                merged[em].migratedToAuth = true;
                if (cAcc.authUid) merged[em].authUid = cAcc.authUid;
                delete merged[em].password;
              }
              if (cloudCat && TournamentManager.CATEGORIES.includes(cloudCat)) {
                merged[em].category = cloudCat;
              } else if (localCat && TournamentManager.CATEGORIES.includes(localCat)) {
                merged[em].category = localCat;
              }
            }
          });

          this.accounts = merged;
          localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(merged));

          if (this.user && this.user.email) {
            const cleanUserEmail = this.user.email.toLowerCase().trim();
            const freshAcc = merged[cleanUserEmail];
            if (freshAcc && freshAcc.category && this.user.category !== freshAcc.category) {
              this.user.category = freshAcc.category;
              localStorage.setItem(USER_KEY, JSON.stringify(this.user));
            }
          }

          const missingInCloud = {};
          let hasMissing = false;
          Object.entries(localAccounts).forEach(([em, acc]) => {
            const cleanEm = em.toLowerCase().trim();
            if (!cloudAccounts[cleanEm] && acc && acc.email) {
              const key = this.encodeEmailKey(cleanEm);
              missingInCloud[key] = this.sanitizeAccountForRemote(acc);
              hasMissing = true;
            }
          });

          if (hasMissing && canReadAllAccounts) {
            this.db.ref("torneo_momy/accounts").update(missingInCloud).catch(e => console.warn(e));
          }

          this.initialAccountsLoaded = true;
          if (this.initialStateLoaded) {
            this.syncAccountsToPlayers();
          }
          this.renderTabContent();
          this.renderUserBadge();
          this.updateSyncStatus("online", "Sincronizzato");
        };
        accountsRef.on("value", accountsCb, (error) => {
          console.error("Errore sincronizzazione Firebase accounts:", error);
          this.updateSyncStatus("error", error.code === "PERMISSION_DENIED" ? "Permesso negato" : "Disconnesso");
        });
        this._accountsListenerRef = accountsRef;
        this._accountsListenerCb = accountsCb;
      } else if (ownEmail && hasPasswordAuth) {
        const ownKey = this.encodeEmailKey(ownEmail);
        const ownRef = this.db.ref(`torneo_momy/accounts/${ownKey}`);
        const ownCb = (snapshot) => {
          const cAcc = snapshot.val();
          if (cAcc && cAcc.email) {
            const localAccounts = this.loadAccounts();
            const mergedAcc = { ...(localAccounts[ownEmail] || {}), ...cAcc };
            if (cAcc.migratedToAuth) delete mergedAcc.password;
            localAccounts[ownEmail] = mergedAcc;
            this.accounts = localAccounts;
            localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(localAccounts));
            if (this.user) {
              if (mergedAcc.category && this.user.category !== mergedAcc.category) {
                this.user.category = mergedAcc.category;
              }
              localStorage.setItem(USER_KEY, JSON.stringify(this.user));
            }
          }
          this.initialAccountsLoaded = true;
          this.renderTabContent();
          this.renderUserBadge();
        };
        ownRef.on("value", ownCb, (err) => console.warn("Errore sync profilo:", err));
        this._accountsListenerRef = ownRef;
        this._accountsListenerCb = ownCb;
      } else {
        this.initialAccountsLoaded = true;
      }

      // 2. Sincronizzazione Realtime STATO TORNEO (partite, gironi, tabelloni, atleti)
      const stateRef = this.db.ref("torneo_momy/state");
      const stateCb = (snapshot) => {
        const cloudState = snapshot.val();
        if (cloudState) {
          this.isRemoteUpdate = true;
          this.state = cloudState;
          this.tournamentManager.state = this.state;
          this.tournamentManager.ensureCategories();
          localStorage.setItem(DATA_KEY, JSON.stringify(this.state));
          this.isRemoteUpdate = false;
          this.initialStateLoaded = true;

          if (this.initialAccountsLoaded && canReadAllAccounts) {
            this.syncAccountsToPlayers();
          }

          if (!this.isAdmin && !this.userHasManuallyChangedCategory) {
            const userCat = this.getUserCategory();
            if (userCat && TournamentManager.CATEGORIES.includes(userCat)) {
              this.selectedCategory = userCat;
            }
          }

          this.render();
        } else if (!this.initialStateLoaded && this.isRealAdmin && hasPasswordAuth) {
          if (this.state && this.state.players && this.state.players.length > 0) {
            this.pushStateToFirebase(this.state);
          }
        }
        this.initialStateLoaded = true;
        this.updateSyncStatus("online", "Sincronizzato");
      };
      stateRef.on("value", stateCb, (error) => {
        console.error("Errore sincronizzazione Firebase state:", error);
        this.updateSyncStatus("error", error.code === "PERMISSION_DENIED" ? "Permesso negato" : "Disconnesso");
        this.forceCloudRefresh(true);
      });
      this._stateListenerRef = stateRef;
      this._stateListenerCb = stateCb;
    },

    async ensureFirebaseAuthToken() {
      if (this.auth && this.auth.currentUser) {
        try {
          const token = await this.auth.currentUser.getIdToken(false);
          if (token) return token;
        } catch (e) {
          console.warn("[Auth] getIdToken SDK fallito:", e);
        }
      }

      if (this.auth && (!this.user || this.user.email === "ospite@torneo.it") && !this._anonAuthUnavailable) {
        try {
          const cred = await this.auth.signInAnonymously();
          if (cred && cred.user) {
            const token = await cred.user.getIdToken(false);
            if (token) return token;
          }
        } catch (e) {
          this._anonAuthUnavailable = true;
          console.warn("[Auth] signInAnonymously SDK fallito:", e);
        }
      }

      if ((!this.user || this.user.email === "ospite@torneo.it") && !this._anonAuthUnavailable) {
        try {
          const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${FIREBASE_CONFIG.apiKey}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ returnSecureToken: true })
          });
          if (res.ok) {
            const data = await res.json();
            if (data && data.idToken) return data.idToken;
          } else {
            this._anonAuthUnavailable = true;
          }
        } catch (e) {
          console.warn("[Auth] REST Anonymous Auth fallito:", e);
        }
      }
      return null;
    },

    async forceCloudRefresh(silent = false) {
      if (!silent) this.showToast("Sincronizzazione in corso con il Cloud Firebase...", "info");
      try {
        let accountsData = null;
        let stateData = null;
        const canReadAllAccounts = this.isRealAdmin && this.hasPasswordAuthSession();

        if (this.db && this.auth && this.auth.currentUser) {
          try {
            const stateSnap = await this.db.ref("torneo_momy/state").once("value");
            stateData = stateSnap.val();
            if (canReadAllAccounts) {
              const accSnap = await this.db.ref("torneo_momy/accounts").once("value");
              accountsData = accSnap.val();
            }
          } catch (sdkErr) {
            console.warn("[Sync] SDK once() non riuscito, attivo fallback REST:", sdkErr);
          }
        }

        if (!stateData || (canReadAllAccounts && !accountsData)) {
          const token = await this.ensureFirebaseAuthToken();
          const authParam = token ? `?auth=${token}` : "";
          const requests = [
            fetch(`${FIREBASE_CONFIG.databaseURL}/torneo_momy/state.json${authParam}`, { cache: "no-store" })
          ];
          if (canReadAllAccounts) {
            requests.push(fetch(`${FIREBASE_CONFIG.databaseURL}/torneo_momy/accounts.json${authParam}`, { cache: "no-store" }));
          }
          const responses = await Promise.all(requests);
          if (responses[0] && responses[0].ok) stateData = await responses[0].json();
          if (canReadAllAccounts && responses[1] && responses[1].ok) accountsData = await responses[1].json();
        }

        if (accountsData) {
          const freshAccounts = {};
          Object.values(accountsData).forEach(a => {
            if (a && a.email) freshAccounts[a.email.toLowerCase().trim()] = a;
          });
          const localAccounts = this.loadAccounts();
          const baseline = (typeof window !== "undefined" && window.INITIAL_ACCOUNTS_SNAPSHOT) ? window.INITIAL_ACCOUNTS_SNAPSHOT : {};
          const merged = { ...baseline, ...localAccounts, ...freshAccounts };
          Object.values(merged).forEach(a => {
            if (a && a.migratedToAuth) delete a.password;
          });
          this.accounts = merged;
          localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(merged));
        }

        if (stateData) {
          this.isRemoteUpdate = true;
          this.state = stateData;
          this.tournamentManager.state = this.state;
          this.tournamentManager.ensureCategories();
          localStorage.setItem(DATA_KEY, JSON.stringify(this.state));
          this.isRemoteUpdate = false;
        }

        this.initialAccountsLoaded = true;
        this.initialStateLoaded = true;
        if (canReadAllAccounts) {
          this.syncAccountsToPlayers();
        }
        this.render();
        this.updateSyncStatus("online", "Sincronizzato");

        const accCount = Object.keys(this.loadAccounts()).length;
        const plCount = (this.state.players || []).length;
        if (!silent) {
          this.showToast(`Sincronizzato: ${accCount} account, ${plCount} atleti nel torneo!`, "success");
        }
      } catch (e) {
        console.error("Errore forceCloudRefresh:", e);
        if (!silent) {
          this.showToast(`Errore connessione cloud: ${e.message || e}`, "error");
        }
      }
    }
  });
})(typeof window !== "undefined" ? window : globalThis);
