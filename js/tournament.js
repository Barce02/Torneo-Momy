// Gestione Logica Torneo Momy (Categorie U10, U12, Open, Gironi Sinner & Alcaraz e Tabellone)

class TournamentManager {
  constructor(state) {
    this.state = state;
    this.ensureCategories();
  }

  // Categorie ufficiali del Torneo Momy
  static get CATEGORIES() {
    return ["Pre Agonistica U12", "Pre Agonistica", "SAT"];
  }

  getPlayer(id) {
    if (!id) return null;
    return this.state.players.find(p => p.id === id) || null;
  }

  // Rileva o restituisce la categoria dell'atleta
  getPlayerCategory(player) {
    if (!player) return "Da Assegnare";
    if (player.category === "Da Assegnare") {
      return "Da Assegnare";
    }
    if (player.category === "SAT U14") {
      return "SAT";
    }
    if (player.category && TournamentManager.CATEGORIES.includes(player.category)) {
      return player.category;
    }
    // Migrazione automatica da vecchie categorie
    if (player.category === "U10" || player.category === "U9" || player.category === "U12") {
      return "Pre Agonistica U12";
    }
    if (player.category === "Open") {
      return "Pre Agonistica";
    }
    return player.category || "Da Assegnare";
  }

  // Restituisce la lista di giocatori filtrata per categoria (senza duplicati)
  getPlayersByCategory(category) {
    const list = this.state.players || [];
    const seen = new Set();
    const result = [];
    list.forEach(p => {
      if (!p) return;
      if (category && category !== "all" && this.getPlayerCategory(p) !== category) return;
      const key = (p.email || p.userId || "").toLowerCase().trim() || p.id;
      if (!seen.has(key)) {
        seen.add(key);
        result.push(p);
      }
    });
    return result;
  }

  // Inizializza e migra la struttura multi-categoria
  ensureCategories() {
    if (!this.state.categoryGroups) {
      this.state.categoryGroups = {};
    }
    // Migrazione gironi pregressi verso nuove categorie
    if (this.state.categoryGroups["U12"] && !this.state.categoryGroups["Pre Agonistica U12"]) {
      this.state.categoryGroups["Pre Agonistica U12"] = this.state.categoryGroups["U12"];
      delete this.state.categoryGroups["U12"];
    }
    if (this.state.categoryGroups["Open"] && !this.state.categoryGroups["Pre Agonistica"]) {
      this.state.categoryGroups["Pre Agonistica"] = this.state.categoryGroups["Open"];
      delete this.state.categoryGroups["Open"];
    }
    delete this.state.categoryGroups["U10"];
    delete this.state.categoryGroups["U9"];
    delete this.state.categoryGroups["SAT U14"];
    if (this.state.categoryBrackets) {
      delete this.state.categoryBrackets["SAT U14"];
    }

    TournamentManager.CATEGORIES.forEach(cat => {
      if (!this.state.categoryGroups[cat]) {
        this.state.categoryGroups[cat] = {
          single: { id: "single", name: `Girone Unico (${cat})`, playerIds: [], matches: [] }
        };
      } else {
        // Migrazione da vecchi gironi sinner/alcaraz a girone unico
        if (!this.state.categoryGroups[cat].single) {
          const oldSinner = this.state.categoryGroups[cat].sinner || { playerIds: [], matches: [] };
          const oldAlcaraz = this.state.categoryGroups[cat].alcaraz || { playerIds: [], matches: [] };
          
          const mergedPlayerIds = Array.from(new Set([
            ...(oldSinner.playerIds || []),
            ...(oldAlcaraz.playerIds || [])
          ]));

          const mergedMatches = [
            ...(oldSinner.matches || []),
            ...(oldAlcaraz.matches || [])
          ];

          this.state.categoryGroups[cat].single = {
            id: "single",
            name: `Girone Unico (${cat})`,
            playerIds: mergedPlayerIds,
            matches: mergedMatches
          };
        } else {
          this.state.categoryGroups[cat].single.name = `Girone Unico (${cat})`;
        }
      }

      // Popola automaticamente il Girone Unico con tutti gli iscritti di questa categoria (senza duplicati)
      const catPlayers = this.getPlayersByCategory(cat);
      const singleGroup = this.state.categoryGroups[cat].single;
      const seenGroupIds = new Set();
      const uniquePlayerIds = [];
      catPlayers.forEach(p => {
        if (p && p.id && !seenGroupIds.has(p.id)) {
          seenGroupIds.add(p.id);
          uniquePlayerIds.push(p.id);
        }
      });
      singleGroup.playerIds = uniquePlayerIds;

      // Riferimenti di retrocompatibilità
      this.state.categoryGroups[cat].sinner = singleGroup;
      this.state.categoryGroups[cat].alcaraz = singleGroup;
    });

    if (!this.state.categoryBrackets) {
      this.state.categoryBrackets = {};
    }
    // Migrazione tabelloni pregressi verso nuove categorie
    if (this.state.categoryBrackets["U12"] && !this.state.categoryBrackets["Pre Agonistica U12"]) {
      this.state.categoryBrackets["Pre Agonistica U12"] = this.state.categoryBrackets["U12"];
      delete this.state.categoryBrackets["U12"];
    }
    if (this.state.categoryBrackets["Open"] && !this.state.categoryBrackets["Pre Agonistica"]) {
      this.state.categoryBrackets["Pre Agonistica"] = this.state.categoryBrackets["Open"];
      delete this.state.categoryBrackets["Open"];
    }
    if (this.state.bracket && !this.state.categoryBrackets["Pre Agonistica U12"]) {
      this.state.categoryBrackets["Pre Agonistica U12"] = this.state.bracket;
    }
    delete this.state.categoryBrackets["U10"];
    delete this.state.categoryBrackets["U9"];

    // Assicura categoria aggiornata su tutti i giocatori
    if (this.state.players) {
      this.state.players.forEach(p => {
        p.category = this.getPlayerCategory(p);
      });
    }
  }

