// Torneo Momy - Modulo Calendario, Orari Campi, Partecipanti & Condivisione (v1.5.0)
(function (global) {
  const App = global.App;
  if (!App) return;

  class ScheduleMethods {
    getAllMatches() {
      this.tournamentManager.ensureCategories();
      const categories = TournamentManager.CATEGORIES;
      const all = [];

      categories.forEach(cat => {
        this.tournamentManager.ensureGroups(cat);
        const groups = this.state.categoryGroups?.[cat] || {};

        const singleGroup = groups.single;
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
      this.scheduleSelectedDay = day; // "sabato", "domenica", "extra:YYYY-MM-DD", "unscheduled", "history"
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

    parseIsoDateLocal(dateStr) {
      if (!dateStr || typeof dateStr !== "string" || dateStr.length < 10) return null;
      const iso = dateStr.substring(0, 10);
      const parts = iso.split('-');
      if (parts.length !== 3) return null;
      const y = parseInt(parts[0], 10);
      const m = parseInt(parts[1], 10) - 1;
      const d = parseInt(parts[2], 10);
      const dt = new Date(y, m, d, 12, 0, 0);
      if (isNaN(dt.getTime()) || this.formatIsoDateLocal(dt) !== iso) return null;
      return dt;
    }

    diffDaysIso(dateStrA, dateStrB) {
      const a = this.parseIsoDateLocal(dateStrA);
      const b = this.parseIsoDateLocal(dateStrB);
      if (!a || !b) return null;
      return Math.round((b.getTime() - a.getTime()) / 86400000);
    }

    getWeekdayTitleLabel(dateStr) {
      const dt = this.parseIsoDateLocal(dateStr);
      if (!dt) return "Extra";
      const days = ["Domenica", "Lunedì", "Martedì", "Mercoledì", "Giovedì", "Venerdì", "Sabato"];
      return days[dt.getDay()] || "Extra";
    }

    getExtraDayKey(dateStr) {
      if (!dateStr) return null;
      return `extra:${dateStr.substring(0, 10)}`;
    }

    parseExtraDayKey(dayKey, extraDates = []) {
      if (!dayKey || typeof dayKey !== "string") return null;
      if (dayKey.startsWith("extra:")) {
        return dayKey.substring(6, 16);
      }
      if (dayKey === "lunedi") {
        return (extraDates || []).find(d => {
          const dt = this.parseIsoDateLocal(d);
          return dt && dt.getDay() === 1;
        }) || null;
      }
      if (dayKey === "martedi") {
        return (extraDates || []).find(d => {
          const dt = this.parseIsoDateLocal(d);
          return dt && dt.getDay() === 2;
        }) || null;
      }
      return null;
    }

    getDateForDayKey(dayKey, weekendDates) {
      const { satDate, sunDate, extraDates } = weekendDates || {};
      if (dayKey === "sabato") return satDate || null;
      if (dayKey === "domenica") return sunDate || null;
      return this.parseExtraDayKey(dayKey, extraDates || []);
    }

    normalizeExtraDatesList(rawList, satDate = null, sunDate = null, disabledList = []) {
      const disabledSet = new Set((disabledList || []).filter(Boolean));
      const validSet = new Set();
      (rawList || []).forEach(raw => {
        const dt = this.parseIsoDateLocal(raw);
        if (!dt) return;
        const iso = this.formatIsoDateLocal(dt);
        if (iso === satDate || iso === sunDate || disabledSet.has(iso)) return;
        validSet.add(iso);
      });
      return Array.from(validSet).sort();
    }

    getStoredExtraDates(satDate = null, sunDate = null) {
      const t = this.state.tournament || {};
      const disabled = Array.isArray(t.disabledExtraDates) ? [...t.disabledExtraDates] : [];
      if (t.mondayDisabled && sunDate) disabled.push(this.addDaysToIsoDate(sunDate, 1));
      if (t.tuesdayDisabled && sunDate) disabled.push(this.addDaysToIsoDate(sunDate, 2));
      const raw = [
        ...(Array.isArray(t.extraDates) ? t.extraDates : []),
        ...(t.mondayDate ? [t.mondayDate] : []),
        ...(t.tuesdayDate ? [t.tuesdayDate] : [])
      ];
      return {
        extraDates: this.normalizeExtraDatesList(raw, satDate, sunDate, disabled),
        disabledExtraDates: Array.from(new Set(disabled.filter(d => this.parseIsoDateLocal(d))))
      };
    }

    persistTournamentDates(message = "Date del fine settimana aggiornate!", type = "success") {
      const scrollY = window.scrollY || window.pageYOffset || (document.documentElement ? document.documentElement.scrollTop : 0) || 0;
      this.saveState(["tournament"]);
      if (typeof window !== 'undefined' && window.getSelection) {
        try {
          window.getSelection().removeAllRanges();
        } catch (e) {}
      }
      if (typeof document !== 'undefined' && document.activeElement && typeof document.activeElement.blur === 'function') {
        try {
          document.activeElement.blur();
        } catch (e) {}
      }
      this.renderScheduleView();
      if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') {
        window.scrollTo({ top: scrollY, behavior: "instant" });
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(() => {
            window.scrollTo({ top: scrollY, behavior: "instant" });
          });
        }
      }
      if (message) {
        this.showToast(message, type);
      }
    }

    setWeekendDates(satDate, sunDate, monDate = undefined, tueDate = undefined) {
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

      const activeSat = this.state.tournament.saturdayDate || null;
      const activeSun = this.state.tournament.sundayDate || null;
      const { extraDates: existingExtra } = this.getStoredExtraDates(activeSat, activeSun);
      let nextExtra = [...existingExtra];

      if (satDate || sunDate) {
        // Quando cambia il weekend, conserva eventuali giorni extra ancora adiacenti al nuovo weekend
        nextExtra = nextExtra.filter(d => {
          const diffSat = activeSat ? this.diffDaysIso(activeSat, d) : null;
          const diffSun = activeSun ? this.diffDaysIso(activeSun, d) : null;
          return (diffSat !== null && diffSat >= -2 && diffSat <= 6) || (diffSun !== null && diffSun >= -3 && diffSun <= 5);
        });
        delete this.state.tournament.disabledExtraDates;
        delete this.state.tournament.mondayDisabled;
        delete this.state.tournament.tuesdayDisabled;
        delete this.state.tournament.mondayDate;
        delete this.state.tournament.tuesdayDate;
      }

      // Compatibilità con chiamate legacy monDate / tueDate
      if (monDate !== undefined) {
        if (monDate) {
          nextExtra.push(monDate);
        } else {
          const targetMon = activeSun ? this.addDaysToIsoDate(activeSun, 1) : null;
          if (targetMon) nextExtra = nextExtra.filter(d => d !== targetMon);
          if (this.scheduleSelectedDay === "lunedi" || this.scheduleSelectedDay === this.getExtraDayKey(targetMon)) {
            this.scheduleSelectedDay = "sabato";
          }
        }
        delete this.state.tournament.mondayDate;
        delete this.state.tournament.mondayDisabled;
      }
      if (tueDate !== undefined) {
        if (tueDate) {
          nextExtra.push(tueDate);
        } else {
          const targetTue = activeSun ? this.addDaysToIsoDate(activeSun, 2) : null;
          if (targetTue) nextExtra = nextExtra.filter(d => d !== targetTue);
          if (this.scheduleSelectedDay === "martedi" || this.scheduleSelectedDay === this.getExtraDayKey(targetTue)) {
            this.scheduleSelectedDay = "sabato";
          }
        }
        delete this.state.tournament.tuesdayDate;
        delete this.state.tournament.tuesdayDisabled;
      }

      const normalizedExtra = this.normalizeExtraDatesList(nextExtra, activeSat, activeSun, this.state.tournament.disabledExtraDates);
      if (normalizedExtra.length > 0) {
        this.state.tournament.extraDates = normalizedExtra;
      } else {
        delete this.state.tournament.extraDates;
      }

      this.persistTournamentDates("Date del fine settimana aggiornate!");
    }

    addExtraWeekendDate(dateStr) {
      if (!this.isAdmin) return;
      const dt = this.parseIsoDateLocal(dateStr);
      if (!dt) return;
      const iso = this.formatIsoDateLocal(dt);
      const { satDate, sunDate } = this.getTournamentWeekendDates(this.getAllMatches());
      if (iso === satDate || iso === sunDate) {
        this.showToast("Questa data è già impostata come Sabato o Domenica del weekend.", "info");
        return;
      }

      if (!this.state.tournament) this.state.tournament = {};
      const { extraDates: existingExtra, disabledExtraDates } = this.getStoredExtraDates(satDate, sunDate);
      const nextDisabled = disabledExtraDates.filter(d => d !== iso);
      const normalized = this.normalizeExtraDatesList([...existingExtra, iso], satDate, sunDate, nextDisabled);

      if (normalized.length > 0) this.state.tournament.extraDates = normalized;
      else delete this.state.tournament.extraDates;
      if (nextDisabled.length > 0) this.state.tournament.disabledExtraDates = nextDisabled;
      else delete this.state.tournament.disabledExtraDates;

      delete this.state.tournament.mondayDate;
      delete this.state.tournament.tuesdayDate;
      delete this.state.tournament.mondayDisabled;
      delete this.state.tournament.tuesdayDisabled;

      this.scheduleSelectedDay = this.getExtraDayKey(iso);
      this.persistTournamentDates(`Giorno extra aggiunto: ${this.getWeekdayTitleLabel(iso)} ${this.formatDate(iso)}!`);
    }

    updateExtraWeekendDate(oldDate, newDate) {
      if (!this.isAdmin) return;
      const dt = this.parseIsoDateLocal(newDate);
      if (!dt) return;
      const nextIso = this.formatIsoDateLocal(dt);
      const { satDate, sunDate } = this.getTournamentWeekendDates(this.getAllMatches());
      if (nextIso === satDate || nextIso === sunDate) {
        this.showToast("Questa data coincide già con Sabato o Domenica del weekend.", "info");
        this.renderScheduleView();
        return;
      }

      if (!this.state.tournament) this.state.tournament = {};
      const { extraDates: existingExtra, disabledExtraDates } = this.getStoredExtraDates(satDate, sunDate);
      const filtered = existingExtra.filter(d => d !== oldDate);
      const nextDisabled = disabledExtraDates.filter(d => d !== nextIso);
      if (oldDate && oldDate !== nextIso && !nextDisabled.includes(oldDate)) {
        nextDisabled.push(oldDate);
      }

      const normalized = this.normalizeExtraDatesList([...filtered, nextIso], satDate, sunDate, nextDisabled);
      if (normalized.length > 0) this.state.tournament.extraDates = normalized;
      else delete this.state.tournament.extraDates;
      if (nextDisabled.length > 0) this.state.tournament.disabledExtraDates = nextDisabled;
      else delete this.state.tournament.disabledExtraDates;

      delete this.state.tournament.mondayDate;
      delete this.state.tournament.tuesdayDate;
      delete this.state.tournament.mondayDisabled;
      delete this.state.tournament.tuesdayDisabled;

      if (this.scheduleSelectedDay === this.getExtraDayKey(oldDate)) {
        this.scheduleSelectedDay = this.getExtraDayKey(nextIso);
      }
      this.persistTournamentDates("Giorno extra aggiornato!");
    }

    removeExtraWeekendDate(dateStr) {
      if (!this.isAdmin) return;
      const { satDate, sunDate } = this.getTournamentWeekendDates(this.getAllMatches());
      if (!this.state.tournament) this.state.tournament = {};
      const { extraDates: existingExtra, disabledExtraDates } = this.getStoredExtraDates(satDate, sunDate);
      const nextDisabled = Array.from(new Set([...disabledExtraDates, dateStr].filter(Boolean)));
      const normalized = this.normalizeExtraDatesList(existingExtra.filter(d => d !== dateStr), satDate, sunDate, nextDisabled);

      if (normalized.length > 0) this.state.tournament.extraDates = normalized;
      else delete this.state.tournament.extraDates;
      if (nextDisabled.length > 0) this.state.tournament.disabledExtraDates = nextDisabled;
      else delete this.state.tournament.disabledExtraDates;

      delete this.state.tournament.mondayDate;
      delete this.state.tournament.tuesdayDate;
      delete this.state.tournament.mondayDisabled;
      delete this.state.tournament.tuesdayDisabled;

      if (this.scheduleSelectedDay === this.getExtraDayKey(dateStr) || this.scheduleSelectedDay === "lunedi" || this.scheduleSelectedDay === "martedi") {
        this.scheduleSelectedDay = "sabato";
      }
      this.persistTournamentDates(`Giorno extra (${this.getWeekdayTitleLabel(dateStr)}) rimosso.`, "info");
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
      this.setWeekendDates(satStr, sunStr);
    }

    toggleAddExtraDayPicker(forceState = null) {
      if (!this.isAdmin) return;
      const scrollY = window.scrollY || window.pageYOffset || (document.documentElement ? document.documentElement.scrollTop : 0) || 0;
      this.showAddExtraDayPicker = typeof forceState === "boolean" ? forceState : !this.showAddExtraDayPicker;
      this.renderScheduleView();
      window.scrollTo({ top: scrollY, behavior: "instant" });
      requestAnimationFrame(() => window.scrollTo({ top: scrollY, behavior: "instant" }));
    }

    confirmAddExtraWeekendDate(explicitDate = null) {
      if (!this.isAdmin) return;
      const inputEl = document.getElementById("admin-weekend-add-extra-input");
      const val = explicitDate || (inputEl ? inputEl.value : "");
      if (!val) {
        this.showToast("Scegli prima una data per il giorno extra.", "warning");
        return;
      }
      this.showAddExtraDayPicker = false;
      this.addExtraWeekendDate(val);
    }

    setScheduleLayoutMode(mode) {
      const scrollY = window.scrollY || window.pageYOffset || (document.documentElement ? document.documentElement.scrollTop : 0) || 0;
      this.scheduleLayoutMode = mode === "cards" ? "cards" : "grid";
      this.renderScheduleView();
      window.scrollTo({ top: scrollY, behavior: "instant" });
      requestAnimationFrame(() => window.scrollTo({ top: scrollY, behavior: "instant" }));
    }

    openDatePicker(inputId, evt) {
      if (evt && typeof evt.stopPropagation === 'function') {
        try { evt.stopPropagation(); } catch (e) {}
      }
      const input = typeof inputId === 'string' ? document.getElementById(inputId) : inputId;
      if (!input) return;
      try {
        if (typeof input.showPicker === 'function') {
          input.showPicker();
          return;
        }
      } catch (e) {}
      try {
        input.focus();
        input.click();
      } catch (e) {}
    }

    handleClearAllWeekendMatches() {
      if (!this.isAdmin) return;
      const allMatches = this.getAllMatches();
      const { satDate, sunDate, extraDates } = this.getTournamentWeekendDates(allMatches);
      const extraKeys = (extraDates || []).map(d => this.getExtraDayKey(d));

      const isInActiveWeekend = (m) => {
        if (!m || !m.dateTime) return false;
        if (this.isMatchOnDay(m, "sabato", satDate, sunDate, extraDates)) return true;
        if (this.isMatchOnDay(m, "domenica", satDate, sunDate, extraDates)) return true;
        return extraKeys.some(k => this.isMatchOnDay(m, k, satDate, sunDate, extraDates));
      };

      const weekendMatches = allMatches.filter(item => isInActiveWeekend(item.match));
      if (weekendMatches.length === 0) {
        this.showToast("Nessuna partita programmata nel fine settimana corrente.", "info");
        return;
      }

      const completedCount = weekendMatches.filter(item => item.match.status === "completato").length;
      const pendingCount = weekendMatches.length - completedCount;
      const weekendLabel = [
        satDate ? `Sab ${this.formatDayDate(satDate)}` : null,
        sunDate ? `Dom ${this.formatDayDate(sunDate)}` : null,
        ...(extraDates || []).map(d => `${this.getWeekdayTitleLabel(d).slice(0, 3)} ${this.formatDayDate(d)}`)
      ].filter(Boolean).join(" / ");

      const completedWarning = completedCount > 0
        ? `\n⚠️ Include ${completedCount} ${completedCount === 1 ? 'partita già completata' : 'partite già completate'} (i relativi punti in classifica verrebbero rimossi).`
        : "";

      const confirmed = confirm(
        `Vuoi rimuovere gli incontri del weekend attivo (${weekendLabel})?\n\n` +
        `• Partite in programma / live: ${pendingCount}\n` +
        `• Partite completate: ${completedCount}${completedWarning}\n\n` +
        `Lo storico dei weekend passati, gli atleti e i loro account rimarranno completamente intatti.`
      );
      if (!confirmed) return;

      const weekendGroupIds = new Set(
        weekendMatches.filter(item => item.type === "group").map(item => item.match.id)
      );
      const weekendBracketIds = new Set(
        weekendMatches.filter(item => item.type === "bracket").map(item => item.match.id)
      );

      let removedGroupCount = 0;
      let clearedBracketCount = 0;

      TournamentManager.CATEGORIES.forEach(cat => {
        if (this.state.categoryGroups && this.state.categoryGroups[cat] && this.state.categoryGroups[cat].single) {
          const single = this.state.categoryGroups[cat].single;
          const before = (single.matches || []).length;
          single.matches = (single.matches || []).filter(m => !weekendGroupIds.has(m.id));
          removedGroupCount += (before - single.matches.length);
        }
        if (this.state.categoryBrackets && this.state.categoryBrackets[cat] && this.state.categoryBrackets[cat].rounds) {
          this.state.categoryBrackets[cat].rounds.forEach(round => {
            (round.matches || []).forEach(m => {
              if (weekendBracketIds.has(m.id)) {
                m.dateTime = "";
                m.court = "";
                if (m.status !== "completato") {
                  m.status = "in_programma";
                }
                clearedBracketCount++;
              }
            });
          });
        }
      });

      this.saveState(["categoryGroups", "categoryBrackets"]);
      this.render();
      const parts = [];
      if (removedGroupCount > 0) parts.push(`${removedGroupCount} ${removedGroupCount === 1 ? 'partita girone eliminata' : 'partite girone eliminate'}`);
      if (clearedBracketCount > 0) parts.push(`${clearedBracketCount} ${clearedBracketCount === 1 ? 'orario tabellone liberato' : 'orari tabellone liberati'}`);
      this.showToast(`Weekend ripulito: ${parts.join(', ') || 'nessuna modifica'}. Storico preservato!`, "success");
    }

    getTournamentWeekendDates(allMatches) {
      let satDate = this.state.tournament?.saturdayDate || null;
      let sunDate = this.state.tournament?.sundayDate || null;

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

      const { extraDates: storedExtra, disabledExtraDates } = this.getStoredExtraDates(satDate, sunDate);
      const disabledSet = new Set(disabledExtraDates);
      const detectedExtra = [];

      // Rileva automaticamente giornate adiacenti al weekend (es. venerdì prima o lunedì/martedì dopo) se hanno partite assegnate e non sono state rimosse dall'Admin
      (allMatches || []).forEach(item => {
        const dt = item.match && item.match.dateTime;
        if (!dt || dt.length < 10) return;
        const dStr = dt.substring(0, 10);
        if (dStr === satDate || dStr === sunDate || disabledSet.has(dStr)) return;
        const diffFromSat = satDate ? this.diffDaysIso(satDate, dStr) : null;
        const diffFromSun = sunDate ? this.diffDaysIso(sunDate, dStr) : null;
        const inWeekendExtension = (diffFromSat !== null && diffFromSat >= -2 && diffFromSat <= -1)
          || (diffFromSun !== null && diffFromSun >= 1 && diffFromSun <= 4);
        if (inWeekendExtension) {
          detectedExtra.push(dStr);
        }
      });

      const extraDates = this.normalizeExtraDatesList([...storedExtra, ...detectedExtra], satDate, sunDate, disabledExtraDates);
      return { satDate, sunDate, extraDates };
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

    isMatchOnDay(m, targetDay, satDate, sunDate, extraDates = []) {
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
      const extraTargetDate = this.parseExtraDayKey(targetDay, extraDates);
      if (extraTargetDate) {
        return dStr === extraTargetDate;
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

    formatWeekendRangeLabel(startDateObj, endDateObj) {
      if (!startDateObj || !endDateObj) return "";
      const months = ['Gen', 'Feb', 'Mar', 'Apr', 'Mag', 'Giu', 'Lug', 'Ago', 'Set', 'Ott', 'Nov', 'Dic'];
      const startDay = startDateObj.getDate();
      const endDay = endDateObj.getDate();
      const startMonth = months[startDateObj.getMonth()];
      const endMonth = months[endDateObj.getMonth()];
      const curYear = new Date().getFullYear();

      if (startDateObj.getFullYear() !== endDateObj.getFullYear()) {
        return `Weekend ${startDay} ${startMonth} ${startDateObj.getFullYear()} - ${endDay} ${endMonth} ${endDateObj.getFullYear()}`;
      }
      const yearSuffix = startDateObj.getFullYear() !== curYear ? ' ' + startDateObj.getFullYear() : '';
      if (startDateObj.getMonth() === endDateObj.getMonth()) {
        return `Weekend ${startDay} - ${endDay} ${startMonth}${yearSuffix}`;
      }
      return `Weekend ${startDay} ${startMonth} - ${endDay} ${endMonth}${yearSuffix}`;
    }

    getWeekendRangeForDate(dStr) {
      const dateObj = this.parseIsoDateLocal(dStr);
      if (!dateObj) return null;

      const dayOfWeek = dateObj.getDay(); // 0 Sun, 1 Mon, ..., 6 Sat
      const sat = new Date(dateObj);
      const sun = new Date(dateObj);

      if (dayOfWeek === 6) {
        // Sabato
        sun.setDate(dateObj.getDate() + 1);
      } else if (dayOfWeek === 0) {
        // Domenica
        sat.setDate(dateObj.getDate() - 1);
      } else if (dayOfWeek === 1 || dayOfWeek === 2) {
        // Lunedì-Martedì: estensione naturale del weekend appena trascorso (Sab/Dom)
        const offsetBack = dayOfWeek === 1 ? 2 : 3;
        sat.setDate(dateObj.getDate() - offsetBack);
      } else {
        // Mercoledì-Venerdì: associa al weekend della settimana corrente (Sabato/Domenica)
        sat.setDate(dateObj.getDate() + (6 - dayOfWeek));
        sun.setDate(dateObj.getDate() + (7 - dayOfWeek));
      }

      const satIso = this.formatIsoDateLocal(sat);
      const sunIso = this.formatIsoDateLocal(sun);
      const key = satIso;
      const label = this.formatWeekendRangeLabel(sat, sun);

      return { key, satIso, sunIso, label };
    }

    getHistoricalWeekends(matches, currentSatDate, currentSunDate, currentExtraDates = []) {
      const extraKeys = (currentExtraDates || []).map(d => this.getExtraDayKey(d));
      const pastMatches = (matches || []).filter(x => {
        if (!x.match || !x.match.dateTime) return false;
        if (this.isMatchOnDay(x.match, "sabato", currentSatDate, currentSunDate, currentExtraDates)) return false;
        if (this.isMatchOnDay(x.match, "domenica", currentSatDate, currentSunDate, currentExtraDates)) return false;
        if (extraKeys.some(k => this.isMatchOnDay(x.match, k, currentSatDate, currentSunDate, currentExtraDates))) return false;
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
        } else {
          const entry = weekendMap.get(key);
          const curEnd = dtStr > entry.sunIso ? dtStr : (sunIso > entry.sunIso ? sunIso : entry.sunIso);
          if (curEnd > entry.sunIso) {
            entry.sunIso = curEnd;
            const satObj = this.parseIsoDateLocal(entry.satIso);
            const endObj = this.parseIsoDateLocal(entry.sunIso);
            if (satObj && endObj) {
              entry.label = this.formatWeekendRangeLabel(satObj, endObj);
            }
          }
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
      if (day && (day === "sabato" || day === "domenica" || day === "other" || day === "history" || day.startsWith("extra:") || day === "lunedi" || day === "martedi")) {
        if (day === "other") {
          this.scheduleSelectedDay = "history";
        } else if (day === "lunedi" || day === "martedi") {
          const { extraDates } = this.getTournamentWeekendDates(this.getAllMatches());
          const matchedExtra = this.parseExtraDayKey(day, extraDates);
          this.scheduleSelectedDay = matchedExtra ? this.getExtraDayKey(matchedExtra) : "sabato";
        } else {
          this.scheduleSelectedDay = day;
        }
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

      const { satDate, sunDate, extraDates } = this.getTournamentWeekendDates(allMatches);
      let dayMeta = null;
      if (this.scheduleSelectedDay === "sabato") {
        dayMeta = { label: "Sabato", date: satDate };
      } else if (this.scheduleSelectedDay === "domenica") {
        dayMeta = { label: "Domenica", date: sunDate };
      } else {
        const extraDate = this.parseExtraDayKey(this.scheduleSelectedDay, extraDates);
        if (extraDate && extraDates.includes(extraDate)) {
          dayMeta = { label: this.getWeekdayTitleLabel(extraDate), date: extraDate };
        }
      }

      if (!dayMeta) return null;

      const rawDayMatches = matchesForCategory.filter(x =>
        this.isMatchOnDay(x.match, this.scheduleSelectedDay, satDate, sunDate, extraDates)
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

    getShortPlayerLabelForGrid(playerObj, fallbackId = "") {
      if (playerObj) {
        if (typeof this.splitName === "function") {
          const { lastName, firstName } = this.splitName(playerObj);
          if (lastName) {
            const init = firstName ? ` ${firstName.charAt(0).toUpperCase()}.` : "";
            return `${lastName}${init}`;
          }
        }
        const raw = String(playerObj.name || "").trim();
        if (raw) {
          const parts = raw.split(/\s+/);
          return parts.length > 1 ? `${parts[parts.length - 1]} ${parts[0].charAt(0)}.` : raw;
        }
      }
      return fallbackId || "In attesa";
    }

    getScheduleGridShortCategory(cat) {
      if (cat === "Pre Agonistica U12") return "U12";
      if (cat === "Pre Agonistica") return "PA";
      if (cat === "SAT") return "SAT";
      return String(cat || "").slice(0, 6);
    }

    getCourtStructureTag(courtName) {
      if (typeof this.getCourtStructure === "function") {
        const st = this.getCourtStructure(courtName);
        if (st) return st.label.split(" (")[0];
      }
      const m = String(courtName || "").match(/(\d+)/);
      const n = m ? m[1] : "";
      if (n === "0" || n === "1") return "Struttura 0–1";
      if (n === "3" || n === "4") return "Struttura 3–4";
      if (n === "5" || n === "6" || n === "7") return "Struttura 5–6–7";
      return "";
    }

    parseMatchTimeMinutes(dateTimeStr) {
      if (!dateTimeStr || !dateTimeStr.includes("T")) return null;
      const tPart = dateTimeStr.split("T")[1] || "";
      const parts = tPart.split(":");
      const h = parseInt(parts[0], 10);
      const m = parseInt(parts[1] || "0", 10);
      if (isNaN(h) || isNaN(m)) return null;
      return h * 60 + m;
    }

    renderScheduleWansportGridHtml(courtsList, dayMatches, activeDayDate, dayLabel) {
      const isAdminEditable = !!(this.isAdmin && !this.viewAsUser);

      // Calcola finestra oraria (default 09:00–20:00 stile Wansport, estesa automaticamente se ci sono match fuori fascia)
      let startHour = 9;
      let endHour = 20; // ultima colonna = 19:00 (copre 19:00–20:00)
      let earliestMatchMin = null;

      (dayMatches || []).forEach(item => {
        const m = item.match;
        if (!m || !m.dateTime) return;
        const sMin = this.parseMatchTimeMinutes(m.dateTime);
        if (sMin === null) return;
        const dur = this.getMatchDurationMinutes(item.category);
        const eMin = sMin + dur;
        if (earliestMatchMin === null || sMin < earliestMatchMin) earliestMatchMin = sMin;
        if (sMin < startHour * 60) startHour = Math.max(7, Math.floor(sMin / 60));
        if (eMin > endHour * 60) endHour = Math.min(23, Math.ceil(eMin / 60));
      });

      const hours = [];
      for (let h = startHour; h < endHour; h++) hours.push(h);
      const startMinTotal = startHour * 60;
      const totalSpanMin = hours.length * 60;
      const colWidthPx = 92;
      const trackMinWidthPx = hours.length * colWidthPx;
      const laneHeightPx = 68;

      // Salva parametri per eventuale auto-scroll orizzontale su smartphone verso il primo incontro
      this._scheduleGridScrollMeta = {
        key: `${activeDayDate || dayLabel}|${this.scheduleCategoryFilter || 'all'}|${this.scheduleSearchQuery || ''}`,
        startMinTotal,
        totalSpanMin,
        earliestMatchMin
      };

      const hasSearch = Boolean((this.scheduleSearchQuery || "").trim());

      return `
        <div class="no-print space-y-3">
          <!-- Legenda Compatta Stile Wansport -->
          <div class="bg-white rounded-2xl border border-gray-200 px-3.5 py-2.5 shadow-2xs flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div class="flex items-center gap-2.5 flex-wrap font-bold text-slate-700">
              <span class="inline-flex items-center gap-1.5"><span class="w-3 h-3 rounded bg-blue-700 inline-block shadow-2xs"></span> Pre Ag. U12 (1h30)</span>
              <span class="inline-flex items-center gap-1.5"><span class="w-3 h-3 rounded bg-purple-700 inline-block shadow-2xs"></span> Pre Agonistica (1h30)</span>
              <span class="inline-flex items-center gap-1.5"><span class="w-3 h-3 rounded bg-[#b8463f] inline-block shadow-2xs"></span> SAT (1h)</span>
              <span class="inline-flex items-center gap-1.5"><span class="w-3 h-3 rounded bg-emerald-600 inline-block shadow-2xs"></span> Terminato</span>
              <span class="inline-flex items-center gap-1.5"><span class="w-3 h-3 rounded bg-amber-500 inline-block shadow-2xs"></span> Live</span>
              ${this.user ? `<span class="inline-flex items-center gap-1.5"><span class="w-3 h-3 rounded bg-yellow-400 border border-blue-950 inline-block shadow-2xs"></span> Tuo Match</span>` : ''}
            </div>
            <span class="text-[10.5px] text-gray-500 font-medium">
              ${isAdminEditable
                ? 'Tocca una <strong>partita</strong> per risultati/modifica o un\'<strong>ora grigia</strong> per inserirne una nuova'
                : 'Tocca una <strong>partita</strong> per dettagli e promemoria calendario'}
            </span>
          </div>

          <!-- GRIGLIA ORIZZONTALE CAMPI STILE WANSPORT (SCROLL UNIFICATO) -->
          <div class="bg-slate-100/95 rounded-2xl border border-gray-200 shadow-sm p-3 sm:p-4">
            <div id="schedule-wansport-scroll" class="overflow-x-auto pb-1.5">
              <div style="min-width: ${trackMinWidthPx}px;" class="space-y-3">
                ${courtsList.map(court => {
                  const courtId = (court.name || "").toLowerCase().replace(/[^a-z0-9]/g, '-');
                  const safeCourtJs = String(court.name).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
                  const isGreenset = court.surface.includes("Greenset");
                  const titleText = `${court.label.toUpperCase()} - ${isGreenset ? 'GREENSET' : 'TERRA'}`;
                  const structTag = this.getCourtStructureTag(court.name);

                  const courtMatches = (dayMatches || [])
                    .filter(item => this.isMatchOnCourt(item.match, court))
                    .map(item => {
                      const sMin = this.parseMatchTimeMinutes(item.match.dateTime);
                      const dur = this.getMatchDurationMinutes(item.category);
                      return { item, sMin, eMin: sMin !== null ? sMin + dur : null, dur };
                    })
                    .filter(x => x.sMin !== null)
                    .sort((a, b) => a.sMin - b.sMin);

                  // Se è attiva una ricerca per atleta e questo campo non ha risultati, lo rendiamo discreto
                  const isDimmedBySearch = hasSearch && courtMatches.length === 0;

                  // Assegna corsie (lane) se due partite si sovrappongono sullo stesso campo
                  const laneEnds = [];
                  courtMatches.forEach(entry => {
                    let lane = laneEnds.findIndex(endT => endT <= entry.sMin);
                    if (lane === -1) {
                      lane = laneEnds.length;
                      laneEnds.push(entry.eMin);
                    } else {
                      laneEnds[lane] = entry.eMin;
                    }
                    entry.lane = lane;
                  });
                  const laneCount = Math.max(1, laneEnds.length);
                  const trackHeightPx = laneCount * laneHeightPx;

                  return `
                    <div id="court-card-${courtId}" class="space-y-1 transition-all rounded-xl ${isDimmedBySearch ? 'opacity-45' : ''}">
                      <!-- Intestazione Campo stile Wansport (sticky a sinistra su mobile) -->
                      <div class="sticky left-0 w-fit max-w-full flex items-center gap-2 flex-wrap px-0.5 z-10">
                        <span class="w-2.5 h-2.5 rounded-full flex-shrink-0 ${isGreenset ? 'bg-emerald-500' : 'bg-amber-600'}"></span>
                        <span class="text-xs font-extrabold tracking-wide text-slate-700">${titleText}</span>
                        ${structTag ? `<span class="text-[9.5px] font-bold px-1.5 py-0.2 rounded bg-slate-200/90 text-slate-600">${structTag}</span>` : ''}
                        <span class="text-[10px] font-black px-2 py-0.2 rounded-full ${courtMatches.length > 0 ? 'bg-blue-900 text-yellow-300' : 'bg-gray-200 text-gray-500'}">
                          ${courtMatches.length} ${courtMatches.length === 1 ? 'partita' : 'partite'}
                        </span>
                        ${isAdminEditable ? `
                          <button type="button" onclick="app.openAssignCourtModal('${safeCourtJs}', '${activeDayDate}')" title="Assegna o crea una partita su ${court.label}" class="text-[10px] font-black px-2 py-0.5 rounded-md bg-yellow-400 hover:bg-yellow-300 text-blue-950 border border-yellow-500/40 shadow-2xs transition cursor-pointer">
                            + Partita
                          </button>
                        ` : ''}
                      </div>

                      <!-- Barra Oraria Orizzontale Stile Wansport -->
                      <div class="relative rounded-lg overflow-hidden border border-gray-300 bg-gray-200 select-none shadow-2xs" style="height: ${trackHeightPx}px;">
                        <!-- Sfondo colonne orarie (ogni ora divisa in 2 mezz'ore) -->
                        <div class="grid h-full" style="grid-template-columns: repeat(${hours.length}, minmax(0, 1fr));">
                          ${hours.map(h => {
                            const hh = String(h).padStart(2, "0");
                            const t0 = `${hh}:00`;
                            const t1 = `${hh}:30`;
                            return `
                              <div class="relative h-full flex border-r border-white/95 last:border-r-0">
                                ${isAdminEditable ? `
                                  <button type="button" onclick="app.openCreateMatchModal(null, '${safeCourtJs}', '${activeDayDate}T${t0}')" title="Clicca per creare una partita su ${court.label} alle ${t0}" class="w-1/2 h-full border-r border-white/50 bg-gray-200/95 hover:bg-blue-100/90 transition cursor-pointer"></button>
                                  <button type="button" onclick="app.openCreateMatchModal(null, '${safeCourtJs}', '${activeDayDate}T${t1}')" title="Clicca per creare una partita su ${court.label} alle ${t1}" class="w-1/2 h-full bg-gray-200/95 hover:bg-blue-100/90 transition cursor-pointer"></button>
                                ` : `
                                  <div class="w-1/2 h-full border-r border-white/50 bg-gray-200/95"></div>
                                  <div class="w-1/2 h-full bg-gray-200/95"></div>
                                `}
                                <div class="pointer-events-none absolute inset-0 flex items-center justify-center">
                                  <span class="text-xs sm:text-[13px] font-bold tracking-tight text-slate-600/85">${hh}:00</span>
                                </div>
                              </div>
                            `;
                          }).join('')}
                        </div>

                        <!-- Blocchi Partite sovrapposti sull'esatta durata oraria -->
                        ${courtMatches.map(entry => {
                          const { item, sMin, dur, lane } = entry;
                          const m = item.match;
                          const p1 = this.tournamentManager.getPlayer(m.player1Id);
                          const p2 = this.tournamentManager.getPlayer(m.player2Id);
                          const p1Short = this.getShortPlayerLabelForGrid(p1, m.player1Id || "In attesa");
                          const p2Short = this.getShortPlayerLabelForGrid(p2, m.player2Id || "In attesa");
                          const p1Full = p1 ? p1.name : (m.player1Id || "In attesa");
                          const p2Full = p2 ? p2.name : (m.player2Id || "In attesa");
                          const timeRange = this.formatMatchTimeRange(m.dateTime, item.category);
                          const timeShort = timeRange ? `${timeRange.start}–${timeRange.end}` : "";
                          const catShort = this.getScheduleGridShortCategory(item.category);

                          const isUserMatch = this.user && this.isMatchForUser(m, this.user);
                          const isLive = m.status === "in_corso";
                          const isCompleted = m.status === "completato";

                          const leftPct = Math.max(0, ((sMin - startMinTotal) / totalSpanMin) * 100);
                          const widthPct = Math.min(100 - leftPct, (dur / totalSpanMin) * 100);
                          const topPx = lane * laneHeightPx + 3;
                          const tileHeightPx = laneHeightPx - 6;

                          let tileStyle = "bg-blue-700 hover:bg-blue-800 text-white border-blue-950/30";
                          let subTextCls = "text-white/85";
                          let badgeHtml = `<span class="text-[8.5px] font-black px-1 py-0.2 rounded bg-black/20 text-white/95 uppercase flex-shrink-0">${catShort}</span>`;

                          if (isUserMatch) {
                            tileStyle = "bg-gradient-to-br from-yellow-400 to-amber-300 hover:from-yellow-300 hover:to-amber-200 text-blue-950 border-2 border-blue-950 ring-2 ring-yellow-300/80 shadow-md z-20";
                            subTextCls = "text-blue-950/80";
                            badgeHtml = isCompleted && m.scores
                              ? `<span class="text-[9px] font-mono font-black px-1.5 py-0.2 rounded bg-blue-950 text-yellow-300 flex-shrink-0">${this.escapeHtml(m.scores)}</span>`
                              : `<span class="text-[8.5px] font-black px-1.5 py-0.2 rounded bg-blue-950 text-yellow-300 uppercase flex-shrink-0">TU</span>`;
                          } else if (isLive) {
                            tileStyle = "bg-amber-500 hover:bg-amber-600 text-white border-amber-800/40 shadow-sm z-10";
                            subTextCls = "text-amber-50";
                            badgeHtml = `<span class="inline-flex items-center gap-0.5 text-[8.5px] font-black px-1 py-0.2 rounded bg-white text-amber-700 uppercase flex-shrink-0"><span class="w-1.5 h-1.5 rounded-full bg-amber-600 animate-pulse"></span>LIVE</span>`;
                          } else if (isCompleted) {
                            tileStyle = "bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-900/30 shadow-sm";
                            subTextCls = "text-emerald-100";
                            badgeHtml = m.scores
                              ? `<span class="text-[9px] font-mono font-black px-1.5 py-0.2 rounded bg-white/20 text-white flex-shrink-0">${this.escapeHtml(m.scores)}</span>`
                              : `<span class="text-[8.5px] font-black px-1 py-0.2 rounded bg-white/20 text-white flex-shrink-0">✓</span>`;
                          } else if (item.category === "Pre Agonistica") {
                            tileStyle = "bg-purple-700 hover:bg-purple-800 text-white border-purple-950/30 shadow-sm";
                          } else if (item.category === "SAT") {
                            tileStyle = "bg-[#b8463f] hover:bg-[#9e3832] text-white border-[#7c2722]/40 shadow-sm";
                          }

                          const safeTypeJs = String(item.type || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'");
                          const safeGroupJs = String(item.groupKey !== undefined ? item.groupKey : item.roundIndex).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
                          const safeMatchIdJs = String(m.id || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'");
                          const safeCatJs = String(item.category || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'");
                          const tooltipText = `${p1Full} vs ${p2Full} • ${timeShort} • ${item.category}${isCompleted && m.scores ? ` (${m.scores})` : ''}`;

                          return `
                            <button type="button"
                              onclick="app.openScheduleMatchDetailModal('${safeTypeJs}', '${safeGroupJs}', '${safeMatchIdJs}', '${safeCatJs}')"
                              title="${this.escapeHtml(tooltipText)}"
                              style="left: calc(${leftPct.toFixed(4)}% + 2px); width: calc(${widthPct.toFixed(4)}% - 4px); top: ${topPx}px; height: ${tileHeightPx}px;"
                              class="absolute rounded-md border px-2 py-1 text-left flex flex-col justify-between overflow-hidden transition cursor-pointer z-10 ${tileStyle}">
                              <div class="flex items-start justify-between gap-1 min-w-0">
                                <div class="min-w-0 leading-tight">
                                  <div class="text-[11px] font-black truncate">${this.escapeHtml(p1Short)}</div>
                                  <div class="text-[10.5px] font-bold truncate opacity-95">${this.escapeHtml(p2Short)}</div>
                                </div>
                                ${badgeHtml}
                              </div>
                              <div class="flex items-center justify-between gap-1 text-[9.5px] font-mono font-bold ${subTextCls} leading-none pt-0.5">
                                <span class="truncate">${timeShort}</span>
                                ${(isCompleted || isLive || isUserMatch) ? `<span class="text-[8.5px] font-sans font-extrabold uppercase opacity-90 flex-shrink-0">${catShort}</span>` : ''}
                              </div>
                            </button>
                          `;
                        }).join('')}
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            </div>
          </div>
        </div>
      `;
    }

    openScheduleMatchDetailModal(type, groupKeyOrRound, matchId, category) {
      const contentEl = document.getElementById("schedule-match-detail-content");
      if (!contentEl) return;

      const allMatches = this.getAllMatches();
      const found = allMatches.find(item =>
        item.match && item.match.id === matchId && (!category || item.category === category)
      ) || allMatches.find(item => item.match && item.match.id === matchId);

      if (!found) {
        this.showToast("Partita non trovata.", "warning");
        return;
      }

      const m = found.match;
      const p1 = this.tournamentManager.getPlayer(m.player1Id);
      const p2 = this.tournamentManager.getPlayer(m.player2Id);
      const p1Name = p1 ? p1.name : (m.player1Id || "In attesa");
      const p2Name = p2 ? p2.name : (m.player2Id || "In attesa");
      const timeRange = m.dateTime ? this.formatMatchTimeRange(m.dateTime, found.category) : null;
      const formatInfo = this.getCategoryFormatInfo(found.category);
      const dateLong = m.dateTime ? this.formatLongDayDate(m.dateTime.substring(0, 10)) : "Data da definire";
      const structTag = m.court ? this.getCourtStructureTag(m.court) : "";

      const isLive = m.status === "in_corso";
      const isCompleted = m.status === "completato";
      const isAdminEditable = !!(this.isAdmin && !this.viewAsUser);

      const safeType = String(found.type || type || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'");
      const safeGroup = String(found.groupKey !== undefined ? found.groupKey : (found.roundIndex !== undefined ? found.roundIndex : groupKeyOrRound)).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
      const safeMatchId = String(m.id || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'");
      const safeCat = String(found.category || category || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'");
      const safeP1Id = p1 ? String(p1.id).replace(/\\/g, "\\\\").replace(/'/g, "\\'") : "";
      const safeP2Id = p2 ? String(p2.id).replace(/\\/g, "\\\\").replace(/'/g, "\\'") : "";

      const statusBadge = isLive
        ? `<span class="inline-flex items-center gap-1 bg-amber-500 text-white text-[10px] font-black px-2.5 py-0.5 rounded-full"><span class="w-1.5 h-1.5 rounded-full bg-white animate-pulse"></span> Live in Corso</span>`
        : isCompleted
          ? `<span class="bg-emerald-500 text-white text-[10px] font-black px-2.5 py-0.5 rounded-full">Terminato</span>`
          : `<span class="bg-yellow-400 text-blue-950 text-[10px] font-black px-2.5 py-0.5 rounded-full">In Programma</span>`;

      contentEl.innerHTML = `
        <!-- Header Modale -->
        <div class="bg-gradient-to-r from-slate-950 via-blue-950 to-indigo-950 text-white p-4 sm:p-5 flex items-start justify-between gap-3">
          <div class="min-w-0">
            <div class="flex items-center gap-2 flex-wrap mb-1">
              <span class="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded bg-white/15 text-yellow-300 border border-yellow-400/30">${this.escapeHtml(found.category)}</span>
              ${statusBadge}
            </div>
            <h3 class="text-base sm:text-lg font-black tracking-tight truncate">${this.escapeHtml(found.phase)}</h3>
            <p class="text-[11px] text-blue-200 font-medium mt-0.5">${formatInfo.shortDuration} • ${formatInfo.subtitle || ''}</p>
          </div>
          <button type="button" onclick="app.closeModal('modal-schedule-match-detail')" class="text-blue-200 hover:text-white bg-white/10 hover:bg-white/20 px-2.5 py-1 rounded-lg text-xs font-bold cursor-pointer flex-shrink-0">
            Chiudi
          </button>
        </div>

        <!-- Corpo -->
        <div class="p-4 sm:p-5 space-y-4">
          <!-- Info Orario & Campo -->
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div class="bg-blue-50/70 border border-blue-200 rounded-xl p-3">
              <span class="text-[10px] font-extrabold uppercase tracking-wider text-blue-800 block">Data & Orario</span>
              <span class="text-xs font-black text-slate-900 block mt-0.5">${this.escapeHtml(dateLong)}</span>
              <span class="text-sm font-mono font-black text-blue-900 block">${timeRange ? timeRange.range : 'Orario da definire'}</span>
            </div>
            <div class="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3">
              <span class="text-[10px] font-extrabold uppercase tracking-wider text-emerald-800 block">Campo</span>
              <span class="text-sm font-black text-slate-900 block mt-0.5">${this.escapeHtml(m.court || 'Da definire')}</span>
              ${structTag ? `<span class="text-[11px] font-semibold text-emerald-800 block">${structTag}</span>` : ''}
            </div>
          </div>

          <!-- Atleti & Punteggio -->
          <div class="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2.5">
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-2 min-w-0">
                <span class="text-sm font-black text-gray-950 truncate">${this.escapeHtml(p1Name)}</span>
                ${p1 && p1.ranking ? `<span class="text-[10px] font-mono bg-white border border-gray-200 text-gray-600 px-1.5 py-0.2 rounded">${this.escapeHtml(p1.ranking)}</span>` : ''}
              </div>
              <div class="flex items-center gap-2 flex-shrink-0">
                ${m.games1 !== null && m.games1 !== undefined ? `<span class="font-mono font-black text-sm bg-blue-950 text-yellow-300 px-2 py-0.5 rounded-lg">${m.games1}</span>` : ''}
                ${p1 ? `<button type="button" onclick="app.closeModal('modal-schedule-match-detail'); app.openPlayerDetailModal('${safeP1Id}', '${safeCat}')" class="text-[10.5px] font-bold text-blue-700 hover:text-blue-900 bg-white hover:bg-blue-50 border border-blue-200 px-2 py-1 rounded-lg cursor-pointer">Scheda</button>` : ''}
              </div>
            </div>

            <div class="flex items-center gap-2">
              <div class="flex-1 h-px bg-slate-200"></div>
              <span class="text-[10px] font-black text-slate-400 tracking-widest">VS</span>
              <div class="flex-1 h-px bg-slate-200"></div>
            </div>

            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-2 min-w-0">
                <span class="text-sm font-black text-gray-950 truncate">${this.escapeHtml(p2Name)}</span>
                ${p2 && p2.ranking ? `<span class="text-[10px] font-mono bg-white border border-gray-200 text-gray-600 px-1.5 py-0.2 rounded">${this.escapeHtml(p2.ranking)}</span>` : ''}
              </div>
              <div class="flex items-center gap-2 flex-shrink-0">
                ${m.games2 !== null && m.games2 !== undefined ? `<span class="font-mono font-black text-sm bg-blue-950 text-yellow-300 px-2 py-0.5 rounded-lg">${m.games2}</span>` : ''}
                ${p2 ? `<button type="button" onclick="app.closeModal('modal-schedule-match-detail'); app.openPlayerDetailModal('${safeP2Id}', '${safeCat}')" class="text-[10.5px] font-bold text-blue-700 hover:text-blue-900 bg-white hover:bg-blue-50 border border-blue-200 px-2 py-1 rounded-lg cursor-pointer">Scheda</button>` : ''}
              </div>
            </div>

            ${isCompleted && m.scores ? `
              <div class="mt-2 pt-2 border-t border-slate-200 text-center text-xs font-mono font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg py-1.5">
                Risultato Finale: <strong>${this.escapeHtml(m.scores)}</strong>
              </div>
            ` : ''}
          </div>

          <!-- Azione Calendario (.ics) per tutti -->
          ${m.dateTime ? `
            <button type="button" onclick="app.downloadMatchIcs('${safeMatchId}', '${safeCat}')" class="w-full py-2.5 px-4 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-900 border border-blue-200 font-black text-xs transition cursor-pointer flex items-center justify-center gap-2">
              <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>
              <span>Aggiungi al Calendario (.ics)</span>
            </button>
          ` : ''}

          <!-- Azioni Rapide Admin -->
          ${isAdminEditable ? `
            <div class="pt-3 border-t border-gray-200 space-y-2">
              <span class="text-[10px] font-black uppercase tracking-wider text-slate-500 block">Azioni Direzione Torneo</span>
              <button type="button" onclick="app.closeModal('modal-schedule-match-detail'); app.openScoreModalForMatch('${safeType}', '${safeGroup}', '${safeMatchId}', '${safeCat}')" class="w-full py-2.5 px-4 rounded-xl ${isCompleted ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-300' : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow'} font-black text-xs transition cursor-pointer flex items-center justify-center gap-1.5">
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"/></svg>
                <span>${isCompleted ? `Modifica Risultato (${this.escapeHtml(m.scores || '')})` : 'Inserisci Risultato'}</span>
              </button>
              <div class="grid grid-cols-3 gap-2">
                <button type="button" onclick="app.closeModal('modal-schedule-match-detail'); app.openScheduleMatchModal('${safeType}', '${safeGroup}', '${safeMatchId}', '${safeCat}')" class="py-2 px-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 font-bold text-xs transition cursor-pointer">
                  Orario / Campo
                </button>
                <button type="button" onclick="app.closeModal('modal-schedule-match-detail'); app.removeMatchSchedule('${safeType}', '${safeGroup}', '${safeMatchId}', '${safeCat}')" class="py-2 px-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 font-bold text-xs transition cursor-pointer">
                  Libera Slot
                </button>
                <button type="button" onclick="app.closeModal('modal-schedule-match-detail'); app.deleteMatch('${safeType}', '${safeGroup}', '${safeMatchId}', '${safeCat}')" class="py-2 px-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs transition cursor-pointer">
                  Elimina
                </button>
              </div>
            </div>
          ` : ''}
        </div>
      `;

      this.openModal("modal-schedule-match-detail");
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

      // Calcolo date e conteggi Sabato, Domenica ed eventuali giorni extra
      const { satDate, sunDate, extraDates } = this.getTournamentWeekendDates(allMatches);
      const satMatches = matchesForCategory.filter(x => this.isMatchOnDay(x.match, "sabato", satDate, sunDate, extraDates));
      const sunMatches = matchesForCategory.filter(x => this.isMatchOnDay(x.match, "domenica", satDate, sunDate, extraDates));
      const extraDayEntries = extraDates.map(dStr => {
        const key = this.getExtraDayKey(dStr);
        const titleLabel = this.getWeekdayTitleLabel(dStr);
        return {
          key,
          label: titleLabel.toUpperCase(),
          titleLabel,
          date: dStr,
          matches: matchesForCategory.filter(x => this.isMatchOnDay(x.match, key, satDate, sunDate, extraDates))
        };
      });
      const historicalWeekends = this.getHistoricalWeekends(matchesForCategory, satDate, sunDate, extraDates);

      // Seleziona il weekend predefinito nello storico se non impostato o non più valido
      if (!this.historySelectedWeekend && historicalWeekends.length > 0) {
        this.historySelectedWeekend = historicalWeekends[0].key;
      } else if (this.historySelectedWeekend && historicalWeekends.length > 0) {
        const exists = historicalWeekends.some(w => w.key === this.historySelectedWeekend);
        if (!exists) {
          this.historySelectedWeekend = historicalWeekends[0].key;
        }
      }

      // Compatibilità con selezioni legacy "lunedi" / "martedi"
      if (this.scheduleSelectedDay === "lunedi" || this.scheduleSelectedDay === "martedi") {
        const legacyDate = this.parseExtraDayKey(this.scheduleSelectedDay, extraDates);
        if (legacyDate) this.scheduleSelectedDay = this.getExtraDayKey(legacyDate);
      }

      // Se non è selezionato un giorno valido, default a sabato
      const validScheduleDays = ["sabato", "domenica", ...extraDayEntries.map(d => d.key), "unscheduled", "history"];
      if (this.scheduleSelectedDay === "other") {
        this.scheduleSelectedDay = "history";
      }
      if (!validScheduleDays.includes(this.scheduleSelectedDay)) {
        this.scheduleSelectedDay = "sabato";
      }

      const weekendDays = [
        { key: "sabato", label: "SABATO", titleLabel: "Sabato", date: satDate, matches: satMatches },
        { key: "domenica", label: "DOMENICA", titleLabel: "Domenica", date: sunDate, matches: sunMatches },
        ...extraDayEntries
      ];
      const dayTitles = weekendDays.map(d => d.titleLabel);
      const daysJoinE = dayTitles.length > 1 ? `${dayTitles.slice(0, -1).join(', ')} e ${dayTitles[dayTitles.length - 1]}` : dayTitles[0];
      const daysJoinO = dayTitles.length > 1 ? `${dayTitles.slice(0, -1).join(', ')} o ${dayTitles[dayTitles.length - 1]}` : dayTitles[0];
      const daysSlash = dayTitles.join(' / ');

      // Elenco 8 campi ufficiali del Momy Sport Village (Campi 0-7)
      const courtsList = this.getCourtsList();

      // Partite dell'utente attualmente collegato (Utente in Evidenza: solo prossime / live)
      const userMatches = this.user ? this.getUserMatches(this.user) : [];
      const upcomingUserMatches = userMatches
        .filter(item => item.match && item.match.status !== "completato")
        .sort((a, b) => {
          if (a.match.status === "in_corso" && b.match.status !== "in_corso") return -1;
          if (b.match.status === "in_corso" && a.match.status !== "in_corso") return 1;
          if (a.match.dateTime && b.match.dateTime) return new Date(a.match.dateTime) - new Date(b.match.dateTime);
          if (a.match.dateTime) return -1;
          if (b.match.dateTime) return 1;
          return 0;
        });
      const completedUserMatches = userMatches.filter(item => item.match && item.match.status === "completato");
      const currentPlayerObj = this.user ? this.getCurrentPlayer() : null;
      const safeCurrentPlayerId = currentPlayerObj ? String(currentPlayerObj.id).replace(/\\/g, "\\\\").replace(/'/g, "\\'") : "";
      const safeCurrentPlayerCat = currentPlayerObj ? String(this.tournamentManager.getPlayerCategory(currentPlayerObj) || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'") : "";

      let html = `<div class="space-y-6">`;

      // ========================================================
      // SEZIONE 1: UTENTE IN EVIDENZA (PROSSIMI INCONTRI + EXPORT .ICS)
      // ========================================================
      if (this.user) {
        if (upcomingUserMatches.length > 0) {
          html += `
            <div class="no-print bg-gradient-to-br from-slate-950 via-blue-950 to-indigo-950 rounded-2xl p-5 sm:p-6 text-white shadow-xl border-2 border-yellow-400 space-y-4">
              
              <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-blue-800/80">
                <div class="flex items-center gap-2.5">
                  <span class="w-3 h-3 rounded-full bg-yellow-400 animate-pulse shadow-xs"></span>
                  <div>
                    <span class="text-[10.5px] font-black uppercase tracking-wider text-yellow-300 block">In Evidenza per il Tuo Account</span>
                    <h3 class="text-lg sm:text-xl font-black text-white tracking-tight">${upcomingUserMatches.length > 1 ? 'I Tuoi Prossimi Incontri' : 'Il Tuo Prossimo Incontro'}</h3>
                  </div>
                </div>

                <div class="flex items-center gap-2 flex-wrap self-start sm:self-auto">
                  <span class="bg-yellow-400 text-blue-950 text-xs font-black px-3 py-1 rounded-xl shadow-xs">
                    ${this.escapeHtml(this.user.name || `${this.user.firstName || ''} ${this.user.lastName || ''}`.trim() || 'Tuo Account')}
                  </span>
                  ${upcomingUserMatches.length > 1 ? `
                    <span class="text-[11px] font-bold text-blue-200 bg-white/10 px-2 py-0.5 rounded-lg border border-white/20">
                      ${upcomingUserMatches.length} in programma
                    </span>
                  ` : ''}
                  ${completedUserMatches.length > 0 && currentPlayerObj ? `
                    <button type="button" onclick="app.openPlayerDetailModal('${safeCurrentPlayerId}', '${safeCurrentPlayerCat}')" class="text-[11px] font-bold text-yellow-300 hover:text-blue-950 bg-white/10 hover:bg-yellow-400 px-2.5 py-1 rounded-lg border border-yellow-400/40 transition cursor-pointer">
                      Storico (${completedUserMatches.length} ${completedUserMatches.length === 1 ? 'giocata' : 'giocate'}) →
                    </button>
                  ` : ''}
                </div>
              </div>

              <div class="grid grid-cols-1 ${upcomingUserMatches.length > 1 ? 'md:grid-cols-2' : ''} gap-3.5">
                ${upcomingUserMatches.map(item => {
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
                  const timeRange = hasDateTime ? this.formatMatchTimeRange(m.dateTime, item.category) : null;
                  const formatInfo = this.getCategoryFormatInfo(item.category);
                  const safeMatchId = String(m.id || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'");
                  const safeCatJs = String(item.category || "").replace(/\\/g, "\\\\").replace(/'/g, "\\'");

                  let matchDay = null;
                  if (hasDateTime) {
                    if (this.isMatchOnDay(m, "sabato", satDate, sunDate, extraDates)) matchDay = "sabato";
                    else if (this.isMatchOnDay(m, "domenica", satDate, sunDate, extraDates)) matchDay = "domenica";
                    else {
                      const dStr = m.dateTime.substring(0, 10);
                      if (extraDates.includes(dStr)) {
                        matchDay = this.getExtraDayKey(dStr);
                      } else {
                        const d = new Date(m.dateTime);
                        if (d.getDay() === 6) matchDay = "sabato";
                        if (d.getDay() === 0) matchDay = "domenica";
                      }
                    }
                  }

                  return `
                    <div class="bg-blue-900/40 rounded-xl p-4 border border-yellow-400/50 shadow-inner space-y-3">
                      
                      <div class="flex items-center justify-between text-xs flex-wrap gap-2">
                        <div class="flex items-center gap-1.5 flex-wrap">
                          <span class="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded bg-blue-900 text-yellow-300 border border-yellow-400/40">
                            ${item.phase}
                          </span>
                          <span class="text-[10px] font-bold text-blue-200 bg-white/10 px-2 py-0.5 rounded border border-white/15">
                            ${formatInfo.shortDuration}
                          </span>
                        </div>
                        ${m.status === 'in_corso' ? `
                          <span class="inline-flex items-center gap-1 bg-amber-500 text-white text-[10px] font-black px-2 py-0.5 rounded-full shadow-xs">
                            <span class="w-1.5 h-1.5 rounded-full bg-white animate-pulse"></span> Live in Corso
                          </span>
                        ` : `
                          <span class="bg-blue-800 text-blue-200 text-[10px] font-bold px-2 py-0.5 rounded-full border border-blue-600">
                            In Programma
                          </span>
                        `}
                      </div>

                      <!-- Griglia Data & Campo in evidenza -->
                      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        
                        <!-- Data e Fascia Oraria -->
                        <div class="bg-slate-900/80 p-3 rounded-xl border border-blue-700/60 flex items-center gap-2.5">
                          <div class="w-8 h-8 rounded-lg bg-yellow-400 text-blue-950 flex items-center justify-center flex-shrink-0 font-bold shadow-xs">
                            <svg class="w-4 h-4 text-blue-950" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>
                          </div>
                          <div class="min-w-0">
                            <span class="text-[10px] text-yellow-300 font-extrabold uppercase tracking-wider block">Data & Fascia Oraria</span>
                            <span class="text-xs sm:text-sm font-black text-white truncate block">
                              ${hasDateTime ? `${this.formatScheduleDateTime(m.dateTime, item.category)}` : 'In attesa di orario'}
                            </span>
                            ${timeRange ? `<span class="text-[10px] text-blue-200 font-semibold block">Durata ${formatInfo.shortDuration} (${timeRange.range})</span>` : ''}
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
                          <span class="text-xs sm:text-sm font-black text-yellow-300 truncate">${this.escapeHtml(myName)}</span>
                          ${myRank ? `<span class="text-[9px] bg-yellow-400/20 text-yellow-300 px-1 rounded font-mono">${myRank}</span>` : ''}
                          <span class="text-[9px] bg-yellow-400 text-blue-950 font-black px-1.5 py-0.2 rounded uppercase">TU</span>
                        </div>

                        <span class="text-xs font-black text-slate-400 px-2 flex-shrink-0">VS</span>

                        <div class="flex items-center gap-2 truncate max-w-[45%] justify-end">
                          ${oppRank ? `<span class="text-[9px] bg-slate-800 text-slate-300 px-1 rounded font-mono">${oppRank}</span>` : ''}
                          <span class="text-xs sm:text-sm font-bold text-white truncate">${this.escapeHtml(oppName)}</span>
                        </div>
                      </div>

                      <!-- Azioni Rapide Genitori/Atleta -->
                      <div class="pt-1 flex items-center justify-between flex-wrap gap-2">
                        ${hasDateTime ? `
                          <button type="button" onclick="app.downloadMatchIcs('${safeMatchId}', '${safeCatJs}')" class="bg-yellow-400 hover:bg-yellow-300 text-blue-950 font-black text-xs px-3 py-1.5 rounded-xl shadow-xs transition cursor-pointer inline-flex items-center gap-1.5">
                            <svg class="w-3.5 h-3.5 text-blue-950" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>
                            <span>Aggiungi al Calendario</span>
                          </button>
                        ` : '<span></span>'}

                        ${matchCourt && matchCourt !== "Campo da definire" ? `
                          <button type="button" onclick="app.scrollToCourt('${matchCourt}', '${matchDay || this.scheduleSelectedDay}')" class="text-xs font-bold text-yellow-300 hover:text-yellow-200 transition underline cursor-pointer inline-flex items-center gap-1">
                            <span>Vai al campo</span>
                            <span>&darr;</span>
                          </button>
                        ` : ''}
                      </div>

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
                  <div class="flex items-center gap-2 flex-wrap">
                    <span class="text-xs font-black text-yellow-300">Profilo Collegato:</span>
                    <span class="text-xs font-bold text-white">${this.escapeHtml(this.user.name || this.user.firstName || 'Atleta')}</span>
                  </div>
                  <p class="text-xs text-blue-200 mt-0.5">
                    ${completedUserMatches.length > 0
                      ? `Nessun nuovo incontro fissato al momento. Hai già completato <strong>${completedUserMatches.length}</strong> ${completedUserMatches.length === 1 ? 'partita' : 'partite'} nel torneo.`
                      : `Non hai ancora un incontro assegnato in questo turno. Puoi consultare il programma completo degli 8 campi (Campi 0-7) per ${daysJoinE} qui sotto.`}
                  </p>
                </div>
              </div>
              <div class="flex items-center gap-2 self-start sm:self-auto flex-wrap">
                ${currentPlayerObj ? `
                  <button type="button" onclick="app.openPlayerDetailModal('${safeCurrentPlayerId}', '${safeCurrentPlayerCat}')" class="bg-yellow-400 hover:bg-yellow-300 text-blue-950 font-black text-xs px-3 py-1.5 rounded-xl shadow-xs transition cursor-pointer whitespace-nowrap">
                    La Tua Scheda & Partite →
                  </button>
                ` : (this.user.email ? `
                  <span class="text-[10px] text-blue-300 font-mono bg-blue-950/70 px-2.5 py-1 rounded-lg border border-blue-800">${this.user.email}</span>
                ` : '')}
              </div>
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
                <button onclick="app.openAnnouncementModal()" title="Pubblica o modifica un avviso in tempo reale (es. pioggia o spostamento campi)" class="${this.state.tournament?.announcement?.active ? 'bg-amber-400 hover:bg-amber-300 text-slate-950 ring-2 ring-amber-200' : 'bg-white/15 hover:bg-white/25 text-yellow-300 border border-yellow-400/50'} font-black text-xs px-3.5 py-2.5 rounded-xl shadow transition cursor-pointer flex items-center gap-1.5">
                  <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z"/></svg>
                  <span>${this.state.tournament?.announcement?.active ? 'Avviso Attivo' : 'Avviso Circolo'}</span>
                </button>
                <button onclick="app.handleClearAllWeekendMatches()" title="Elimina solo le partite del weekend attivo (preserva lo storico)" class="bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs px-3.5 py-2.5 rounded-xl shadow transition cursor-pointer flex items-center gap-1.5">
                  <svg class="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
                  <span>Elimina Incontri Weekend</span>
                </button>
                <button onclick="app.handleClearUnscheduledMatches()" title="Elimina tutte le partite senza data e ora" class="bg-white/10 hover:bg-white/20 text-blue-200 font-medium text-xs px-3 py-2 rounded-xl border border-white/20 transition cursor-pointer flex items-center gap-1.5">
                  <svg class="w-3.5 h-3.5 text-blue-300" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1 1v3M4 7h16"/></svg>
                  <span>Pulisci Non Assegnati</span>
                </button>
              </div>
            </div>

            <!-- Date del Fine Settimana (Sabato, Domenica ed eventuali Giorni Extra) -->
            <div class="bg-blue-900/50 p-4 rounded-xl border border-yellow-400/60 shadow-md space-y-3 text-xs">
              <div class="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div class="flex items-center gap-2.5 flex-wrap">
                  <span class="font-black text-yellow-300 flex items-center gap-1.5 text-xs sm:text-sm">
                    <svg class="w-4 h-4 text-yellow-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>
                    Scegli Date Weekend:
                  </span>

                  <!-- Tastino Sabato Giallo -->
                  <label for="admin-weekend-sat" title="Clicca per aprire il calendario e cambiare la data di Sabato" class="relative flex items-center gap-2 bg-yellow-400 hover:bg-yellow-300 text-blue-950 px-3 py-1.5 rounded-xl border-2 border-yellow-300 shadow-sm font-black cursor-pointer transition select-none">
                    <svg class="w-4 h-4 text-blue-950 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>
                    <span class="text-xs uppercase tracking-wide font-black select-none">Sabato:</span>
                    <span class="text-xs px-2.5 py-1 bg-yellow-300 hover:bg-yellow-200 border border-yellow-600 rounded-lg text-blue-950 font-black shadow-xs select-none inline-flex items-center gap-1.5">
                      <span class="select-none">${satDate ? this.formatDate(satDate) : 'Imposta Data'}</span>
                      <svg class="w-3.5 h-3.5 text-blue-950/70 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>
                    </span>
                    <input type="date" id="admin-weekend-sat" value="${satDate || ''}" onclick="try{if(typeof this.showPicker==='function')this.showPicker();}catch(e){}" onchange="if(this.value) app.setWeekendDates(this.value, null);" class="absolute inset-0 opacity-0 w-full h-full cursor-pointer z-10">
                  </label>

                  <!-- Tastino Domenica Giallo -->
                  <label for="admin-weekend-sun" title="Clicca per aprire il calendario e cambiare la data di Domenica" class="relative flex items-center gap-2 bg-yellow-400 hover:bg-yellow-300 text-blue-950 px-3 py-1.5 rounded-xl border-2 border-yellow-300 shadow-sm font-black cursor-pointer transition select-none">
                    <svg class="w-4 h-4 text-blue-950 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>
                    <span class="text-xs uppercase tracking-wide font-black select-none">Domenica:</span>
                    <span class="text-xs px-2.5 py-1 bg-yellow-300 hover:bg-yellow-200 border border-yellow-600 rounded-lg text-blue-950 font-black shadow-xs select-none inline-flex items-center gap-1.5">
                      <span class="select-none">${sunDate ? this.formatDate(sunDate) : 'Imposta Data'}</span>
                      <svg class="w-3.5 h-3.5 text-blue-950/70 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>
                    </span>
                    <input type="date" id="admin-weekend-sun" value="${sunDate || ''}" onclick="try{if(typeof this.showPicker==='function')this.showPicker();}catch(e){}" onchange="if(this.value) app.setWeekendDates(null, this.value);" class="absolute inset-0 opacity-0 w-full h-full cursor-pointer z-10">
                  </label>

                  ${extraDayEntries.map((ed, idx) => `
                    <!-- Tastino Giorno Extra Giallo -->
                    <div class="flex items-center gap-1.5 bg-yellow-400 text-blue-950 px-3 py-1.5 rounded-xl border-2 border-yellow-300 shadow-sm font-black select-none">
                      <label for="admin-weekend-extra-${idx}" title="Clicca per aprire il calendario e cambiare questa data extra" class="relative flex items-center gap-2 cursor-pointer">
                        <svg class="w-4 h-4 text-blue-950 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>
                        <span class="text-xs uppercase tracking-wide font-black select-none">${ed.titleLabel}:</span>
                        <span class="text-xs px-2.5 py-1 bg-yellow-300 hover:bg-yellow-200 border border-yellow-600 rounded-lg text-blue-950 font-black shadow-xs select-none inline-flex items-center gap-1.5">
                          <span class="select-none">${this.formatDate(ed.date)}</span>
                          <svg class="w-3.5 h-3.5 text-blue-950/70 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>
                        </span>
                        <input type="date" id="admin-weekend-extra-${idx}" value="${ed.date}" onclick="try{if(typeof this.showPicker==='function')this.showPicker();}catch(e){}" onchange="if(this.value) app.updateExtraWeekendDate('${ed.date}', this.value);" class="absolute inset-0 opacity-0 w-full h-full cursor-pointer z-10">
                      </label>
                      <button type="button" onclick="app.removeExtraWeekendDate('${ed.date}')" title="Rimuovi ${ed.titleLabel} da questo weekend" class="ml-0.5 w-5 h-5 rounded-md bg-blue-950/15 hover:bg-rose-600 hover:text-white text-blue-950 flex items-center justify-center text-xs font-black transition cursor-pointer">✕</button>
                    </div>
                  `).join('')}

                  <!-- Aggiungi Giorno Extra (pannello stabile anti-chiusura) -->
                  <button type="button" onclick="app.toggleAddExtraDayPicker()" title="Aggiungi una giornata infrasettimanale o festiva a questo weekend" class="${this.showAddExtraDayPicker ? 'bg-yellow-400 text-blue-950 border-yellow-300 shadow' : 'bg-white/15 hover:bg-white/25 text-yellow-300 border-yellow-400/50'} font-black text-xs px-3 py-2 rounded-xl transition cursor-pointer flex items-center gap-1 border select-none">
                    <span>${this.showAddExtraDayPicker ? '✕ Chiudi Extra' : '+ Giorno Extra'}</span>
                  </button>

                  <!-- Tasto Prossimo Weekend Giallo -->
                  <button type="button" onclick="app.setWeekendToNext()" title="Imposta automaticamente al prossimo fine settimana" class="bg-yellow-400 hover:bg-yellow-300 text-blue-950 font-black text-xs px-3.5 py-2 rounded-xl transition cursor-pointer flex items-center gap-1.5 shadow border-2 border-yellow-300 select-none">
                    <svg class="w-3.5 h-3.5 text-blue-950" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 7l5 5m0 0l-5 5m5-5H6"/></svg>
                    <span class="select-none">Prossimo Weekend</span>
                  </button>
                </div>
                <div class="text-[11px] text-yellow-200/90 font-medium select-none">
                  Le date scelte aggiornano calendario e pianificazione.
                </div>
              </div>

              ${this.showAddExtraDayPicker ? (() => {
                const suggestedDates = [
                  satDate ? this.addDaysToIsoDate(satDate, -1) : null, // Venerdì
                  sunDate ? this.addDaysToIsoDate(sunDate, 1) : null,  // Lunedì
                  sunDate ? this.addDaysToIsoDate(sunDate, 2) : null   // Martedì
                ].filter(d => d && d !== satDate && d !== sunDate && !extraDates.includes(d));
                const defaultExtraVal = suggestedDates[0] || (sunDate ? this.addDaysToIsoDate(sunDate, 1) : this.formatIsoDateLocal(new Date()));
                return `
                  <div class="bg-slate-950/75 border border-yellow-400/50 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div class="flex items-center gap-1.5 flex-wrap">
                      <span class="text-[11px] font-black text-yellow-300 mr-1">Scelta rapida:</span>
                      ${suggestedDates.map(d => `
                        <button type="button" onclick="app.confirmAddExtraWeekendDate('${d}')" class="text-[11px] font-bold bg-yellow-400/20 hover:bg-yellow-400 text-yellow-200 hover:text-blue-950 border border-yellow-400/50 px-2.5 py-1 rounded-lg transition cursor-pointer">
                          + ${this.getWeekdayTitleLabel(d)} (${this.formatDayDate(d)})
                        </button>
                      `).join('')}
                    </div>
                    <div class="flex items-center gap-1.5 flex-wrap">
                      <span class="text-[11px] text-blue-200 font-semibold">Altra data:</span>
                      <input type="date" id="admin-weekend-add-extra-input" value="${defaultExtraVal}" class="text-xs font-bold px-2.5 py-1.5 rounded-lg bg-white text-slate-900 border border-yellow-400 focus:outline-none focus:ring-2 focus:ring-yellow-400">
                      <button type="button" onclick="app.confirmAddExtraWeekendDate()" class="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs px-3 py-1.5 rounded-lg shadow transition cursor-pointer">
                        Aggiungi
                      </button>
                    </div>
                  </div>
                `;
              })() : ''}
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
              <input type="text" id="schedule-search-input" value="${this.escapeHtml(this.scheduleSearchQuery || '')}" placeholder="Cerca atleta nei campi..." class="w-full text-xs pl-8 pr-7 py-1.5 border rounded-xl focus:ring-2 focus:ring-blue-500 focus:outline-none bg-white">
              <svg class="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-2.5 pointer-events-none" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/>
              </svg>
              ${this.scheduleSearchQuery ? `
                <button type="button" onclick="app.scheduleSearchQuery = ''; app.renderScheduleView();" title="Pulisci ricerca" class="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 text-xs font-bold px-1 cursor-pointer">✕</button>
              ` : ''}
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
              <!-- Switcher Vista Griglia Campi (Wansport) / Schede -->
              <div class="inline-flex items-center bg-slate-200/80 p-0.5 rounded-xl border border-slate-300/70">
                <button type="button" onclick="app.setScheduleLayoutMode('grid')" class="text-[11px] font-black px-2.5 py-1 rounded-lg transition cursor-pointer flex items-center gap-1 ${(this.scheduleLayoutMode || 'grid') === 'grid' ? 'bg-blue-950 text-yellow-300 shadow-xs' : 'text-slate-600 hover:text-slate-900'}">
                  <span>Griglia Campi</span>
                </button>
                <button type="button" onclick="app.setScheduleLayoutMode('cards')" class="text-[11px] font-black px-2.5 py-1 rounded-lg transition cursor-pointer flex items-center gap-1 ${this.scheduleLayoutMode === 'cards' ? 'bg-blue-950 text-yellow-300 shadow-xs' : 'text-slate-600 hover:text-slate-900'}">
                  <span>Schede</span>
                </button>
              </div>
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

          ${(this.scheduleLayoutMode || 'grid') === 'grid'
            ? this.renderScheduleWansportGridHtml(courtsList, dayMatches, activeDayDate, dayLabel)
            : ''}

          <!-- GRIGLIA SCHEDE DEGLI 8 CAMPI (VISIBILE IN MODALITÀ SCHEDE O IN STAMPA A4) -->
          <div class="${(this.scheduleLayoutMode || 'grid') === 'grid' ? 'print-only' : ''} schedule-courts-grid grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            ${courtsList.map(court => {
              const courtId = (court.name || "").toLowerCase().replace(/[^a-z0-9]/g, '-');
              const courtMatches = dayMatches.filter(item => this.isMatchOnCourt(item.match, court))
                .sort((a, b) => new Date(a.match.dateTime) - new Date(b.match.dateTime));

              return `
                <div id="${(this.scheduleLayoutMode || 'grid') === 'grid' ? 'print-court-card-' : 'court-card-'}${courtId}" class="schedule-court-card ${courtMatches.length === 0 ? 'schedule-empty-court' : ''} bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden flex flex-col justify-between transition-all hover:shadow-md">
                  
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
                          const timeRange = m.dateTime ? this.formatMatchTimeRange(m.dateTime, item.category) : null;
                          const timeStr = timeRange ? timeRange.range : (m.dateTime ? new Date(m.dateTime).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) : '');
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

      // Auto-scroll orizzontale su smartphone verso l'orario del primo incontro della giornata
      const gridScrollEl = document.getElementById("schedule-wansport-scroll");
      const meta = this._scheduleGridScrollMeta;
      if (gridScrollEl && meta && meta.earliestMatchMin !== null && gridScrollEl.scrollWidth > gridScrollEl.clientWidth) {
        if (this._lastAutoScrolledScheduleKey !== meta.key) {
          this._lastAutoScrolledScheduleKey = meta.key;
          const targetMin = Math.max(meta.startMinTotal, meta.earliestMatchMin - 30);
          const ratio = (targetMin - meta.startMinTotal) / Math.max(60, meta.totalSpanMin);
          const targetLeft = Math.max(0, Math.round(ratio * gridScrollEl.scrollWidth) - 16);
          gridScrollEl.scrollLeft = targetLeft;
        }
      }

      // Ricollega ricerca calendario preservando focus e cursore (evita chiusura tastiera mobile)
      const searchInput = document.getElementById("schedule-search-input");
      if (searchInput) {
        searchInput.addEventListener("input", (e) => {
          const cursorPos = e.target.selectionStart;
          const scrollY = window.scrollY || window.pageYOffset || (document.documentElement ? document.documentElement.scrollTop : 0) || 0;
          this.scheduleSearchQuery = e.target.value;
          this.renderScheduleView();
          const refreshed = document.getElementById("schedule-search-input");
          if (refreshed) {
            refreshed.focus({ preventScroll: true });
            const pos = typeof cursorPos === "number" ? Math.min(cursorPos, refreshed.value.length) : refreshed.value.length;
            try { refreshed.setSelectionRange(pos, pos); } catch (err) {}
          }
          window.scrollTo({ top: scrollY, behavior: "instant" });
        });
      }
    }

    formatMatchTimeRange(dateTimeStr, category = null) {
      if (!dateTimeStr || !dateTimeStr.includes("T")) return null;
      const timePart = dateTimeStr.split("T")[1] || "";
      const parts = timePart.split(":");
      const h = parseInt(parts[0], 10);
      const m = parseInt(parts[1] || "0", 10);
      if (isNaN(h) || isNaN(m)) return null;

      const durationMinutes = this.getMatchDurationMinutes(category);
      const endTotal = h * 60 + m + durationMinutes;
      const endH = Math.floor(endTotal / 60) % 24;
      const endM = endTotal % 60;
      const pad = (n) => String(n).padStart(2, "0");
      const start = `${pad(h)}:${pad(m)}`;
      const end = `${pad(endH)}:${pad(endM)}`;
      return { start, end, range: `${start} – ${end}`, durationMinutes };
    }

    formatScheduleDateTime(dateTimeStr, category = null) {
      if (!dateTimeStr) return "";
      try {
        const d = new Date(dateTimeStr);
        if (isNaN(d.getTime())) return dateTimeStr;
        const dayName = d.toLocaleDateString('it-IT', { weekday: 'long' });
        const dayFormatted = dayName.charAt(0).toUpperCase() + dayName.slice(1);
        const dateNum = d.toLocaleDateString('it-IT', { day: 'numeric', month: 'long' });
        const timeRange = category ? this.formatMatchTimeRange(dateTimeStr, category) : null;
        const time = timeRange ? timeRange.range : d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
        return `${dayFormatted} ${dateNum} • ${time}`;
      } catch (e) {
        return dateTimeStr;
      }
    }

    downloadMatchIcs(matchId, category = null) {
      const allMatches = this.getAllMatches();
      const found = allMatches.find(item => item.match && item.match.id === matchId && (!category || item.category === category))
        || allMatches.find(item => item.match && item.match.id === matchId);

      if (!found || !found.match || !found.match.dateTime) {
        this.showToast("Orario dell'incontro non disponibile per il calendario.", "warning");
        return;
      }

      const m = found.match;
      const cat = found.category || category || "Torneo Momy";
      const startDt = new Date(m.dateTime);
      if (isNaN(startDt.getTime())) {
        this.showToast("Data dell'incontro non valida.", "error");
        return;
      }

      const durationMin = this.getMatchDurationMinutes(cat);
      const endDt = new Date(startDt.getTime() + durationMin * 60000);
      const formatIcsLocal = (dt) => {
        const pad = (n) => String(n).padStart(2, "0");
        return `${dt.getFullYear()}${pad(dt.getMonth() + 1)}${pad(dt.getDate())}T${pad(dt.getHours())}${pad(dt.getMinutes())}00`;
      };
      const formatIcsUtc = (dt) => {
        const pad = (n) => String(n).padStart(2, "0");
        return `${dt.getUTCFullYear()}${pad(dt.getUTCMonth() + 1)}${pad(dt.getUTCDate())}T${pad(dt.getUTCHours())}${pad(dt.getUTCMinutes())}${pad(dt.getUTCSeconds())}Z`;
      };
      const escapeIcs = (str) => String(str || "")
        .replace(/\\/g, "\\\\")
        .replace(/\r?\n/g, "\\n")
        .replace(/;/g, "\\;")
        .replace(/,/g, "\\,");

      const p1 = this.tournamentManager.getPlayer(m.player1Id);
      const p2 = this.tournamentManager.getPlayer(m.player2Id);
      const p1Name = p1 ? p1.name : (m.player1Id || "Atleta 1");
      const p2Name = p2 ? p2.name : (m.player2Id || "Atleta 2");
      const court = m.court || "Campo da definire";
      const formatInfo = this.getCategoryFormatInfo(cat);

      const summary = `Torneo Momy: ${p1Name} vs ${p2Name}`;
      const location = `Momy Sport Village - ${court}`;
      const description = `Categoria: ${cat}\nFase: ${found.phase}\nCampo: ${court}\nFormula: ${formatInfo.formula}`;

      const icsLines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Torneo Momy//Momy Sport Village//IT",
        "CALSCALE:GREGORIAN",
        "METHOD:PUBLISH",
        "BEGIN:VEVENT",
        `UID:${m.id}@torneo-momy.vercel.app`,
        `DTSTAMP:${formatIcsUtc(new Date())}`,
        `DTSTART;TZID=Europe/Rome:${formatIcsLocal(startDt)}`,
        `DTEND;TZID=Europe/Rome:${formatIcsLocal(endDt)}`,
        `SUMMARY:${escapeIcs(summary)}`,
        `LOCATION:${escapeIcs(location)}`,
        `DESCRIPTION:${escapeIcs(description)}`,
        "BEGIN:VALARM",
        "TRIGGER:-PT60M",
        "ACTION:DISPLAY",
        `DESCRIPTION:${escapeIcs(`Tra 1 ora: ${summary} (${court})`)}`,
        "END:VALARM",
        "END:VEVENT",
        "END:VCALENDAR"
      ];

      try {
        const blob = new Blob([icsLines.join("\r\n")], { type: "text/calendar;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        const dateTag = formatIcsLocal(startDt).replace("T", "_").slice(0, 13);
        a.href = url;
        a.download = `Torneo_Momy_${dateTag}.ics`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        this.showToast("Promemoria calendario (.ics) pronto! Aprilo per salvarlo.", "success", 4000);
      } catch (e) {
        console.error("Errore generazione file .ics:", e);
        this.showToast("Impossibile generare il file calendario.", "error");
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
      const weekendDates = this.getTournamentWeekendDates(this.getAllMatches());
      const fallbackDayDate = this.getDateForDayKey(this.scheduleSelectedDay, weekendDates) || weekendDates.satDate;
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
        const { satDate, sunDate, extraDates } = this.getTournamentWeekendDates(this.getAllMatches());
        const dStr = dateTime.substring(0, 10);
        const d = new Date(dateTime.length === 10 ? dateTime + 'T12:00:00' : dateTime);
        if (!isNaN(d.getTime())) {
          if (satDate && dStr === satDate) {
            this.scheduleSelectedDay = "sabato";
          } else if (sunDate && dStr === sunDate) {
            this.scheduleSelectedDay = "domenica";
          } else if (extraDates.includes(dStr)) {
            this.scheduleSelectedDay = this.getExtraDayKey(dStr);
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
      this.saveState([type === "group" ? `categoryGroups/${category}/single` : `categoryBrackets/${category}`]);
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
      this.saveState([type === "group" ? `categoryGroups/${cat}/single` : `categoryBrackets/${cat}`]);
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

      this.saveState([type === "group" ? `categoryGroups/${cat}/single` : `categoryBrackets/${cat}`]);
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

      const weekendDates = this.getTournamentWeekendDates(this.getAllMatches());
      const defaultDate = this.getDateForDayKey(this.scheduleSelectedDay, weekendDates) || weekendDates.satDate;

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
      this.saveState([`categoryGroups/${category}/single`]);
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
        this.saveState([type === "bracket" ? `categoryBrackets/${cat}` : `categoryGroups/${cat}/single`]);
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
      this.saveState(["categoryGroups"]);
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
      this.saveState([type === "group" ? `categoryGroups/${category}/single` : `categoryBrackets/${category}`]);
      this.closeModal("modal-quick-court-assign");
      this.render();
      this.showToast(`Incontro assegnato a ${courtName} con successo!`, "success");
    }

    respondMatchSchedule(type, groupKeyOrRound, matchId, category, role, response) {
      // Metodo mantenuto per retrocompatibilità (non più utilizzato nei flussi UI)
    }
  }

  Object.getOwnPropertyNames(ScheduleMethods.prototype).forEach(name => {
    if (name !== "constructor") {
      App.prototype[name] = ScheduleMethods.prototype[name];
    }
  });
})(typeof window !== "undefined" ? window : globalThis);
