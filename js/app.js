const ADMIN_EMAILS = [
  "barcello.luca02@gmail.com",
  "alessia.ditullio1996@gmail.com"
];

function isUserAdmin(email) {
  if (!email) return false;
  const clean = email.trim().toLowerCase();
  return ADMIN_EMAILS.some(admin => admin.toLowerCase() === clean);
}

const APP_VERSION = "1.4.10";
const APP_BUILD_TIME = 1796727500000;

const ADMIN_EMAIL = "barcello.luca02@gmail.com";
const USER_KEY = "torneo_momy_user_session_v7";
const ACCOUNTS_KEY = "torneo_momy_accounts_v7";
const DATA_KEY = "torneo_momy_store_v7";
const LAST_EMAIL_KEY = "torneo_momy_last_email_v7";

const FIREBASE_CONFIG = {
  apiKey: "AIzaSyCz0k_RAHKUlixi-DTvB0ROt5zbB0EIThs",
  authDomain: "torneo-momy.firebaseapp.com",
  databaseURL: "https://torneo-momy-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "torneo-momy",
  storageBucket: "torneo-momy.firebasestorage.app",
  messagingSenderId: "644726025570",
  appId: "1:644726025570:web:81d60a7924289950afd03b",
  measurementId: "G-Y8XYP8RE4C"
};

class App {
  constructor() {
    this.db = null;
    this.isRemoteUpdate = false;
    this.initialStateLoaded = false;
    this.initialAccountsLoaded = false;
    this.accounts = this.loadAccounts();
    this.user = this.loadUser();
    this.state = this.loadState();
    this.tournamentManager = new TournamentManager(this.state);
    this.currentTab = "groups";
    this.playersSubTab = "players";
    this.authMode = "login";
    this.searchQuery = "";
    this.accountsSearchQuery = "";
    this.currentEditingMatchId = null;
    this.revealedPasswords = {};

    this.userHasManuallyChangedCategory = false;
    const initialUserCat = this.getUserCategory();
    this.selectedCategory = (initialUserCat && TournamentManager.CATEGORIES.includes(initialUserCat) && !this.isAdmin)
      ? initialUserCat
      : "Pre Agonistica U12"; // "all", "Pre Agonistica U12", "Pre Agonistica", "SAT"
    this.pendingPasswordReset = this.loadPendingPasswordReset();

    // Modalità Vista Utente per Admin (anteprima come vedono i non admin)
    try {
      this.viewAsUser = sessionStorage.getItem("torneo_view_as_user") === "true";
    } catch (e) {
      this.viewAsUser = false;
    }

    // Filtri calendario
    this.scheduleSelectedDay = "sabato"; // "sabato", "domenica", "lunedi", "martedi", "unscheduled", "history"
    this.historySelectedWeekend = null; // chiave YYYY-MM-DD del weekend selezionato nello storico
    this.scheduleCategoryFilter = "all"; // "all" o categoria specifica per il calendario
    this.schedulePhaseFilter = "all";
    this.scheduleCourtFilter = "all";
    this.scheduleStatusFilter = "all";
    this.scheduleSearchQuery = "";
    this.adminScheduleTab = "quick"; // "quick" (Assegnazione Rapida) o "courts" (Planning Campi 0-7)
    this.adminScheduleFilter = "unscheduled"; // "unscheduled" o "all"
    this.adminScheduleDate = "";
    this.adminAccountsCategoryFilter = "all";
    this.selectAccountSearchQuery = "";
    this.selectAccountFilter = "all";
    this.challengeTrackerSearch = "";
    this.challengeTrackerSort = "alpha";

    this.init();
  }

  loadPendingPasswordReset() {
    try {
      const saved = localStorage.getItem("torneo_momy_pending_reset");
      if (saved) {
        const data = JSON.parse(saved);
        if (data.expiresAt && data.expiresAt > Date.now()) {
          return data;
        }
      }
    } catch (e) {}
    return null;
  }

  loadAccounts() {
    try {
      const saved = localStorage.getItem(ACCOUNTS_KEY);
      const local = saved ? JSON.parse(saved) : {};
      const baseline = (typeof window !== "undefined" && window.INITIAL_ACCOUNTS_SNAPSHOT) ? window.INITIAL_ACCOUNTS_SNAPSHOT : {};
      // Fusione garantita: integra baseline ufficiale di 40 account con le modifiche locali
      const accounts = { ...baseline, ...local };
      if (baseline["rattocamilla@gmail.com"] && (!accounts["rattocamilla@gmail.com"] || !accounts["rattocamilla@gmail.com"].category || accounts["rattocamilla@gmail.com"].category === "Da Assegnare")) {
        accounts["rattocamilla@gmail.com"] = { ...baseline["rattocamilla@gmail.com"], ...(accounts["rattocamilla@gmail.com"] || {}) };
        accounts["rattocamilla@gmail.com"].category = "Pre Agonistica";
      }
      Object.keys(accounts).forEach(em => {
        if (isUserAdmin(em)) {
          accounts[em].role = "admin";
        }
      });
      return accounts;
    } catch (e) {
      return (typeof window !== "undefined" && window.INITIAL_ACCOUNTS_SNAPSHOT) ? { ...window.INITIAL_ACCOUNTS_SNAPSHOT } : {};
    }
  }

  saveAccounts(accounts) {
    try {
      localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
      this.accounts = accounts;
    } catch (e) {
      console.error("Errore salvataggio accounts", e);
    }
  }

  // Caricamento sessione utente
  loadUser() {
    try {
      const saved = localStorage.getItem(USER_KEY);
      if (saved) {
        const u = JSON.parse(saved);
        if (u.email && isUserAdmin(u.email)) {
          u.role = "admin";
        }
        if (!u.firstName && u.name) {
          const parts = u.name.trim().split(" ");
          u.firstName = parts[0] || "";
          u.lastName = parts.slice(1).join(" ") || "";
        }
        delete u.presetAvatar;
        return u;
      }
    } catch (e) {
      console.warn("Nessun utente salvato", e);
    }
    return null;
  }

  saveUser(userObj) {
    this.user = userObj;
    try {
      localStorage.setItem(USER_KEY, JSON.stringify(userObj));
      if (userObj.email && userObj.email !== "ospite@torneo.it") {
        localStorage.setItem(LAST_EMAIL_KEY, userObj.email);
      }
    } catch (e) {
      console.error("Errore salvataggio utente", e);
    }
    this.renderUserBadge();
    this.renderTabContent();
  }

  logout() {
    if (this.user && this.user.email !== "ospite@torneo.it") {
      localStorage.setItem(LAST_EMAIL_KEY, this.user.email);
    }
    this.user = null;
    this.viewAsUser = false;
    try {
      localStorage.removeItem(USER_KEY);
      sessionStorage.removeItem("torneo_view_as_user");
    } catch (e) {}

    this.renderUserBadge();
    this.render();
    this.showToast("Logout effettuato.", "info");

    // Riapri la modale di accesso
    setTimeout(() => {
      this.openLoginModal("login");
    }, 250);
  }

  get isRealAdmin() {
    return !!(this.user && (this.user.role === "admin" || isUserAdmin(this.user.email)));
  }

  get isAdmin() {
    if (this.viewAsUser) return false;
    return this.isRealAdmin;
  }

  toggleViewAsUser() {
    if (!this.isRealAdmin) return;
    this.viewAsUser = !this.viewAsUser;
    try {
      sessionStorage.setItem("torneo_view_as_user", this.viewAsUser ? "true" : "false");
    } catch (e) {}

    // Se eravamo nella tab "admin-accounts" o "players" e passiamo a vista utente, spostiamo su "groups" (Classifica)
    if (this.viewAsUser && (this.currentTab === "admin-accounts" || this.currentTab === "players")) {
      this.currentTab = "groups";
    }

    this.renderUserBadge();
    this.render();

    if (this.viewAsUser) {
      this.showToast("Attiva: Vista Utente", "info");
    } else {
      this.showToast("Attiva: Vista Admin", "success");
    }
  }

  // Caricamento dati torneo
  loadState() {
    const baselinePlayers = (typeof window !== "undefined" && window.INITIAL_PLAYERS_SNAPSHOT) ? window.INITIAL_PLAYERS_SNAPSHOT : [];
    const baselineGroups = (typeof window !== "undefined" && window.INITIAL_CATEGORY_GROUPS_SNAPSHOT) ? window.INITIAL_CATEGORY_GROUPS_SNAPSHOT : null;
    try {
      const saved = localStorage.getItem(DATA_KEY);
      if (saved) {
        const state = JSON.parse(saved);
        if (state.players && Array.isArray(state.players)) {
          const existingIds = new Set(state.players.map(p => p.id));
          baselinePlayers.forEach(bp => {
            if (!existingIds.has(bp.id)) {
              state.players.push(bp);
            }
          });
        }
        if (!state.categoryGroups && baselineGroups) {
          state.categoryGroups = baselineGroups;
        }
        return state;
      }
    } catch (e) {
      console.warn("Inizializzazione dati torneo", e);
    }
    return {
      players: [...baselinePlayers],
      categoryGroups: baselineGroups || {},
      bracket: null,
      tournament: {
        name: "Torneo Momy",
        club: "Circolo Tennis",
        dates: "Stagione 26/27"
      }
    };
  }

  saveState() {
    try {
      localStorage.setItem(DATA_KEY, JSON.stringify(this.state));
    } catch (e) {
      console.error("Errore salvataggio dati", e);
    }
    if (!this.isRemoteUpdate && this.isRealAdmin && this.initialStateLoaded) {
      this.pushStateToFirebase(this.state);
    }
    this.render();
  }

  // Sincronizza automaticamente gli account registrati nell'elenco atleti per la propria categoria
  syncAccountsToPlayers() {
    if (!this.initialStateLoaded) {
      return;
    }
    try {
      const accounts = this.loadAccounts();
      if (!this.state.players) this.state.players = [];
      let stateChanged = false;
      let accountsChanged = false;
      const accountsToPush = {};

      // 0. Deduplicazione preventiva di state.players per email o identità
      const seenPlayerKeys = new Set();
      const dedupedPlayers = [];
      (this.state.players || []).forEach(p => {
        if (!p) return;
        const pEmail = (p.email || p.userId || "").toLowerCase().trim();
        const pFn = (p.firstName || (p.name ? p.name.split(" ")[0] : "")).toLowerCase().trim();
        const pLn = (p.lastName || (p.name ? p.name.split(" ").slice(1).join(" ") : "")).toLowerCase().trim();
        const key = (pEmail && pEmail.includes("@")) ? `email:${pEmail}` : ((pFn && pLn) ? `name:${pFn}_${pLn}` : `id:${p.id}`);
        if (!seenPlayerKeys.has(key)) {
          seenPlayerKeys.add(key);
          dedupedPlayers.push(p);
        } else {
          stateChanged = true;
        }
      });
      if (dedupedPlayers.length !== this.state.players.length) {
        this.state.players = dedupedPlayers;
        stateChanged = true;
      }

      // 1. Assicura che TUTTI gli account registrati (con ruolo 'player') siano presenti in state.players
      Object.values(accounts).forEach(acc => {
        if (!acc || !acc.email) return;
        if (isUserAdmin(acc.email) || acc.role === "admin") return;

        const emailKey = acc.email.toLowerCase().trim();
        const accFn = (acc.firstName || (acc.name ? acc.name.split(" ")[0] : "")).toLowerCase().trim();
        const accLn = (acc.lastName || (acc.name ? acc.name.split(" ").slice(1).join(" ") : "")).toLowerCase().trim();

        let existing = this.state.players.find(p => {
          const pEmail = (p.email || p.userId || "").toLowerCase().trim();
          if (pEmail && emailKey && pEmail === emailKey) return true;
          const pFn = (p.firstName || (p.name ? p.name.split(" ")[0] : "")).toLowerCase().trim();
          const pLn = (p.lastName || (p.name ? p.name.split(" ").slice(1).join(" ") : "")).toLowerCase().trim();
          if (accFn && accLn && pFn && pLn && accFn === pFn && accLn === pLn) return true;
          return false;
        });

        if (!existing) {
          const chosenCat = (acc.category && TournamentManager.CATEGORIES.includes(acc.category))
            ? acc.category
            : "Da Assegnare";
          existing = {
            id: `p-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            firstName: acc.firstName || accFn,
            lastName: acc.lastName || accLn,
            name: acc.name || `${accFn} ${accLn}`.trim(),
            birthDate: acc.birthDate || "",
            ranking: acc.ranking || "NC",
            category: chosenCat,
            notes: "",
            email: emailKey,
            userId: emailKey,
            photoUrl: acc.photoUrl || "",
            status: "confermato"
          };
          this.state.players.push(existing);
          stateChanged = true;
        } else {
          if (!existing.email || existing.email !== emailKey) {
            existing.email = emailKey;
            existing.userId = emailKey;
            stateChanged = true;
          }
        }

        // REGOLA FONDAMENTALE DI CATEGORIA:
        // Una volta che un atleta o un account ha una categoria ufficiale assegnata (Pre Agonistica U12, Pre Agonistica, SAT),
        // NON DEVE CAMBIARE MAI automaticamente!
        if (existing.category && TournamentManager.CATEGORIES.includes(existing.category)) {
          // L'atleta ha una classifica/categoria ufficiale assegnata dall'amministrazione: l'account DEVE rifletterla
          if (acc.category !== existing.category) {
            acc.category = existing.category;
            accountsChanged = true;
            accountsToPush[this.encodeEmailKey(emailKey)] = acc;
          }
        } else if (acc.category && TournamentManager.CATEGORIES.includes(acc.category)) {
          // L'account ha una classifica/categoria ufficiale assegnata dall'amministrazione: assegnala all'atleta
          if (existing.category !== acc.category) {
            existing.category = acc.category;
            stateChanged = true;
          }
        } else {
          // Se entrambi non hanno ancora una categoria ufficiale, imposta "Da Assegnare" (MAI Pre Agonistica U12)
          const defaultCat = "Da Assegnare";
          if (existing.category !== defaultCat) {
            existing.category = defaultCat;
            stateChanged = true;
          }
          if (acc.category !== defaultCat) {
            acc.category = defaultCat;
            accountsChanged = true;
            accountsToPush[this.encodeEmailKey(emailKey)] = acc;
          }
        }

        // Sincronizza anagrafica se modificata
        const fullName = acc.name || `${acc.firstName || ''} ${acc.lastName || ''}`.trim();
        if (fullName && existing.name !== fullName) {
          existing.name = fullName;
          stateChanged = true;
        }
        if (acc.birthDate && existing.birthDate !== acc.birthDate) {
          existing.birthDate = acc.birthDate;
          stateChanged = true;
        }
        if (acc.ranking && existing.ranking !== acc.ranking) {
          existing.ranking = acc.ranking;
          stateChanged = true;
        }
      });

      // 2. Ripristino reciproco: se un atleta in state.players ha email ma non ha account, ricrealo!
      this.state.players.forEach(p => {
        const pEmail = (p.email || p.userId || "").toLowerCase().trim();
        if (pEmail && pEmail.includes("@") && !accounts[pEmail]) {
          const fn = p.firstName || (p.name ? p.name.split(" ")[0] : "");
          const ln = p.lastName || (p.name ? p.name.split(" ").slice(1).join(" ") : "");
          const cat = (p.category && TournamentManager.CATEGORIES.includes(p.category)) ? p.category : "Da Assegnare";
          const recoveredAcc = {
            firstName: fn,
            lastName: ln,
            name: p.name || `${fn} ${ln}`.trim(),
            email: pEmail,
            birthDate: p.birthDate || "",
            ranking: p.ranking || "NC",
            category: cat,
            role: isUserAdmin(pEmail) ? "admin" : "player",
            biometricsEnabled: false,
            photoUrl: p.photoUrl || "",
            password: "momy"
          };
          accounts[pEmail] = recoveredAcc;
          accountsToPush[this.encodeEmailKey(pEmail)] = recoveredAcc;
          accountsChanged = true;
        }
      });

      if (accountsChanged) {
        localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
        this.accounts = accounts;
        if (this.db && Object.keys(accountsToPush).length > 0 && this.isRealAdmin) {
          this.db.ref("torneo_momy/accounts").update(accountsToPush).catch(e => console.warn(e));
        }
      }

      if (stateChanged) {
        this.tournamentManager.ensureCategories();
        localStorage.setItem(DATA_KEY, JSON.stringify(this.state));
        if (this.db && !this.isRemoteUpdate && this.isRealAdmin) {
          this.pushStateToFirebase(this.state);
        }
      }
    } catch (e) {
      console.warn("Errore syncAccountsToPlayers", e);
    }
  }

  // ==========================================
  // SINCRONIZZAZIONE CLOUD FIREBASE REALTIME
  // ==========================================

  encodeEmailKey(email) {
    return (email || "").toLowerCase().trim().replace(/[.#$\[\]/]/g, '_');
  }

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
  }

  async pushSingleAccountToFirebase(email, account) {
    if (this.isRemoteUpdate || !email || !account) return;
    try {
      const key = this.encodeEmailKey(email);
      if (!key) return;

      const token = await this.ensureFirebaseAuthToken();
      if (this.db && this.auth && this.auth.currentUser) {
        try {
          await this.db.ref(`torneo_momy/accounts/${key}`).set(account);
          return;
        } catch (sdkErr) {
          console.warn("[Push] SDK set account fallito, uso REST:", sdkErr);
        }
      }

      const authParam = token ? `?auth=${token}` : "";
      await fetch(`${FIREBASE_CONFIG.databaseURL}/torneo_momy/accounts/${key}.json${authParam}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(account)
      });
    } catch (e) {
      console.warn("pushSingleAccountToFirebase exception:", e);
    }
  }

  pushAccountsToFirebase(accounts) {
    if (!this.db || this.isRemoteUpdate || !this.isRealAdmin || !this.initialAccountsLoaded) return;
    try {
      const sanitized = {};
      Object.entries(accounts || {}).forEach(([email, acc]) => {
        if (acc && acc.email) {
          const key = this.encodeEmailKey(email);
          sanitized[key] = acc;
        }
      });
      if (Object.keys(sanitized).length > 0) {
        // NON usare mai .set() sulla radice /torneo_momy/accounts per non rischiare di cancellare
        // gli account salvati contemporaneamente da altri client o utenti.
        // Si usa .update() per unire in sicurezza tutti i record.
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
  }

  async pushStateToFirebase(state) {
    if (this.isRemoteUpdate || !this.initialStateLoaded || !this.isRealAdmin) return;
    try {
      const token = await this.ensureFirebaseAuthToken();
      if (this.db && this.auth && this.auth.currentUser) {
        try {
          await this.db.ref("torneo_momy/state").set(state);
          return;
        } catch (sdkErr) {
          console.warn("[Push] SDK set state fallito, uso REST:", sdkErr);
        }
      }

      const authParam = token ? `?auth=${token}` : "";
      await fetch(`${FIREBASE_CONFIG.databaseURL}/torneo_momy/state.json${authParam}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(state)
      });
    } catch (e) {
      console.warn("pushStateToFirebase exception:", e);
    }
  }

  initFirebase() {
    try {
      if (typeof firebase === 'undefined') {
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
      const startSync = () => {
        if (syncStarted) return;
        syncStarted = true;
        this.setupRealtimeSync();
      };

      // Autenticazione anonima trasparente in background
      if (this.auth) {
        this.auth.onAuthStateChanged((user) => {
          if (!user) {
            this.auth.signInAnonymously().catch(err => {
              console.warn("Autenticazione anonima non riuscita o non ancora abilitata:", err);
              // Fallback: prova comunque la sincronizzazione nel caso le regole siano aperte
              startSync();
            });
          } else {
            startSync();
          }
        });
      } else {
        startSync();
      }

      // Sincronizzazione universale di sicurezza via REST API (avviata subito in background)
      setTimeout(() => {
        this.forceCloudRefresh(true);
      }, 150);

    } catch (err) {
      console.error("Errore inizializzazione Firebase:", err);
      this.updateSyncStatus("error", "Errore Firebase");
    }
  }

  setupRealtimeSync() {
    // 1. Sincronizzazione Realtime ACCOUNTS
    const accountsRef = this.db.ref("torneo_momy/accounts");
    accountsRef.on("value", (snapshot) => {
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

      // Fusione sicura e cumulativa: nessun account viene mai sovrascritto o perso
      const merged = { ...localAccounts };
      Object.entries(cloudAccounts).forEach(([em, cAcc]) => {
        if (!merged[em]) {
          merged[em] = cAcc;
        } else {
          const localCat = merged[em].category;
          const cloudCat = cAcc.category;
          merged[em] = { ...cAcc, ...merged[em] };
          // Il cloud Firebase è l'autorità primaria per le categorie ufficiali
          if (cloudCat && TournamentManager.CATEGORIES.includes(cloudCat)) {
            merged[em].category = cloudCat;
          } else if (localCat && TournamentManager.CATEGORIES.includes(localCat)) {
            merged[em].category = localCat;
          }
        }
      });
      this.accounts = merged;
      localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(merged));

      // Sincronizza tempestivamente la sessione dell'utente attualmente loggato
      if (this.user && this.user.email) {
        const cleanUserEmail = this.user.email.toLowerCase().trim();
        const freshAcc = merged[cleanUserEmail];
        if (freshAcc && freshAcc.category && this.user.category !== freshAcc.category) {
          this.user.category = freshAcc.category;
          localStorage.setItem(USER_KEY, JSON.stringify(this.user));
        }
        // Se l'account dell'utente loggato non era presente su Firebase, invialo subito al cloud
        if (!cloudAccounts[cleanUserEmail] && freshAcc) {
          console.log("[Sync] Reinvio account utente locale mancante su Firebase:", cleanUserEmail);
          this.pushSingleAccountToFirebase(cleanUserEmail, freshAcc);
        }
      }

      // Se in locale c'erano account non presenti nel cloud (es. creati offline o persi in precedenza),
      // reinviali al cloud con update() per ripristinarli definitivamente su Firebase solo se admin autenticato
      const missingInCloud = {};
      let hasMissing = false;
      Object.entries(localAccounts).forEach(([em, acc]) => {
        const cleanEm = em.toLowerCase().trim();
        if (!cloudAccounts[cleanEm] && acc && acc.email) {
          const key = this.encodeEmailKey(cleanEm);
          missingInCloud[key] = acc;
          hasMissing = true;
        }
      });

      if (hasMissing && this.isRealAdmin) {
        console.log("[Sync] Ripristino account locali mancanti su Firebase:", Object.keys(missingInCloud));
        this.db.ref("torneo_momy/accounts").update(missingInCloud).catch(e => console.warn(e));
      }

      this.initialAccountsLoaded = true;
      if (this.initialStateLoaded) {
        this.syncAccountsToPlayers();
      }
      this.renderTabContent();
      this.renderUserBadge();
      this.updateSyncStatus("online", "Sincronizzato");
    }, (error) => {
      console.error("Errore sincronizzazione Firebase accounts:", error);
      this.updateSyncStatus("error", error.code === "PERMISSION_DENIED" ? "Permesso negato" : "Disconnesso");
      // Attiva immediatamente il fallback REST per caricare tutti i dati cloud
      this.forceCloudRefresh(true);
    });

    // 2. Sincronizzazione Realtime STATO TORNEO (partite, gironi, conferme orari, atleti)
    const stateRef = this.db.ref("torneo_momy/state");
    stateRef.on("value", (snapshot) => {
      const cloudState = snapshot.val();
      if (cloudState) {
        this.isRemoteUpdate = true;
        this.state = cloudState;
        this.tournamentManager.state = this.state;
        this.tournamentManager.ensureCategories();
        localStorage.setItem(DATA_KEY, JSON.stringify(this.state));
        this.isRemoteUpdate = false;
        this.initialStateLoaded = true;

        if (this.initialAccountsLoaded) {
          this.syncAccountsToPlayers();
        }

        // Se l'utente è un atleta (non admin) e non ha cambiato manualmente categoria,
        // posizionalo subito sulla sua categoria di gara
        if (!this.isAdmin && !this.userHasManuallyChangedCategory) {
          const userCat = this.getUserCategory();
          if (userCat && TournamentManager.CATEGORIES.includes(userCat)) {
            this.selectedCategory = userCat;
          }
        }

        this.render();
      } else if (!this.initialStateLoaded && this.isRealAdmin) {
        // Se Firebase è ancora vuoto, effettua il primo seeding con lo stato locale solo se admin
        if (this.state && this.state.players && this.state.players.length > 0) {
          console.log("Seeding stato torneo nel cloud Firebase...");
          this.pushStateToFirebase(this.state);
        }
      }
      this.initialStateLoaded = true;
      this.updateSyncStatus("online", "Sincronizzato");
    }, (error) => {
      console.error("Errore sincronizzazione Firebase state:", error);
      this.updateSyncStatus("error", error.code === "PERMISSION_DENIED" ? "Permesso negato" : "Disconnesso");
      // Attiva immediatamente il fallback REST per caricare tutti i dati cloud
      this.forceCloudRefresh(true);
    });
  }

  hideSplashScreen() {
    const splash = document.getElementById("app-splash-screen");
    if (!splash) return;
    const minDisplayTime = 700; // ms per una presentazione fluida del logo all'apertura
    const start = window._splashStartTime || Date.now();
    const remaining = Math.max(0, minDisplayTime - (Date.now() - start));

    setTimeout(() => {
      splash.style.opacity = "0";
      splash.style.pointerEvents = "none";
      setTimeout(() => {
        if (splash.parentNode) {
          splash.remove();
        }
      }, 500);
    }, remaining);
  }

  init() {
    this.initFirebase();
    this.bindEvents();
    this.renderUserBadge();
    this.render();

    // Nascondi splash screen iniziale con logo Momy
    this.hideSplashScreen();

    // Gestione automatica aggiornamenti app e sincronizzazione cloud istantanea
    this.initAppUpdateManager();

    // Se l'utente non ha ancora effettuato il login la prima volta, apri il modale dopo la splash
    if (!this.user) {
      setTimeout(() => {
        const accounts = this.loadAccounts();
        const hasAccounts = Object.keys(accounts).length > 0;
        this.openLoginModal(hasAccounts ? "login" : "register");
      }, 850);
    }
  }

  // ==========================================
  // GESTORE AGGIORNAMENTI APP & CACHE-BUSTING
  // ==========================================
  initAppUpdateManager() {
    // 1. Rimuovi eventuali Service Worker legacy/obsoleti che potrebbero causare cache non aggiornata
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistrations().then(registrations => {
        for (const reg of registrations) {
          reg.unregister().then(() => {
            console.log("[UpdateManager] Service Worker legacy disinstallato con successo");
          });
        }
      }).catch(err => console.warn("Errore rimozione SW:", err));
    }

    // 2. Controllo iniziale 1.5 secondi dopo l'avvio della schermata
    setTimeout(() => {
      this.checkForAppUpdates(true);
    }, 1500);

    // 3. Controllo automatico ogni volta che l'utente torna sull'app (es. sblocco iPhone, cambio tab Safari)
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        if (this.db) {
          try { this.db.goOnline(); } catch (e) {}
        }
        this.checkForAppUpdates(true);
      }
    });

    window.addEventListener("focus", () => {
      if (this.db) {
        try { this.db.goOnline(); } catch (e) {}
      }
      this.checkForAppUpdates(true);
    });

    // 4. Controllo periodico in background ogni 10 minuti
    setInterval(() => {
      this.checkForAppUpdates(true);
    }, 10 * 60 * 1000);
  }

  async checkForAppUpdates(silent = true) {
    try {
      const now = Date.now();
      // Se silent, evita chiamate a raffica (al massimo 1 ogni 20 secondi)
      if (silent && this._lastUpdateCheck && (now - this._lastUpdateCheck < 20000)) {
        return;
      }
      this._lastUpdateCheck = now;

      const res = await fetch(`version.json?_t=${Date.now()}`, {
        cache: "no-store",
        headers: {
          "Cache-Control": "no-cache, no-store, must-revalidate",
          "Pragma": "no-cache"
        }
      });

      if (!res.ok) {
        if (!silent) this.showToast("Impossibile verificare gli aggiornamenti al momento.", "warning");
        return;
      }

      const remote = await res.json();
      const hasNewVersion = remote && (
        (remote.buildTime && remote.buildTime > APP_BUILD_TIME) ||
        (remote.version && remote.version !== APP_VERSION)
      );

      if (hasNewVersion) {
        console.log(`[UpdateManager] Nuova versione rilevata: v${remote.version} (build ${remote.buildTime})`);
        
        // Protezione anti-loop: se abbiamo già tentato un ricaricamento automatico per questa specifica build
        // ma la versione in memoria non è cambiata (es. caching del browser o mismatch), evitiamo ricaricamenti a catena.
        const reloadKey = `torneo_momy_reloaded_${remote.version}_${remote.buildTime || 0}`;
        const alreadyAttemptedReload = sessionStorage.getItem(reloadKey);

        // Verifica se l'utente sta compilando un input o ha un modale aperto
        const isEditing = document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName);
        const hasOpenModal = document.querySelector('.modal-backdrop:not(.hidden)');

        if (alreadyAttemptedReload) {
          console.warn("[UpdateManager] Ricaricamento già tentato per questa versione. Blocco il loop automatico e mostro il banner.");
          this.showUpdateBanner(remote.version);
        } else if (isEditing || hasOpenModal) {
          this.showUpdateBanner(remote.version);
        } else {
          try {
            sessionStorage.setItem(reloadKey, "true");
          } catch (e) {}
          this.showToast("Nuovo aggiornamento applicato! Ricaricamento in corso...", "info");
          setTimeout(() => {
            window.location.reload(true);
          }, 600);
        }
      } else {
        // Se l'app è allineata all'ultima versione, ripulisci eventuali flag di reload
        try {
          Object.keys(sessionStorage).forEach(k => {
            if (k.startsWith("torneo_momy_reloaded_")) sessionStorage.removeItem(k);
          });
        } catch (e) {}

        if (!silent) {
          this.showToast(`L'app è aggiornata all'ultima versione (v${APP_VERSION})!`, "success");
        }
      }
    } catch (err) {
      console.warn("[UpdateManager] Errore verifica aggiornamenti:", err);
      if (!silent) {
        this.showToast("Connessione verificata: nessuna nuova versione.", "info");
      }
    }
  }

  showUpdateBanner(newVersion) {
    let banner = document.getElementById("app-update-banner");
    if (!banner) {
      banner = document.createElement("div");
      banner.id = "app-update-banner";
      banner.className = "fixed top-0 left-0 right-0 z-50 bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-500 text-blue-950 font-bold px-3 py-2 text-xs shadow-2xl flex items-center justify-between border-b border-amber-600/30";
      banner.innerHTML = `
        <div class="flex items-center gap-2 truncate">
          <svg class="w-4 h-4 flex-shrink-0 animate-spin" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"/></svg>
          <span class="truncate">È disponibile una nuova versione del Torneo Momy${newVersion ? ' (' + newVersion + ')' : ''}!</span>
        </div>
        <button onclick="try{sessionStorage.clear();}catch(e){} window.location.reload(true)" class="bg-slate-950 text-yellow-400 hover:text-white px-3 py-1 rounded-lg text-[11px] font-black uppercase tracking-wider ml-2 flex-shrink-0 shadow transition cursor-pointer">
          Aggiorna ora
        </button>
      `;
      document.body.prepend(banner);
    } else {
      banner.classList.remove("hidden");
    }
  }

  bindEvents() {
    // Navigazione Tab
    document.querySelectorAll(".nav-tab-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        this.switchTab(btn.dataset.tab);
      });
    });

    // Form di Login con Password
    const loginForm = document.getElementById("login-form");
    if (loginForm) {
      loginForm.addEventListener("submit", (e) => {
        e.preventDefault();
        this.handleLogin();
      });
    }

    // Form di Nuova Registrazione
    const registerForm = document.getElementById("register-form");
    if (registerForm) {
      registerForm.addEventListener("submit", (e) => {
        e.preventDefault();
        this.handleRegister();
      });
    }

    // Form Giocatore
    const playerForm = document.getElementById("player-form");
    if (playerForm) {
      playerForm.addEventListener("submit", (e) => {
        e.preventDefault();
        this.handleSavePlayer();
      });
    }

    // Form Risultato Partita Tabellone
    const matchScoreForm = document.getElementById("match-score-form");
    if (matchScoreForm) {
      matchScoreForm.addEventListener("submit", (e) => {
        e.preventDefault();
        this.handleSaveMatchScore();
      });
    }

    // Form Risultato Partita Girone
    const groupMatchForm = document.getElementById("group-match-form");
    if (groupMatchForm) {
      groupMatchForm.addEventListener("submit", (e) => {
        e.preventDefault();
        this.handleSaveGroupMatchScore();
      });
    }

    // Form Recupera Password (Step 1 e Step 2)
    const forgotStep1 = document.getElementById("forgot-step1-form");
    if (forgotStep1) {
      forgotStep1.addEventListener("submit", (e) => {
        e.preventDefault();
        this.handleRequestPasswordReset();
      });
    }

    const forgotStep2 = document.getElementById("forgot-step2-form");
    if (forgotStep2) {
      forgotStep2.addEventListener("submit", (e) => {
        e.preventDefault();
        this.handleVerifyResetCode();
      });
    }

    // Calcolo automatico della categoria al cambio della data di nascita
    const hookBirthdateCategory = (birthdateId, categorySelectId) => {
      const bEl = document.getElementById(birthdateId);
      const cEl = document.getElementById(categorySelectId);
      if (bEl && cEl) {
        bEl.addEventListener("change", (e) => {
          if (categorySelectId === "register-category-select") {
            return;
          }
          if (categorySelectId.includes("account") && !this.isAdmin) {
            return;
          }
          // Regola ferma: una volta che la categoria/classifica è assegnata non deve cambiare mai!
          // Non sovrascrivere se il selettore ha già una categoria valida diversa da "Da Assegnare"
          if (cEl.value && cEl.value !== "Da Assegnare" && TournamentManager.CATEGORIES.includes(cEl.value)) {
            return;
          }
          const val = e.target.value;
          if (val) {
            const year = new Date(val).getFullYear();
            if (year >= 2014) cEl.value = "Pre Agonistica U12";
            else if (year >= 2012) cEl.value = "Pre Agonistica";
            else cEl.value = "SAT";
          }
        });
      }
    };

    hookBirthdateCategory("player-birthdate-input", "player-category-select");
    hookBirthdateCategory("account-birthdate-input", "account-category-select");
    hookBirthdateCategory("account-page-birthdate-input", "account-page-category-select");
    hookBirthdateCategory("admin-account-birthdate-input", "admin-account-category-select");

    // Form Personalizzazione Profilo Account
    const accountForm = document.getElementById("account-profile-form");
    if (accountForm) {
      accountForm.addEventListener("submit", (e) => {
        e.preventDefault();
        this.handleSaveAccountProfile();
      });
    }

    // Form Programmazione Match Calendario (Admin)
    const scheduleMatchForm = document.getElementById("schedule-match-form");
    if (scheduleMatchForm) {
      scheduleMatchForm.addEventListener("submit", (e) => {
        e.preventDefault();
        this.handleSaveScheduleMatch();
      });
    }

    // Form Gestione Account (Admin)
    const adminAccountForm = document.getElementById("admin-account-form");
    if (adminAccountForm) {
      adminAccountForm.addEventListener("submit", (e) => {
        e.preventDefault();
        this.handleSaveAdminAccount();
      });
    }

    // Ricerca live atleti
    const searchInput = document.getElementById("search-input");
    if (searchInput) {
      searchInput.addEventListener("input", (e) => {
        this.searchQuery = e.target.value.toLowerCase().trim();
        this.renderPlayersView();
      });
    }

    // Ricerca live account nel modale di selezione
    const selAccSearch = document.getElementById("select-account-search-input");
    if (selAccSearch) {
      selAccSearch.addEventListener("input", (e) => {
        this.selectAccountSearchQuery = e.target.value.toLowerCase().trim();
        this.renderSelectExistingAccountsList();
      });
    }

    // Chiusura finestre cliccando sul backdrop scuro esterno
    document.querySelectorAll(".modal-backdrop").forEach(backdrop => {
      backdrop.addEventListener("click", (e) => {
        if (e.target === backdrop) {
          this.closeModal(backdrop.id);
        }
      });
    });

    // Chiusura finestre con tasto Esc
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        const openModals = Array.from(document.querySelectorAll(".modal-backdrop:not(.hidden)"));
        if (openModals.length > 0) {
          const topModal = openModals[openModals.length - 1];
          this.closeModal(topModal.id);
        }
      }
    });
  }

  // ==========================================
  // GESTIONE AUTENTICAZIONE, PASSWORD & BIOMETRICA
  // ==========================================
  togglePasswordVisibility(inputId, btn) {
    const input = document.getElementById(inputId);
    if (!input) return;
    const isPassword = input.type === "password";
    input.type = isPassword ? "text" : "password";
    if (btn) {
      const showIcon = btn.querySelector(".eye-icon-show");
      const hideIcon = btn.querySelector(".eye-icon-hide");
      if (showIcon && hideIcon) {
        if (isPassword) {
          showIcon.classList.add("hidden");
          hideIcon.classList.remove("hidden");
        } else {
          showIcon.classList.remove("hidden");
          hideIcon.classList.add("hidden");
        }
      }
    }
  }

  toggleTablePassword() {
    this.showToast("Le password degli account sono protette e private per la privacy.", "info");
  }

  switchAuthMode(mode) {
    this.authMode = mode;
    const tabLogin = document.getElementById("tab-auth-login");
    const tabRegister = document.getElementById("tab-auth-register");
    const secLogin = document.getElementById("auth-section-login");
    const secRegister = document.getElementById("auth-section-register");
    const secForgot = document.getElementById("auth-section-forgot");

    if (!tabLogin || !tabRegister || !secLogin || !secRegister) return;

    if (mode === "register") {
      tabRegister.className = "flex-1 py-2.5 text-center border-b-2 border-blue-600 text-blue-700 font-bold transition";
      tabLogin.className = "flex-1 py-2.5 text-center border-b-2 border-transparent text-gray-500 hover:text-gray-800 transition";
      secLogin.classList.add("hidden");
      if (secForgot) secForgot.classList.add("hidden");
      secRegister.classList.remove("hidden");
      setTimeout(() => {
        const fn = document.getElementById("register-firstname-input");
        if (fn) fn.focus();
      }, 100);
    } else if (mode === "forgot") {
      tabLogin.className = "flex-1 py-2.5 text-center border-b-2 border-transparent text-gray-500 hover:text-gray-800 transition";
      tabRegister.className = "flex-1 py-2.5 text-center border-b-2 border-transparent text-gray-500 hover:text-gray-800 transition";
      secLogin.classList.add("hidden");
      secRegister.classList.add("hidden");
      if (secForgot) secForgot.classList.remove("hidden");
      this.resetForgotStep();
    } else {
      tabLogin.className = "flex-1 py-2.5 text-center border-b-2 border-blue-600 text-blue-700 font-bold transition";
      tabRegister.className = "flex-1 py-2.5 text-center border-b-2 border-transparent text-gray-500 hover:text-gray-800 transition";
      secRegister.classList.add("hidden");
      if (secForgot) secForgot.classList.add("hidden");
      secLogin.classList.remove("hidden");
      setTimeout(() => {
        const em = document.getElementById("login-email-input");
        if (em) em.focus();
      }, 100);
    }
  }

  resetForgotStep() {
    this.isSendingResetEmail = false;
    const step1 = document.getElementById("forgot-step-1");
    const step2 = document.getElementById("forgot-step-2");
    if (step1) step1.classList.remove("hidden");
    if (step2) step2.classList.add("hidden");
    const btn = document.getElementById("btn-request-reset-code");
    const label = document.getElementById("btn-request-reset-label");
    if (btn) {
      btn.disabled = false;
      btn.classList.remove("opacity-50", "cursor-not-allowed");
    }
    if (label) label.textContent = "Invia Codice di Verifica via Email";
    const em = document.getElementById("forgot-email-input");
    if (em) {
      if (!em.value && this.user && this.user.email && this.user.email !== "ospite@torneo.it") {
        em.value = this.user.email;
      }
      setTimeout(() => em.focus(), 100);
    }
  }

  async handleRequestPasswordReset() {
    if (this.isSendingResetEmail) return;

    const emailInput = document.getElementById("forgot-email-input");
    const email = emailInput ? emailInput.value.trim().toLowerCase() : "";

    if (!email) {
      alert("Inserisci l'indirizzo email del tuo account.");
      return;
    }

    const accounts = this.loadAccounts();
    const account = accounts[email];

    if (!account) {
      alert(`Nessun account registrato con l'indirizzo "${email}".\n\nVerifica l'indirizzo digitato o procedi con una nuova registrazione.`);
      return;
    }

    this.isSendingResetEmail = true;

    // Genera codice di verifica sicuro a 6 cifre
    const code = Math.floor(100000 + Math.random() * 900000).toString();
    this.pendingPasswordReset = {
      email: email,
      code: code,
      expiresAt: Date.now() + 15 * 60 * 1000 // Scadenza 15 minuti
    };
    try {
      localStorage.setItem("torneo_momy_pending_reset", JSON.stringify(this.pendingPasswordReset));
    } catch (e) {}

    // Stato visivo di caricamento
    const btn = document.getElementById("btn-request-reset-code");
    const label = document.getElementById("btn-request-reset-label");
    if (btn) {
      btn.disabled = true;
      btn.classList.add("opacity-50", "cursor-not-allowed");
    }
    if (label) label.textContent = "Invio codice in corso...";

    const athleteName = account ? `${account.firstName || ''} ${account.lastName || ''}`.trim() || 'Atleta' : 'Atleta';

    // Invio effettivo email via API FormSubmit (una sola email con codice)
    try {
      await fetch(`https://formsubmit.co/ajax/${encodeURIComponent(email)}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Accept": "application/json"
        },
        body: JSON.stringify({
          _subject: `Codice di Verifica Password Torneo Momy: ${code}`,
          _template: "table",
          _captcha: "false",
          atleta: athleteName,
          email_account: email,
          codice_di_verifica: code,
          validita: "15 minuti",
          messaggio: `Ciao ${athleteName}, hai richiesto il reset della password del tuo account per il Torneo Momy 26/27. Inserisci il codice ${code} per impostare la nuova password.`
        })
      });
    } catch (err) {
      console.warn("Invio FormSubmit non riuscito o bloccato da CORS/file://", err);
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.classList.remove("opacity-50", "cursor-not-allowed");
      }
      if (label) label.textContent = "Invia Codice di Verifica via Email";
      this.isSendingResetEmail = false;
    }

    // Passa a Step 2 (SENZA mostrare il codice sul sito)
    const step1 = document.getElementById("forgot-step-1");
    const step2 = document.getElementById("forgot-step-2");
    if (step1) step1.classList.add("hidden");
    if (step2) step2.classList.remove("hidden");

    const sentEmailLabel = document.getElementById("forgot-sent-email-label");
    if (sentEmailLabel) sentEmailLabel.textContent = email;

    const hiddenUsername = document.getElementById("forgot-hidden-username");
    if (hiddenUsername) hiddenUsername.value = email;

    const codeInput = document.getElementById("forgot-code-input");
    if (codeInput) {
      codeInput.value = "";
      setTimeout(() => codeInput.focus(), 150);
    }

    this.showToast(`Email con codice inviata a ${email}! Controlla la tua casella di posta.`, "success", 6000);
  }

  handleVerifyResetCode() {
    if (!this.pendingPasswordReset || !this.pendingPasswordReset.code) {
      alert("Nessuna richiesta di reset password attiva. Richiedi prima un nuovo codice.");
      this.resetForgotStep();
      return;
    }

    if (Date.now() > this.pendingPasswordReset.expiresAt) {
      alert("Il codice di verifica è scaduto (validità 15 minuti). Richiedine uno nuovo.");
      this.resetForgotStep();
      return;
    }

    const codeInput = document.getElementById("forgot-code-input");
    const newPasswordInput = document.getElementById("forgot-new-password-input");
    const confirmPasswordInput = document.getElementById("forgot-confirm-password-input");

    const enteredCode = (codeInput ? codeInput.value : "").trim();
    const newPassword = newPasswordInput ? newPasswordInput.value : "";
    const confirmPassword = confirmPasswordInput ? confirmPasswordInput.value : "";

    if (!enteredCode || enteredCode !== this.pendingPasswordReset.code) {
      alert("Il codice di verifica inserito non è corretto. Controlla l'email ricevuta (anche nella cartella Spam).");
      return;
    }

    if (!newPassword || newPassword.length < 4) {
      alert("La nuova password deve contenere almeno 4 caratteri.");
      return;
    }

    if (newPassword !== confirmPassword) {
      alert("Le due password inserite non coincidono.");
      return;
    }

    const email = this.pendingPasswordReset.email;
    const accounts = this.loadAccounts();
    const account = accounts[email];

    if (!account) {
      alert(`Account non trovato per ${email}.`);
      return;
    }

    // Aggiorna password salvata
    account.password = newPassword;
    accounts[email] = account;
    this.saveAccounts(accounts);
    this.pushSingleAccountToFirebase(email, account);

    // Rimuove richiesta pendente
    this.pendingPasswordReset = null;
    try {
      localStorage.removeItem("torneo_momy_pending_reset");
    } catch (e) {}

    // Login automatico
    this.saveUser(account);

    // Supporto al gestore password del browser (iCloud Keychain, Chrome, Edge)
    if (window.PasswordCredential && navigator.credentials && navigator.credentials.store) {
      try {
        const cred = new PasswordCredential({
          id: email,
          password: newPassword,
          name: account.name || email
        });
        navigator.credentials.store(cred).catch(() => {});
      } catch (e) {}
    }

    setTimeout(() => {
      this.closeModal("modal-login");
    }, 150);
    this.showToast(`Password reimpostata con successo! Benvenuto, ${account.firstName || 'Atleta'}!`, "success");
  }

  handleRegister() {
    const firstName = document.getElementById("register-firstname-input").value.trim();
    const lastName = document.getElementById("register-lastname-input").value.trim();
    const email = document.getElementById("register-email-input").value.trim().toLowerCase();
    const password = document.getElementById("register-password-input").value;
    const birthDate = document.getElementById("register-birthdate-input").value.trim();
    const ranking = document.getElementById("register-ranking-input").value.trim() || "NC";

    if (!firstName || !lastName) {
      alert("Inserisci sia il Nome che il Cognome.");
      return;
    }
    if (!email) {
      alert("Inserisci un indirizzo email valido.");
      return;
    }
    if (!password || password.length < 4) {
      alert("La password deve contenere almeno 4 caratteri.");
      return;
    }
    if (!birthDate) {
      alert("Inserisci la data di nascita.");
      return;
    }

    const isAdmin = isUserAdmin(email);

    const accounts = this.loadAccounts();

    // CONTROLLO UNICITÀ EMAIL: non possono esistere due o più account con la stessa mail
    if (accounts[email]) {
      alert(`Attenzione: un account con l'indirizzo email "${email}" risulta già registrato.\n\nNon possono esistere due o più account con la stessa mail. Se è il tuo account, effettua l'accesso inserendo la password, oppure usa "Password dimenticata?" per recuperarla.`);
      this.switchAuthMode("login");
      const loginEmail = document.getElementById("login-email-input");
      if (loginEmail) loginEmail.value = email;
      return;
    }

    // Se l'atleta era già stato inserito nel torneo dall'amministrazione, eredita la categoria ufficiale e associa l'atleta
    let category = "Da Assegnare";
    let matchedPlayer = null;
    if (!isAdmin && this.state.players) {
      const cleanEmail = email.toLowerCase().trim();
      const cleanFn = firstName.toLowerCase().trim();
      const cleanLn = lastName.toLowerCase().trim();
      matchedPlayer = this.state.players.find(p => {
        const pEmail = (p.email || p.userId || "").toLowerCase().trim();
        if (pEmail && pEmail === cleanEmail) return true;
        const pFn = (p.firstName || (p.name ? p.name.split(" ")[0] : "")).toLowerCase().trim();
        const pLn = (p.lastName || (p.name ? p.name.split(" ").slice(1).join(" ") : "")).toLowerCase().trim();
        return (cleanFn && cleanLn && pFn && pLn && cleanFn === pFn && cleanLn === pLn);
      });
      if (matchedPlayer && matchedPlayer.category && TournamentManager.CATEGORIES.includes(matchedPlayer.category)) {
        category = matchedPlayer.category;
      }
    }

    const accountObj = {
      firstName,
      lastName,
      name: `${firstName} ${lastName}`.trim(),
      email,
      password,
      birthDate,
      ranking,
      category,
      role: isAdmin ? "admin" : "player",
      biometricsEnabled: false
    };

    accounts[email] = accountObj;
    this.saveAccounts(accounts);
    this.pushSingleAccountToFirebase(email, accountObj);
    localStorage.setItem(LAST_EMAIL_KEY, email);

    // Se l'atleta era già stato inserito nel torneo dall'amministrazione, aggiorna anagrafica e collega l'email
    if (!isAdmin && matchedPlayer) {
      matchedPlayer.email = email;
      matchedPlayer.userId = email;
      matchedPlayer.firstName = firstName;
      matchedPlayer.lastName = lastName;
      matchedPlayer.name = accountObj.name;
      matchedPlayer.birthDate = birthDate;
      matchedPlayer.ranking = ranking;
      this.tournamentManager.ensureCategories();
      this.saveState();
      this.pushStateToFirebase(this.state);
    }

    if (!isAdmin && category && TournamentManager.CATEGORIES.includes(category)) {
      this.selectedCategory = category;
    }

    this.saveUser(accountObj);

    // Supporto al gestore password del browser (iCloud Keychain, Chrome, Edge)
    if (window.PasswordCredential && navigator.credentials && navigator.credentials.store) {
      try {
        const cred = new PasswordCredential({
          id: email,
          password: password,
          name: accountObj.name || email
        });
        navigator.credentials.store(cred).catch(() => {});
      } catch (e) {}
    }

    setTimeout(() => {
      this.closeModal("modal-login");
    }, 150);

    if (isAdmin) {
      this.showToast("Benvenuto Amministratore!", "success");
    } else {
      this.showToast(`Benvenuto ${accountObj.name}! Account creato con successo. La categoria di gara verrà assegnata dall'amministrazione.`, "success", 6000);
    }
  }

  handleLogin() {
    const email = document.getElementById("login-email-input").value.trim().toLowerCase();
    const password = document.getElementById("login-password-input").value;

    if (!email) {
      alert("Inserisci l'indirizzo email.");
      return;
    }
    if (!password) {
      alert("Inserisci la password.");
      return;
    }

    const accounts = this.loadAccounts();
    let account = accounts[email];

    // Se è la mail admin e non ha ancora account locale salvato, inizializzala
    const isAdmin = isUserAdmin(email);
    if (!account && isAdmin) {
      const isAlessia = email === "alessia.ditullio1996@gmail.com";
      account = {
        firstName: isAlessia ? "Alessia" : "Luca",
        lastName: isAlessia ? "Di Tullio" : "Barcello",
        name: isAlessia ? "Alessia Di Tullio" : "Barcello Luca",
        email: email,
        password: password,
        birthDate: isAlessia ? "1996-01-01" : "2002-01-01",
        ranking: isAlessia ? "NC" : "4.1",
        role: "admin",
        biometricsEnabled: false
      };
      accounts[email] = account;
      this.saveAccounts(accounts);
      this.pushSingleAccountToFirebase(email, account);
    }

    if (!account) {
      if (confirm(`Nessun account registrato con l'email ${email}. Vuoi registrarti adesso?`)) {
        this.switchAuthMode("register");
        const regEmail = document.getElementById("register-email-input");
        const regPass = document.getElementById("register-password-input");
        if (regEmail) regEmail.value = email;
        if (regPass) regPass.value = password;
      }
      return;
    }

    if (account.password && account.password !== password) {
      alert(`Password errata per l'account "${email}".\n\nPuoi visualizzare la password digitata cliccando sull'icona con l'occhio, oppure reimpostarla tramite il link "Password dimenticata?".`);
      return;
    }

    localStorage.setItem(LAST_EMAIL_KEY, email);
    this.saveUser(account);
    this.pushSingleAccountToFirebase(email, account);

    if (!isAdmin) {
      this.userHasManuallyChangedCategory = false;
      const userCat = this.getUserCategory();
      if (userCat && TournamentManager.CATEGORIES.includes(userCat)) {
        this.selectedCategory = userCat;
      }
    }

    // Supporto al gestore password del browser (iCloud Keychain, Chrome, Edge)
    if (window.PasswordCredential && navigator.credentials && navigator.credentials.store) {
      try {
        const cred = new PasswordCredential({
          id: email,
          password: password,
          name: account.name || email
        });
        navigator.credentials.store(cred).catch(() => {});
      } catch (e) {}
    }

    setTimeout(() => {
      this.closeModal("modal-login");
    }, 150);

    if (account.role === "admin") {
      this.showToast("Accesso Amministratore confermato!", "success");
    } else {
      this.showToast(`Bentornato ${account.name}!`, "success");
    }
  }

  async loginWithBiometrics() {
    // Face ID / Biometrico non attivo: si utilizza l'autofill / password salvata nativa
  }

  loginAsGuest() {
    const userObj = {
      email: "ospite@torneo.it",
      firstName: "Spettatore",
      lastName: "",
      name: "Spettatore",
      birthDate: "",
      ranking: "NC",
      role: "player"
    };
    this.saveUser(userObj);
    this.closeModal("modal-login");
    this.showToast("Accesso come Spettatore (Sola lettura)", "info");
  }

  openLoginModal(defaultMode = null) {
    const accounts = this.loadAccounts();
    const hasAccounts = Object.keys(accounts).length > 0;
    const lastEmail = localStorage.getItem(LAST_EMAIL_KEY);

    // Pre-popola l'email dell'ultimo utente
    const emailInput = document.getElementById("login-email-input");
    if (emailInput) {
      emailInput.value = lastEmail || (this.user && this.user.email !== "ospite@torneo.it" ? this.user.email : "");
    }
    const passInput = document.getElementById("login-password-input");
    if (passInput) {
      passInput.value = "";
      passInput.type = "password";
    }

    const mode = defaultMode || (hasAccounts ? "login" : "register");
    this.openModal("modal-login");
    this.switchAuthMode(mode);
  }

  renderUserBadge() {
    const headerAvatar = document.getElementById("header-avatar-circle");
    const accountLabel = document.getElementById("header-account-label");
    const navAccountLabel = document.getElementById("nav-account-label");

    // Gestione Tasto e Banner "Vista Utente (Non Admin)"
    const toggleViewBtn = document.getElementById("btn-toggle-view-user");
    const viewBanner = document.getElementById("banner-view-as-user");

    if (this.isRealAdmin) {
      if (toggleViewBtn) {
        toggleViewBtn.classList.remove("hidden");
        if (this.viewAsUser) {
          toggleViewBtn.className = "text-xs px-3 py-1.5 rounded-xl transition flex items-center gap-1.5 cursor-pointer shadow-sm font-black bg-amber-400 text-slate-950 hover:bg-amber-300 border border-amber-500";
          toggleViewBtn.title = "Stai visualizzando come Utente (non-admin). Clicca per tornare a Vista Admin";
          toggleViewBtn.innerHTML = `
            <svg class="w-3.5 h-3.5 text-slate-950" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/>
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"/>
            </svg>
            <span>Vista Utente</span>
          `;
        } else {
          toggleViewBtn.className = "text-xs px-3 py-1.5 rounded-xl transition flex items-center gap-1.5 cursor-pointer shadow-sm font-black bg-emerald-500 text-slate-950 hover:bg-emerald-400 border border-emerald-400";
          toggleViewBtn.title = "Stai visualizzando come Amministratore. Clicca per passare a Vista Utente";
          toggleViewBtn.innerHTML = `
            <svg class="w-3.5 h-3.5 text-slate-950" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"/>
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/>
            </svg>
            <span>Vista Admin</span>
          `;
        }
      }
      if (viewBanner) {
        viewBanner.classList.toggle("hidden", !this.viewAsUser);
      }
    } else {
      if (toggleViewBtn) toggleViewBtn.classList.add("hidden");
      if (viewBanner) viewBanner.classList.add("hidden");
    }

    const adminNavTab = document.getElementById("nav-tab-admin-accounts");
    const mobileAdminNavTab = document.getElementById("mobile-tab-admin-accounts");
    const isShowingAdminTab = this.isAdmin && !this.viewAsUser;
    if (adminNavTab) {
      if (isShowingAdminTab) {
        adminNavTab.classList.remove("hidden");
        const accountsCount = Object.keys(this.loadAccounts()).length;
        const badge = document.getElementById("nav-admin-accounts-badge");
        if (badge) badge.textContent = accountsCount;
      } else {
        adminNavTab.classList.add("hidden");
        if (this.currentTab === "admin-accounts" || this.currentTab === "players") {
          this.switchTab("groups");
        }
      }
    }
    if (mobileAdminNavTab) {
      if (isShowingAdminTab) {
        mobileAdminNavTab.classList.remove("hidden");
        mobileAdminNavTab.classList.add("flex");
      } else {
        mobileAdminNavTab.classList.add("hidden");
        mobileAdminNavTab.classList.remove("flex");
      }
    }

    if (!this.user || this.user.email === "ospite@torneo.it") {
      if (headerAvatar) {
        headerAvatar.innerHTML = `
          <svg class="w-3.5 h-3.5 text-blue-950" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"/>
          </svg>
        `;
      }
      if (accountLabel) {
        accountLabel.textContent = "Profilo";
      }
      if (navAccountLabel) {
        navAccountLabel.textContent = "Profilo";
      }
      this.updateScheduleBadge();
      return;
    }

    const avatarHtml = this.getAvatarMarkup(this.user, "w-6 h-6", "text-[10px]");
    if (headerAvatar) {
      headerAvatar.innerHTML = avatarHtml;
    }

    if (accountLabel) {
      const displayName = this.user.firstName || (this.user.name ? this.user.name.split(" ")[0] : "Profilo");
      accountLabel.textContent = displayName;
    }

    if (navAccountLabel) {
      const displayName = this.user.firstName || "Profilo";
      navAccountLabel.textContent = displayName;
    }

    this.updateScheduleBadge();
  }

  getCurrentPlayer() {
    if (!this.user) return null;
    const email = (this.user.email || "").toLowerCase().trim();
    const fullName = (this.user.name || `${this.user.firstName || ''} ${this.user.lastName || ''}`).toLowerCase().trim();
    const firstName = (this.user.firstName || "").toLowerCase().trim();
    const lastName = (this.user.lastName || "").toLowerCase().trim();

    return (this.state?.players || []).find(p => {
      if (p.userId && p.userId.toLowerCase().trim() === email) return true;
      if (p.email && p.email.toLowerCase().trim() === email) return true;
      const pName = (p.name || "").toLowerCase().trim();
      if (pName && fullName && pName === fullName) return true;
      if (firstName && lastName && pName.includes(firstName) && pName.includes(lastName)) return true;
      return false;
    }) || null;
  }

  // Restituisce la categoria ufficiale dell'utente collegato
  getUserCategory() {
    if (!this.user) return null;
    const cp = this.getCurrentPlayer();
    if (cp && cp.category && TournamentManager.CATEGORIES.includes(cp.category)) {
      return cp.category;
    }
    if (this.user.category && TournamentManager.CATEGORIES.includes(this.user.category)) {
      return this.user.category;
    }
    const cleanEmail = (this.user.email || "").toLowerCase().trim();
    const acc = cleanEmail ? ((this.accounts && this.accounts[cleanEmail]) || (this.loadAccounts && this.loadAccounts()[cleanEmail])) : null;
    if (acc && acc.category && TournamentManager.CATEGORIES.includes(acc.category)) {
      return acc.category;
    }
    return null;
  }

  getPendingScheduleMatchesForUser() {
    // Le proposte non vengono più usate: orari e campi sono ufficiali e definitivi
    return [];
  }

  updateScheduleBadge() {
    const badge = document.getElementById("schedule-nav-badge");
    const mobileBadge = document.getElementById("mobile-schedule-nav-badge");
    // Per gli admin evidenziamo il numero di partite ancora da assegnare
    if (this.isAdmin && !this.viewAsUser) {
      const allMatches = this.getAllMatches();
      const unscheduled = allMatches.filter(x => !x.match.dateTime);
      if (unscheduled.length > 0) {
        if (badge) {
          badge.textContent = `${unscheduled.length}`;
          badge.title = `${unscheduled.length} incontri da programmare`;
          badge.classList.remove("hidden");
        }
        if (mobileBadge) {
          mobileBadge.textContent = `${unscheduled.length}`;
          mobileBadge.classList.remove("hidden");
        }
        return;
      }
    }
    if (badge) badge.classList.add("hidden");
    if (mobileBadge) mobileBadge.classList.add("hidden");
  }

  getAvatarMarkup(user, sizeClass = "w-6 h-6", textClass = "text-xs") {
    if (!user) return "";
    if (user.photoUrl) {
      return `<img src="${user.photoUrl}" alt="Avatar" class="${sizeClass} rounded-full object-cover">`;
    }
    const initials = (user.firstName ? user.firstName[0] : "") + (user.lastName ? user.lastName[0] : (user.name ? user.name[0] : "U"));
    return `<span class="${textClass} font-black uppercase text-blue-950">${initials || 'U'}</span>`;
  }

  // ==========================================
  // GESTIONE PROFILO ACCOUNT
  // ==========================================
  openAccountPage() {
    this.switchTab("account");
    this.scrollToTop();
  }

  openAccountModal() {
    this.openAccountPage();
  }

  renderAccountAvatarPreview() {
    const containers = [
      document.getElementById("account-avatar-preview"),
      document.getElementById("account-page-avatar-preview"),
      document.getElementById("account-page-form-avatar-preview")
    ].filter(Boolean);

    if (containers.length === 0 || !this.user) return;

    let content = "";
    if (this.user.photoUrl) {
      content = `<img src="${this.user.photoUrl}" alt="Avatar" class="w-full h-full object-cover rounded-2xl">`;
    } else {
      const initials = (this.user.firstName ? this.user.firstName[0] : "") + (this.user.lastName ? this.user.lastName[0] : (this.user.name ? this.user.name[0] : "U"));
      content = `<span class="text-2xl font-black uppercase text-yellow-300">${initials || 'U'}</span>`;
    }

    containers.forEach(c => {
      c.innerHTML = content;
    });
  }

  handlePhotoUpload(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      alert("Seleziona un file immagine valido.");
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      if (!this.user) return;
      this.user.photoUrl = e.target.result;
      delete this.user.presetAvatar;
      this.renderAccountAvatarPreview();
      this.renderUserBadge();
      this.showToast("Foto caricata! Clicca 'Salva Modifiche' per confermare.", "info");
    };
    reader.readAsDataURL(file);
  }

  removeAccountPhoto() {
    if (!this.user) return;
    delete this.user.photoUrl;
    delete this.user.presetAvatar;
    this.renderAccountAvatarPreview();
    this.renderUserBadge();
    this.showToast("Foto rimossa.", "info");
  }

  handleSaveAccountProfile() {
    if (!this.user) return;

    const fnEl = document.getElementById("account-page-firstname-input") || document.getElementById("account-firstname-input");
    const lnEl = document.getElementById("account-page-lastname-input") || document.getElementById("account-lastname-input");
    const bdEl = document.getElementById("account-page-birthdate-input") || document.getElementById("account-birthdate-input");
    const rkEl = document.getElementById("account-page-ranking-input") || document.getElementById("account-ranking-input");
    const catEl = document.getElementById("account-page-category-select") || document.getElementById("account-category-select");
    const npEl = document.getElementById("account-page-newpassword-input") || document.getElementById("account-newpassword-input");
    const cpEl = document.getElementById("account-page-confirmpassword-input") || document.getElementById("account-confirmpassword-input");
    const bioEl = document.getElementById("account-page-biometrics-toggle") || document.getElementById("account-biometrics-toggle");

    const firstName = fnEl ? fnEl.value.trim() : "";
    const lastName = lnEl ? lnEl.value.trim() : "";
    const birthDate = bdEl ? bdEl.value.trim() : "";
    const ranking = rkEl ? rkEl.value.trim() : "NC";
    const category = (this.isAdmin && catEl) ? catEl.value : (this.user.category || this.tournamentManager.getPlayerCategory(this.user));
    const newPassword = npEl ? npEl.value : "";
    const confirmPassword = cpEl ? cpEl.value : "";
    const biometricsEnabled = bioEl ? bioEl.checked : (this.user.biometricsEnabled ?? false);

    if (!firstName || !lastName) {
      alert("Inserisci sia il Nome che il Cognome.");
      return;
    }
    if (!birthDate) {
      alert("Inserisci la Data di Nascita.");
      return;
    }

    if (newPassword) {
      if (newPassword.length < 4) {
        alert("La nuova password deve contenere almeno 4 caratteri.");
        return;
      }
      if (newPassword !== confirmPassword) {
        alert("Le due password non corrispondono.");
        return;
      }
    }

    const fullName = `${firstName} ${lastName}`.trim();

    this.user.firstName = firstName;
    this.user.lastName = lastName;
    this.user.name = fullName;
    this.user.birthDate = birthDate;
    this.user.ranking = ranking;
    this.user.category = category;
    this.user.biometricsEnabled = biometricsEnabled;
    if (newPassword) {
      this.user.password = newPassword;
    }

    // Aggiorna accounts
    const accounts = this.loadAccounts();
    const emailKey = this.user.email.toLowerCase();
    accounts[emailKey] = {
      ...(accounts[emailKey] || {}),
      ...this.user
    };
    this.saveAccounts(accounts);
    this.pushSingleAccountToFirebase(emailKey, accounts[emailKey]);
    this.saveUser(this.user);

    // Sincronizza nell'elenco iscritti
    const playerIdx = this.state.players.findIndex(p =>
      (p.userId && p.userId === this.user.email) ||
      (p.email && p.email.toLowerCase() === emailKey)
    );
    if (playerIdx !== -1) {
      this.state.players[playerIdx].firstName = firstName;
      this.state.players[playerIdx].lastName = lastName;
      this.state.players[playerIdx].name = fullName;
      this.state.players[playerIdx].birthDate = birthDate;
      this.state.players[playerIdx].ranking = ranking;
      this.state.players[playerIdx].category = category;
      if (this.user.photoUrl) this.state.players[playerIdx].photoUrl = this.user.photoUrl;
      this.tournamentManager.ensureCategories();
      this.saveState();
    } else if (this.user.role !== "admin") {
      const newPlayer = {
        id: `p-${Date.now()}`,
        firstName,
        lastName,
        name: fullName,
        birthDate,
        ranking,
        category,
        notes: "",
        email: emailKey,
        userId: emailKey,
        photoUrl: this.user.photoUrl || "",
        status: "confermato"
      };
      this.state.players.push(newPlayer);
      this.tournamentManager.ensureCategories();
      this.saveState();
    }

    this.closeModal("modal-account");
    this.renderUserBadge();
    if (this.currentTab === "account") {
      this.renderAccountView();
    } else {
      this.render();
    }
    this.showToast("Profilo aggiornato con successo!", "success");
  }

  handleSaveAccountProfilePage() {
    this.handleSaveAccountProfile();
  }

  formatDate(dateStr) {
    if (!dateStr) return "-";
    try {
      const parts = dateStr.split("-");
      if (parts.length === 3) {
        return `${parts[2]}/${parts[1]}/${parts[0]}`;
      }
      const d = new Date(dateStr);
      if (!isNaN(d.getTime())) {
        return d.toLocaleDateString("it-IT");
      }
      return dateStr;
    } catch (e) {
      return dateStr;
    }
  }

  // ==========================================
  // RESET SCROLL A INIZIO PAGINA
  // ==========================================
  scrollToTop() {
    try {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    } catch (e) {
      window.scrollTo(0, 0);
    }
    if (document.documentElement) document.documentElement.scrollTop = 0;
    if (document.body) document.body.scrollTop = 0;

    // Esegui anche nel frame successivo per garantire il posizionamento dopo il reflow del DOM
    requestAnimationFrame(() => {
      try {
        window.scrollTo({ top: 0, left: 0, behavior: "instant" });
      } catch (e) {
        window.scrollTo(0, 0);
      }
      if (document.documentElement) document.documentElement.scrollTop = 0;
      if (document.body) document.body.scrollTop = 0;
    });
  }

  // ==========================================
  // NAVIGAZIONE TAB (CLASSIFICA, CALENDARIO, TABELLONE, REGOLAMENTO)
  // ==========================================
  switchTab(tab) {
    // Se viene invocata la tab "players" (rimossa), reindirizza:
    if (tab === "players") {
      tab = (this.isAdmin && !this.viewAsUser) ? "admin-accounts" : "groups";
    }

    // Sicurezza: gli utenti standard e l'admin in preview utente non possono vedere tutti gli account
    if (tab === "admin-accounts" && (!this.isAdmin || this.viewAsUser)) {
      tab = "groups";
    }

    this.currentTab = tab;

    // Se si naviga in Calendario (schedule), resetta i filtri per vedere tutti gli incontri
    if (tab === "schedule") {
      this.scheduleCategoryFilter = "all";
      this.scheduleSearchQuery = "";
    }

    // Se si naviga in Classifica (groups) e l'utente è un atleta (non admin), posizionalo sulla sua categoria di default
    if (tab === "groups") {
      if (this.selectedCategory === "all" || this.selectedCategory === "Da Assegnare") {
        const myCat = this.getUserCategory();
        this.selectedCategory = (myCat && TournamentManager.CATEGORIES.includes(myCat) && !this.isAdmin)
          ? myCat
          : "Pre Agonistica U12";
      } else if (!this.isAdmin && !this.userHasManuallyChangedCategory) {
        const myCat = this.getUserCategory();
        if (myCat && TournamentManager.CATEGORIES.includes(myCat)) {
          this.selectedCategory = myCat;
        }
      }
    }

    document.querySelectorAll(".nav-tab-btn").forEach(btn => {
      if (btn.dataset.tab === tab) {
        btn.classList.add("border-blue-600", "text-blue-700", "bg-blue-50/70", "font-semibold");
        btn.classList.remove("border-transparent", "text-gray-600", "hover:text-gray-900");
      } else {
        btn.classList.remove("border-blue-600", "text-blue-700", "bg-blue-50/70", "font-semibold");
        btn.classList.add("border-transparent", "text-gray-600", "hover:text-gray-900");
      }
    });

    document.querySelectorAll(".mobile-nav-btn").forEach(btn => {
      if (btn.dataset.tab === tab) {
        btn.classList.add("text-yellow-400", "font-black");
        btn.classList.remove("text-gray-400");
      } else {
        btn.classList.remove("text-yellow-400", "font-black");
        btn.classList.add("text-gray-400");
      }
    });

    this.renderCategorySelector();
    this.renderTabContent();

    // Reset dello scroll sempre all'inizio della pagina
    this.scrollToTop();
  }

  // ==========================================
  // GESTIONE SELETTORE CATEGORIA (PRE AGONISTICA U12, PRE AGONISTICA, SAT)
  // ==========================================
  setCategory(cat) {
    if (cat === "SAT U14") cat = "SAT";
    this.userHasManuallyChangedCategory = true;
    this.selectedCategory = cat;
    this.renderCategorySelector();
    this.renderTabContent();
    this.scrollToTop();
  }

  renderCategorySelector() {
    const wrapper = document.getElementById("category-bar-wrapper");
    const allowedTabs = ["groups", "bracket"];
    const showBar = allowedTabs.includes(this.currentTab);
    if (wrapper) {
      wrapper.classList.toggle("hidden", !showBar);
    }
    if (!showBar) return;

    const container = document.getElementById("category-selector-buttons");
    if (!container) return;

    const cats = [
      { id: "all", label: "Tutte", full: "Tutte le Categorie" },
      { id: "Pre Agonistica U12", label: "Pre Ag. U12", full: "Pre Agonistica U12" },
      { id: "Pre Agonistica", label: "Pre Agonistica", full: "Pre Agonistica" },
      { id: "SAT", label: "SAT", full: "SAT" }
    ];

    const unassignedCount = this.state.players.filter(p => this.tournamentManager.getPlayerCategory(p) === "Da Assegnare").length;
    if (this.currentTab === "players" && unassignedCount > 0) {
      cats.push({ id: "Da Assegnare", label: "Da Assegnare", full: "In attesa di Assegnazione" });
    }

    const counts = { all: this.state.players.length, "Da Assegnare": unassignedCount };
    TournamentManager.CATEGORIES.forEach(c => {
      counts[c] = this.state.players.filter(p => this.tournamentManager.getPlayerCategory(p) === c).length;
    });

    // In Gironi "all" non è ammesso, ma in Tabellone "all" permette di visualizzare tutti i tabelloni divisi per categoria
    if (this.currentTab === "groups" && (this.selectedCategory === "all" || this.selectedCategory === "Da Assegnare")) {
      const myCat = this.getUserCategory();
      this.selectedCategory = (myCat && TournamentManager.CATEGORIES.includes(myCat) && !this.isAdmin)
        ? myCat
        : "Pre Agonistica U12";
    } else if (this.currentTab === "bracket" && this.selectedCategory === "Da Assegnare") {
      this.selectedCategory = "all";
    }

    let html = "";
    cats.forEach(c => {
      if (this.currentTab === "groups" && (c.id === "all" || c.id === "Da Assegnare")) {
        return;
      }
      if (this.currentTab === "bracket" && c.id === "Da Assegnare") {
        return;
      }

      const isActive = this.selectedCategory === c.id;
      const activeClass = isActive
        ? (c.id === "Da Assegnare"
            ? "bg-amber-400 text-amber-950 font-black shadow border-amber-300 ring-2 ring-amber-400/50"
            : "bg-yellow-400 text-blue-950 font-black shadow border-yellow-300 ring-2 ring-yellow-400/50")
        : (c.id === "Da Assegnare"
            ? "bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 font-bold border-amber-400/40"
            : "bg-white/10 hover:bg-white/20 text-white font-medium border-white/20");

      html += `
        <button type="button" onclick="app.setCategory('${c.id}')" class="px-2.5 py-1 rounded-lg text-xs border transition flex items-center gap-1.5 cursor-pointer ${activeClass}">
          <span>${c.label}</span>
          <span class="text-[10px] px-1.5 py-0.2 rounded-full font-bold ${isActive ? 'bg-blue-950 text-yellow-300' : 'bg-white/20 text-white'}">${counts[c.id] ?? 0}</span>
        </button>
      `;
    });

    container.innerHTML = html;

    const statusBadge = document.getElementById("category-status-indicator");
    if (statusBadge) {
      const activeObj = cats.find(c => c.id === this.selectedCategory) || cats[1];
      const count = counts[this.selectedCategory] ?? 0;
      statusBadge.innerHTML = `Categoria attiva: <span class="font-black text-yellow-400 uppercase tracking-wide ml-1">${activeObj.full}</span> <span class="text-white/70 ml-1">(${count} iscritti)</span>`;
    }
  }

  getCategoryBadgeMarkup(category) {
    const cat = category || "Da Assegnare";
    if (cat === "Pre Agonistica U12") {
      return `<span class="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold bg-indigo-100 text-indigo-900 border border-indigo-300">Pre Ag. U12</span>`;
    } else if (cat === "Pre Agonistica") {
      return `<span class="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold bg-purple-100 text-purple-900 border border-purple-300">Pre Agonistica</span>`;
    } else if (cat === "SAT" || cat === "SAT U14") {
      return `<span class="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-100 text-emerald-900 border border-emerald-300">SAT</span>`;
    } else if (cat === "Da Assegnare") {
      return `<span class="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-extrabold bg-amber-100 text-amber-900 border border-amber-300">Da Assegnare</span>`;
    }
    return `<span class="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-gray-100 text-gray-700 border border-gray-300">${cat}</span>`;
  }

  getCategoryFormatInfo(category) {
    const cat = category || "Pre Agonistica U12";
    const isPreAg = cat === "Pre Agonistica" || cat === "Pre Agonistica U12";
    if (isPreAg) {
      return {
        type: "pre_agonistica",
        durationText: "1 ora e mezza (90 min)",
        shortDuration: "1h 30m",
        formula: "Long-set ai 9 • Killer point sul 40 pari",
        summary: "Partita da 1h 30m (dopo 1h 30m la partita finisce) • Long-set ai 9 • Killer point sul 40 pari",
        badgeColor: "bg-purple-100 text-purple-900 border-purple-300"
      };
    } else {
      return {
        type: "sat",
        durationText: "1 ora (60 min)",
        shortDuration: "1h",
        formula: "1 ora suono campana • Killer point sul 40 pari",
        summary: "Partita da 1 ora (dopo 1 ora la partita finisce al suono della campana) • Killer point sul 40 pari",
        badgeColor: "bg-sky-100 text-sky-900 border-sky-300"
      };
    }
  }

  renderTabContent() {
    const tabPanels = ["players", "admin-accounts", "groups", "schedule", "bracket", "rules", "account"];
    tabPanels.forEach(tp => {
      const el = document.getElementById(`tab-panel-${tp}`);
      if (el) {
        if (tp === this.currentTab) {
          el.classList.remove("hidden");
        } else {
          el.classList.add("hidden");
        }
      }
    });

    switch (this.currentTab) {
      case "players":
        this.renderPlayersView();
        break;
      case "admin-accounts":
        this.renderAdminAccountsView(document.getElementById("admin-accounts-container"));
        break;
      case "groups":
        this.renderGroupsView();
        break;
      case "schedule":
        this.renderScheduleView();
        break;
      case "bracket":
        this.renderBracketView();
        break;
      case "rules":
        this.renderRulesView();
        break;
      case "account":
        this.renderAccountView();
        break;
    }
  }

  render() {
    this.tournamentManager.ensureCategories();
    this.tournamentManager.ensureGroups(this.selectedCategory === "all" ? "Pre Agonistica U12" : this.selectedCategory);

    this.renderUserBadge();
    this.renderCategorySelector();

    // Aggiorna contatore iscritti nell'header nav
    const playersCount = this.state.players.length;
    const navCount = document.getElementById("nav-players-count");
    if (navCount) navCount.textContent = playersCount;

    // Aggiorna badge totale account admin
    const adminBadge = document.getElementById("nav-admin-accounts-badge");
    if (adminBadge) {
      adminBadge.textContent = Object.keys(this.loadAccounts()).length;
    }

    this.updateScheduleBadge();

    this.renderTabContent();
  }

  // ==========================================
  // SEZIONE FASE A GIRONE UNICO PER CATEGORIA
  // ==========================================
  renderGroupsView() {
    const container = document.getElementById("groups-container");
    if (!container) return;

    // Se l'utente è un atleta (non admin) e non ha cambiato manualmente categoria, posizionalo sulla sua
    if (!this.isAdmin && !this.userHasManuallyChangedCategory) {
      const myCat = this.getUserCategory();
      if (myCat && TournamentManager.CATEGORIES.includes(myCat)) {
        this.selectedCategory = myCat;
      }
    }

    if (this.selectedCategory === "all" || this.selectedCategory === "Da Assegnare") {
      this.selectedCategory = "Pre Agonistica U12";
    }
    const cat = this.selectedCategory;
    const userCategory = this.getUserCategory();
    const formatInfo = this.getCategoryFormatInfo(cat);

    this.tournamentManager.ensureCategories();
    this.tournamentManager.ensureGroups(cat);

    const standings = this.tournamentManager.getGroupStandings("single", cat);
    const catGroup = this.state.categoryGroups[cat] || this.tournamentManager.ensureGroups(cat);
    const singleGroup = catGroup.single || catGroup.sinner;
    const matches = singleGroup.matches || [];

    const categoryPlayers = this.state.players.filter(p => this.tournamentManager.getPlayerCategory(p) === cat);
    const totalPlayersInCat = categoryPlayers.length;
    const totalInGroup = (singleGroup.playerIds || []).length;
    const completedMatchesCount = matches.filter(m => m.status === "completato").length;

    let html = `
      <div class="space-y-6">
        
        <!-- Banner Intestazione Girone Unico -->
        <div class="bg-gradient-to-r from-blue-950 via-blue-900 to-indigo-950 rounded-2xl p-4 sm:p-5 text-white shadow-md border border-blue-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-3 sm:gap-4">
          <div>
            <div class="flex items-center gap-2 mb-1 flex-wrap">
              <span class="w-2.5 h-2.5 rounded-full bg-yellow-400"></span>
              <span class="text-xs font-black uppercase tracking-wider text-yellow-300">Classifica Ufficiale • Categoria ${cat}</span>
              ${userCategory === cat ? `
                <span class="bg-yellow-400 text-blue-950 text-[10px] font-black px-2 py-0.5 rounded-full shadow-xs">La Tua Categoria</span>
              ` : (userCategory && TournamentManager.CATEGORIES.includes(userCategory) ? `
                <button type="button" onclick="app.setCategory('${userCategory}')" class="text-[10px] bg-yellow-400/20 hover:bg-yellow-400/30 text-yellow-300 font-bold px-2 py-0.5 rounded-full border border-yellow-400/40 transition cursor-pointer flex items-center gap-1">
                  <span>Vai alla tua categoria (${userCategory})</span>
                  <svg class="w-3 h-3 text-yellow-300" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/></svg>
                </button>
              ` : '')}
            </div>
            <h2 class="text-xl sm:text-2xl font-extrabold tracking-tight">Classifica Ufficiale (${cat})</h2>
          </div>
        </div>
    `;

    if (totalInGroup === 0) {
      html += `
        <div class="text-center py-16 bg-white rounded-2xl border border-gray-200 p-8 shadow-sm">
          <div class="w-14 h-14 bg-blue-50 border border-blue-200 text-blue-700 rounded-2xl flex items-center justify-center mx-auto mb-3 shadow-sm">
            <svg class="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z"/>
            </svg>
          </div>
          <h3 class="text-lg font-bold text-gray-800 mb-1">Girone Unico (${cat}) non ancora composto</h3>
          <p class="text-xs sm:text-sm text-gray-500 max-w-md mx-auto mb-6">
            ${totalPlayersInCat === 0
              ? `Nessun atleta è attualmente iscritto nella categoria <strong>${cat}</strong>. Inserisci atleti in questa categoria o seleziona un'altra categoria.`
              : `Ci sono attualmente <strong>${totalPlayersInCat}</strong> atleti iscritti nella categoria <strong>${cat}</strong>. Clicca sul pulsante qui sotto per generare il Girone Unico con tutti i partecipanti.`}
          </p>
          ${this.isAdmin && totalPlayersInCat >= 2 ? `
            <button onclick="app.handleAutoAssignGroups('${cat}')" class="bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs sm:text-sm px-5 py-2.5 rounded-xl shadow transition cursor-pointer">
              Genera Girone Unico (${totalPlayersInCat} Partecipanti ${cat})
            </button>
          ` : this.isAdmin ? `
            <button onclick="app.switchTab('admin-accounts')" class="bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs sm:text-sm px-5 py-2.5 rounded-xl shadow transition cursor-pointer">
              Vai a Tutti gli Account
            </button>
          ` : `
            <button onclick="app.switchTab('schedule')" class="bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs sm:text-sm px-5 py-2.5 rounded-xl shadow transition cursor-pointer">
              Vai al Calendario
            </button>
          `}
        </div>
      </div>
      `;
      container.innerHTML = html;
      return;
    }

    // Layout con Classifica a sinistra e Incontri a destra
    html += `
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        
        <!-- Colonna Sinistra: Classifica Ufficiale Girone Unico -->
        <div class="lg:col-span-7 space-y-4">
          <div class="bg-white rounded-2xl border border-blue-200 shadow-sm overflow-hidden flex flex-col">
            <div class="bg-gradient-to-r from-blue-900 to-blue-950 text-white p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-blue-900/60">
              <div class="flex items-center gap-3 min-w-0">
                <div class="w-10 h-10 rounded-xl bg-yellow-400 text-blue-950 flex items-center justify-center font-black text-sm shadow-sm flex-shrink-0">
                  <svg class="w-5 h-5 text-blue-950" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4M7.835 4.697a3.42 3.42 0 001.946-.806 3.42 3.42 0 014.438 0 3.42 3.42 0 001.946.806 3.42 3.42 0 013.138 3.138 3.42 3.42 0 00.806 1.946 3.42 3.42 0 010 4.438 3.42 3.42 0 00-.806 1.946 3.42 3.42 0 01-3.138 3.138 3.42 3.42 0 00-1.946.806 3.42 3.42 0 01-4.438 0 3.42 3.42 0 00-1.946-.806 3.42 3.42 0 01-3.138-3.138 3.42 3.42 0 00-.806-1.946 3.42 3.42 0 010-4.438 3.42 3.42 0 00.806-1.946 3.42 3.42 0 013.138-3.138z"/></svg>
                </div>
                <div class="min-w-0">
                  <h3 class="text-base sm:text-lg font-black tracking-tight truncate sm:whitespace-normal">Classifica Girone Unico (${cat})</h3>
                  <p class="text-[11px] text-blue-200">${standings.length} ${standings.length === 1 ? 'atleta' : 'atleti'} • Aggiornamento automatico in tempo reale</p>
                </div>
              </div>
              <span class="self-start sm:self-auto inline-flex items-center gap-1.5 bg-emerald-400 text-slate-950 text-[10.5px] font-black px-3 py-1 rounded-full shadow-xs whitespace-nowrap flex-shrink-0">
                <svg class="w-3.5 h-3.5 text-slate-950" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M5 13l4 4L19 7"/></svg>
                <span>Tutti al Tabellone Finale</span>
              </span>
            </div>

            <div class="p-4 sm:p-5 space-y-4">
              <div class="overflow-x-auto rounded-xl border border-gray-100 shadow-2xs">
                <table class="w-full min-w-[500px] text-left text-xs border-collapse">
                  <thead>
                    <tr class="bg-slate-50 text-gray-600 uppercase text-[10px] font-bold border-b border-gray-200">
                      <th class="py-2.5 px-2 text-center w-7">#</th>
                      <th class="py-2.5 px-2.5 whitespace-nowrap">Atleta (Cognome e Nome)</th>
                      <th class="py-2.5 px-2 text-center font-black text-blue-950 bg-blue-50/50 whitespace-nowrap" title="Punti">PT</th>
                      <th class="py-2.5 px-2 text-center text-gray-600 whitespace-nowrap" title="Partite Giocate">G</th>
                      <th class="py-2.5 px-2 text-center text-emerald-700 whitespace-nowrap" title="Vinte">V</th>
                      <th class="py-2.5 px-2 text-center text-amber-700 whitespace-nowrap" title="Pari">P</th>
                      <th class="py-2.5 px-2 text-center text-rose-700 whitespace-nowrap" title="Perse">S</th>
                      <th class="py-2.5 px-2 text-center text-gray-700 whitespace-nowrap" title="Game Vinti">GV</th>
                      <th class="py-2.5 px-2 text-center text-gray-700 whitespace-nowrap" title="Diff Game">Diff</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-gray-100">
                    ${standings.map((s, idx) => {
                      const myPlayer = this.getCurrentPlayer();
                      const isMe = Boolean(
                        (myPlayer && myPlayer.id === s.player.id) ||
                        (this.user && this.user.email && (
                          (s.player.email && s.player.email.toLowerCase().trim() === this.user.email.toLowerCase().trim()) ||
                          (s.player.userId && s.player.userId.toLowerCase().trim() === this.user.email.toLowerCase().trim())
                        ))
                      );
                      const { firstName: pFn, lastName: pLn } = this.splitName(s.player);
                      const athleteNameHtml = pLn 
                        ? `<span class="font-extrabold uppercase text-gray-950">${this.escapeHtml(pLn)}</span> <span class="font-medium ${isMe ? 'text-blue-950 font-bold' : 'text-gray-800'}">${this.escapeHtml(pFn)}</span>` 
                        : this.escapeHtml(s.player.name || 'Atleta');
                      
                      return `
                        <tr class="hover:bg-blue-50/50 transition ${isMe ? 'bg-amber-50/90 font-bold border-l-4 border-l-yellow-400 shadow-xs' : ''}">
                          <td class="py-2.5 px-2 text-center font-mono font-bold">
                            <span class="inline-flex items-center justify-center w-5 h-5 rounded-md ${isMe ? 'bg-yellow-400 text-blue-950 font-black shadow-xs' : 'bg-emerald-100 text-emerald-800'} text-[10px] font-black border border-emerald-200">
                              ${idx + 1}
                            </span>
                          </td>
                          <td class="py-2.5 px-2.5 font-bold text-gray-900 whitespace-nowrap">
                            <div class="flex items-center gap-1.5 min-w-0">
                              <span class="${isMe ? 'text-blue-950 font-black' : ''}">${athleteNameHtml}</span>
                              ${isMe ? `<span class="bg-yellow-400 text-blue-950 text-[9px] font-black px-1.5 py-0.2 rounded shadow-xs flex-shrink-0">TU</span>` : ''}
                              ${s.player.ranking ? `<span class="text-[9px] font-mono bg-slate-100 text-slate-700 px-1 py-0.2 rounded font-semibold flex-shrink-0">${s.player.ranking}</span>` : ''}
                              <span class="hidden sm:inline-block text-[8px] bg-emerald-50 text-emerald-700 border border-emerald-200 px-1 rounded font-bold flex-shrink-0">Qualificato</span>
                            </div>
                          </td>
                          <td class="py-2.5 px-2 text-center bg-blue-50/30 whitespace-nowrap">
                            <span class="bg-yellow-400 text-blue-950 font-black text-xs px-2 py-0.5 rounded-md shadow-xs">
                              ${s.points}
                            </span>
                          </td>
                          <td class="py-2.5 px-2 text-center font-mono text-gray-600 whitespace-nowrap">${s.played}</td>
                          <td class="py-2.5 px-2 text-center font-mono font-bold text-emerald-700 whitespace-nowrap">${s.won}</td>
                          <td class="py-2.5 px-2 text-center font-mono text-amber-700 whitespace-nowrap">${s.drawn}</td>
                          <td class="py-2.5 px-2 text-center font-mono text-rose-700 whitespace-nowrap">${s.lost}</td>
                          <td class="py-2.5 px-2 text-center font-mono font-bold text-gray-800 whitespace-nowrap">${s.gamesFor}</td>
                          <td class="py-2.5 px-2 text-center font-mono font-bold whitespace-nowrap ${s.diff > 0 ? 'text-emerald-700' : (s.diff < 0 ? 'text-rose-700' : 'text-gray-500')}">
                            ${s.diff > 0 ? `+${s.diff}` : s.diff}
                          </td>
                        </tr>
                      `;
                    }).join('')}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>

        <!-- Colonna Destra: Incontri del Girone Unico -->
        <div class="lg:col-span-5 space-y-4">
          <div class="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden flex flex-col">
            <div class="bg-slate-900 text-white p-4 sm:p-5 flex items-center justify-between border-b border-slate-800">
              <div class="flex items-center gap-3">
                <div class="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center font-black text-sm shadow-sm flex-shrink-0">
                  <svg class="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
                </div>
                <div>
                  <h3 class="text-base sm:text-lg font-black tracking-tight">Partite Girone Unico</h3>
                  <p class="text-[11px] text-slate-300">${completedMatchesCount} su ${matches.length} completate</p>
                </div>
              </div>
              ${this.isAdmin ? `
                <div class="flex items-center gap-2">
                  <button onclick="app.openCreateMatchModal('${cat}')" class="text-xs bg-yellow-400 hover:bg-yellow-300 text-blue-950 font-black px-2.5 py-1.5 rounded-lg shadow-sm transition cursor-pointer">
                    + Inserisci Partita
                  </button>
                  <span class="text-[10px] bg-blue-500/30 text-blue-200 px-2 py-0.5 rounded border border-blue-400/40 hidden sm:inline-block">
                    Clicca per punteggio
                  </span>
                </div>
              ` : ''}
            </div>

            <div class="p-4 sm:p-5 space-y-3 max-h-[750px] overflow-y-auto">
              ${matches.map(m => {
                const p1 = this.tournamentManager.getPlayer(m.player1Id);
                const p2 = this.tournamentManager.getPlayer(m.player2Id);
                const isCompleted = m.status === "completato";
                const isDraw = m.isDraw || (isCompleted && m.games1 !== null && m.games1 === m.games2);

                return `
                  <div class="bg-white border ${isCompleted ? (isDraw ? 'border-amber-300 bg-amber-50/20' : 'border-blue-300 bg-blue-50/10') : 'border-gray-200'} rounded-xl p-3 shadow-2xs hover:shadow transition relative ${this.isAdmin ? 'cursor-pointer hover:border-blue-500' : ''}"
                       onclick="${this.isAdmin ? `app.openGroupMatchModal('single', '${m.id}', '${cat}')` : ''}">
                    
                    <div class="flex items-center justify-between text-xs mb-1.5">
                      <div class="flex flex-col gap-0.5 font-semibold text-gray-800 flex-grow pr-2">
                        <div class="flex items-center justify-between">
                          <span class="${m.winnerId === m.player1Id ? 'font-black text-blue-950' : 'text-gray-700'}">${p1 ? p1.name : 'In attesa'}</span>
                          ${isCompleted && m.games1 !== null ? `<span class="font-mono font-bold text-xs ${m.winnerId === m.player1Id ? 'text-blue-900 font-black' : 'text-gray-600'}">${m.games1}</span>` : ''}
                        </div>
                        <div class="flex items-center justify-between">
                          <span class="${m.winnerId === m.player2Id ? 'font-black text-blue-950' : 'text-gray-700'}">${p2 ? p2.name : 'In attesa'}</span>
                          ${isCompleted && m.games2 !== null ? `<span class="font-mono font-bold text-xs ${m.winnerId === m.player2Id ? 'text-blue-900 font-black' : 'text-gray-600'}">${m.games2}</span>` : ''}
                        </div>
                      </div>

                      <div class="flex flex-col items-end gap-1 flex-shrink-0 pl-2 border-l border-gray-100">
                        ${isCompleted ? `
                          <span class="font-mono font-black text-xs bg-blue-100 text-blue-900 px-2 py-0.5 rounded shadow-2xs">
                            ${m.scores || `${m.games1} - ${m.games2}`}
                          </span>
                          ${isDraw ? `
                            <span class="text-[9px] bg-amber-100 text-amber-900 font-bold px-1.5 py-0.2 rounded">Pareggio (1 pt)</span>
                          ` : ''}
                        ` : `
                          <span class="text-[10px] text-gray-400 italic">${m.status === 'in_corso' ? 'In corso (Live)' : 'Da disputare'}</span>
                        `}
                      </div>
                    </div>

                    <div class="flex items-center justify-between text-[11px] text-gray-500 pt-1.5 border-t border-gray-100">
                      <span class="font-medium text-gray-700">${m.court || 'Campo da definire'}</span>
                      <div class="flex items-center gap-1.5">
                        ${m.dateTime ? `
                          <span class="text-[9px] font-bold text-blue-800 bg-blue-50 px-1.5 py-0.2 rounded border border-blue-200">${this.formatShortDate(m.dateTime)}</span>
                        ` : `
                          <span class="text-[10px] text-gray-400">${formatInfo.shortDuration}</span>
                        `}
                        ${this.isAdmin ? `
                          <button onclick="event.stopPropagation(); app.deleteMatch('group', 'single', '${m.id}', '${cat}')" title="Elimina Partita" class="text-rose-500 hover:text-rose-700 p-0.5 rounded hover:bg-rose-50 cursor-pointer transition ml-1">
                            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
                          </button>
                        ` : ''}
                      </div>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        </div>

      </div>

      ${this.isAdmin ? this.renderAdminChallengeSectionHtml(cat) : ''}
    </div>
    `;

    container.innerHTML = html;
  }

  renderAdminChallengeSectionHtml(cat) {
    if (!this.isAdmin) return "";
    const summary = this.tournamentManager.getPlayerChallengeSummary(cat);
    if (!summary || summary.length === 0) return "";

    const completedPairs = Math.round(summary.reduce((acc, s) => acc + s.challenged.length, 0) / 2);
    const remainingPairs = Math.round(summary.reduce((acc, s) => acc + s.toChallenge.length, 0) / 2);
    const safeCatJs = this.escapeHtml(String(cat || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'"));

    return `
      <div id="admin-challenge-tracker" class="bg-white rounded-2xl border border-blue-200 shadow-sm overflow-hidden">
        <div class="bg-gradient-to-r from-slate-900 via-blue-950 to-slate-900 text-white p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-blue-900/60">
          <div class="flex items-center gap-3 min-w-0">
            <div class="w-10 h-10 rounded-xl bg-yellow-400 text-blue-950 flex items-center justify-center font-black text-sm shadow-sm flex-shrink-0">
              <svg class="w-5 h-5 text-blue-950" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4"/>
              </svg>
            </div>
            <div class="min-w-0">
              <div class="flex items-center gap-2 flex-wrap">
                <h3 class="text-base sm:text-lg font-black tracking-tight">Riepilogo Sfide per Giocatore (${this.escapeHtml(cat)})</h3>
                <span class="bg-yellow-400 text-blue-950 text-[10px] font-black px-2 py-0.5 rounded-full uppercase tracking-wider shadow-xs">Solo Admin</span>
              </div>
              <p class="text-[11px] text-blue-200 mt-0.5">Controlla per ogni atleta chi ha già sfidato e chi deve ancora sfidare nel Girone Unico</p>
            </div>
          </div>
          <div class="flex items-center gap-2 flex-wrap self-start sm:self-auto flex-shrink-0">
            <span class="inline-flex items-center gap-1 bg-emerald-500/20 text-emerald-200 border border-emerald-400/30 text-[11px] font-bold px-2.5 py-1 rounded-full">
              ${completedPairs} sfide completate
            </span>
            <span class="inline-flex items-center gap-1 bg-amber-400/20 text-amber-200 border border-amber-400/30 text-[11px] font-bold px-2.5 py-1 rounded-full">
              ${remainingPairs} da sfidare
            </span>
          </div>
        </div>

        <div class="p-4 sm:p-5 bg-slate-50 border-b border-gray-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div class="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-grow">
            <div class="relative flex-grow max-w-md">
              <input type="text"
                id="admin-challenge-search"
                value="${this.escapeHtml(this.challengeTrackerSearch || '')}"
                oninput="app.onChallengeTrackerSearch(this.value, '${safeCatJs}')"
                placeholder="Cerca giocatore per cognome o nome..."
                class="w-full text-xs sm:text-sm pl-8 pr-8 py-2 border border-gray-300 rounded-xl bg-white focus:ring-2 focus:ring-blue-500 focus:outline-none">
              <svg class="w-4 h-4 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/>
              </svg>
              <button type="button"
                id="admin-challenge-search-clear"
                onclick="app.onChallengeTrackerSearch('', '${safeCatJs}'); const el = document.getElementById('admin-challenge-search'); if (el) { el.value = ''; el.focus(); }"
                class="${this.challengeTrackerSearch ? '' : 'hidden'} absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 text-xs font-bold px-1 cursor-pointer">✕</button>
            </div>

            <select id="admin-challenge-sort"
              onchange="app.onChallengeTrackerSort(this.value, '${safeCatJs}')"
              class="text-xs sm:text-sm px-3 py-2 border border-gray-300 rounded-xl bg-white font-semibold text-gray-700 focus:ring-2 focus:ring-blue-500 focus:outline-none cursor-pointer">
              <option value="alpha" ${this.challengeTrackerSort === 'alpha' ? 'selected' : ''}>Ordina: Alfabetico (A-Z)</option>
              <option value="least_played" ${this.challengeTrackerSort === 'least_played' ? 'selected' : ''}>Ordina: Meno sfidati</option>
              <option value="most_played" ${this.challengeTrackerSort === 'most_played' ? 'selected' : ''}>Ordina: Più sfidati</option>
            </select>
          </div>

          <div class="flex items-center gap-2 flex-wrap text-[10.5px] font-semibold text-gray-600">
            <span class="inline-flex items-center gap-1 bg-emerald-100 text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded-full">
              <span class="w-1.5 h-1.5 rounded-full bg-emerald-600"></span>
              Già sfidato
            </span>
            <span class="inline-flex items-center gap-1 bg-sky-50 text-sky-900 border border-sky-300 border-dashed px-2 py-0.5 rounded-full">
              <span class="w-1.5 h-1.5 rounded-full bg-sky-600"></span>
              In programma
            </span>
            <span class="inline-flex items-center gap-1 bg-white text-rose-800 border border-rose-200 px-2 py-0.5 rounded-full">
              <span class="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
              Da sfidare (+ crea partita)
            </span>
          </div>
        </div>

        <div id="admin-challenge-cards-list" class="p-4 sm:p-5 space-y-3">
          ${this.renderAdminChallengeCardsHtml(cat)}
        </div>
      </div>
    `;
  }

  renderAdminChallengeCardsHtml(cat) {
    const safeJsStr = (s) => this.escapeHtml(String(s || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'"));
    let summary = this.tournamentManager.getPlayerChallengeSummary(cat);

    const q = (this.challengeTrackerSearch || "").trim().toLowerCase();
    if (q) {
      summary = summary.filter(item => {
        const p = item.player;
        const full = (p.name || `${p.firstName || ''} ${p.lastName || ''}`).toLowerCase();
        const rev = `${p.lastName || ''} ${p.firstName || ''}`.toLowerCase();
        return full.includes(q) || rev.includes(q);
      });
    }

    if (this.challengeTrackerSort === "least_played") {
      summary = [...summary].sort((a, b) => a.challenged.length - b.challenged.length || this.compareByLastName(a.player, b.player));
    } else if (this.challengeTrackerSort === "most_played") {
      summary = [...summary].sort((a, b) => b.challenged.length - a.challenged.length || this.compareByLastName(a.player, b.player));
    }

    if (summary.length === 0) {
      return `
        <div class="text-center py-8 text-xs sm:text-sm text-gray-500 bg-slate-50 rounded-xl border border-gray-200">
          Nessun giocatore trovato per "<strong>${this.escapeHtml(this.challengeTrackerSearch)}</strong>".
        </div>
      `;
    }

    const safeCat = safeJsStr(cat);

    return summary.map(item => {
      const p = item.player;
      const pct = item.totalOpponents > 0 ? Math.round((item.challenged.length / item.totalOpponents) * 100) : 0;
      const allDone = item.toChallenge.length === 0 && item.totalOpponents > 0;
      const { firstName: pFn, lastName: pLn } = this.splitName(p);
      const nameHtml = pLn
        ? `<span class="font-extrabold uppercase text-gray-950">${this.escapeHtml(pLn)}</span> <span class="font-semibold text-gray-800">${this.escapeHtml(pFn)}</span>`
        : `<span class="font-bold text-gray-950">${this.escapeHtml(p.name || 'Atleta')}</span>`;

      const challengedHtml = item.challenged.length === 0
        ? `<p class="text-[11px] text-gray-400 italic">Nessun avversario ancora sfidato</p>`
        : `<div class="flex flex-wrap gap-1.5">
            ${item.challenged.map(c => {
              const oppName = this.escapeHtml(this.formatAthleteName(c.opponent, 'lastUpperFirst'));
              const safeMatchId = safeJsStr(c.match.id);
              const badgeColor = c.outcome === "V"
                ? "bg-emerald-600 text-white"
                : (c.outcome === "P" ? "bg-amber-500 text-white" : (c.outcome === "S" ? "bg-rose-600 text-white" : "bg-slate-600 text-white"));
              const resLabel = [c.scoreLabel, c.outcome].filter(Boolean).join(" ");
              return `
                <button type="button"
                  onclick="app.openGroupMatchModal('single', '${safeMatchId}', '${safeCat}')"
                  title="Clicca per vedere o modificare il risultato"
                  class="inline-flex items-center gap-1.5 text-[11px] bg-white hover:bg-emerald-50 text-gray-900 border border-emerald-300 px-2 py-1 rounded-lg shadow-2xs transition cursor-pointer">
                  <span class="font-semibold">${oppName}</span>
                  ${resLabel ? `<span class="text-[10px] font-black px-1.5 py-0.2 rounded ${badgeColor}">${this.escapeHtml(resLabel)}</span>` : ''}
                </button>
              `;
            }).join('')}
          </div>`;

      const toChallengeHtml = item.toChallenge.length === 0
        ? `<p class="text-[11px] text-emerald-700 font-bold flex items-center gap-1">
            <svg class="w-3.5 h-3.5 text-emerald-600 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M5 13l4 4L19 7"/></svg>
            <span>Ha già sfidato tutti gli avversari!</span>
          </p>`
        : `<div class="flex flex-wrap gap-1.5">
            ${item.toChallenge.map(tc => {
              const oppName = this.escapeHtml(this.formatAthleteName(tc.opponent, 'lastUpperFirst'));
              if (tc.scheduledMatch) {
                const safeMatchId = safeJsStr(tc.scheduledMatch.id);
                const whenText = tc.scheduledMatch.dateTime ? this.formatShortDate(tc.scheduledMatch.dateTime) : "In programma";
                return `
                  <button type="button"
                    onclick="app.openGroupMatchModal('single', '${safeMatchId}', '${safeCat}')"
                    title="Partita già in programma (${this.escapeHtml(whenText)}). Clicca per inserire risultato o modificare."
                    class="inline-flex items-center gap-1.5 text-[11px] bg-sky-50 hover:bg-sky-100 text-sky-950 border border-sky-300 border-dashed px-2 py-1 rounded-lg shadow-2xs transition cursor-pointer">
                    <span class="font-semibold">${oppName}</span>
                    <span class="text-[9.5px] font-bold bg-sky-200/80 text-sky-900 px-1.5 py-0.2 rounded">${this.escapeHtml(whenText)}</span>
                  </button>
                `;
              }
              const safeP1Id = safeJsStr(p.id);
              const safeP2Id = safeJsStr(tc.opponent.id);
              return `
                <button type="button"
                  onclick="app.openCreateMatchModal('${safeCat}', null, null, '${safeP1Id}', '${safeP2Id}')"
                  title="Clicca per programmare questa sfida"
                  class="inline-flex items-center gap-1 text-[11px] bg-white hover:bg-blue-50 text-gray-800 hover:text-blue-950 border border-rose-200 hover:border-blue-400 px-2 py-1 rounded-lg shadow-2xs transition cursor-pointer group">
                  <span class="font-semibold">${oppName}</span>
                  <span class="text-[10px] font-black text-rose-500 group-hover:text-blue-700">+</span>
                </button>
              `;
            }).join('')}
          </div>`;

      return `
        <div class="rounded-xl border ${allDone ? 'border-emerald-300 bg-emerald-50/20' : 'border-gray-200 bg-white'} p-3.5 sm:p-4 shadow-2xs">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-gray-100">
            <div class="flex items-center gap-2 min-w-0 flex-wrap">
              <span class="text-sm">${nameHtml}</span>
              ${p.ranking ? `<span class="text-[10px] font-mono bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded font-semibold">${this.escapeHtml(p.ranking)}</span>` : ''}
            </div>

            <div class="flex items-center gap-2.5 flex-wrap">
              <div class="flex items-center gap-1.5">
                <div class="w-20 h-2 bg-gray-200 rounded-full overflow-hidden">
                  <div class="h-full ${allDone ? 'bg-emerald-500' : 'bg-blue-600'} rounded-full transition-all" style="width: ${pct}%"></div>
                </div>
                <span class="text-[11px] font-mono font-bold text-gray-700">${item.challenged.length}/${item.totalOpponents}</span>
              </div>
              <span class="text-[10.5px] font-bold px-2 py-0.5 rounded-full ${allDone ? 'bg-emerald-100 text-emerald-800 border border-emerald-200' : 'bg-amber-100 text-amber-900 border border-amber-200'}">
                ${allDone ? 'Tutte giocate' : `${item.toChallenge.length} da sfidare`}
              </span>
            </div>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-2 gap-3 pt-3">
            <div class="bg-emerald-50/50 border border-emerald-200/80 rounded-xl p-3">
              <div class="text-[11px] font-extrabold uppercase tracking-wider text-emerald-900 mb-2 flex items-center justify-between">
                <span class="flex items-center gap-1.5">
                  <span class="w-2 h-2 rounded-full bg-emerald-500"></span>
                  <span>Ha sfidato (${item.challenged.length})</span>
                </span>
              </div>
              ${challengedHtml}
            </div>

            <div class="bg-amber-50/40 border border-amber-200/80 rounded-xl p-3">
              <div class="text-[11px] font-extrabold uppercase tracking-wider text-amber-950 mb-2 flex items-center justify-between">
                <span class="flex items-center gap-1.5">
                  <span class="w-2 h-2 rounded-full bg-amber-500"></span>
                  <span>Deve ancora sfidare (${item.toChallenge.length})</span>
                </span>
              </div>
              ${toChallengeHtml}
            </div>
          </div>
        </div>
      `;
    }).join('');
  }

  onChallengeTrackerSearch(query, cat) {
    this.challengeTrackerSearch = query || "";
    const clearBtn = document.getElementById("admin-challenge-search-clear");
    if (clearBtn) {
      clearBtn.classList.toggle("hidden", !this.challengeTrackerSearch.trim());
    }
    const listEl = document.getElementById("admin-challenge-cards-list");
    if (listEl) {
      listEl.innerHTML = this.renderAdminChallengeCardsHtml(cat);
    }
  }

  onChallengeTrackerSort(sortVal, cat) {
    this.challengeTrackerSort = sortVal || "alpha";
    const listEl = document.getElementById("admin-challenge-cards-list");
    if (listEl) {
      listEl.innerHTML = this.renderAdminChallengeCardsHtml(cat);
    }
  }

  handleAutoAssignGroups(category = null) {
    if (!this.isAdmin) return;
    const cat = category || (this.selectedCategory === "all" ? "Pre Agonistica U12" : this.selectedCategory);
    const catPlayers = this.state.players.filter(p => this.tournamentManager.getPlayerCategory(p) === cat);

    if (catPlayers.length < 2) {
      alert(`Servono almeno 2 atleti iscritti nella categoria ${cat} per poter comporre il Girone Unico.`);
      return;
    }

    if (confirm(`Vuoi generare/aggiornare il Girone Unico per la categoria ${cat}? Tutti gli atleti iscritti verranno inclusi e le partite completate verranno conservate.`)) {
      this.tournamentManager.autoAssignGroups(cat);
      this.saveState();
      this.render();
      this.showToast(`Girone Unico (${cat}) aggiornato con successo!`, "success");
    }
  }

  handleGenerateBracketFromGroups(category = null) {
    if (!this.isAdmin) return;
    const cat = category || (this.selectedCategory === "all" ? "Pre Agonistica U12" : this.selectedCategory);
    if (confirm(`Vuoi generare il Tabellone Finale a eliminazione diretta (${cat}) con tutti gli atleti del Girone Unico?`)) {
      try {
        this.tournamentManager.generateBracketFromGroups(cat);
        this.saveState();
        this.setCategory(cat);
        this.switchTab("bracket");
        this.showToast(`Tabellone Finale (${cat}) generato con successo!`, "success");
      } catch (e) {
        alert(e.message);
      }
    }
  }

  openGroupMatchModal(groupKey = "single", matchId, category = null) {
    if (!this.isAdmin) return;
    this.tournamentManager.ensureCategories();
    const cat = category || (this.selectedCategory !== "all" ? this.selectedCategory : "Pre Agonistica U12");
    this.tournamentManager.ensureGroups(cat);

    // Cerca la partita sia nei gruppi della categoria che nel fallback state.groups
    let foundGroup = null;
    let foundMatch = null;
    let foundCat = cat;

    // Ordine di ricerca: prova prima la categoria passata o attiva, poi tutte le altre
    const searchOrder = (category && this.state.categoryGroups && this.state.categoryGroups[category])
      ? [category, ...TournamentManager.CATEGORIES.filter(c => c !== category)]
      : TournamentManager.CATEGORIES;

    for (const cName of searchOrder) {
      const cGrp = this.state.categoryGroups?.[cName];
      if (!cGrp) continue;
      for (const grp of [cGrp.single, cGrp.sinner, cGrp.alcaraz]) {
        if (grp && grp.matches) {
          const m = grp.matches.find(x => x.id === matchId);
          if (m) {
            foundMatch = m;
            foundGroup = grp;
            foundCat = cName;
            break;
          }
        }
      }
      if (foundMatch) break;
    }

    if (!foundMatch && this.state.groups) {
      for (const [gk, grp] of Object.entries(this.state.groups)) {
        if (grp && grp.matches) {
          const m = grp.matches.find(x => x.id === matchId);
          if (m) {
            foundMatch = m;
            foundGroup = grp;
            foundCat = cat;
            break;
          }
        }
      }
    }

    if (!foundMatch) {
      this.showToast("Incontro non trovato nel sistema.", "error");
      return;
    }

    const p1 = this.tournamentManager.getPlayer(foundMatch.player1Id);
    const p2 = this.tournamentManager.getPlayer(foundMatch.player2Id);

    document.getElementById("group-match-group-key").value = groupKey || "single";
    document.getElementById("group-match-id").value = matchId;
    const catHidden = document.getElementById("group-match-category");
    if (catHidden) catHidden.value = foundCat;

    document.getElementById("group-match-header-label").textContent = `Girone Unico • Categoria ${foundCat}`;

    const formatInfo = this.getCategoryFormatInfo(foundCat);
    const subtitleEl = document.getElementById("group-match-formula-subtitle");
    if (subtitleEl) {
      subtitleEl.textContent = formatInfo.summary;
    }

    document.getElementById("group-match-p1-name").textContent = p1 ? p1.name : "Atleta 1";
    document.getElementById("group-match-p2-name").textContent = p2 ? p2.name : "Atleta 2";
    document.getElementById("group-match-p1-label").textContent = `Game ${p1 ? p1.firstName || p1.name : 'Atleta 1'}`;
    document.getElementById("group-match-p2-label").textContent = `Game ${p2 ? p2.firstName || p2.name : 'Atleta 2'}`;

    document.getElementById("group-match-score1").value = foundMatch.games1 !== null && foundMatch.games1 !== undefined ? foundMatch.games1 : "";
    document.getElementById("group-match-score2").value = foundMatch.games2 !== null && foundMatch.games2 !== undefined ? foundMatch.games2 : "";
    document.getElementById("group-match-court").value = foundMatch.court || "Campo 1 (Terra)";
    document.getElementById("group-match-datetime").value = foundMatch.dateTime || "";
    document.getElementById("group-match-status").value = foundMatch.status || "in_programma";

    this.initMatchParticipantSelectors("group-match", foundCat, foundMatch.player1Id, foundMatch.player2Id);
    this.openModal("modal-group-match");
  }

  setQuickGroupScore(g1, g2) {
    document.getElementById("group-match-score1").value = g1;
    document.getElementById("group-match-score2").value = g2;
    const statusSelect = document.getElementById("group-match-status");
    if (statusSelect) {
      statusSelect.value = "completato";
    }
  }

  handleSaveGroupMatchScore() {
    if (!this.isAdmin) return;

    const groupKey = document.getElementById("group-match-group-key").value || "single";
    const matchId = document.getElementById("group-match-id").value;
    const catInput = document.getElementById("group-match-category");
    const category = (catInput && catInput.value) ? catInput.value : (this.selectedCategory !== "all" ? this.selectedCategory : null);

    const games1 = document.getElementById("group-match-score1").value;
    const games2 = document.getElementById("group-match-score2").value;
    const court = document.getElementById("group-match-court").value;
    const dateTime = document.getElementById("group-match-datetime").value;
    let status = document.getElementById("group-match-status").value;

    const p1Select = document.getElementById("group-match-player1");
    const p2Select = document.getElementById("group-match-player2");
    const player1Id = p1Select ? p1Select.value : undefined;
    const player2Id = p2Select ? p2Select.value : undefined;

    if (p1Select && p2Select) {
      if (!player1Id || !player2Id) {
        this.showToast("Seleziona entrambi i giocatori.", "warning");
        return;
      }
      if (player1Id === player2Id) {
        this.showToast("Non puoi selezionare lo stesso giocatore per entrambi i lati!", "error");
        return;
      }
    }

    // Se sono stati inseriti i game, la partita passa automaticamente a completata
    if (games1 !== "" && games2 !== "") {
      status = "completato";
    }

    const updatePayload = {
      games1, games2, court, dateTime, status
    };
    if (player1Id !== undefined) updatePayload.player1Id = player1Id;
    if (player2Id !== undefined) updatePayload.player2Id = player2Id;

    const updated = this.tournamentManager.updateGroupMatch(groupKey, matchId, updatePayload, category);

    if (!updated) {
      this.showToast("Errore durante il salvataggio del risultato.", "error");
      return;
    }

    // Se l'admin si trova nella visualizzazione Classifica, imposta la categoria della partita aggiornata
    if (category && category !== "all" && this.currentTab === "groups") {
      this.selectedCategory = category;
    }

    this.saveState();
    this.closeModal("modal-group-match");
    this.render();
    this.showToast(`Risultato salvato e Classifica (${category || ''}) aggiornata in tempo reale!`, "success");
  }

  // ==========================================
  // SEZIONE 1: ISCRITTI & GESTIONE ACCOUNT
  // ==========================================
  switchPlayersSubTab(subTab) {
    this.playersSubTab = subTab;
    this.renderPlayersView();
  }

  showAdminAccounts() {
    this.switchTab("players");
    this.playersSubTab = "accounts";
    this.renderPlayersView();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  escapeHtml(str) {
    if (!str) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  getPlayerForAccount(account) {
    if (!account) return null;
    const email = (account.email || "").toLowerCase().trim();
    const fn = (account.firstName || "").toLowerCase().trim();
    const ln = (account.lastName || "").toLowerCase().trim();
    return (this.state.players || []).find(p => {
      const pEmail = (p.email || p.userId || "").toLowerCase().trim();
      if (email && pEmail && pEmail === email) return true;
      const pFn = (p.firstName || (p.name ? p.name.split(" ")[0] : "")).toLowerCase().trim();
      const pLn = (p.lastName || (p.name ? p.name.split(" ").slice(1).join(" ") : "")).toLowerCase().trim();
      if (fn && ln && pFn && pLn && fn === pFn && ln === pLn) return true;
      return false;
    }) || null;
  }

  getAccountForPlayer(player) {
    if (!player) return null;
    const accounts = this.loadAccounts();
    const email = (player.email || player.userId || "").toLowerCase().trim();
    const fn = (player.firstName || (player.name ? player.name.split(" ")[0] : "")).toLowerCase().trim();
    const ln = (player.lastName || (player.name ? player.name.split(" ").slice(1).join(" ") : "")).toLowerCase().trim();
    return Object.values(accounts).find(acc => {
      const aEmail = (acc.email || "").toLowerCase().trim();
      if (email && aEmail && email === aEmail) return true;
      const aFn = (acc.firstName || (acc.name ? acc.name.split(" ")[0] : "")).toLowerCase().trim();
      const aLn = (acc.lastName || (acc.name ? acc.name.split(" ").slice(1).join(" ") : "")).toLowerCase().trim();
      if (fn && ln && aFn && aLn && fn === aFn && ln === aLn) return true;
      return false;
    }) || null;
  }

  // Helper anagrafica: estrae { firstName, lastName } da atleta o account
  splitName(person) {
    if (!person) return { firstName: "", lastName: "" };
    let ln = (person.lastName || "").trim();
    let fn = (person.firstName || "").trim();
    if (!ln && !fn && person.name) {
      const parts = person.name.trim().split(/\s+/);
      if (parts.length === 1) {
        fn = parts[0];
      } else {
        fn = parts[0];
        ln = parts.slice(1).join(" ");
      }
    }
    return { firstName: fn, lastName: ln };
  }

  // Ordinamento alfabetico rigoroso per COGNOME (e a parità per NOME)
  compareByLastName(a, b) {
    const aName = this.splitName(a);
    const bName = this.splitName(b);
    const lnA = aName.lastName.toLowerCase();
    const lnB = bName.lastName.toLowerCase();
    const cmp = lnA.localeCompare(lnB, 'it', { sensitivity: 'base' });
    if (cmp !== 0) return cmp;
    const fnA = aName.firstName.toLowerCase();
    const fnB = bName.firstName.toLowerCase();
    return fnA.localeCompare(fnB, 'it', { sensitivity: 'base' });
  }

  // Formatta il nome per visualizzazione con Cognome prima o Nome prima
  formatAthleteName(person, format = "lastUpperFirst") {
    if (!person) return "";
    const { firstName, lastName } = this.splitName(person);
    if (lastName && firstName) {
      if (format === "lastUpperFirst") return `${lastName.toUpperCase()} ${firstName}`;
      if (format === "lastFirst") return `${lastName} ${firstName}`;
      if (format === "firstLast") return `${firstName} ${lastName}`;
    }
    return person.name || `${lastName || ''} ${firstName || ''}`.trim() || "Atleta";
  }

  // Garantisce un token di autenticazione Firebase (da SDK o da REST API Google Identity Toolkit)
  async ensureFirebaseAuthToken() {
    if (this.auth && this.auth.currentUser) {
      try {
        const token = await this.auth.currentUser.getIdToken(false);
        if (token) return token;
      } catch (e) {
        console.warn("[Auth] getIdToken SDK fallito:", e);
      }
    }

    if (this.auth) {
      try {
        const cred = await this.auth.signInAnonymously();
        if (cred && cred.user) {
          const token = await cred.user.getIdToken(false);
          if (token) return token;
        }
      } catch (e) {
        console.warn("[Auth] signInAnonymously SDK fallito:", e);
      }
    }

    // Fallback infallibile REST API: ottieni token direttamente da Google Identity Toolkit
    try {
      const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${FIREBASE_CONFIG.apiKey}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ returnSecureToken: true })
      });
      if (res.ok) {
        const data = await res.json();
        if (data && data.idToken) {
          console.log("[Auth] Ottenuto idToken Firebase anonimo via REST!");
          return data.idToken;
        }
      }
    } catch (e) {
      console.warn("[Auth] REST Anonymous Auth fallito:", e);
    }
    return null;
  }

  // Ricarica forzata e infallibile dal Cloud Firebase (SDK + Fallback REST con autenticazione garantita)
  async forceCloudRefresh(silent = false) {
    if (!silent) this.showToast("Sincronizzazione in corso con il Cloud Firebase...", "info");
    try {
      let accountsData = null;
      let stateData = null;

      // 1. Prova prima con l'SDK Firebase se autenticato
      if (this.db && this.auth && this.auth.currentUser) {
        try {
          const [accSnap, stateSnap] = await Promise.all([
            this.db.ref("torneo_momy/accounts").once("value"),
            this.db.ref("torneo_momy/state").once("value")
          ]);
          accountsData = accSnap.val();
          stateData = stateSnap.val();
        } catch (sdkErr) {
          console.warn("[Sync] SDK once() non riuscito, attivo fallback REST:", sdkErr);
        }
      }

      // 2. Fallback universale: ottieni token e leggi via REST API
      if (!accountsData || !stateData) {
        console.log("[Sync] Recupero dati tramite REST API...");
        const token = await this.ensureFirebaseAuthToken();
        const authParam = token ? `?auth=${token}` : "";
        const [accRes, stateRes] = await Promise.all([
          fetch(`${FIREBASE_CONFIG.databaseURL}/torneo_momy/accounts.json${authParam}`, { cache: "no-store" }),
          fetch(`${FIREBASE_CONFIG.databaseURL}/torneo_momy/state.json${authParam}`, { cache: "no-store" })
        ]);

        if (accRes.ok) accountsData = await accRes.json();
        if (stateRes.ok) stateData = await stateRes.json();
      }

      if (accountsData) {
        const freshAccounts = {};
        Object.values(accountsData).forEach(a => {
          if (a && a.email) freshAccounts[a.email.toLowerCase().trim()] = a;
        });
        const localAccounts = this.loadAccounts();
        const baseline = (typeof window !== "undefined" && window.INITIAL_ACCOUNTS_SNAPSHOT) ? window.INITIAL_ACCOUNTS_SNAPSHOT : {};
        const merged = { ...baseline, ...localAccounts, ...freshAccounts };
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
      this.syncAccountsToPlayers();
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

  renderPlayersView() {
    const container = document.getElementById("players-container");
    if (!container) return;

    // Se l'admin ha selezionato la vista "Tutti gli Account"
    if (this.isAdmin && this.playersSubTab === "accounts") {
      this.renderAdminAccountsView(container);
      return;
    }

    const players = this.state.players;
    const cat = this.selectedCategory;
    const filtered = players.filter(p => {
      if (cat !== "all" && this.tournamentManager.getPlayerCategory(p) !== cat) {
        return false;
      }
      if (!this.searchQuery) return true;
      const q = this.searchQuery;
      return (
        (p.firstName && p.firstName.toLowerCase().includes(q)) ||
        (p.lastName && p.lastName.toLowerCase().includes(q)) ||
        (p.name && p.name.toLowerCase().includes(q)) ||
        (p.ranking && p.ranking.toLowerCase().includes(q)) ||
        (p.birthDate && p.birthDate.includes(q)) ||
        (p.notes && p.notes.toLowerCase().includes(q))
      );
    }).sort((a, b) => this.compareByLastName(a, b));

    const accountsCount = Object.keys(this.loadAccounts()).length;

    let html = `
      <div class="bg-white rounded-2xl border border-gray-200 shadow-sm p-5 sm:p-6">
        
        <!-- Banner Condizionale Ruolo -->
        ${this.isAdmin ? `
          <div class="bg-blue-50 border border-blue-200 rounded-xl p-3.5 mb-5 flex flex-wrap items-center justify-between gap-3">
            <div class="text-xs text-blue-950">
              <strong>Accesso Amministrazione:</strong> puoi inserire, modificare o eliminare atleti, consultare e gestire tutti gli account registrati, organizzare i gironi e comporre il tabellone finale.
            </div>
            <div class="flex items-center gap-2">
              <button onclick="app.openNewPlayerModal(false)" class="bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs px-3.5 py-2 rounded-xl shadow-sm transition flex items-center gap-1.5 cursor-pointer">
                + Inserisci Atleta
              </button>
            </div>
          </div>

          <!-- Sub-Tabs Switcher per Admin -->
          <div class="flex border-b border-gray-200 mb-5 text-xs sm:text-sm font-semibold">
            <button type="button" onclick="app.switchPlayersSubTab('players')" class="py-2.5 px-4 text-center border-b-2 border-blue-600 text-blue-700 font-bold transition flex items-center gap-2">
              <span>Atleti nel Torneo</span>
              <span class="bg-blue-100 text-blue-900 text-xs px-2 py-0.5 rounded-full font-bold">${players.length}</span>
            </button>
            <button type="button" onclick="app.switchPlayersSubTab('accounts')" class="py-2.5 px-4 text-center border-b-2 border-transparent text-gray-500 hover:text-gray-800 transition flex items-center gap-2">
              <span>Tutti gli Account Registrati</span>
              <span class="bg-yellow-400 text-blue-950 text-xs px-2 py-0.5 rounded-full font-black shadow-sm">${accountsCount}</span>
            </button>
          </div>
        ` : `
          <div class="bg-blue-50 border border-blue-200 rounded-xl p-3.5 mb-5 flex items-center gap-3">
            <div class="w-8 h-8 rounded-lg bg-blue-900 text-yellow-400 flex items-center justify-center font-bold text-xs flex-shrink-0">
              <svg class="w-4 h-4 text-yellow-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"/>
              </svg>
            </div>
            <div class="text-xs text-blue-950 leading-relaxed">
              <strong>Roster Ufficiale Torneo Momy:</strong> La gestione dei partecipanti e dei tabelloni è curata esclusivamente dalla Direzione del Torneo.
            </div>
          </div>
        `}

        <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pb-5 border-b border-gray-100">
          <div>
            <h2 class="text-lg font-bold text-gray-900 flex items-center gap-2">
              <span>Elenco Atleti nel Torneo</span>
              <span class="bg-blue-100 text-blue-900 text-xs font-bold px-2.5 py-0.5 rounded-full">
                ${filtered.length} ${filtered.length === 1 ? 'visibile' : 'visibili'} ${cat !== 'all' ? `(${cat})` : `(Totale ${players.length})`}
              </span>
            </h2>
            <p class="text-xs text-gray-500 mt-0.5">Atleti attivi inseriti nei gironi e nel tabellone</p>
          </div>

          <div class="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <!-- Campo Cerca -->
            <div class="relative w-full sm:w-64">
              <input type="text" id="search-input" value="${this.searchQuery}" placeholder="Cerca per nome, cognome o classifica..." class="w-full text-xs sm:text-sm pl-8 pr-3 py-2 border rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none">
              <svg class="w-4 h-4 text-gray-400 absolute left-2.5 top-2.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/>
              </svg>
            </div>

            ${this.isAdmin ? `
              <button onclick="app.openNewPlayerModal(false)" class="w-full sm:w-auto bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs sm:text-sm px-4 py-2 rounded-xl shadow-sm transition flex items-center justify-center gap-1.5 cursor-pointer">
                + Inserisci Atleta
              </button>
            ` : ''}
          </div>
        </div>
    `;

    if (filtered.length === 0) {
      html += `
        <div class="text-center py-16 bg-gray-50/50 rounded-xl border border-dashed border-gray-300 p-8 my-6">
          <div class="w-14 h-14 bg-blue-50 text-blue-700 border border-blue-200 rounded-2xl flex items-center justify-center mx-auto mb-3 shadow-sm">
            <svg class="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z"/>
            </svg>
          </div>
          <h3 class="text-base sm:text-lg font-bold text-gray-800 mb-1">Nessun atleta trovato ${cat !== 'all' ? `per la categoria ${cat}` : ''}</h3>
          <p class="text-xs sm:text-sm text-gray-500 max-w-sm mx-auto mb-5">
            ${players.length === 0
              ? (this.isAdmin
                  ? "L'elenco partecipanti del Torneo Momy è attualmente vuoto. Inserisci i ragazzi che parteciperanno alla competizione, oppure consulta la scheda 'Tutti gli Account Registrati' per inserire gli account già creati."
                  : "L'elenco partecipanti del Torneo Momy è attualmente vuoto. L'amministrazione ufficiale del torneo provvederà all'inserimento degli iscritti.")
              : `Nessun atleta corrisponde ai filtri impostati (categoria: ${cat}). Prova a selezionare "Tutte" o aggiungi nuovi atleti.`}
          </p>
          ${this.isAdmin ? `
            <div class="flex flex-wrap justify-center gap-3">
              <button onclick="app.openNewPlayerModal(false)" class="bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-bold px-5 py-2.5 rounded-xl shadow transition cursor-pointer">
                + Inserisci Atleta
              </button>
              <button onclick="app.switchPlayersSubTab('accounts')" class="bg-yellow-400 hover:bg-yellow-300 text-blue-950 text-xs sm:text-sm font-bold px-5 py-2.5 rounded-xl shadow transition cursor-pointer">
                Gestisci Account (${accountsCount})
              </button>
            </div>
          ` : ''}
        </div>
      `;
    } else {
      html += `
        <div class="overflow-x-auto mt-4">
          <table class="w-full text-left text-xs sm:text-sm border-collapse">
            <thead>
              <tr class="bg-gray-50 text-gray-600 uppercase text-[11px] font-semibold border-b border-gray-200">
                <th class="py-3 px-3 w-12 text-center">#</th>
                <th class="py-3 px-3">Cognome</th>
                <th class="py-3 px-3">Nome</th>
                <th class="py-3 px-3">Categoria</th>
                <th class="py-3 px-3">Data di Nascita</th>
                <th class="py-3 px-3">Classifica FITP</th>
                <th class="py-3 px-3">Note</th>
                <th class="py-3 px-3 text-right">Azioni</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100">
              ${filtered.map((p, idx) => {
                const playerCat = this.tournamentManager.getPlayerCategory(p);
                const isUnassigned = playerCat === "Da Assegnare";
                const { firstName: pFn, lastName: pLn } = this.splitName(p);
                return `
                  <tr class="hover:bg-gray-50/80 transition ${isUnassigned ? 'bg-amber-50/60' : ''}">
                    <td class="py-3 px-3 font-mono text-center text-gray-400 font-semibold">${idx + 1}</td>
                    <td class="py-3 px-3 font-extrabold text-gray-900 uppercase">${this.escapeHtml(pLn || '-')}</td>
                    <td class="py-3 px-3 font-semibold text-gray-800">${this.escapeHtml(pFn || '-')}</td>
                    <td class="py-3 px-3">${this.getCategoryBadgeMarkup(playerCat)}</td>
                    <td class="py-3 px-3 text-gray-600 font-mono text-xs">${this.formatDate(p.birthDate)}</td>
                    <td class="py-3 px-3">
                      <span class="font-mono text-xs bg-slate-100 text-slate-700 px-2 py-0.5 rounded border border-slate-200 font-semibold">
                        ${p.ranking || 'NC'}
                      </span>
                    </td>
                    <td class="py-3 px-3 text-gray-500 text-xs italic max-w-xs truncate">${p.notes || '-'}</td>
                    <td class="py-3 px-3 text-right space-x-1 whitespace-nowrap">
                      ${this.isAdmin ? `
                        ${isUnassigned ? `
                          <button onclick="app.editPlayer('${p.id}')" class="text-xs text-amber-950 font-black px-2.5 py-1 rounded-lg bg-yellow-400 hover:bg-yellow-300 shadow-xs transition cursor-pointer">
                            Assegna Categoria
                          </button>
                        ` : `
                          <button onclick="app.editPlayer('${p.id}')" class="text-xs text-blue-700 hover:text-blue-900 font-medium px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 transition cursor-pointer">
                            Modifica
                          </button>
                        `}
                        <button onclick="app.deletePlayer('${p.id}')" class="text-xs text-rose-600 hover:text-rose-800 font-medium px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 transition cursor-pointer">
                          Elimina
                        </button>
                      ` : `
                        <span class="text-gray-400 text-xs italic">Sola lettura</span>
                      `}
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      `;
    }

    html += `</div>`;
    container.innerHTML = html;

    // Ricollega il listener sul campo cerca
    const newSearchInput = document.getElementById("search-input");
    if (newSearchInput) {
      newSearchInput.addEventListener("input", (e) => {
        this.searchQuery = e.target.value.toLowerCase().trim();
        this.renderPlayersView();
      });
    }
  }

  // Vista esclusiva Admin: Tutti gli Account Registrati e stato iscrizione competizioni
  renderAdminAccountsView(container) {
    container = container || document.getElementById("admin-accounts-container") || document.getElementById("players-container");
    if (!container) return;

    if (!this.isAdmin || this.viewAsUser) {
      container.innerHTML = `
        <div class="bg-white rounded-2xl border border-gray-200 p-8 text-center text-gray-500 shadow-sm">
          <div class="w-12 h-12 bg-amber-50 text-amber-600 rounded-2xl flex items-center justify-center mx-auto mb-3 font-black text-xl">🔒</div>
          <h3 class="font-bold text-gray-900 text-base mb-1">Accesso Riservato</h3>
          <p class="text-xs text-gray-500">Questa sezione è riservata esclusivamente alla Direzione del Torneo.</p>
        </div>
      `;
      return;
    }

    const accounts = this.loadAccounts();
    const accountsList = Object.values(accounts).sort((a, b) => this.compareByLastName(a, b));

    // Statistiche Iscrizioni per categoria
    let inTournamentCount = 0;
    const catCounts = {
      "Pre Agonistica U12": 0,
      "Pre Agonistica": 0,
      "SAT": 0,
      "Da Assegnare": 0
    };

    accountsList.forEach(acc => {
      const lp = this.getPlayerForAccount(acc);
      const isEnrolled = lp && lp.category && TournamentManager.CATEGORIES.includes(lp.category);
      if (isEnrolled) {
        inTournamentCount++;
        if (catCounts[lp.category] !== undefined) {
          catCounts[lp.category]++;
        }
      } else {
        catCounts["Da Assegnare"]++;
      }
    });
    const notInTournamentCount = accountsList.length - inTournamentCount;

    const activeFilter = this.adminAccountsCategoryFilter || "all";
    const filteredAccounts = accountsList.filter(acc => {
      const linkedPlayer = this.getPlayerForAccount(acc);
      const isEnrolled = linkedPlayer && linkedPlayer.category && TournamentManager.CATEGORIES.includes(linkedPlayer.category);
      const playerCategory = isEnrolled ? linkedPlayer.category : "Da Assegnare";

      // Filtro per competizione / stato iscrizione
      if (activeFilter === "enrolled" && !isEnrolled) return false;
      if (activeFilter === "unenrolled" && isEnrolled) return false;
      if (TournamentManager.CATEGORIES.includes(activeFilter) && playerCategory !== activeFilter) return false;
      if (activeFilter === "Da Assegnare" && isEnrolled) return false;

      if (!this.accountsSearchQuery) return true;
      const q = this.accountsSearchQuery.toLowerCase();
      return (
        (acc.firstName && acc.firstName.toLowerCase().includes(q)) ||
        (acc.lastName && acc.lastName.toLowerCase().includes(q)) ||
        (acc.name && acc.name.toLowerCase().includes(q)) ||
        (acc.email && acc.email.toLowerCase().includes(q)) ||
        (acc.ranking && acc.ranking.toLowerCase().includes(q)) ||
        (playerCategory && playerCategory.toLowerCase().includes(q))
      );
    });

    let html = `
      <div class="bg-white rounded-2xl border border-gray-200 shadow-sm p-5 sm:p-6">
        
        <!-- Banner Amministratore -->
        <div class="bg-gradient-to-r from-blue-950 via-blue-900 to-indigo-950 text-white rounded-2xl p-5 mb-5 border border-yellow-400/30 shadow-md">
          <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div class="flex items-center gap-3.5">
              <div class="w-11 h-11 rounded-2xl bg-yellow-400 text-blue-950 flex items-center justify-center font-black flex-shrink-0 shadow">
                <svg class="w-6 h-6 text-blue-950" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z"/>
                </svg>
              </div>
              <div>
                <h3 class="text-base font-bold text-yellow-300">Pannello Amministrazione Globale Account & Competizioni</h3>
                <p class="text-xs text-blue-100 mt-0.5 max-w-2xl">
                  Registro completo di tutti gli account utente. Per ciascun account puoi verificare se è iscritto e a quale competizione appartiene, spostarlo di categoria o iscriverlo subito al torneo.
                </p>
              </div>
            </div>
            <div class="flex items-center gap-2 flex-wrap">
              <button onclick="app.openNewPlayerModal(false)" class="bg-yellow-400 hover:bg-yellow-300 text-blue-950 font-black text-xs px-3.5 py-2.5 rounded-xl shadow transition flex items-center gap-1.5 cursor-pointer">
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/>
                </svg>
                <span>+ Inserisci Atleta</span>
              </button>
              <button onclick="app.openAdminAccountModal(null, false)" class="bg-white/10 hover:bg-white/20 text-white font-semibold text-xs px-3 py-2.5 rounded-xl border border-white/20 shadow-sm transition flex items-center gap-1.5 cursor-pointer">
                <span>+ Nuovo Account</span>
              </button>
              <button onclick="app.forceCloudRefresh()" title="Sincronizza subito con il Cloud Firebase" class="bg-white/10 hover:bg-white/20 text-white font-semibold text-xs px-3 py-2.5 rounded-xl border border-white/20 shadow-sm transition flex items-center gap-1.5 cursor-pointer">
                <svg class="w-3.5 h-3.5 text-yellow-300" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"/></svg>
                <span>Sincronizza Cloud</span>
              </button>
              <button onclick="app.exportBackupData()" title="Esporta file backup JSON" class="bg-white/10 hover:bg-white/20 text-white font-semibold text-xs px-3 py-2.5 rounded-xl border border-white/20 shadow-sm transition flex items-center gap-1.5 cursor-pointer">
                <svg class="w-3.5 h-3.5 text-yellow-300" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"/></svg>
                <span>Backup</span>
              </button>
              <label title="Importa file backup JSON" class="bg-white/10 hover:bg-white/20 text-white font-semibold text-xs px-3 py-2.5 rounded-xl border border-white/20 shadow-sm transition flex items-center gap-1.5 cursor-pointer">
                <svg class="w-3.5 h-3.5 text-yellow-300" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l4-4m0 0l4 4m-4-4v12"/></svg>
                <span>Importa</span>
                <input type="file" id="backup-file-input" accept=".json,application/json" class="hidden" onchange="app.importBackupData(event)">
              </label>
            </div>
          </div>
        </div>



        <!-- Barra Filtri Competizioni & Ricerca Live -->
        <div class="space-y-3 pb-5 border-b border-gray-100">
          <!-- Filtri chip per categoria / iscrizione -->
          <div class="flex items-center gap-2 flex-wrap">
            <span class="text-xs font-bold text-gray-700 mr-1">Filtra per Competizione:</span>
            ${[
              { id: "all", label: "Tutti gli Account", count: accountsList.length },
              { id: "enrolled", label: "Iscritti al Torneo", count: inTournamentCount },
              { id: "unenrolled", label: "Non ancora Iscritti", count: notInTournamentCount },
              ...(catCounts["Da Assegnare"] > 0 ? [{ id: "Da Assegnare", label: "Da Assegnare", count: catCounts["Da Assegnare"] }] : []),
              { id: "Pre Agonistica U12", label: "Pre Ag. U12", count: catCounts["Pre Agonistica U12"] },
              { id: "Pre Agonistica", label: "Pre Agonistica", count: catCounts["Pre Agonistica"] },
              { id: "SAT", label: "SAT", count: catCounts["SAT"] }
            ].map(chip => {
              const isActive = activeFilter === chip.id;
              const activeClass = isActive
                ? "bg-blue-600 text-white font-bold shadow-sm"
                : "bg-gray-100 text-gray-700 hover:bg-gray-200 font-medium";
              return `
                <button type="button" onclick="app.setAdminAccountsCategoryFilter('${chip.id}')" class="text-xs px-2.5 py-1 rounded-xl transition flex items-center gap-1.5 cursor-pointer ${activeClass}">
                  <span>${chip.label}</span>
                  <span class="text-[10px] px-1.5 py-0.2 rounded-full font-bold ${isActive ? 'bg-white text-blue-900' : 'bg-gray-200 text-gray-800'}">${chip.count}</span>
                </button>
              `;
            }).join('')}
          </div>

          <!-- Barra Ricerca -->
          <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pt-2">
            <div class="relative w-full sm:w-80">
              <input type="text" id="accounts-search-input" value="${this.accountsSearchQuery}" placeholder="Cerca per nome, email o classifica..." class="w-full text-xs sm:text-sm pl-8 pr-3 py-2 border rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none">
              <svg class="w-4 h-4 text-gray-400 absolute left-2.5 top-2.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/>
              </svg>
            </div>
            <div class="text-xs text-gray-500">
              Visualizzati <strong>${filteredAccounts.length}</strong> su <strong>${accountsList.length}</strong> account
            </div>
          </div>
        </div>
    `;

    if (filteredAccounts.length === 0) {
      html += `
        <div class="text-center py-12 bg-gray-50/50 rounded-xl border border-dashed border-gray-300 p-8 my-6">
          <div class="w-12 h-12 bg-yellow-50 text-yellow-700 border border-yellow-200 rounded-2xl flex items-center justify-center mx-auto mb-3 shadow-sm">
            <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z"/>
            </svg>
          </div>
          <h3 class="text-base font-bold text-gray-800 mb-1">Nessun account trovato</h3>
          <p class="text-xs text-gray-500 max-w-sm mx-auto mb-4">
            ${this.accountsSearchQuery || activeFilter !== 'all' ? `Nessun account corrisponde ai filtri selezionati.` : "Non ci sono account registrati nel sistema."}
          </p>
          <div class="flex items-center justify-center gap-2">
            <button onclick="app.setAdminAccountsCategoryFilter('all'); app.accountsSearchQuery = ''; app.renderAdminAccountsView(document.getElementById('admin-accounts-container'));" class="bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-semibold px-3.5 py-2 rounded-xl transition">
              Azzera Filtri
            </button>
            <button onclick="app.openAdminAccountModal(null, false)" class="bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold px-4 py-2 rounded-xl shadow transition">
              + Crea Nuovo Account
            </button>
          </div>
        </div>
      `;
    } else {
      html += `
        <div class="overflow-x-auto mt-4">
          <table class="w-full text-left text-xs sm:text-sm border-collapse">
            <thead>
              <tr class="bg-gray-50 text-gray-600 uppercase text-[11px] font-semibold border-b border-gray-200">
                <th class="py-3 px-3 w-10 text-center">#</th>
                <th class="py-3 px-3">Atleta (Cognome Nome)</th>
                <th class="py-3 px-3">Email (Account)</th>
                <th class="py-3 px-3">Privacy & Accesso</th>
                <th class="py-3 px-3">Nascita / FITP</th>
                <th class="py-3 px-3">Ruolo</th>
                <th class="py-3 px-3">Iscrizione Competizione</th>
                <th class="py-3 px-3 text-right">Azioni</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100">
              ${filteredAccounts.map((acc, idx) => {
                const linkedPlayer = this.getPlayerForAccount(acc);
                const safeEmail = (acc.email || "").toLowerCase().replace(/[^a-z0-9]/g, "_");
                const avatarHtml = this.getAvatarMarkup(acc, "w-7 h-7", "text-[10px]");
                const compName = linkedPlayer
                  ? (linkedPlayer.category || acc.category || "Da Assegnare")
                  : (acc.category || "Non Iscritto");
                const { firstName: accFn, lastName: accLn } = this.splitName(acc);
                const accDisplayName = accLn 
                  ? `<span class="font-extrabold uppercase text-gray-950">${this.escapeHtml(accLn)}</span> <span class="font-medium text-gray-700">${this.escapeHtml(accFn)}</span>` 
                  : this.escapeHtml(acc.name || 'Utente');

                return `
                  <tr class="hover:bg-gray-50/80 transition ${!linkedPlayer ? 'bg-amber-50/25' : ''}">
                    <td class="py-3 px-3 font-mono text-center text-gray-400 font-semibold">${idx + 1}</td>
                    <td class="py-3 px-3 font-bold text-gray-900">
                      <div class="flex items-center gap-2.5">
                        <div class="w-7 h-7 rounded-full overflow-hidden flex-shrink-0 flex items-center justify-center bg-blue-900 text-yellow-300 shadow-sm font-bold">
                          ${avatarHtml}
                        </div>
                        <span class="truncate max-w-[170px] inline-flex items-center gap-1">${accDisplayName}</span>
                      </div>
                    </td>
                    <td class="py-3 px-3 font-medium text-gray-800 font-mono text-xs">
                      <span class="truncate max-w-[170px] inline-block" title="${acc.email}">${acc.email}</span>
                    </td>
                    <td class="py-3 px-3">
                      <span class="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-lg" title="Password protetta per la privacy dell'utente">
                        <svg class="w-3.5 h-3.5 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"/></svg>
                        <span>•••••••• (Protetto)</span>
                      </span>
                    </td>
                    <td class="py-3 px-3 text-gray-600 font-mono text-xs whitespace-nowrap">
                      <div>${this.formatDate(acc.birthDate)}</div>
                      <div class="text-[10px] text-gray-400 font-sans font-semibold">FITP: <span class="text-gray-700 font-mono">${acc.ranking || 'NC'}</span></div>
                    </td>
                    <td class="py-3 px-3">
                      ${acc.role === 'admin' ? `
                        <span class="bg-yellow-400 text-blue-950 font-black text-[10px] uppercase px-2 py-0.5 rounded shadow-sm">Admin</span>
                      ` : `
                        <span class="bg-slate-100 text-slate-600 font-medium text-[10px] uppercase px-2 py-0.5 rounded">Giocatore</span>
                      `}
                    </td>
                    <td class="py-3 px-3">
                      ${linkedPlayer ? `
                        <div class="space-y-1">
                          <div class="flex items-center gap-1.5 flex-wrap">
                            ${this.getCategoryBadgeMarkup(compName)}
                            <span class="bg-emerald-100 text-emerald-800 font-bold text-[10px] px-2 py-0.5 rounded-full inline-flex items-center gap-1">
                              <svg class="w-3 h-3 text-emerald-700" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M5 13l4 4L19 7"/></svg>
                              <span>Iscritto</span>
                            </span>
                          </div>
                          <div class="flex items-center gap-1.5 text-[11px] text-gray-500">
                            <span class="text-[10px]">Sposta:</span>
                            <select onchange="app.changePlayerCategory('${linkedPlayer.id}', this.value)" class="text-[11px] py-0.5 px-1.5 border border-gray-300 rounded-md bg-white font-medium focus:ring-1 focus:ring-blue-500">
                              ${TournamentManager.CATEGORIES.map(c => `<option value="${c}" ${c === compName ? 'selected' : ''}>${c}</option>`).join('')}
                            </select>
                            <button type="button" onclick="app.removeAccountFromTournament('${acc.email}')" title="Rimuovi dal torneo" class="text-[10px] text-rose-600 hover:text-rose-800 font-semibold px-1.5 py-0.5 rounded hover:bg-rose-50 transition cursor-pointer">
                              Rimuovi
                            </button>
                          </div>
                        </div>
                      ` : `
                        <div class="space-y-1.5">
                          <span class="inline-flex items-center gap-1 bg-amber-100 text-amber-900 font-semibold text-[11px] px-2 py-0.5 rounded-full whitespace-nowrap">
                            <svg class="w-3 h-3 text-amber-700" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"/></svg>
                            Non iscritto al torneo
                          </span>
                          <div class="flex items-center gap-1.5">
                            <select id="enroll-cat-${safeEmail}" class="text-[11px] py-1 px-2 border border-gray-300 rounded-lg bg-white font-medium focus:ring-1 focus:ring-blue-500">
                              ${TournamentManager.CATEGORIES.map(c => `<option value="${c}" ${c === compName ? 'selected' : ''}>${c}</option>`).join('')}
                            </select>
                            <button onclick="app.enrollAccountWithCategory('${acc.email}', document.getElementById('enroll-cat-${safeEmail}').value)" title="Iscrivi questo account alla competizione scelta" class="bg-yellow-400 hover:bg-yellow-500 text-blue-950 font-black text-[11px] px-2.5 py-1 rounded-lg shadow-sm transition whitespace-nowrap cursor-pointer">
                              + Iscrivi
                            </button>
                          </div>
                        </div>
                      `}
                    </td>
                    <td class="py-3 px-3 text-right space-x-1 whitespace-nowrap">
                      <button onclick="app.openAdminAccountModal('${acc.email}')" class="text-xs text-blue-700 hover:text-blue-900 font-medium px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 transition cursor-pointer">
                        Modifica
                      </button>
                      <button onclick="app.deleteAccount('${acc.email}')" class="text-xs text-rose-600 hover:text-rose-800 font-medium px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 transition cursor-pointer">
                        Elimina
                      </button>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      `;
    }

    html += `</div>`;
    container.innerHTML = html;

    // Ricollega ricerca live accounts
    const accSearch = document.getElementById("accounts-search-input");
    if (accSearch) {
      accSearch.addEventListener("input", (e) => {
        this.accountsSearchQuery = e.target.value.toLowerCase().trim();
        this.renderAdminAccountsView(container);
        const newSearch = document.getElementById("accounts-search-input");
        if (newSearch) {
          newSearch.focus();
          newSearch.selectionStart = newSearch.selectionEnd = newSearch.value.length;
        }
      });
    }
  }

  openAdminAccountModal(email = null, forNewAthlete = false) {
    if (!this.isAdmin) {
      this.showToast("Solo l'amministratore può gestire gli account.", "error");
      return;
    }

    const titleEl = document.getElementById("admin-account-modal-title");
    const submitBtn = document.getElementById("admin-account-submit-btn");
    const origEmailInput = document.getElementById("admin-account-orig-email");
    const fnInput = document.getElementById("admin-account-firstname-input");
    const lnInput = document.getElementById("admin-account-lastname-input");
    const emInput = document.getElementById("admin-account-email-input");
    const pwInput = document.getElementById("admin-account-password-input");
    const bdInput = document.getElementById("admin-account-birthdate-input");
    const rkInput = document.getElementById("admin-account-ranking-input");
    const catSelect = document.getElementById("admin-account-category-select");
    const roleSelect = document.getElementById("admin-account-role-select");
    const alsoPlayerWrapper = document.getElementById("admin-account-also-player-wrapper");
    const alsoPlayerCheckbox = document.getElementById("admin-account-also-player");

    if (pwInput) pwInput.type = "password";

    if (email) {
      const accounts = this.loadAccounts();
      const acc = accounts[email.toLowerCase().trim()];
      if (!acc) {
        this.showToast("Account non trovato.", "error");
        return;
      }
      if (titleEl) titleEl.textContent = `Modifica Account (${acc.name || acc.email})`;
      if (submitBtn) submitBtn.textContent = "Salva Modifiche";
      if (origEmailInput) origEmailInput.value = acc.email;
      if (fnInput) fnInput.value = acc.firstName || (acc.name ? acc.name.split(" ")[0] : "");
      if (lnInput) lnInput.value = acc.lastName || (acc.name ? acc.name.split(" ").slice(1).join(" ") : "");
      if (emInput) emInput.value = acc.email || "";
      if (pwInput) {
        pwInput.value = "";
        pwInput.placeholder = "•••••••• (lascia vuoto per non modificare)";
        pwInput.required = false;
      }
      const pwLabel = document.getElementById("admin-account-password-label");
      if (pwLabel) pwLabel.textContent = "Reimposta Password (opzionale)";
      const pwHelp = document.getElementById("admin-account-password-help");
      if (pwHelp) pwHelp.classList.remove("hidden");
      if (bdInput) bdInput.value = acc.birthDate || "";
      if (rkInput) rkInput.value = acc.ranking || "NC";
      if (catSelect) catSelect.value = acc.category || this.tournamentManager.getPlayerCategory(acc);
      if (roleSelect) roleSelect.value = acc.role || "player";

      const linkedPlayer = this.getPlayerForAccount(acc);
      if (alsoPlayerWrapper) {
        if (linkedPlayer) {
          alsoPlayerWrapper.classList.add("hidden");
          if (alsoPlayerCheckbox) alsoPlayerCheckbox.checked = false;
        } else {
          alsoPlayerWrapper.classList.remove("hidden");
          if (alsoPlayerCheckbox) alsoPlayerCheckbox.checked = true;
        }
      }
    } else {
      if (titleEl) titleEl.textContent = forNewAthlete ? "Nuovo Atleta - Creazione Profilo & Accesso" : "Crea Nuovo Account";
      if (submitBtn) submitBtn.textContent = forNewAthlete ? "Crea Profilo & Inserisci nel Torneo" : "Crea Account";
      if (origEmailInput) origEmailInput.value = "";
      if (fnInput) fnInput.value = "";
      if (lnInput) lnInput.value = "";
      if (emInput) emInput.value = "";
      if (pwInput) {
        pwInput.value = "";
        pwInput.placeholder = "Minimo 4 caratteri (es. momy)";
        pwInput.required = true;
      }
      const pwLabel = document.getElementById("admin-account-password-label");
      if (pwLabel) pwLabel.textContent = "Password Iniziale *";
      const pwHelp = document.getElementById("admin-account-password-help");
      if (pwHelp) pwHelp.classList.add("hidden");
      if (bdInput) bdInput.value = "";
      if (rkInput) rkInput.value = "NC";
      if (catSelect) catSelect.value = (this.selectedCategory !== "all" && this.selectedCategory !== "Da Assegnare") ? this.selectedCategory : "Da Assegnare";
      if (roleSelect) roleSelect.value = "player";
      if (alsoPlayerWrapper) alsoPlayerWrapper.classList.remove("hidden");
      if (alsoPlayerCheckbox) alsoPlayerCheckbox.checked = true;
    }

    this.openModal("modal-admin-account");
    setTimeout(() => {
      if (fnInput) fnInput.focus();
    }, 150);
  }

  // Salvataggio Account da parte dell'Admin (con controllo tassativo unicità email)
  handleSaveAdminAccount() {
    if (!this.isAdmin) return;

    const origEmail = (document.getElementById("admin-account-orig-email")?.value || "").trim().toLowerCase();
    const firstName = document.getElementById("admin-account-firstname-input")?.value.trim() || "";
    const lastName = document.getElementById("admin-account-lastname-input")?.value.trim() || "";
    const email = (document.getElementById("admin-account-email-input")?.value || "").trim().toLowerCase();
    const password = document.getElementById("admin-account-password-input")?.value || "";
    const birthDate = document.getElementById("admin-account-birthdate-input")?.value.trim() || "";
    const ranking = document.getElementById("admin-account-ranking-input")?.value.trim() || "NC";
    const category = document.getElementById("admin-account-category-select")?.value || this.tournamentManager.getPlayerCategory({ birthDate });
    const role = document.getElementById("admin-account-role-select")?.value || "player";
    const alsoPlayer = document.getElementById("admin-account-also-player")?.checked ?? false;

    if (!firstName || !lastName) {
      alert("Inserisci sia il Nome che il Cognome.");
      return;
    }
    if (!email) {
      alert("Inserisci un indirizzo email valido.");
      return;
    }

    const prevAcc = origEmail ? (this.accounts[origEmail] || {}) : {};
    let finalPassword = password;
    if (origEmail && !password) {
      finalPassword = prevAcc.password || "momy";
    } else if (!finalPassword || finalPassword.length < 4) {
      alert("La password deve contenere almeno 4 caratteri.");
      return;
    }
    if (!birthDate) {
      alert("Inserisci la data di nascita.");
      return;
    }

    const accounts = this.loadAccounts();

    // CONTROLLO UNICITÀ EMAIL: non possono esistere due o più account con la stessa mail
    if (!origEmail && accounts[email]) {
      alert(`Errore: esiste già un account registrato con l'email "${email}".\n\nNon possono esistere due o più account con la stessa mail.`);
      return;
    }
    if (origEmail && email !== origEmail && accounts[email]) {
      alert(`Errore: l'email "${email}" appartiene già a un altro account registrato.\n\nNon possono esistere due o più account con la stessa mail.`);
      return;
    }

    // Se l'email è stata modificata, cancella la vecchia chiave
    if (origEmail && email !== origEmail) {
      delete accounts[origEmail];
    }

    const fullName = `${firstName} ${lastName}`.trim();

    const updatedAccount = {
      ...prevAcc,
      firstName,
      lastName,
      name: fullName,
      email,
      password: finalPassword,
      birthDate,
      ranking,
      category,
      role: isUserAdmin(email) ? "admin" : role,
      biometricsEnabled: prevAcc.biometricsEnabled ?? true
    };

    accounts[email] = updatedAccount;
    this.saveAccounts(accounts);
    this.pushSingleAccountToFirebase(email, updatedAccount);

    // Se l'admin sta modificando il proprio account attualmente loggato
    if (this.user && (this.user.email.toLowerCase() === origEmail || this.user.email.toLowerCase() === email)) {
      this.user = { ...this.user, ...updatedAccount };
      this.saveUser(this.user);
    }

    // Aggiorna anche l'eventuale atleta collegato nel torneo
    const linkedPlayer = this.getPlayerForAccount(updatedAccount) || (origEmail ? this.state.players.find(p => (p.email && p.email.toLowerCase() === origEmail) || (p.userId && p.userId.toLowerCase() === origEmail)) : null);
    if (linkedPlayer) {
      linkedPlayer.firstName = firstName;
      linkedPlayer.lastName = lastName;
      linkedPlayer.name = fullName;
      linkedPlayer.birthDate = birthDate;
      linkedPlayer.ranking = ranking;
      linkedPlayer.category = category;
      linkedPlayer.email = email;
      linkedPlayer.userId = email;
      this.tournamentManager.ensureCategories();
      this.saveState();
    } else if (alsoPlayer) {
      const newPlayer = {
        id: `p-${Date.now()}`,
        firstName,
        lastName,
        name: fullName,
        birthDate,
        ranking,
        category,
        notes: "",
        email,
        userId: email,
        photoUrl: "",
        status: "confermato"
      };
      this.state.players.push(newPlayer);
      this.tournamentManager.ensureCategories();
      this.saveState();
    }

    this.closeModal("modal-admin-account");
    this.showToast(origEmail ? `Account "${fullName}" aggiornato!` : `Account "${fullName}" creato con successo!`, "success");
    this.render();
  }

  // Eliminazione account da parte dell'Admin
  deleteAccount(email) {
    if (!this.isAdmin) {
      this.showToast("Solo l'amministratore può eliminare account.", "error");
      return;
    }
    const cleanEmail = (email || "").toLowerCase().trim();
    const accounts = this.loadAccounts();
    const acc = accounts[cleanEmail];
    if (!acc) {
      this.showToast("Account non trovato.", "error");
      return;
    }

    if (isUserAdmin(cleanEmail) && this.user && this.user.email.toLowerCase() === cleanEmail) {
      if (!confirm("ATTENZIONE: Stai per eliminare il tuo stesso account Amministratore. Sei sicuro di voler procedere?")) {
        return;
      }
    } else {
      if (!confirm(`Sei sicuro di voler eliminare l'account di ${acc.name || acc.email} (${acc.email})?\n\nQuesta operazione cancellerà le relative credenziali di accesso.`)) {
        return;
      }
    }

    const linkedPlayer = this.getPlayerForAccount(acc);
    if (linkedPlayer) {
      if (confirm(`L'account "${acc.name || acc.email}" è anche presente come atleta nel torneo.\n\nVuoi rimuovere anche l'atleta dall'elenco iscritti del torneo?\n\n- Premi OK per eliminare sia l'account che l'atleta\n- Premi Annulla per eliminare solo l'account e mantenere l'atleta`)) {
        this.state.players = this.state.players.filter(p => p.id !== linkedPlayer.id);
        this.saveState();
      }
    }

    delete accounts[cleanEmail];
    localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
    this.accounts = accounts;

    if (this.db) {
      const key = this.encodeEmailKey(cleanEmail);
      this.db.ref(`torneo_momy/accounts/${key}`).remove().catch(err => {
        console.warn("Errore eliminazione account da Firebase:", err);
      });
    }

    if (this.user && this.user.email.toLowerCase() === cleanEmail) {
      this.logout();
      return;
    }

    this.showToast(`Account di "${acc.name || acc.email}" eliminato.`, "info");
    this.render();
  }

  // Inserisce un account registrato tra gli atleti ufficiali del torneo
  insertAccountIntoTournament(email, specificCategory = null) {
    if (!this.isAdmin) {
      this.showToast("Solo l'amministratore può inserire giocatori nel torneo.", "error");
      return;
    }
    const cleanEmail = (email || "").toLowerCase().trim();
    const accounts = this.loadAccounts();
    const acc = accounts[cleanEmail];
    if (!acc) {
      this.showToast("Account non trovato.", "error");
      return;
    }

    const existingPlayer = this.getPlayerForAccount(acc);
    // Preserva la categoria già assegnata se non ne viene specificata una nuova esplicitamente
    let chosenCat = specificCategory;
    if (!chosenCat) {
      if (existingPlayer && existingPlayer.category && TournamentManager.CATEGORIES.includes(existingPlayer.category)) {
        chosenCat = existingPlayer.category;
      } else if (acc.category && TournamentManager.CATEGORIES.includes(acc.category)) {
        chosenCat = acc.category;
      } else {
        chosenCat = "Da Assegnare";
      }
    }

    if (existingPlayer) {
      if (chosenCat && chosenCat !== "Da Assegnare") {
        existingPlayer.category = chosenCat;
        acc.category = chosenCat;
      }
      this.saveAccounts(accounts);
      this.pushSingleAccountToFirebase(cleanEmail, acc);
      this.tournamentManager.ensureCategories();
      this.saveState();
      this.showToast(`Atleta "${acc.name || cleanEmail}" inserito in "${existingPlayer.category}"!`, "success");
      this.render();
      return;
    }

    const firstName = acc.firstName || (acc.name ? acc.name.split(" ")[0] : "");
    const lastName = acc.lastName || (acc.name ? acc.name.split(" ").slice(1).join(" ") : "");
    const fullName = acc.name || `${firstName} ${lastName}`.trim();

    acc.category = chosenCat;
    this.saveAccounts(accounts);
    this.pushSingleAccountToFirebase(cleanEmail, acc);

    const newPlayer = {
      id: `p-${Date.now()}`,
      firstName,
      lastName,
      name: fullName,
      birthDate: acc.birthDate || "",
      ranking: acc.ranking || "NC",
      category: chosenCat,
      notes: "",
      email: acc.email,
      userId: acc.email,
      photoUrl: acc.photoUrl || "",
      status: "confermato"
    };

    this.state.players.push(newPlayer);
    this.tournamentManager.ensureCategories();
    this.saveState();
    this.showToast(`Atleta "${fullName}" iscritto con successo a "${chosenCat}"!`, "success");
    this.render();
  }

  enrollAccountWithCategory(email, category) {
    this.insertAccountIntoTournament(email, category);
  }

  changePlayerCategory(playerId, newCategory) {
    if (!this.isAdmin) return;
    const p = this.state.players.find(x => x.id === playerId);
    if (!p) return;
    p.category = newCategory;

    const email = (p.email || p.userId || "").toLowerCase().trim();
    if (email) {
      const accounts = this.loadAccounts();
      if (accounts[email]) {
        accounts[email].category = newCategory;
        this.saveAccounts(accounts);
        this.pushSingleAccountToFirebase(email, accounts[email]);
      }
    }

    this.tournamentManager.ensureCategories();
    this.saveState();
    this.showToast(`Competizione di ${p.name} modificata in "${newCategory}"!`, "success");
    this.render();
  }

  removeAccountFromTournament(email) {
    if (!this.isAdmin) return;
    const cleanEmail = (email || "").toLowerCase().trim();
    const accounts = this.loadAccounts();
    const acc = accounts[cleanEmail];
    const linkedPlayer = this.getPlayerForAccount(acc || { email: cleanEmail });
    if (!linkedPlayer) return;

    if (confirm(`Rimuovere "${linkedPlayer.name}" dalla competizione del torneo?\n\nL'account utente (${cleanEmail}) rimarrà attivo nell'app, ma l'atleta non parteciperà più alle gare.`)) {
      this.state.players = this.state.players.filter(p => p.id !== linkedPlayer.id);
      this.saveState();
      this.showToast(`Atleta rimosso dal torneo. L'account rimane attivo.`, "info");
      this.render();
    }
  }

  setAdminAccountsCategoryFilter(filter) {
    this.adminAccountsCategoryFilter = filter;
    const container = document.getElementById("admin-accounts-container") || document.getElementById("players-container");
    if (container) {
      this.renderAdminAccountsView(container);
    }
  }

  // Esporta tutti i dati (Account registrati e Torneo) in formato JSON
  exportBackupData() {
    try {
      const accounts = this.loadAccounts();
      const accountsList = Object.values(accounts);
      const data = {
        version: "torneo-momy-v7",
        exportedAt: new Date().toISOString(),
        accountsCount: accountsList.length,
        playersCount: this.state.players ? this.state.players.length : 0,
        accounts: accounts,
        state: this.state
      };
      const jsonStr = JSON.stringify(data, null, 2);
      const blob = new Blob([jsonStr], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const dateStr = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `torneo_momy_backup_${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      this.showToast(`Backup esportato con successo! (${accountsList.length} account)`, "success");
    } catch (e) {
      console.error("Errore esportazione", e);
      alert("Errore durante l'esportazione del backup: " + e.message);
    }
  }

  // Importa i dati da un file JSON (permette di trasferire account e giocatori tra telefono e desktop)
  importBackupData(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const content = e.target.result;
        const data = JSON.parse(content);

        if (!data.accounts && !data.state) {
          alert("Formato file non valido: il file selezionato non sembra essere un backup del Torneo Momy.");
          return;
        }

        const countAccounts = data.accounts ? Object.keys(data.accounts).length : 0;
        const countPlayers = (data.state && Array.isArray(data.state.players)) ? data.state.players.length : 0;

        if (confirm(`Confermi il ripristino di questo backup?\n\n- Account trovati nel file: ${countAccounts}\n- Atleti nel torneo: ${countPlayers}\n\nI dati verranno integrati con quelli attuali del dispositivo.`)) {
          // Unisci account
          if (data.accounts && typeof data.accounts === "object") {
            const currentAccounts = this.loadAccounts();
            const mergedAccounts = { ...currentAccounts, ...data.accounts };
            this.saveAccounts(mergedAccounts);
          }

          // Unisci dati del torneo (giocatori, tabellone, ecc.)
          if (data.state && typeof data.state === "object") {
            if (Array.isArray(data.state.players)) {
              const currentPlayers = Array.isArray(this.state.players) ? this.state.players : [];
              const playerMap = new Map();
              currentPlayers.forEach(p => playerMap.set(p.id || p.email || p.name, p));
              data.state.players.forEach(p => playerMap.set(p.id || p.email || p.name, p));
              this.state.players = Array.from(playerMap.values());
            }
            if (data.state.bracket) {
              this.state.bracket = data.state.bracket;
            }
            if (data.state.tournament) {
              this.state.tournament = { ...this.state.tournament, ...data.state.tournament };
            }
            this.saveState();
            this.tournamentManager = new TournamentManager(this.state);
          }

          this.showToast("Dati importati e sincronizzati con successo!", "success");
          this.render();
        }
      } catch (err) {
        console.error("Errore lettura file backup", err);
        alert("Errore durante la lettura del file: " + err.message);
      } finally {
        event.target.value = "";
      }
    };
    reader.readAsText(file);
  }

  // Mostra il modale di scelta: Nuovo Atleta (con Profilo) vs Seleziona tra Account Esistenti
  openNewPlayerModal(fromProfile = false) {
    if (!this.isAdmin) {
      this.showToast("Operazione riservata all'amministrazione del torneo.", "error");
      return;
    }
    this.openModal("modal-choose-insert-athlete");
  }

  // Flusso 1: Crea da zero atleta con credenziali e profilo account
  startCreateNewPlayerAndProfile() {
    this.closeModal("modal-choose-insert-athlete");
    this.openAdminAccountModal(null, true);
  }

  // Flusso rapido alternativo: solo scheda atleta (senza credenziali login)
  startCreateQuickPlayerOnly() {
    this.closeModal("modal-choose-insert-athlete");
    this.openDirectPlayerModal();
  }

  openDirectPlayerModal() {
    if (!this.isAdmin) {
      this.showToast("Operazione riservata all'amministrazione del torneo.", "error");
      return;
    }

    const modalTitle = document.getElementById("player-modal-title");
    const submitBtn = document.getElementById("player-submit-btn");
    if (modalTitle) modalTitle.textContent = "Inserisci Atleta (Rapido)";
    if (submitBtn) submitBtn.textContent = "Aggiungi Atleta";
    
    document.getElementById("player-id-input").value = "";

    const fnInput = document.getElementById("player-firstname-input");
    const lnInput = document.getElementById("player-lastname-input");
    const emInput = document.getElementById("player-email-input");
    const bdInput = document.getElementById("player-birthdate-input");
    const rkInput = document.getElementById("player-ranking-input");
    const catSelect = document.getElementById("player-category-select");
    const notesInput = document.getElementById("player-notes-input");

    fnInput.value = "";
    lnInput.value = "";
    if (emInput) emInput.value = "";
    bdInput.value = "";
    rkInput.value = "NC";
    if (catSelect) catSelect.value = (this.selectedCategory !== "all" && this.selectedCategory !== "Da Assegnare") ? this.selectedCategory : "Da Assegnare";
    notesInput.value = "";

    this.openModal("modal-player");
    setTimeout(() => {
      fnInput.focus();
    }, 150);
  }

  // Flusso 2: Seleziona tra gli account già registrati nel sistema
  openSelectExistingAccountModal() {
    this.closeModal("modal-choose-insert-athlete");
    this.selectAccountSearchQuery = "";
    this.selectAccountFilter = "all";
    const sInput = document.getElementById("select-account-search-input");
    if (sInput) sInput.value = "";
    this.setSelectAccountFilter("all");
    this.openModal("modal-select-existing-account");
  }

  setSelectAccountFilter(filter) {
    this.selectAccountFilter = filter;
    const btnAll = document.getElementById("select-account-filter-all");
    const btnUnenrolled = document.getElementById("select-account-filter-unenrolled");
    if (filter === "all") {
      if (btnAll) btnAll.className = "text-xs px-3 py-1.5 rounded-xl font-bold bg-blue-600 text-white shadow-sm transition";
      if (btnUnenrolled) btnUnenrolled.className = "text-xs px-3 py-1.5 rounded-xl font-medium bg-gray-100 text-gray-700 hover:bg-gray-200 transition";
    } else {
      if (btnAll) btnAll.className = "text-xs px-3 py-1.5 rounded-xl font-medium bg-gray-100 text-gray-700 hover:bg-gray-200 transition";
      if (btnUnenrolled) btnUnenrolled.className = "text-xs px-3 py-1.5 rounded-xl font-bold bg-amber-500 text-blue-950 shadow-sm transition";
    }
    this.renderSelectExistingAccountsList();
  }

  renderSelectExistingAccountsList() {
    const container = document.getElementById("select-account-list-container");
    const countLabel = document.getElementById("select-account-count-label");
    if (!container) return;

    const accounts = this.loadAccounts();
    const accountsList = Object.values(accounts).sort((a, b) => this.compareByLastName(a, b));

    const q = (this.selectAccountSearchQuery || "").toLowerCase();
    const filtered = accountsList.filter(acc => {
      const linkedPlayer = this.getPlayerForAccount(acc);
      const isOfficiallyEnrolled = linkedPlayer && linkedPlayer.category && TournamentManager.CATEGORIES.includes(linkedPlayer.category);
      if (this.selectAccountFilter === "unenrolled" && isOfficiallyEnrolled) {
        return false;
      }
      if (!q) return true;
      const fn = (acc.firstName || "").toLowerCase();
      const ln = (acc.lastName || "").toLowerCase();
      const name = (acc.name || "").toLowerCase();
      const em = (acc.email || "").toLowerCase();
      return fn.includes(q) || ln.includes(q) || name.includes(q) || em.includes(q);
    });

    if (countLabel) {
      const unenrolledTotal = accountsList.filter(a => {
        const lp = this.getPlayerForAccount(a);
        return !(lp && lp.category && TournamentManager.CATEGORIES.includes(lp.category));
      }).length;
      countLabel.textContent = `${filtered.length} account visualizzati • ${unenrolledTotal} non ancora assegnati a una categoria`;
    }

    if (filtered.length === 0) {
      container.innerHTML = `
        <div class="text-center py-10 text-gray-500 text-xs">
          <div class="w-10 h-10 bg-gray-100 text-gray-400 rounded-full flex items-center justify-center mx-auto mb-2">
            <svg class="w-5 h-5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/></svg>
          </div>
          Nessun account corrisponde ai criteri di ricerca.
        </div>
      `;
      return;
    }

    container.innerHTML = filtered.map(acc => {
      const linkedPlayer = this.getPlayerForAccount(acc);
      const safeEmail = (acc.email || "").toLowerCase().replace(/[^a-z0-9]/g, "_");
      const avatarHtml = this.getAvatarMarkup(acc, "w-9 h-9", "text-xs");
      const defaultCat = (acc.category && acc.category !== "Da Assegnare" && TournamentManager.CATEGORIES.includes(acc.category))
        ? acc.category
        : (linkedPlayer?.category && TournamentManager.CATEGORIES.includes(linkedPlayer.category) ? linkedPlayer.category : ((this.selectedCategory !== "all" && this.selectedCategory !== "Da Assegnare") ? this.selectedCategory : "Da Assegnare"));
      const { firstName: accFn, lastName: accLn } = this.splitName(acc);
      const accDisplayName = accLn 
        ? `<span class="font-extrabold uppercase text-gray-950">${this.escapeHtml(accLn)}</span> <span class="font-medium text-gray-700">${this.escapeHtml(accFn)}</span>` 
        : this.escapeHtml(acc.name || 'Utente');

      return `
        <div class="py-3 px-3 rounded-xl hover:bg-gray-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition">
          <div class="flex items-center gap-3 min-w-0">
            <div class="w-9 h-9 rounded-full overflow-hidden flex-shrink-0 flex items-center justify-center bg-blue-900 text-yellow-300 font-bold shadow-sm">
              ${avatarHtml}
            </div>
            <div class="min-w-0">
              <div class="flex items-center gap-2 flex-wrap">
                <span class="font-bold text-xs sm:text-sm text-gray-900 truncate inline-flex items-center gap-1">${accDisplayName}</span>
                ${acc.role === 'admin' ? '<span class="bg-yellow-400 text-blue-950 font-black text-[9px] uppercase px-1.5 py-0.2 rounded">Admin</span>' : ''}
              </div>
              <div class="text-[11px] text-gray-500 font-mono truncate" title="${acc.email}">${acc.email}</div>
              <div class="text-[10px] text-gray-400 flex items-center gap-2 mt-0.5">
                <span>Nascita: ${this.formatDate(acc.birthDate)}</span>
                <span>•</span>
                <span>FITP: ${acc.ranking || 'NC'}</span>
              </div>
            </div>
          </div>

          <div class="flex items-center gap-2 flex-shrink-0 sm:self-center">
            ${linkedPlayer ? `
              <div class="flex items-center gap-1.5 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-xl">
                <svg class="w-4 h-4 text-emerald-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M5 13l4 4L19 7"/></svg>
                <div class="text-[11px] font-bold text-emerald-900">
                  Iscritto a: <span class="text-blue-950 font-black">${linkedPlayer.category || 'Competizione'}</span>
                </div>
              </div>
            ` : `
              <div class="flex items-center gap-1.5 w-full sm:w-auto">
                <select id="modal-select-cat-${safeEmail}" class="text-xs py-1.5 px-2.5 border border-gray-300 rounded-xl bg-white font-medium focus:ring-1 focus:ring-blue-500 shadow-sm">
                  ${TournamentManager.CATEGORIES.map(c => `<option value="${c}" ${c === defaultCat ? 'selected' : ''}>${c}</option>`).join('')}
                </select>
                <button type="button" onclick="app.enrollAccountWithCategory('${acc.email}', document.getElementById('modal-select-cat-${safeEmail}').value); app.closeModal('modal-select-existing-account');" class="bg-yellow-400 hover:bg-yellow-300 text-blue-950 font-black text-xs px-3.5 py-1.5 rounded-xl shadow transition whitespace-nowrap cursor-pointer flex items-center gap-1">
                  <span>+ Iscrivi</span>
                </button>
              </div>
            `}
          </div>
        </div>
      `;
    }).join('');
  }

  editPlayer(id) {
    if (!this.isAdmin) {
      this.showToast("Operazione riservata all'amministrazione del torneo.", "error");
      return;
    }

    const p = this.state.players.find(x => x.id === id);
    if (!p) return;

    const modalTitle = document.getElementById("player-modal-title");
    const submitBtn = document.getElementById("player-submit-btn");
    if (modalTitle) modalTitle.textContent = "Modifica Dati Atleta";
    if (submitBtn) submitBtn.textContent = "Salva Atleta";
    document.getElementById("player-id-input").value = p.id;

    document.getElementById("player-firstname-input").value = p.firstName || (p.name ? p.name.split(' ')[0] : "") || "";
    document.getElementById("player-lastname-input").value = p.lastName || (p.name ? p.name.split(' ').slice(1).join(' ') : "") || "";
    const emInput = document.getElementById("player-email-input");
    if (emInput) emInput.value = p.email || p.userId || "";
    document.getElementById("player-birthdate-input").value = p.birthDate || "";
    document.getElementById("player-ranking-input").value = p.ranking || "NC";
    const catSelect = document.getElementById("player-category-select");
    if (catSelect) catSelect.value = p.category || this.tournamentManager.getPlayerCategory(p) || "Da Assegnare";
    document.getElementById("player-notes-input").value = p.notes || "";

    this.openModal("modal-player");
  }

  handleSavePlayer() {
    if (!this.isAdmin) {
      this.showToast("Operazione riservata all'amministrazione del torneo.", "error");
      return;
    }

    const id = document.getElementById("player-id-input").value;
    const firstName = document.getElementById("player-firstname-input").value.trim();
    const lastName = document.getElementById("player-lastname-input").value.trim();
    const email = (document.getElementById("player-email-input")?.value || "").trim().toLowerCase();
    const birthDate = document.getElementById("player-birthdate-input").value.trim();
    const ranking = document.getElementById("player-ranking-input").value.trim() || "NC";
    const categorySelect = document.getElementById("player-category-select");
    const category = categorySelect ? categorySelect.value : (this.tournamentManager.getPlayerCategory({ birthDate }) || "Da Assegnare");
    const notes = document.getElementById("player-notes-input").value.trim();

    if (!firstName || !lastName) {
      alert("Inserisci Nome e Cognome dell'atleta.");
      return;
    }

    if (!birthDate) {
      alert("Inserisci la data di nascita dell'atleta.");
      return;
    }

    const fullName = `${firstName} ${lastName}`.trim();
    const accounts = this.loadAccounts();

    // Se è stata inserita un'email, collega o crea l'account utente
    if (email) {
      let acc = accounts[email];
      if (!acc) {
        acc = {
          firstName,
          lastName,
          name: fullName,
          email,
          password: "momy",
          birthDate,
          ranking,
          category,
          role: isUserAdmin(email) ? "admin" : "player",
          biometricsEnabled: false
        };
        accounts[email] = acc;
        this.saveAccounts(accounts);
        this.pushSingleAccountToFirebase(email, acc);
      } else {
        acc.firstName = firstName;
        acc.lastName = lastName;
        acc.name = fullName;
        acc.category = category;
        if (birthDate) acc.birthDate = birthDate;
        if (ranking) acc.ranking = ranking;
        this.saveAccounts(accounts);
        this.pushSingleAccountToFirebase(email, acc);
      }
    }

    if (id) {
      // Modifica atleta esistente
      const idx = this.state.players.findIndex(x => x.id === id);
      if (idx !== -1) {
        const oldEmail = (this.state.players[idx].email || this.state.players[idx].userId || "").toLowerCase().trim();
        const effectiveEmail = email || oldEmail;
        this.state.players[idx] = {
          ...this.state.players[idx],
          firstName,
          lastName,
          name: fullName,
          birthDate,
          ranking,
          category,
          email: effectiveEmail,
          userId: effectiveEmail,
          notes
        };

        // Sincronizza anche sull'account registrato se presente
        if (effectiveEmail && accounts[effectiveEmail]) {
          accounts[effectiveEmail].category = category;
          accounts[effectiveEmail].firstName = firstName;
          accounts[effectiveEmail].lastName = lastName;
          accounts[effectiveEmail].name = fullName;
          accounts[effectiveEmail].birthDate = birthDate;
          accounts[effectiveEmail].ranking = ranking;
          this.saveAccounts(accounts);
          this.pushSingleAccountToFirebase(effectiveEmail, accounts[effectiveEmail]);
        }
      }
    } else {
      // Controllo duplicati
      const already = this.state.players.some(p =>
        p.firstName.toLowerCase() === firstName.toLowerCase() &&
        p.lastName.toLowerCase() === lastName.toLowerCase()
      );
      if (already) {
        alert(`L'atleta ${fullName} risulta già presente tra gli iscritti.`);
        return;
      }

      // Nuovo atleta inserito da admin
      const newPlayer = {
        id: `p-${Date.now()}`,
        firstName,
        lastName,
        name: fullName,
        birthDate,
        ranking,
        category,
        notes,
        email: email || "",
        userId: email || "",
        status: "confermato"
      };
      this.state.players.push(newPlayer);
    }

    this.tournamentManager.ensureCategories();
    this.saveState();
    this.pushStateToFirebase(this.state);
    this.closeModal("modal-player");
    this.showToast(`Dati di ${fullName} salvati con successo!`, "success");
    this.render();
  }

  deletePlayer(id) {
    if (!this.isAdmin) {
      this.showToast("Operazione riservata all'amministrazione del torneo.", "error");
      return;
    }
    const p = this.state.players.find(x => x.id === id);
    if (!p) return;

    if (confirm(`Sei sicuro di voler rimuovere ${p.name} dall'elenco iscritti?`)) {
      this.state.players = this.state.players.filter(x => x.id !== id);
      this.saveState();
      this.showToast("Atleta rimosso", "info");
    }
  }

  // ==========================================
  // SEZIONE 3: CALENDARIO PARTITE (ORARI & CAMPI)
  // ==========================================
  getAllMatches() {
    this.tournamentManager.ensureCategories();
    const categories = TournamentManager.CATEGORIES;
    const all = [];

    categories.forEach(cat => {
      this.tournamentManager.ensureGroups(cat);
      const groups = this.state.categoryGroups?.[cat] || {};

      const singleGroup = groups.single || groups.sinner;
      const singleMatches = singleGroup?.matches || [];
      singleMatches.forEach(m => {
        all.push({
          type: "group",
          category: cat,
          groupKey: "single",
          groupName: `Girone Unico (${cat})`,
          phase: `Girone Unico • ${cat}`,
          match: m
        });
      });

      this.tournamentManager.ensureBrackets(cat);
      const bracket = this.state.categoryBrackets?.[cat];
      if (bracket && bracket.rounds) {
        bracket.rounds.forEach((round, rIdx) => {
          (round.matches || []).forEach(m => {
            all.push({
              type: "bracket",
              category: cat,
              roundIndex: rIdx,
              roundName: round.name,
              phase: `Tabellone ${cat} • ${round.name}`,
              match: m
            });
          });
        });
      }
    });

    return all;
  }

  setScheduleFilter(key, value) {
    const scrollY = window.scrollY || window.pageYOffset || (document.documentElement ? document.documentElement.scrollTop : 0) || 0;
    if (key === "phase") this.schedulePhaseFilter = value;
    if (key === "court") this.scheduleCourtFilter = value;
    if (key === "status") this.scheduleStatusFilter = value;
    if (key === "search") this.scheduleSearchQuery = (value || "").toLowerCase().trim();
    this.renderScheduleView();
    window.scrollTo({ top: scrollY, behavior: "instant" });
    requestAnimationFrame(() => {
      window.scrollTo({ top: scrollY, behavior: "instant" });
    });
  }

  setScheduleDay(day) {
    // Preserva la posizione di scroll attuale per non riportare la pagina in alto su smartphone
    const scrollY = window.scrollY || window.pageYOffset || (document.documentElement ? document.documentElement.scrollTop : 0) || 0;
    this.scheduleSelectedDay = day; // "sabato", "domenica", "lunedi", "martedi", "unscheduled", "history"
    this.renderScheduleView();
    window.scrollTo({ top: scrollY, behavior: "instant" });
    requestAnimationFrame(() => {
      window.scrollTo({ top: scrollY, behavior: "instant" });
    });
  }

  setHistoryWeekend(weekendKey) {
    // Preserva la posizione di scroll attuale
    const scrollY = window.scrollY || window.pageYOffset || (document.documentElement ? document.documentElement.scrollTop : 0) || 0;
    this.historySelectedWeekend = weekendKey;
    this.scheduleSelectedDay = "history";
    this.renderScheduleView();
    window.scrollTo({ top: scrollY, behavior: "instant" });
    requestAnimationFrame(() => {
      window.scrollTo({ top: scrollY, behavior: "instant" });
    });
  }

  setScheduleCategoryFilter(cat) {
    const scrollY = window.scrollY || window.pageYOffset || (document.documentElement ? document.documentElement.scrollTop : 0) || 0;
    this.scheduleCategoryFilter = cat;
    this.renderScheduleView();
    window.scrollTo({ top: scrollY, behavior: "instant" });
    requestAnimationFrame(() => {
      window.scrollTo({ top: scrollY, behavior: "instant" });
    });
  }

  formatIsoDateLocal(d) {
    if (!d || isNaN(d.getTime())) return "";
    const yr = d.getFullYear();
    const mo = String(d.getMonth() + 1).padStart(2, '0');
    const da = String(d.getDate()).padStart(2, '0');
    return `${yr}-${mo}-${da}`;
  }

  addDaysToIsoDate(dateStr, days) {
    if (!dateStr || dateStr.length < 10) return "";
    const parts = dateStr.substring(0, 10).split('-');
    if (parts.length !== 3) return "";
    const y = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10) - 1;
    const d = parseInt(parts[2], 10);
    const dt = new Date(y, m, d + days, 12, 0, 0);
    return this.formatIsoDateLocal(dt);
  }

  setWeekendDates(satDate, sunDate, monDate = undefined, tueDate = undefined) {
    const scrollY = window.scrollY || window.pageYOffset || (document.documentElement ? document.documentElement.scrollTop : 0) || 0;
    if (!this.state.tournament) this.state.tournament = {};
    if (satDate) {
      this.state.tournament.saturdayDate = satDate;
      if (!sunDate && (!this.state.tournament.sundayDate || this.state.tournament.sundayDate <= satDate)) {
        const nextSun = this.addDaysToIsoDate(satDate, 1);
        if (nextSun) this.state.tournament.sundayDate = nextSun;
      }
    }
    if (sunDate) {
      this.state.tournament.sundayDate = sunDate;
    }
    if ((satDate || sunDate) && monDate === undefined) {
      const expectedMon = this.state.tournament.sundayDate ? this.addDaysToIsoDate(this.state.tournament.sundayDate, 1) : "";
      if (this.state.tournament.mondayDate && this.state.tournament.mondayDate !== expectedMon) {
        delete this.state.tournament.mondayDate;
      }
      delete this.state.tournament.mondayDisabled;
    }
    if ((satDate || sunDate) && tueDate === undefined) {
      const expectedTue = this.state.tournament.sundayDate ? this.addDaysToIsoDate(this.state.tournament.sundayDate, 2) : "";
      if (this.state.tournament.tuesdayDate && this.state.tournament.tuesdayDate !== expectedTue) {
        delete this.state.tournament.tuesdayDate;
      }
      delete this.state.tournament.tuesdayDisabled;
    }
    if (monDate !== undefined) {
      if (monDate) {
        this.state.tournament.mondayDate = monDate;
        delete this.state.tournament.mondayDisabled;
      } else {
        delete this.state.tournament.mondayDate;
        this.state.tournament.mondayDisabled = true;
        if (this.scheduleSelectedDay === "lunedi") {
          this.scheduleSelectedDay = "sabato";
        }
      }
    }
    if (tueDate !== undefined) {
      if (tueDate) {
        this.state.tournament.tuesdayDate = tueDate;
        delete this.state.tournament.tuesdayDisabled;
      } else {
        delete this.state.tournament.tuesdayDate;
        this.state.tournament.tuesdayDisabled = true;
        if (this.scheduleSelectedDay === "martedi") {
          this.scheduleSelectedDay = "sabato";
        }
      }
    }
    this.saveState();
    if (typeof window !== 'undefined' && window.getSelection) {
      try {
        window.getSelection().removeAllRanges();
      } catch (e) {}
    }
    if (document.activeElement && typeof document.activeElement.blur === 'function') {
      try {
        document.activeElement.blur();
      } catch (e) {}
    }
    this.renderScheduleView();
    window.scrollTo({ top: scrollY, behavior: "instant" });
    requestAnimationFrame(() => {
      window.scrollTo({ top: scrollY, behavior: "instant" });
    });
    this.showToast("Date del fine settimana aggiornate!", "success");
  }

  setWeekendToNext() {
    const today = new Date();
    const currentDay = today.getDay(); // 0 Dom, 6 Sab
    const daysUntilSat = (6 - currentDay + 7) % 7 || 7;
    const nextSat = new Date(today);
    nextSat.setDate(today.getDate() + daysUntilSat);
    const nextSun = new Date(nextSat);
    nextSun.setDate(nextSat.getDate() + 1);

    const satStr = this.formatIsoDateLocal(nextSat);
    const sunStr = this.formatIsoDateLocal(nextSun);
    this.setWeekendDates(satStr, sunStr, undefined, undefined);
  }

  openDatePicker(inputId, evt) {
    if (evt) {
      try {
        if (typeof evt.preventDefault === 'function') evt.preventDefault();
        if (typeof evt.stopPropagation === 'function') evt.stopPropagation();
      } catch (e) {}
    }
    try {
      if (typeof window !== 'undefined' && window.getSelection) {
        window.getSelection().removeAllRanges();
      }
    } catch (e) {}
    const input = typeof inputId === 'string' ? document.getElementById(inputId) : inputId;
    if (!input) return;
    try {
      if (typeof input.showPicker === 'function') {
        input.showPicker();
        return;
      }
    } catch (e) {}
    try {
      input.click();
    } catch (e) {}
  }

  handleClearAllWeekendMatches() {
    if (!this.isAdmin) return;
    const allMatches = this.getAllMatches();
    if (allMatches.length === 0) {
      this.showToast("Nessuna partita presente da eliminare nel calendario.", "info");
      return;
    }

    const confirmed = confirm(
      `Attenzione! Sei sicuro di voler eliminare TUTTI gli incontri del weekend (${allMatches.length} partite in calendario)?\n\n` +
      `Questa azione azzera il calendario per consentire la preparazione del nuovo fine settimana.\n` +
      `Gli atleti registrati e i loro account rimarranno preservati.`
    );
    if (!confirmed) return;

    TournamentManager.CATEGORIES.forEach(cat => {
      if (this.state.categoryGroups && this.state.categoryGroups[cat]) {
        Object.keys(this.state.categoryGroups[cat]).forEach(gk => {
          if (this.state.categoryGroups[cat][gk]) {
            this.state.categoryGroups[cat][gk].matches = [];
            if (this.tournamentManager) {
              this.tournamentManager.recalculateStandings(gk, cat);
            }
          }
        });
      }
      if (this.state.categoryBrackets && this.state.categoryBrackets[cat]) {
        this.state.categoryBrackets[cat].rounds = [];
        this.state.categoryBrackets[cat].isGenerated = false;
      }
    });

    this.saveState();
    this.render();
    this.showToast("Tutte le partite del weekend sono state eliminate con successo!", "success");
  }

  getTournamentWeekendDates(allMatches) {
    let satDate = this.state.tournament?.saturdayDate || null;
    let sunDate = this.state.tournament?.sundayDate || null;
    let monDate = this.state.tournament?.mondayDate || null;
    let tueDate = this.state.tournament?.tuesdayDate || null;

    if (!satDate || !sunDate) {
      (allMatches || []).forEach(item => {
        const dt = item.match && item.match.dateTime;
        if (dt) {
          const d = new Date(dt.length === 10 ? dt + 'T12:00:00' : dt);
          if (!isNaN(d.getTime())) {
            const dayOfWeek = d.getDay(); // 0 is Sun, 6 is Sat
            const dStr = dt.substring(0, 10);
            if (dayOfWeek === 6 && !satDate) satDate = dStr;
            if (dayOfWeek === 0 && !sunDate) sunDate = dStr;
          }
        }
      });
    }

    // Se abbiamo trovato una delle due date dai match, deriviamo l'altra dallo stesso weekend
    if (satDate && !sunDate) {
      sunDate = this.addDaysToIsoDate(satDate, 1) || sunDate;
    } else if (sunDate && !satDate) {
      satDate = this.addDaysToIsoDate(sunDate, -1) || satDate;
    }

    if (!satDate || !sunDate) {
      const now = new Date();
      const curDay = now.getDay();
      let sat = new Date(now);
      if (curDay === 6) {
        // oggi è sabato
      } else if (curDay === 0) {
        // oggi è domenica, sabato era ieri
        sat.setDate(now.getDate() - 1);
      } else {
        sat.setDate(now.getDate() + (6 - curDay));
      }
      const defSat = this.formatIsoDateLocal(sat);

      const sun = new Date(sat);
      sun.setDate(sat.getDate() + 1);
      const defSun = this.formatIsoDateLocal(sun);

      if (!satDate) satDate = defSat;
      if (!sunDate) sunDate = defSun;
    }

    // Lunedì esteso del weekend (es. Lunedì 7 Dicembre 2026 o altro lunedì esplicitamente configurato / con partite assegnate)
    if (!monDate && !this.state.tournament?.mondayDisabled && sunDate) {
      const dayAfterSun = this.addDaysToIsoDate(sunDate, 1);
      const hasMondayMatches = (allMatches || []).some(item => {
        const dt = item.match && item.match.dateTime;
        return dt && dt.substring(0, 10) === dayAfterSun;
      });
      if (dayAfterSun === "2026-12-07" || hasMondayMatches) {
        monDate = dayAfterSun;
      }
    }

    // Martedì esteso del weekend (es. Martedì 8 Dicembre 2026 o altro martedì esplicitamente configurato / con partite assegnate)
    if (!tueDate && !this.state.tournament?.tuesdayDisabled && sunDate) {
      const twoDaysAfterSun = this.addDaysToIsoDate(sunDate, 2);
      const hasTuesdayMatches = (allMatches || []).some(item => {
        const dt = item.match && item.match.dateTime;
        return dt && dt.substring(0, 10) === twoDaysAfterSun;
      });
      if (twoDaysAfterSun === "2026-12-08" || hasTuesdayMatches) {
        tueDate = twoDaysAfterSun;
      }
    }

    return { satDate, sunDate, monDate, tueDate };
  }

  formatDayDate(dateStr) {
    if (!dateStr) return "";
    try {
      const d = new Date(dateStr.length === 10 ? dateStr + 'T12:00:00' : dateStr);
      if (isNaN(d.getTime())) return dateStr;
      return d.toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
    } catch (e) {
      return dateStr;
    }
  }

  isMatchOnDay(m, targetDay, satDate, sunDate, monDate = null, tueDate = null) {
    if (!m || !m.dateTime) return false;
    const dStr = m.dateTime.substring(0, 10);
    const d = new Date(m.dateTime.length === 10 ? m.dateTime + 'T12:00:00' : m.dateTime);
    const isDateValid = !isNaN(d.getTime());
    const dayOfWeek = isDateValid ? d.getDay() : null;

    if (targetDay === "sabato") {
      if (satDate) return dStr === satDate;
      return dayOfWeek === 6;
    }
    if (targetDay === "domenica") {
      if (sunDate) return dStr === sunDate;
      return dayOfWeek === 0;
    }
    if (targetDay === "lunedi") {
      if (monDate) return dStr === monDate;
      return false;
    }
    if (targetDay === "martedi") {
      if (tueDate) return dStr === tueDate;
      return false;
    }
    return false;
  }

  isMatchOnCourt(match, court) {
    if (!match || !match.court) return false;
    return match.court === court.name || match.court.includes(court.label);
  }

  isMatchForUser(match, user) {
    if (!match || !user) return false;

    const userEmail = (user.email || "").toLowerCase().trim();
    const userName = (user.name || `${user.firstName || ''} ${user.lastName || ''}`).toLowerCase().trim();
    const userFirst = (user.firstName || "").toLowerCase().trim();
    const userLast = (user.lastName || "").toLowerCase().trim();

    const cp = this.getCurrentPlayer();
    const cpId = cp ? cp.id : null;
    const cpEmail = cp?.email?.toLowerCase().trim();
    const cpName = cp?.name?.toLowerCase().trim();

    const p1 = this.tournamentManager.getPlayer(match.player1Id);
    const p2 = this.tournamentManager.getPlayer(match.player2Id);

    const checkSide = (sideId, playerObj) => {
      if (!sideId && !playerObj) return false;
      if (cpId && sideId === cpId) return true;
      if (playerObj && cpId && playerObj.id === cpId) return true;

      if (userEmail) {
        if (sideId && sideId.toLowerCase().trim() === userEmail) return true;
        if (playerObj?.email && playerObj.email.toLowerCase().trim() === userEmail) return true;
        if (playerObj?.userId && playerObj.userId.toLowerCase().trim() === userEmail) return true;
      }
      if (cpEmail) {
        if (playerObj?.email && playerObj.email.toLowerCase().trim() === cpEmail) return true;
        if (playerObj?.userId && playerObj.userId.toLowerCase().trim() === cpEmail) return true;
      }

      const rawName = (playerObj ? playerObj.name : sideId || "").toLowerCase().trim();
      if (userName && rawName === userName) return true;
      if (cpName && rawName === cpName) return true;
      if (userFirst && userLast && rawName.includes(userFirst) && rawName.includes(userLast)) return true;

      return false;
    };

    return checkSide(match.player1Id, p1) || checkSide(match.player2Id, p2);
  }

  getUserMatches(user) {
    if (!user) return [];
    const allMatches = this.getAllMatches();
    return allMatches.filter(item => this.isMatchForUser(item.match, user));
  }

  getWeekendRangeForDate(dStr) {
    if (!dStr || dStr.length < 10) return null;
    const parts = dStr.substring(0, 10).split('-');
    if (parts.length !== 3) return null;
    const y = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10) - 1;
    const d = parseInt(parts[2], 10);
    const dateObj = new Date(y, m, d, 12, 0, 0);
    if (isNaN(dateObj.getTime())) return null;

    const dayOfWeek = dateObj.getDay(); // 0 Sun, 1 Mon, ..., 6 Sat
    let sat = new Date(dateObj);
    let sun = new Date(dateObj);

    if (dStr.substring(0, 10) === "2026-12-08") {
      sat = new Date(2026, 11, 5, 12, 0, 0);
      sun = new Date(2026, 11, 8, 12, 0, 0);
    } else if (dStr.substring(0, 10) === "2026-12-07") {
      sat = new Date(2026, 11, 5, 12, 0, 0);
      sun = new Date(2026, 11, 7, 12, 0, 0);
    } else if (dayOfWeek === 6) {
      // Sabato
      sun.setDate(dateObj.getDate() + 1);
    } else if (dayOfWeek === 0) {
      // Domenica
      sat.setDate(dateObj.getDate() - 1);
    } else {
      // Lunedì-Venerdì: associa al weekend di quella settimana (Sabato/Domenica)
      sat.setDate(dateObj.getDate() + (6 - dayOfWeek));
      sun.setDate(dateObj.getDate() + (7 - dayOfWeek));
    }

    const formatIso = (dt) => {
      const yr = dt.getFullYear();
      const mo = String(dt.getMonth() + 1).padStart(2, '0');
      const da = String(dt.getDate()).padStart(2, '0');
      return `${yr}-${mo}-${da}`;
    };

    const satIso = formatIso(sat);
    const sunIso = formatIso(sun);
    const key = satIso;

    const months = ['Gen', 'Feb', 'Mar', 'Apr', 'Mag', 'Giu', 'Lug', 'Ago', 'Set', 'Ott', 'Nov', 'Dic'];
    const satDay = sat.getDate();
    const sunDay = sun.getDate();
    const satMonth = months[sat.getMonth()];
    const sunMonth = months[sun.getMonth()];
    const curYear = new Date().getFullYear();

    let label;
    if (sat.getFullYear() !== sun.getFullYear()) {
      label = `Weekend ${satDay} ${satMonth} ${sat.getFullYear()} - ${sunDay} ${sunMonth} ${sun.getFullYear()}`;
    } else if (sat.getMonth() === sun.getMonth()) {
      label = `Weekend ${satDay} - ${sunDay} ${satMonth}${sat.getFullYear() !== curYear ? ' ' + sat.getFullYear() : ''}`;
    } else {
      label = `Weekend ${satDay} ${satMonth} - ${sunDay} ${sunMonth}${sat.getFullYear() !== curYear ? ' ' + sat.getFullYear() : ''}`;
    }

    return { key, satIso, sunIso, label };
  }

  getHistoricalWeekends(matches, currentSatDate, currentSunDate, currentMonDate = null, currentTueDate = null) {
    const pastMatches = (matches || []).filter(x => {
      if (!x.match || !x.match.dateTime) return false;
      if (this.isMatchOnDay(x.match, "sabato", currentSatDate, currentSunDate, currentMonDate, currentTueDate)) return false;
      if (this.isMatchOnDay(x.match, "domenica", currentSatDate, currentSunDate, currentMonDate, currentTueDate)) return false;
      if (currentMonDate && this.isMatchOnDay(x.match, "lunedi", currentSatDate, currentSunDate, currentMonDate, currentTueDate)) return false;
      if (currentTueDate && this.isMatchOnDay(x.match, "martedi", currentSatDate, currentSunDate, currentMonDate, currentTueDate)) return false;
      return true;
    });

    const weekendMap = new Map();

    pastMatches.forEach(item => {
      const dtStr = item.match.dateTime.substring(0, 10);
      const range = this.getWeekendRangeForDate(dtStr);
      if (!range) return;

      const { key, satIso, sunIso, label } = range;
      if (!weekendMap.has(key)) {
        weekendMap.set(key, {
          key,
          satIso,
          sunIso,
          label,
          matches: []
        });
      } else if (key === "2026-12-05" && (dtStr === "2026-12-07" || dtStr === "2026-12-08") && sunIso > weekendMap.get(key).sunIso) {
        weekendMap.get(key).sunIso = sunIso;
        weekendMap.get(key).label = label;
      }
      weekendMap.get(key).matches.push(item);
    });

    // Ordina i weekend in ordine decrescente (dal più recente al più vecchio)
    const weekends = Array.from(weekendMap.values()).sort((a, b) => b.key.localeCompare(a.key));

    weekends.forEach(w => {
      w.matches.sort((a, b) => new Date(a.match.dateTime) - new Date(b.match.dateTime));
    });

    return weekends;
  }

  scrollToCourt(courtName, day) {
    if (day && (day === "sabato" || day === "domenica" || day === "lunedi" || day === "martedi" || day === "other" || day === "history")) {
      this.scheduleSelectedDay = day === "other" ? "history" : day;
      this.renderScheduleView();
    }
    setTimeout(() => {
      const courtId = "court-card-" + (courtName || "").toLowerCase().replace(/[^a-z0-9]/g, '-');
      const el = document.getElementById(courtId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.classList.add('ring-4', 'ring-yellow-400');
        setTimeout(() => el.classList.remove('ring-4', 'ring-yellow-400'), 2500);
      }
    }, 60);
  }

  openScoreModalForMatch(type, groupKeyOrRound, matchId, category) {
    if (type === "group") {
      this.openGroupMatchModal(groupKeyOrRound, matchId, category);
    } else {
      this.openMatchModal(matchId, category);
    }
  }

  setAdminScheduleTab(tab) {
    this.adminScheduleTab = tab;
    this.renderScheduleView();
    this.scrollToTop();
  }

  setAdminScheduleFilter(filter) {
    this.adminScheduleFilter = filter;
    this.renderScheduleView();
  }

  setAdminScheduleDate(dateStr) {
    this.adminScheduleDate = dateStr;
    this.renderScheduleView();
  }

  getAvailableScheduleDates(allMatches) {
    const dates = new Set();
    (allMatches || []).forEach(item => {
      if (item.match && item.match.dateTime) {
        const dStr = item.match.dateTime.substring(0, 10);
        if (dStr && dStr.length === 10) dates.add(dStr);
      }
    });
    return Array.from(dates).sort();
  }

  getCourtsList() {
    return [
      { name: "Campo 0 (Terra)", label: "Campo 0", surface: "Terra Battuta", badgeColor: "bg-amber-100 text-amber-900 border-amber-300" },
      { name: "Campo 1 (Terra)", label: "Campo 1", surface: "Terra Battuta", badgeColor: "bg-amber-100 text-amber-900 border-amber-300" },
      { name: "Campo 2 (Terra)", label: "Campo 2", surface: "Terra Battuta", badgeColor: "bg-amber-100 text-amber-900 border-amber-300" },
      { name: "Campo 3 (Greenset)", label: "Campo 3", surface: "Greenset", badgeColor: "bg-emerald-100 text-emerald-900 border-emerald-300" },
      { name: "Campo 4 (Greenset)", label: "Campo 4", surface: "Greenset", badgeColor: "bg-emerald-100 text-emerald-900 border-emerald-300" },
      { name: "Campo 5 (Terra)", label: "Campo 5", surface: "Terra Battuta", badgeColor: "bg-amber-100 text-amber-900 border-amber-300" },
      { name: "Campo 6 (Terra)", label: "Campo 6", surface: "Terra Battuta", badgeColor: "bg-amber-100 text-amber-900 border-amber-300" },
      { name: "Campo 7 (Terra)", label: "Campo 7", surface: "Terra Battuta", badgeColor: "bg-amber-100 text-amber-900 border-amber-300" }
    ];
  }

  formatLongDayDate(dateStr, fallbackLabel = "") {
    if (!dateStr) return fallbackLabel;
    try {
      const d = new Date(dateStr.length === 10 ? dateStr + 'T12:00:00' : dateStr);
      if (isNaN(d.getTime())) return fallbackLabel || dateStr;
      const formatted = d.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
      return formatted.charAt(0).toUpperCase() + formatted.slice(1);
    } catch (e) {
      return fallbackLabel || dateStr;
    }
  }

  getFilteredScheduleDayMatches(matches) {
    return (matches || []).filter(item => {
      if (this.scheduleSearchQuery) {
        const q = this.scheduleSearchQuery.toLowerCase().trim();
        const p1 = this.tournamentManager.getPlayer(item.match.player1Id);
        const p2 = this.tournamentManager.getPlayer(item.match.player2Id);
        const p1Name = (p1 ? p1.name : (item.match.player1Id || '')).toLowerCase();
        const p2Name = (p2 ? p2.name : (item.match.player2Id || '')).toLowerCase();
        if (!p1Name.includes(q) && !p2Name.includes(q)) return false;
      }
      return true;
    });
  }

  getScheduleShareData() {
    const allMatches = this.getAllMatches();
    const categoryFilter = this.scheduleCategoryFilter || "all";
    const matchesForCategory = categoryFilter === "all"
      ? allMatches
      : allMatches.filter(x => x.category === categoryFilter);

    const { satDate, sunDate, monDate, tueDate } = this.getTournamentWeekendDates(allMatches);
    const dayMeta = {
      sabato: { label: "Sabato", date: satDate },
      domenica: { label: "Domenica", date: sunDate },
      lunedi: monDate ? { label: "Lunedì", date: monDate } : null,
      martedi: tueDate ? { label: "Martedì", date: tueDate } : null
    }[this.scheduleSelectedDay];

    if (!dayMeta) return null;

    const rawDayMatches = matchesForCategory.filter(x =>
      this.isMatchOnDay(x.match, this.scheduleSelectedDay, satDate, sunDate, monDate, tueDate)
    );
    const dayMatches = this.getFilteredScheduleDayMatches(rawDayMatches);
    const courtsList = this.getCourtsList();

    const courts = [];
    courtsList.forEach(court => {
      const matches = dayMatches
        .filter(item => this.isMatchOnCourt(item.match, court))
        .sort((a, b) => new Date(a.match.dateTime) - new Date(b.match.dateTime));
      if (matches.length > 0) {
        courts.push({ court, matches });
      }
    });

    const dateLong = this.formatLongDayDate(dayMeta.date, dayMeta.label);
    const lines = [
      `🎾 *TORNEO MOMY 26/27*`,
      `📅 *${dateLong}*`
    ];
    if (categoryFilter !== "all") {
      lines.push(`🏷️ _Categoria: ${categoryFilter}_`);
    }
    lines.push("");

    courts.forEach(({ court, matches }) => {
      lines.push(`🏟️ *${court.name}*`);
      matches.forEach(item => {
        const m = item.match;
        const p1 = this.tournamentManager.getPlayer(m.player1Id);
        const p2 = this.tournamentManager.getPlayer(m.player2Id);
        const p1Name = p1 ? p1.name : (m.player1Id || "In attesa");
        const p2Name = p2 ? p2.name : (m.player2Id || "In attesa");
        const timeStr = m.dateTime ? new Date(m.dateTime).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) : "--:--";
        const scorePart = (m.status === "completato" && m.scores) ? ` ✅ *${m.scores}*` : "";
        const catPart = categoryFilter === "all" ? ` _(${item.category})_` : "";
        lines.push(`• *${timeStr}* — ${p1Name} vs ${p2Name}${scorePart}${catPart}`);
      });
      lines.push("");
    });

    lines.push(`📍 Momy Sport Village`);

    return {
      dayLabel: dayMeta.label,
      date: dayMeta.date,
      dateLong,
      categoryFilter,
      totalMatches: dayMatches.length,
      courts,
      whatsappText: lines.join("\n")
    };
  }

  async copyTextToClipboard(text) {
    if (typeof navigator !== "undefined" && navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch (e) {}
    }
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.top = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return !!ok;
    } catch (e) {
      return false;
    }
  }

  async copyScheduleForWhatsApp() {
    if (!this.isAdmin) return;
    const data = this.getScheduleShareData();
    if (!data || data.totalMatches === 0) {
      this.showToast("Nessuna partita in programma da copiare per questa giornata.", "info");
      return;
    }
    const copied = await this.copyTextToClipboard(data.whatsappText);
    if (copied) {
      this.showToast(`Programma di ${data.dayLabel} copiato per WhatsApp!`, "success");
    } else {
      this.showToast("Impossibile copiare automaticamente il testo.", "error");
    }
  }

  shareScheduleOnWhatsApp() {
    if (!this.isAdmin) return;
    const data = this.getScheduleShareData();
    if (!data || data.totalMatches === 0) {
      this.showToast("Nessuna partita in programma da condividere su WhatsApp.", "info");
      return;
    }
    const url = `https://wa.me/?text=${encodeURIComponent(data.whatsappText)}`;
    window.open(url, "_blank", "noopener,noreferrer");
  }

  printScheduleDay() {
    const data = this.getScheduleShareData();
    if (!data || data.totalMatches === 0) {
      this.showToast("Nessuna partita in programma da stampare per questa giornata.", "info");
      return;
    }
    window.print();
  }

  renderScheduleView() {
    const container = document.getElementById("schedule-container");
    if (!container) return;

    const allMatches = this.getAllMatches();

    if (!this.scheduleCategoryFilter) {
      this.scheduleCategoryFilter = "all";
    }

    const matchesForCategory = this.scheduleCategoryFilter === "all"
      ? allMatches
      : allMatches.filter(x => x.category === this.scheduleCategoryFilter);

    const scheduledMatches = matchesForCategory.filter(x => x.match.dateTime);
    const unscheduledMatches = matchesForCategory.filter(x => !x.match.dateTime);
    const completedMatches = matchesForCategory.filter(x => x.match.status === "completato");

    // Calcolo date e conteggi Sabato, Domenica ed eventuali Lunedì/Martedì
    const { satDate, sunDate, monDate, tueDate } = this.getTournamentWeekendDates(allMatches);
    const satMatches = matchesForCategory.filter(x => this.isMatchOnDay(x.match, "sabato", satDate, sunDate, monDate, tueDate));
    const sunMatches = matchesForCategory.filter(x => this.isMatchOnDay(x.match, "domenica", satDate, sunDate, monDate, tueDate));
    const monMatches = monDate ? matchesForCategory.filter(x => this.isMatchOnDay(x.match, "lunedi", satDate, sunDate, monDate, tueDate)) : [];
    const tueMatches = tueDate ? matchesForCategory.filter(x => this.isMatchOnDay(x.match, "martedi", satDate, sunDate, monDate, tueDate)) : [];
    const historicalWeekends = this.getHistoricalWeekends(matchesForCategory, satDate, sunDate, monDate, tueDate);

    // Seleziona il weekend predefinito nello storico se non impostato o non più valido
    if (!this.historySelectedWeekend && historicalWeekends.length > 0) {
      this.historySelectedWeekend = historicalWeekends[0].key;
    } else if (this.historySelectedWeekend && historicalWeekends.length > 0) {
      const exists = historicalWeekends.some(w => w.key === this.historySelectedWeekend);
      if (!exists) {
        this.historySelectedWeekend = historicalWeekends[0].key;
      }
    }

    // Se non è selezionato un giorno valido, default a sabato
    const validScheduleDays = ["sabato", "domenica", ...(monDate ? ["lunedi"] : []), ...(tueDate ? ["martedi"] : []), "unscheduled", "history"];
    if (this.scheduleSelectedDay === "other") {
      this.scheduleSelectedDay = "history";
    }
    if (!validScheduleDays.includes(this.scheduleSelectedDay)) {
      this.scheduleSelectedDay = "sabato";
    }

    const weekendDays = [
      { key: "sabato", label: "SABATO", titleLabel: "Sabato", date: satDate, matches: satMatches },
      { key: "domenica", label: "DOMENICA", titleLabel: "Domenica", date: sunDate, matches: sunMatches }
    ];
    if (monDate) {
      weekendDays.push({ key: "lunedi", label: "LUNEDÌ", titleLabel: "Lunedì", date: monDate, matches: monMatches });
    }
    if (tueDate) {
      weekendDays.push({ key: "martedi", label: "MARTEDÌ", titleLabel: "Martedì", date: tueDate, matches: tueMatches });
    }
    const dayTitles = weekendDays.map(d => d.titleLabel);
    const daysJoinE = dayTitles.length > 1 ? `${dayTitles.slice(0, -1).join(', ')} e ${dayTitles[dayTitles.length - 1]}` : dayTitles[0];
    const daysJoinO = dayTitles.length > 1 ? `${dayTitles.slice(0, -1).join(', ')} o ${dayTitles[dayTitles.length - 1]}` : dayTitles[0];
    const daysSlash = dayTitles.join(' / ');

    // Elenco 8 campi ufficiali del Momy Sport Village (Campi 0-7)
    const courtsList = this.getCourtsList();

    // Partite dell'utente attualmente collegato (Utente in Evidenza)
    const userMatches = this.user ? this.getUserMatches(this.user) : [];

    let html = `<div class="space-y-6">`;

    // ========================================================
    // SEZIONE 1: UTENTE IN EVIDENZA (IL PROPRIO INCONTRO)
    // ========================================================
    if (this.user) {
      if (userMatches.length > 0) {
        html += `
          <div class="no-print bg-gradient-to-br from-slate-950 via-blue-950 to-indigo-950 rounded-2xl p-5 sm:p-6 text-white shadow-xl border-2 border-yellow-400 space-y-4">
            
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-blue-800/80">
              <div class="flex items-center gap-2.5">
                <span class="w-3 h-3 rounded-full bg-yellow-400 animate-pulse shadow-xs"></span>
                <div>
                  <span class="text-[10.5px] font-black uppercase tracking-wider text-yellow-300 block">In Evidenza per il Tuo Account</span>
                  <h3 class="text-lg sm:text-xl font-black text-white tracking-tight">Il Tuo Incontro in Programma</h3>
                </div>
              </div>

              <div class="flex items-center gap-2 self-start sm:self-auto">
                <span class="bg-yellow-400 text-blue-950 text-xs font-black px-3 py-1 rounded-xl shadow-xs">
                  ${this.user.name || `${this.user.firstName || ''} ${this.user.lastName || ''}`.trim() || 'Tuo Account'}
                </span>
                ${userMatches.length > 1 ? `
                  <span class="text-[11px] font-bold text-blue-200 bg-white/10 px-2 py-0.5 rounded-lg border border-white/20">
                    ${userMatches.length} partite in programma
                  </span>
                ` : ''}
              </div>
            </div>

            <div class="grid grid-cols-1 ${userMatches.length > 1 ? 'md:grid-cols-2' : ''} gap-3.5">
              ${userMatches.map(item => {
                const m = item.match;
                const p1 = this.tournamentManager.getPlayer(m.player1Id);
                const p2 = this.tournamentManager.getPlayer(m.player2Id);
                const isMeP1 = this.isMatchForUser({ player1Id: m.player1Id }, this.user);
                const myName = isMeP1 ? (p1 ? p1.name : (m.player1Id || 'Tu')) : (p2 ? p2.name : (m.player2Id || 'Tu'));
                const oppName = isMeP1 ? (p2 ? p2.name : (m.player2Id || 'In attesa')) : (p1 ? p1.name : (m.player1Id || 'In attesa'));
                const oppRank = isMeP1 ? (p2?.ranking || '') : (p1?.ranking || '');
                const myRank = isMeP1 ? (p1?.ranking || '') : (p2?.ranking || '');

                const hasDateTime = !!m.dateTime;
                const matchCourt = m.court || "Campo da definire";

                let matchDay = null;
                if (hasDateTime) {
                  if (this.isMatchOnDay(m, "sabato", satDate, sunDate, monDate, tueDate)) matchDay = "sabato";
                  else if (this.isMatchOnDay(m, "domenica", satDate, sunDate, monDate, tueDate)) matchDay = "domenica";
                  else if (monDate && this.isMatchOnDay(m, "lunedi", satDate, sunDate, monDate, tueDate)) matchDay = "lunedi";
                  else if (tueDate && this.isMatchOnDay(m, "martedi", satDate, sunDate, monDate, tueDate)) matchDay = "martedi";
                  else {
                    const d = new Date(m.dateTime);
                    if (d.getDay() === 6) matchDay = "sabato";
                    if (d.getDay() === 0) matchDay = "domenica";
                  }
                }

                return `
                  <div class="bg-blue-900/40 rounded-xl p-4 border border-yellow-400/50 shadow-inner space-y-3">
                    
                    <div class="flex items-center justify-between text-xs flex-wrap gap-2">
                      <span class="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded bg-blue-900 text-yellow-300 border border-yellow-400/40">
                        ${item.phase}
                      </span>
                      ${m.status === 'in_corso' ? `
                        <span class="inline-flex items-center gap-1 bg-amber-500 text-white text-[10px] font-black px-2 py-0.5 rounded-full shadow-xs">
                          <span class="w-1.5 h-1.5 rounded-full bg-white animate-pulse"></span> Live in Corso
                        </span>
                      ` : m.status === 'completato' ? `
                        <span class="bg-emerald-500 text-white text-[10px] font-black px-2 py-0.5 rounded-full shadow-xs">
                          Terminato (${m.scores || 'Risultato registrato'})
                        </span>
                      ` : `
                        <span class="bg-blue-800 text-blue-200 text-[10px] font-bold px-2 py-0.5 rounded-full border border-blue-600">
                          In Programma
                        </span>
                      `}
                    </div>

                    <!-- Griglia Data & Campo in evidenza -->
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      
                      <!-- Data e Orario -->
                      <div class="bg-slate-900/80 p-3 rounded-xl border border-blue-700/60 flex items-center gap-2.5">
                        <div class="w-8 h-8 rounded-lg bg-yellow-400 text-blue-950 flex items-center justify-center flex-shrink-0 font-bold shadow-xs">
                          <svg class="w-4 h-4 text-blue-950" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>
                        </div>
                        <div class="min-w-0">
                          <span class="text-[10px] text-yellow-300 font-extrabold uppercase tracking-wider block">Data & Orario</span>
                          <span class="text-xs sm:text-sm font-black text-white truncate block">
                            ${hasDateTime ? this.formatScheduleDateTime(m.dateTime) : 'In attesa di orario'}
                          </span>
                        </div>
                      </div>

                      <!-- Campo di Gioco -->
                      <div class="bg-slate-900/80 p-3 rounded-xl border border-blue-700/60 flex items-center gap-2.5">
                        <div class="w-8 h-8 rounded-lg bg-emerald-400 text-blue-950 flex items-center justify-center flex-shrink-0 font-bold shadow-xs">
                          <svg class="w-4 h-4 text-blue-950" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"/></svg>
                        </div>
                        <div class="min-w-0">
                          <span class="text-[10px] text-emerald-300 font-extrabold uppercase tracking-wider block">Campo di Gioco</span>
                          <span class="text-xs sm:text-sm font-black text-white truncate block">
                            ${matchCourt}
                          </span>
                        </div>
                      </div>

                    </div>

                    <!-- Confronto Tu vs Avversario -->
                    <div class="bg-slate-950/70 p-3 rounded-xl border border-slate-800 flex items-center justify-between gap-2">
                      <div class="flex items-center gap-2 truncate max-w-[45%]">
                        <span class="text-xs sm:text-sm font-black text-yellow-300 truncate">${myName}</span>
                        ${myRank ? `<span class="text-[9px] bg-yellow-400/20 text-yellow-300 px-1 rounded font-mono">${myRank}</span>` : ''}
                        <span class="text-[9px] bg-yellow-400 text-blue-950 font-black px-1.5 py-0.2 rounded uppercase">TU</span>
                      </div>

                      <span class="text-xs font-black text-slate-400 px-2 flex-shrink-0">VS</span>

                      <div class="flex items-center gap-2 truncate max-w-[45%] justify-end">
                        ${oppRank ? `<span class="text-[9px] bg-slate-800 text-slate-300 px-1 rounded font-mono">${oppRank}</span>` : ''}
                        <span class="text-xs sm:text-sm font-bold text-white truncate">${oppName}</span>
                      </div>
                    </div>

                    ${matchCourt && matchCourt !== "Campo da definire" ? `
                      <div class="pt-1 text-right">
                        <button onclick="app.scrollToCourt('${matchCourt}', '${matchDay || this.scheduleSelectedDay}')" class="text-xs font-bold text-yellow-300 hover:text-yellow-200 transition underline cursor-pointer inline-flex items-center gap-1">
                          <span>Visualizza sul tabellone del campo</span>
                          <span>&darr;</span>
                        </button>
                      </div>
                    ` : ''}

                  </div>
                `;
              }).join('')}
            </div>

          </div>
        `;
      } else {
        html += `
          <div class="no-print bg-gradient-to-r from-blue-900 to-indigo-900 rounded-2xl p-4 sm:p-5 text-white shadow-md border border-blue-700 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div class="flex items-center gap-3">
              <div class="w-9 h-9 rounded-xl bg-yellow-400 text-blue-950 flex items-center justify-center font-black flex-shrink-0 shadow-sm">
                <svg class="w-5 h-5 text-blue-950" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"/></svg>
              </div>
              <div>
                <div class="flex items-center gap-2">
                  <span class="text-xs font-black text-yellow-300">Profilo Collegato:</span>
                  <span class="text-xs font-bold text-white">${this.user.name || this.user.firstName || 'Atleta'}</span>
                </div>
                <p class="text-xs text-blue-200 mt-0.5">Non hai ancora un incontro assegnato in questo turno. Puoi consultare il programma completo degli 8 campi (Campi 0-7) per ${daysJoinE} qui sotto.</p>
              </div>
            </div>
            ${this.user.email ? `
              <span class="text-[10px] text-blue-300 font-mono bg-blue-950/70 px-2.5 py-1 rounded-lg border border-blue-800 self-start sm:self-auto">${this.user.email}</span>
            ` : ''}
          </div>
        `;
      }
    } else {
      html += `
        <div class="no-print bg-blue-50 border border-blue-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
          <div class="flex items-center gap-3">
            <div class="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center font-black flex-shrink-0 shadow-xs">
              <svg class="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 16l-4-4m0 0l4-4m-4 4h14m-5 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h7a3 3 0 013 3v1"/></svg>
            </div>
            <div>
              <h4 class="text-xs sm:text-sm font-bold text-blue-950">Sei un atleta iscritto al torneo?</h4>
              <p class="text-xs text-blue-800/80">Accedi con il tuo account per visualizzare subito in evidenza in alto la data, l'orario e il campo del tuo incontro.</p>
            </div>
          </div>
          <button onclick="app.openLoginModal('login')" class="bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs px-4 py-2 rounded-xl shadow-xs transition cursor-pointer whitespace-nowrap">
            Accedi al Profilo
          </button>
        </div>
      `;
    }

    // ========================================================
    // SEZIONE ADMIN: PANNELLO DI GESTIONE & PROGRAMMAZIONE
    // ========================================================
    if (this.isAdmin && !this.viewAsUser) {
      html += `
        <div class="no-print bg-gradient-to-br from-slate-900 via-blue-950 to-indigo-950 rounded-2xl p-4 sm:p-5 text-white shadow-xl border-2 border-yellow-400 space-y-4">
          <div class="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-blue-800">
            <div>
              <div class="flex items-center gap-2 mb-1 flex-wrap">
                <span class="inline-flex items-center gap-1.5 bg-yellow-400 text-blue-950 text-[10px] font-black px-2.5 py-0.5 rounded-full uppercase tracking-wider shadow-xs">
                  Area Direzione Torneo
                </span>
                <span class="text-xs text-blue-200 font-medium">Gestione Ufficiale Programmazione</span>
              </div>
              <h3 class="text-lg sm:text-xl font-black text-white tracking-tight">Pannello Gestione Orari & Campi</h3>
              <p class="text-xs text-blue-200 mt-0.5">Assegna direttamente giorno (${daysSlash}), orario e campo (Campi 0-7) per ogni partita del torneo.</p>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <button onclick="app.openCreateMatchModal()" class="bg-yellow-400 hover:bg-yellow-300 text-blue-950 font-black text-xs px-3.5 py-2.5 rounded-xl shadow transition cursor-pointer flex items-center gap-1.5">
                <svg class="w-4 h-4 text-blue-950" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/></svg>
                <span>Crea Nuovo Incontro</span>
              </button>
              <button onclick="app.handleClearAllWeekendMatches()" title="Elimina tutte le partite del weekend una volta finito per iniziarne uno nuovo" class="bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs px-3.5 py-2.5 rounded-xl shadow transition cursor-pointer flex items-center gap-1.5">
                <svg class="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
                <span>Elimina Incontri Weekend</span>
              </button>
              <button onclick="app.handleClearUnscheduledMatches()" title="Elimina tutte le partite senza data e ora" class="bg-white/10 hover:bg-white/20 text-blue-200 font-medium text-xs px-3 py-2 rounded-xl border border-white/20 transition cursor-pointer flex items-center gap-1.5">
                <svg class="w-3.5 h-3.5 text-blue-300" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1 1v3M4 7h16"/></svg>
                <span>Pulisci Non Assegnati</span>
              </button>
            </div>
          </div>

          <!-- Date del Fine Settimana (Sabato, Domenica ed eventuale Lunedì) -->
          <div class="bg-blue-900/50 p-4 rounded-xl border border-yellow-400/60 shadow-md flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
            <div class="flex items-center gap-3 flex-wrap">
              <span class="font-black text-yellow-300 flex items-center gap-1.5 text-xs sm:text-sm">
                <svg class="w-4 h-4 text-yellow-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>
                Scegli Date Weekend:
              </span>

              <!-- Tastino Sabato Giallo -->
              <div onclick="app.openDatePicker('admin-weekend-sat', event)" title="Clicca per aprire il calendario e cambiare la data di Sabato" class="relative flex items-center gap-2 bg-yellow-400 hover:bg-yellow-300 text-blue-950 px-3 py-1.5 rounded-xl border-2 border-yellow-300 shadow-sm font-black cursor-pointer transition select-none">
                <svg class="w-4 h-4 text-blue-950 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>
                <span class="text-xs uppercase tracking-wide font-black select-none">Sabato:</span>
                <span class="text-xs px-2.5 py-1 bg-yellow-300 hover:bg-yellow-200 border border-yellow-600 rounded-lg text-blue-950 font-black shadow-xs select-none inline-flex items-center gap-1.5">
                  <span class="select-none">${satDate ? this.formatDate(satDate) : 'Imposta Data'}</span>
                  <svg class="w-3.5 h-3.5 text-blue-950/70 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>
                </span>
                <input type="date" id="admin-weekend-sat" value="${satDate || ''}" onchange="app.setWeekendDates(this.value, null); this.blur();" onfocus="this.blur();" class="absolute inset-0 opacity-0 w-full h-full cursor-pointer z-10 pointer-events-none">
              </div>

              <!-- Tastino Domenica Giallo -->
              <div onclick="app.openDatePicker('admin-weekend-sun', event)" title="Clicca per aprire il calendario e cambiare la data di Domenica" class="relative flex items-center gap-2 bg-yellow-400 hover:bg-yellow-300 text-blue-950 px-3 py-1.5 rounded-xl border-2 border-yellow-300 shadow-sm font-black cursor-pointer transition select-none">
                <svg class="w-4 h-4 text-blue-950 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>
                <span class="text-xs uppercase tracking-wide font-black select-none">Domenica:</span>
                <span class="text-xs px-2.5 py-1 bg-yellow-300 hover:bg-yellow-200 border border-yellow-600 rounded-lg text-blue-950 font-black shadow-xs select-none inline-flex items-center gap-1.5">
                  <span class="select-none">${sunDate ? this.formatDate(sunDate) : 'Imposta Data'}</span>
                  <svg class="w-3.5 h-3.5 text-blue-950/70 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>
                </span>
                <input type="date" id="admin-weekend-sun" value="${sunDate || ''}" onchange="app.setWeekendDates(null, this.value); this.blur();" onfocus="this.blur();" class="absolute inset-0 opacity-0 w-full h-full cursor-pointer z-10 pointer-events-none">
              </div>

              ${monDate ? `
                <!-- Tastino Lunedì Giallo -->
                <div class="flex items-center gap-1.5 bg-yellow-400 text-blue-950 px-3 py-1.5 rounded-xl border-2 border-yellow-300 shadow-sm font-black select-none">
                  <div onclick="app.openDatePicker('admin-weekend-mon', event)" title="Clicca per aprire il calendario e cambiare la data di Lunedì" class="relative flex items-center gap-2 cursor-pointer">
                    <svg class="w-4 h-4 text-blue-950 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>
                    <span class="text-xs uppercase tracking-wide font-black select-none">Lunedì:</span>
                    <span class="text-xs px-2.5 py-1 bg-yellow-300 hover:bg-yellow-200 border border-yellow-600 rounded-lg text-blue-950 font-black shadow-xs select-none inline-flex items-center gap-1.5">
                      <span class="select-none">${this.formatDate(monDate)}</span>
                      <svg class="w-3.5 h-3.5 text-blue-950/70 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>
                    </span>
                    <input type="date" id="admin-weekend-mon" value="${monDate}" onchange="app.setWeekendDates(null, null, this.value, undefined); this.blur();" onfocus="this.blur();" class="absolute inset-0 opacity-0 w-full h-full cursor-pointer z-10 pointer-events-none">
                  </div>
                  <button type="button" onclick="app.setWeekendDates(null, null, '', undefined)" title="Rimuovi Lunedì da questo weekend" class="ml-0.5 w-5 h-5 rounded-md bg-blue-950/15 hover:bg-rose-600 hover:text-white text-blue-950 flex items-center justify-center text-xs font-black transition cursor-pointer">✕</button>
                </div>
              ` : `
                <button type="button" onclick="app.setWeekendDates(null, null, '${this.addDaysToIsoDate(sunDate, 1)}', undefined)" title="Aggiungi il Lunedì successivo a questo weekend" class="bg-white/15 hover:bg-white/25 text-yellow-300 font-black text-xs px-3 py-2 rounded-xl transition cursor-pointer flex items-center gap-1 border border-yellow-400/50 select-none">
                  <span>+ Lunedì</span>
                </button>
              `}

              ${tueDate ? `
                <!-- Tastino Martedì Giallo -->
                <div class="flex items-center gap-1.5 bg-yellow-400 text-blue-950 px-3 py-1.5 rounded-xl border-2 border-yellow-300 shadow-sm font-black select-none">
                  <div onclick="app.openDatePicker('admin-weekend-tue', event)" title="Clicca per aprire il calendario e cambiare la data di Martedì" class="relative flex items-center gap-2 cursor-pointer">
                    <svg class="w-4 h-4 text-blue-950 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>
                    <span class="text-xs uppercase tracking-wide font-black select-none">Martedì:</span>
                    <span class="text-xs px-2.5 py-1 bg-yellow-300 hover:bg-yellow-200 border border-yellow-600 rounded-lg text-blue-950 font-black shadow-xs select-none inline-flex items-center gap-1.5">
                      <span class="select-none">${this.formatDate(tueDate)}</span>
                      <svg class="w-3.5 h-3.5 text-blue-950/70 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>
                    </span>
                    <input type="date" id="admin-weekend-tue" value="${tueDate}" onchange="app.setWeekendDates(null, null, undefined, this.value); this.blur();" onfocus="this.blur();" class="absolute inset-0 opacity-0 w-full h-full cursor-pointer z-10 pointer-events-none">
                  </div>
                  <button type="button" onclick="app.setWeekendDates(null, null, undefined, '')" title="Rimuovi Martedì da questo weekend" class="ml-0.5 w-5 h-5 rounded-md bg-blue-950/15 hover:bg-rose-600 hover:text-white text-blue-950 flex items-center justify-center text-xs font-black transition cursor-pointer">✕</button>
                </div>
              ` : `
                <button type="button" onclick="app.setWeekendDates(null, null, undefined, '${this.addDaysToIsoDate(sunDate, 2)}')" title="Aggiungi il Martedì successivo a questo weekend" class="bg-white/15 hover:bg-white/25 text-yellow-300 font-black text-xs px-3 py-2 rounded-xl transition cursor-pointer flex items-center gap-1 border border-yellow-400/50 select-none">
                  <span>+ Martedì</span>
                </button>
              `}

              <!-- Tasto Prossimo Weekend Giallo -->
              <button onclick="app.setWeekendToNext()" title="Imposta automaticamente al prossimo fine settimana" class="bg-yellow-400 hover:bg-yellow-300 text-blue-950 font-black text-xs px-3.5 py-2 rounded-xl transition cursor-pointer flex items-center gap-1.5 shadow border-2 border-yellow-300 select-none">
                <svg class="w-3.5 h-3.5 text-blue-950" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 7l5 5m0 0l-5 5m5-5H6"/></svg>
                <span class="select-none">Prossimo Weekend</span>
              </button>
            </div>
            <div class="text-[11px] text-yellow-200/90 font-medium select-none">
              Le date scelte aggiornano i tasti del calendario e le partite sui campi.
            </div>
          </div>
        </div>
      `;
    }

    // ========================================================
    // SEZIONE 2: PULSANTI GIORNO (SABATO, DOMENICA, LUNEDÌ)
    // ========================================================
    html += `
      <div class="no-print bg-white p-3 sm:p-4 rounded-2xl border border-gray-200 shadow-sm space-y-3">
        
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          
          <!-- Pulsanti Principali: Sabato, Domenica, eventuale Lunedì, Da Programmare -->
          <div class="flex items-center gap-2 flex-wrap w-full sm:w-auto flex-1">
            
            ${weekendDays.map(d => `
              <button onclick="app.setScheduleDay('${d.key}')" class="flex-1 sm:flex-initial flex items-center justify-center gap-2.5 py-3 px-5 sm:px-7 rounded-xl font-black text-sm transition cursor-pointer select-none ${this.scheduleSelectedDay === d.key ? 'bg-gradient-to-r from-blue-950 via-blue-900 to-indigo-950 text-yellow-300 shadow-md ring-2 ring-yellow-400' : 'bg-gray-100 text-gray-700 hover:bg-gray-200 hover:text-gray-900'}">
                <svg class="w-4 h-4 ${this.scheduleSelectedDay === d.key ? 'text-yellow-300' : 'text-gray-500'}" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>
                <span class="select-none">${d.label}</span>
                ${d.date ? `<span class="text-xs font-semibold select-none ${this.scheduleSelectedDay === d.key ? 'text-yellow-200/90' : 'text-gray-500'}">(${this.formatDayDate(d.date)})</span>` : ''}
                <span class="text-[11px] font-black px-2 py-0.5 rounded-full select-none ${this.scheduleSelectedDay === d.key ? 'bg-yellow-400 text-blue-950' : 'bg-gray-200 text-gray-700'}">${d.matches.length}</span>
              </button>
            `).join('')}

            ${unscheduledMatches.length > 0 ? `
              <!-- Tasto Da Programmare -->
              <button onclick="app.setScheduleDay('unscheduled')" class="flex-1 sm:flex-initial flex items-center justify-center gap-2 py-2.5 px-3.5 rounded-xl font-bold text-xs transition cursor-pointer select-none ${this.scheduleSelectedDay === 'unscheduled' ? 'bg-amber-500 text-white shadow-md' : 'bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200'}">
                <span class="select-none">Da Programmare</span>
                <span class="text-[10px] font-black px-1.5 py-0.2 rounded-full select-none ${this.scheduleSelectedDay === 'unscheduled' ? 'bg-white text-amber-900' : 'bg-amber-200 text-amber-900'}">${unscheduledMatches.length}</span>
              </button>
            ` : ''}

          </div>

          <!-- Tasto Storico a Destra -->
          <div class="flex items-center justify-end w-full sm:w-auto">
            <button onclick="app.setScheduleDay('history')" class="w-full sm:w-auto flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl font-black text-xs transition cursor-pointer select-none ${this.scheduleSelectedDay === 'history' ? 'bg-gradient-to-r from-blue-950 via-blue-900 to-indigo-950 text-yellow-300 shadow-md ring-2 ring-yellow-400' : 'bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300'}">
              <svg class="w-4 h-4 ${this.scheduleSelectedDay === 'history' ? 'text-yellow-300' : 'text-slate-600'}" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/>
              </svg>
              <span class="select-none tracking-wide uppercase">Storico</span>
            </button>
          </div>

        </div>

        <!-- Filtri Rapidi Categoria & Ricerca Atleta -->
        <div class="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-gray-100 text-xs">
          
          <div class="flex items-center gap-1.5 flex-wrap">
            <span class="font-bold text-gray-600 mr-1">Categoria:</span>
            <button onclick="app.setScheduleCategoryFilter('all');" class="text-xs px-2.5 py-1 rounded-lg font-bold transition cursor-pointer ${this.scheduleCategoryFilter === 'all' ? 'bg-blue-600 text-white shadow-xs' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}">
              Tutte
            </button>
            ${TournamentManager.CATEGORIES.map(c => `
              <button onclick="app.setScheduleCategoryFilter('${c}');" class="text-xs px-2.5 py-1 rounded-lg font-bold transition cursor-pointer ${this.scheduleCategoryFilter === c ? 'bg-blue-600 text-white shadow-xs' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}">
                ${c}
              </button>
            `).join('')}
          </div>

          <!-- Ricerca Atleta nel Calendario -->
          <div class="relative w-full sm:w-56">
            <input type="text" id="schedule-search-input" value="${this.scheduleSearchQuery}" placeholder="Cerca atleta nei campi..." class="w-full text-xs pl-8 pr-3 py-1.5 border rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none bg-white">
            <svg class="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-2.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/>
            </svg>
          </div>

        </div>

      </div>
    `;

    // ========================================================
    // SEZIONE 3: GLI 8 CAMPI DEL GIORNO SELEZIONATO (CAMPI 0-7)
    // ========================================================
    const selectedDayObj = weekendDays.find(d => d.key === this.scheduleSelectedDay);
    if (selectedDayObj) {
      const activeDayDate = selectedDayObj.date;
      const dayLabel = selectedDayObj.titleLabel;
      const sourceMatches = selectedDayObj.matches;

      // Filtro partite per la giornata selezionata
      const dayMatches = this.getFilteredScheduleDayMatches(sourceMatches);
      const longDayDate = this.formatLongDayDate(activeDayDate, dayLabel);

      html += `
        <!-- Intestazione Stampa A4 Bacheca Circolo -->
        <div class="print-header print-only">
          <div style="font-size: 11px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; color: #1e3a8a;">Torneo Momy 26/27 • Momy Sport Village</div>
          <h2 style="font-size: 20px; font-weight: 900; margin: 4px 0 2px;">Programma Campi — ${longDayDate}</h2>
          <div style="font-size: 12px; color: #334155; font-weight: 600;">
            ${this.scheduleCategoryFilter && this.scheduleCategoryFilter !== 'all' ? `Categoria: ${this.scheduleCategoryFilter} • ` : ''}${dayMatches.length} ${dayMatches.length === 1 ? 'partita in programma' : 'partite in programma'}
          </div>
        </div>

        <!-- Intestazione Giornata Selezionata -->
        <div class="flex items-center justify-between pb-1 flex-wrap gap-2">
          <div class="flex items-center gap-2 flex-wrap">
            <h3 class="text-lg sm:text-xl font-black text-gray-900 tracking-tight">
              Programma Campi • <span class="text-blue-900 uppercase">${dayLabel}</span> ${activeDayDate ? `<span class="text-gray-500 font-semibold text-sm">(${this.formatDayDate(activeDayDate)})</span>` : ''}
            </h3>
            <span class="text-xs font-black px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-900 border border-blue-200">
              ${dayMatches.length} ${dayMatches.length === 1 ? 'partita' : 'partite'} totali
            </span>
          </div>

          <div class="no-print flex flex-wrap items-center gap-2">
            ${dayMatches.length > 0 && this.isAdmin && !this.viewAsUser ? `
              <button type="button" onclick="app.copyScheduleForWhatsApp()" title="Copia il programma del giorno formattato per WhatsApp" class="text-xs bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold px-3 py-1.5 rounded-xl border border-emerald-300 shadow-2xs transition cursor-pointer flex items-center gap-1.5">
                <svg class="w-3.5 h-3.5 text-emerald-700" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"/></svg>
                <span>Copia WhatsApp</span>
              </button>
              <button type="button" onclick="app.shareScheduleOnWhatsApp()" title="Apri WhatsApp con il programma del giorno" class="text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-3 py-1.5 rounded-xl shadow-xs transition cursor-pointer flex items-center gap-1.5">
                <svg class="w-3.5 h-3.5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z"/></svg>
                <span>Invia su WhatsApp</span>
              </button>
            ` : ''}
            ${dayMatches.length > 0 ? `
              <button type="button" onclick="app.printScheduleDay()" title="Stampa il programma campi su foglio A4 per la bacheca del circolo" class="text-xs bg-slate-800 hover:bg-slate-900 text-white font-bold px-3 py-1.5 rounded-xl shadow-xs transition cursor-pointer flex items-center gap-1.5">
                <svg class="w-3.5 h-3.5 text-yellow-300" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z"/></svg>
                <span>Stampa Bacheca</span>
              </button>
            ` : ''}
            ${this.isAdmin && !this.viewAsUser ? `
              <button onclick="app.openCreateMatchModal(null, null, '${activeDayDate}')" class="text-xs bg-yellow-400 hover:bg-yellow-300 text-blue-950 font-black px-3 py-1.5 rounded-xl shadow-xs transition cursor-pointer flex items-center gap-1.5">
                <span>+ Inserisci Partita in ${dayLabel}</span>
              </button>
            ` : ''}
          </div>
        </div>

        <!-- GRIGLIA DEGLI 8 CAMPI (CAMPI 0-7) -->
        <div class="schedule-courts-grid grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          ${courtsList.map(court => {
            const courtId = (court.name || "").toLowerCase().replace(/[^a-z0-9]/g, '-');
            const courtMatches = dayMatches.filter(item => this.isMatchOnCourt(item.match, court))
              .sort((a, b) => new Date(a.match.dateTime) - new Date(b.match.dateTime));

            return `
              <div id="court-card-${courtId}" class="schedule-court-card ${courtMatches.length === 0 ? 'schedule-empty-court' : ''} bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden flex flex-col justify-between transition-all hover:shadow-md">
                
                <!-- Intestazione Campo -->
                <div class="p-3.5 bg-gradient-to-r from-slate-900 to-blue-950 text-white flex items-center justify-between border-b border-slate-800">
                  <div class="flex items-center gap-2">
                    <span class="w-2.5 h-2.5 rounded-full ${court.surface.includes('Greenset') ? 'bg-emerald-400' : 'bg-amber-400'}"></span>
                    <div>
                      <h4 class="font-black text-sm text-white tracking-tight">${court.label}</h4>
                      <span class="text-[9.5px] font-bold px-1.5 py-0.2 rounded ${court.badgeColor}">
                        ${court.surface}
                      </span>
                    </div>
                  </div>
                  <span class="text-[11px] font-black px-2 py-0.5 rounded-full ${courtMatches.length > 0 ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40' : 'bg-slate-800 text-slate-400 border border-slate-700'}">
                    ${courtMatches.length} ${courtMatches.length === 1 ? 'partita' : 'partite'}
                  </span>
                </div>

                <!-- Lista Partite del Campo -->
                <div class="p-3 sm:p-3.5 flex-grow space-y-2.5 min-h-[170px]">
                  ${courtMatches.length === 0 ? `
                    <div class="h-full flex flex-col items-center justify-center text-center p-4 text-gray-400 space-y-1.5">
                      <svg class="w-7 h-7 text-gray-300" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4"/></svg>
                      <span class="text-xs font-semibold text-gray-600">Nessuna partita</span>
                      <span class="text-[10px] text-gray-400">Campo libero per ${dayLabel}</span>
                      ${this.isAdmin && !this.viewAsUser ? `
                        <button onclick="app.openAssignCourtModal('${court.name}', '${activeDayDate}')" class="mt-2 text-xs font-bold text-blue-950 bg-yellow-400 hover:bg-yellow-300 px-3 py-1.5 rounded-xl shadow-xs transition cursor-pointer flex items-center gap-1">
                          <span>+ Assegna Incontro</span>
                        </button>
                      ` : ''}
                    </div>
                  ` : `
                    <div class="space-y-2.5">
                      ${courtMatches.map(item => {
                        const m = item.match;
                        const p1 = this.tournamentManager.getPlayer(m.player1Id);
                        const p2 = this.tournamentManager.getPlayer(m.player2Id);
                        const timeStr = m.dateTime ? new Date(m.dateTime).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) : '';
                        const isUserMatch = this.user && this.isMatchForUser(m, this.user);

                        const isLive = m.status === 'in_corso';
                        const isCompleted = m.status === 'completato';

                        return `
                          <div class="schedule-match-card rounded-xl p-3 border transition-all ${isUserMatch ? 'bg-gradient-to-br from-amber-50 to-blue-50/60 border-2 border-yellow-400 shadow-md ring-1 ring-yellow-400/40' : 'bg-slate-50 border-gray-200 hover:border-blue-300'} space-y-2">
                            
                            <div class="flex items-center justify-between text-[11px] flex-wrap gap-1">
                              <div class="flex items-center gap-1.5">
                                <span class="font-black text-blue-950 bg-blue-100 px-2 py-0.5 rounded-md border border-blue-200 text-xs">
                                  ore ${timeStr}
                                </span>
                                ${isUserMatch ? `
                                  <span class="no-print bg-yellow-400 text-blue-950 font-black text-[10px] px-2 py-0.5 rounded-full uppercase tracking-wider shadow-xs animate-pulse">
                                    Tuo Match
                                  </span>
                                ` : ''}
                              </div>
                              <div>
                                ${isLive ? `
                                  <span class="inline-flex items-center gap-1 bg-amber-500 text-white text-[10px] font-black px-2 py-0.5 rounded-full shadow-xs">
                                    <span class="w-1.5 h-1.5 rounded-full bg-white animate-pulse"></span> Live
                                  </span>
                                ` : isCompleted ? `
                                  <span class="bg-emerald-600 text-white text-[10px] font-black px-2 py-0.5 rounded-full shadow-xs">
                                    Terminato
                                  </span>
                                ` : `
                                  <span class="bg-blue-100 text-blue-900 text-[10px] font-bold px-2 py-0.5 rounded-full border border-blue-200">
                                    In Programma
                                  </span>
                                `}
                              </div>
                            </div>

                            <!-- Giocatori Partecipanti -->
                            <div class="bg-white p-2.5 rounded-lg border border-gray-200 space-y-1.5 text-xs ${this.isAdmin && !this.viewAsUser ? 'cursor-pointer hover:border-emerald-500 hover:bg-emerald-50/30 transition' : ''}" ${this.isAdmin && !this.viewAsUser ? `onclick="app.openScoreModalForMatch('${item.type}', '${item.groupKey !== undefined ? item.groupKey : item.roundIndex}', '${m.id}', '${item.category}')" title="Clicca per inserire o modificare il risultato"` : ''}>
                              <!-- Giocatore 1 -->
                              <div class="flex items-center justify-between">
                                <div class="flex items-center gap-1.5 truncate max-w-[80%]">
                                  <span class="font-bold text-gray-900 truncate">${p1 ? p1.name : (m.player1Id || 'In attesa')}</span>
                                  ${p1 && p1.ranking ? `<span class="text-[9px] font-mono bg-gray-100 text-gray-600 px-1 rounded">${p1.ranking}</span>` : ''}
                                  ${this.user && this.isMatchForUser({ player1Id: m.player1Id }, this.user) ? `<span class="no-print text-[9px] bg-yellow-400 text-blue-950 font-black px-1.5 py-0.2 rounded">TU</span>` : ''}
                                </div>
                                ${m.games1 !== null && m.games1 !== undefined ? `
                                  <span class="font-black text-xs text-blue-950 font-mono bg-blue-50 px-1.5 py-0.2 rounded border border-blue-200">${m.games1}</span>
                                ` : ''}
                              </div>

                              <div class="text-[10px] font-extrabold text-gray-400 text-center tracking-wider">VS</div>

                              <!-- Giocatore 2 -->
                              <div class="flex items-center justify-between">
                                <div class="flex items-center gap-1.5 truncate max-w-[80%]">
                                  <span class="font-bold text-gray-900 truncate">${p2 ? p2.name : (m.player2Id || 'In attesa')}</span>
                                  ${p2 && p2.ranking ? `<span class="text-[9px] font-mono bg-gray-100 text-gray-600 px-1 rounded">${p2.ranking}</span>` : ''}
                                  ${this.user && this.isMatchForUser({ player2Id: m.player2Id }, this.user) ? `<span class="no-print text-[9px] bg-yellow-400 text-blue-950 font-black px-1.5 py-0.2 rounded">TU</span>` : ''}
                                </div>
                                ${m.games2 !== null && m.games2 !== undefined ? `
                                  <span class="font-black text-xs text-blue-950 font-mono bg-blue-50 px-1.5 py-0.2 rounded border border-blue-200">${m.games2}</span>
                                ` : ''}
                              </div>
                            </div>

                            <!-- Punteggio Se Completato -->
                            ${isCompleted && m.scores ? `
                              <div class="text-[11px] font-mono font-bold text-emerald-800 bg-emerald-50 px-2 py-1 rounded text-center border border-emerald-200">
                                Risultato Finale: <strong>${m.scores}</strong>
                              </div>
                            ` : ''}

                            <!-- Fase e Categoria -->
                            <div class="flex items-center justify-between text-[10px] text-gray-500 pt-1 border-t border-gray-100">
                              <span class="font-semibold text-blue-900 truncate max-w-[130px]">${item.phase}</span>
                              <span class="text-gray-400 uppercase truncate font-bold">${item.category}</span>
                            </div>

                            <!-- Azioni Admin -->
                            ${this.isAdmin && !this.viewAsUser ? `
                              <div class="no-print flex items-center justify-between gap-1.5 pt-2 border-t border-gray-200 text-xs">
                                <button onclick="app.openScoreModalForMatch('${item.type}', '${item.groupKey !== undefined ? item.groupKey : item.roundIndex}', '${m.id}', '${item.category}')" class="flex-1 ${isCompleted ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-300 font-bold' : 'bg-emerald-600 hover:bg-emerald-700 text-white font-black shadow-xs'} text-xs py-1.5 px-2.5 rounded-xl border transition cursor-pointer flex items-center justify-center gap-1.5">
                                  <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg>
                                  <span>${isCompleted ? `Modifica (${m.scores})` : 'Inserisci Risultato'}</span>
                                </button>
                                <div class="flex items-center gap-1 flex-shrink-0">
                                  <button onclick="app.openScheduleMatchModal('${item.type}', '${item.groupKey !== undefined ? item.groupKey : item.roundIndex}', '${m.id}', '${item.category}')" class="text-blue-700 hover:text-blue-900 font-bold bg-blue-50 hover:bg-blue-100 px-2 py-1.5 rounded-lg border border-blue-200 transition cursor-pointer" title="Modifica partecipanti, orario e campo">
                                    Orario
                                  </button>
                                  <button onclick="app.removeMatchSchedule('${item.type}', '${item.groupKey !== undefined ? item.groupKey : item.roundIndex}', '${m.id}', '${item.category}')" class="text-amber-700 hover:text-amber-900 font-bold bg-amber-50 hover:bg-amber-100 px-2 py-1.5 rounded-lg border border-amber-200 transition cursor-pointer" title="Libera orario e campo">
                                    Libera
                                  </button>
                                  <button onclick="app.deleteMatch('${item.type}', '${item.groupKey !== undefined ? item.groupKey : item.roundIndex}', '${m.id}', '${item.category}')" class="text-rose-600 hover:text-rose-800 font-bold p-1.5 rounded-lg hover:bg-rose-50 transition cursor-pointer" title="Elimina incontro">
                                    <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
                                  </button>
                                </div>
                              </div>
                            ` : ''}

                          </div>
                        `;
                      }).join('')}

                      ${this.isAdmin && !this.viewAsUser ? `
                        <button onclick="app.openAssignCourtModal('${court.name}', '${activeDayDate}')" class="w-full text-center text-xs font-bold text-blue-950 bg-yellow-400 hover:bg-yellow-300 py-1.5 px-2 rounded-xl transition cursor-pointer shadow-xs flex items-center justify-center gap-1">
                          <span>+ Aggiungi altra partita a questo campo</span>
                        </button>
                      ` : ''}
                    </div>
                  `}
                </div>

              </div>
            `;
          }).join('')}
        </div>
      `;
    } else if (this.scheduleSelectedDay === "history" || this.scheduleSelectedDay === "other") {
      // Vista Storico: consulta i risultati e le partite giocate nei weekend passati
      const activeWeekend = historicalWeekends.find(w => w.key === this.historySelectedWeekend) || historicalWeekends[0] || null;
      const rawMatches = activeWeekend ? activeWeekend.matches : [];
      const dayMatches = rawMatches.filter(item => {
        if (this.scheduleSearchQuery) {
          const q = this.scheduleSearchQuery.toLowerCase().trim();
          const p1 = this.tournamentManager.getPlayer(item.match.player1Id);
          const p2 = this.tournamentManager.getPlayer(item.match.player2Id);
          const p1Name = (p1 ? p1.name : (item.match.player1Id || '')).toLowerCase();
          const p2Name = (p2 ? p2.name : (item.match.player2Id || '')).toLowerCase();
          if (!p1Name.includes(q) && !p2Name.includes(q)) return false;
        }
        return true;
      }).sort((a, b) => new Date(a.match.dateTime) - new Date(b.match.dateTime));

      html += `
        <div class="space-y-4">
          <!-- Intestazione Archivio Storico & Selettore Weekend -->
          <div class="bg-gradient-to-br from-slate-900 via-blue-950 to-indigo-950 text-white p-4 sm:p-5 rounded-2xl border border-blue-900 shadow-lg space-y-3.5">
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-blue-800/70">
              <div class="flex items-center gap-3">
                <div class="w-9 h-9 rounded-xl bg-yellow-400 text-blue-950 flex items-center justify-center font-black shadow-xs flex-shrink-0">
                  <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
                </div>
                <div>
                  <h3 class="text-base sm:text-lg font-black text-white tracking-tight flex items-center gap-2 flex-wrap">
                    <span>Archivio Storico Weekend</span>
                    ${activeWeekend ? `<span class="text-xs font-bold text-yellow-300 bg-yellow-400/20 px-2.5 py-0.5 rounded-lg border border-yellow-400/40">${activeWeekend.label}</span>` : ''}
                  </h3>
                  <p class="text-xs text-blue-200/85">Consulta gli incontri e i risultati dei fine settimana passati.</p>
                </div>
              </div>

              ${this.isAdmin && !this.viewAsUser ? `
                <button onclick="app.openCreateMatchModal()" class="text-xs bg-yellow-400 hover:bg-yellow-300 text-blue-950 font-black px-3.5 py-2 rounded-xl shadow-xs transition cursor-pointer self-start sm:self-auto flex items-center gap-1.5">
                  <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/></svg>
                  <span>+ Inserisci Partita</span>
                </button>
              ` : ''}
            </div>

            <!-- Selettore Orizzontale dei Weekend Passati -->
            ${historicalWeekends.length > 0 ? `
              <div class="space-y-1.5">
                <div class="flex items-center justify-between">
                  <span class="text-[11px] font-bold text-yellow-300 uppercase tracking-wider block">Seleziona Weekend:</span>
                  <span class="text-[11px] text-blue-200/80 font-medium">${historicalWeekends.length} ${historicalWeekends.length === 1 ? 'weekend registrato' : 'weekend registrati'}</span>
                </div>
                <div class="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-thin">
                  ${historicalWeekends.map(w => {
                    const isSelected = (activeWeekend && activeWeekend.key === w.key);
                    return `
                      <button onclick="app.setHistoryWeekend('${w.key}')" class="whitespace-nowrap flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs transition cursor-pointer select-none ${isSelected ? 'bg-yellow-400 text-blue-950 ring-2 ring-yellow-200 shadow-md font-black' : 'bg-white/10 hover:bg-white/20 text-white font-bold border border-white/15'}">
                        <svg class="w-3.5 h-3.5 ${isSelected ? 'text-blue-950' : 'text-yellow-400'}" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>
                        <span>${w.label}</span>
                        <span class="text-[10px] font-black px-1.5 py-0.2 rounded-full ${isSelected ? 'bg-blue-950 text-yellow-300' : 'bg-white/20 text-white'}">${w.matches.length}</span>
                      </button>
                    `;
                  }).join('')}
                </div>
              </div>
            ` : `
              <div class="text-xs text-blue-200/70 italic py-1">
                Nessun fine settimana passato in archivio per questa categoria.
              </div>
            `}
          </div>

          <!-- Elenco Incontri del Weekend Selezionato -->
          ${!activeWeekend || dayMatches.length === 0 ? `
            <div class="p-8 text-center bg-white rounded-2xl border border-gray-200 shadow-xs space-y-2">
              <div class="w-12 h-12 mx-auto rounded-full bg-slate-100 flex items-center justify-center text-slate-400">
                <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
              </div>
              <h4 class="font-bold text-sm text-gray-800">Nessuna partita trovata per questa ricerca.</h4>
              <p class="text-xs text-gray-500">Prova a modificare la ricerca atleta o seleziona un altro fine settimana.</p>
            </div>
          ` : `
            <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              ${dayMatches.map(item => {
                const m = item.match;
                const p1 = this.tournamentManager.getPlayer(m.player1Id);
                const p2 = this.tournamentManager.getPlayer(m.player2Id);
                const isUserMatch = this.user && this.isMatchForUser(m, this.user);
                const isLive = m.status === 'in_corso';
                const isCompleted = m.status === 'completato';
                const dtFormatted = this.formatScheduleDateTime(m.dateTime);

                return `
                  <div class="bg-white rounded-2xl border ${isUserMatch ? 'border-yellow-400 shadow-md ring-1 ring-yellow-400/40' : 'border-gray-200 shadow-sm'} p-4 space-y-3">
                    <div class="flex items-center justify-between text-xs flex-wrap gap-1">
                      <span class="font-black text-blue-950 bg-blue-100 px-2.5 py-0.5 rounded-md border border-blue-200 text-xs">
                        ${dtFormatted}
                      </span>
                      <span class="text-xs font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                        ${m.court || 'Campo da definire'}
                      </span>
                    </div>

                    <div class="bg-slate-50 p-2.5 rounded-xl border border-gray-100 space-y-1.5 text-xs">
                      <div class="flex items-center justify-between">
                        <span class="font-bold text-gray-900 truncate max-w-[80%]">${p1 ? p1.name : (m.player1Id || 'In attesa')}</span>
                        ${m.games1 !== null && m.games1 !== undefined ? `<span class="font-black text-xs text-blue-950 font-mono bg-blue-50 px-1.5 py-0.2 rounded border border-blue-200">${m.games1}</span>` : ''}
                      </div>
                      <div class="text-[10px] font-extrabold text-gray-400 text-center tracking-wider">VS</div>
                      <div class="flex items-center justify-between">
                        <span class="font-bold text-gray-900 truncate max-w-[80%]">${p2 ? p2.name : (m.player2Id || 'In attesa')}</span>
                        ${m.games2 !== null && m.games2 !== undefined ? `<span class="font-black text-xs text-blue-950 font-mono bg-blue-50 px-1.5 py-0.2 rounded border border-blue-200">${m.games2}</span>` : ''}
                      </div>
                    </div>

                    ${isCompleted && m.scores ? `
                      <div class="text-[11px] font-mono font-bold text-emerald-800 bg-emerald-50 px-2 py-1 rounded text-center border border-emerald-200">
                        Risultato: <strong>${m.scores}</strong>
                      </div>
                    ` : ''}

                    <div class="flex items-center justify-between text-[10px] text-gray-500 pt-1 border-t border-gray-100">
                      <span class="font-semibold text-blue-900 truncate max-w-[130px]">${item.phase}</span>
                      <span class="text-gray-400 uppercase truncate font-bold">${item.category}</span>
                    </div>

                    ${this.isAdmin && !this.viewAsUser ? `
                      <div class="flex items-center justify-between gap-1.5 pt-2 border-t border-gray-200 text-xs">
                        <button onclick="app.openScoreModalForMatch('${item.type}', '${item.groupKey !== undefined ? item.groupKey : item.roundIndex}', '${m.id}', '${item.category}')" class="flex-1 ${isCompleted ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-300 font-bold' : 'bg-emerald-600 hover:bg-emerald-700 text-white font-black shadow-xs'} text-xs py-1.5 px-2 rounded-xl border transition cursor-pointer flex items-center justify-center gap-1">
                          <span>${isCompleted ? 'Modifica Risultato' : 'Inserisci Risultato'}</span>
                        </button>
                        <button onclick="app.openScheduleMatchModal('${item.type}', '${item.groupKey !== undefined ? item.groupKey : item.roundIndex}', '${m.id}', '${item.category}')" class="text-blue-700 hover:text-blue-900 font-bold bg-blue-50 hover:bg-blue-100 px-2 py-1.5 rounded-lg border border-blue-200 transition cursor-pointer" title="Modifica partecipanti, orario e campo">
                          Orario
                        </button>
                        <button onclick="app.removeMatchSchedule('${item.type}', '${item.groupKey !== undefined ? item.groupKey : item.roundIndex}', '${m.id}', '${item.category}')" class="text-amber-700 hover:text-amber-900 font-bold bg-amber-50 hover:bg-amber-100 px-2 py-1.5 rounded-lg border border-amber-200 transition cursor-pointer" title="Libera orario e campo">
                          Libera
                        </button>
                        <button onclick="app.deleteMatch('${item.type}', '${item.groupKey !== undefined ? item.groupKey : item.roundIndex}', '${m.id}', '${item.category}')" class="text-rose-600 hover:text-rose-800 font-bold p-1.5 rounded-lg hover:bg-rose-50 transition cursor-pointer" title="Elimina incontro">
                          <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
                        </button>
                      </div>
                    ` : ''}
                  </div>
                `;
              }).join('')}
            </div>
          `}
        </div>
      `;
    } else {
      // Vista Partite Da Assegnare
      html += `
        <div class="space-y-4">
          <div class="flex items-center justify-between">
            <h3 class="text-base sm:text-lg font-black text-gray-900">Incontri in Attesa di Programmazione (${unscheduledMatches.length})</h3>
            ${this.isAdmin && !this.viewAsUser ? `
              <button onclick="app.openCreateMatchModal()" class="text-xs bg-yellow-400 hover:bg-yellow-300 text-blue-950 font-black px-3 py-1.5 rounded-xl shadow-xs transition cursor-pointer">
                + Crea Incontro
              </button>
            ` : ''}
          </div>

          ${unscheduledMatches.length === 0 ? `
            <div class="p-8 text-center bg-white rounded-2xl border border-gray-200">
              <div class="w-12 h-12 bg-emerald-50 text-emerald-600 rounded-2xl flex items-center justify-center mx-auto mb-2 font-black text-lg">✓</div>
              <h4 class="font-bold text-sm text-gray-800">Tutti gli incontri sono programmati!</h4>
              <p class="text-xs text-gray-500 mt-1">Puoi visualizzare gli incontri selezionando ${daysJoinO} in alto.</p>
            </div>
          ` : `
            <div class="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              ${unscheduledMatches.map(item => {
                const m = item.match;
                const p1 = this.tournamentManager.getPlayer(m.player1Id);
                const p2 = this.tournamentManager.getPlayer(m.player2Id);
                const defaultCourt = m.court || "Campo 1 (Terra)";

                return `
                  <div class="bg-white rounded-xl p-4 border border-amber-300 shadow-sm space-y-3">
                    <div class="flex items-center justify-between text-xs">
                      <span class="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-blue-100 text-blue-900 border border-blue-200">${item.phase}</span>
                      <span class="text-[11px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">Da Programmare</span>
                    </div>

                    <div class="flex items-center justify-between font-bold text-xs sm:text-sm text-gray-900 bg-gray-50 p-2.5 rounded-xl border border-gray-100">
                      <span class="truncate max-w-[45%]">${p1 ? p1.name : (m.player1Id || 'In attesa')}</span>
                      <span class="text-yellow-500 font-black text-xs px-2 flex-shrink-0">VS</span>
                      <span class="truncate max-w-[45%] text-right">${p2 ? p2.name : (m.player2Id || 'In attesa')}</span>
                    </div>

                    ${this.isAdmin && !this.viewAsUser ? `
                      <div class="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-1 items-end">
                        <div class="sm:col-span-5">
                          <label class="block text-[10px] font-bold text-gray-600 mb-1">Data & Ora *</label>
                          <input type="datetime-local" id="admin-dt-${item.type}-${m.id}" value="${satDate ? satDate + 'T10:00' : ''}" class="w-full text-xs px-2 py-1.5 border rounded-lg bg-white font-medium">
                        </div>
                        <div class="sm:col-span-4">
                          <label class="block text-[10px] font-bold text-gray-600 mb-1">Campo *</label>
                          <select id="admin-court-${item.type}-${m.id}" class="w-full text-xs px-2 py-1.5 border rounded-lg bg-white font-medium">
                            ${courtsList.map(c => `
                              <option value="${c.name}" ${defaultCourt === c.name ? 'selected' : ''}>${c.name}</option>
                            `).join('')}
                          </select>
                        </div>
                        <div class="sm:col-span-3 flex items-center gap-1">
                          <button onclick="app.quickAssignMatchSchedule('${item.type}', '${item.groupKey !== undefined ? item.groupKey : item.roundIndex}', '${m.id}', '${item.category}', 'admin-dt-${item.type}-${m.id}', 'admin-court-${item.type}-${m.id}')" class="flex-1 bg-yellow-400 hover:bg-yellow-300 text-blue-950 font-black text-xs py-2 px-2 rounded-lg shadow-xs transition cursor-pointer text-center">
                            Salva
                          </button>
                          <button title="Inserisci Risultato" onclick="app.openScoreModalForMatch('${item.type}', '${item.groupKey !== undefined ? item.groupKey : item.roundIndex}', '${m.id}', '${item.category}')" class="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs py-2 px-2.5 rounded-lg shadow-xs transition cursor-pointer flex items-center gap-1">
                            <span>Risultato</span>
                          </button>
                          <button title="Elimina" onclick="app.deleteMatch('${item.type}', '${item.groupKey !== undefined ? item.groupKey : item.roundIndex}', '${m.id}', '${item.category}')" class="text-rose-600 hover:text-rose-800 p-2 rounded-lg hover:bg-rose-50 transition cursor-pointer">
                            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
                          </button>
                        </div>
                      </div>
                    ` : ''}

                  </div>
                `;
              }).join('')}
            </div>
          `}
        </div>
      `;
    }

    html += `</div>`;
    container.innerHTML = html;

    // Ricollega ricerca calendario
    const searchInput = document.getElementById("schedule-search-input");
    if (searchInput) {
      searchInput.addEventListener("input", (e) => {
        this.scheduleSearchQuery = e.target.value.toLowerCase().trim();
        this.renderScheduleView();
      });
    }
  }

  formatScheduleDateTime(dateTimeStr) {
    if (!dateTimeStr) return "";
    try {
      const d = new Date(dateTimeStr);
      if (isNaN(d.getTime())) return dateTimeStr;
      const dayName = d.toLocaleDateString('it-IT', { weekday: 'long' });
      const dayFormatted = dayName.charAt(0).toUpperCase() + dayName.slice(1);
      const dateNum = d.toLocaleDateString('it-IT', { day: 'numeric', month: 'long' });
      const time = d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
      return `${dayFormatted} ${dateNum} • ore ${time}`;
    } catch (e) {
      return dateTimeStr;
    }
  }

  // ==========================================
  // GESTIONE ORARI PARTITE (MINUTI :00/:30 & AUTOMAZIONE A SEGUIRE)
  // ==========================================
  isPreAgonisticaCategory(category) {
    if (!category) return false;
    const clean = String(category).toLowerCase().replace(/[^a-z0-9]/g, '');
    return clean.includes("preagonistica");
  }

  getMatchDurationMinutes(category) {
    // Partite pre-agonistiche: 1 ora e mezza (90 min). Altre (es. SAT): 1 ora (60 min)
    return this.isPreAgonisticaCategory(category) ? 90 : 60;
  }

  isSameCourt(cA, cB) {
    if (!cA || !cB) return false;
    if (cA === cB) return true;
    const cleanA = String(cA).toLowerCase().replace(/[^a-z0-9]/g, '');
    const cleanB = String(cB).toLowerCase().replace(/[^a-z0-9]/g, '');
    return cleanA.includes(cleanB) || cleanB.includes(cleanA);
  }

  calculateNextMatchDateTime(startDateTime, category) {
    if (!startDateTime || !startDateTime.includes('T')) return null;
    const [dStr, tStr] = startDateTime.split('T');
    let [h, m] = (tStr || "10:00").split(':').map(Number);
    if (isNaN(h)) h = 10;
    if (isNaN(m)) m = 0;

    const duration = this.getMatchDurationMinutes(category);
    const totalMinutes = h * 60 + m + duration;

    const nextHour = Math.floor(totalMinutes / 60);
    const nextMin = totalMinutes % 60;
    const roundedMin = nextMin >= 45 ? 0 : (nextMin >= 15 ? 30 : 0);
    const finalHour = nextMin >= 45 ? nextHour + 1 : nextHour;

    const pad = (n) => String(n).padStart(2, '0');
    return `${dStr}T${pad(finalHour % 24)}:${pad(roundedMin)}`;
  }

  recordLastScheduledMatch(matchInfo) {
    if (!matchInfo || !matchInfo.dateTime) return;
    this._lastScheduledMatch = {
      dateTime: matchInfo.dateTime,
      category: matchInfo.category || "Pre Agonistica",
      court: matchInfo.court || "Campo 1 (Terra)",
      timestamp: Date.now()
    };
    try {
      sessionStorage.setItem("torneo_momy_last_scheduled_match", JSON.stringify(this._lastScheduledMatch));
    } catch (e) {}
  }

  getLastScheduledMatch() {
    if (this._lastScheduledMatch) return this._lastScheduledMatch;
    try {
      const stored = sessionStorage.getItem("torneo_momy_last_scheduled_match");
      if (stored) {
        this._lastScheduledMatch = JSON.parse(stored);
        return this._lastScheduledMatch;
      }
    } catch (e) {}
    return null;
  }

  getNextMatchDefault(court = null, dateStr = null, fallbackCategory = null) {
    const { satDate, sunDate, monDate, tueDate } = this.getTournamentWeekendDates(this.getAllMatches());
    const dayDateMap = {
      sabato: satDate,
      domenica: sunDate,
      lunedi: monDate,
      martedi: tueDate
    };
    const fallbackDayDate = dayDateMap[this.scheduleSelectedDay] || satDate;
    const targetDate = dateStr || fallbackDayDate || this.formatIsoDateLocal(new Date());
    const targetCourt = court || "Campo 1 (Terra)";

    const allMatches = this.getAllMatches();

    // 1. Se è specificato un campo, cerca l'ultimo incontro programmato su quel campo in quella data
    if (court) {
      const courtMatchesOnDay = allMatches.filter(item => {
        const m = item.match;
        if (!m || !m.dateTime || !m.court) return false;
        const mDate = m.dateTime.substring(0, 10);
        return mDate === targetDate && this.isSameCourt(m.court, court);
      }).sort((a, b) => new Date(a.match.dateTime) - new Date(b.match.dateTime));

      if (courtMatchesOnDay.length > 0) {
        const lastItem = courtMatchesOnDay[courtMatchesOnDay.length - 1];
        const prevCat = lastItem.category || lastItem.match.category || fallbackCategory;
        const nextDt = this.calculateNextMatchDateTime(lastItem.match.dateTime, prevCat);
        if (nextDt) {
          return {
            dateTime: nextDt,
            court: lastItem.match.court || targetCourt,
            date: nextDt.split('T')[0],
            time: nextDt.split('T')[1]
          };
        }
      }
    }

    // 2. Se l'utente ha appena creato o programmato una partita in questa sessione (o a seguire)
    const lastSession = this.getLastScheduledMatch();
    if (lastSession && lastSession.dateTime) {
      const lastDate = lastSession.dateTime.substring(0, 10);
      if (!dateStr || dateStr === lastDate) {
        const nextDt = this.calculateNextMatchDateTime(lastSession.dateTime, lastSession.category);
        if (nextDt) {
          return {
            dateTime: nextDt,
            court: court || lastSession.court || targetCourt,
            date: nextDt.split('T')[0],
            time: nextDt.split('T')[1]
          };
        }
      }
    }

    // 3. Altrimenti cerca l'ultimo incontro programmato in assoluto per quella giornata
    const dayMatches = allMatches.filter(item => {
      const m = item.match;
      if (!m || !m.dateTime) return false;
      return m.dateTime.substring(0, 10) === targetDate;
    }).sort((a, b) => new Date(a.match.dateTime) - new Date(b.match.dateTime));

    if (dayMatches.length > 0) {
      const lastItem = dayMatches[dayMatches.length - 1];
      const prevCat = lastItem.category || lastItem.match.category || fallbackCategory;
      const nextDt = this.calculateNextMatchDateTime(lastItem.match.dateTime, prevCat);
      if (nextDt) {
        return {
          dateTime: nextDt,
          court: court || lastItem.match.court || targetCourt,
          date: nextDt.split('T')[0],
          time: nextDt.split('T')[1]
        };
      }
    }

    // 4. Default standard (ore 10:00)
    return {
      dateTime: `${targetDate}T10:00`,
      court: targetCourt,
      date: targetDate,
      time: "10:00"
    };
  }

  syncMatchDateTime(prefix) {
    const dEl = document.getElementById(`${prefix}-date`);
    const hEl = document.getElementById(`${prefix}-hour`);
    const mEl = document.getElementById(`${prefix}-minute`);
    const hiddenEl = document.getElementById(`${prefix}-datetime`);
    if (!hiddenEl) return;

    if (dEl && dEl.value) {
      const h = (hEl && hEl.value) ? hEl.value : "10";
      const m = (mEl && mEl.value) ? mEl.value : "00";
      hiddenEl.value = `${dEl.value}T${h}:${m}`;
    } else {
      hiddenEl.value = "";
    }
  }

  setMatchDateTimeInputs(prefix, dateTimeStr) {
    const dEl = document.getElementById(`${prefix}-date`);
    const hEl = document.getElementById(`${prefix}-hour`);
    const mEl = document.getElementById(`${prefix}-minute`);
    const hiddenEl = document.getElementById(`${prefix}-datetime`);

    if (!dateTimeStr) {
      if (dEl) dEl.value = "";
      if (hEl) hEl.value = "10";
      if (mEl) mEl.value = "00";
      if (hiddenEl) hiddenEl.value = "";
      return;
    }

    let [dStr, tStr] = dateTimeStr.split('T');
    if (!tStr && dateTimeStr.includes(' ')) {
      [dStr, tStr] = dateTimeStr.split(' ');
    }

    let h = "10";
    let m = "00";
    if (tStr) {
      const parts = tStr.split(':');
      if (parts[0]) h = parts[0].padStart(2, '0');
      if (parts[1]) {
        const rawM = parseInt(parts[1], 10);
        m = (isNaN(rawM) || rawM < 15) ? "00" : (rawM < 45 ? "30" : "00");
        if (rawM >= 45) {
          const nextH = (parseInt(h, 10) + 1) % 24;
          h = String(nextH).padStart(2, '0');
        }
      }
    }

    if (dEl && dStr) dEl.value = dStr;
    if (hEl) {
      if (!hEl.querySelector(`option[value="${h}"]`)) {
        const opt = document.createElement("option");
        opt.value = h;
        opt.textContent = h;
        hEl.appendChild(opt);
      }
      hEl.value = h;
    }
    if (mEl) {
      mEl.value = (m === "30") ? "30" : "00";
    }

    if (hiddenEl) {
      hiddenEl.value = dStr ? `${dStr}T${h}:${mEl ? mEl.value : m}` : "";
    }
  }

  openScheduleMatchModal(type, groupKeyOrRound, matchId, category = null) {
    if (!this.isAdmin) {
      this.showToast("Operazione riservata all'amministrazione del torneo.", "error");
      return;
    }

    const cat = category || (this.selectedCategory !== "all" ? this.selectedCategory : "Pre Agonistica U12");
    let targetMatch = null;
    let phaseLabel = "";

    if (type === "group") {
      this.tournamentManager.ensureGroups(cat);
      const groups = this.state.categoryGroups?.[cat] || this.state.groups;
      const group = groups ? groups[groupKeyOrRound] : null;
      if (group) {
        targetMatch = group.matches.find(m => m.id === matchId);
        phaseLabel = `${group.name || `Girone ${groupKeyOrRound}`} (${cat})`;
      }
    } else if (type === "bracket") {
      this.tournamentManager.ensureBrackets(cat);
      const bracket = this.state.categoryBrackets?.[cat] || this.state.bracket;
      if (bracket && bracket.rounds) {
        for (let r = 0; r < bracket.rounds.length; r++) {
          const round = bracket.rounds[r];
          const found = round.matches.find(m => m.id === matchId);
          if (found) {
            targetMatch = found;
            phaseLabel = `Tabellone ${cat} • ${round.name}`;
            groupKeyOrRound = r;
            break;
          }
        }
      }
    }

    if (!targetMatch) return;

    const p1 = this.tournamentManager.getPlayer(targetMatch.player1Id);
    const p2 = this.tournamentManager.getPlayer(targetMatch.player2Id);

    document.getElementById("schedule-match-type").value = type;
    document.getElementById("schedule-match-group-or-round").value = groupKeyOrRound;
    document.getElementById("schedule-match-id").value = matchId;
    const catInput = document.getElementById("schedule-match-category");
    if (catInput) catInput.value = cat;

    document.getElementById("schedule-match-phase-label").textContent = phaseLabel;
    document.getElementById("schedule-match-p1-name").textContent = p1 ? p1.name : "In attesa";
    document.getElementById("schedule-match-p2-name").textContent = p2 ? p2.name : "In attesa";
    this.initMatchParticipantSelectors("schedule-match", cat, targetMatch.player1Id, targetMatch.player2Id);

    if (targetMatch.dateTime) {
      this.setMatchDateTimeInputs("schedule-match", targetMatch.dateTime);
      document.getElementById("schedule-match-court").value = targetMatch.court || "Campo 1 (Terra)";
    } else {
      const smartDefault = this.getNextMatchDefault(targetMatch.court || null, null, cat);
      this.setMatchDateTimeInputs("schedule-match", smartDefault.dateTime);
      document.getElementById("schedule-match-court").value = targetMatch.court || smartDefault.court || "Campo 1 (Terra)";
    }
    document.getElementById("schedule-match-status").value = targetMatch.status || "in_programma";

    const clearBtn = document.getElementById("schedule-match-clear-btn");
    if (clearBtn) {
      if (targetMatch.dateTime) {
        clearBtn.classList.remove("hidden");
      } else {
        clearBtn.classList.add("hidden");
      }
    }

    this.openModal("modal-schedule-match");
  }

  alignScheduleViewToMatch(dateTime) {
    if (dateTime) {
      const { satDate, sunDate, monDate, tueDate } = this.getTournamentWeekendDates(this.getAllMatches());
      const dStr = dateTime.substring(0, 10);
      const d = new Date(dateTime.length === 10 ? dateTime + 'T12:00:00' : dateTime);
      if (!isNaN(d.getTime())) {
        if (satDate && dStr === satDate) {
          this.scheduleSelectedDay = "sabato";
        } else if (sunDate && dStr === sunDate) {
          this.scheduleSelectedDay = "domenica";
        } else if (monDate && dStr === monDate) {
          this.scheduleSelectedDay = "lunedi";
        } else if (tueDate && dStr === tueDate) {
          this.scheduleSelectedDay = "martedi";
        } else if (d.getDay() === 6) {
          this.scheduleSelectedDay = "sabato";
        } else if (d.getDay() === 0) {
          this.scheduleSelectedDay = "domenica";
        } else {
          const range = this.getWeekendRangeForDate(dStr);
          if (range) {
            this.historySelectedWeekend = range.key;
          }
          this.scheduleSelectedDay = "history";
        }
      }
    }
    this.scheduleCategoryFilter = "all";
    this.scheduleSearchQuery = "";
  }

  handleSaveScheduleMatch() {
    if (!this.isAdmin) return;

    this.syncMatchDateTime("schedule-match");
    const type = document.getElementById("schedule-match-type").value;
    const groupKeyOrRound = document.getElementById("schedule-match-group-or-round").value;
    const matchId = document.getElementById("schedule-match-id").value;
    const category = document.getElementById("schedule-match-category")?.value || (this.selectedCategory !== "all" ? this.selectedCategory : "Pre Agonistica U12");
    const dateTime = document.getElementById("schedule-match-datetime").value;
    const court = document.getElementById("schedule-match-court").value;
    const status = document.getElementById("schedule-match-status").value;
    const p1Select = document.getElementById("schedule-match-player1");
    const p2Select = document.getElementById("schedule-match-player2");
    const player1Id = p1Select ? p1Select.value : undefined;
    const player2Id = p2Select ? p2Select.value : undefined;

    if (p1Select && p2Select) {
      if (type === "group" && (!player1Id || !player2Id)) {
        this.showToast("Seleziona entrambi i giocatori.", "warning");
        return;
      }
      if (player1Id && player2Id && player1Id === player2Id) {
        this.showToast("Non puoi selezionare lo stesso giocatore per entrambi i lati!", "error");
        return;
      }
    }

    const updatePayload = {
      dateTime,
      court,
      status
    };
    if (player1Id !== undefined) updatePayload.player1Id = player1Id || null;
    if (player2Id !== undefined) updatePayload.player2Id = player2Id || null;

    if (type === "group") {
      this.tournamentManager.ensureGroups(category);
      this.tournamentManager.updateGroupMatch(groupKeyOrRound, matchId, updatePayload, category);
    } else if (type === "bracket") {
      this.tournamentManager.updateBracketMatch(matchId, updatePayload, category);
    }

    this.recordLastScheduledMatch({ dateTime, category, court });
    this.alignScheduleViewToMatch(dateTime);
    this.saveState();
    this.closeModal("modal-schedule-match");
    this.render();
    this.showToast("Data, orario e campo programmati con successo!", "success");
  }

  handleClearScheduleMatch() {
    if (!this.isAdmin) return;
    const type = document.getElementById("schedule-match-type").value;
    const groupKeyOrRound = document.getElementById("schedule-match-group-or-round").value;
    const matchId = document.getElementById("schedule-match-id").value;
    const category = document.getElementById("schedule-match-category")?.value || (this.selectedCategory !== "all" ? this.selectedCategory : "Pre Agonistica U12");

    this.removeMatchSchedule(type, groupKeyOrRound, matchId, category);
    this.closeModal("modal-schedule-match");
  }

  quickAssignMatchSchedule(type, groupKeyOrRound, matchId, category, dtInputId, courtInputId) {
    if (!this.isAdmin) return;
    const dtEl = document.getElementById(dtInputId);
    const courtEl = document.getElementById(courtInputId);
    const dateTime = dtEl ? dtEl.value : "";
    const court = courtEl ? courtEl.value : "Campo 1 (Terra)";

    if (!dateTime) {
      this.showToast("Seleziona una data e ora valida prima di assegnare la partita.", "warning");
      return;
    }

    const cat = category || (this.selectedCategory !== "all" ? this.selectedCategory : "Pre Agonistica U12");
    const updatePayload = {
      dateTime,
      court,
      status: "in_programma"
    };

    if (type === "group") {
      this.tournamentManager.ensureGroups(cat);
      this.tournamentManager.updateGroupMatch(groupKeyOrRound, matchId, updatePayload, cat);
    } else if (type === "bracket") {
      this.tournamentManager.ensureBrackets(cat);
      this.tournamentManager.updateBracketMatch(matchId, updatePayload, cat);
    }

    this.alignScheduleViewToMatch(dateTime);
    this.saveState();
    this.render();
    this.showToast(`Incontro programmato con successo su ${court}!`, "success");
  }

  removeMatchSchedule(type, groupKeyOrRound, matchId, category) {
    if (!this.isAdmin) return;
    const cat = category || (this.selectedCategory !== "all" ? this.selectedCategory : "Pre Agonistica U12");
    const updatePayload = {
      dateTime: "",
      court: "",
      status: "in_programma"
    };

    if (type === "group") {
      this.tournamentManager.ensureGroups(cat);
      this.tournamentManager.updateGroupMatch(groupKeyOrRound, matchId, updatePayload, cat);
    } else if (type === "bracket") {
      this.tournamentManager.ensureBrackets(cat);
      this.tournamentManager.updateBracketMatch(matchId, updatePayload, cat);
    }

    this.saveState();
    this.render();
    this.showToast("Programmazione dell'incontro rimossa.", "info");
  }

  openCreateMatchModal(category = null, court = null, dateTime = null, player1Id = null, player2Id = null) {
    if (!this.isAdmin) return;
    const cat = category || (this.scheduleCategoryFilter !== "all" ? this.scheduleCategoryFilter : ((this.selectedCategory !== "all" && this.selectedCategory !== "Da Assegnare") ? this.selectedCategory : "Pre Agonistica U12"));

    const catSelect = document.getElementById("create-match-category");
    if (catSelect) catSelect.value = cat;

    const phaseSelect = document.getElementById("create-match-phase");
    if (phaseSelect) phaseSelect.value = "Girone Unico";

    const { satDate, sunDate, monDate, tueDate } = this.getTournamentWeekendDates(this.getAllMatches());
    const defaultDate = (this.scheduleSelectedDay === "domenica" && sunDate)
      || (this.scheduleSelectedDay === "lunedi" && monDate)
      || (this.scheduleSelectedDay === "martedi" && tueDate)
      || satDate;

    let targetDate = defaultDate;
    if (dateTime && dateTime.length === 10) {
      targetDate = dateTime;
    } else if (dateTime && dateTime.includes('T')) {
      targetDate = dateTime.split('T')[0];
    }

    const smartDefault = this.getNextMatchDefault(court, targetDate, cat);

    const courtSelect = document.getElementById("create-match-court");
    if (courtSelect) {
      courtSelect.value = court || smartDefault.court || "Campo 1 (Terra)";
    }

    let finalDateTime = smartDefault.dateTime;
    if (dateTime && dateTime.includes('T') && !dateTime.endsWith('T10:00')) {
      finalDateTime = dateTime;
    }

    this.setMatchDateTimeInputs("create-match", finalDateTime);

    // Reset delle caselle di ricerca rapida
    const s1 = document.getElementById("create-match-search-p1");
    const s2 = document.getElementById("create-match-search-p2");
    if (s1) s1.value = "";
    if (s2) s2.value = "";
    this.updateClearBtnVisibility("p1");
    this.updateClearBtnVisibility("p2");

    this.onCategoryChangeInCreateMatchModal();
    if (player1Id) {
      const p1Select = document.getElementById("create-match-player1");
      if (p1Select) p1Select.value = player1Id;
    }
    if (player2Id) {
      const p2Select = document.getElementById("create-match-player2");
      if (p2Select) p2Select.value = player2Id;
    }
    this.openModal("modal-create-match");
  }

  getPlayersForCategorySorted(cat) {
    const list = (this.state.players || []).filter(p => this.tournamentManager.getPlayerCategory(p) === cat);
    return list.sort((a, b) => this.compareByLastName(a, b));
  }

  onCategoryChangeInCreateMatchModal() {
    const s1 = document.getElementById("create-match-search-p1");
    const s2 = document.getElementById("create-match-search-p2");
    if (s1) s1.value = "";
    if (s2) s2.value = "";
    this.updateClearBtnVisibility("p1");
    this.updateClearBtnVisibility("p2");

    this.populateCreateMatchSelect("p1");
    this.populateCreateMatchSelect("p2");
  }

  getMatchModalCategory(prefix) {
    const catEl = document.getElementById(`${prefix}-category`);
    return (catEl && catEl.value) ? catEl.value : "Pre Agonistica U12";
  }

  initMatchParticipantSelectors(prefix, cat, player1Id = "", player2Id = "") {
    const extraIds = [player1Id, player2Id].filter(Boolean);
    this._matchModalExtraPlayers = this._matchModalExtraPlayers || {};
    this._matchModalExtraPlayers[prefix] = extraIds;

    const s1 = document.getElementById(`${prefix}-search-p1`);
    const s2 = document.getElementById(`${prefix}-search-p2`);
    if (s1) s1.value = "";
    if (s2) s2.value = "";
    this.updateMatchSearchClearBtn(prefix, "p1");
    this.updateMatchSearchClearBtn(prefix, "p2");

    this.populateMatchPlayerSelect(prefix, "p1", "", extraIds, cat);
    this.populateMatchPlayerSelect(prefix, "p2", "", extraIds, cat);

    const p1Select = document.getElementById(`${prefix}-player1`);
    const p2Select = document.getElementById(`${prefix}-player2`);
    if (p1Select) p1Select.value = player1Id || "";
    if (p2Select) p2Select.value = player2Id || "";

    const panel = document.getElementById(`${prefix}-players-panel`);
    if (panel) panel.classList.add("hidden");
    const btn = document.getElementById(`${prefix}-toggle-players-btn`);
    if (btn) {
      const span = btn.querySelector("span");
      if (span) span.textContent = "Cambia partecipanti";
    }
  }

  toggleEditMatchParticipants(prefix) {
    const panel = document.getElementById(`${prefix}-players-panel`);
    if (!panel) return;
    const willOpen = panel.classList.contains("hidden");
    panel.classList.toggle("hidden", !willOpen);
    const btn = document.getElementById(`${prefix}-toggle-players-btn`);
    if (btn) {
      const span = btn.querySelector("span");
      if (span) span.textContent = willOpen ? "Chiudi modifica partecipanti" : "Cambia partecipanti";
    }
  }

  swapMatchParticipants(prefix) {
    const p1Select = document.getElementById(`${prefix}-player1`);
    const p2Select = document.getElementById(`${prefix}-player2`);
    if (!p1Select || !p2Select) return;
    const tmp = p1Select.value;
    p1Select.value = p2Select.value;
    p2Select.value = tmp;
    this.onMatchParticipantSelected(prefix);
  }

  onMatchParticipantSelected(prefix) {
    const p1Select = document.getElementById(`${prefix}-player1`);
    const p2Select = document.getElementById(`${prefix}-player2`);
    const p1 = p1Select && p1Select.value ? this.tournamentManager.getPlayer(p1Select.value) : null;
    const p2 = p2Select && p2Select.value ? this.tournamentManager.getPlayer(p2Select.value) : null;

    const p1NameEl = document.getElementById(`${prefix}-p1-name`);
    const p2NameEl = document.getElementById(`${prefix}-p2-name`);
    if (p1NameEl) p1NameEl.textContent = p1 ? p1.name : "In attesa";
    if (p2NameEl) p2NameEl.textContent = p2 ? p2.name : "In attesa";

    const p1LabelEl = document.getElementById(`${prefix}-p1-label`);
    const p2LabelEl = document.getElementById(`${prefix}-p2-label`);
    if (p1LabelEl) p1LabelEl.textContent = `Game ${p1 ? (p1.firstName || p1.name) : 'Atleta 1'}`;
    if (p2LabelEl) p2LabelEl.textContent = `Game ${p2 ? (p2.firstName || p2.name) : 'Atleta 2'}`;
  }

  populateMatchPlayerSelect(prefix, target = "p1", filterQuery = "", extraPlayerIds = null, categoryOverride = null) {
    const cat = categoryOverride || this.getMatchModalCategory(prefix);
    const selectEl = document.getElementById(target === "p1" ? `${prefix}-player1` : `${prefix}-player2`);
    const badgeEl = document.getElementById(target === "p1" ? `${prefix}-p1-badge` : `${prefix}-p2-badge`);
    if (!selectEl) return;

    const catPlayers = this.getPlayersForCategorySorted(cat);
    const extras = extraPlayerIds || (this._matchModalExtraPlayers && this._matchModalExtraPlayers[prefix]) || [];
    const seenIds = new Set(catPlayers.map(p => p.id));
    const allPlayers = [...catPlayers];
    extras.forEach(pid => {
      if (pid && !seenIds.has(pid)) {
        const extraP = this.tournamentManager.getPlayer(pid);
        if (extraP) {
          seenIds.add(pid);
          allPlayers.push(extraP);
        }
      }
    });

    const q = (filterQuery || "").trim().toLowerCase();

    let filtered = allPlayers;
    if (q) {
      filtered = allPlayers.filter(p => {
        const full = (p.name || `${p.firstName || ''} ${p.lastName || ''}`).toLowerCase();
        const fn = (p.firstName || "").toLowerCase();
        const ln = (p.lastName || "").toLowerCase();
        const rk = (p.ranking || "").toLowerCase();
        return full.includes(q) || fn.includes(q) || ln.includes(q) || rk.includes(q);
      });
    }

    if (badgeEl) {
      badgeEl.textContent = q ? `${filtered.length} di ${allPlayers.length}` : "";
    }

    if (allPlayers.length === 0) {
      selectEl.innerHTML = `<option value="">Nessun atleta in ${cat}</option>`;
      return;
    }

    const currentVal = selectEl.value;
    const placeholder = target === "p1" ? "-- Seleziona Giocatore 1 --" : "-- Seleziona Giocatore 2 --";
    const opts = [`<option value="">${placeholder}</option>`];

    filtered.forEach(p => {
      const { firstName: fn, lastName: ln } = this.splitName(p);
      const displayName = ln ? `${ln.toUpperCase()} ${fn}` : p.name;
      const label = `${displayName} (${p.ranking || 'NC'})`;
      opts.push(`<option value="${p.id}">${label}</option>`);
    });

    selectEl.innerHTML = opts.join("");

    // Se il giocatore precedentemente selezionato è ancora nella lista filtrata, mantienilo
    if (currentVal && filtered.some(p => p.id === currentVal)) {
      selectEl.value = currentVal;
    } else if (q && filtered.length === 1) {
      // Se la ricerca individua esattamente 1 solo atleta, selezionalo automaticamente
      selectEl.value = filtered[0].id;
      this.onMatchParticipantSelected(prefix);
    }
  }

  filterMatchPlayer(prefix, target = "p1") {
    const inputEl = document.getElementById(target === "p1" ? `${prefix}-search-p1` : `${prefix}-search-p2`);
    const q = inputEl ? inputEl.value : "";
    this.updateMatchSearchClearBtn(prefix, target);
    this.populateMatchPlayerSelect(prefix, target, q);
  }

  clearMatchPlayerSearch(prefix, target = "p1") {
    const inputEl = document.getElementById(target === "p1" ? `${prefix}-search-p1` : `${prefix}-search-p2`);
    if (inputEl) inputEl.value = "";
    this.updateMatchSearchClearBtn(prefix, target);
    this.populateMatchPlayerSelect(prefix, target, "");
    if (inputEl) inputEl.focus();
  }

  updateMatchSearchClearBtn(prefix, target = "p1") {
    const inputEl = document.getElementById(target === "p1" ? `${prefix}-search-p1` : `${prefix}-search-p2`);
    const clearBtn = document.getElementById(target === "p1" ? `${prefix}-clear-p1` : `${prefix}-clear-p2`);
    if (!clearBtn) return;
    const hasVal = Boolean(inputEl && inputEl.value.trim().length > 0);
    clearBtn.classList.toggle("hidden", !hasVal);
  }

  populateCreateMatchSelect(target = "p1", filterQuery = "") {
    this.populateMatchPlayerSelect("create-match", target, filterQuery);
  }

  filterCreateMatchPlayer(target = "p1") {
    this.filterMatchPlayer("create-match", target);
  }

  clearCreateMatchSearch(target = "p1") {
    this.clearMatchPlayerSearch("create-match", target);
  }

  updateClearBtnVisibility(target = "p1") {
    this.updateMatchSearchClearBtn("create-match", target);
  }

  handleSaveCreateMatch() {
    if (!this.isAdmin) return;
    this.syncMatchDateTime("create-match");
    const catSelect = document.getElementById("create-match-category");
    const phaseSelect = document.getElementById("create-match-phase");
    const p1Select = document.getElementById("create-match-player1");
    const p2Select = document.getElementById("create-match-player2");
    const dtInput = document.getElementById("create-match-datetime");
    const courtSelect = document.getElementById("create-match-court");

    const category = catSelect?.value || "Pre Agonistica U12";
    const phase = phaseSelect?.value || "Girone Unico";
    const p1Id = p1Select?.value;
    const p2Id = p2Select?.value;
    const dateTime = dtInput?.value;
    const court = courtSelect?.value || "Campo 1 (Terra)";

    if (!p1Id || !p2Id) {
      this.showToast("Seleziona entrambi i giocatori.", "warning");
      return;
    }
    if (p1Id === p2Id) {
      this.showToast("Non puoi selezionare lo stesso giocatore per entrambi i lati!", "error");
      return;
    }
    if (!dateTime) {
      this.showToast("Inserisci data e ora dell'incontro.", "warning");
      return;
    }

    const newMatch = this.tournamentManager.createManualMatch(category, p1Id, p2Id, dateTime, court, phase);
    if (!newMatch) {
      this.showToast("Errore durante la creazione dell'incontro.", "error");
      return;
    }

    this.recordLastScheduledMatch({ dateTime, category, court });
    this.alignScheduleViewToMatch(dateTime);
    this.saveState();
    this.closeModal("modal-create-match");
    this.render();

    const p1 = this.tournamentManager.getPlayer(p1Id);
    const p2 = this.tournamentManager.getPlayer(p2Id);
    this.showToast(`Incontro creato: ${p1 ? p1.name : 'G1'} vs ${p2 ? p2.name : 'G2'} su ${court}!`, "success");
  }

  deleteMatch(type, groupKeyOrRound, matchId, category) {
    if (!this.isAdmin) return;
    const cat = category || (this.selectedCategory !== "all" ? this.selectedCategory : "Pre Agonistica U12");

    if (!confirm("Sei sicuro di voler eliminare definitivamente questo incontro?")) {
      return;
    }

    const success = this.tournamentManager.deleteMatch(type, groupKeyOrRound, matchId, cat);
    if (success) {
      this.saveState();
      this.render();
      this.showToast("Incontro eliminato con successo.", "info");
    } else {
      this.showToast("Impossibile eliminare l'incontro.", "error");
    }
  }

  handleClearUnscheduledMatches(category = null) {
    if (!this.isAdmin) return;
    const cat = category || this.selectedCategory;
    const catMsg = cat && cat !== "all" ? `nella categoria ${cat}` : "in tutte le categorie";

    if (!confirm(`Vuoi rimuovere tutti gli incontri non giocati e non ancora programmati (senza data e ora) ${catMsg}? Le partite fissate o completate NON verranno toccate.`)) {
      return;
    }

    const removed = this.tournamentManager.clearUnscheduledMatches(cat);
    this.saveState();
    this.render();
    this.showToast(`${removed} incontri non assegnati rimossi con successo.`, "success");
  }

  openAssignCourtModal(courtName, dateStr) {
    if (!this.isAdmin) return;
    const allMatches = this.getAllMatches();
    const unscheduled = allMatches.filter(x => !x.match.dateTime);
    const dStr = dateStr || new Date().toISOString().split('T')[0];

    const smartDefault = this.getNextMatchDefault(courtName, dStr);

    if (unscheduled.length === 0) {
      // Se non ci sono partite esistenti da assegnare, apri direttamente il modale di creazione per questo campo e data
      this.openCreateMatchModal(null, courtName, smartDefault.dateTime);
      return;
    }

    const selectEl = document.getElementById("quick-court-assign-match-select");
    if (!selectEl) return;

    selectEl.innerHTML = unscheduled.map(item => {
      const p1 = this.tournamentManager.getPlayer(item.match.player1Id);
      const p2 = this.tournamentManager.getPlayer(item.match.player2Id);
      const p1Name = p1 ? p1.name : "In attesa";
      const p2Name = p2 ? p2.name : "In attesa";
      return `<option value="${item.type}|${item.groupKey !== undefined ? item.groupKey : item.roundIndex}|${item.match.id}|${item.category}">[${item.category}] ${p1Name} vs ${p2Name} (${item.phase})</option>`;
    }).join('');

    document.getElementById("quick-court-assign-court-name").value = courtName;
    document.getElementById("quick-court-assign-court-display").textContent = courtName;
    this.setMatchDateTimeInputs("quick-court-assign", smartDefault.dateTime);

    this.openModal("modal-quick-court-assign");
  }

  handleSaveQuickCourtAssign() {
    if (!this.isAdmin) return;
    this.syncMatchDateTime("quick-court-assign");
    const selectEl = document.getElementById("quick-court-assign-match-select");
    const courtName = document.getElementById("quick-court-assign-court-name").value;
    const dateTime = document.getElementById("quick-court-assign-datetime").value;

    if (!selectEl || !selectEl.value || !dateTime || !courtName) {
      this.showToast("Compila tutti i campi obbligatori.", "warning");
      return;
    }

    const parts = selectEl.value.split('|');
    const type = parts[0];
    const groupKeyOrRound = parts[1];
    const matchId = parts[2];
    const category = parts[3];

    const updatePayload = {
      dateTime,
      court: courtName,
      status: "in_programma"
    };

    if (type === "group") {
      this.tournamentManager.ensureGroups(category);
      this.tournamentManager.updateGroupMatch(groupKeyOrRound, matchId, updatePayload, category);
    } else if (type === "bracket") {
      this.tournamentManager.ensureBrackets(category);
      this.tournamentManager.updateBracketMatch(matchId, updatePayload, category);
    }

    this.recordLastScheduledMatch({ dateTime, category: category || "Pre Agonistica", court: courtName });
    this.alignScheduleViewToMatch(dateTime);
    this.saveState();
    this.closeModal("modal-quick-court-assign");
    this.render();
    this.showToast(`Incontro assegnato a ${courtName} con successo!`, "success");
  }

  respondMatchSchedule(type, groupKeyOrRound, matchId, category, role, response) {
    // Metodo mantenuto per retrocompatibilità (non più utilizzato nei flussi UI)
  }

  // ==========================================
  // SEZIONE 4: TABELLONE FINALE PER CATEGORIA
  // ==========================================
  renderBracketView() {
    const container = document.getElementById("bracket-container");
    if (!container) return;

    this.tournamentManager.ensureCategories();
    const categories = TournamentManager.CATEGORIES; // ["Pre Agonistica U12", "Pre Agonistica", "SAT"]
    const currentCat = this.selectedCategory || "all";

    // Calcolo statistiche per ciascuna categoria
    const stats = {};
    categories.forEach(cat => {
      this.tournamentManager.ensureBrackets(cat);
      const players = this.tournamentManager.getPlayersByCategory(cat);
      const bracket = this.state.categoryBrackets?.[cat] || (cat === "Pre Agonistica U12" ? this.state.bracket : null);
      const isGenerated = !!(bracket && bracket.rounds && bracket.rounds.length > 0);
      stats[cat] = {
        playersCount: players.length,
        isGenerated,
        bracket
      };
    });

    let html = `
      <div class="space-y-6">
        <!-- Barra di Navigazione Rapida Categorie Tabellone -->
        <div class="bg-white p-3.5 sm:p-4 rounded-2xl border border-gray-200 shadow-sm flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div>
            <div class="flex items-center gap-2">
              <span class="w-2.5 h-2.5 rounded-full bg-yellow-400"></span>
              <span class="text-xs font-black uppercase tracking-wider text-blue-950">Tabelloni Finali • Divisione per Categoria</span>
            </div>
            <p class="text-xs text-gray-500 mt-0.5">
              Visualizza tutti i tabelloni del torneo o naviga tra le singole categorie.
            </p>
          </div>

          <div class="flex flex-wrap items-center gap-1.5">
            <button onclick="app.setCategory('all')" 
                    class="px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${currentCat === 'all' ? 'bg-blue-600 text-white shadow-sm ring-2 ring-blue-400/50' : 'bg-gray-100 hover:bg-gray-200 text-gray-700'}">
              <span>Tutti i Tabelloni</span>
            </button>
            ${categories.map(cat => {
              const isActive = currentCat === cat;
              const catStat = stats[cat];
              return `
                <button onclick="app.setCategory('${cat}')" 
                        class="px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${isActive ? 'bg-yellow-400 text-blue-950 shadow-sm ring-2 ring-yellow-400/50' : 'bg-gray-100 hover:bg-gray-200 text-gray-700'}">
                  <span>${cat}</span>
                  <span class="text-[10px] px-1.5 py-0.2 rounded-full font-bold ${isActive ? 'bg-blue-950 text-yellow-300' : 'bg-gray-200 text-gray-700'}">${catStat.playersCount}</span>
                  ${catStat.isGenerated 
                    ? `<span class="w-2 h-2 rounded-full bg-emerald-500 shadow-xs" title="Tabellone attivo"></span>` 
                    : `<span class="w-2 h-2 rounded-full bg-gray-300" title="Tabellone da comporre"></span>`}
                </button>
              `;
            }).join("")}
          </div>
        </div>
    `;

    if (currentCat === "all") {
      // Mostra tutte le 4 categorie divise ordinatamente
      categories.forEach(cat => {
        html += this.renderCategoryBracketBlock(cat, stats[cat]);
      });
    } else {
      // Mostra la singola categoria selezionata
      html += this.renderCategoryBracketBlock(currentCat, stats[currentCat]);
    }

    html += `</div>`;
    container.innerHTML = html;
  }

  renderCategoryBracketBlock(cat, stat) {
    const bracket = stat ? stat.bracket : (this.state.categoryBrackets?.[cat] || (cat === "Pre Agonistica U12" ? this.state.bracket : null));
    const categoryPlayers = this.tournamentManager.getPlayersByCategory(cat);
    const formatInfo = this.getCategoryFormatInfo(cat);
    const isGenerated = bracket && bracket.rounds && bracket.rounds.length > 0;

    let html = `
      <div class="space-y-4 bg-gray-50/60 p-4 sm:p-5 rounded-2xl border border-gray-200 shadow-xs">
        <!-- Banner Intestazione Categoria -->
        <div class="bg-gradient-to-r from-blue-950 via-blue-900 to-indigo-950 rounded-2xl p-4 sm:p-5 text-white shadow-md border border-blue-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-3 sm:gap-4">
          <div>
            <div class="flex items-center gap-2 mb-1 flex-wrap">
              <span class="w-2.5 h-2.5 rounded-full bg-yellow-400"></span>
              <span class="text-xs font-black uppercase tracking-wider text-yellow-300">Tabellone Finale • Categoria ${cat}</span>
            </div>
            <h2 class="text-xl sm:text-2xl font-extrabold tracking-tight">Tabellone Finale (${cat})</h2>
          </div>

          <div class="flex items-center gap-2 flex-wrap w-full md:w-auto">
            ${isGenerated ? `
              <button onclick="window.print()" title="Stampa Tabellone Finale per Bacheca Circolo" class="w-full sm:w-auto bg-white/15 hover:bg-white/25 text-white font-semibold text-xs px-3.5 py-2.5 rounded-xl border border-white/30 transition flex items-center justify-center gap-1.5 cursor-pointer shadow-sm">
                <svg class="w-4 h-4 text-yellow-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z"/>
                </svg>
                <span>Stampa (${cat})</span>
              </button>
            ` : ''}

            ${this.isAdmin ? `
              ${isGenerated ? `
                <button onclick="app.handleGenerateBracketFromGroups('${cat}')" class="w-full sm:w-auto bg-yellow-400 hover:bg-yellow-300 text-blue-950 font-black text-xs px-3.5 py-2.5 rounded-xl shadow transition cursor-pointer">
                  Rigenera Tabellone (${cat})
                </button>
                <button onclick="app.handleResetBracket('${cat}')" class="w-full sm:w-auto bg-rose-50 hover:bg-rose-100 text-rose-700 font-medium text-xs px-3 py-2.5 rounded-xl border border-rose-200 transition cursor-pointer">
                  Azzera (${cat})
                </button>
              ` : `
                ${categoryPlayers.length >= 2 ? `
                  <button onclick="app.handleGenerateBracketFromGroups('${cat}')" class="bg-yellow-400 hover:bg-yellow-300 text-blue-950 font-black text-xs px-4 py-2.5 rounded-xl shadow transition cursor-pointer">
                    + Genera Tabellone Finale (${cat})
                  </button>
                ` : `
                  <button onclick="app.switchTab('admin-accounts')" class="bg-white/20 hover:bg-white/30 text-white font-semibold text-xs px-3.5 py-2.5 rounded-xl border border-white/30 transition cursor-pointer">
                    Vai a Tutti gli Account per Gestire Giocatori
                  </button>
                `}
              `}
            ` : ''}
          </div>
        </div>
    `;

    // Se non ancora generato per questa categoria: mostra anteprima qualificati
    if (!isGenerated) {
      const groupStandings = this.tournamentManager.getGroupStandings("single", cat);

      html += `
        <div class="bg-white rounded-2xl border border-gray-200 p-6 shadow-sm space-y-5">
          <div class="text-center py-4">
            <div class="w-14 h-14 bg-blue-50 border border-blue-200 text-blue-700 rounded-2xl flex items-center justify-center mx-auto mb-3 shadow-xs">
              <svg class="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/>
              </svg>
            </div>
            <h3 class="text-lg font-extrabold text-gray-900 mb-1">Tabellone Finale a Fine Anno (${cat})</h3>
            <p class="text-xs sm:text-sm text-gray-600 max-w-lg mx-auto leading-relaxed">
              Il Tabellone Finale a eliminazione diretta verrà generato a <strong>fine anno</strong>: <strong>tutti gli atleti</strong> del Girone Unico di <strong>${cat}</strong> si qualificano alla fase a tabellone con accoppiamenti e teste di serie stabiliti dalla classifica finale.
            </p>
          </div>

          <!-- Anteprima Atleti Qualificati -->
          <div class="bg-slate-50 rounded-2xl p-4 sm:p-5 border border-slate-200 space-y-3">
            <div class="flex items-center justify-between flex-wrap gap-2">
              <div class="flex items-center gap-2">
                <span class="w-2.5 h-2.5 rounded-full bg-emerald-500"></span>
                <span class="text-xs font-bold text-gray-800 uppercase tracking-wider">Qualificati al Tabellone Finale (${cat} - Tutti gli Atleti)</span>
              </div>
              <span class="text-[11px] font-semibold text-gray-500 bg-white px-2.5 py-1 rounded-lg border border-gray-200 shadow-2xs">
                ${categoryPlayers.length} atleti iscritti nella categoria
              </span>
            </div>

            ${groupStandings.length === 0 ? `
              <p class="text-xs text-gray-400 italic text-center py-4">Nessun atleta o partita registrata nel girone unico.</p>
            ` : `
              <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                ${groupStandings.map((s, idx) => `
                  <div class="bg-white p-3 rounded-xl border border-gray-200 flex items-center justify-between shadow-2xs">
                    <div class="flex items-center gap-2.5 truncate">
                      <span class="w-6 h-6 rounded-lg bg-emerald-100 text-emerald-800 text-xs font-black flex items-center justify-center flex-shrink-0">
                        ${idx + 1}°
                      </span>
                      <div class="truncate">
                        <div class="text-xs font-bold text-gray-900 truncate">${this.formatAthleteName(s.player, 'lastUpperFirst')}</div>
                        <div class="text-[10px] text-gray-400 font-mono">${s.player.ranking || 'NC'} • G: ${s.played}</div>
                      </div>
                    </div>
                    <span class="text-xs font-black text-blue-950 bg-yellow-400 px-2 py-0.5 rounded shadow-2xs flex-shrink-0">
                      ${s.points} pt
                    </span>
                  </div>
                `).join('')}
              </div>
            `}
          </div>

          ${this.isAdmin && categoryPlayers.length >= 2 ? `
            <div class="text-center pt-2">
              <button onclick="app.handleGenerateBracketFromGroups('${cat}')" class="bg-yellow-400 hover:bg-yellow-300 text-blue-950 font-black text-xs px-5 py-2.5 rounded-xl shadow transition cursor-pointer">
                Genera Ora Tabellone Finale (${cat})
              </button>
            </div>
          ` : `
            <p class="text-xs text-gray-400 italic text-center">La composizione del tabellone a eliminazione diretta avverrà a conclusione delle partite del girone unico.</p>
          `}
        </div>
      </div>
      `;
      return html;
    }

    // Se generato: albero del tabellone
    html += `
      <div class="overflow-x-auto pb-4">
        <div class="bracket-tree flex gap-8 items-stretch min-w-max px-2 py-4">
    `;

    bracket.rounds.forEach((round, rIdx) => {
      const isFinal = rIdx === bracket.rounds.length - 1;
      html += `
        <div class="bracket-round flex flex-col justify-around min-w-[280px] max-w-[320px]">
          <div class="text-center mb-4">
            <span class="inline-block bg-slate-950 text-yellow-300 text-xs font-black uppercase tracking-wider px-3 py-1 rounded-md shadow-sm border border-slate-800">
              ${round.name}
            </span>
          </div>
          <div class="flex flex-col justify-around flex-grow gap-6">
      `;

      round.matches.forEach((match) => {
        const p1 = this.tournamentManager.getPlayer(match.player1Id);
        const p2 = this.tournamentManager.getPlayer(match.player2Id);
        const hasWinner = !!match.winnerId;
        const isP1Winner = hasWinner && match.winnerId === match.player1Id;
        const isP2Winner = hasWinner && match.winnerId === match.player2Id;

        html += `
          <div class="match-card bg-white border ${hasWinner ? 'border-blue-400 ring-1 ring-blue-200' : 'border-gray-200'} rounded-xl shadow-sm hover:shadow-md transition relative overflow-hidden ${this.isAdmin ? 'cursor-pointer' : ''}"
               onclick="${this.isAdmin ? `app.openMatchModal('${match.id}', '${cat}')` : ''}">
            
            ${isFinal && hasWinner ? `
              <div class="bg-gradient-to-r from-blue-950 via-blue-900 to-indigo-950 text-yellow-300 text-[11px] font-black px-2 py-1 text-center uppercase tracking-wider border-b border-blue-800">
                Campione del Torneo Momy (${cat})
              </div>
            ` : ""}

            <div class="p-3">
              <!-- Giocatore 1 -->
              <div class="flex items-center justify-between py-1.5 border-b border-gray-100 ${isP1Winner ? 'font-bold text-blue-950 bg-blue-50/80 -mx-3 px-3 rounded' : 'text-gray-700'}">
                <div class="flex items-center gap-1.5 truncate">
                  <span class="truncate text-sm font-semibold">${p1 ? p1.name : (match.player1Id ? match.player1Id : '<span class="text-gray-400 italic">In attesa</span>')}</span>
                  ${p1 && p1.ranking ? `<span class="text-[10px] font-mono bg-slate-100 text-slate-700 px-1.5 py-0.2 rounded border border-slate-200 font-semibold">${p1.ranking}</span>` : ""}
                </div>
                ${isP1Winner ? `<span class="text-blue-950 font-black text-xs bg-yellow-400 px-1.5 py-0.5 rounded shadow-sm">Vinto</span>` : ""}
              </div>

              <!-- Giocatore 2 -->
              <div class="flex items-center justify-between py-1.5 ${isP2Winner ? 'font-bold text-blue-950 bg-blue-50/80 -mx-3 px-3 rounded' : 'text-gray-700'}">
                <div class="flex items-center gap-1.5 truncate">
                  <span class="truncate text-sm font-semibold">${p2 ? p2.name : (match.player2Id ? match.player2Id : '<span class="text-gray-400 italic">In attesa</span>')}</span>
                  ${p2 && p2.ranking ? `<span class="text-[10px] font-mono bg-slate-100 text-slate-700 px-1.5 py-0.2 rounded border border-slate-200 font-semibold">${p2.ranking}</span>` : ""}
                </div>
                ${isP2Winner ? `<span class="text-blue-950 font-black text-xs bg-yellow-400 px-1.5 py-0.5 rounded shadow-sm">Vinto</span>` : ""}
              </div>

              <!-- Dettagli e Punteggio -->
              <div class="mt-2 pt-2 border-t border-gray-100 flex items-center justify-between text-xs">
                <div>
                  ${match.scores ? `
                    <span class="font-mono font-bold text-blue-900 bg-blue-100 px-2 py-0.5 rounded text-xs">
                      ${match.scores}
                    </span>
                  ` : `
                    <span class="text-gray-400 text-[11px]">${match.status === 'in_corso' ? 'In corso (Live)' : 'Da disputare'}</span>
                  `}
                </div>
                <div class="text-right text-[11px] text-gray-500">
                  ${match.dateTime ? this.formatShortDate(match.dateTime) : ''}
                  ${match.court ? `<span class="ml-1 font-medium text-gray-600">• ${match.court.split(' ')[0]} ${match.court.split(' ')[1] || ''}</span>` : ''}
                </div>
              </div>

              ${this.isAdmin ? `
                <div class="mt-2 text-center text-[11px] text-blue-700 font-bold bg-blue-50 py-1 rounded hover:bg-blue-100 border border-blue-200/50">
                  Inserisci Risultato & Orario
                </div>
              ` : ''}
            </div>
          </div>
        `;
      });

      html += `
          </div>
        </div>
      `;
    });

    html += `
        </div>
      </div>
    </div>
    `;

    return html;
  }

  handleGenerateBracket(category = null) {
    if (!this.isAdmin) return;
    const cat = category || (this.selectedCategory !== "all" ? this.selectedCategory : "Pre Agonistica U12");
    try {
      this.tournamentManager.generateBracketFromGroups(cat);
      this.saveState();
      this.renderBracketView();
      this.showToast(`Tabellone Finale (${cat}) generato con successo!`, "success");
    } catch (e) {
      alert(e.message);
    }
  }

  handleResetBracket(category = null) {
    if (!this.isAdmin) return;
    const cat = category || (this.selectedCategory !== "all" ? this.selectedCategory : "Pre Agonistica U12");
    if (confirm(`Sei sicuro di voler azzerare il tabellone finale della categoria ${cat}?`)) {
      this.tournamentManager.ensureCategories();
      if (this.state.categoryBrackets) {
        this.state.categoryBrackets[cat] = null;
      }
      if (cat === "Pre Agonistica U12") {
        this.state.bracket = null;
      }
      this.saveState();
      this.renderBracketView();
      this.showToast(`Tabellone finale (${cat}) azzerato`, "info");
    }
  }

  // Modale per aggiornare incontro da parte dell'Admin
  openMatchModal(matchId, category = null) {
    if (!this.isAdmin) return;
    this.tournamentManager.ensureCategories();
    let cat = category || (this.selectedCategory !== "all" ? this.selectedCategory : "Pre Agonistica U12");

    let targetMatch = null;
    const searchOrder = (category && this.state.categoryBrackets?.[category])
      ? [category, ...TournamentManager.CATEGORIES.filter(c => c !== category)]
      : TournamentManager.CATEGORIES;

    for (const cName of searchOrder) {
      this.tournamentManager.ensureBrackets(cName);
      const br = this.state.categoryBrackets?.[cName];
      if (br && br.rounds) {
        for (const r of br.rounds) {
          const found = r.matches?.find(m => m.id === matchId);
          if (found) {
            targetMatch = found;
            cat = cName;
            break;
          }
        }
      }
      if (targetMatch) break;
    }

    if (!targetMatch) return;
    this.currentEditingMatchId = matchId;
    this.currentEditingMatchCategory = cat;

    const p1 = this.tournamentManager.getPlayer(targetMatch.player1Id);
    const p2 = this.tournamentManager.getPlayer(targetMatch.player2Id);

    const modalTitle = document.querySelector("#modal-match-score h3");
    if (modalTitle) {
      modalTitle.textContent = `Aggiorna Incontro Tabellone (${cat})`;
    }

    document.getElementById("score-p1-name").textContent = p1 ? p1.name : "In attesa";
    document.getElementById("score-p2-name").textContent = p2 ? p2.name : "In attesa";

    const winnerSelect = document.getElementById("score-winner-select");
    winnerSelect.innerHTML = `
      <option value="">-- Seleziona Vincitore --</option>
      ${p1 ? `<option value="${p1.id}" ${targetMatch.winnerId === p1.id ? 'selected' : ''}>${p1.name}</option>` : ''}
      ${p2 ? `<option value="${p2.id}" ${targetMatch.winnerId === p2.id ? 'selected' : ''}>${p2.name}</option>` : ''}
    `;

    document.getElementById("score-input").value = targetMatch.scores || "";
    document.getElementById("score-court-select").value = targetMatch.court || "Campo 1 (Terra)";
    document.getElementById("score-datetime-input").value = targetMatch.dateTime || "";
    document.getElementById("score-status-select").value = targetMatch.status || "in_programma";

    this.openModal("modal-match-score");
  }

  handleSaveMatchScore() {
    if (!this.isAdmin || !this.currentEditingMatchId) return;

    const winnerId = document.getElementById("score-winner-select").value || null;
    const scores = document.getElementById("score-input").value.trim();
    const court = document.getElementById("score-court-select").value;
    const dateTime = document.getElementById("score-datetime-input").value;
    const status = document.getElementById("score-status-select").value;
    const cat = this.currentEditingMatchCategory || (this.selectedCategory !== "all" ? this.selectedCategory : "Pre Agonistica U12");

    const res = this.tournamentManager.updateBracketMatch(this.currentEditingMatchId, {
      winnerId, scores, court, dateTime, status
    }, cat);

    if (res && res.isChampionDecided) {
      if (typeof confetti === 'function') {
        confetti({ particleCount: 100, spread: 70, origin: { y: 0.6 } });
      }
      this.showToast(`Torneo Momy (${res.category || cat}) completato! Vincitore: ${res.winner ? res.winner.name : 'Campione'}`, "success", 6000);
    } else {
      this.showToast("Risultato dell'incontro salvato!", "success");
    }

    this.saveState();
    this.closeModal("modal-match-score");
    this.renderBracketView();
  }

  setQuickScore(score) {
    document.getElementById("score-input").value = score;
  }

  // ==========================================
  // SEZIONE 5: REGOLAMENTO
  // ==========================================
  renderRulesView() {
    const container = document.getElementById("rules-container");
    if (!container) return;

    container.innerHTML = `
      <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div class="lg:col-span-2 bg-white rounded-2xl border border-gray-200 p-6 sm:p-7 shadow-sm space-y-6">
          <div class="border-b pb-3">
            <div class="text-xs font-bold uppercase tracking-wider text-blue-800">Regolamento Ufficiale</div>
            <h2 class="text-xl font-extrabold text-gray-900 mt-0.5">
              Torneo Momy 26/27
            </h2>
            <p class="text-xs text-gray-500 mt-1">
              Categorie Ufficiali: <strong>Pre Agonistica U12</strong>, <strong>Pre Agonistica</strong>, <strong>SAT</strong>
            </p>
          </div>

          <!-- SEZIONE CATEGORIE PRE AGONISTICA -->
          <div class="border-2 border-purple-300 bg-purple-50/70 p-5 rounded-2xl space-y-3">
            <div>
              <h3 class="font-extrabold text-purple-950 text-base flex items-center gap-2">
                <span class="w-3 h-3 rounded-full bg-purple-600"></span>
                <span>Pre Agonistica (Pre Agonistica U12 & Pre Agonistica)</span>
              </h3>
              <div class="text-xs font-extrabold text-purple-800 mt-1 flex items-center gap-1.5 flex-wrap">
                <span class="bg-purple-200 text-purple-900 px-2.5 py-0.5 rounded-lg border border-purple-300 inline-block">1 ora e mezza (90 min) • La partita finisce dopo 1h 30m</span>
                <span class="bg-amber-100 text-amber-900 px-2 py-0.5 rounded-lg border border-amber-300 inline-block font-bold">Killer Point sul 40 pari</span>
              </div>
            </div>
            <div class="text-xs text-purple-950 leading-relaxed space-y-2">
              <p>
                <strong>Durata e Formula:</strong> Le partite si giocano con la formula del <strong>Long-Set ai 9 game</strong> (vince chi per primo raggiunge 9 game). <strong>Dopo un'ora e mezza (90 minuti) la partita finisce tassativamente</strong>.
              </p>
              <div class="bg-white/95 p-3.5 rounded-xl border border-purple-200 space-y-2 shadow-xs">
                <div class="font-bold text-purple-900 flex items-center gap-1.5">
                  <span>Limite di Tempo, Killer Point e Parità (Pre Agonistica):</span>
                </div>
                <ul class="list-disc list-inside space-y-1.5 text-purple-950 pl-1">
                  <li><strong>Killer Point sul 40 pari nel game:</strong> in ciascun game, se il punteggio arriva sul <strong>40-40</strong>, non si giocano i vantaggi: si disputa il <strong>killer point (punto secco)</strong> e chi lo vince conquista il game.</li>
                  <li><strong>Fine partita dopo 1 ora e mezza:</strong> trascorsa 1 ora e mezza di gioco la partita termina immediatamente. Se non si è arrivati a 9 game, <strong>vince chi si trova in vantaggio nel computo dei game</strong>.</li>
                  <li><strong>Fase a Gironi:</strong> se dopo 1 ora e mezza il punteggio è in parità (es. 6-6, 7-7), la partita termina con il <strong>pareggio</strong> (1 punto ciascuno in classifica).</li>
                  <li><strong>Fase Finale (Tabellone):</strong> se allo scadere del tempo il punteggio è in parità, si gioca un <strong>tie-break di spareggio</strong> per decretare il vincitore che accede al turno successivo.</li>
                </ul>
              </div>
            </div>
          </div>

          <!-- SEZIONE CATEGORIE SAT -->
          <div class="border-2 border-sky-300 bg-sky-50/70 p-5 rounded-2xl space-y-3">
            <div>
              <h3 class="font-extrabold text-sky-950 text-base flex items-center gap-2">
                <span class="w-3 h-3 rounded-full bg-sky-600"></span>
                <span>SAT</span>
              </h3>
              <div class="text-xs font-extrabold text-sky-800 mt-1 flex items-center gap-1.5 flex-wrap">
                <span class="bg-sky-200 text-sky-900 px-2.5 py-0.5 rounded-lg border border-sky-300 inline-block">1 ora • La partita finisce dopo 1 ora (suono campana)</span>
                <span class="bg-amber-100 text-amber-900 px-2 py-0.5 rounded-lg border border-amber-300 inline-block font-bold">Killer Point sul 40 pari</span>
              </div>
            </div>
            <div class="text-xs text-sky-950 leading-relaxed space-y-2">
              <p>
                <strong>Durata e Formula:</strong> Si disputa un <strong>set unico continuo fino al compimento dell'ora</strong>. <strong>Dopo un'ora (60 minuti) la partita finisce tassativamente al suono della campana</strong>: al termine dell'ora, chi è avanti nel conteggio dei game vince l'incontro.
              </p>
              <div class="bg-white/95 p-3.5 rounded-xl border border-sky-200 space-y-2 shadow-xs">
                <div class="font-bold text-sky-900 flex items-center gap-1.5">
                  <span>Limite di Tempo, Killer Point e Parità (SAT):</span>
                </div>
                <ul class="list-disc list-inside space-y-1.5 text-sky-950 pl-1">
                  <li><strong>Killer Point sul 40 pari nel game:</strong> su ogni <strong>40-40</strong> si gioca il <strong>killer point (punto secco)</strong>: non ci sono vantaggi, il punto successivo aggiudica direttamente il game.</li>
                  <li><strong>Fine partita dopo 1 ora:</strong> trascorsa esattamente 1 ora (al suono della campana) la partita si conclude. Chi ha totalizzato più game vince l'incontro.</li>
                  <li><strong>Fase a Gironi (Girone Unico):</strong> se allo scadere dell'ora il punteggio è in parità (es. 4-4, 5-5), <strong>la partita termina con il pareggio</strong>. A ciascun atleta viene assegnato <strong>1 punto</strong> in classifica (Vittoria: 3 punti, Pareggio: 1 punto, Sconfitta: 0 punti).</li>
                  <li><strong>Fase Finale a Eliminazione Diretta (Tabellone):</strong> nel tabellone finale non sono ammessi pareggi; se al suono della campana si è in parità, si disputa subito un <strong>rapido tie-break ai 5 punti</strong> per decretare il vincitore che passa al turno successivo.</li>
                </ul>
              </div>
            </div>
          </div>

          <!-- Girone Unico e Qualificazione di TUTTI al Tabellone Finale -->
          <div class="bg-slate-50 border border-slate-200 p-4 sm:p-5 rounded-2xl">
            <h4 class="font-bold text-gray-900 text-xs sm:text-sm mb-1.5 flex items-center gap-2">
              <span class="w-2 h-2 rounded-full bg-indigo-600"></span>
              <span>Fase a Girone Unico & Qualificazione al Tabellone Finale (Tutti Qualificati)</span>
            </h4>
            <p class="text-xs text-gray-700 leading-relaxed">
              In ciascuna categoria (<strong>Pre Agonistica U12</strong>, <strong>Pre Agonistica</strong>, <strong>SAT</strong>) tutti i partecipanti disputano un <strong>Girone Unico all'italiana</strong>. Al completamento di ciascun incontro, il punteggio e la classifica si aggiornano da soli in tempo reale. <strong>A fine anno sono qualificati alla fase a tabellone finale tutti gli atleti</strong>: la classifica finale del girone stabilirà la composizione del tabellone a eliminazione diretta e le teste di serie (le prime posizioni beneficeranno di eventuali passaggi diretti del turno / BYE).
            </p>
          </div>

          <!-- Criteri Classifica Gironi -->
          <div class="bg-slate-50 border border-slate-200 p-4 sm:p-5 rounded-2xl">
            <h4 class="font-bold text-gray-900 text-xs sm:text-sm mb-1.5 flex items-center gap-2">
              <span class="w-2 h-2 rounded-full bg-yellow-500"></span>
              <span>Criteri di Classifica nei Gironi</span>
            </h4>
            <p class="text-xs text-gray-700 leading-relaxed mb-2">
              L'ordine di posizionamento nella classifica dei gironi è stabilito applicando i seguenti criteri:
            </p>
            <ol class="list-decimal list-inside text-xs text-gray-700 space-y-1 pl-1">
              <li><strong>Punti</strong> (Vittoria: 3 pt • Pareggio: 1 pt • Sconfitta: 0 pt)</li>
              <li><strong>Scontro diretto</strong> (se esattamente due atleti sono a pari punti)</li>
              <li><strong>Differenza game</strong> (vinti meno persi)</li>
              <li><strong>Numero di game vinti</strong></li>
              <li><strong>Classifica FITP</strong></li>
            </ol>
          </div>

          <!-- Ruolo Esclusivo Amministratore -->
          <div class="bg-blue-50/60 border border-blue-200 p-4 rounded-2xl">
            <h4 class="font-bold text-blue-950 text-xs sm:text-sm mb-1 flex items-center gap-2">
              <span class="w-2 h-2 rounded-full bg-blue-600"></span>
              <span>Amministrazione Ufficiale & Gestione Esclusiva</span>
            </h4>
            <p class="text-xs text-blue-900 leading-relaxed">
              La gestione degli atleti (inserimento, modifica dati anagrafici ed eliminazione), la composizione e modifica dei gironi, la programmazione del calendario gare (data, orario e campo) e la compilazione del tabellone finale sono riservate in via esclusiva alla Direzione del Torneo.
            </p>
          </div>
        </div>

        <div class="space-y-6">
          <div class="bg-white rounded-2xl border border-gray-200 p-6 shadow-sm">
            <h3 class="text-base font-bold text-gray-900 mb-3">Informazioni Torneo</h3>
            <div class="text-xs text-gray-600 space-y-2.5">
              <div><strong>Manifestazione:</strong> Torneo Momy 26/27</div>
              <div><strong>Direzione Torneo:</strong> Amministrazione Ufficiale Momy Sport Village</div>
              <div><strong>Categorie:</strong> Pre Agonistica U12, Pre Agonistica, SAT</div>
              <div><strong>Gironi:</strong> Girone Unico per ogni Categoria</div>
              <div><strong>Regola Game:</strong> Killer point sul 40 pari</div>
              <div><strong>Fase Finale:</strong> Tutti qualificati al Tabellone Finale (a fine anno)</div>
              <div><strong>Formula Pre Agonistica:</strong> 1h 30m (dopo 1h 30m finisce) • Long-Set ai 9</div>
              <div><strong>Formula SAT:</strong> 1 ora (dopo 1 ora finisce) • Suono campana</div>
              <div><strong>Campi da Gioco:</strong> Campi 0-2 (Terra), 3-4 (Greenset), 5-7 (Terra) — 8 Campi totali</div>
            </div>
          </div>

          <div class="bg-gradient-to-br from-slate-950 via-blue-900 to-indigo-950 rounded-2xl p-6 text-white shadow">
            <h3 class="font-bold text-base mb-2 text-yellow-300">
              ${this.isAdmin ? "Gestione Torneo Admin" : "Calendario Torneo Momy"}
            </h3>
            <p class="text-xs text-blue-100 mb-4 leading-relaxed">
              ${this.isAdmin
                ? "Puoi inserire o modificare i partecipanti, aggiornare gli orari delle partite e validare i risultati."
                : "La gestione dei partecipanti, dei gironi e del calendario è curata dalla Direzione del Torneo."}
            </p>
            ${this.isAdmin ? `
              <button onclick="app.switchTab('admin-accounts'); app.openAdminAccountModal(null, false);" class="w-full bg-yellow-400 hover:bg-yellow-300 text-blue-950 font-black text-xs py-2.5 px-4 rounded-xl shadow transition">
                + Gestione Account (Admin)
              </button>
            ` : `
              <button onclick="app.switchTab('schedule');" class="w-full bg-yellow-400 hover:bg-yellow-300 text-blue-950 font-black text-xs py-2.5 px-4 rounded-xl shadow transition">
                Visualizza Calendario Partite
              </button>
            `}
          </div>
        </div>
      </div>
    `;
  }

  // ==========================================
  // SEZIONE 6: IL MIO ACCOUNT (PAGINA COMPLETA)
  // ==========================================
  renderAccountView() {
    const container = document.getElementById("account-container");
    if (!container) return;

    if (!this.user || this.user.email === "ospite@torneo.it") {
      container.innerHTML = `
        <div class="max-w-md mx-auto bg-white rounded-2xl border border-gray-200 shadow-sm p-6 sm:p-8 my-6 text-center">
          <div class="h-16 flex items-center justify-center mx-auto mb-3">
            <img src="assets/logo.jpg" alt="Momy Sport Village" class="h-full w-auto object-contain">
          </div>
          <h2 class="text-xl font-bold text-gray-900 mb-1">Area Riservata Account</h2>
          <p class="text-xs sm:text-sm text-gray-500 mb-6">
            Accedi con la tua email e password, oppure crea un nuovo account per gestire il tuo profilo e partecipare al torneo.
          </p>

          <div class="flex flex-col gap-3">
            <button onclick="app.openLoginModal('login')" class="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm py-3 px-4 rounded-xl shadow transition flex items-center justify-center gap-2 cursor-pointer">
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 16l-4-4m0 0l4-4m-4 4h14m-5 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h7a3 3 0 013 3v1"/></svg>
              <span>Accedi al tuo Account</span>
            </button>
            <button onclick="app.openLoginModal('register')" class="w-full bg-yellow-400 hover:bg-yellow-300 text-blue-950 font-black text-sm py-3 px-4 rounded-xl shadow transition flex items-center justify-center gap-2 cursor-pointer">
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z"/></svg>
              <span>Crea Nuovo Account</span>
            </button>
          </div>

          <div class="mt-6 pt-4 border-t border-gray-100 flex items-center justify-between text-xs text-gray-500">
            <span class="flex items-center gap-1.5"><span class="w-2 h-2 rounded-full bg-emerald-500 inline-block shadow-sm"></span>v${APP_VERSION}</span>
            <button type="button" onclick="app.checkForAppUpdates(false)" class="text-blue-600 hover:text-blue-800 font-semibold cursor-pointer flex items-center gap-1">
              <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"/></svg>
              Verifica aggiornamenti
            </button>
          </div>
        </div>
      `;
      return;
    }

    const u = this.user;
    const accounts = this.loadAccounts();
    const accountsCount = Object.keys(accounts).length;
    const linkedPlayer = this.getPlayerForAccount(u);
    const curCat = (linkedPlayer && linkedPlayer.category && TournamentManager.CATEGORIES.includes(linkedPlayer.category))
      ? linkedPlayer.category
      : this.tournamentManager.getPlayerCategory(u);
    const catLabels = {
      "Pre Agonistica U12": "Pre Agonistica U12",
      "Pre Agonistica": "Pre Agonistica",
      "SAT": "SAT",
      "Da Assegnare": "In attesa di assegnazione dai maestri"
    };
    const curCategoryLabel = catLabels[curCat] || (curCat === "Da Assegnare" ? "In attesa di assegnazione dai maestri" : curCat) || "Da Assegnare";

    container.innerHTML = `
      <div class="space-y-6 max-w-4xl mx-auto">

        <!-- Banner Scheda Profilo Utente -->
        <div class="bg-gradient-to-r from-blue-950 via-blue-900 to-indigo-950 rounded-2xl p-6 sm:p-7 text-white shadow-md border border-blue-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div class="flex items-center gap-4">
            <!-- Avatar grande -->
            <div id="account-page-avatar-preview" class="w-20 h-20 rounded-2xl bg-blue-900 text-yellow-300 border-2 border-yellow-400 shadow-md flex items-center justify-center font-black text-2xl overflow-hidden flex-shrink-0">
              <!-- Riempito via JS -->
            </div>
            <div>
              <div class="flex flex-wrap items-center gap-2 mb-1">
                <h2 class="text-xl sm:text-2xl font-extrabold tracking-tight">${this.escapeHtml(u.name || `${u.firstName || ''} ${u.lastName || ''}`.trim() || 'Utente')}</h2>
                ${this.isAdmin ? `
                  <span class="bg-yellow-400 text-blue-950 font-black text-xs uppercase px-2.5 py-0.5 rounded shadow-sm">
                    Amministratore
                  </span>
                ` : linkedPlayer ? `
                  <span class="bg-emerald-500 text-white font-bold text-xs px-2.5 py-0.5 rounded shadow-sm">
                    Atleta nel Torneo
                  </span>
                ` : `
                  <span class="bg-blue-500/80 text-white font-medium text-xs px-2.5 py-0.5 rounded shadow-sm">
                    Account Registrato
                  </span>
                `}
              </div>
              <p class="text-xs sm:text-sm text-blue-200 font-mono flex items-center gap-1.5">
                <svg class="w-3.5 h-3.5 text-blue-300" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"/></svg>
                <span>${this.escapeHtml(u.email)}</span>
              </p>
              <div class="flex items-center gap-3 mt-2 text-xs text-yellow-300/90 font-medium flex-wrap">
                <span>Classifica: <strong>${u.ranking || 'NC'}</strong></span>
                <span>•</span>
                <span>Nascita: <strong>${this.formatDate(u.birthDate)}</strong></span>
                <span>•</span>
                <span>Categoria: <strong>${curCat}</strong></span>
              </div>
            </div>
          </div>

          <!-- Azioni Rapide Banner -->
          <div class="flex flex-wrap items-center gap-2 w-full md:w-auto">
            <button onclick="app.logout()" class="w-full sm:w-auto bg-white/10 hover:bg-rose-600/80 text-white font-semibold text-xs px-3.5 py-2.5 rounded-xl border border-white/20 transition flex items-center justify-center gap-1.5 cursor-pointer shadow-sm">
              <svg class="w-4 h-4 text-rose-300" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"/></svg>
              <span>Esci dall'Account</span>
            </button>
          </div>
        </div>

        <!-- Se Admin: Scheda Backup & Sincronizzazione Dati -->
        ${this.isAdmin ? `
          <div class="bg-blue-50 border border-blue-200 rounded-2xl p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-sm">
            <div>
              <h3 class="text-sm font-bold text-blue-950 flex items-center gap-2">
                <svg class="w-4 h-4 text-blue-700" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"/></svg>
                <span>Sincronizzazione Dati tra Dispositivi (Telefono ↔ Computer)</span>
              </h3>
              <p class="text-xs text-blue-800 mt-0.5">Esporta tutti gli account e i dati del torneo per archiviarli o sincronizzarli tra cellulare e PC.</p>
            </div>
            <div class="flex items-center gap-2 w-full sm:w-auto">
              <button onclick="app.exportBackupData()" class="flex-1 sm:flex-none bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold px-3.5 py-2 rounded-xl shadow-sm transition flex items-center justify-center gap-1.5 cursor-pointer">
                <span>Esporta Backup</span>
              </button>
              <label class="flex-1 sm:flex-none bg-white hover:bg-gray-100 text-blue-900 border border-blue-300 text-xs font-bold px-3.5 py-2 rounded-xl shadow-sm transition flex items-center justify-center gap-1.5 cursor-pointer">
                <span>Importa Backup</span>
                <input type="file" accept=".json,application/json" class="hidden" onchange="app.importBackupData(event)">
              </label>
            </div>
          </div>
        ` : ''}

        <!-- FORM MODIFICA PROFILO -->
        <div class="bg-white rounded-2xl border border-gray-200 shadow-sm p-6 sm:p-8">
          <h3 class="text-base sm:text-lg font-bold text-gray-900 mb-5 pb-3 border-b border-gray-100 flex items-center gap-2">
            <svg class="w-5 h-5 text-blue-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg>
            <span>Dati Personali e Personalizzazione Profilo</span>
          </h3>

          <form id="account-page-form" class="space-y-6" onsubmit="event.preventDefault(); app.handleSaveAccountProfilePage();">
            
            <!-- Foto Profilo / Avatar -->
            <div class="bg-slate-50 border border-slate-200 rounded-2xl p-5">
              <label class="block text-xs font-bold text-gray-800 uppercase tracking-wider mb-3">Foto Profilo / Avatar</label>
              <div class="flex flex-col sm:flex-row items-center gap-5">
                <div id="account-page-form-avatar-preview" class="w-20 h-20 rounded-2xl bg-blue-900 text-yellow-300 border-2 border-yellow-400 shadow-md flex items-center justify-center font-black text-2xl overflow-hidden flex-shrink-0">
                  <!-- Popolato via JS -->
                </div>

                <div class="flex-grow space-y-3 text-center sm:text-left">
                  <div class="flex flex-wrap gap-2 justify-center sm:justify-start">
                    <label class="cursor-pointer bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold px-3.5 py-2 rounded-xl shadow-sm transition inline-flex items-center gap-1.5">
                      <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>
                      <span>Carica Nuova Foto</span>
                      <input type="file" id="account-page-photo-file" accept="image/*" class="hidden" onchange="app.handlePhotoUpload(event)">
                    </label>

                    <button type="button" onclick="app.removeAccountPhoto()" class="bg-white hover:bg-gray-100 text-rose-700 text-xs font-semibold px-3.5 py-2 rounded-xl border border-gray-200 transition cursor-pointer">
                      Rimuovi Foto
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <!-- Dati Anagrafici -->
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label class="block text-xs font-bold text-gray-700 mb-1">Nome *</label>
                <input type="text" id="account-page-firstname-input" value="${this.escapeHtml(u.firstName || '')}" class="w-full text-xs sm:text-sm px-3.5 py-2.5 border rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none" required>
              </div>
              <div>
                <label class="block text-xs font-bold text-gray-700 mb-1">Cognome *</label>
                <input type="text" id="account-page-lastname-input" value="${this.escapeHtml(u.lastName || '')}" class="w-full text-xs sm:text-sm px-3.5 py-2.5 border rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none" required>
              </div>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label class="block text-xs font-bold text-gray-700 mb-1">Data di Nascita *</label>
                <input type="date" id="account-page-birthdate-input" value="${u.birthDate || ''}" class="w-full text-xs sm:text-sm px-3.5 py-2.5 border rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none bg-white" required>
              </div>
              <div>
                <label class="block text-xs font-bold text-gray-700 mb-1">Classifica FITP *</label>
                <select id="account-page-ranking-input" class="w-full text-xs sm:text-sm px-3.5 py-2.5 border rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none bg-white font-medium" required>
                  ${["NC", "4.6", "4.5", "4.4", "4.3", "4.2", "4.1", "3.5", "3.4", "3.3", "3.2", "3.1", "2.8", "2.7", "2.6", "2.5", "2.4", "2.3", "2.2", "2.1", "1"].map(rk => `
                    <option value="${rk}" ${u.ranking === rk ? 'selected' : ''}>${rk}</option>
                  `).join('')}
                </select>
              </div>
              <div>
                <label class="block text-xs font-bold text-gray-700 mb-1">Categoria di Gioco *</label>
                ${this.isAdmin ? `
                  <select id="account-page-category-select" class="w-full text-xs sm:text-sm px-3.5 py-2.5 border rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none bg-white font-medium" required>
                    <option value="Da Assegnare" ${curCat === 'Da Assegnare' ? 'selected' : ''}>In attesa di assegnazione (Da Assegnare)</option>
                    <option value="Pre Agonistica U12" ${curCat === 'Pre Agonistica U12' ? 'selected' : ''}>Pre Agonistica U12</option>
                    <option value="Pre Agonistica" ${curCat === 'Pre Agonistica' ? 'selected' : ''}>Pre Agonistica</option>
                    <option value="SAT" ${curCat === 'SAT' ? 'selected' : ''}>SAT</option>
                  </select>
                  <p class="text-[10px] text-blue-700 mt-1 font-semibold">Modalità Amministratore: puoi assegnare o modificare la categoria di gara.</p>
                ` : `
                  <input type="text" value="${curCategoryLabel}" readonly disabled class="w-full text-xs sm:text-sm px-3.5 py-2.5 border rounded-xl bg-gray-100 text-gray-800 font-bold cursor-not-allowed">
                  <input type="hidden" id="account-page-category-select" value="${curCat}">
                  <p class="text-[10px] text-gray-500 mt-1">La categoria viene assegnata dai maestri e amministratori del torneo.</p>
                `}
              </div>
            </div>

            <!-- Email (Unica e non modificabile) -->
            <div>
              <label class="block text-xs font-bold text-gray-700 mb-1">Indirizzo Email (Identificativo Unico)</label>
              <input type="email" value="${this.escapeHtml(u.email)}" readonly class="w-full text-xs sm:text-sm px-3.5 py-2.5 border rounded-xl bg-gray-50 text-gray-600 cursor-not-allowed font-mono">
              <p class="text-[11px] text-gray-400 mt-1">L'email non può essere modificata direttamente per garantire l'integrità delle credenziali di accesso.</p>
            </div>

            <!-- Modifica Password -->
            <div class="bg-blue-50/50 border border-blue-200/80 rounded-2xl p-4 sm:p-5 space-y-3">
              <div class="flex items-center justify-between">
                <span class="text-xs font-bold text-blue-950">Modifica Password di Accesso (Opzionale)</span>
                <span class="text-[11px] text-gray-500">Lascia vuoto se non vuoi modificarla</span>
              </div>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label class="block text-[11px] font-semibold text-gray-700 mb-1">Nuova Password</label>
                  <div class="relative">
                    <input type="password" id="account-page-newpassword-input" autocomplete="new-password" placeholder="Minimo 4 caratteri" minlength="4" class="w-full text-xs sm:text-sm pl-3 pr-9 py-2 border rounded-xl focus:ring-2 focus:ring-blue-500 bg-white">
                    <button type="button" onclick="app.togglePasswordVisibility('account-page-newpassword-input', this)" class="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 p-1 transition" title="Mostra/Nascondi password">
                      <svg class="w-3.5 h-3.5 eye-icon-show" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"/></svg>
                      <svg class="w-3.5 h-3.5 eye-icon-hide hidden text-blue-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l18 18"/></svg>
                    </button>
                  </div>
                </div>
                <div>
                  <label class="block text-[11px] font-semibold text-gray-700 mb-1">Conferma Nuova Password</label>
                  <div class="relative">
                    <input type="password" id="account-page-confirmpassword-input" autocomplete="new-password" placeholder="Ripeti nuova password" minlength="4" class="w-full text-xs sm:text-sm pl-3 pr-9 py-2 border rounded-xl focus:ring-2 focus:ring-blue-500 bg-white">
                    <button type="button" onclick="app.togglePasswordVisibility('account-page-confirmpassword-input', this)" class="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 p-1 transition" title="Mostra/Nascondi password">
                      <svg class="w-3.5 h-3.5 eye-icon-show" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"/></svg>
                      <svg class="w-3.5 h-3.5 eye-icon-hide hidden text-blue-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l18 18"/></svg>
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <!-- Pulsanti Azione Form -->
            <div class="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t border-gray-100">
              <button type="button" onclick="app.logout()" class="w-full sm:w-auto text-xs font-semibold text-rose-600 hover:text-rose-800 bg-rose-50 hover:bg-rose-100 px-4 py-2.5 rounded-xl border border-rose-200 transition text-center cursor-pointer">
                Disconnetti Account (Esci)
              </button>
              <div class="flex items-center gap-3 w-full sm:w-auto">
                <button type="submit" class="w-full sm:w-auto bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs sm:text-sm px-6 py-2.5 rounded-xl shadow-md transition cursor-pointer">
                  Salva Modifiche Profilo
                </button>
              </div>
            </div>

            <!-- Info Versione & Aggiornamenti -->
            <div class="mt-6 pt-4 border-t border-gray-100 flex flex-col sm:flex-row items-center justify-between text-xs text-gray-500 gap-2.5">
              <div class="flex items-center gap-2">
                <span class="w-2 h-2 rounded-full bg-emerald-500 inline-block shadow-sm"></span>
                <span>Versione App: <strong class="text-gray-800 font-bold">v${APP_VERSION}</strong></span>
              </div>
              <button type="button" onclick="app.checkForAppUpdates(false)" class="w-full sm:w-auto text-blue-700 hover:text-blue-900 font-semibold text-xs flex items-center justify-center gap-1.5 bg-blue-50 hover:bg-blue-100 px-3 py-1.5 rounded-xl transition border border-blue-200 cursor-pointer shadow-sm">
                <svg class="w-3.5 h-3.5 text-blue-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"/></svg>
                Verifica aggiornamenti
              </button>
            </div>

          </form>
        </div>

      </div>
    `;

    this.renderAccountAvatarPreview();
    const bdInput = document.getElementById("account-page-birthdate-input");
    const catSelect = document.getElementById("account-page-category-select");
    if (bdInput && catSelect) {
      bdInput.addEventListener("change", (e) => {
        const cat = this.tournamentManager.getPlayerCategory({ birthDate: e.target.value });
        catSelect.value = cat;
      });
    }
  }

  // ==========================================
  // UTILITY GENERALI
  // ==========================================
  openModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) {
      modal.classList.remove("hidden");
      modal.classList.add("flex");
      document.body.classList.add("modal-open");
      document.documentElement.classList.add("modal-open");
    }
  }

  closeModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) {
      modal.classList.add("hidden");
      modal.classList.remove("flex");
    }
    const openModals = document.querySelectorAll(".modal-backdrop:not(.hidden)");
    if (!openModals || openModals.length === 0) {
      document.body.classList.remove("modal-open");
      document.documentElement.classList.remove("modal-open");
    }
  }

  showToast(message, type = "info", duration = 3200) {
    const toast = document.getElementById("toast-notification");
    if (!toast) return;

    const colors = {
      success: "bg-blue-950 text-yellow-300 border-blue-800 font-bold",
      error: "bg-rose-900 text-white border-rose-700",
      info: "bg-slate-900 text-white border-slate-700"
    };

    toast.className = `fixed bottom-5 right-5 z-50 px-4 py-3 rounded-xl border shadow-xl transition-all duration-300 text-xs sm:text-sm font-medium flex items-center gap-2 ${colors[type] || colors.info}`;
    toast.textContent = message;
    toast.classList.remove("hidden");

    setTimeout(() => toast.classList.add("hidden"), duration);
  }

  formatShortDate(dateTimeStr) {
    if (!dateTimeStr) return "";
    try {
      const d = new Date(dateTimeStr);
      const day = d.toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' });
      const time = d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
      return `${day} ore ${time}`;
    } catch (e) {
      return dateTimeStr;
    }
  }
}

// Inizializza l'app all'avvio
let app;
document.addEventListener("DOMContentLoaded", () => {
  app = new App();
});