  // Valuta la forza della classifica FITP per comporre gli accoppiamenti
  getRankingWeight(ranking) {
    if (!ranking) return 0;
    const r = String(ranking).trim().toUpperCase();
    if (r === "NC") return 1;
    const match = r.match(/^([1-4])(?:\.([1-8]))?$/);
    if (match) {
      const category = parseInt(match[1], 10);
      const sub = match[2] ? parseInt(match[2], 10) : 0;
      return (5 - category) * 100 + (10 - sub) * 10;
    }
    return 1;
  }

  // ==========================================
  // METODI GESTIONE TABELLONE FINALE PER CATEGORIA
  // ==========================================
  ensureBrackets(category = "Pre Agonistica U12") {
    this.ensureCategories();
    const cat = category || "Pre Agonistica U12";
    this.state.bracket = this.state.categoryBrackets[cat] || null;
    return this.state.categoryBrackets[cat] || null;
  }

  // Helper per calcolare le posizioni delle teste di serie in un tabellone tennistico classico a eliminazione diretta
  getSeedPositions(bracketSize) {
    let positions = [0, 1];
    while (positions.length < bracketSize) {
      const next = [];
      const len = positions.length * 2;
      for (let i = 0; i < positions.length; i++) {
        if (i % 2 === 0) {
          next.push(positions[i]);
          next.push(len - 1 - positions[i]);
        } else {
          next.push(len - 1 - positions[i]);
          next.push(positions[i]);
        }
      }
      positions = next;
    }
    return positions;
  }

