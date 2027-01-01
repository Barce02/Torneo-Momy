// Torneo Momy - Modulo Account, Autenticazione Firebase & Profilo (v1.5.0)
(function (global) {
  const App = global.App;
  if (!App) return;

  class AccountMethods {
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
          delete u.password;

          // Le sessioni precedenti alla migrazione Firebase Auth richiedono un nuovo accesso una tantum
          if (u.email && u.email !== "ospite@torneo.it" && !u.migratedToAuth) {
            localStorage.setItem(LAST_EMAIL_KEY, u.email);
            localStorage.removeItem(USER_KEY);
            this._pendingSecurityRelogin = true;
            return null;
          }
          return u;
        }
      } catch (e) {
        console.warn("Nessun utente salvato", e);
      }
      return null;
    }

    saveUser(userObj) {
      const cleanUser = userObj ? { ...userObj } : null;
      if (cleanUser) {
        delete cleanUser.password;
      }
      this.user = cleanUser;
      try {
        localStorage.setItem(USER_KEY, JSON.stringify(cleanUser));
        if (cleanUser && cleanUser.email && cleanUser.email !== "ospite@torneo.it") {
          localStorage.setItem(LAST_EMAIL_KEY, cleanUser.email);
        }
      } catch (e) {
        console.error("Errore salvataggio utente", e);
      }
      this.renderUserBadge();
      this.renderTabContent();
    }

    forceSecurityRelogin() {
      if (this._securityReloginTriggered) return;
      this._securityReloginTriggered = true;
      if (this.user && this.user.email && this.user.email !== "ospite@torneo.it") {
        try {
          localStorage.setItem(LAST_EMAIL_KEY, this.user.email);
        } catch (e) {}
      }
      this.user = null;
      this.viewAsUser = false;
      this._pendingSecurityRelogin = true;
      try {
        localStorage.removeItem(USER_KEY);
        sessionStorage.removeItem("torneo_view_as_user");
      } catch (e) {}
      this.renderUserBadge();
      this.render();
      setTimeout(() => {
        this.openLoginModal("login");
      }, 200);
    }

    logout() {
      if (this.user && this.user.email !== "ospite@torneo.it") {
        localStorage.setItem(LAST_EMAIL_KEY, this.user.email);
      }
      this.user = null;
      this.viewAsUser = false;
      this._pendingSecurityRelogin = false;
      this._pendingUpgradeAuth = null;
      try {
        localStorage.removeItem(USER_KEY);
        sessionStorage.removeItem("torneo_view_as_user");
      } catch (e) {}

      if (this.auth && this.auth.currentUser && !this.auth.currentUser.isAnonymous) {
        this.auth.signOut().catch(() => {});
      }
      if (this.refreshFirebaseListeners) {
        this.refreshFirebaseListeners();
      }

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

      // Se eravamo in una tab solo admin e passiamo a vista utente, spostiamo su "groups" (Classifica)
      if (this.viewAsUser && (this.currentTab === "admin-accounts" || this.currentTab === "admin-planner" || this.currentTab === "players")) {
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


    syncAccountsToPlayers() {
      if (!this.initialStateLoaded || !this.isRealAdmin || !this.hasPasswordAuthSession()) {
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
              migratedToAuth: false
            };
            accounts[pEmail] = recoveredAcc;
            accountsToPush[this.encodeEmailKey(pEmail)] = recoveredAcc;
            accountsChanged = true;
          }
        });

        if (accountsChanged) {
          localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
          this.accounts = accounts;
          if (this.db && Object.keys(accountsToPush).length > 0 && this.isRealAdmin && this.hasPasswordAuthSession()) {
            this.db.ref("torneo_momy/accounts").update(accountsToPush).catch(e => console.warn(e));
          }
        }

        if (stateChanged) {
          this.tournamentManager.ensureCategories();
          this.saveState(["players", "categoryGroups"]);
        }
      } catch (e) {
        console.warn("Errore syncAccountsToPlayers", e);
      }
    }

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
      const secUpgrade = document.getElementById("auth-section-upgrade-password");

      if (!tabLogin || !tabRegister || !secLogin || !secRegister) return;
      if (secUpgrade) secUpgrade.classList.add("hidden");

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
      } else if (mode === "upgrade-password") {
        tabLogin.className = "flex-1 py-2.5 text-center border-b-2 border-blue-600 text-blue-700 font-bold transition";
        tabRegister.className = "flex-1 py-2.5 text-center border-b-2 border-transparent text-gray-500 hover:text-gray-800 transition";
        secLogin.classList.add("hidden");
        secRegister.classList.add("hidden");
        if (secForgot) secForgot.classList.add("hidden");
        if (secUpgrade) secUpgrade.classList.remove("hidden");
        const np = document.getElementById("upgrade-new-password-input");
        const cp = document.getElementById("upgrade-confirm-password-input");
        if (np) np.value = "";
        if (cp) cp.value = "";
        setTimeout(() => {
          if (np) np.focus();
        }, 100);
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

    async completeAuthLogin(accountObj, plainPasswordForCredentialManager = null, customToast = null) {
      const email = (accountObj.email || "").toLowerCase().trim();
      const isAdmin = isUserAdmin(email) || accountObj.role === "admin";
      const cleanAccount = {
        ...accountObj,
        email,
        role: isAdmin ? "admin" : "player",
        migratedToAuth: true
      };
      delete cleanAccount.password;

      const accounts = this.loadAccounts();
      accounts[email] = cleanAccount;
      this.saveAccounts(accounts);
      localStorage.setItem(LAST_EMAIL_KEY, email);

      this._isCompletingAuthLogin = true;
      this._pendingSecurityRelogin = false;
      this._securityReloginTriggered = false;
      this.saveUser(cleanAccount);
      this._isCompletingAuthLogin = false;

      if (!isAdmin) {
        this.userHasManuallyChangedCategory = false;
        const userCat = this.getUserCategory();
        if (userCat && TournamentManager.CATEGORIES.includes(userCat)) {
          this.selectedCategory = userCat;
        }
      }

      if (this.refreshFirebaseListeners) {
        this.refreshFirebaseListeners();
      }

      if (plainPasswordForCredentialManager && window.PasswordCredential && navigator.credentials && navigator.credentials.store) {
        try {
          const cred = new PasswordCredential({
            id: email,
            password: plainPasswordForCredentialManager,
            name: cleanAccount.name || email
          });
          navigator.credentials.store(cred).catch(() => {});
        } catch (e) {}
      }

      setTimeout(() => {
        this.closeModal("modal-login");
      }, 150);

      if (customToast) {
        this.showToast(customToast, "success", 5000);
      } else if (cleanAccount.role === "admin") {
        this.showToast("Accesso Amministratore confermato!", "success");
      } else {
        this.showToast(`Bentornato ${cleanAccount.name}!`, "success");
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
      let account = accounts[email];
      if (!account && this.fetchSingleAccountFromFirebase) {
        account = await this.fetchSingleAccountFromFirebase(email);
      }

      if (!account) {
        alert(`Nessun account registrato con l'indirizzo "${email}".\n\nVerifica l'indirizzo digitato o procedi con una nuova registrazione.`);
        return;
      }

      this.isSendingResetEmail = true;
      const btn = document.getElementById("btn-request-reset-code");
      const label = document.getElementById("btn-request-reset-label");
      if (btn) {
        btn.disabled = true;
        btn.classList.add("opacity-50", "cursor-not-allowed");
      }
      if (label) label.textContent = "Invio richiesta in corso...";

      // Se l'account è già su Firebase Auth, usa il reset ufficiale Firebase
      if (account.migratedToAuth && this.auth) {
        try {
          await this.auth.sendPasswordResetEmail(email);
          this.showToast(`Email ufficiale di reset inviata a ${email}! Controlla posta in arrivo e Spam.`, "success", 6500);
          this.switchAuthMode("login");
          return;
        } catch (err) {
          console.warn("[Reset] sendPasswordResetEmail error:", err);
          alert(`Impossibile inviare l'email di reset (${err.message || err}). Riprova tra qualche istante.`);
          return;
        } finally {
          if (btn) {
            btn.disabled = false;
            btn.classList.remove("opacity-50", "cursor-not-allowed");
          }
          if (label) label.textContent = "Invia Codice di Verifica via Email";
          this.isSendingResetEmail = false;
        }
      }

      // Account legacy non ancora migrato: flusso codice a 6 cifre via FormSubmit
      const code = Math.floor(100000 + Math.random() * 900000).toString();
      this.pendingPasswordReset = {
        email: email,
        code: code,
        expiresAt: Date.now() + 15 * 60 * 1000
      };
      try {
        localStorage.setItem("torneo_momy_pending_reset", JSON.stringify(this.pendingPasswordReset));
      } catch (e) {}

      const athleteName = account ? `${account.firstName || ''} ${account.lastName || ''}`.trim() || 'Atleta' : 'Atleta';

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

    async handleVerifyResetCode() {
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

      if (!newPassword || newPassword.length < 6) {
        alert("La nuova password deve contenere almeno 6 caratteri.");
        return;
      }

      if (newPassword !== confirmPassword) {
        alert("Le due password inserite non coincidono.");
        return;
      }

      const email = this.pendingPasswordReset.email;
      const accounts = this.loadAccounts();
      let account = accounts[email];
      if (!account && this.fetchSingleAccountFromFirebase) {
        account = await this.fetchSingleAccountFromFirebase(email);
      }

      if (!account) {
        alert(`Account non trovato per ${email}.`);
        return;
      }

      if (this.auth) {
        if (this.ensureFirebaseLocalPersistence) await this.ensureFirebaseLocalPersistence();
        try {
          const cred = await this.auth.createUserWithEmailAndPassword(email, newPassword);
          account.authUid = cred.user.uid;
        } catch (err) {
          if (err && err.code === "auth/email-already-in-use") {
            try {
              await this.auth.sendPasswordResetEmail(email);
              alert(`L'account è già protetto con Firebase Auth. Abbiamo inviato il link ufficiale di reset password a ${email}.`);
              this.switchAuthMode("login");
              return;
            } catch (e2) {}
          }
          alert(`Errore durante l'aggiornamento sicuro della password: ${err.message || err}`);
          return;
        }
      }

      account.migratedToAuth = true;
      delete account.password;
      accounts[email] = account;
      this.saveAccounts(accounts);
      await this.pushSingleAccountToFirebase(email, account);

      this.pendingPasswordReset = null;
      try {
        localStorage.removeItem("torneo_momy_pending_reset");
      } catch (e) {}

      await this.completeAuthLogin(account, newPassword, `Password aggiornata con successo! Benvenuto, ${account.firstName || 'Atleta'}!`);
    }

    async handleRegister() {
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
      if (!password || password.length < 6) {
        alert("La password deve contenere almeno 6 caratteri.");
        return;
      }
      if (!birthDate) {
        alert("Inserisci la data di nascita.");
        return;
      }

      const isAdmin = isUserAdmin(email);
      const accounts = this.loadAccounts();
      const remoteExisting = (!accounts[email] && this.fetchSingleAccountFromFirebase)
        ? await this.fetchSingleAccountFromFirebase(email)
        : null;

      if (accounts[email] || remoteExisting) {
        alert(`Attenzione: un account con l'indirizzo email "${email}" risulta già registrato.\n\nNon possono esistere due o più account con la stessa mail. Se è il tuo account, effettua l'accesso inserendo la password, oppure usa "Password dimenticata?" per recuperarla.`);
        this.switchAuthMode("login");
        const loginEmail = document.getElementById("login-email-input");
        if (loginEmail) loginEmail.value = email;
        return;
      }

      let authUid = null;
      if (this.auth) {
        if (this.ensureFirebaseLocalPersistence) await this.ensureFirebaseLocalPersistence();
        try {
          const cred = await this.auth.createUserWithEmailAndPassword(email, password);
          authUid = cred && cred.user ? cred.user.uid : null;
        } catch (err) {
          if (err && err.code === "auth/email-already-in-use") {
            alert(`L'indirizzo "${email}" risulta già registrato. Effettua l'accesso oppure usa "Password dimenticata?".`);
            this.switchAuthMode("login");
            const loginEmail = document.getElementById("login-email-input");
            if (loginEmail) loginEmail.value = email;
            return;
          }
          alert(`Errore durante la creazione dell'account: ${err.message || err}`);
          return;
        }
      }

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
        birthDate,
        ranking,
        category,
        role: isAdmin ? "admin" : "player",
        biometricsEnabled: false,
        authUid,
        migratedToAuth: true
      };

      await this.pushSingleAccountToFirebase(email, accountObj);

      if (isAdmin && matchedPlayer) {
        this.saveState(["players", "categoryGroups"]);
      }

      const toast = isAdmin
        ? "Benvenuto Amministratore!"
        : `Benvenuto ${accountObj.name}! Account creato con successo. La categoria di gara verrà assegnata dall'amministrazione.`;
      await this.completeAuthLogin(accountObj, password, toast);
    }

    async handleLogin() {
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

      const isAdmin = isUserAdmin(email);
      const accounts = this.loadAccounts();

      // 1. Tentativo diretto con Firebase Authentication (Email/Password)
      if (this.auth) {
        if (this.ensureFirebaseLocalPersistence) await this.ensureFirebaseLocalPersistence();
        try {
          const cred = await this.auth.signInWithEmailAndPassword(email, password);
          let account = accounts[email];
          if (this.fetchSingleAccountFromFirebase) {
            const remoteAcc = await this.fetchSingleAccountFromFirebase(email);
            if (remoteAcc) account = { ...(account || {}), ...remoteAcc };
          }
          if (!account) {
            const isAlessia = email === "alessia.ditullio1996@gmail.com";
            account = {
              firstName: isAlessia ? "Alessia" : (isAdmin ? "Luca" : email.split("@")[0]),
              lastName: isAlessia ? "Di Tullio" : (isAdmin ? "Barcello" : ""),
              name: isAlessia ? "Alessia Di Tullio" : (isAdmin ? "Luca Barcello" : email.split("@")[0]),
              email,
              birthDate: isAlessia ? "1996-12-16" : "",
              ranking: "NC",
              role: isAdmin ? "admin" : "player",
              biometricsEnabled: false
            };
          }
          account.authUid = cred.user.uid;
          account.migratedToAuth = true;
          delete account.password;
          await this.pushSingleAccountToFirebase(email, account);
          await this.completeAuthLogin(account, password);
          return;
        } catch (authErr) {
          console.log("[Auth] signInWithEmailAndPassword fallback:", authErr.code || authErr.message);
        }
      }

      // 2. Controllo account legacy (non ancora migrato su Firebase Auth)
      let account = accounts[email];
      if ((!account || !account.password) && this.fetchSingleAccountFromFirebase) {
        const remoteAcc = await this.fetchSingleAccountFromFirebase(email);
        if (remoteAcc) {
          account = { ...(account || {}), ...remoteAcc };
        }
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

      if (account.migratedToAuth) {
        alert(`Password errata per l'account "${email}".\n\nPuoi visualizzare la password digitata cliccando sull'icona con l'occhio, oppure reimpostarla tramite il link "Password dimenticata?".`);
        return;
      }

      if (account.password && account.password !== password) {
        alert(`Password errata per l'account "${email}".\n\nPuoi visualizzare la password digitata cliccando sull'icona con l'occhio, oppure reimpostarla tramite il link "Password dimenticata?".`);
        return;
      }

      if (!account.password) {
        alert(`Questo account richiede di impostare una password tramite "Password dimenticata?".`);
        return;
      }

      // Password legacy corretta: se ha meno di 6 caratteri, chiedi l'aggiornamento immediato
      if (password.length < 6) {
        this._pendingUpgradeAuth = { email, account };
        const label = document.getElementById("upgrade-password-email-label");
        if (label) label.textContent = email;
        this.switchAuthMode("upgrade-password");
        return;
      }

      // Password legacy >= 6 caratteri: migrazione trasparente su Firebase Auth
      if (this.auth) {
        if (this.ensureFirebaseLocalPersistence) await this.ensureFirebaseLocalPersistence();
        try {
          const cred = await this.auth.createUserWithEmailAndPassword(email, password);
          account.authUid = cred.user.uid;
        } catch (createErr) {
          if (createErr && createErr.code === "auth/email-already-in-use") {
            alert(`Esiste già una password diversa per "${email}". Usa "Password dimenticata?" per reimpostarla.`);
            return;
          }
          alert(`Errore durante la verifica account: ${createErr.message || createErr}`);
          return;
        }
      }

      account.migratedToAuth = true;
      delete account.password;
      await this.pushSingleAccountToFirebase(email, account);
      await this.completeAuthLogin(account, password);
    }

    async handleUpgradeShortPassword() {
      if (!this._pendingUpgradeAuth || !this._pendingUpgradeAuth.account) {
        this.switchAuthMode("login");
        return;
      }

      const { email, account } = this._pendingUpgradeAuth;
      const newPassword = document.getElementById("upgrade-new-password-input")?.value || "";
      const confirmPassword = document.getElementById("upgrade-confirm-password-input")?.value || "";

      if (!newPassword || newPassword.length < 6) {
        alert("La nuova password deve contenere almeno 6 caratteri.");
        return;
      }
      if (newPassword !== confirmPassword) {
        alert("Le due password inserite non coincidono.");
        return;
      }

      if (this.auth) {
        if (this.ensureFirebaseLocalPersistence) await this.ensureFirebaseLocalPersistence();
        try {
          const cred = await this.auth.createUserWithEmailAndPassword(email, newPassword);
          account.authUid = cred.user.uid;
        } catch (err) {
          if (err && err.code === "auth/email-already-in-use") {
            try {
              await this.auth.sendPasswordResetEmail(email);
              alert(`L'account è già registrato su Firebase Auth. Abbiamo inviato un link di reset password a ${email}.`);
              this._pendingUpgradeAuth = null;
              this.switchAuthMode("login");
              return;
            } catch (e2) {}
          }
          alert(`Errore durante l'aggiornamento della password: ${err.message || err}`);
          return;
        }
      }

      account.migratedToAuth = true;
      delete account.password;
      await this.pushSingleAccountToFirebase(email, account);
      this._pendingUpgradeAuth = null;

      await this.completeAuthLogin(
        account,
        newPassword,
        `Password aggiornata con successo! Account protetto, benvenuto ${account.firstName || account.name || ''}!`
      );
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

      const noticeEl = document.getElementById("auth-security-notice");
      if (noticeEl) {
        noticeEl.classList.toggle("hidden", !this._pendingSecurityRelogin);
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
      const plannerNavTab = document.getElementById("nav-tab-admin-planner");
      const mobilePlannerNavTab = document.getElementById("mobile-tab-admin-planner");
      const isShowingAdminTab = this.isAdmin && !this.viewAsUser;
      if (plannerNavTab) {
        plannerNavTab.classList.toggle("hidden", !isShowingAdminTab);
      }
      if (mobilePlannerNavTab) {
        if (isShowingAdminTab) {
          mobilePlannerNavTab.classList.remove("hidden");
          mobilePlannerNavTab.classList.add("flex");
        } else {
          mobilePlannerNavTab.classList.add("hidden");
          mobilePlannerNavTab.classList.remove("flex");
        }
      }
      if (adminNavTab) {
        if (isShowingAdminTab) {
          adminNavTab.classList.remove("hidden");
          const accountsCount = Object.keys(this.loadAccounts()).length;
          const badge = document.getElementById("nav-admin-accounts-badge");
          if (badge) badge.textContent = accountsCount;
        } else {
          adminNavTab.classList.add("hidden");
          if (this.currentTab === "admin-accounts" || this.currentTab === "admin-planner" || this.currentTab === "players") {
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

    compressAvatarImage(file, maxSize = 200) {
      return new Promise((resolve, reject) => {
        const useObjectUrl = typeof URL !== "undefined" && typeof URL.createObjectURL === "function";
        const img = new Image();
        let objectUrl = null;

        const cleanup = () => {
          if (objectUrl) {
            try { URL.revokeObjectURL(objectUrl); } catch (e) {}
            objectUrl = null;
          }
        };

        img.onload = () => {
          try {
            const srcW = img.naturalWidth || img.width;
            const srcH = img.naturalHeight || img.height;
            if (!srcW || !srcH) {
              cleanup();
              reject(new Error("Dimensioni immagine non valide."));
              return;
            }

            // Ritaglio quadrato centrato (coerente con object-cover degli avatar)
            const side = Math.min(srcW, srcH);
            const sx = Math.floor((srcW - side) / 2);
            const sy = Math.floor((srcH - side) / 2);
            const outSize = Math.min(maxSize, side);

            const canvas = document.createElement("canvas");
            canvas.width = outSize;
            canvas.height = outSize;
            const ctx = canvas.getContext("2d");
            if (!ctx) {
              cleanup();
              reject(new Error("Canvas non supportato dal browser."));
              return;
            }

            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, outSize, outSize);
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = "high";
            ctx.drawImage(img, sx, sy, side, side, 0, 0, outSize, outSize);

            let dataUrl = canvas.toDataURL("image/jpeg", 0.78);
            if (dataUrl.length > 45000) {
              dataUrl = canvas.toDataURL("image/jpeg", 0.6);
            }
            cleanup();
            resolve(dataUrl);
          } catch (err) {
            cleanup();
            reject(err);
          }
        };

        img.onerror = () => {
          cleanup();
          reject(new Error("Impossibile leggere il file immagine selezionato."));
        };

        if (useObjectUrl) {
          objectUrl = URL.createObjectURL(file);
          img.src = objectUrl;
        } else {
          const reader = new FileReader();
          reader.onload = (e) => { img.src = e.target.result; };
          reader.onerror = () => reject(new Error("Errore lettura file."));
          reader.readAsDataURL(file);
        }
      });
    }

    async handlePhotoUpload(event) {
      const file = event.target.files && event.target.files[0];
      if (!file) return;

      if (!file.type.startsWith("image/")) {
        alert("Seleziona un file immagine valido.");
        event.target.value = "";
        return;
      }

      try {
        const compressedDataUrl = await this.compressAvatarImage(file, 200);
        if (!this.user) return;
        this.user.photoUrl = compressedDataUrl;
        delete this.user.presetAvatar;
        this.renderAccountAvatarPreview();
        this.renderUserBadge();
        this.showToast("Foto ottimizzata e caricata! Clicca 'Salva Modifiche' per confermare.", "info");
      } catch (err) {
        console.warn("Errore compressione foto profilo:", err);
        alert("Impossibile elaborare l'immagine selezionata. Prova con un'altra foto (JPG o PNG).");
      } finally {
        event.target.value = "";
      }
    }

    removeAccountPhoto() {
      if (!this.user) return;
      delete this.user.photoUrl;
      delete this.user.presetAvatar;
      this.renderAccountAvatarPreview();
      this.renderUserBadge();
      this.showToast("Foto rimossa.", "info");
    }

    async handleSaveAccountProfile() {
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
        if (newPassword.length < 6) {
          alert("La nuova password deve contenere almeno 6 caratteri.");
          return;
        }
        if (newPassword !== confirmPassword) {
          alert("Le due password non corrispondono.");
          return;
        }
        if (this.auth && this.auth.currentUser && !this.auth.currentUser.isAnonymous) {
          try {
            await this.auth.currentUser.updatePassword(newPassword);
          } catch (err) {
            if (err && err.code === "auth/requires-recent-login") {
              alert("Per sicurezza, effettua nuovamente il login prima di cambiare la password.");
              return;
            }
            alert(`Impossibile aggiornare la password: ${err.message || err}`);
            return;
          }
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
      this.user.migratedToAuth = true;
      delete this.user.password;

      // Aggiorna accounts (senza password in chiaro)
      const accounts = this.loadAccounts();
      const emailKey = this.user.email.toLowerCase();
      accounts[emailKey] = {
        ...(accounts[emailKey] || {}),
        ...this.user,
        migratedToAuth: true
      };
      delete accounts[emailKey].password;
      this.saveAccounts(accounts);
      await this.pushSingleAccountToFirebase(emailKey, accounts[emailKey]);
      this.saveUser(this.user);

      // Sincronizza nell'elenco iscritti solo se admin (gli atleti non scrivono su state)
      if (this.isRealAdmin) {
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
          this.saveState(["players", "categoryGroups"]);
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
          this.saveState(["players", "categoryGroups"]);
        }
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

        if (!this.accountsSearchQuery || !this.accountsSearchQuery.trim()) return true;
        const q = this.accountsSearchQuery.toLowerCase().trim();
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
                <input type="text" id="accounts-search-input" value="${this.escapeHtml(this.accountsSearchQuery || '')}" placeholder="Cerca per nome, email o classifica..." class="w-full text-xs sm:text-sm pl-8 pr-3 py-2 border rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none">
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

      // Ricollega ricerca live accounts preservando focus e cursore
      const accSearch = document.getElementById("accounts-search-input");
      if (accSearch) {
        accSearch.addEventListener("input", (e) => {
          const cursorPos = e.target.selectionStart;
          this.accountsSearchQuery = e.target.value;
          this.renderAdminAccountsView(container);
          const newSearch = document.getElementById("accounts-search-input");
          if (newSearch) {
            newSearch.focus({ preventScroll: true });
            const pos = typeof cursorPos === "number" ? Math.min(cursorPos, newSearch.value.length) : newSearch.value.length;
            try { newSearch.setSelectionRange(pos, pos); } catch (err) {}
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
        const resetBtn = document.getElementById("admin-account-send-reset-btn");
        if (resetBtn) resetBtn.classList.remove("hidden");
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
          pwInput.placeholder = "Minimo 6 caratteri";
          pwInput.required = true;
        }
        const pwLabel = document.getElementById("admin-account-password-label");
        if (pwLabel) pwLabel.textContent = "Password Iniziale *";
        const pwHelp = document.getElementById("admin-account-password-help");
        if (pwHelp) pwHelp.classList.add("hidden");
        const resetBtn = document.getElementById("admin-account-send-reset-btn");
        if (resetBtn) resetBtn.classList.add("hidden");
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

    async sendPasswordResetFromAdmin() {
      if (!this.isAdmin || !this.auth) return;
      const email = (document.getElementById("admin-account-email-input")?.value || "").trim().toLowerCase();
      if (!email) {
        alert("Inserisci prima l'indirizzo email dell'account.");
        return;
      }
      try {
        await this.auth.sendPasswordResetEmail(email);
        this.showToast(`Email ufficiale di reset password inviata a ${email}!`, "success", 5000);
      } catch (err) {
        alert(`Impossibile inviare il reset email: ${err.message || err}`);
      }
    }

    // Salvataggio Account da parte dell'Admin (con controllo tassativo unicità email)
    async handleSaveAdminAccount() {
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
      if (!birthDate) {
        alert("Inserisci la data di nascita.");
        return;
      }

      const prevAcc = origEmail ? (this.accounts[origEmail] || {}) : {};
      if (!origEmail && (!password || password.length < 6)) {
        alert("La password iniziale deve contenere almeno 6 caratteri.");
        return;
      }
      if (origEmail && password && password.length < 6) {
        alert("La nuova password deve contenere almeno 6 caratteri.");
        return;
      }

      const accounts = this.loadAccounts();

      if (!origEmail && accounts[email]) {
        alert(`Errore: esiste già un account registrato con l'email "${email}".\n\nNon possono esistere due o più account con la stessa mail.`);
        return;
      }
      if (origEmail && email !== origEmail && accounts[email]) {
        alert(`Errore: l'email "${email}" appartiene già a un altro account registrato.\n\nNon possono esistere due o più account con la stessa mail.`);
        return;
      }

      let authUid = prevAcc.authUid || null;
      let migratedToAuth = !!prevAcc.migratedToAuth;
      let legacyPassword = prevAcc.password;

      if (!origEmail) {
        try {
          authUid = await this.createFirebaseAuthUserAsAdmin(email, password);
          migratedToAuth = true;
          legacyPassword = undefined;
        } catch (err) {
          if (err && err.code === "auth/email-already-in-use") {
            migratedToAuth = true;
            legacyPassword = undefined;
          } else {
            alert(`Errore creazione credenziali Firebase Auth: ${err.message || err}`);
            return;
          }
        }
      } else if (password) {
        const isOwn = this.user && this.user.email && this.user.email.toLowerCase() === email;
        if (isOwn && this.auth && this.auth.currentUser && !this.auth.currentUser.isAnonymous) {
          try {
            await this.auth.currentUser.updatePassword(password);
            migratedToAuth = true;
            legacyPassword = undefined;
          } catch (err) {
            alert(`Impossibile aggiornare la tua password: ${err.message || err}`);
            return;
          }
        } else if (!migratedToAuth) {
          try {
            authUid = await this.createFirebaseAuthUserAsAdmin(email, password);
            migratedToAuth = true;
            legacyPassword = undefined;
          } catch (err) {
            if (err && err.code === "auth/email-already-in-use") {
              alert("Questo account è già su Firebase Auth: usa il pulsante 'Invia email reset password ufficiale'.");
              return;
            }
            alert(`Errore aggiornamento credenziali: ${err.message || err}`);
            return;
          }
        } else {
          alert("Questo account è già protetto con Firebase Auth: per cambiare la password clicca 'Invia email reset password ufficiale'.");
          return;
        }
      }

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
        birthDate,
        ranking,
        category,
        role: isUserAdmin(email) ? "admin" : role,
        biometricsEnabled: prevAcc.biometricsEnabled ?? true,
        migratedToAuth
      };
      if (authUid) updatedAccount.authUid = authUid;
      if (migratedToAuth || !legacyPassword) {
        delete updatedAccount.password;
      } else {
        updatedAccount.password = legacyPassword;
      }

      accounts[email] = updatedAccount;
      this.saveAccounts(accounts);
      await this.pushSingleAccountToFirebase(email, updatedAccount);

      if (this.user && (this.user.email.toLowerCase() === origEmail || this.user.email.toLowerCase() === email)) {
        this.saveUser({ ...this.user, ...updatedAccount });
      }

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
        this.saveState(["players", "categoryGroups"]);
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
        this.saveState(["players", "categoryGroups"]);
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
          this.saveState(["players", "categoryGroups"]);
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
        this.saveState(["players", "categoryGroups"]);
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
      this.saveState(["players", "categoryGroups"]);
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
      this.saveState(["players", "categoryGroups"]);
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
        this.saveState(["players", "categoryGroups"]);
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
          let countMatches = 0;
          if (data.state && data.state.categoryGroups && typeof data.state.categoryGroups === "object") {
            Object.values(data.state.categoryGroups).forEach(cg => {
              if (cg && cg.single && Array.isArray(cg.single.matches)) {
                countMatches += cg.single.matches.length;
              }
            });
          }

          if (confirm(`Confermi il ripristino di questo backup?\n\n- Account trovati nel file: ${countAccounts}\n- Atleti nel torneo: ${countPlayers}\n- Incontri dei gironi: ${countMatches}\n\nI dati verranno integrati e sincronizzati con il cloud Firebase.`)) {
            // Unisci account (rimuovendo eventuali password in chiaro per account già migrati)
            if (data.accounts && typeof data.accounts === "object") {
              const currentAccounts = this.loadAccounts();
              const mergedAccounts = { ...currentAccounts };
              Object.entries(data.accounts).forEach(([em, acc]) => {
                if (!acc || !acc.email) return;
                const key = em.toLowerCase().trim();
                const cleanAcc = { ...(mergedAccounts[key] || {}), ...acc, email: key };
                if (cleanAcc.migratedToAuth) delete cleanAcc.password;
                mergedAccounts[key] = cleanAcc;
              });
              this.saveAccounts(mergedAccounts);
              if (this.pushAccountsToFirebase) {
                this.pushAccountsToFirebase(mergedAccounts);
              }
            }

            // Unisci dati completi del torneo (giocatori, gironi/partite, tabelloni multi-categoria, date weekend)
            if (data.state && typeof data.state === "object") {
              if (Array.isArray(data.state.players)) {
                const currentPlayers = Array.isArray(this.state.players) ? this.state.players : [];
                const playerMap = new Map();
                currentPlayers.forEach(p => playerMap.set(p.id || p.email || p.name, p));
                data.state.players.forEach(p => playerMap.set(p.id || p.email || p.name, p));
                this.state.players = Array.from(playerMap.values());
              }

              if (data.state.categoryGroups && typeof data.state.categoryGroups === "object") {
                if (!this.state.categoryGroups) this.state.categoryGroups = {};
                Object.entries(data.state.categoryGroups).forEach(([cat, incomingGroup]) => {
                  if (!incomingGroup || typeof incomingGroup !== "object") return;
                  const incSingle = incomingGroup.single || incomingGroup.sinner || incomingGroup.alcaraz;
                  if (!incSingle) return;
                  const curSingle = this.state.categoryGroups[cat]?.single || {
                    id: "single",
                    name: `Girone Unico (${cat})`,
                    playerIds: [],
                    matches: []
                  };
                  const matchMap = new Map();
                  (curSingle.matches || []).forEach(m => { if (m && m.id) matchMap.set(m.id, m); });
                  (incSingle.matches || []).forEach(m => { if (m && m.id) matchMap.set(m.id, m); });
                  const mergedPlayerIds = Array.from(new Set([
                    ...(curSingle.playerIds || []),
                    ...(incSingle.playerIds || [])
                  ]));
                  this.state.categoryGroups[cat] = {
                    single: {
                      ...curSingle,
                      ...incSingle,
                      id: "single",
                      playerIds: mergedPlayerIds,
                      matches: Array.from(matchMap.values())
                    }
                  };
                });
              }

              if (data.state.categoryBrackets && typeof data.state.categoryBrackets === "object") {
                this.state.categoryBrackets = {
                  ...(this.state.categoryBrackets || {}),
                  ...data.state.categoryBrackets
                };
              }

              if (data.state.bracket) {
                this.state.bracket = data.state.bracket;
              }
              if (data.state.tournament) {
                this.state.tournament = { ...(this.state.tournament || {}), ...data.state.tournament };
              }

              this.tournamentManager = new TournamentManager(this.state);
              this.saveState();
            }

            this.showToast("Backup completo importato e sincronizzato con successo!", "success");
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
                      <input type="password" id="account-page-newpassword-input" autocomplete="new-password" placeholder="Minimo 6 caratteri" minlength="6" class="w-full text-xs sm:text-sm pl-3 pr-9 py-2 border rounded-xl focus:ring-2 focus:ring-blue-500 bg-white">
                      <button type="button" onclick="app.togglePasswordVisibility('account-page-newpassword-input', this)" class="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 p-1 transition" title="Mostra/Nascondi password">
                        <svg class="w-3.5 h-3.5 eye-icon-show" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"/></svg>
                        <svg class="w-3.5 h-3.5 eye-icon-hide hidden text-blue-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l18 18"/></svg>
                      </button>
                    </div>
                  </div>
                  <div>
                    <label class="block text-[11px] font-semibold text-gray-700 mb-1">Conferma Nuova Password</label>
                    <div class="relative">
                      <input type="password" id="account-page-confirmpassword-input" autocomplete="new-password" placeholder="Ripeti nuova password" minlength="6" class="w-full text-xs sm:text-sm pl-3 pr-9 py-2 border rounded-xl focus:ring-2 focus:ring-blue-500 bg-white">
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
    }

  }

  Object.getOwnPropertyNames(AccountMethods.prototype).forEach(name => {
    if (name !== "constructor") {
      const desc = Object.getOwnPropertyDescriptor(AccountMethods.prototype, name);
      Object.defineProperty(App.prototype, name, desc);
    }
  });
})(typeof window !== "undefined" ? window : globalThis);
