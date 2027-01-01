// Torneo Momy - Modulo Disponibilità & Generazione Automatica Partite (Solo Admin) (v1.5.6)
(function (global) {
  const App = global.App;
  if (!App) return;

  const DEFAULT_START_TIME = "14:00";
  const DEFAULT_END_TIME = "19:00";
  const COURT_GRID_HOURS = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19];
  const COURT_GRID_SLOTS = [];
  COURT_GRID_HOURS.forEach(h => {
    const hh = String(h).padStart(2, "0");
    COURT_GRID_SLOTS.push(`${hh}:00`, `${hh}:30`);
  });

  // Strutture riscaldate del Momy Sport Village (stesso impianto di riscaldamento)
  const COURT_STRUCTURES = [
    { id: "dome-0-1", label: "Struttura 0–1 (Terra)", keys: ["c0", "c1"] },
    { id: "dome-3-4", label: "Struttura 3–4 (Greenset)", keys: ["c3", "c4"] },
    { id: "dome-5-6-7", label: "Struttura 5–6–7 (Terra)", keys: ["c5", "c6", "c7"] }
  ];

  class PlannerMethods {
    ensureAdminPlannerState() {
      if (!this.state) return null;
      if (!this.state.adminPlanner || typeof this.state.adminPlanner !== "object") {
        this.state.adminPlanner = {
          availability: {},
          courtAvailability: {},
          options: {
            allowTwoMatchesWeekend: false
          },
          draftMatches: [],
          unmatchedPlayers: [],
          generatedAt: null
        };
      }
      const p = this.state.adminPlanner;
      if (!p.availability || typeof p.availability !== "object") p.availability = {};
      if (!p.courtAvailability || typeof p.courtAvailability !== "object") p.courtAvailability = {};
      if (!p.options || typeof p.options !== "object") p.options = { allowTwoMatchesWeekend: false };
      if (!Array.isArray(p.draftMatches)) p.draftMatches = [];
      if (!Array.isArray(p.unmatchedPlayers)) p.unmatchedPlayers = [];
      return p;
    }

    getCourtGridKey(courtName) {
      const m = String(courtName || "").match(/(\d+)/);
      return m ? `c${m[1]}` : String(courtName || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    }

    getCourtFreeSlotSet(dateStr, courtName) {
      const planner = this.ensureAdminPlannerState();
      const key = this.getCourtGridKey(courtName);
      const raw = planner?.courtAvailability?.[dateStr]?.[key];
      const set = new Set();
      if (Array.isArray(raw)) {
        raw.forEach(t => { if (t) set.add(t); });
      } else if (raw && typeof raw === "object") {
        Object.values(raw).forEach(t => { if (t) set.add(t); });
      }
      return set;
    }

    setCourtFreeSlotSet(dateStr, courtName, slotSet) {
      const planner = this.ensureAdminPlannerState();
      if (!planner.courtAvailability[dateStr]) planner.courtAvailability[dateStr] = {};
      const key = this.getCourtGridKey(courtName);
      const arr = Array.from(slotSet || []).sort();
      if (arr.length > 0) {
        planner.courtAvailability[dateStr][key] = arr;
      } else {
        delete planner.courtAvailability[dateStr][key];
        if (Object.keys(planner.courtAvailability[dateStr]).length === 0) {
          delete planner.courtAvailability[dateStr];
        }
      }
    }

    getCourtFreeRanges(dateStr, courtName) {
      const set = this.getCourtFreeSlotSet(dateStr, courtName);
      if (set.size === 0) return [];
      const indices = [];
      COURT_GRID_SLOTS.forEach((slot, idx) => {
        if (set.has(slot)) indices.push(idx);
      });
      if (indices.length === 0) return [];

      const ranges = [];
      let startIdx = indices[0];
      let prevIdx = indices[0];
      for (let i = 1; i < indices.length; i++) {
        if (indices[i] === prevIdx + 1) {
          prevIdx = indices[i];
        } else {
          ranges.push({ startIdx, endIdx: prevIdx });
          startIdx = indices[i];
          prevIdx = indices[i];
        }
      }
      ranges.push({ startIdx, endIdx: prevIdx });

      return ranges.map(r => {
        const startTime = COURT_GRID_SLOTS[r.startIdx];
        const endMin = this.parseTimeToMinutes(COURT_GRID_SLOTS[r.endIdx], 540) + 30;
        const endTime = this.formatMinutesToTime(endMin);
        return `${startTime}–${endTime}`;
      });
    }

    getFreeCourtHalfHoursCount(dateStr = null, weekendDays = null) {
      const courts = this.getCourtsList();
      const dates = dateStr ? [dateStr] : (weekendDays || this.getPlannerWeekendDays()).map(d => d.date);
      let total = 0;
      dates.forEach(d => {
        courts.forEach(c => {
          total += this.getCourtFreeSlotSet(d, c.name).size;
        });
      });
      return total;
    }

    getPublishedCourtBookedSlots(dateStr) {
      const map = {}; // courtKey -> { slotTime: label }
      const published = this.getPublishedMatchesForDate(dateStr);
      published.forEach(item => {
        const m = item.match;
        if (!m || !m.court || !m.dateTime) return;
        const cKey = this.getCourtGridKey(m.court);
        if (!map[cKey]) map[cKey] = {};
        const dur = this.getMatchDurationMinutes(item.category);
        const startMin = this.parseTimeToMinutes(m.dateTime.split("T")[1] || "", 840);
        const p1 = this.tournamentManager.getPlayer(m.player1Id);
        const p2 = this.tournamentManager.getPlayer(m.player2Id);
        const l1 = p1 ? (p1.lastName || p1.name || "").split(" ")[0] : "";
        const l2 = p2 ? (p2.lastName || p2.name || "").split(" ")[0] : "";
        const label = (l1 && l2) ? `${l1} vs ${l2}` : "Torneo";
        for (let t = startMin; t < startMin + dur; t += 30) {
          const tStr = this.formatMinutesToTime(t);
          map[cKey][tStr] = label;
        }
      });
      return map;
    }

    setPlannerCourtGridDay(dateStr) {
      const scrollY = window.scrollY || window.pageYOffset || 0;
      this.plannerCourtGridDate = dateStr;
      this.plannerCourtSelectAnchor = null;
      this.renderAdminPlannerView();
      window.scrollTo({ top: scrollY, behavior: "instant" });
      requestAnimationFrame(() => window.scrollTo({ top: scrollY, behavior: "instant" }));
    }

    cancelPlannerCourtAnchor() {
      const scrollY = window.scrollY || window.pageYOffset || 0;
      this.plannerCourtSelectAnchor = null;
      this.renderAdminPlannerView();
      window.scrollTo({ top: scrollY, behavior: "instant" });
    }

    handleCourtGridSlotClick(dateStr, courtName, slotIdx) {
      if (!this.isAdmin || !dateStr || !courtName) return;
      const scrollY = window.scrollY || window.pageYOffset || 0;
      const bookedMap = this.getPublishedCourtBookedSlots(dateStr);
      const cKey = this.getCourtGridKey(courtName);
      const clickedSlot = COURT_GRID_SLOTS[slotIdx];
      if (!clickedSlot) return;

      if (bookedMap[cKey] && bookedMap[cKey][clickedSlot]) {
        this.showToast(`Slot già occupato da una partita pubblicata (${bookedMap[cKey][clickedSlot]}).`, "info");
        return;
      }

      const anchor = this.plannerCourtSelectAnchor;
      const slotSet = this.getCourtFreeSlotSet(dateStr, courtName);

      // Primo click (o cambio campo/giorno): imposta inizio selezione "Da → A"
      if (!anchor || anchor.dateStr !== dateStr || anchor.courtName !== courtName) {
        const isCurrentlyFree = slotSet.has(clickedSlot);
        this.plannerCourtSelectAnchor = {
          dateStr,
          courtName,
          slotIdx,
          mode: isCurrentlyFree ? "remove" : "add"
        };
        this.renderAdminPlannerView();
        window.scrollTo({ top: scrollY, behavior: "instant" });
        return;
      }

      // Secondo click sullo stesso campo: applica a tutto l'intervallo [from..to]
      const fromIdx = Math.min(anchor.slotIdx, slotIdx);
      const toIdx = Math.max(anchor.slotIdx, slotIdx);
      for (let i = fromIdx; i <= toIdx; i++) {
        const t = COURT_GRID_SLOTS[i];
        if (!t) continue;
        if (bookedMap[cKey] && bookedMap[cKey][t]) continue;
        if (anchor.mode === "add") {
          slotSet.add(t);
        } else {
          slotSet.delete(t);
        }
      }

      this.plannerCourtSelectAnchor = null;
      this.setCourtFreeSlotSet(dateStr, courtName, slotSet);
      this.saveState(["adminPlanner"]);
      window.scrollTo({ top: scrollY, behavior: "instant" });
      requestAnimationFrame(() => window.scrollTo({ top: scrollY, behavior: "instant" }));
    }

    applyCourtGridQuickRange(dateStr, courtName, startTime, endTime) {
      if (!this.isAdmin || !dateStr || !courtName) return;
      const scrollY = window.scrollY || window.pageYOffset || 0;
      const bookedMap = this.getPublishedCourtBookedSlots(dateStr);
      const cKey = this.getCourtGridKey(courtName);
      const slotSet = this.getCourtFreeSlotSet(dateStr, courtName);
      const startMin = this.parseTimeToMinutes(startTime, 840);
      const endMin = this.parseTimeToMinutes(endTime, 1140);

      for (let t = startMin; t < endMin; t += 30) {
        const tStr = this.formatMinutesToTime(t);
        if (bookedMap[cKey] && bookedMap[cKey][tStr]) continue;
        if (COURT_GRID_SLOTS.includes(tStr)) slotSet.add(tStr);
      }

      this.plannerCourtSelectAnchor = null;
      this.setCourtFreeSlotSet(dateStr, courtName, slotSet);
      this.saveState(["adminPlanner"]);
      window.scrollTo({ top: scrollY, behavior: "instant" });
      requestAnimationFrame(() => window.scrollTo({ top: scrollY, behavior: "instant" }));
    }

    clearCourtGridRow(dateStr, courtName) {
      if (!this.isAdmin || !dateStr || !courtName) return;
      const scrollY = window.scrollY || window.pageYOffset || 0;
      this.plannerCourtSelectAnchor = null;
      this.setCourtFreeSlotSet(dateStr, courtName, new Set());
      this.saveState(["adminPlanner"]);
      window.scrollTo({ top: scrollY, behavior: "instant" });
    }

    clearCourtGridDay(dateStr) {
      if (!this.isAdmin || !dateStr) return;
      const count = this.getFreeCourtHalfHoursCount(dateStr);
      if (count === 0) {
        this.showToast("Nessuno slot libero selezionato per questa giornata.", "info");
        return;
      }
      if (!confirm("Vuoi svuotare tutti gli slot liberi segnati per questa giornata?")) return;
      const planner = this.ensureAdminPlannerState();
      delete planner.courtAvailability[dateStr];
      this.plannerCourtSelectAnchor = null;
      this.saveState(["adminPlanner"]);
      this.showToast("Campi liberi della giornata azzerati.", "info");
    }

    getPlannerWeekendDays() {
      const allMatches = this.getAllMatches ? this.getAllMatches() : [];
      const { satDate, sunDate, extraDates } = this.getTournamentWeekendDates(allMatches);
      const days = [];
      if (satDate) {
        days.push({
          date: satDate,
          shortLabel: `Sab ${this.formatDayDate(satDate)}`,
          titleLabel: "Sabato",
          fullLabel: `Sabato ${this.formatDayDate(satDate)}`
        });
      }
      if (sunDate) {
        days.push({
          date: sunDate,
          shortLabel: `Dom ${this.formatDayDate(sunDate)}`,
          titleLabel: "Domenica",
          fullLabel: `Domenica ${this.formatDayDate(sunDate)}`
        });
      }
      (extraDates || []).forEach(dStr => {
        const title = this.getWeekdayTitleLabel(dStr);
        days.push({
          date: dStr,
          isExtra: true,
          shortLabel: `${title.slice(0, 3)} ${this.formatDayDate(dStr)}`,
          titleLabel: title,
          fullLabel: `${title} ${this.formatDayDate(dStr)}`
        });
      });
      days.sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")));
      return days;
    }

    parseTimeToMinutes(timeStr, fallback = 840) {
      if (!timeStr || typeof timeStr !== "string" || !timeStr.includes(":")) return fallback;
      const parts = timeStr.split(":");
      const h = parseInt(parts[0], 10);
      const m = parseInt(parts[1] || "0", 10);
      if (isNaN(h) || isNaN(m)) return fallback;
      return h * 60 + m;
    }

    formatMinutesToTime(totalMinutes) {
      const clamped = Math.max(0, Math.min(23 * 60 + 30, Math.round(totalMinutes)));
      const h = Math.floor(clamped / 60);
      const m = clamped % 60;
      return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
    }

    getTimeSlotOptions(minHour = 8, maxHour = 23) {
      const opts = [];
      for (let h = minHour; h <= maxHour; h++) {
        opts.push(`${String(h).padStart(2, "0")}:00`);
        if (h < maxHour) {
          opts.push(`${String(h).padStart(2, "0")}:30`);
        }
      }
      return opts;
    }

    getPlayerAvailabilityForDate(playerId, dateStr) {
      const planner = this.ensureAdminPlannerState();
      if (!planner || !playerId || !dateStr) return null;
      const entry = planner.availability[playerId];
      if (!entry || !entry.days || !entry.days[dateStr]) return null;
      const slot = entry.days[dateStr];
      if (!slot || slot.enabled === false) return null;
      return {
        enabled: true,
        start: slot.start || DEFAULT_START_TIME,
        end: slot.end || DEFAULT_END_TIME
      };
    }

    getAvailablePlayerCountForWeekend(weekendDays = null) {
      const planner = this.ensureAdminPlannerState();
      if (!planner) return 0;
      const days = weekendDays || this.getPlannerWeekendDays();
      const dateSet = new Set(days.map(d => d.date));
      const validPlayerIds = new Set(
        (this.state.players || [])
          .filter(p => p && TournamentManager.CATEGORIES.includes(this.tournamentManager.getPlayerCategory(p)))
          .map(p => p.id)
      );
      let count = 0;
      validPlayerIds.forEach(pid => {
        const entry = planner.availability[pid];
        if (entry && entry.days) {
          const hasDay = Object.entries(entry.days).some(([dStr, slot]) => dateSet.has(dStr) && slot && slot.enabled !== false);
          if (hasDay) count++;
        }
      });
      return count;
    }

    updatePlannerBadge() {
      const navBadge = document.getElementById("nav-admin-planner-badge");
      const mobileBadge = document.getElementById("mobile-admin-planner-badge");
      if (!this.isAdmin || this.viewAsUser) {
        if (navBadge) navBadge.classList.add("hidden");
        if (mobileBadge) mobileBadge.classList.add("hidden");
        return;
      }
      const planner = this.ensureAdminPlannerState();
      const draftCount = planner ? (planner.draftMatches || []).length : 0;
      const availCount = this.getAvailablePlayerCountForWeekend();
      const value = draftCount > 0 ? draftCount : availCount;

      if (value > 0) {
        if (navBadge) {
          navBadge.textContent = draftCount > 0 ? `${draftCount} bozze` : `${availCount}`;
          navBadge.className = draftCount > 0
            ? "bg-emerald-500 text-white font-black text-[10px] px-1.5 py-0.5 rounded-full shadow-sm"
            : "bg-amber-400 text-blue-950 font-black text-[10px] px-1.5 py-0.5 rounded-full shadow-sm";
          navBadge.classList.remove("hidden");
        }
        if (mobileBadge) {
          mobileBadge.textContent = String(value);
          mobileBadge.classList.remove("hidden");
        }
      } else {
        if (navBadge) navBadge.classList.add("hidden");
        if (mobileBadge) mobileBadge.classList.add("hidden");
      }
    }

    // ==========================================
    // GESTIONE INTERAZIONE DISPONIBILITÀ
    // ==========================================
    setPlannerSubTab(subTab) {
      if (subTab === "draft" || subTab === "courts" || subTab === "availability") {
        this.plannerSubTab = subTab;
      } else {
        this.plannerSubTab = "availability";
      }
      this.plannerCourtSelectAnchor = null;
      this.renderAdminPlannerView();
      this.scrollToTop();
    }

    setPlannerCategoryFilter(cat) {
      this.plannerCategoryFilter = cat || "all";
      this.renderAdminPlannerView();
    }

    setPlannerSortMode(sortMode) {
      this.plannerSortMode = sortMode || "standings";
      this.renderAdminPlannerView();
    }

    isPlayerDoubleMatchEnabled(playerId) {
      const planner = this.ensureAdminPlannerState();
      if (!planner || !playerId) return false;
      return !!(planner.availability[playerId] && planner.availability[playerId].allowDouble);
    }

    togglePlayerDoubleMatch(playerId) {
      if (!this.isAdmin || !playerId) return;
      const scrollY = window.scrollY || window.pageYOffset || 0;
      const planner = this.ensureAdminPlannerState();
      if (!planner.availability[playerId]) {
        planner.availability[playerId] = { days: {}, note: "", allowDouble: false };
      }
      planner.availability[playerId].allowDouble = !planner.availability[playerId].allowDouble;
      this.saveState(["adminPlanner"]);
      window.scrollTo({ top: scrollY, behavior: "instant" });
      requestAnimationFrame(() => window.scrollTo({ top: scrollY, behavior: "instant" }));
    }

    togglePlannerAllowTwoMatches(checked) {
      if (!this.isAdmin) return;
      const planner = this.ensureAdminPlannerState();
      planner.options.allowTwoMatchesWeekend = !!checked;
      this.saveState(["adminPlanner"]);
    }

    togglePlayerDayAvailability(playerId, dateStr) {
      if (!this.isAdmin || !playerId || !dateStr) return;
      const scrollY = window.scrollY || window.pageYOffset || 0;
      const planner = this.ensureAdminPlannerState();
      if (!planner.availability[playerId]) {
        planner.availability[playerId] = { days: {}, note: "" };
      }
      if (!planner.availability[playerId].days) {
        planner.availability[playerId].days = {};
      }

      const existing = planner.availability[playerId].days[dateStr];
      if (existing && existing.enabled !== false) {
        delete planner.availability[playerId].days[dateStr];
      } else {
        planner.availability[playerId].days[dateStr] = {
          enabled: true,
          start: DEFAULT_START_TIME,
          end: DEFAULT_END_TIME
        };
      }

      this.saveState(["adminPlanner"]);
      window.scrollTo({ top: scrollY, behavior: "instant" });
      requestAnimationFrame(() => window.scrollTo({ top: scrollY, behavior: "instant" }));
    }

    updatePlayerDayWindow(playerId, dateStr, field, value) {
      if (!this.isAdmin || !playerId || !dateStr) return;
      const scrollY = window.scrollY || window.pageYOffset || 0;
      const planner = this.ensureAdminPlannerState();
      if (!planner.availability[playerId]) {
        planner.availability[playerId] = { days: {}, note: "" };
      }
      if (!planner.availability[playerId].days) {
        planner.availability[playerId].days = {};
      }
      if (!planner.availability[playerId].days[dateStr]) {
        planner.availability[playerId].days[dateStr] = {
          enabled: true,
          start: DEFAULT_START_TIME,
          end: DEFAULT_END_TIME
        };
      }

      const slot = planner.availability[playerId].days[dateStr];
      slot[field] = value;

      // Garantisce che l'ora di fine sia successiva all'ora di inizio (almeno 60 min)
      const startMin = this.parseTimeToMinutes(slot.start, 840);
      let endMin = this.parseTimeToMinutes(slot.end, 1140);
      if (endMin <= startMin) {
        endMin = Math.min(23 * 60, startMin + 90);
        slot.end = this.formatMinutesToTime(endMin);
      }

      this.saveState(["adminPlanner"]);
      window.scrollTo({ top: scrollY, behavior: "instant" });
      requestAnimationFrame(() => window.scrollTo({ top: scrollY, behavior: "instant" }));
    }

    applyPlayerDayPreset(playerId, dateStr, startTime, endTime) {
      if (!this.isAdmin || !playerId || !dateStr) return;
      const scrollY = window.scrollY || window.pageYOffset || 0;
      const planner = this.ensureAdminPlannerState();
      if (!planner.availability[playerId]) {
        planner.availability[playerId] = { days: {}, note: "" };
      }
      if (!planner.availability[playerId].days) {
        planner.availability[playerId].days = {};
      }
      planner.availability[playerId].days[dateStr] = {
        enabled: true,
        start: startTime,
        end: endTime
      };
      this.saveState(["adminPlanner"]);
      window.scrollTo({ top: scrollY, behavior: "instant" });
      requestAnimationFrame(() => window.scrollTo({ top: scrollY, behavior: "instant" }));
    }

    updatePlayerAvailabilityNote(playerId, noteVal) {
      if (!this.isAdmin || !playerId) return;
      const planner = this.ensureAdminPlannerState();
      if (!planner.availability[playerId]) {
        planner.availability[playerId] = { days: {}, note: "" };
      }
      planner.availability[playerId].note = (noteVal || "").trim();
      this.saveState(["adminPlanner"]);
    }

    clearAllPlannerAvailability() {
      if (!this.isAdmin) return;
      const availCount = this.getAvailablePlayerCountForWeekend();
      if (availCount === 0) {
        this.showToast("Non ci sono disponibilità da azzerare.", "info");
        return;
      }
      if (!confirm(`Vuoi azzerare tutte le disponibilità segnate (${availCount} atleti) per preparare un nuovo fine settimana?`)) {
        return;
      }
      const planner = this.ensureAdminPlannerState();
      planner.availability = {};
      this.saveState(["adminPlanner"]);
      this.showToast("Disponibilità azzerate!", "info");
    }

    // ==========================================
    // MOTORE GENERAZIONE AUTOMATICA PARTITE (PARI LIVELLO)
    // ==========================================
    getPairMeetingStats(cat, p1Id, p2Id) {
      const group = this.state.categoryGroups?.[cat]?.single;
      const matches = group?.matches || [];
      let total = 0;
      let completed = 0;
      matches.forEach(m => {
        if ((m.player1Id === p1Id && m.player2Id === p2Id) || (m.player1Id === p2Id && m.player2Id === p1Id)) {
          total++;
          if (m.status === "completato") completed++;
        }
      });
      return { total, completed };
    }

    getPublishedMatchesForDate(dateStr) {
      const all = this.getAllMatches ? this.getAllMatches() : [];
      return all.filter(item => item.match && item.match.dateTime && item.match.dateTime.substring(0, 10) === dateStr);
    }

    intervalsOverlap(startA, endA, startB, endB) {
      return startA < endB && startB < endA;
    }

    getValidStartTimesForPair(p1Id, p2Id, dateStr, slot1, slot2, durationMin, busyByPlayerDate) {
      const startMin = Math.max(this.parseTimeToMinutes(slot1.start, 840), this.parseTimeToMinutes(slot2.start, 840));
      const endMin = Math.min(this.parseTimeToMinutes(slot1.end, 1140), this.parseTimeToMinutes(slot2.end, 1140));
      if (endMin - startMin < durationMin) return [];

      const busy1 = busyByPlayerDate[`${p1Id}|${dateStr}`] || [];
      const busy2 = busyByPlayerDate[`${p2Id}|${dateStr}`] || [];
      const candidates = [];

      // Arrotonda allo slot da 30 minuti successivo se necessario
      const firstSlot = Math.ceil(startMin / 30) * 30;
      for (let t = firstSlot; t + durationMin <= endMin; t += 30) {
        const tEnd = t + durationMin;
        const clash1 = busy1.some(b => this.intervalsOverlap(t, tEnd, b.start, b.end));
        const clash2 = busy2.some(b => this.intervalsOverlap(t, tEnd, b.start, b.end));
        if (!clash1 && !clash2) {
          candidates.push(t);
        }
      }
      return candidates;
    }

    // Risolve l'abbinamento globale ottimo: MASSIMO numero di partite, poi MINIMO costo (pari livello + preferenza sfide nuove)
    solveOptimalCategoryMatching(playerIds, edgeMatrix) {
      const n = playerIds.length;
      if (n < 2) return [];

      // 1. Ricerca esatta con branch-and-bound per N <= 14 (massimo 14 giocatori per categoria -> < 2ms)
      if (n <= 14) {
        let bestCount = 0;
        let bestCost = Infinity;
        let bestPairs = [];
        const used = new Array(n).fill(false);
        const currentPairs = [];

        const dfs = (startIdx, currentCount, currentCost) => {
          // Trova il primo giocatore libero >= startIdx
          let i = startIdx;
          while (i < n && used[i]) i++;

          if (i >= n) {
            if (currentCount > bestCount || (currentCount === bestCount && currentCost < bestCost)) {
              bestCount = currentCount;
              bestCost = currentCost;
              bestPairs = currentPairs.slice();
            }
            return;
          }

          // Conta quanti giocatori liberi restano per pruning (bound superiore al numero di coppie)
          let remainingFree = 0;
          for (let k = i; k < n; k++) {
            if (!used[k]) remainingFree++;
          }
          const maxPossibleCount = currentCount + Math.floor(remainingFree / 2);
          if (maxPossibleCount < bestCount) return;
          if (maxPossibleCount === bestCount && currentCost >= bestCost) return;

          // Raccogli vicini liberi di i ordinati per costo crescente (trova subito ottimi bound!)
          const neighbors = [];
          for (let j = i + 1; j < n; j++) {
            if (!used[j] && edgeMatrix[i][j]) {
              neighbors.push({ j, edge: edgeMatrix[i][j] });
            }
          }
          neighbors.sort((a, b) => a.edge.cost - b.edge.cost);

          // Prova ad abbinare i con ciascun vicino j
          used[i] = true;
          for (let idx = 0; idx < neighbors.length; idx++) {
            const { j, edge } = neighbors[idx];
            used[j] = true;
            currentPairs.push({ i, j, edge });
            dfs(i + 1, currentCount + 1, currentCost + edge.cost);
            currentPairs.pop();
            used[j] = false;
          }
          used[i] = false;

          // Prova anche a lasciare i non abbinato (solo se si può comunque raggiungere >= bestCount)
          const maxWithoutI = currentCount + Math.floor((remainingFree - 1) / 2);
          if (maxWithoutI >= bestCount) {
            dfs(i + 1, currentCount, currentCost);
          }
        };

        dfs(0, 0, 0);
        return bestPairs.map(p => p.edge);
      }

      // 2. Per N > 14: euristica minimum-degree + ottimizzazione locale 2-opt sugli scambi di coppie
      const used = new Array(n).fill(false);
      const pairs = [];
      while (true) {
        // Scegli il nodo libero con meno vicini disponibili (e >= 1) per massimizzare la cardinalità
        let chosen = -1;
        let minDeg = Infinity;
        for (let i = 0; i < n; i++) {
          if (used[i]) continue;
          let deg = 0;
          for (let j = 0; j < n; j++) {
            if (i !== j && !used[j] && edgeMatrix[i][j]) deg++;
          }
          if (deg > 0 && deg < minDeg) {
            minDeg = deg;
            chosen = i;
          }
        }
        if (chosen === -1) break;

        let bestJ = -1;
        let bestCost = Infinity;
        for (let j = 0; j < n; j++) {
          if (j !== chosen && !used[j] && edgeMatrix[chosen][j]) {
            if (edgeMatrix[chosen][j].cost < bestCost) {
              bestCost = edgeMatrix[chosen][j].cost;
              bestJ = j;
            }
          }
        }
        if (bestJ === -1) break;
        used[chosen] = true;
        used[bestJ] = true;
        pairs.push({ i: chosen, j: bestJ, edge: edgeMatrix[chosen][bestJ] });
      }

      // Miglioramento 2-opt: scambia (a,b)+(c,d) in (a,c)+(b,d) o (a,d)+(b,c) se riduce il costo totale
      let improved = true;
      let guard = 0;
      while (improved && guard < 100) {
        improved = false;
        guard++;
        for (let pA = 0; pA < pairs.length; pA++) {
          for (let pB = pA + 1; pB < pairs.length; pB++) {
            const { i: a, j: b, edge: eAB } = pairs[pA];
            const { i: c, j: d, edge: eCD } = pairs[pB];
            const curCost = eAB.cost + eCD.cost;

            const eAC = edgeMatrix[a][c];
            const eBD = edgeMatrix[b][d];
            if (eAC && eBD && (eAC.cost + eBD.cost + 0.001 < curCost)) {
              pairs[pA] = { i: a, j: c, edge: eAC };
              pairs[pB] = { i: b, j: d, edge: eBD };
              improved = true;
              continue;
            }

            const eAD = edgeMatrix[a][d];
            const eBC = edgeMatrix[b][c];
            if (eAD && eBC && (eAD.cost + eBC.cost + 0.001 < curCost)) {
              pairs[pA] = { i: a, j: d, edge: eAD };
              pairs[pB] = { i: b, j: c, edge: eBC };
              improved = true;
            }
          }
        }
      }

      return pairs.map(p => p.edge);
    }

    pickBestStartTimeForMatch(dateStr, validStarts, durationMin, slotLoadMap) {
      if (!validStarts || validStarts.length === 0) return DEFAULT_START_TIME;
      let bestStart = validStarts[0];
      let bestLoad = Infinity;

      validStarts.forEach(t => {
        let maxLoad = 0;
        for (let s = t; s < t + durationMin; s += 30) {
          const load = slotLoadMap[`${dateStr}|${s}`] || 0;
          if (load > maxLoad) maxLoad = load;
        }
        // A parità di carico preferisce orari leggermente più centrali/comodi (prima del tramonto)
        if (maxLoad < bestLoad) {
          bestLoad = maxLoad;
          bestStart = t;
        }
      });

      for (let s = bestStart; s < bestStart + durationMin; s += 30) {
        slotLoadMap[`${dateStr}|${s}`] = (slotLoadMap[`${dateStr}|${s}`] || 0) + 1;
      }
      return this.formatMinutesToTime(bestStart);
    }

    getCourtStructure(courtName) {
      const key = this.getCourtGridKey(courtName);
      return COURT_STRUCTURES.find(s => s.keys.includes(key)) || null;
    }

    getSlotHeatingInfo(dateStr, courtName, slotMin, freeCourtSlotsByDate, activeCourtSlotsByDate, hasConfiguredFreeCourts) {
      const structure = this.getCourtStructure(courtName);
      if (!structure) return { level: 0, confirmedSiblings: 0, hasAdjacentConfirmed: false, structureSize: 1 };
      const myKey = this.getCourtGridKey(courtName);
      const myIdx = structure.keys.indexOf(myKey);
      const courtsList = this.getCourtsList();

      let confirmedSiblings = 0;
      let unmarkedSiblings = 0;
      let hasAdjacentConfirmed = false;

      for (let i = 0; i < structure.keys.length; i++) {
        const sibKey = structure.keys[i];
        if (sibKey === myKey) continue;
        const sibCourt = courtsList.find(c => this.getCourtGridKey(c.name) === sibKey);
        if (!sibCourt) continue;
        const isAdjacent = myIdx !== -1 && Math.abs(i - myIdx) === 1;

        // 1. Un campo fratello ha già una partita del torneo (pubblicata o bozza appena piazzata) -> riscaldamento CONFERMATO
        const activeSet = activeCourtSlotsByDate[dateStr]?.[sibCourt.name];
        if (activeSet && activeSet.has(slotMin)) {
          confirmedSiblings++;
          if (isAdjacent) hasAdjacentConfirmed = true;
          continue;
        }

        // 2. Nella griglia Wansport compilata, controlliamo il campo fratello
        if (hasConfiguredFreeCourts) {
          const sibFreeSet = freeCourtSlotsByDate[dateStr]?.[sibCourt.name];
          const wasConfigured = freeCourtSlotsByDate._configuredByDate?.[dateStr]?.has(sibCourt.name)
            || (sibFreeSet && sibFreeSet.size > 0);
          if (wasConfigured) {
            // Il campo fratello ha fasce libere segnate in questa giornata: se NON è libero in questa mezz'ora, è una prenotazione Wansport CONFERMATA!
            if (!sibFreeSet || !sibFreeSet.has(slotMin)) {
              confirmedSiblings++;
              if (isAdjacent) hasAdjacentConfirmed = true;
            }
          } else {
            // Campo fratello senza nessuna fascia libera segnata (potrebbe essere tutto pieno oppure non compilato dall'admin)
            unmarkedSiblings++;
          }
        }
      }

      const level = confirmedSiblings > 0 ? 2 : (unmarkedSiblings > 0 ? 1 : 0);
      return { level, confirmedSiblings, hasAdjacentConfirmed, structureSize: structure.keys.length };
    }

    isStructureHeatedAtSlot(dateStr, courtName, slotMin, freeCourtSlotsByDate, activeCourtSlotsByDate, hasConfiguredFreeCourts) {
      const info = this.getSlotHeatingInfo(dateStr, courtName, slotMin, freeCourtSlotsByDate, activeCourtSlotsByDate, hasConfiguredFreeCourts);
      return info.level === 2;
    }

    evaluateCourtWindowScore(dateStr, courtName, startMin, durationMin, freeCourtSlotsByDate, activeCourtSlotsByDate, slotLoadMap, hasConfiguredFreeCourts) {
      const set = freeCourtSlotsByDate[dateStr]?.[courtName];
      if (!set || set.size === 0) return null;

      for (let t = startMin; t < startMin + durationMin; t += 30) {
        if (!set.has(t)) return null;
      }

      const totalHalfHours = durationMin / 30;
      let confirmedHeatedHalfHours = 0;
      let likelyHeatedHalfHours = 0;
      let adjacentConfirmedHalfHours = 0;
      let extraSiblingsSum = 0;
      let structureSize = 1;
      let maxSlotLoad = 0;

      for (let t = startMin; t < startMin + durationMin; t += 30) {
        const hInfo = this.getSlotHeatingInfo(dateStr, courtName, t, freeCourtSlotsByDate, activeCourtSlotsByDate, hasConfiguredFreeCourts);
        structureSize = hInfo.structureSize;
        if (hInfo.level === 2) {
          confirmedHeatedHalfHours++;
          if (hInfo.hasAdjacentConfirmed) adjacentConfirmedHalfHours++;
          if (hInfo.confirmedSiblings > 1) {
            extraSiblingsSum += (hInfo.confirmedSiblings - 1);
          }
        } else if (hInfo.level === 1) {
          likelyHeatedHalfHours++;
        }
        const load = slotLoadMap[`${dateStr}|${t}`] || 0;
        if (load > maxSlotLoad) maxSlotLoad = load;
      }

      // Calcola i buchi residui a sinistra e a destra nel blocco libero contiguo
      let blockStart = startMin;
      while (set.has(blockStart - 30)) blockStart -= 30;
      let blockEnd = startMin + durationMin;
      while (set.has(blockEnd)) blockEnd += 30;
      const blockLen = blockEnd - blockStart;
      const leftGap = startMin - blockStart;
      const rightGap = blockEnd - (startMin + durationMin);

      // Controlla se l'inizio/fine del match si allinea esattamente con l'inizio della fascia riscaldata confermata (es. Campo 7 prenotato 15–17 -> Campo 6 alle 15:00!)
      const prevInfo = this.getSlotHeatingInfo(dateStr, courtName, startMin - 30, freeCourtSlotsByDate, activeCourtSlotsByDate, hasConfiguredFreeCourts);
      const firstInfo = this.getSlotHeatingInfo(dateStr, courtName, startMin, freeCourtSlotsByDate, activeCourtSlotsByDate, hasConfiguredFreeCourts);
      const alignsWithHeatedStart = (firstInfo.level === 2 && prevInfo.level < 2);

      // 1. PRIORITÀ MASSIMA: coprire buchi di riscaldamento CONFERMATI (240 pt/mezz'ora fredda, 70 pt/mezz'ora incerta)
      const coldHalfHours = totalHalfHours - confirmedHeatedHalfHours - likelyHeatedHalfHours;
      let score = coldHalfHours * 240 + likelyHeatedHalfHours * 70;

      // Bonus per strutture più grandi (es. 5-6-7 ha 3 campi sotto lo stesso riscaldamento!), campo adiacente di fianco e più campi fratelli già accesi
      if (confirmedHeatedHalfHours > 0) {
        if (structureSize >= 3) score -= 12;
        if (adjacentConfirmedHalfHours >= confirmedHeatedHalfHours) score -= 10;
        score -= extraSiblingsSum * 12;
        if (alignsWithHeatedStart) score -= 15;
      }

      // Leggera preferenza per campi appartenenti alle 3 strutture riscaldate rispetto a campo autonomo
      if (this.getCourtStructure(courtName)) {
        score -= 5;
      }

      // 2. PRIORITÀ RIEMPIMENTO BUCHI & ZERO MEZZ'ORE ORFANE (peso calibrato così non scavalca MAI il riscaldamento confermato)
      if (leftGap === 0 && rightGap === 0) {
        // Incastrato al millimetro in un buco esatto!
        score -= 90;
      } else if (durationMin === 90 && blockLen === 120 && (leftGap === 0 || rightGap === 0)) {
        // Partita da 1h30 in un buco da 2h (es. di fianco a prenotazione da 2h): miglior incastro possibile, non penalizzare i 30m inevitabili!
        score -= 10;
      } else {
        if (leftGap === 30) score += 85;
        if (rightGap === 30) score += 85;
        // Evita di bucare il centro di un blocco lungo se non serve
        if (leftGap > 0 && rightGap > 0) score += 25;
      }

      // Allineamento all'ora intera (:00) quando il blocco inizia a :00
      if (blockStart % 60 === 0 && startMin % 60 !== 0) {
        score += 25;
      }

      // Best-fit: a parità di copertura riscaldamento, riempi prima i buchi più stretti
      score += (blockLen / 60) * 2;
      // Piccolo tie-breaker sul carico complessivo e leggera preferenza per orari pomeridiani leggermente anticipati (es. 15:00 prima delle 16:00)
      score += maxSlotLoad * 1.5;
      score += ((startMin - 540) / 60) * 0.5;

      return {
        courtName,
        startMin,
        durationMin,
        score,
        heatedHalfHours: confirmedHeatedHalfHours,
        totalHalfHours,
        heatingCovered: confirmedHeatedHalfHours > 0 && confirmedHeatedHalfHours >= Math.ceil(totalHalfHours / 2),
        exactFit: leftGap === 0 && rightGap === 0
      };
    }

    findFreeCourtsForWindow(dateStr, startMin, durationMin, freeCourtSlotsByDate, activeCourtSlotsByDate = {}, slotLoadMap = {}, hasConfiguredFreeCourts = true) {
      const courtsMap = freeCourtSlotsByDate[dateStr];
      if (!courtsMap) return [];
      const courtsList = this.getCourtsList();
      const valid = [];

      courtsList.forEach(c => {
        const res = this.evaluateCourtWindowScore(
          dateStr,
          c.name,
          startMin,
          durationMin,
          freeCourtSlotsByDate,
          activeCourtSlotsByDate,
          slotLoadMap,
          hasConfiguredFreeCourts
        );
        if (res) valid.push(res);
      });

      valid.sort((a, b) => a.score - b.score);
      return valid;
    }

    generateAutomaticWeekendDraft() {
      if (!this.isAdmin) return;
      const planner = this.ensureAdminPlannerState();
      const weekendDays = this.getPlannerWeekendDays();
      const weekendDateList = weekendDays.map(d => d.date);

      if (weekendDateList.length === 0) {
        this.showToast("Imposta prima le date del weekend nel Calendario.", "warning");
        return;
      }

      const allowTwo = !!(planner.options && planner.options.allowTwoMatchesWeekend);

      // Stato occupazioni calendario ufficiale del weekend
      const slotLoadMap = {};
      const busyByPlayerDate = {};
      const alreadyPairedThisWeekend = new Set();
      const weekendDateSet = new Set(weekendDateList);

      // Mappa slot liberi (da griglia Wansport) e slot attivi (partite ufficiali + bozze piazzate) per riscaldamento
      const freeCourtSlotsByDate = {};
      freeCourtSlotsByDate._configuredByDate = {};
      const activeCourtSlotsByDate = {};
      let totalConfiguredCourtSlots = 0;
      const courtsList = this.getCourtsList();
      weekendDateList.forEach(dStr => {
        freeCourtSlotsByDate[dStr] = {};
        freeCourtSlotsByDate._configuredByDate[dStr] = new Set();
        activeCourtSlotsByDate[dStr] = {};
        courtsList.forEach(c => {
          const slotStrSet = this.getCourtFreeSlotSet(dStr, c.name);
          const minSet = new Set();
          slotStrSet.forEach(tStr => {
            minSet.add(this.parseTimeToMinutes(tStr, 840));
          });
          freeCourtSlotsByDate[dStr][c.name] = minSet;
          if (minSet.size > 0) freeCourtSlotsByDate._configuredByDate[dStr].add(c.name);
          activeCourtSlotsByDate[dStr][c.name] = new Set();
          totalConfiguredCourtSlots += minSet.size;
        });
      });
      const hasConfiguredFreeCourts = totalConfiguredCourtSlots > 0;

      const registerBusy = (pid, dateStr, startMin, endMin) => {
        const key = `${pid}|${dateStr}`;
        if (!busyByPlayerDate[key]) busyByPlayerDate[key] = [];
        busyByPlayerDate[key].push({ start: startMin, end: endMin });
      };

      const allPublished = this.getAllMatches ? this.getAllMatches() : [];
      allPublished.forEach(item => {
        const m = item.match;
        if (!m || !m.dateTime) return;
        const dStr = m.dateTime.substring(0, 10);
        if (!weekendDateSet.has(dStr)) return;
        const dur = this.getMatchDurationMinutes(item.category);
        const startMin = this.parseTimeToMinutes(m.dateTime.split("T")[1] || "", 840);
        const endMin = startMin + dur;
        for (let s = startMin; s < endMin; s += 30) {
          slotLoadMap[`${dStr}|${s}`] = (slotLoadMap[`${dStr}|${s}`] || 0) + 1;
          if (m.court && freeCourtSlotsByDate[dStr]) {
            courtsList.forEach(c => {
              if (this.isSameCourt(c.name, m.court)) {
                freeCourtSlotsByDate[dStr][c.name].delete(s);
                activeCourtSlotsByDate[dStr][c.name].add(s);
              }
            });
          }
        }
        if (m.player1Id) registerBusy(m.player1Id, dStr, startMin, endMin);
        if (m.player2Id) registerBusy(m.player2Id, dStr, startMin, endMin);
        if (m.player1Id && m.player2Id) {
          alreadyPairedThisWeekend.add([m.player1Id, m.player2Id].sort().join("|"));
        }
      });

      // =====================================================
      // FASE 1: ACCOPPIAMENTO OTTIMALE GIOCATORI (PARI LIVELLO)
      // =====================================================
      const pendingMatches = [];
      const unmatched = [];
      let totalAvailable = 0;

      TournamentManager.CATEGORIES.forEach(cat => {
        const durationMin = this.getMatchDurationMinutes(cat);
        const standings = this.tournamentManager.getGroupStandings("single", cat);
        const statsById = {};
        standings.forEach((s, idx) => {
          statsById[s.player.id] = {
            player: s.player,
            rankPos: idx + 1,
            points: s.points,
            played: s.played,
            diff: s.diff,
            fitpWeight: this.tournamentManager.getRankingWeight(s.player.ranking)
          };
        });

        const availPlayers = standings
          .map(s => s.player)
          .filter(p => weekendDateList.some(dStr => !!this.getPlayerAvailabilityForDate(p.id, dStr)));

        totalAvailable += availPlayers.length;
        if (availPlayers.length === 0) return;

        const buildEdgeMatrix = (candidates, excludePairSet, restrictDaySetByPlayer = null) => {
          const m = candidates.length;
          const matrix = Array.from({ length: m }, () => new Array(m).fill(null));

          for (let i = 0; i < m; i++) {
            for (let j = i + 1; j < m; j++) {
              const p1 = candidates[i];
              const p2 = candidates[j];
              const pairKey = [p1.id, p2.id].sort().join("|");
              if (excludePairSet.has(pairKey)) continue;

              const st1 = statsById[p1.id];
              const st2 = statsById[p2.id];
              const rankDiff = Math.abs(st1.rankPos - st2.rankPos);
              const pointsDiff = Math.abs(st1.points - st2.points);
              const fitpDiff = (st1.played === 0 && st2.played === 0)
                ? Math.abs(st1.fitpWeight - st2.fitpWeight) / 40
                : 0;

              const meetingStats = this.getPairMeetingStats(cat, p1.id, p2.id);
              const prevMeetings = meetingStats.total;

              const levelCost = rankDiff * 12 + pointsDiff * 2.5 + fitpDiff;
              const repeatPenalty = prevMeetings === 0 ? 0 : (8 + (prevMeetings - 1) * 14);
              const lowPlayedBonus = (st1.played === 0 || st2.played === 0) ? -2 : 0;

              const validDays = [];
              let anyDayHasCourt = false;
              for (let dIdx = 0; dIdx < weekendDateList.length; dIdx++) {
                const dStr = weekendDateList[dIdx];
                if (restrictDaySetByPlayer) {
                  if (restrictDaySetByPlayer[p1.id] && restrictDaySetByPlayer[p1.id].has(dStr)) continue;
                  if (restrictDaySetByPlayer[p2.id] && restrictDaySetByPlayer[p2.id].has(dStr)) continue;
                }
                const s1 = this.getPlayerAvailabilityForDate(p1.id, dStr);
                const s2 = this.getPlayerAvailabilityForDate(p2.id, dStr);
                if (!s1 || !s2) continue;

                const validStarts = this.getValidStartTimesForPair(p1.id, p2.id, dStr, s1, s2, durationMin, busyByPlayerDate);
                if (validStarts.length === 0) continue;

                let hasCourt = false;
                if (hasConfiguredFreeCourts) {
                  hasCourt = validStarts.some(t =>
                    this.findFreeCourtsForWindow(dStr, t, durationMin, freeCourtSlotsByDate, activeCourtSlotsByDate, slotLoadMap, true).length > 0
                  );
                  if (hasCourt) anyDayHasCourt = true;
                }
                validDays.push({ date: dStr, validStarts, hasCourt });
              }

              if (validDays.length === 0) continue;

              const noCourtPenalty = (hasConfiguredFreeCourts && !anyDayHasCourt) ? 25 : 0;
              const totalCost = Math.max(0.1, levelCost + repeatPenalty + lowPlayedBonus + noCourtPenalty);
              const edge = {
                category: cat,
                durationMin,
                player1Id: p1.id,
                player2Id: p2.id,
                validDays,
                rank1: st1.rankPos,
                rank2: st2.rankPos,
                levelDiff: rankDiff,
                previousMeetings: prevMeetings,
                cost: totalCost
              };
              matrix[i][j] = edge;
              matrix[j][i] = edge;
            }
          }
          return matrix;
        };

        const catPairedSet = new Set(alreadyPairedThisWeekend);
        const matrix1 = buildEdgeMatrix(availPlayers, catPairedSet, null);
        const chosenEdges1 = this.solveOptimalCategoryMatching(availPlayers.map(p => p.id), matrix1);

        const matchCountByPlayer = {};
        const provisionalDayByPlayer = {};
        availPlayers.forEach(p => {
          matchCountByPlayer[p.id] = 0;
          provisionalDayByPlayer[p.id] = new Set();
        });

        chosenEdges1.forEach(e => {
          pendingMatches.push({ ...e, pass: 1 });
          matchCountByPlayer[e.player1Id]++;
          matchCountByPlayer[e.player2Id]++;
          catPairedSet.add([e.player1Id, e.player2Id].sort().join("|"));
          if (e.validDays.length === 1) {
            provisionalDayByPlayer[e.player1Id].add(e.validDays[0].date);
            provisionalDayByPlayer[e.player2Id].add(e.validDays[0].date);
          }
        });

        // PASSO 2 (opzionale): fino a 2 partite nel weekend per chi ha il tasto "2x" attivo (o opzione globale attiva)
        const canPlayerPlayTwo = (pid) => allowTwo || this.isPlayerDoubleMatchEnabled(pid);
        const getPlayerTotalAvailMinutes = (pid) => {
          return weekendDateList.reduce((sum, dStr) => {
            const slot = this.getPlayerAvailabilityForDate(pid, dStr);
            if (!slot) return sum;
            const s = this.parseTimeToMinutes(slot.start, 840);
            const e = this.parseTimeToMinutes(slot.end, 1140);
            return sum + Math.max(0, e - s);
          }, 0);
        };

        const hasAnyDoubleCandidate = availPlayers.some(p =>
          canPlayerPlayTwo(p.id) &&
          matchCountByPlayer[p.id] < 2 &&
          getPlayerTotalAvailMinutes(p.id) >= durationMin * 2
        );

        if (hasAnyDoubleCandidate) {
          const secondPassPool = availPlayers.filter(p => {
            if (matchCountByPlayer[p.id] === 0) return true; // Priorità a chi è rimasto fuori al Passo 1
            if (matchCountByPlayer[p.id] >= 2) return false;
            return canPlayerPlayTwo(p.id) && getPlayerTotalAvailMinutes(p.id) >= durationMin * 2;
          });
          if (secondPassPool.length >= 2) {
            const matrix2 = buildEdgeMatrix(secondPassPool, catPairedSet, null);
            // Leggero bonus di priorità per includere eventuali giocatori rimasti fuori (matchCount === 0)
            for (let i = 0; i < secondPassPool.length; i++) {
              for (let j = i + 1; j < secondPassPool.length; j++) {
                const edge = matrix2[i][j];
                if (!edge) continue;
                const unmatchedInEdge = (matchCountByPlayer[edge.player1Id] === 0 ? 1 : 0) + (matchCountByPlayer[edge.player2Id] === 0 ? 1 : 0);
                if (unmatchedInEdge > 0) {
                  edge.cost = Math.max(0.1, edge.cost - unmatchedInEdge * 30);
                }
              }
            }
            const chosenEdges2 = this.solveOptimalCategoryMatching(secondPassPool.map(p => p.id), matrix2);
            chosenEdges2.forEach(e => {
              pendingMatches.push({ ...e, pass: 2 });
              matchCountByPlayer[e.player1Id]++;
              matchCountByPlayer[e.player2Id]++;
              catPairedSet.add([e.player1Id, e.player2Id].sort().join("|"));
            });
          }
        }

        availPlayers.forEach(p => {
          if (matchCountByPlayer[p.id] === 0) {
            const reason = availPlayers.length < 2
              ? "Unico atleta disponibile nella categoria"
              : (availPlayers.length % 2 === 1
                  ? "Numero dispari di atleti disponibili o orario non compatibile"
                  : "Nessuna fascia oraria in comune con gli altri disponibili");
            unmatched.push({ playerId: p.id, category: cat, reason });
          }
        });
      });

      if (totalAvailable < 2) {
        this.showToast("Segna almeno 2 atleti disponibili nella stessa categoria prima di generare.", "warning");
        return;
      }

      // =====================================================
      // FASE 2: PIAZZAMENTO INTELLIGENTE SU CAMPI & ORARI
      // 1) Coppie consecutive 1h30 + 1h30 = 3h tonde
      // 2) Riempimento buchi di riscaldamento (strutture 0-1, 3-4, 5-6-7)
      // 3) Zero mezz'ore orfane
      // =====================================================
      const generatedDrafts = [];
      const playerScheduledDays = {}; // pid -> Set(dateStr)
      const canPlayerPlayTwoGlobal = (pid) => allowTwo || this.isPlayerDoubleMatchEnabled(pid);

      const getSameDayRepeatPenalty = (matchObj, dateStr) => {
        let pen = 0;
        if (playerScheduledDays[matchObj.player1Id] && playerScheduledDays[matchObj.player1Id].has(dateStr)) pen += 120;
        if (playerScheduledDays[matchObj.player2Id] && playerScheduledDays[matchObj.player2Id].has(dateStr)) pen += 120;
        return pen;
      };

      const canMatchPlayAt = (matchObj, dateStr, startMin) => {
        const p1 = matchObj.player1Id;
        const p2 = matchObj.player2Id;
        if (playerScheduledDays[p1] && playerScheduledDays[p1].has(dateStr) && !canPlayerPlayTwoGlobal(p1)) return false;
        if (playerScheduledDays[p2] && playerScheduledDays[p2].has(dateStr) && !canPlayerPlayTwoGlobal(p2)) return false;
        const s1 = this.getPlayerAvailabilityForDate(p1, dateStr);
        const s2 = this.getPlayerAvailabilityForDate(p2, dateStr);
        if (!s1 || !s2) return false;
        const starts = this.getValidStartTimesForPair(p1, p2, dateStr, s1, s2, matchObj.durationMin, busyByPlayerDate);
        return starts.includes(startMin);
      };

      const getFreshValidStartsByDay = (matchObj) => {
        const result = [];
        const p1 = matchObj.player1Id;
        const p2 = matchObj.player2Id;
        weekendDateList.forEach(dStr => {
          if (playerScheduledDays[p1] && playerScheduledDays[p1].has(dStr) && !canPlayerPlayTwoGlobal(p1)) return;
          if (playerScheduledDays[p2] && playerScheduledDays[p2].has(dStr) && !canPlayerPlayTwoGlobal(p2)) return;
          const s1 = this.getPlayerAvailabilityForDate(p1, dStr);
          const s2 = this.getPlayerAvailabilityForDate(p2, dStr);
          if (!s1 || !s2) return;
          const starts = this.getValidStartTimesForPair(p1, p2, dStr, s1, s2, matchObj.durationMin, busyByPlayerDate);
          if (starts.length > 0) {
            result.push({ date: dStr, starts, sameDayPenalty: getSameDayRepeatPenalty(matchObj, dStr) });
          }
        });
        // Preferisci giorni in cui i giocatori non hanno già una partita
        result.sort((a, b) => a.sameDayPenalty - b.sameDayPenalty);
        return result;
      };

      const commitPlacedMatch = (matchObj, dateStr, startMin, courtName, meta = {}) => {
        const dur = matchObj.durationMin;
        registerBusy(matchObj.player1Id, dateStr, startMin, startMin + dur);
        registerBusy(matchObj.player2Id, dateStr, startMin, startMin + dur);
        if (!playerScheduledDays[matchObj.player1Id]) playerScheduledDays[matchObj.player1Id] = new Set();
        if (!playerScheduledDays[matchObj.player2Id]) playerScheduledDays[matchObj.player2Id] = new Set();
        playerScheduledDays[matchObj.player1Id].add(dateStr);
        playerScheduledDays[matchObj.player2Id].add(dateStr);

        for (let s = startMin; s < startMin + dur; s += 30) {
          slotLoadMap[`${dateStr}|${s}`] = (slotLoadMap[`${dateStr}|${s}`] || 0) + 1;
          if (courtName && freeCourtSlotsByDate[dateStr]?.[courtName]) {
            freeCourtSlotsByDate[dateStr][courtName].delete(s);
          }
          if (courtName && activeCourtSlotsByDate[dateStr]?.[courtName]) {
            activeCourtSlotsByDate[dateStr][courtName].add(s);
          }
        }

        generatedDrafts.push({
          id: `draft-${Date.now()}-${Math.floor(Math.random() * 1000000)}`,
          category: matchObj.category,
          player1Id: matchObj.player1Id,
          player2Id: matchObj.player2Id,
          date: dateStr,
          time: this.formatMinutesToTime(startMin),
          court: courtName || "",
          rank1: matchObj.rank1,
          rank2: matchObj.rank2,
          levelDiff: matchObj.levelDiff,
          previousMeetings: matchObj.previousMeetings,
          heatingCovered: !!meta.heatingCovered,
          paired90: !!meta.paired90
        });
      };

      // --- FASE 2A: Accoppia le partite da 1h30 (Pre Ag. U12 + Pre Agonistica) in blocchi consecutivi da 3h tonde ---
      const pool90 = pendingMatches.filter(m => m.durationMin === 90);
      const pool60 = pendingMatches.filter(m => m.durationMin !== 90);
      const placed90 = new Set();

      if (hasConfiguredFreeCourts) {
        while (pool90.length - placed90.size >= 2) {
          let bestTandem = null;

          for (let a = 0; a < pool90.length; a++) {
            if (placed90.has(a)) continue;
            const mA = pool90[a];
            const daysA = getFreshValidStartsByDay(mA);

            for (let b = 0; b < pool90.length; b++) {
              if (b === a || placed90.has(b)) continue;
              const mB = pool90[b];
              // Evita che uno stesso giocatore giochi due partite nella coppia consecutiva sullo stesso giorno
              if (
                mA.player1Id === mB.player1Id || mA.player1Id === mB.player2Id ||
                mA.player2Id === mB.player1Id || mA.player2Id === mB.player2Id
              ) continue;

              for (let dIdx = 0; dIdx < daysA.length; dIdx++) {
                const { date: dStr, starts: startsA } = daysA[dIdx];
                for (let sIdx = 0; sIdx < startsA.length; sIdx++) {
                  const t0 = startsA[sIdx];
                  const t1 = t0 + 90;
                  if (!canMatchPlayAt(mB, dStr, t1)) continue;

                  // Cerca il miglior campo libero per 180 minuti continui [t0, t0+180)
                  const courtCandidates = this.findFreeCourtsForWindow(
                    dStr, t0, 180, freeCourtSlotsByDate, activeCourtSlotsByDate, slotLoadMap, true
                  );
                  if (courtCandidates.length === 0) continue;

                  const top = courtCandidates[0];
                  // Piccolo bonus extra se i 2 match della coppia sono della stessa categoria (comodo per i maestri!)
                  const sameCatBonus = (mA.category === mB.category) ? -4 : 0;
                  const sameDayPen = getSameDayRepeatPenalty(mA, dStr) + getSameDayRepeatPenalty(mB, dStr);
                  const tandemScore = top.score + sameCatBonus + sameDayPen;

                  if (!bestTandem || tandemScore < bestTandem.score) {
                    bestTandem = {
                      idxA: a,
                      idxB: b,
                      date: dStr,
                      t0,
                      t1,
                      courtName: top.courtName,
                      heatingCovered: top.heatingCovered,
                      score: tandemScore
                    };
                  }
                }
              }
            }
          }

          if (!bestTandem) break;

          // Calcola copertura riscaldamento individuale per ciascuno dei 2 match nella coppia
          const evalA = this.evaluateCourtWindowScore(
            bestTandem.date, bestTandem.courtName, bestTandem.t0, 90,
            freeCourtSlotsByDate, activeCourtSlotsByDate, slotLoadMap, true
          );
          const evalB = this.evaluateCourtWindowScore(
            bestTandem.date, bestTandem.courtName, bestTandem.t1, 90,
            freeCourtSlotsByDate, activeCourtSlotsByDate, slotLoadMap, true
          );
          commitPlacedMatch(pool90[bestTandem.idxA], bestTandem.date, bestTandem.t0, bestTandem.courtName, {
            heatingCovered: evalA ? evalA.heatingCovered : bestTandem.heatingCovered,
            paired90: true
          });
          commitPlacedMatch(pool90[bestTandem.idxB], bestTandem.date, bestTandem.t1, bestTandem.courtName, {
            heatingCovered: evalB ? evalB.heatingCovered : bestTandem.heatingCovered,
            paired90: true
          });
          placed90.add(bestTandem.idxA);
          placed90.add(bestTandem.idxB);
        }
      }

      // Funzione comune per piazzare i match singoli rimasti (prima i 90m dispari, poi i 60m SAT)
      const placeRemainingMatches = (list) => {
        const placedIdx = new Set();

        while (placedIdx.size < list.length) {
          let bestGlobal = null;
          let fallbackIdx = -1;

          for (let i = 0; i < list.length; i++) {
            if (placedIdx.has(i)) continue;
            if (fallbackIdx === -1) fallbackIdx = i;
            const mObj = list[i];
            const dayOptions = getFreshValidStartsByDay(mObj);

            if (hasConfiguredFreeCourts) {
              dayOptions.forEach(({ date: dStr, starts }) => {
                starts.forEach(t => {
                  const courtCandidates = this.findFreeCourtsForWindow(
                    dStr, t, mObj.durationMin, freeCourtSlotsByDate, activeCourtSlotsByDate, slotLoadMap, true
                  );
                  if (courtCandidates.length === 0) return;
                  const top = courtCandidates[0];
                  // Leggera priorità a chi ha meno opzioni di orario così non resta incastrato fuori
                  const urgencyBonus = dayOptions.reduce((sum, x) => sum + x.starts.length, 0) * 0.5;
                  const sameDayPen = getSameDayRepeatPenalty(mObj, dStr);
                  const totalScore = top.score + urgencyBonus + sameDayPen;
                  if (!bestGlobal || totalScore < bestGlobal.score) {
                    bestGlobal = {
                      idx: i,
                      date: dStr,
                      startMin: t,
                      courtName: top.courtName,
                      heatingCovered: top.heatingCovered,
                      score: totalScore
                    };
                  }
                });
              });
            }
          }

          if (bestGlobal) {
            commitPlacedMatch(list[bestGlobal.idx], bestGlobal.date, bestGlobal.startMin, bestGlobal.courtName, {
              heatingCovered: bestGlobal.heatingCovered,
              paired90: false
            });
            placedIdx.add(bestGlobal.idx);
          } else {
            // Nessun campo libero rimasto (o griglia campi vuota): piazza comunque con il miglior orario libero
            const mObj = list[fallbackIdx];
            const dayOptions = getFreshValidStartsByDay(mObj);
            if (dayOptions.length > 0) {
              const chosenDay = dayOptions[0];
              const timeStr = this.pickBestStartTimeForMatch(chosenDay.date, chosenDay.starts, mObj.durationMin, slotLoadMap);
              const startMin = this.parseTimeToMinutes(timeStr, 840);
              commitPlacedMatch(mObj, chosenDay.date, startMin, "", { heatingCovered: false, paired90: false });
            } else if (mObj.validDays && mObj.validDays.length > 0) {
              const d0 = mObj.validDays[0];
              const t0 = d0.validStarts[0] || 840;
              commitPlacedMatch(mObj, d0.date, t0, "", { heatingCovered: false, paired90: false });
            }
            placedIdx.add(fallbackIdx);
          }
        }
      };

      // --- FASE 2B: Eventuali partite 1h30 rimaste singole (es. la 3ª su 3) ---
      const remaining90 = pool90.filter((_, idx) => !placed90.has(idx));
      if (remaining90.length > 0) {
        placeRemainingMatches(remaining90);
      }

      // --- FASE 2C: Tutte le partite da 1h (SAT) — riempiono i buchi di riscaldamento e gli spazi rimasti ---
      if (pool60.length > 0) {
        placeRemainingMatches(pool60);
      }

      // Ricalcola la copertura riscaldamento finale su tutte le bozze (così se 2 match del torneo si affiancano nella stessa struttura, entrambi mostrano il badge)
      generatedDrafts.forEach(d => {
        if (!d.court) {
          d.heatingCovered = false;
          return;
        }
        const dur = this.getMatchDurationMinutes(d.category);
        const startMin = this.parseTimeToMinutes(d.time, 840);
        const totalHalfHours = dur / 30;
        let heatedHalfHours = 0;
        for (let t = startMin; t < startMin + dur; t += 30) {
          if (this.isStructureHeatedAtSlot(d.date, d.court, t, freeCourtSlotsByDate, activeCourtSlotsByDate, hasConfiguredFreeCourts)) {
            heatedHalfHours++;
          }
        }
        d.heatingCovered = heatedHalfHours > 0 && heatedHalfHours >= Math.ceil(totalHalfHours / 2);
      });

      // Ordina le bozze per data, ora e campo/categoria
      generatedDrafts.sort((a, b) => {
        const dtA = `${a.date}T${a.time}`;
        const dtB = `${b.date}T${b.time}`;
        if (dtA !== dtB) return dtA.localeCompare(dtB);
        if (a.court !== b.court) return (a.court || "zzz").localeCompare(b.court || "zzz");
        return a.category.localeCompare(b.category);
      });

      planner.draftMatches = generatedDrafts;
      planner.unmatchedPlayers = unmatched;
      planner.generatedAt = new Date().toISOString();
      this.plannerSubTab = "draft";

      this.saveState(["adminPlanner"]);
      this.scrollToTop();
      const autoCourtsCount = generatedDrafts.filter(d => !!d.court).length;
      const heatedCount = generatedDrafts.filter(d => d.heatingCovered).length;
      const pairedCount = Math.floor(generatedDrafts.filter(d => d.paired90).length / 2);
      const summaryParts = [];
      if (hasConfiguredFreeCourts) {
        summaryParts.push(`${autoCourtsCount}/${generatedDrafts.length} campi assegnati`);
        if (heatedCount > 0) summaryParts.push(`${heatedCount} su riscaldamento attivo`);
        if (pairedCount > 0) summaryParts.push(`${pairedCount} ${pairedCount === 1 ? 'coppia' : 'coppie'} 1h30+1h30`);
      }
      this.showToast(
        generatedDrafts.length > 0
          ? (summaryParts.length > 0
              ? `Generate ${generatedDrafts.length} partite (${summaryParts.join(', ')})!`
              : `Generate ${generatedDrafts.length} partite in bozza! Supervisionale e scegli i campi prima di pubblicare.`)
          : "Nessun accoppiamento compatibile trovato con gli orari selezionati.",
        generatedDrafts.length > 0 ? "success" : "warning",
        5000
      );
    }

    // ==========================================
    // SUPERVISIONE BOZZA & CONTROLLO CONFLITTI
    // ==========================================
    getDraftConflicts(draftMatches) {
      const conflicts = {}; // draftId -> string[]
      const addConflict = (id, msg) => {
        if (!conflicts[id]) conflicts[id] = [];
        if (!conflicts[id].includes(msg)) conflicts[id].push(msg);
      };

      const allPublished = this.getAllMatches ? this.getAllMatches() : [];

      (draftMatches || []).forEach((d, idx) => {
        if (!d) return;
        const durA = this.getMatchDurationMinutes(d.category);
        const startA = this.parseTimeToMinutes(d.time, 840);
        const endA = startA + durA;

        if (!d.player1Id || !d.player2Id) {
          addConflict(d.id, "Seleziona entrambi i giocatori");
        } else if (d.player1Id === d.player2Id) {
          addConflict(d.id, "Stesso giocatore su entrambi i lati");
        }

        // 1. Conflitti con altre partite della bozza
        for (let j = idx + 1; j < draftMatches.length; j++) {
          const other = draftMatches[j];
          if (!other || other.date !== d.date) continue;
          const durB = this.getMatchDurationMinutes(other.category);
          const startB = this.parseTimeToMinutes(other.time, 840);
          const endB = startB + durB;

          if (!this.intervalsOverlap(startA, endA, startB, endB)) continue;

          if (d.court && other.court && this.isSameCourt(d.court, other.court)) {
            addConflict(d.id, `Campo ${d.court.split(' ')[1] || ''} occupato da altra bozza`);
            addConflict(other.id, `Campo ${other.court.split(' ')[1] || ''} occupato da altra bozza`);
          }

          const playersA = [d.player1Id, d.player2Id].filter(Boolean);
          const playersB = [other.player1Id, other.player2Id].filter(Boolean);
          const sharedPlayer = playersA.find(pid => playersB.includes(pid));
          if (sharedPlayer) {
            const pObj = this.tournamentManager.getPlayer(sharedPlayer);
            const pName = pObj ? pObj.name : "Atleta";
            addConflict(d.id, `${pName} ha un altro match sovrapposto in bozza`);
            addConflict(other.id, `${pName} ha un altro match sovrapposto in bozza`);
          }
        }

        // 2. Conflitti con partite già pubblicate nel calendario ufficiale
        allPublished.forEach(item => {
          const m = item.match;
          if (!m || !m.dateTime) return;
          if (m.dateTime.substring(0, 10) !== d.date) return;
          const durB = this.getMatchDurationMinutes(item.category);
          const startB = this.parseTimeToMinutes(m.dateTime.split("T")[1] || "", 840);
          const endB = startB + durB;
          if (!this.intervalsOverlap(startA, endA, startB, endB)) return;

          if (d.court && m.court && this.isSameCourt(d.court, m.court)) {
            addConflict(d.id, `${d.court} già occupato nel calendario ufficiale`);
          }
          const playersA = [d.player1Id, d.player2Id].filter(Boolean);
          const playersB = [m.player1Id, m.player2Id].filter(Boolean);
          const sharedPlayer = playersA.find(pid => playersB.includes(pid));
          if (sharedPlayer) {
            const pObj = this.tournamentManager.getPlayer(sharedPlayer);
            const pName = pObj ? pObj.name : "Atleta";
            addConflict(d.id, `${pName} gioca già a quest'ora in calendario`);
          }
        });
      });

      return conflicts;
    }

    recomputeDraftMatchMetadata(draft) {
      if (!draft) return;
      const standings = this.tournamentManager.getGroupStandings("single", draft.category);
      const r1 = standings.findIndex(s => s.player.id === draft.player1Id);
      const r2 = standings.findIndex(s => s.player.id === draft.player2Id);
      draft.rank1 = r1 !== -1 ? r1 + 1 : null;
      draft.rank2 = r2 !== -1 ? r2 + 1 : null;
      draft.levelDiff = (draft.rank1 && draft.rank2) ? Math.abs(draft.rank1 - draft.rank2) : null;
      const meeting = (draft.player1Id && draft.player2Id)
        ? this.getPairMeetingStats(draft.category, draft.player1Id, draft.player2Id)
        : { total: 0 };
      draft.previousMeetings = meeting.total;
    }

    updateDraftMatchField(draftId, field, value) {
      if (!this.isAdmin) return;
      const scrollY = window.scrollY || window.pageYOffset || 0;
      const planner = this.ensureAdminPlannerState();
      const draft = planner.draftMatches.find(d => d.id === draftId);
      if (!draft) return;

      draft[field] = value;
      if (field === "category") {
        draft.player1Id = "";
        draft.player2Id = "";
      }
      if (field === "date" || field === "time" || field === "court" || field === "category") {
        draft.heatingCovered = false;
        draft.paired90 = false;
      }
      if (field === "player1Id" || field === "player2Id" || field === "category") {
        this.recomputeDraftMatchMetadata(draft);
      }

      this.saveState(["adminPlanner"]);
      window.scrollTo({ top: scrollY, behavior: "instant" });
      requestAnimationFrame(() => window.scrollTo({ top: scrollY, behavior: "instant" }));
    }

    removeDraftMatch(draftId) {
      if (!this.isAdmin) return;
      const scrollY = window.scrollY || window.pageYOffset || 0;
      const planner = this.ensureAdminPlannerState();
      planner.draftMatches = planner.draftMatches.filter(d => d.id !== draftId);
      this.saveState(["adminPlanner"]);
      window.scrollTo({ top: scrollY, behavior: "instant" });
      this.showToast("Partita rimossa dalla bozza.", "info");
    }

    addManualDraftMatch(category = null, prefillP1Id = "") {
      if (!this.isAdmin) return;
      const planner = this.ensureAdminPlannerState();
      const weekendDays = this.getPlannerWeekendDays();
      const cat = (category && TournamentManager.CATEGORIES.includes(category)) ? category : "Pre Agonistica U12";
      const defaultDate = weekendDays[0] ? weekendDays[0].date : this.formatIsoDateLocal(new Date());

      const newDraft = {
        id: `draft-${Date.now()}-${Math.floor(Math.random() * 100000)}`,
        category: cat,
        player1Id: prefillP1Id || "",
        player2Id: "",
        date: defaultDate,
        time: DEFAULT_START_TIME,
        court: "",
        rank1: null,
        rank2: null,
        levelDiff: null,
        previousMeetings: 0
      };
      this.recomputeDraftMatchMetadata(newDraft);
      planner.draftMatches.push(newDraft);
      this.plannerSubTab = "draft";
      this.saveState(["adminPlanner"]);
      this.showToast("Riga aggiunta in bozza: scegli giocatori, orario e campo.", "info");
    }

    clearDraftMatches() {
      if (!this.isAdmin) return;
      const planner = this.ensureAdminPlannerState();
      if (planner.draftMatches.length === 0) return;
      if (!confirm(`Vuoi svuotare tutte le ${planner.draftMatches.length} partite in bozza? (Le disponibilità segnate rimarranno salvate.)`)) {
        return;
      }
      planner.draftMatches = [];
      planner.unmatchedPlayers = [];
      planner.generatedAt = null;
      this.saveState(["adminPlanner"]);
      this.showToast("Bozza svuotata.", "info");
    }

    publishDraftMatchesToCalendar() {
      if (!this.isAdmin) return;
      const planner = this.ensureAdminPlannerState();
      const drafts = planner.draftMatches || [];
      if (drafts.length === 0) {
        this.showToast("Nessuna partita in bozza da pubblicare.", "warning");
        return;
      }

      const invalid = drafts.filter(d => !d.player1Id || !d.player2Id || d.player1Id === d.player2Id || !d.date || !d.time);
      if (invalid.length > 0) {
        this.showToast(`Ci sono ${invalid.length} partite incomplete (giocatori o orario mancanti). Completale o rimuovile prima di pubblicare.`, "error", 5000);
        return;
      }

      const conflicts = this.getDraftConflicts(drafts);
      const conflictCount = Object.keys(conflicts).length;
      const missingCourts = drafts.filter(d => !d.court).length;

      let warnings = "";
      if (conflictCount > 0) {
        warnings += `\n⚠️ ATTENZIONE: ${conflictCount} ${conflictCount === 1 ? 'partita ha' : 'partite hanno'} un conflitto di campo o giocatore!`;
      }
      if (missingCourts > 0) {
        warnings += `\n• ${missingCourts} ${missingCourts === 1 ? 'partita non ha' : 'partite non hanno'} ancora un campo scelto (verranno pubblicate con "Campo da definire").`;
      }

      const ok = confirm(
        `Vuoi pubblicare ${drafts.length} ${drafts.length === 1 ? 'partita' : 'partite'} nel Calendario Ufficiale del Torneo Momy?${warnings}\n\n` +
        `Una volta pubblicate saranno subito visibili a tutti gli atleti e alle famiglie.`
      );
      if (!ok) return;

      let publishedCount = 0;
      let firstDateTime = null;

      drafts.forEach(d => {
        const dateTime = `${d.date}T${d.time}`;
        if (!firstDateTime) firstDateTime = dateTime;
        const court = d.court || "Campo da definire";
        const created = this.tournamentManager.createManualMatch(
          d.category,
          d.player1Id,
          d.player2Id,
          dateTime,
          court,
          "Girone Unico"
        );
        if (created) publishedCount++;
      });

      planner.draftMatches = [];
      planner.unmatchedPlayers = [];
      planner.generatedAt = null;

      if (firstDateTime) {
        this.alignScheduleViewToMatch(firstDateTime);
      }

      this.saveState(["categoryGroups", "adminPlanner"]);
      this.switchTab("schedule");
      this.showToast(`Pubblicate ${publishedCount} partite nel Calendario Ufficiale!`, "success", 4500);
    }

    togglePlannerPlayerEditor(playerId) {
      const scrollY = window.scrollY || window.pageYOffset || 0;
      this.plannerEditingPlayerId = (this.plannerEditingPlayerId === playerId) ? null : playerId;
      this.renderAdminPlannerView();
      window.scrollTo({ top: scrollY, behavior: "instant" });
      requestAnimationFrame(() => window.scrollTo({ top: scrollY, behavior: "instant" }));
    }

    togglePlannerCategorySection(cat) {
      const scrollY = window.scrollY || window.pageYOffset || 0;
      if (!this.plannerCollapsedCats) this.plannerCollapsedCats = {};
      this.plannerCollapsedCats[cat] = !this.plannerCollapsedCats[cat];
      this.renderAdminPlannerView();
      window.scrollTo({ top: scrollY, behavior: "instant" });
      requestAnimationFrame(() => window.scrollTo({ top: scrollY, behavior: "instant" }));
    }

    // ==========================================
    // RENDER SEZIONE ADMIN: DISPONIBILITÀ & GENERA
    // ==========================================
    renderAdminPlannerView() {
      const container = document.getElementById("admin-planner-container");
      if (!container) return;

      if (!this.isAdmin || this.viewAsUser) {
        container.innerHTML = `
          <div class="bg-white rounded-2xl border border-gray-200 p-8 text-center text-gray-500 shadow-sm">
            <h3 class="font-bold text-gray-900 text-base mb-1">Accesso Riservato</h3>
            <p class="text-xs text-gray-500">Questa sezione è riservata esclusivamente alla Direzione del Torneo.</p>
          </div>
        `;
        return;
      }

      const planner = this.ensureAdminPlannerState();
      const weekendDays = this.getPlannerWeekendDays();
      const subTab = this.plannerSubTab || ((planner.draftMatches || []).length > 0 ? "draft" : "availability");
      const catFilter = this.plannerCategoryFilter || "all";
      const sortMode = this.plannerSortMode || "standings";
      const searchQuery = this.plannerSearchQuery || "";

      const availCountTotal = this.getAvailablePlayerCountForWeekend(weekendDays);
      const draftCount = (planner.draftMatches || []).length;
      const freeCourtHours = this.getFreeCourtHalfHoursCount(null, weekendDays) / 2;
      const freeCourtHoursLabel = Number.isInteger(freeCourtHours) ? `${freeCourtHours}h` : `${freeCourtHours.toFixed(1)}h`;

      const { satDate, sunDate, extraDates } = this.getTournamentWeekendDates(this.getAllMatches ? this.getAllMatches() : []);

      let html = `
        <div class="space-y-3.5">
          <!-- Barra Superiore Compatta con Date Attive & + Giorno Extra -->
          <div class="bg-gradient-to-r from-slate-950 via-blue-950 to-indigo-950 rounded-2xl px-4 py-3.5 sm:px-5 sm:py-4 text-white shadow-md border border-yellow-400/70 space-y-3">
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div class="min-w-0">
                <div class="flex items-center gap-2 flex-wrap">
                  <span class="bg-yellow-400 text-blue-950 text-[9.5px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full">Solo Admin</span>
                  <span class="text-[11px] text-blue-200 font-semibold">${weekendDays.length} ${weekendDays.length === 1 ? 'giorno attivo' : 'giorni attivi'}</span>
                </div>
                <h2 class="text-base sm:text-lg font-black tracking-tight mt-0.5">Disponibilità, Campi &amp; Genera</h2>
              </div>

              <div class="flex items-center gap-2 flex-wrap flex-shrink-0">
                <button type="button" onclick="app.toggleAddExtraDayPicker()" class="${this.showAddExtraDayPicker ? 'bg-yellow-400 text-blue-950 border-yellow-300' : 'bg-white/10 hover:bg-white/20 text-yellow-300 border-yellow-400/50'} font-black text-xs px-3 py-2 rounded-xl border transition cursor-pointer">
                  ${this.showAddExtraDayPicker ? '✕ Chiudi Extra' : '+ Giorno Extra'}
                </button>
                <button type="button" onclick="app.switchTab('schedule')" class="bg-white/10 hover:bg-white/20 text-blue-100 font-semibold text-xs px-3 py-2 rounded-xl border border-white/15 transition cursor-pointer">
                  Date Weekend
                </button>
                <button type="button" onclick="app.generateAutomaticWeekendDraft()" class="bg-yellow-400 hover:bg-yellow-300 text-blue-950 font-black text-xs px-4 py-2 rounded-xl shadow transition cursor-pointer flex items-center gap-1.5">
                  <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M13 10V3L4 14h7v7l9-11h-7z"/></svg>
                  <span>Genera Bozza (${availCountTotal})</span>
                </button>
              </div>
            </div>

            <!-- Pillole Giorni Attivi Sincronizzati col Calendario -->
            <div class="flex items-center gap-1.5 flex-wrap pt-2 border-t border-white/10">
              ${weekendDays.map(d => `
                <span class="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-lg ${d.isExtra ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/40' : 'bg-white/10 text-blue-100 border border-white/15'}">
                  <span>${this.escapeHtml(d.fullLabel)}</span>
                  ${d.isExtra ? `<button type="button" onclick="app.removeExtraWeekendDate('${d.date}')" title="Rimuovi ${this.escapeHtml(d.titleLabel)}" class="w-4 h-4 rounded bg-white/15 hover:bg-rose-500 text-white text-[10px] font-black inline-flex items-center justify-center cursor-pointer">✕</button>` : ''}
                </span>
              `).join('')}
            </div>

            ${this.showAddExtraDayPicker && typeof this.renderAddExtraDayPanelHtml === "function"
              ? this.renderAddExtraDayPanelHtml(satDate, sunDate, extraDates)
              : ''}
          </div>

          <!-- Switcher 3 Passaggi Compatto -->
          <div class="bg-white rounded-xl border border-gray-200 shadow-2xs p-1.5 grid grid-cols-3 gap-1">
            <button type="button" onclick="app.setPlannerSubTab('availability')" class="py-2 px-2 rounded-lg text-[11px] sm:text-xs font-black transition cursor-pointer flex items-center justify-center gap-1.5 ${subTab === 'availability' ? 'bg-blue-950 text-yellow-300 shadow-xs' : 'text-gray-600 hover:bg-gray-100'}">
              <span class="truncate">1. Giocatori</span>
              <span class="text-[10px] px-1.5 py-0.2 rounded-full flex-shrink-0 ${subTab === 'availability' ? 'bg-yellow-400 text-blue-950' : 'bg-gray-200 text-gray-700'}">${availCountTotal}</span>
            </button>
            <button type="button" onclick="app.setPlannerSubTab('courts')" class="py-2 px-2 rounded-lg text-[11px] sm:text-xs font-black transition cursor-pointer flex items-center justify-center gap-1.5 ${subTab === 'courts' ? 'bg-blue-950 text-yellow-300 shadow-xs' : 'text-gray-600 hover:bg-gray-100'}">
              <span class="truncate">2. Campi</span>
              <span class="text-[10px] px-1.5 py-0.2 rounded-full flex-shrink-0 ${freeCourtHours > 0 ? (subTab === 'courts' ? 'bg-emerald-400 text-slate-950' : 'bg-emerald-600 text-white') : 'bg-gray-200 text-gray-600'}">${freeCourtHoursLabel}</span>
            </button>
            <button type="button" onclick="app.setPlannerSubTab('draft')" class="py-2 px-2 rounded-lg text-[11px] sm:text-xs font-black transition cursor-pointer flex items-center justify-center gap-1.5 ${subTab === 'draft' ? 'bg-blue-950 text-yellow-300 shadow-xs' : 'text-gray-600 hover:bg-gray-100'}">
              <span class="truncate">3. Bozza</span>
              <span class="text-[10px] px-1.5 py-0.2 rounded-full flex-shrink-0 ${draftCount > 0 ? (subTab === 'draft' ? 'bg-emerald-400 text-slate-950' : 'bg-emerald-600 text-white') : 'bg-gray-200 text-gray-600'}">${draftCount}</span>
            </button>
          </div>
      `;

      if (subTab === "availability") {
        html += this.renderPlannerAvailabilityTabHtml(planner, weekendDays, catFilter, sortMode, searchQuery, availCountTotal);
      } else if (subTab === "courts") {
        html += this.renderPlannerCourtsTabHtml(planner, weekendDays, availCountTotal);
      } else {
        html += this.renderPlannerDraftTabHtml(planner, weekendDays);
      }

      html += `</div>`;
      container.innerHTML = html;

      // Ricollega ricerca senza perdere focus
      const searchEl = document.getElementById("planner-search-input");
      if (searchEl) {
        searchEl.addEventListener("input", (e) => {
          const cursorPos = e.target.selectionStart;
          this.plannerSearchQuery = e.target.value;
          this.renderAdminPlannerView();
          const refreshed = document.getElementById("planner-search-input");
          if (refreshed) {
            refreshed.focus({ preventScroll: true });
            const pos = typeof cursorPos === "number" ? Math.min(cursorPos, refreshed.value.length) : refreshed.value.length;
            try { refreshed.setSelectionRange(pos, pos); } catch (err) {}
          }
        });
      }
    }

    getPlannerCategoryTheme(cat) {
      if (cat === "Pre Agonistica U12") {
        return {
          headerBg: "bg-indigo-950 text-white border-indigo-900",
          dot: "bg-indigo-400",
          badge: "bg-indigo-400/20 text-indigo-100 border-indigo-400/40",
          border: "border-indigo-200"
        };
      }
      if (cat === "Pre Agonistica") {
        return {
          headerBg: "bg-purple-950 text-white border-purple-900",
          dot: "bg-purple-400",
          badge: "bg-purple-400/20 text-purple-100 border-purple-400/40",
          border: "border-purple-200"
        };
      }
      return {
        headerBg: "bg-emerald-950 text-white border-emerald-900",
        dot: "bg-emerald-400",
        badge: "bg-emerald-400/20 text-emerald-100 border-emerald-400/40",
        border: "border-emerald-200"
      };
    }

    renderPlannerAvailabilityTabHtml(planner, weekendDays, catFilter, sortMode, searchQuery, availCountTotal) {
      const timeSlotsStart = this.getTimeSlotOptions(8, 22);
      const timeSlotsEnd = this.getTimeSlotOptions(9, 23);
      const collapsedCats = this.plannerCollapsedCats || {};
      const q = (searchQuery || "").toLowerCase().trim();

      // Prepara dati raggruppati per categoria
      const categoriesToShow = TournamentManager.CATEGORIES.filter(cat =>
        !TournamentManager.CATEGORIES.includes(catFilter) || catFilter === cat
      );

      let totalPlayersCount = 0;
      const categoryBlocks = TournamentManager.CATEGORIES.map(cat => {
        const standings = this.tournamentManager.getGroupStandings("single", cat);
        totalPlayersCount += standings.length;
        const entries = standings.map((s, idx) => ({
          player: s.player,
          category: cat,
          rankPos: idx + 1,
          points: s.points,
          played: s.played
        }));
        const availInCat = entries.filter(e =>
          weekendDays.some(d => !!this.getPlayerAvailabilityForDate(e.player.id, d.date))
        ).length;

        let visible = entries.filter(entry => {
          const isAvail = weekendDays.some(d => !!this.getPlayerAvailabilityForDate(entry.player.id, d.date));
          if (catFilter === "available" && !isAvail) return false;
          if (q) {
            const p = entry.player;
            const full = `${p.firstName || ''} ${p.lastName || ''} ${p.name || ''} ${p.ranking || ''}`.toLowerCase();
            if (!full.includes(q)) return false;
          }
          return true;
        });

        if (sortMode === "alpha") {
          visible = visible.slice().sort((a, b) => this.compareByLastName(a.player, b.player));
        }

        return { cat, total: entries.length, availInCat, visible };
      });

      const shownBlocks = categoryBlocks.filter(b => categoriesToShow.includes(b.cat) && (catFilter !== "available" || b.visible.length > 0));

      return `
        <div class="space-y-3.5">
          <!-- Controlli Compatti (Filtri + Ricerca + Opzioni) -->
          <div class="bg-white rounded-2xl border border-gray-200 shadow-2xs p-3 sm:p-3.5 space-y-2.5">
            <div class="flex items-center gap-1.5 flex-wrap">
              ${[
                { id: "all", label: "Tutte", count: totalPlayersCount },
                { id: "available", label: "Solo Disponibili", count: availCountTotal },
                ...categoryBlocks.map(b => ({
                  id: b.cat,
                  label: b.cat === "Pre Agonistica U12" ? "Pre Ag. U12" : b.cat,
                  count: `${b.availInCat}/${b.total}`
                }))
              ].map(chip => {
                const active = catFilter === chip.id;
                const cls = active
                  ? (chip.id === "available" ? "bg-emerald-600 text-white font-bold shadow-2xs" : "bg-blue-600 text-white font-bold shadow-2xs")
                  : "bg-gray-100 hover:bg-gray-200 text-gray-700 font-semibold";
                return `
                  <button type="button" onclick="app.setPlannerCategoryFilter('${chip.id}')" class="text-[11px] px-2.5 py-1 rounded-lg transition flex items-center gap-1.5 cursor-pointer ${cls}">
                    <span>${chip.label}</span>
                    <span class="text-[10px] px-1.5 py-0.2 rounded-full font-bold ${active ? 'bg-white/25 text-white' : 'bg-gray-200 text-gray-700'}">${chip.count}</span>
                  </button>
                `;
              }).join('')}
            </div>

            <div class="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <div class="relative flex-grow">
                <input type="text" id="planner-search-input" value="${this.escapeHtml(searchQuery)}" placeholder="Cerca atleta..." class="w-full text-xs pl-7 pr-7 py-1.5 border border-gray-300 rounded-lg bg-white focus:ring-2 focus:ring-blue-500 focus:outline-none">
                <svg class="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/></svg>
                ${searchQuery ? `<button type="button" onclick="app.plannerSearchQuery = ''; app.renderAdminPlannerView();" class="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 text-xs font-bold px-1 cursor-pointer">✕</button>` : ''}
              </div>

              <div class="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                <select onchange="app.setPlannerSortMode(this.value)" class="text-xs px-2.5 py-1.5 border border-gray-300 rounded-lg bg-white font-semibold text-gray-700 cursor-pointer">
                  <option value="standings" ${sortMode === 'standings' ? 'selected' : ''}>Per Classifica</option>
                  <option value="alpha" ${sortMode === 'alpha' ? 'selected' : ''}>Alfabetico (A-Z)</option>
                </select>
                <label class="flex items-center gap-1.5 text-[11px] font-semibold text-blue-950 bg-blue-50 border border-blue-200 px-2.5 py-1.5 rounded-lg cursor-pointer whitespace-nowrap" title="Consente a tutti i giocatori disponibili di fare fino a 2 partite">
                  <input type="checkbox" ${planner.options?.allowTwoMatchesWeekend ? 'checked' : ''} onchange="app.togglePlannerAllowTwoMatches(this.checked)" class="w-3.5 h-3.5 text-blue-600 rounded border-gray-300 cursor-pointer">
                  <span>2x per tutti</span>
                </label>
                <button type="button" onclick="app.clearAllPlannerAvailability()" title="Azzera tutte le disponibilità segnate" class="text-[11px] font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 px-2.5 py-1.5 rounded-lg transition cursor-pointer whitespace-nowrap">
                  Azzera
                </button>
              </div>
            </div>

            <div class="text-[10.5px] text-gray-500 flex items-center justify-between flex-wrap gap-1 pt-0.5">
              <span>Un tap sul giorno = disponibile <strong>14:00–19:00</strong>. Tocca <strong>2x</strong> se l'atleta può fare due partite, o <strong>Orari</strong> per cambiare fascia.</span>
            </div>
          </div>

          <!-- SEZIONI DIVISE PER CATEGORIA -->
          ${shownBlocks.length === 0 ? `
            <div class="bg-white rounded-2xl border border-dashed border-gray-300 p-8 text-center text-xs text-gray-500">
              Nessun atleta trovato con i filtri attuali.
            </div>
          ` : shownBlocks.map(block => {
            const theme = this.getPlannerCategoryTheme(block.cat);
            const formatInfo = this.getCategoryFormatInfo(block.cat);
            const isCollapsed = !!collapsedCats[block.cat];
            const safeCat = String(block.cat).replace(/\\/g, "\\\\").replace(/'/g, "\\'");

            return `
              <div class="bg-white rounded-2xl border ${theme.border} shadow-2xs overflow-hidden">
                <!-- Intestazione Categoria -->
                <button type="button" onclick="app.togglePlannerCategorySection('${safeCat}')" class="w-full ${theme.headerBg} px-3.5 py-2.5 flex items-center justify-between gap-2 text-left cursor-pointer">
                  <div class="flex items-center gap-2 min-w-0">
                    <span class="w-2.5 h-2.5 rounded-full ${theme.dot} flex-shrink-0"></span>
                    <span class="font-black text-xs sm:text-sm tracking-tight truncate">${this.escapeHtml(block.cat)}</span>
                    <span class="text-[10px] font-bold px-2 py-0.5 rounded-full border ${theme.badge} whitespace-nowrap">${formatInfo.shortDuration}</span>
                  </div>
                  <div class="flex items-center gap-2 flex-shrink-0">
                    <span class="text-[11px] font-black px-2 py-0.5 rounded-full ${block.availInCat > 0 ? 'bg-yellow-400 text-blue-950' : 'bg-white/15 text-white/80'}">
                      ${block.availInCat}/${block.total} disp.
                    </span>
                    <svg class="w-4 h-4 text-white/70 transition-transform ${isCollapsed ? '-rotate-90' : ''}" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"/></svg>
                  </div>
                </button>

                ${isCollapsed ? '' : (block.visible.length === 0 ? `
                  <div class="p-4 text-center text-xs text-gray-400 italic">Nessun atleta corrisponde alla ricerca in questa categoria.</div>
                ` : `
                  <div class="divide-y divide-gray-100">
                    ${block.visible.map(entry => {
                      const p = entry.player;
                      const safePid = String(p.id).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
                      const { firstName: pFn, lastName: pLn } = this.splitName(p);
                      const nameHtml = pLn
                        ? `<span class="font-extrabold uppercase text-gray-950">${this.escapeHtml(pLn)}</span> <span class="font-medium text-gray-700">${this.escapeHtml(pFn)}</span>`
                        : `<span class="font-bold text-gray-950">${this.escapeHtml(p.name || 'Atleta')}</span>`;

                      const activeDays = weekendDays
                        .map(d => ({ ...d, slot: this.getPlayerAvailabilityForDate(p.id, d.date) }))
                        .filter(d => !!d.slot);
                      const isAvailable = activeDays.length > 0;
                      const savedNote = planner.availability[p.id]?.note || "";
                      const hasCustomWindow = activeDays.some(ad => ad.slot.start !== DEFAULT_START_TIME || ad.slot.end !== DEFAULT_END_TIME);
                      const isEditing = this.plannerEditingPlayerId === p.id && isAvailable;

                      return `
                        <div class="transition ${isAvailable ? 'bg-emerald-50/40' : 'hover:bg-slate-50/70'}">
                          <!-- Riga singola compatta -->
                          <div class="px-3 py-2 flex items-center justify-between gap-2 flex-wrap sm:flex-nowrap">
                            <div class="flex items-center gap-1.5 min-w-0 flex-1">
                              <span class="w-5 h-5 rounded bg-slate-100 text-slate-700 font-mono font-black text-[10px] inline-flex items-center justify-center flex-shrink-0">#${entry.rankPos}</span>
                              <span class="text-xs sm:text-[13px] truncate">${nameHtml}</span>
                              <span class="text-[10px] font-mono text-gray-400 font-semibold flex-shrink-0">${entry.points}pt</span>
                              ${savedNote ? `<span title="${this.escapeHtml(savedNote)}" class="text-[10px] bg-amber-100 text-amber-900 px-1.5 py-0.2 rounded font-bold flex-shrink-0">📝</span>` : ''}
                            </div>

                            <div class="flex items-center gap-1 flex-wrap justify-end flex-shrink-0">
                              ${weekendDays.map(d => {
                                const slot = this.getPlayerAvailabilityForDate(p.id, d.date);
                                const on = !!slot;
                                const isCustom = on && (slot.start !== DEFAULT_START_TIME || slot.end !== DEFAULT_END_TIME);
                                const shortTime = isCustom ? ` ${slot.start.replace(':00','')}-${slot.end.replace(':00','')}` : '';
                                const dayNum = d.date ? parseInt(d.date.slice(8, 10), 10) : "";
                                const dayBtnText = dayNum ? `${d.titleLabel.slice(0, 3)} ${dayNum}` : d.titleLabel.slice(0, 3);
                                return `
                                  <button type="button" onclick="app.togglePlayerDayAvailability('${safePid}', '${d.date}')" title="${on ? `Disponibile ${d.fullLabel} (${slot.start}–${slot.end}). Clicca per togliere.` : `Segna disponibile ${d.fullLabel} (14:00–19:00)`}" class="text-[11px] px-2.5 py-1 rounded-lg font-bold border transition cursor-pointer inline-flex items-center gap-1 select-none ${on ? (isCustom ? 'bg-blue-600 hover:bg-blue-700 text-white border-blue-700' : 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-700') : 'bg-white hover:bg-blue-50 text-gray-600 border-gray-300'}">
                                    <span>${on ? '✓' : ''}${dayBtnText}</span>
                                    ${shortTime ? `<span class="text-[9.5px] font-mono bg-white/20 px-1 rounded">${shortTime}</span>` : ''}
                                  </button>
                                `;
                              }).join('')}

                              ${(() => {
                                const isDoubleOn = this.isPlayerDoubleMatchEnabled(p.id);
                                return `
                                  <button type="button" onclick="app.togglePlayerDoubleMatch('${safePid}')" title="${isDoubleOn ? 'Doppia partita ATTIVA: questo atleta può fare fino a 2 partite' : 'Attiva se questo atleta può fare 2 partite nel weekend (o nello stesso giorno)'}" class="text-[11px] px-2 py-1 rounded-lg border transition cursor-pointer inline-flex items-center gap-0.5 select-none ${isDoubleOn ? 'bg-amber-400 hover:bg-amber-500 text-blue-950 border-amber-500 font-black shadow-2xs' : 'bg-white hover:bg-amber-50 text-gray-500 border-gray-300 font-bold'}">
                                    <span>${isDoubleOn ? '✓2x' : '2x'}</span>
                                  </button>
                                `;
                              })()}

                              ${isAvailable ? `
                                <button type="button" onclick="app.togglePlannerPlayerEditor('${safePid}')" title="Personalizza orari o aggiungi una nota" class="text-[10.5px] px-2 py-1 rounded-lg font-bold border transition cursor-pointer inline-flex items-center gap-1 ${isEditing ? 'bg-slate-900 text-yellow-300 border-slate-900' : (hasCustomWindow || savedNote ? 'bg-blue-50 text-blue-800 border-blue-300 hover:bg-blue-100' : 'bg-white text-gray-500 border-gray-200 hover:bg-gray-100 hover:text-gray-800')}">
                                  <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
                                  <span class="hidden sm:inline">${isEditing ? 'Chiudi' : 'Orari'}</span>
                                </button>
                              ` : ''}
                            </div>
                          </div>

                          <!-- Pannello Orari Personalizzati (aperto SOLO su richiesta per questo giocatore) -->
                          ${isEditing ? `
                            <div class="px-3 pb-2.5 pt-1 bg-blue-50/50 border-t border-blue-100 space-y-1.5">
                              ${activeDays.map(ad => `
                                <div class="flex flex-wrap items-center gap-1.5 text-[11px] bg-white rounded-lg px-2.5 py-1.5 border border-blue-200/80">
                                  <span class="font-extrabold text-blue-950 min-w-[68px]">${ad.shortLabel}:</span>
                                  <select onchange="app.updatePlayerDayWindow('${safePid}', '${ad.date}', 'start', this.value)" class="text-[11px] font-mono font-bold px-1.5 py-0.5 border border-gray-300 rounded bg-white">
                                    ${timeSlotsStart.map(t => `<option value="${t}" ${ad.slot.start === t ? 'selected' : ''}>${t}</option>`).join('')}
                                  </select>
                                  <span class="text-gray-400">–</span>
                                  <select onchange="app.updatePlayerDayWindow('${safePid}', '${ad.date}', 'end', this.value)" class="text-[11px] font-mono font-bold px-1.5 py-0.5 border border-gray-300 rounded bg-white">
                                    ${timeSlotsEnd.map(t => `<option value="${t}" ${ad.slot.end === t ? 'selected' : ''}>${t}</option>`).join('')}
                                  </select>
                                  <div class="flex items-center gap-1 ml-auto">
                                    <button type="button" onclick="app.applyPlayerDayPreset('${safePid}', '${ad.date}', '09:00', '13:00')" class="text-[10px] font-bold px-1.5 py-0.5 rounded border ${ad.slot.start === '09:00' && ad.slot.end === '13:00' ? 'bg-blue-600 text-white border-blue-700' : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'} cursor-pointer">Matt</button>
                                    <button type="button" onclick="app.applyPlayerDayPreset('${safePid}', '${ad.date}', '14:00', '19:00')" class="text-[10px] font-bold px-1.5 py-0.5 rounded border ${ad.slot.start === '14:00' && ad.slot.end === '19:00' ? 'bg-blue-600 text-white border-blue-700' : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'} cursor-pointer">Pom</button>
                                    <button type="button" onclick="app.applyPlayerDayPreset('${safePid}', '${ad.date}', '09:00', '19:00')" class="text-[10px] font-bold px-1.5 py-0.5 rounded border ${ad.slot.start === '09:00' && ad.slot.end === '19:00' ? 'bg-blue-600 text-white border-blue-700' : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-200'} cursor-pointer">Tutto</button>
                                  </div>
                                </div>
                              `).join('')}
                              <input type="text" value="${this.escapeHtml(savedNote)}" onchange="app.updatePlayerAvailabilityNote('${safePid}', this.value)" placeholder="Nota preferenza facoltativa (es. dopo le 16:30)..." class="w-full text-[11px] px-2.5 py-1 border border-blue-200 rounded-lg bg-white focus:ring-1 focus:ring-blue-500 focus:outline-none">
                            </div>
                          ` : ''}
                        </div>
                      `;
                    }).join('')}
                  </div>
                `)}
              </div>
            `;
          }).join('')}

          <!-- Barra Azione Finale Compatta -->
          <div class="bg-white rounded-2xl border border-gray-200 shadow-2xs p-3.5 flex flex-col sm:flex-row items-center justify-between gap-2.5">
            <span class="text-xs text-gray-600">
              Totale selezionati: <strong>${availCountTotal}</strong> atleti disponibili.
            </span>
            <button type="button" onclick="app.generateAutomaticWeekendDraft()" class="w-full sm:w-auto bg-yellow-400 hover:bg-yellow-300 text-blue-950 font-black text-xs sm:text-sm px-5 py-2.5 rounded-xl shadow transition cursor-pointer flex items-center justify-center gap-1.5">
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M13 10V3L4 14h7v7l9-11h-7z"/></svg>
              <span>Genera Bozza Partite (${availCountTotal})</span>
            </button>
          </div>
        </div>
      `;
    }

    renderPlannerCourtsTabHtml(planner, weekendDays, availCountTotal) {
      const validDates = weekendDays.map(d => d.date);
      let activeDate = this.plannerCourtGridDate;
      if (!activeDate || !validDates.includes(activeDate)) {
        activeDate = validDates[0] || this.formatIsoDateLocal(new Date());
        this.plannerCourtGridDate = activeDate;
      }

      const activeDayObj = weekendDays.find(d => d.date === activeDate) || { fullLabel: this.formatDate(activeDate), date: activeDate };
      const courtsList = this.getCourtsList();
      const bookedMap = this.getPublishedCourtBookedSlots(activeDate);
      const anchor = this.plannerCourtSelectAnchor;
      const dayHalfHours = this.getFreeCourtHalfHoursCount(activeDate);
      const dayHours = dayHalfHours / 2;
      const dayHoursText = Number.isInteger(dayHours) ? `${dayHours} ore` : `${dayHours.toFixed(1)} ore`;

      return `
        <div class="space-y-3.5">
          <!-- Barra Giorni + Link Wansport + Istruzioni -->
          <div class="bg-white rounded-2xl border border-gray-200 shadow-2xs p-3.5 space-y-3">
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <!-- Switcher Giorni Weekend -->
              <div class="flex items-center gap-1.5 flex-wrap">
                ${weekendDays.map(d => {
                  const isSel = d.date === activeDate;
                  const h = this.getFreeCourtHalfHoursCount(d.date) / 2;
                  const hLbl = h > 0 ? (Number.isInteger(h) ? `${h}h` : `${h.toFixed(1)}h`) : "0h";
                  return `
                    <button type="button" onclick="app.setPlannerCourtGridDay('${d.date}')" class="text-xs px-3 py-1.5 rounded-xl font-black transition cursor-pointer flex items-center gap-1.5 ${isSel ? 'bg-blue-950 text-yellow-300 shadow-xs ring-2 ring-yellow-400/60' : 'bg-gray-100 hover:bg-gray-200 text-gray-700'}">
                      <span>${d.fullLabel}</span>
                      <span class="text-[10px] px-1.5 py-0.2 rounded-full ${h > 0 ? (isSel ? 'bg-emerald-400 text-slate-950' : 'bg-emerald-100 text-emerald-800') : (isSel ? 'bg-white/20 text-white' : 'bg-gray-200 text-gray-600')}">${hLbl}</span>
                    </button>
                  `;
                }).join('')}
              </div>

              <!-- Link Wansport & Svuota -->
              <div class="flex items-center gap-2 flex-wrap">
                <a href="https://momysportvillage.wansport.com" target="_blank" rel="noopener noreferrer" class="text-xs font-bold bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 px-3 py-1.5 rounded-xl transition inline-flex items-center gap-1">
                  <span>Apri Wansport</span>
                  <span>↗</span>
                </a>
                <button type="button" onclick="app.clearCourtGridDay('${activeDate}')" class="text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 px-3 py-1.5 rounded-xl transition cursor-pointer">
                  Svuota giorno
                </button>
              </div>
            </div>

            <!-- Banner guida 2-click (o stato anchor attivo) -->
            ${anchor && anchor.dateStr === activeDate ? `
              <div class="bg-yellow-100 border-2 border-yellow-400 text-slate-950 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-bold">
                <div class="flex items-center gap-2">
                  <span class="w-2.5 h-2.5 rounded-full ${anchor.mode === 'add' ? 'bg-emerald-600' : 'bg-rose-600'} animate-ping flex-shrink-0"></span>
                  <span>
                    ${anchor.mode === 'add'
                      ? `Inizio libero: <strong>${this.escapeHtml(anchor.courtName)}</strong> dalle <strong>${COURT_GRID_SLOTS[anchor.slotIdx]}</strong> — ora clicca l'ultima mezz'ora libera sullo stesso campo!`
                      : `Rimozione su <strong>${this.escapeHtml(anchor.courtName)}</strong> da <strong>${COURT_GRID_SLOTS[anchor.slotIdx]}</strong> — ora clicca la fine da togliere!`}
                  </span>
                </div>
                <button type="button" onclick="app.cancelPlannerCourtAnchor()" class="bg-slate-900 text-yellow-300 px-2.5 py-1 rounded-lg text-[11px] font-black cursor-pointer flex-shrink-0">
                  Annulla
                </button>
              </div>
            ` : `
              <div class="flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-600 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                <span>
                  <strong>Come funziona:</strong> su ogni campo clicca l'ora di <strong>inizio</strong> e poi l'ora di <strong>fine</strong> libera (es. <span class="font-mono font-bold text-emerald-700">12:00</span> → seconda metà di <span class="font-mono font-bold text-emerald-700">16:00</span> = <strong>12:00–17:00</strong>).
                </span>
                <div class="flex items-center gap-2.5 font-semibold flex-shrink-0">
                  <span class="inline-flex items-center gap-1"><span class="w-3 h-3 rounded bg-gray-300 inline-block"></span> Non libero</span>
                  <span class="inline-flex items-center gap-1"><span class="w-3 h-3 rounded bg-emerald-500 inline-block"></span> Libero torneo</span>
                  <span class="inline-flex items-center gap-1"><span class="w-3 h-3 rounded bg-blue-600 inline-block"></span> Già in calendario</span>
                </div>
              </div>
            `}
          </div>

          <!-- GRIGLIA STILE WANSPORT (CAMPI 0–7) -->
          <div class="bg-slate-100/90 rounded-2xl border border-gray-200 p-3 sm:p-4 space-y-3">
            ${courtsList.map(court => {
              const safeCourtJs = String(court.name).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
              const cKey = this.getCourtGridKey(court.name);
              const freeSet = this.getCourtFreeSlotSet(activeDate, court.name);
              const freeRanges = this.getCourtFreeRanges(activeDate, court.name);
              const isGreenset = court.surface.includes("Greenset");
              const titleText = `${court.label.toUpperCase()} - ${isGreenset ? 'GREENSET' : 'TERRA'}`;
              const structure = this.getCourtStructure(court.name);
              const structTag = structure ? structure.label.split(" (")[0] : "Campo autonomo";

              return `
                <div class="space-y-1">
                  <!-- Intestazione stile Wansport -->
                  <div class="flex items-center justify-between gap-2 flex-wrap px-0.5">
                    <div class="flex items-center gap-2 flex-wrap">
                      <span class="w-2 h-2 rounded-full ${isGreenset ? 'bg-emerald-500' : 'bg-amber-600'}"></span>
                      <span class="text-xs font-extrabold tracking-wide text-slate-700">${titleText}</span>
                      <span class="text-[9.5px] font-bold px-1.5 py-0.2 rounded bg-slate-200/80 text-slate-600">${structTag}</span>
                      ${freeRanges.length > 0 ? freeRanges.map(r => `
                        <span class="text-[10px] font-mono font-black bg-emerald-100 text-emerald-900 border border-emerald-300 px-1.5 py-0.2 rounded-md">${r}</span>
                      `).join('') : `<span class="text-[10px] text-gray-400 font-medium">Nessuna fascia libera</span>`}
                    </div>
                    <div class="flex items-center gap-1">
                      <button type="button" onclick="app.applyCourtGridQuickRange('${activeDate}', '${safeCourtJs}', '14:00', '19:00')" title="Segna libero tutto il pomeriggio 14:00–19:00" class="text-[10px] font-bold px-2 py-0.5 rounded-md bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-300 transition cursor-pointer">
                        + 14–19
                      </button>
                      ${freeSet.size > 0 ? `
                        <button type="button" onclick="app.clearCourtGridRow('${activeDate}', '${safeCourtJs}')" title="Svuota questo campo" class="text-[10px] font-bold px-2 py-0.5 rounded-md bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 transition cursor-pointer">
                          Pulisci
                        </button>
                      ` : ''}
                    </div>
                  </div>

                  <!-- Barra Oraria Orizzontale 09:00 – 19:30 (stile Wansport con mezz'ore) -->
                  <div class="overflow-x-auto pb-1">
                    <div class="grid grid-cols-11 min-w-[770px] rounded-lg overflow-hidden border border-gray-300 bg-gray-200 select-none shadow-2xs">
                      ${COURT_GRID_HOURS.map((h, hIdx) => {
                        const hh = String(h).padStart(2, "0");
                        const idx0 = hIdx * 2;
                        const idx1 = hIdx * 2 + 1;
                        const t0 = COURT_GRID_SLOTS[idx0];
                        const t1 = COURT_GRID_SLOTS[idx1];

                        const booked0 = bookedMap[cKey]?.[t0] || "";
                        const booked1 = bookedMap[cKey]?.[t1] || "";
                        const free0 = freeSet.has(t0);
                        const free1 = freeSet.has(t1);
                        const isAnchor0 = anchor && anchor.dateStr === activeDate && anchor.courtName === court.name && anchor.slotIdx === idx0;
                        const isAnchor1 = anchor && anchor.dateStr === activeDate && anchor.courtName === court.name && anchor.slotIdx === idx1;

                        const cellCls = (isAnchor, booked, free) => {
                          if (isAnchor) return "bg-yellow-400 text-blue-950 ring-2 ring-inset ring-blue-900 animate-pulse";
                          if (booked) return "bg-blue-600 text-white cursor-not-allowed";
                          if (free) return "bg-emerald-500 hover:bg-emerald-600 text-white";
                          return "bg-gray-200 hover:bg-emerald-100 text-gray-700";
                        };

                        const end0 = `${hh}:30`;
                        const end1 = `${String(h + 1).padStart(2, "0")}:00`;
                        const hourLabelColor = (booked0 && booked1) || (free0 && free1)
                          ? "text-white drop-shadow-xs"
                          : (isAnchor0 || isAnchor1 ? "text-blue-950" : "text-slate-700");

                        return `
                          <div class="relative h-14 flex border-r border-white/90 last:border-r-0">
                            <!-- Prima mezz'ora (:00 - :30) -->
                            <button type="button"
                              onclick="app.handleCourtGridSlotClick('${activeDate}', '${safeCourtJs}', ${idx0})"
                              title="${booked0 ? `Occupato: ${this.escapeHtml(booked0)} (${t0}–${end0})` : `${court.label} • ${t0}–${end0} (${free0 ? 'Libero' : 'Tocca per selezionare'})`}"
                              class="w-1/2 h-full border-r border-white/50 transition cursor-pointer ${cellCls(isAnchor0, booked0, free0)}">
                            </button>
                            <!-- Seconda mezz'ora (:30 - +1:00) -->
                            <button type="button"
                              onclick="app.handleCourtGridSlotClick('${activeDate}', '${safeCourtJs}', ${idx1})"
                              title="${booked1 ? `Occupato: ${this.escapeHtml(booked1)} (${t1}–${end1})` : `${court.label} • ${t1}–${end1} (${free1 ? 'Libero' : 'Tocca per selezionare'})`}"
                              class="w-1/2 h-full transition cursor-pointer ${cellCls(isAnchor1, booked1, free1)}">
                            </button>

                            <!-- Etichetta Ora centrata stile Wansport -->
                            <div class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-0.5">
                              <span class="text-xs sm:text-[13px] font-bold tracking-tight ${hourLabelColor}">${hh}:00</span>
                              ${(booked0 || booked1) ? `<span class="text-[8.5px] font-extrabold text-white/95 truncate max-w-full px-1 leading-none mt-0.5">${this.escapeHtml((booked0 || booked1).slice(0, 12))}</span>` : ''}
                            </div>
                          </div>
                        `;
                      }).join('')}
                    </div>
                  </div>
                </div>
              `;
            }).join('')}
          </div>

          <!-- Barra Finale -->
          <div class="bg-white rounded-2xl border border-gray-200 shadow-2xs p-3.5 flex flex-col sm:flex-row items-center justify-between gap-2.5">
            <span class="text-xs text-gray-600">
              ${activeDayObj.fullLabel}: <strong>${dayHoursText} libere</strong> segnate. L'algoritmo assegnerà automaticamente i campi liberi alle partite!
            </span>
            <button type="button" onclick="app.generateAutomaticWeekendDraft()" class="w-full sm:w-auto bg-yellow-400 hover:bg-yellow-300 text-blue-950 font-black text-xs sm:text-sm px-5 py-2.5 rounded-xl shadow transition cursor-pointer flex items-center justify-center gap-1.5">
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M13 10V3L4 14h7v7l9-11h-7z"/></svg>
              <span>Genera Bozza con Campi (${availCountTotal} disp.)</span>
            </button>
          </div>
        </div>
      `;
    }

    renderPlannerDraftTabHtml(planner, weekendDays) {
      const drafts = planner.draftMatches || [];
      const unmatched = planner.unmatchedPlayers || [];
      const conflicts = this.getDraftConflicts(drafts);
      const conflictCount = Object.keys(conflicts).length;
      const assignedCourtsCount = drafts.filter(d => !!d.court).length;
      const missingCourtsCount = drafts.length - assignedCourtsCount;
      const courtsList = this.getCourtsList();
      const timeSlots = this.getTimeSlotOptions(8, 22);

      if (drafts.length === 0) {
        return `
          <div class="bg-white rounded-2xl border border-gray-200 shadow-sm p-8 text-center space-y-4">
            <div class="w-12 h-12 mx-auto rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center">
              <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 10V3L4 14h7v7l9-11h-7z"/></svg>
            </div>
            <div>
              <h3 class="text-base font-extrabold text-gray-900">Nessuna bozza generata</h3>
              <p class="text-xs text-gray-500 max-w-md mx-auto mt-1">
                Segna gli atleti disponibili nella scheda <strong>"1. Disponibilità"</strong> e clicca <strong>"Genera Bozza"</strong>.
              </p>
            </div>
            <div class="flex items-center justify-center gap-2 flex-wrap">
              <button type="button" onclick="app.setPlannerSubTab('availability')" class="bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs px-4 py-2 rounded-xl shadow transition cursor-pointer">
                ← Vai alle Disponibilità
              </button>
              <button type="button" onclick="app.addManualDraftMatch()" class="bg-gray-100 hover:bg-gray-200 text-gray-800 font-bold text-xs px-4 py-2 rounded-xl transition cursor-pointer">
                + Aggiungi Partita Manuale
              </button>
            </div>
          </div>
        `;
      }

      return `
        <div class="space-y-4">
          <!-- Barra Stato Supervisione Compatta -->
          <div class="bg-amber-50 border-2 border-amber-300 rounded-2xl p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div class="flex items-center gap-2 flex-wrap text-xs">
              <span class="bg-amber-400 text-slate-950 text-[10px] font-black uppercase px-2 py-0.5 rounded-full">Bozza Privata</span>
              <span class="font-bold text-slate-800">${drafts.length} ${drafts.length === 1 ? 'partita' : 'partite'}</span>
              <span class="font-bold ${missingCourtsCount === 0 ? 'text-emerald-700' : 'text-amber-800'}">• ${assignedCourtsCount}/${drafts.length} campi</span>
              ${conflictCount > 0 ? `<span class="font-black text-rose-700 bg-rose-100 px-2 py-0.5 rounded-full border border-rose-300">⚠️ ${conflictCount} ${conflictCount === 1 ? 'conflitto' : 'conflitti'}</span>` : `<span class="font-bold text-emerald-700">• 0 conflitti ✓</span>`}
            </div>

            <div class="flex items-center gap-1.5 flex-wrap">
              <button type="button" onclick="app.generateAutomaticWeekendDraft()" class="text-xs font-bold bg-white hover:bg-gray-100 text-gray-800 border border-gray-300 px-2.5 py-1.5 rounded-lg transition cursor-pointer">
                🔄 Rigenera
              </button>
              <button type="button" onclick="app.clearDraftMatches()" class="text-xs font-bold bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 px-2.5 py-1.5 rounded-lg transition cursor-pointer">
                Svuota
              </button>
              <button type="button" onclick="app.publishDraftMatchesToCalendar()" class="bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs px-4 py-2 rounded-xl shadow transition cursor-pointer flex items-center gap-1.5">
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M5 13l4 4L19 7"/></svg>
                <span>Pubblica (${drafts.length})</span>
              </button>
            </div>
          </div>

          <!-- Bozze Raggruppate per Categoria -->
          ${TournamentManager.CATEGORIES.map(cat => {
            const catDrafts = drafts.filter(d => d.category === cat);
            const catUnmatched = unmatched.filter(u => u.category === cat);
            if (catDrafts.length === 0 && catUnmatched.length === 0) return "";

            const theme = this.getPlannerCategoryTheme(cat);
            const formatInfo = this.getCategoryFormatInfo(cat);
            const catCourtsDone = catDrafts.filter(d => !!d.court).length;
            const catPlayers = this.getPlayersForCategorySorted(cat);
            const safeCat = String(cat).replace(/\\/g, "\\\\").replace(/'/g, "\\'");

            return `
              <div class="bg-white rounded-2xl border ${theme.border} shadow-2xs overflow-hidden">
                <div class="${theme.headerBg} px-3.5 py-2.5 flex items-center justify-between gap-2 flex-wrap">
                  <div class="flex items-center gap-2">
                    <span class="w-2.5 h-2.5 rounded-full ${theme.dot}"></span>
                    <span class="font-black text-xs sm:text-sm">${this.escapeHtml(cat)}</span>
                    <span class="text-[10px] font-bold px-2 py-0.5 rounded-full border ${theme.badge}">${formatInfo.shortDuration}</span>
                    <span class="text-[11px] font-bold text-yellow-300">• ${catDrafts.length} ${catDrafts.length === 1 ? 'partita' : 'partite'} (${catCourtsDone}/${catDrafts.length} campi)</span>
                  </div>
                  <button type="button" onclick="app.addManualDraftMatch('${safeCat}')" class="text-[10.5px] font-black bg-white/15 hover:bg-white/25 text-white px-2.5 py-1 rounded-lg border border-white/20 transition cursor-pointer">
                    + Aggiungi partita
                  </button>
                </div>

                ${catDrafts.length > 0 ? `
                  <div class="divide-y divide-gray-100">
                    ${catDrafts.map((d, idx) => {
                      const safeId = String(d.id).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
                      const dConflicts = conflicts[d.id] || [];
                      const hasConflict = dConflicts.length > 0;
                      const timeRange = this.formatMatchTimeRange(`${d.date}T${d.time}`, d.category);
                      const p1Note = planner.availability[d.player1Id]?.note || "";
                      const p2Note = planner.availability[d.player2Id]?.note || "";

                      let levelBadge = "";
                      if (d.levelDiff !== null && d.levelDiff !== undefined) {
                        if (d.levelDiff <= 2) {
                          levelBadge = `<span class="text-[10px] font-black bg-emerald-100 text-emerald-800 px-1.5 py-0.2 rounded">Pari livello #${d.rank1} vs #${d.rank2}</span>`;
                        } else if (d.levelDiff <= 4) {
                          levelBadge = `<span class="text-[10px] font-bold bg-blue-100 text-blue-900 px-1.5 py-0.2 rounded">#${d.rank1} vs #${d.rank2}</span>`;
                        } else {
                          levelBadge = `<span class="text-[10px] font-bold bg-amber-100 text-amber-900 px-1.5 py-0.2 rounded">Incastro #${d.rank1} vs #${d.rank2}</span>`;
                        }
                      }
                      const meetingBadge = d.previousMeetings > 0
                        ? `<span class="text-[10px] font-bold bg-amber-50 text-amber-900 border border-amber-200 px-1.5 py-0.2 rounded">Rivincita ${d.previousMeetings}x</span>`
                        : `<span class="text-[10px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200 px-1.5 py-0.2 rounded">Nuova</span>`;

                      return `
                        <div class="p-3 space-y-2 ${hasConflict ? 'bg-rose-50/50' : (!d.court ? 'bg-amber-50/20' : '')}">
                          <div class="flex items-center justify-between gap-2 flex-wrap">
                            <div class="flex items-center gap-1.5 flex-wrap">
                              <span class="text-[10px] font-mono font-black bg-slate-200 text-slate-800 px-1.5 py-0.2 rounded">${idx + 1}</span>
                              ${levelBadge}
                              ${meetingBadge}
                              ${timeRange ? `<span class="text-[10px] font-mono font-bold text-blue-900 bg-blue-50 px-1.5 py-0.2 rounded">${timeRange.range}</span>` : ''}
                              ${d.heatingCovered ? `<span title="Sfrutta il riscaldamento già acceso nella stessa struttura" class="text-[10px] font-bold bg-orange-100 text-orange-900 border border-orange-200 px-1.5 py-0.2 rounded">🔥 Riscald. coperto</span>` : ''}
                              ${d.paired90 ? `<span title="Accoppiata consecutivamente a un'altra partita da 1h30 (blocco 3h senza mezz'ore vuote)" class="text-[10px] font-bold bg-purple-100 text-purple-900 border border-purple-200 px-1.5 py-0.2 rounded">🔗 Coppia 1h30+1h30</span>` : ''}
                            </div>
                            <button type="button" onclick="app.removeDraftMatch('${safeId}')" title="Rimuovi dalla bozza" class="text-rose-500 hover:text-rose-700 hover:bg-rose-100 px-1.5 py-0.5 rounded text-xs font-black cursor-pointer">✕</button>
                          </div>

                          ${hasConflict ? `
                            <div class="bg-rose-100/80 border border-rose-300 text-rose-900 rounded-lg px-2.5 py-1.5 text-[11px] font-bold">
                              ${dConflicts.map(msg => `⚠️ ${this.escapeHtml(msg)}`).join(' • ')}
                            </div>
                          ` : ''}

                          <div class="grid grid-cols-1 lg:grid-cols-12 gap-2 items-center">
                            <div class="lg:col-span-3">
                              <select onchange="app.updateDraftMatchField('${safeId}', 'player1Id', this.value)" class="w-full text-xs px-2 py-1.5 border border-gray-300 rounded-lg bg-white font-bold text-gray-900">
                                <option value="">-- Giocatore 1 --</option>
                                ${catPlayers.map(p => `<option value="${p.id}" ${d.player1Id === p.id ? 'selected' : ''}>${this.escapeHtml(this.formatAthleteName(p, 'lastUpperFirst'))}</option>`).join('')}
                              </select>
                              ${p1Note ? `<div class="text-[10px] text-amber-800 mt-0.5 truncate">📝 ${this.escapeHtml(p1Note)}</div>` : ''}
                            </div>

                            <div class="lg:col-span-3">
                              <select onchange="app.updateDraftMatchField('${safeId}', 'player2Id', this.value)" class="w-full text-xs px-2 py-1.5 border border-gray-300 rounded-lg bg-white font-bold text-gray-900">
                                <option value="">-- Giocatore 2 --</option>
                                ${catPlayers.map(p => `<option value="${p.id}" ${d.player2Id === p.id ? 'selected' : ''}>${this.escapeHtml(this.formatAthleteName(p, 'lastUpperFirst'))}</option>`).join('')}
                              </select>
                              ${p2Note ? `<div class="text-[10px] text-amber-800 mt-0.5 truncate">📝 ${this.escapeHtml(p2Note)}</div>` : ''}
                            </div>

                            <div class="grid grid-cols-12 gap-1.5 lg:col-span-6">
                              <div class="col-span-5">
                                <select onchange="app.updateDraftMatchField('${safeId}', 'date', this.value)" class="w-full text-xs px-2 py-1.5 border border-gray-300 rounded-lg bg-white font-semibold">
                                  ${weekendDays.map(wd => `<option value="${wd.date}" ${d.date === wd.date ? 'selected' : ''}>${wd.shortLabel}</option>`).join('')}
                                  ${!weekendDays.some(wd => wd.date === d.date) && d.date ? `<option value="${d.date}" selected>${this.formatDate(d.date)}</option>` : ''}
                                </select>
                              </div>
                              <div class="col-span-3">
                                <select onchange="app.updateDraftMatchField('${safeId}', 'time', this.value)" class="w-full text-xs font-mono font-bold px-1.5 py-1.5 border border-gray-300 rounded-lg bg-white">
                                  ${timeSlots.map(t => `<option value="${t}" ${d.time === t ? 'selected' : ''}>${t}</option>`).join('')}
                                </select>
                              </div>
                              <div class="col-span-4">
                                <select onchange="app.updateDraftMatchField('${safeId}', 'court', this.value)" class="w-full text-xs px-2 py-1.5 border-2 rounded-lg font-bold ${!d.court ? 'border-amber-400 bg-amber-50 text-amber-950' : 'border-emerald-300 bg-emerald-50/60 text-emerald-950'}">
                                  <option value="">Campo…</option>
                                  ${courtsList.map(c => `<option value="${c.name}" ${d.court === c.name ? 'selected' : ''}>${c.label} (${c.surface.includes('Greenset') ? 'GS' : 'Terra'})</option>`).join('')}
                                </select>
                              </div>
                            </div>
                          </div>
                        </div>
                      `;
                    }).join('')}
                  </div>
                ` : ''}

                ${catUnmatched.length > 0 ? `
                  <div class="bg-slate-50 border-t border-gray-200 px-3 py-2 flex items-center justify-between flex-wrap gap-2 text-xs">
                    <span class="font-bold text-slate-700">Rimasti fuori in ${this.escapeHtml(cat)}:</span>
                    <div class="flex items-center gap-1.5 flex-wrap">
                      ${catUnmatched.map(u => {
                        const p = this.tournamentManager.getPlayer(u.playerId);
                        if (!p) return "";
                        const safePid = String(p.id).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
                        return `
                          <button type="button" onclick="app.addManualDraftMatch('${safeCat}', '${safePid}')" title="${this.escapeHtml(u.reason)} — Clicca per creare una partita in bozza" class="inline-flex items-center gap-1 bg-white hover:bg-blue-50 text-gray-800 border border-gray-300 hover:border-blue-400 px-2 py-0.5 rounded-lg text-[11px] font-semibold transition cursor-pointer">
                            <span>${this.escapeHtml(this.formatAthleteName(p, 'lastUpperFirst'))}</span>
                            <span class="text-blue-700 font-black">+</span>
                          </button>
                        `;
                      }).join('')}
                    </div>
                  </div>
                ` : ''}
              </div>
            `;
          }).join('')}

          <!-- Pubblica in fondo -->
          <div class="bg-white rounded-2xl border border-emerald-200 shadow-2xs p-3.5 flex flex-col sm:flex-row items-center justify-between gap-2.5">
            <span class="text-xs text-gray-700">
              Confermi le <strong>${drafts.length}</strong> partite? Diventeranno visibili subito nel Calendario Ufficiale.
            </span>
            <button type="button" onclick="app.publishDraftMatchesToCalendar()" class="w-full sm:w-auto bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs sm:text-sm px-5 py-2.5 rounded-xl shadow transition cursor-pointer flex items-center justify-center gap-1.5">
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M5 13l4 4L19 7"/></svg>
              <span>Pubblica nel Calendario Ufficiale</span>
            </button>
          </div>
        </div>
      `;
    }
  }

  Object.getOwnPropertyNames(PlannerMethods.prototype).forEach(name => {
    if (name !== "constructor") {
      App.prototype[name] = PlannerMethods.prototype[name];
    }
  });
})(typeof window !== "undefined" ? window : globalThis);