  // Genera un tabellone a eliminazione diretta per una categoria
  generateBracket(playersList = null, category = "Pre Agonistica U12") {
    this.ensureCategories();
    const cat = category || "Pre Agonistica U12";
    const rawPlayers = playersList || this.state.players;
    const players = rawPlayers.filter(p => this.getPlayerCategory(p) === cat);

    if (!players || players.length < 2) {
      throw new Error(`Servono almeno 2 atleti iscritti nella categoria ${cat} per comporre il tabellone finale.`);
    }

    // Ordina i partecipanti in base alla classifica FITP
    const sortedPlayers = [...players].sort((a, b) => {
      const weightA = this.getRankingWeight(a.ranking);
      const weightB = this.getRankingWeight(b.ranking);
      if (weightA !== weightB) {
        return weightB - weightA;
      }
      return Math.random() - 0.5;
    });

    let bracketSize = 4;
    if (sortedPlayers.length > 32) bracketSize = 64;
    else if (sortedPlayers.length > 16) bracketSize = 32;
    else if (sortedPlayers.length > 8) bracketSize = 16;
    else if (sortedPlayers.length > 4) bracketSize = 8;
    else if (sortedPlayers.length > 2) bracketSize = 4;
    else bracketSize = 2;

    const slots = new Array(bracketSize).fill(null);
    const seedPositions = this.getSeedPositions(bracketSize);

    let pIdx = 0;
    for (let pos of seedPositions) {
      if (pIdx < sortedPlayers.length) {
        slots[pos] = sortedPlayers[pIdx].id;
        pIdx++;
      } else {
        slots[pos] = "BYE";
      }
    }

    const rounds = [];
    const totalRounds = Math.log2(bracketSize);

    const roundNamesMap = {
      1: ["Finale"],
      2: ["Semifinali", "Finale"],
      3: ["Quarti di Finale", "Semifinali", "Finale"],
      4: ["Ottavi di Finale", "Quarti di Finale", "Semifinali", "Finale"],
      5: ["Sedicesimi di Finale", "Ottavi di Finale", "Quarti di Finale", "Semifinali", "Finale"],
      6: ["Trentaduesimi di Finale", "Sedicesimi di Finale", "Ottavi di Finale", "Quarti di Finale", "Semifinali", "Finale"]
    };

    const names = roundNamesMap[totalRounds] || ["Turno 1", "Turno 2", "Semifinali", "Finale"];

    // Round 1
    const r1Matches = [];
    for (let i = 0; i < bracketSize; i += 2) {
      const p1 = slots[i];
      const p2 = slots[i + 1];
      const matchId = `m-${cat.toLowerCase()}-r1-${(i / 2) + 1}`;
      
      let winnerId = null;
      let status = "in_programma";
      let scores = "";

      if (p1 === "BYE" && p2 && p2 !== "BYE") {
        winnerId = p2;
        status = "completato";
        scores = "BYE";
      } else if (p2 === "BYE" && p1 && p1 !== "BYE") {
        winnerId = p1;
        status = "completato";
        scores = "BYE";
      }

      r1Matches.push({
        id: matchId,
        category: cat,
        player1Id: p1 === "BYE" ? null : p1,
        player2Id: p2 === "BYE" ? null : p2,
        scores: scores,
        winnerId: winnerId,
        court: (i / 2) % 2 === 0 ? "Campo 1 (Terra)" : "Campo 2 (Terra)",
        dateTime: "",
        p1Acceptance: null,
        p2Acceptance: null,
        status: status
      });
    }

    rounds.push({
      name: names[0],
      matches: r1Matches
    });

    // Round successivi
    let prevMatches = r1Matches;
    for (let r = 1; r < totalRounds; r++) {
      const currentMatches = [];
      const matchCount = prevMatches.length / 2;
      for (let m = 0; m < matchCount; m++) {
        const parent1 = prevMatches[m * 2];
        const parent2 = prevMatches[m * 2 + 1];
        
        const p1 = parent1.winnerId || null;
        const p2 = parent2.winnerId || null;

        const matchId = `m-${cat.toLowerCase()}-r${r + 1}-${m + 1}`;
        currentMatches.push({
          id: matchId,
          category: cat,
          player1Id: p1,
          player2Id: p2,
          scores: "",
          winnerId: null,
          court: "Campo 1 (Terra)",
          dateTime: "",
          p1Acceptance: null,
          p2Acceptance: null,
          status: "in_programma"
        });
      }

      rounds.push({
        name: names[r],
        matches: currentMatches
      });
      prevMatches = currentMatches;
    }

    const bracket = {
      category: cat,
      rounds: rounds,
      createdAt: new Date().toISOString()
    };

    this.state.categoryBrackets[cat] = bracket;
    this.state.bracket = bracket;
    return bracket;
  }

  // Aggiorna punteggio ed avanza il vincitore nel tabellone
  updateBracketMatch(matchId, updateData, category = null) {
    this.ensureCategories();
    const cats = category ? [category] : TournamentManager.CATEGORIES;

    for (let cat of cats) {
      const bracket = this.state.categoryBrackets[cat];
      if (!bracket || !bracket.rounds) continue;

      let roundIndex = -1;
      let matchIndex = -1;
      let targetMatch = null;

      for (let r = 0; r < bracket.rounds.length; r++) {
        const idx = bracket.rounds[r].matches.findIndex(m => m.id === matchId);
        if (idx !== -1) {
          roundIndex = r;
          matchIndex = idx;
          targetMatch = bracket.rounds[r].matches[idx];
          break;
        }
      }

      if (!targetMatch) continue;

      const oldWinnerId = targetMatch.winnerId;

      if (updateData.player1Id !== undefined) {
        targetMatch.player1Id = updateData.player1Id;
        delete targetMatch.player1Name;
      }
      if (updateData.player2Id !== undefined) {
        targetMatch.player2Id = updateData.player2Id;
        delete targetMatch.player2Name;
      }
      if (targetMatch.winnerId && targetMatch.winnerId !== targetMatch.player1Id && targetMatch.winnerId !== targetMatch.player2Id) {
        targetMatch.winnerId = null;
      }
      if (updateData.scores !== undefined) targetMatch.scores = updateData.scores;
      if (updateData.winnerId !== undefined) targetMatch.winnerId = updateData.winnerId;
      if (updateData.court !== undefined) targetMatch.court = updateData.court;
      if (updateData.dateTime !== undefined) targetMatch.dateTime = updateData.dateTime;
      if (updateData.status !== undefined) targetMatch.status = updateData.status;
      if (updateData.p1Acceptance !== undefined) targetMatch.p1Acceptance = updateData.p1Acceptance;
      if (updateData.p2Acceptance !== undefined) targetMatch.p2Acceptance = updateData.p2Acceptance;

      // Avanzamento al round successivo
      if (roundIndex < bracket.rounds.length - 1) {
        const nextRound = bracket.rounds[roundIndex + 1];
        const nextMatchIndex = Math.floor(matchIndex / 2);
        const isPlayer1 = matchIndex % 2 === 0;

        const nextMatch = nextRound.matches[nextMatchIndex];
        if (nextMatch) {
          const newWinner = targetMatch.winnerId;
          if (isPlayer1) {
            nextMatch.player1Id = newWinner;
          } else {
            nextMatch.player2Id = newWinner;
          }

          if (oldWinnerId && oldWinnerId !== newWinner) {
            nextMatch.winnerId = null;
            nextMatch.scores = "";
            nextMatch.status = "in_programma";
          }
        }
      }

      const isFinal = roundIndex === bracket.rounds.length - 1;
      const isChampionDecided = isFinal && targetMatch.winnerId && targetMatch.status === "completato";

      return {
        success: true,
        category: cat,
        isChampionDecided: isChampionDecided,
        winner: isChampionDecided ? this.getPlayer(targetMatch.winnerId) : null
      };
    }

    return false;
  }

