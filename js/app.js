const ADMIN_EMAILS = [
  "barcello.luca02@gmail.com",
  "alessia.ditullio1996@gmail.com"
];

function isUserAdmin(email) {
  if (!email) return false;
  const clean = email.trim().toLowerCase();
  return ADMIN_EMAILS.some(admin => admin.toLowerCase() === clean);
}

const APP_VERSION = "1.6.3";
const APP_BUILD_TIME = 1798837200000;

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
    this.scheduleSelectedDay = "sabato"; // "sabato", "domenica", "extra:YYYY-MM-DD", "unscheduled", "history"
    this.historySelectedWeekend = null; // chiave YYYY-MM-DD del weekend selezionato nello storico
    this.scheduleCategoryFilter = "all"; // "all" o categoria specifica per il calendario
    this.schedulePhaseFilter = "all";
    this.scheduleCourtFilter = "all";
    this.scheduleStatusFilter = "all";
    this.scheduleSearchQuery = "";
    this.showAddExtraDayPicker = false;
    this.showExtraDayCustomCalendar = false;
    this.extraDayCalendarMonth = null;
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

  saveState(paths = null) {
    try {
      if (this.sanitizeStateForRemote) {
        this.state = this.sanitizeStateForRemote(this.state);
        if (this.tournamentManager) {
          this.tournamentManager.state = this.state;
        }
      }
      localStorage.setItem(DATA_KEY, JSON.stringify(this.state));
    } catch (e) {
      console.error("Errore salvataggio dati", e);
    }
    if (!this.isRemoteUpdate && this.isRealAdmin && this.initialStateLoaded) {
      if (paths && Array.isArray(paths) && paths.length > 0 && this.pushStatePatch) {
        this.pushStatePatch(paths);
      } else {
        this.pushStateToFirebase(this.state);
      }
    }
    this.render();
  }

  // Sincronizza automaticamente gli account registrati nell'elenco atleti per la propria categoria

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

    // Sicurezza: gli utenti standard e l'admin in preview utente non possono vedere le sezioni solo admin
    if ((tab === "admin-accounts" || tab === "admin-planner") && (!this.isAdmin || this.viewAsUser)) {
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
    const tabPanels = ["players", "admin-planner", "admin-accounts", "groups", "schedule", "bracket", "rules", "account"];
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
      case "admin-planner":
        if (this.renderAdminPlannerView) {
          this.renderAdminPlannerView();
        }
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
    this.renderClubAnnouncement();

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
    if (this.updatePlannerBadge) {
      this.updatePlannerBadge();
    }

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
          ${this.isAdmin && !this.viewAsUser ? `
            <button type="button" onclick="app.openAnnouncementModal()" class="self-start md:self-auto bg-white/15 hover:bg-white/25 text-yellow-300 font-bold text-xs px-3.5 py-2 rounded-xl border border-yellow-400/40 transition flex items-center gap-1.5 cursor-pointer shadow-sm">
              <svg class="w-4 h-4 text-yellow-300 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z"/></svg>
              <span>${this.state.tournament?.announcement?.active ? 'Modifica Avviso Circolo' : 'Pubblica Avviso Circolo'}</span>
            </button>
          ` : ''}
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
                  <p class="text-[11px] text-blue-200">${standings.length} ${standings.length === 1 ? 'atleta' : 'atleti'} • Tocca un atleta per scheda e partite</p>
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
                      const safePlayerId = String(s.player.id || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
                      const safeCatStr = String(cat || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
                      
                      return `
                        <tr onclick="app.openPlayerDetailModal('${safePlayerId}', '${safeCatStr}')" title="Apri scheda e storico partite di ${this.escapeHtml(s.player.name || 'Atleta')}" class="group cursor-pointer hover:bg-blue-50/70 transition ${isMe ? 'bg-amber-50/90 font-bold border-l-4 border-l-yellow-400 shadow-xs' : ''}">
                          <td class="py-2.5 px-2 text-center font-mono font-bold">
                            <span class="inline-flex items-center justify-center w-5 h-5 rounded-md ${isMe ? 'bg-yellow-400 text-blue-950 font-black shadow-xs' : 'bg-emerald-100 text-emerald-800'} text-[10px] font-black border border-emerald-200">
                              ${idx + 1}
                            </span>
                          </td>
                          <td class="py-2.5 px-2.5 font-bold text-gray-900 whitespace-nowrap">
                            <div class="flex items-center gap-1.5 min-w-0">
                              <span class="group-hover:text-blue-800 transition ${isMe ? 'text-blue-950 font-black' : ''}">${athleteNameHtml}</span>
                              ${isMe ? `<span class="bg-yellow-400 text-blue-950 text-[9px] font-black px-1.5 py-0.2 rounded shadow-xs flex-shrink-0">TU</span>` : ''}
                              ${s.player.ranking ? `<span class="text-[9px] font-mono bg-slate-100 text-slate-700 px-1 py-0.2 rounded font-semibold flex-shrink-0">${s.player.ranking}</span>` : ''}
                              <span class="hidden sm:inline-block text-[8px] bg-emerald-50 text-emerald-700 border border-emerald-200 px-1 rounded font-bold flex-shrink-0">Qualificato</span>
                              <svg class="w-3.5 h-3.5 text-gray-300 group-hover:text-blue-600 transition flex-shrink-0 ml-auto" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"/></svg>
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
      this.saveState([`categoryGroups/${cat}/single`]);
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
        this.saveState([`categoryBrackets/${cat}`, "bracket"]);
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

    this.saveState([category ? `categoryGroups/${category}/single` : "categoryGroups"]);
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
      if (!this.searchQuery || !this.searchQuery.trim()) return true;
      const q = this.searchQuery.toLowerCase().trim();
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
              <input type="text" id="search-input" value="${this.escapeHtml(this.searchQuery)}" placeholder="Cerca per nome, cognome o classifica..." class="w-full text-xs sm:text-sm pl-8 pr-3 py-2 border rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none">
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

    // Ricollega il listener sul campo cerca preservando focus e posizione cursore
    const newSearchInput = document.getElementById("search-input");
    if (newSearchInput) {
      newSearchInput.addEventListener("input", (e) => {
        const cursorPos = e.target.selectionStart;
        this.searchQuery = e.target.value;
        this.renderPlayersView();
        const refreshed = document.getElementById("search-input");
        if (refreshed) {
          refreshed.focus({ preventScroll: true });
          const pos = typeof cursorPos === "number" ? Math.min(cursorPos, refreshed.value.length) : refreshed.value.length;
          try { refreshed.setSelectionRange(pos, pos); } catch (err) {}
        }
      });
    }
  }

  // Vista esclusiva Admin: Tutti gli Account Registrati e stato iscrizione competizioni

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

  async handleSavePlayer() {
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

    // Se è stata inserita un'email, collega o crea l'account utente senza password in chiaro
    if (email) {
      let acc = accounts[email];
      if (!acc) {
        let authUid = null;
        let migratedToAuth = false;
        if (this.createFirebaseAuthUserAsAdmin) {
          try {
            const tempPass = `${Math.random().toString(36).slice(2)}A1!${Date.now().toString(36)}`;
            authUid = await this.createFirebaseAuthUserAsAdmin(email, tempPass);
            migratedToAuth = true;
            if (this.auth) {
              this.auth.sendPasswordResetEmail(email).catch(() => {});
            }
          } catch (e) {
            if (e && e.code === "auth/email-already-in-use") {
              migratedToAuth = true;
            }
          }
        }
        acc = {
          firstName,
          lastName,
          name: fullName,
          email,
          birthDate,
          ranking,
          category,
          role: isUserAdmin(email) ? "admin" : "player",
          biometricsEnabled: false,
          migratedToAuth
        };
        if (authUid) acc.authUid = authUid;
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
      const already = this.state.players.some(p =>
        p.firstName.toLowerCase() === firstName.toLowerCase() &&
        p.lastName.toLowerCase() === lastName.toLowerCase()
      );
      if (already) {
        alert(`L'atleta ${fullName} risulta già presente tra gli iscritti.`);
        return;
      }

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
    this.saveState(["players", "categoryGroups"]);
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
      this.saveState(["players", "categoryGroups"]);
      this.showToast("Atleta rimosso", "info");
    }
  }

  // ==========================================
  // SEZIONE 3: CALENDARIO PARTITE (ORARI & CAMPI)
  // ==========================================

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
      this.saveState([`categoryBrackets/${cat}`, "bracket"]);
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
      this.saveState([`categoryBrackets/${cat}`, "bracket"]);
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

    this.saveState([`categoryBrackets/${cat}`, "bracket"]);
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

  // ==========================================
  // BACHECA AVVISI DEL CIRCOLO (TEMPO REALE)
  // ==========================================
  renderClubAnnouncement() {
    const container = document.getElementById("club-announcement-banner");
    if (!container) return;

    const ann = this.state?.tournament?.announcement;
    if (!ann || !ann.active || (!ann.title && !ann.message)) {
      container.classList.add("hidden");
      container.innerHTML = "";
      return;
    }

    const annStamp = String(ann.updatedAt || ann.title || "active");
    let dismissedStamp = null;
    try {
      dismissedStamp = sessionStorage.getItem("torneo_momy_dismissed_announcement");
    } catch (e) {}

    // Gli admin in vista admin vedono sempre l'avviso attivo per poterlo gestire
    if (dismissedStamp === annStamp && !(this.isAdmin && !this.viewAsUser)) {
      container.classList.add("hidden");
      return;
    }

    const level = ann.level || "warning";
    const styles = {
      urgent: {
        wrap: "bg-gradient-to-r from-rose-700 via-red-700 to-rose-800 text-white border-rose-400",
        badge: "bg-white text-rose-800",
        badgeText: "Avviso Urgente",
        dot: "bg-yellow-300 animate-ping",
        sub: "text-rose-100",
        time: "text-rose-200/90"
      },
      warning: {
        wrap: "bg-gradient-to-r from-amber-50 via-yellow-50 to-amber-50 text-slate-950 border-amber-400",
        badge: "bg-amber-400 text-slate-950",
        badgeText: "Avviso Circolo",
        dot: "bg-amber-600 animate-pulse",
        sub: "text-slate-800",
        time: "text-amber-900/75"
      },
      info: {
        wrap: "bg-gradient-to-r from-blue-950 via-blue-900 to-indigo-950 text-white border-blue-500",
        badge: "bg-yellow-400 text-blue-950",
        badgeText: "Comunicazione",
        dot: "bg-yellow-300",
        sub: "text-blue-100",
        time: "text-blue-200/85"
      }
    };
    const st = styles[level] || styles.warning;

    let timeLabel = "";
    if (ann.updatedAt) {
      try {
        const d = new Date(ann.updatedAt);
        if (!isNaN(d.getTime())) {
          timeLabel = d.toLocaleDateString("it-IT", { day: "numeric", month: "short" }) + " • " + d.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });
        }
      } catch (e) {}
    }

    const safeStamp = annStamp.replace(/\\/g, "\\\\").replace(/'/g, "\\'");

    container.innerHTML = `
      <div class="rounded-2xl border-2 ${st.wrap} p-3.5 sm:p-4 shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div class="flex items-start gap-3 min-w-0">
          <div class="mt-1 flex-shrink-0 relative flex items-center justify-center w-3 h-3">
            <span class="w-2.5 h-2.5 rounded-full ${st.dot} block"></span>
          </div>
          <div class="min-w-0 flex-grow">
            <div class="flex items-center gap-2 flex-wrap mb-0.5">
              <span class="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full ${st.badge} shadow-2xs">
                ${st.badgeText}
              </span>
              ${ann.title ? `<strong class="text-xs sm:text-sm font-extrabold tracking-tight">${this.escapeHtml(ann.title)}</strong>` : ''}
              ${timeLabel ? `<span class="text-[10px] font-medium ${st.time}">(${timeLabel})</span>` : ''}
            </div>
            ${ann.message ? `<p class="text-xs sm:text-[13px] leading-relaxed ${st.sub} whitespace-pre-line">${this.escapeHtml(ann.message)}</p>` : ''}
          </div>
        </div>

        <div class="flex items-center gap-1.5 flex-shrink-0 self-end sm:self-center">
          ${this.isAdmin && !this.viewAsUser ? `
            <button type="button" onclick="app.openAnnouncementModal()" class="text-[11px] font-bold px-2.5 py-1.5 rounded-xl bg-black/15 hover:bg-black/25 transition cursor-pointer">
              Modifica
            </button>
            <button type="button" onclick="app.handleClearAnnouncement()" class="text-[11px] font-bold px-2.5 py-1.5 rounded-xl bg-black/15 hover:bg-rose-600 hover:text-white transition cursor-pointer">
              Rimuovi
            </button>
          ` : `
            <button type="button" onclick="app.dismissClubAnnouncement('${safeStamp}')" title="Nascondi questo avviso" class="text-xs font-black px-2 py-1 rounded-lg bg-black/10 hover:bg-black/20 transition cursor-pointer">
              ✕
            </button>
          `}
        </div>
      </div>
    `;
    container.classList.remove("hidden");
  }

  dismissClubAnnouncement(stamp) {
    try {
      sessionStorage.setItem("torneo_momy_dismissed_announcement", stamp || "dismissed");
    } catch (e) {}
    const container = document.getElementById("club-announcement-banner");
    if (container) container.classList.add("hidden");
  }

  openAnnouncementModal() {
    if (!this.isAdmin) return;
    const ann = this.state?.tournament?.announcement || {};
    const levelEl = document.getElementById("announcement-level-select");
    const titleEl = document.getElementById("announcement-title-input");
    const msgEl = document.getElementById("announcement-message-input");
    const clearBtn = document.getElementById("announcement-clear-btn");

    if (levelEl) levelEl.value = ann.level || "warning";
    if (titleEl) titleEl.value = ann.active ? (ann.title || "") : "";
    if (msgEl) msgEl.value = ann.active ? (ann.message || "") : "";
    if (clearBtn) clearBtn.classList.toggle("hidden", !ann.active);

    this.openModal("modal-announcement");
    setTimeout(() => { if (titleEl) titleEl.focus(); }, 120);
  }

  applyAnnouncementPreset(presetKey) {
    const levelEl = document.getElementById("announcement-level-select");
    const titleEl = document.getElementById("announcement-title-input");
    const msgEl = document.getElementById("announcement-message-input");
    if (!levelEl || !titleEl || !msgEl) return;

    if (presetKey === "rain") {
      levelEl.value = "urgent";
      titleEl.value = "Avviso Pioggia • Aggiornamento Campi";
      msgEl.value = "A causa della pioggia le partite sui campi scoperti potrebbero subire spostamenti sui campi coperti. Controllate il calendario aggiornato.";
    } else if (presetKey === "delay") {
      levelEl.value = "warning";
      titleEl.value = "Aggiornamento Orari";
      msgEl.value = "Alcuni incontri potrebbero partire con leggero ritardo. Grazie per la collaborazione a tutti gli atleti e alle famiglie.";
    } else {
      levelEl.value = "info";
      titleEl.value = "Comunicazione Direzione Torneo";
      msgEl.value = "";
    }
    msgEl.focus();
  }

  handleSaveAnnouncement() {
    if (!this.isAdmin) return;
    const level = document.getElementById("announcement-level-select")?.value || "warning";
    const title = (document.getElementById("announcement-title-input")?.value || "").trim();
    const message = (document.getElementById("announcement-message-input")?.value || "").trim();

    if (!title || !message) {
      this.showToast("Inserisci sia il titolo che il messaggio dell'avviso.", "warning");
      return;
    }

    if (!this.state.tournament) this.state.tournament = {};
    this.state.tournament.announcement = {
      active: true,
      level,
      title,
      message,
      updatedAt: new Date().toISOString()
    };

    try { sessionStorage.removeItem("torneo_momy_dismissed_announcement"); } catch (e) {}
    this.saveState(["tournament"]);
    this.closeModal("modal-announcement");
    this.renderClubAnnouncement();
    this.showToast("Avviso pubblicato in tempo reale per tutti gli utenti!", "success");
  }

  handleClearAnnouncement() {
    if (!this.isAdmin) return;
    if (!this.state.tournament?.announcement?.active) {
      this.closeModal("modal-announcement");
      return;
    }
    if (!confirm("Vuoi rimuovere l'avviso attualmente visibile in bacheca?")) return;

    this.state.tournament.announcement = {
      active: false,
      level: "info",
      title: "",
      message: "",
      updatedAt: new Date().toISOString()
    };
    this.saveState(["tournament"]);
    this.closeModal("modal-announcement");
    this.renderClubAnnouncement();
    this.showToast("Avviso rimosso dalla bacheca.", "info");
  }

  // ==========================================
  // SCHEDA ATLETA CLICCABILE (STATISTICHE & PERCORSO)
  // ==========================================
  openPlayerDetailModal(playerId, category = null) {
    const contentEl = document.getElementById("player-detail-content");
    if (!contentEl) return;

    const player = this.tournamentManager.getPlayer(playerId);
    if (!player) {
      this.showToast("Scheda atleta non trovata.", "warning");
      return;
    }

    const cat = (category && TournamentManager.CATEGORIES.includes(category))
      ? category
      : this.tournamentManager.getPlayerCategory(player);

    const standings = TournamentManager.CATEGORIES.includes(cat)
      ? this.tournamentManager.getGroupStandings("single", cat)
      : [];
    const standingIdx = standings.findIndex(s => s.player.id === player.id);
    const stat = standingIdx !== -1 ? standings[standingIdx] : {
      played: 0, won: 0, drawn: 0, lost: 0, gamesFor: 0, gamesAgainst: 0, diff: 0, points: 0
    };
    const rankPos = standingIdx !== -1 ? standingIdx + 1 : null;
    const winRate = stat.played > 0 ? Math.round((stat.won / stat.played) * 100) : 0;

    // Recupera foto profilo dall'atleta o dall'account collegato
    const playerEmail = (player.email || player.userId || "").toLowerCase().trim();
    const linkedAcc = playerEmail ? ((this.accounts && this.accounts[playerEmail]) || null) : null;
    const avatarSource = {
      ...player,
      photoUrl: player.photoUrl || (linkedAcc && linkedAcc.photoUrl) || ""
    };

    // Recupera tutte le partite dell'atleta (gironi + tabellone)
    const allMatches = this.getAllMatches ? this.getAllMatches() : [];
    const playerMatches = allMatches.filter(item =>
      item.match && (item.match.player1Id === player.id || item.match.player2Id === player.id)
    );

    const upcomingMatches = playerMatches
      .filter(item => item.match.status !== "completato")
      .sort((a, b) => {
        if (a.match.status === "in_corso" && b.match.status !== "in_corso") return -1;
        if (b.match.status === "in_corso" && a.match.status !== "in_corso") return 1;
        if (a.match.dateTime && b.match.dateTime) return new Date(a.match.dateTime) - new Date(b.match.dateTime);
        if (a.match.dateTime) return -1;
        if (b.match.dateTime) return 1;
        return 0;
      });

    const completedMatches = playerMatches
      .filter(item => item.match.status === "completato")
      .sort((a, b) => {
        const da = a.match.dateTime ? new Date(a.match.dateTime).getTime() : 0;
        const db = b.match.dateTime ? new Date(b.match.dateTime).getTime() : 0;
        return db - da;
      });

    const getMatchPerspective = (item) => {
      const m = item.match;
      const isP1 = m.player1Id === player.id;
      const oppId = isP1 ? m.player2Id : m.player1Id;
      const opp = this.tournamentManager.getPlayer(oppId);
      const myGames = isP1 ? m.games1 : m.games2;
      const oppGames = isP1 ? m.games2 : m.games1;
      let outcome = "";
      if (m.status === "completato") {
        if (m.isDraw || (myGames !== null && myGames !== undefined && oppGames !== null && oppGames !== undefined && myGames === oppGames)) {
          outcome = "P";
        } else if (m.winnerId === player.id) {
          outcome = "V";
        } else if (m.winnerId) {
          outcome = "S";
        }
      }
      const scoreText = (myGames !== null && myGames !== undefined && oppGames !== null && oppGames !== undefined)
        ? `${myGames} - ${oppGames}`
        : (m.scores || "—");
      return { opp, oppId, myGames, oppGames, outcome, scoreText };
    };

    const recentForm = completedMatches.slice(0, 5).map(item => getMatchPerspective(item).outcome).filter(Boolean);
    const { firstName: pFn, lastName: pLn } = this.splitName(player);
    const displayFullName = pLn ? `${pLn.toUpperCase()} ${pFn}` : (player.name || "Atleta");
    const safeCatJs = String(cat || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'");

    contentEl.innerHTML = `
      <!-- Header Scheda Atleta -->
      <div class="bg-gradient-to-r from-slate-950 via-blue-950 to-indigo-950 text-white p-5 sm:p-6 border-b border-blue-900">
        <div class="flex items-start justify-between gap-3">
          <div class="flex items-center gap-3.5 min-w-0">
            <div class="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-yellow-400 text-blue-950 border-2 border-yellow-300 shadow-md flex items-center justify-center font-black text-xl overflow-hidden flex-shrink-0">
              ${avatarSource.photoUrl
                ? `<img src="${avatarSource.photoUrl}" alt="${this.escapeHtml(displayFullName)}" class="w-full h-full object-cover">`
                : this.getAvatarMarkup(avatarSource, "w-full h-full", "text-xl")}
            </div>
            <div class="min-w-0">
              <div class="flex items-center gap-2 flex-wrap mb-1">
                ${rankPos ? `<span class="bg-yellow-400 text-blue-950 text-[11px] font-black px-2 py-0.5 rounded-md shadow-xs">${rankPos}° in Classifica</span>` : ''}
                ${this.getCategoryBadgeMarkup(cat)}
                ${player.ranking ? `<span class="text-[10px] font-mono bg-white/15 text-white px-2 py-0.5 rounded-md border border-white/20 font-bold">FITP ${this.escapeHtml(player.ranking)}</span>` : ''}
              </div>
              <h3 class="text-lg sm:text-xl font-black tracking-tight truncate">${this.escapeHtml(displayFullName)}</h3>
              ${recentForm.length > 0 ? `
                <div class="flex items-center gap-1.5 mt-1.5">
                  <span class="text-[10px] uppercase tracking-wider text-blue-200 font-bold mr-0.5">Ultime:</span>
                  ${recentForm.map(r => {
                    const cls = r === "V" ? "bg-emerald-500 text-white" : (r === "P" ? "bg-amber-400 text-slate-950" : "bg-rose-500 text-white");
                    return `<span class="w-5 h-5 rounded-md ${cls} text-[10px] font-black inline-flex items-center justify-center shadow-2xs">${r}</span>`;
                  }).join('')}
                </div>
              ` : ''}
            </div>
          </div>

          <button type="button" onclick="app.closeModal('modal-player-detail')" class="text-blue-200 hover:text-white bg-white/10 hover:bg-white/20 px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer flex-shrink-0">
            Chiudi
          </button>
        </div>
      </div>

      <!-- Corpo Scheda -->
      <div class="p-5 sm:p-6 space-y-5">

        <!-- KPI Statistiche -->
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div class="bg-blue-50 border border-blue-200 rounded-xl p-3 text-center">
            <div class="text-[10px] font-bold uppercase tracking-wider text-blue-800">Punti</div>
            <div class="text-2xl font-black text-blue-950 mt-0.5">${stat.points}</div>
            <div class="text-[10px] text-blue-700 font-medium">${stat.played} ${stat.played === 1 ? 'giocata' : 'giocate'}</div>
          </div>
          <div class="bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-center">
            <div class="text-[10px] font-bold uppercase tracking-wider text-emerald-800">Bilancio</div>
            <div class="text-lg font-black text-gray-900 mt-1 font-mono">
              <span class="text-emerald-700">${stat.won}V</span>-<span class="text-amber-600">${stat.drawn}P</span>-<span class="text-rose-600">${stat.lost}S</span>
            </div>
            <div class="text-[10px] text-emerald-700 font-medium">${winRate}% vittorie</div>
          </div>
          <div class="bg-slate-50 border border-slate-200 rounded-xl p-3 text-center">
            <div class="text-[10px] font-bold uppercase tracking-wider text-slate-600">Game Vinti</div>
            <div class="text-2xl font-black text-slate-900 mt-0.5 font-mono">${stat.gamesFor}</div>
            <div class="text-[10px] text-slate-500 font-medium">Subiti: ${stat.gamesAgainst}</div>
          </div>
          <div class="bg-slate-50 border border-slate-200 rounded-xl p-3 text-center">
            <div class="text-[10px] font-bold uppercase tracking-wider text-slate-600">Diff. Game</div>
            <div class="text-2xl font-black mt-0.5 font-mono ${stat.diff > 0 ? 'text-emerald-700' : (stat.diff < 0 ? 'text-rose-700' : 'text-slate-600')}">
              ${stat.diff > 0 ? `+${stat.diff}` : stat.diff}
            </div>
            <div class="text-[10px] text-slate-500 font-medium">Girone Unico</div>
          </div>
        </div>

        <!-- Prossime Partite in Programma -->
        ${upcomingMatches.length > 0 ? `
          <div class="space-y-2.5">
            <div class="flex items-center gap-2">
              <span class="w-2.5 h-2.5 rounded-full bg-yellow-400 animate-pulse"></span>
              <h4 class="text-xs sm:text-sm font-black uppercase tracking-wider text-blue-950">Prossime Partite (${upcomingMatches.length})</h4>
            </div>
            <div class="space-y-2">
              ${upcomingMatches.map(item => {
                const m = item.match;
                const { opp } = getMatchPerspective(item);
                const oppName = opp ? opp.name : "Avversario da definire";
                const timeRange = (m.dateTime && this.formatMatchTimeRange) ? this.formatMatchTimeRange(m.dateTime, item.category) : null;
                const dayPretty = m.dateTime ? this.formatLongDayDate(m.dateTime.substring(0, 10), "") : "";
                const safeMid = String(m.id || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'");
                const safeItemCat = String(item.category || cat).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
                return `
                  <div class="bg-blue-50/70 border border-blue-200 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div class="min-w-0 space-y-1">
                      <div class="flex items-center gap-2 flex-wrap">
                        <span class="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-blue-900 text-yellow-300">${this.escapeHtml(item.phase)}</span>
                        ${m.status === "in_corso" ? `<span class="text-[10px] font-black bg-amber-500 text-white px-2 py-0.5 rounded-full">Live</span>` : ''}
                      </div>
                      <div class="text-sm font-extrabold text-gray-900">vs ${this.escapeHtml(oppName)}</div>
                      <div class="text-xs text-blue-900 font-semibold flex items-center gap-2 flex-wrap">
                        <span>${m.dateTime ? `${this.escapeHtml(dayPretty)}${timeRange ? ` • ${timeRange.range}` : ''}` : 'Orario da definire'}</span>
                        <span>•</span>
                        <span>${this.escapeHtml(m.court || 'Campo da definire')}</span>
                      </div>
                    </div>
                    ${m.dateTime ? `
                      <button type="button" onclick="app.downloadMatchIcs('${safeMid}', '${safeItemCat}')" class="self-start sm:self-center bg-blue-600 hover:bg-blue-700 text-white font-bold text-[11px] px-3 py-2 rounded-xl shadow-xs transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap">
                        <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>
                        <span>Salva in Calendario</span>
                      </button>
                    ` : ''}
                  </div>
                `;
              }).join('')}
            </div>
          </div>
        ` : ''}

        <!-- Storico Partite Giocate -->
        <div class="space-y-2.5">
          <div class="flex items-center justify-between">
            <h4 class="text-xs sm:text-sm font-black uppercase tracking-wider text-gray-800">Storico Risultati (${completedMatches.length})</h4>
          </div>

          ${completedMatches.length === 0 ? `
            <div class="text-center py-8 bg-slate-50 rounded-xl border border-dashed border-gray-200 text-xs text-gray-500">
              Nessuna partita completata finora in questa stagione.
            </div>
          ` : `
            <div class="divide-y divide-gray-100 border border-gray-200 rounded-xl overflow-hidden bg-white">
              ${completedMatches.map(item => {
                const m = item.match;
                const { opp, outcome, scoreText } = getMatchPerspective(item);
                const oppName = opp ? opp.name : "Avversario";
                const safeOppId = opp ? String(opp.id).replace(/\\/g, "\\\\").replace(/'/g, "\\'") : "";
                const badgeCls = outcome === "V"
                  ? "bg-emerald-100 text-emerald-800 border-emerald-200"
                  : (outcome === "P" ? "bg-amber-100 text-amber-900 border-amber-200" : "bg-rose-100 text-rose-800 border-rose-200");
                const outcomeText = outcome === "V" ? "Vinto" : (outcome === "P" ? "Pari" : "Perso");
                return `
                  <div class="p-3 hover:bg-slate-50 transition flex items-center justify-between gap-3 text-xs">
                    <div class="min-w-0">
                      <div class="flex items-center gap-1.5 flex-wrap">
                        <span class="text-gray-400 font-semibold">vs</span>
                        ${opp ? `
                          <button type="button" onclick="app.openPlayerDetailModal('${safeOppId}', '${safeCatJs}')" class="font-bold text-gray-900 hover:text-blue-700 hover:underline text-left cursor-pointer truncate">
                            ${this.escapeHtml(oppName)}
                          </button>
                        ` : `<span class="font-bold text-gray-900">${this.escapeHtml(oppName)}</span>`}
                        ${opp && opp.ranking ? `<span class="text-[9px] font-mono bg-slate-100 text-slate-600 px-1 rounded">${this.escapeHtml(opp.ranking)}</span>` : ''}
                      </div>
                      <div class="text-[10.5px] text-gray-400 mt-0.5 flex items-center gap-1.5 flex-wrap">
                        <span>${m.dateTime ? this.formatShortDate(m.dateTime) : 'Data non registrata'}</span>
                        ${m.court ? `<span>• ${this.escapeHtml(m.court)}</span>` : ''}
                      </div>
                    </div>

                    <div class="flex items-center gap-2 flex-shrink-0">
                      <span class="font-mono font-black text-xs bg-slate-100 text-slate-900 px-2.5 py-1 rounded-lg border border-slate-200">
                        ${this.escapeHtml(scoreText)}
                      </span>
                      <span class="text-[10px] font-black px-2 py-0.5 rounded-md border ${badgeCls} min-w-[44px] text-center">
                        ${outcomeText}
                      </span>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          `}
        </div>

      </div>
    `;

    this.openModal("modal-player-detail");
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
      warning: "bg-amber-400 text-slate-950 border-amber-500 font-bold",
      error: "bg-rose-900 text-white border-rose-700 font-semibold",
      info: "bg-slate-900 text-white border-slate-700"
    };

    if (this._toastTimeout) {
      clearTimeout(this._toastTimeout);
    }

    toast.className = `fixed bottom-24 md:bottom-5 left-4 right-4 sm:left-auto sm:right-5 sm:max-w-md z-50 px-4 py-3 rounded-xl border shadow-xl transition-all duration-300 text-xs sm:text-sm font-medium flex items-center gap-2 ${colors[type] || colors.info}`;
    toast.textContent = message;
    toast.classList.remove("hidden");

    this._toastTimeout = setTimeout(() => {
      toast.classList.add("hidden");
      this._toastTimeout = null;
    }, duration);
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

if (typeof window !== "undefined") {
  window.App = App;
} else if (typeof globalThis !== "undefined") {
  globalThis.App = App;
}

// Inizializza l'app all'avvio
let app;
document.addEventListener("DOMContentLoaded", () => {
  app = new App();
});