  // ==========================================
  // METODI GESTIONE FASE A GIRONI PER CATEGORIA
  // ==========================================
  ensureGroups(category = "Pre Agonistica U12") {
    this.ensureCategories();
    const cat = category || "Pre Agonistica U12";
    return this.state.categoryGroups[cat];
  }

  autoAssignGroups(category = "Pre Agonistica U12") {
    this.ensureCategories();
    const cat = category || "Pre Agonistica U12";
    const catGroup = this.state.categoryGroups[cat];
    const single = catGroup.single;

    // Tutti gli atleti della categoria fanno parte del Girone Unico
    const catPlayers = this.getPlayersByCategory(cat);
    single.playerIds = catPlayers.map(p => p.id);
    if (!single.matches) single.matches = [];

    return catGroup;
  }

  assignPlayerToGroup(playerId, targetGroupKey = "single", category = "Pre Agonistica U12") {
    this.ensureCategories();
    const cat = category || "Pre Agonistica U12";
    const catGroup = this.state.categoryGroups[cat];
    const single = catGroup.single;

    if (!single.playerIds.includes(playerId)) {
      single.playerIds.push(playerId);
    }
    if (!single.matches) single.matches = [];
  }

  // Non genera più automaticamente tutti gli incontri (troppe combinazioni).
  // Gli incontri vengono creati manualmente dall'admin indicando giocatori, orario e campo.
  generateGroupMatches(groupKey = "single", category = "Pre Agonistica U12") {
    this.ensureCategories();
    const cat = category || "Pre Agonistica U12";
    const catGroup = this.state.categoryGroups[cat];
    const group = catGroup[groupKey] || catGroup.single;
    if (!group) return [];
    if (!group.matches) group.matches = [];
    return group.matches;
  }

  createManualMatch(category, player1Id, player2Id, dateTime = "", court = "Campo 1 (Terra)", phase = "Girone Unico") {
    this.ensureCategories();
    const cat = category || "Pre Agonistica U12";
    const catGroup = this.state.categoryGroups[cat];
    if (!catGroup) return null;
    const single = catGroup.single;
    if (!single.matches) single.matches = [];

    // Assicura che i giocatori siano registrati nel girone unico
    if (player1Id && !single.playerIds.includes(player1Id)) single.playerIds.push(player1Id);
    if (player2Id && !single.playerIds.includes(player2Id)) single.playerIds.push(player2Id);

    const matchId = `m-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const newMatch = {
      id: matchId,
      groupKey: "single",
      category: cat,
      phase: phase || `Girone Unico • ${cat}`,
      player1Id: player1Id,
      player2Id: player2Id,
      dateTime: dateTime || "",
      court: court || "Campo 1 (Terra)",
      games1: null,
      games2: null,
      scores: "",
      winnerId: null,
      isDraw: false,
      status: "in_programma"
    };

    single.matches.push(newMatch);
    return newMatch;
  }

  deleteMatch(type, groupKeyOrRound, matchId, category = null) {
    this.ensureCategories();
    const cat = category || "Pre Agonistica U12";

    if (type === "group" || !type) {
      const catGroup = this.state.categoryGroups[cat];
      if (catGroup && catGroup.single && catGroup.single.matches) {
        const idx = catGroup.single.matches.findIndex(m => m.id === matchId);
        if (idx !== -1) {
          catGroup.single.matches.splice(idx, 1);
          return true;
        }
      }
    } else if (type === "bracket") {
      const bracket = this.state.categoryBrackets?.[cat];
      if (bracket && bracket.rounds) {
        for (let r of bracket.rounds) {
          const idx = (r.matches || []).findIndex(m => m.id === matchId);
          if (idx !== -1) {
            r.matches.splice(idx, 1);
            return true;
          }
        }
      }
    }
    return false;
  }

  clearUnscheduledMatches(category = null) {
    this.ensureCategories();
    const cats = category && category !== "all" ? [category] : TournamentManager.CATEGORIES;
    let removedCount = 0;

    cats.forEach(cat => {
      const catGroup = this.state.categoryGroups[cat];
      if (catGroup && catGroup.single && catGroup.single.matches) {
        const before = catGroup.single.matches.length;
        catGroup.single.matches = catGroup.single.matches.filter(m => {
          return m.status === "completato" || (m.dateTime && m.dateTime.trim() !== "");
        });
        removedCount += (before - catGroup.single.matches.length);
      }
    });

    return removedCount;
  }

  updateGroupMatch(groupKey = "single", matchId, matchData, category = null) {
    this.ensureCategories();
    // Cerca prioritariamente nella categoria indicata, poi a cascata in tutte le altre categorie
    const searchCats = (category && this.state.categoryGroups && this.state.categoryGroups[category])
      ? [category, ...TournamentManager.CATEGORIES.filter(c => c !== category)]
      : TournamentManager.CATEGORIES;

    for (let cat of searchCats) {
      const catGroup = this.state.categoryGroups[cat];
      if (!catGroup) continue;
      const group = catGroup[groupKey] || catGroup.single || (catGroup.sinner && catGroup.sinner.matches && catGroup.sinner.matches.some(m => m.id === matchId) ? catGroup.sinner : catGroup.alcaraz);
      if (!group || !group.matches) continue;

      const match = group.matches.find(m => m.id === matchId);
      if (!match) continue;

      if (matchData.player1Id !== undefined) {
        match.player1Id = matchData.player1Id;
        delete match.player1Name;
      }
      if (matchData.player2Id !== undefined) {
        match.player2Id = matchData.player2Id;
        delete match.player2Name;
      }

      // Assicura che i giocatori siano registrati in playerIds del girone
      if (!group.playerIds) group.playerIds = [];
      if (match.player1Id && !group.playerIds.includes(match.player1Id)) group.playerIds.push(match.player1Id);
      if (match.player2Id && !group.playerIds.includes(match.player2Id)) group.playerIds.push(match.player2Id);

      if (matchData.court !== undefined) match.court = matchData.court;
      if (matchData.dateTime !== undefined) match.dateTime = matchData.dateTime;
      if (matchData.p1Acceptance !== undefined) match.p1Acceptance = matchData.p1Acceptance;
      if (matchData.p2Acceptance !== undefined) match.p2Acceptance = matchData.p2Acceptance;

      const hasGamesUpdate = matchData.games1 !== undefined || matchData.games2 !== undefined;
      if (hasGamesUpdate) {
        const g1 = matchData.games1 !== undefined && matchData.games1 !== null && matchData.games1 !== "" ? parseInt(matchData.games1, 10) : null;
        const g2 = matchData.games2 !== undefined && matchData.games2 !== null && matchData.games2 !== "" ? parseInt(matchData.games2, 10) : null;

        match.games1 = isNaN(g1) ? null : g1;
        match.games2 = isNaN(g2) ? null : g2;
      }

      // Aggiornamento automatico punteggio e stato quando la partita è finita
      if (match.games1 !== null && match.games1 !== undefined && match.games2 !== null && match.games2 !== undefined) {
        match.scores = `${match.games1} - ${match.games2}`;
        if (hasGamesUpdate) {
          match.status = matchData.status && matchData.status !== "in_programma" ? matchData.status : "completato";
        } else if (matchData.status !== undefined) {
          match.status = matchData.status;
        }

        if (match.games1 > match.games2) {
          match.winnerId = match.player1Id;
          match.isDraw = false;
        } else if (match.games2 > match.games1) {
          match.winnerId = match.player2Id;
          match.isDraw = false;
        } else {
          match.winnerId = null;
          match.isDraw = true;
        }
      } else {
        if (hasGamesUpdate || matchData.scores !== undefined) {
          match.scores = matchData.scores || "";
        }
        if (hasGamesUpdate || matchData.winnerId !== undefined) {
          match.winnerId = matchData.winnerId || null;
        }
        match.isDraw = false;
        if (matchData.status !== undefined) {
          match.status = matchData.status || "in_programma";
        } else if (hasGamesUpdate) {
          match.status = "in_programma";
        }
      }

      return true;
    }

    // Fallback storico a state.groups
    if (this.state.groups) {
      for (const [gk, grp] of Object.entries(this.state.groups)) {
        if (grp && grp.matches) {
          const match = grp.matches.find(m => m.id === matchId);
          if (match) {
            if (matchData.court !== undefined) match.court = matchData.court;
            if (matchData.dateTime !== undefined) match.dateTime = matchData.dateTime;
            const g1 = matchData.games1 !== undefined && matchData.games1 !== null && matchData.games1 !== "" ? parseInt(matchData.games1, 10) : null;
            const g2 = matchData.games2 !== undefined && matchData.games2 !== null && matchData.games2 !== "" ? parseInt(matchData.games2, 10) : null;
            match.games1 = isNaN(g1) ? null : g1;
            match.games2 = isNaN(g2) ? null : g2;
            if (match.games1 !== null && match.games2 !== null) {
              match.scores = `${match.games1} - ${match.games2}`;
              match.status = "completato";
              if (match.games1 > match.games2) { match.winnerId = match.player1Id; match.isDraw = false; }
              else if (match.games2 > match.games1) { match.winnerId = match.player2Id; match.isDraw = false; }
              else { match.winnerId = null; match.isDraw = true; }
            }
            return true;
          }
        }
      }
    }

    return false;
  }

  getHeadToHeadWinner(matches, p1Id, p2Id) {
    if (!matches || matches.length === 0) return null;
    const m = matches.find(match =>
      match.status === "completato" &&
      ((match.player1Id === p1Id && match.player2Id === p2Id) ||
       (match.player1Id === p2Id && match.player2Id === p1Id))
    );
    if (!m) return null;
    if (m.isDraw || m.games1 === m.games2) return "DRAW";
    return m.winnerId || null;
  }

  getGroupStandings(groupKey = "single", category = "Pre Agonistica U12") {
    this.ensureCategories();
    const cat = category || "Pre Agonistica U12";
    const catGroup = this.state.categoryGroups[cat];
    if (!catGroup) return [];
    const group = catGroup[groupKey] || catGroup.single;
    if (!group) return [];

    const statsMap = {};

    // 1. Assicura che tutti i giocatori appartenenti alla categoria siano inclusi nel girone unico (senza duplicati)
    const catPlayers = this.getPlayersByCategory(cat);
    const seenGroupIds = new Set();
    const cleanGroupPlayerIds = [];
    catPlayers.forEach(p => {
      if (p && p.id && !seenGroupIds.has(p.id)) {
        seenGroupIds.add(p.id);
        cleanGroupPlayerIds.push(p.id);
      }
    });
    group.playerIds = cleanGroupPlayerIds;

    // 2. Inizializza le statistiche per ogni atleta iscritto al girone (senza duplicati)
    const seenStandingsKeys = new Set();
    group.playerIds.forEach(id => {
      const p = this.getPlayer(id);
      if (p) {
        const pKey = (p.email || p.userId || "").toLowerCase().trim() || p.id;
        if (!seenStandingsKeys.has(pKey)) {
          seenStandingsKeys.add(pKey);
          statsMap[id] = {
            player: p,
            played: 0,
            won: 0,
            drawn: 0,
            lost: 0,
            gamesFor: 0,
            gamesAgainst: 0,
            diff: 0,
            points: 0
          };
        }
      }
    });

    // 3. Calcola le partite completate nel girone
    (group.matches || []).forEach(m => {
      if (m.status === "completato" && m.games1 !== null && m.games2 !== null) {
        // Fallback protettivo se un giocatore non era ancora nella mappa
        if (!statsMap[m.player1Id]) {
          const p1 = this.getPlayer(m.player1Id);
          if (p1) {
            statsMap[m.player1Id] = { player: p1, played: 0, won: 0, drawn: 0, lost: 0, gamesFor: 0, gamesAgainst: 0, diff: 0, points: 0 };
          }
        }
        if (!statsMap[m.player2Id]) {
          const p2 = this.getPlayer(m.player2Id);
          if (p2) {
            statsMap[m.player2Id] = { player: p2, played: 0, won: 0, drawn: 0, lost: 0, gamesFor: 0, gamesAgainst: 0, diff: 0, points: 0 };
          }
        }

        const s1 = statsMap[m.player1Id];
        const s2 = statsMap[m.player2Id];

        if (s1 && s2) {
          s1.played++;
          s2.played++;
          s1.gamesFor += m.games1;
          s1.gamesAgainst += m.games2;
          s2.gamesFor += m.games2;
          s2.gamesAgainst += m.games1;

          if (m.isDraw || m.games1 === m.games2) {
            s1.drawn++;
            s2.drawn++;
            s1.points += 1;
            s2.points += 1;
          } else if (m.winnerId === m.player1Id) {
            s1.won++;
            s2.lost++;
            s1.points += 3;
          } else if (m.winnerId === m.player2Id) {
            s2.won++;
            s1.lost++;
            s2.points += 3;
          }
        }
      }
    });

    const standings = Object.values(statsMap);
    standings.forEach(s => {
      s.diff = s.gamesFor - s.gamesAgainst;
    });

    const pointsMap = {};
    standings.forEach(s => {
      const pt = s.points;
      if (!pointsMap[pt]) pointsMap[pt] = [];
      pointsMap[pt].push(s);
    });

    const sortedPoints = Object.keys(pointsMap).map(Number).sort((a, b) => b - a);
    const sortedStandings = [];

    sortedPoints.forEach(pt => {
      const cluster = pointsMap[pt];
      if (cluster.length === 1) {
        sortedStandings.push(cluster[0]);
      } else if (cluster.length === 2) {
        const p1 = cluster[0];
        const p2 = cluster[1];
        // Se entrambi hanno 0 partite giocate, ordina in puro ordine alfabetico
        if (p1.played === 0 && p2.played === 0) {
          cluster.sort((a, b) => this.comparePlayersAlphabetical(a.player, b.player));
          sortedStandings.push(...cluster);
        } else {
          const h2h = this.getHeadToHeadWinner(group.matches || [], p1.player.id, p2.player.id);
          if (h2h === p1.player.id) {
            sortedStandings.push(p1, p2);
          } else if (h2h === p2.player.id) {
            sortedStandings.push(p2, p1);
          } else {
            cluster.sort((a, b) => {
              if (b.diff !== a.diff) return b.diff - a.diff;
              if (b.gamesFor !== a.gamesFor) return b.gamesFor - a.gamesFor;
              const rankDiff = this.getRankingWeight(b.player.ranking) - this.getRankingWeight(a.player.ranking);
              if (rankDiff !== 0) return rankDiff;
              return this.comparePlayersAlphabetical(a.player, b.player);
            });
            sortedStandings.push(...cluster);
          }
        }
      } else {
        cluster.sort((a, b) => {
          // Se entrambi hanno 0 partite giocate, ordina in puro ordine alfabetico
          if (a.played === 0 && b.played === 0) {
            return this.comparePlayersAlphabetical(a.player, b.player);
          }
          const h2h = this.getHeadToHeadWinner(group.matches || [], a.player.id, b.player.id);
          if (h2h === a.player.id) return -1;
          if (h2h === b.player.id) return 1;
          if (b.diff !== a.diff) return b.diff - a.diff;
          if (b.gamesFor !== a.gamesFor) return b.gamesFor - a.gamesFor;
          const rankDiff = this.getRankingWeight(b.player.ranking) - this.getRankingWeight(a.player.ranking);
          if (rankDiff !== 0) return rankDiff;
          return this.comparePlayersAlphabetical(a.player, b.player);
        });
        sortedStandings.push(...cluster);
      }
    });

    return sortedStandings;
  }

  // Ordinamento alfabetico per COGNOME (e a parità per NOME)
  comparePlayersAlphabetical(pA, pB) {
    const getLn = (p) => (p?.lastName || (p?.name ? p.name.trim().split(/\s+/).slice(1).join(' ') : '')).trim().toLowerCase();
    const getFn = (p) => (p?.firstName || (p?.name ? p.name.trim().split(/\s+/)[0] : '')).trim().toLowerCase();
    const lnA = getLn(pA);
    const lnB = getLn(pB);
    const cmp = lnA.localeCompare(lnB, 'it', { sensitivity: 'base' });
    if (cmp !== 0) return cmp;
    const fnA = getFn(pA);
    const fnB = getFn(pB);
    return fnA.localeCompare(fnB, 'it', { sensitivity: 'base' });
  }

  // Riepilogo per ogni atleta della categoria: chi ha già sfidato e chi deve ancora sfidare
  getPlayerChallengeSummary(category = "Pre Agonistica U12") {
    this.ensureCategories();
    const cat = category || "Pre Agonistica U12";
    const catGroup = this.state.categoryGroups[cat];
    if (!catGroup) return [];
    const group = catGroup.single || catGroup.sinner;
    if (!group) return [];

    const catPlayers = this.getPlayersByCategory(cat)
      .slice()
      .sort((a, b) => this.comparePlayersAlphabetical(a, b));
    const matches = group.matches || [];

    return catPlayers.map(player => {
      const challenged = [];
      const toChallenge = [];

      catPlayers.forEach(opponent => {
        if (opponent.id === player.id) return;

        const pairMatches = matches.filter(m =>
          (m.player1Id === player.id && m.player2Id === opponent.id) ||
          (m.player1Id === opponent.id && m.player2Id === player.id)
        );

        const completedMatches = pairMatches.filter(m => m.status === "completato");
        if (completedMatches.length > 0) {
          const m = completedMatches[completedMatches.length - 1];
          const isP1 = m.player1Id === player.id;
          const myGames = isP1 ? m.games1 : m.games2;
          const oppGames = isP1 ? m.games2 : m.games1;
          let outcome = "";
          if (m.isDraw || (myGames !== null && oppGames !== null && myGames === oppGames)) {
            outcome = "P";
          } else if (m.winnerId === player.id) {
            outcome = "V";
          } else if (m.winnerId === opponent.id) {
            outcome = "S";
          }
          const scoreLabel = (myGames !== null && myGames !== undefined && oppGames !== null && oppGames !== undefined)
            ? `${myGames}-${oppGames}`
            : (m.scores || "");

          challenged.push({
            opponent,
            match: m,
            outcome,
            scoreLabel
          });
        } else {
          const scheduledMatch = pairMatches.find(m => m.status !== "completato") || null;
          toChallenge.push({
            opponent,
            scheduledMatch
          });
        }
      });

      return {
        player,
        challenged,
        toChallenge,
        totalOpponents: Math.max(0, catPlayers.length - 1)
      };
    });
  }

  generateBracketFromGroups(category = "Pre Agonistica U12") {
    this.ensureCategories();
    const cat = category || "Pre Agonistica U12";
    const standings = this.getGroupStandings("single", cat);

    if (standings.length < 2) {
      throw new Error(`Servono almeno 2 atleti in classifica nel Girone Unico (${cat}) per poter comporre il tabellone finale.`);
    }

    // A fine anno si qualificano tutti gli atleti della categoria
    const qualifiedPlayers = standings.map(s => s.player.id);
    const count = qualifiedPlayers.length;

    let bracketSize = 4;
    if (count > 32) bracketSize = 64;
    else if (count > 16) bracketSize = 32;
    else if (count > 8) bracketSize = 16;
    else if (count > 4) bracketSize = 8;
    else if (count > 2) bracketSize = 4;
    else bracketSize = 2;

    const slots = new Array(bracketSize).fill("BYE");
    const seedPositions = this.getSeedPositions(bracketSize);

    for (let seed = 1; seed <= qualifiedPlayers.length; seed++) {
      const slotIdx = seedPositions[seed - 1];
      if (slotIdx !== undefined) {
        slots[slotIdx] = qualifiedPlayers[seed - 1];
      }
    }

    const totalRounds = Math.log2(bracketSize);
    const roundNamesMap = {
      1: ["Finale"],
      2: ["Semifinali", "Finale"],
      3: ["Quarti di Finale", "Semifinali", "Finale"],
      4: ["Ottavi di Finale", "Quarti di Finale", "Semifinali", "Finale"],
      5: ["Sedicesimi di Finale", "Ottavi di Finale", "Quarti di Finale", "Semifinali", "Finale"],
      6: ["Trentaduesimi di Finale", "Sedicesimi di Finale", "Ottavi di Finale", "Quarti di Finale", "Semifinali", "Finale"]
    };
    const names = roundNamesMap[totalRounds] || ["Turno Preliminare", "Quarti di Finale", "Semifinali", "Finale"];

    // Round 1
    const r1Matches = [];
    for (let i = 0; i < bracketSize; i += 2) {
      const p1 = slots[i];
      const p2 = slots[i + 1];
      const matchId = `m-${cat.toLowerCase().replace(/[^a-z0-9]/g, '')}-r1-${(i / 2) + 1}`;

      let winnerId = null;
      let status = "in_programma";
      let scores = "";

      if (p1 === "BYE" && p2 && p2 !== "BYE") {
        winnerId = p2;
        status = "completato";
        scores = "BYE";
      } else if (p2 === "BYE" && p1 && p1 !== "BYE") {
        winnerId = p1;
        status = "completato";
        scores = "BYE";
      }

      r1Matches.push({
        id: matchId,
        category: cat,
        player1Id: p1 === "BYE" ? null : p1,
        player2Id: p2 === "BYE" ? null : p2,
        scores: scores,
        winnerId: winnerId,
        court: (i / 2) % 2 === 0 ? "Campo 1 (Terra)" : "Campo 2 (Terra)",
        dateTime: "",
        status: status
      });
    }

    const rounds = [{
      name: names[0],
      matches: r1Matches
    }];

    let prevMatches = r1Matches;
    for (let r = 1; r < totalRounds; r++) {
      const currentMatches = [];
      const matchCount = prevMatches.length / 2;
      for (let m = 0; m < matchCount; m++) {
        const parent1 = prevMatches[m * 2];
        const parent2 = prevMatches[m * 2 + 1];

        const p1 = parent1.winnerId || null;
        const p2 = parent2.winnerId || null;

        const matchId = `m-${cat.toLowerCase().replace(/[^a-z0-9]/g, '')}-r${r + 1}-${m + 1}`;
        currentMatches.push({
          id: matchId,
          category: cat,
          player1Id: p1,
          player2Id: p2,
          scores: "",
          winnerId: null,
          court: "Campo 1 (Terra)",
          dateTime: "",
          status: "in_programma"
        });
      }

      rounds.push({
        name: names[r],
        matches: currentMatches
      });
      prevMatches = currentMatches;
    }

    const bracket = {
      category: cat,
      rounds: rounds,
      source: "all_qualified_groups",
      createdAt: new Date().toISOString()
    };

    this.state.categoryBrackets[cat] = bracket;
    this.state.bracket = bracket;
    return bracket;
  }
}
