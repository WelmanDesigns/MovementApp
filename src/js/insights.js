// Training insights — joins the Diary to the Belt Tracker. Pure logic, no DOM.
//
//   practice(stageId)   — per curriculum move: days drilled + subs hit in rolls,
//                         matched from diary text (see "Matching" below)
//   readiness(stageId)  — classes · curriculum marked ready · drilled recently
//   rolls(start, end)   — roll analytics for the Review page (rates, combos,
//                         trend buckets, plain-language findings)
//   focus(today)        — "what to work on next class" list
//
// Matching. Curriculum names are short and lean on their group ("Basic" under
// "Armlock → Full Guard"), so a move matches a diary item when:
//   • every word of the move name appears in the item (technique + position),
//   • the item agrees with the section — a sweep line for Sweeps, a sub line
//     or a roll finish for Submissions, a control line for Control (untyped
//     drill names match any section),
//   • and the group's words (e.g. "full guard") appear too — unless the move
//     name is distinctive on its own (one word of 5+ letters, or several
//     words, used by no other curriculum move).
// Words are normalised first (closed guard → full guard, armlock → armbar,
// knee on belly → knee ride, plurals, common misspellings). A move's
// diaryAliases ("Also counts in Diary as") match on their words alone.

const Insights = {
  STALE_DAYS: 60,       // drilled longer ago than this = needs drilling
  FRESH_DAYS: 14,       // drilled within this = skip in the focus list
  WEAK_DAYS: 90,        // look-back for the "defend" focus item
  REVISIT_DAYS: 45,     // a diary technique unseen this long = revisit

  // ── Text normalisation ─────────────────────────────────────

  PHRASES: [
    [/\bknee on (the )?belly\b/g, 'knee ride'],
    [/\bkob\b/g, 'knee ride'],
    [/\bclosed guard\b/g, 'full guard'],
    [/\bback (mount|control)\b/g, 'back'],
    [/\barm ?(lock|bar)s?\b/g, 'armbar'],
    [/\bjuji gatame\b/g, 'armbar'],
    [/\brnc\b/g, 'rear naked'],
    [/\bde la riva\b/g, 'dlr'],
    [/\bhip bump\b/g, 'sit up'],
    [/\bseat ?belt\b/g, 'seatbelt'],
    [/\bback ?pack\b/g, 'backpack'],
    [/\bover ?hook\b/g, 'overhook'],
    [/\bunder ?hook\b/g, 'underhook'],
    [/\bx guard\b/g, 'xguard']
  ],
  SYNONYMS: {
    closed: 'full', armlock: 'armbar', inverted: 'inv', toreada: 'toreando', toreado: 'toreando',
    bucecha: 'buchecha', brdige: 'bridge', swich: 'switch', defense: 'defence',
    triangl: 'triangle', kimora: 'kimura', omaplata: 'omoplata'
  },
  STOP: new Set(['from', 'the', 'a', 'an', 'to', 'with', 'w', 'on', 'of', 'in', 'and', 'into', 'vs', 'my', 'your', 'via']),
  // Dropped from move names (the section says it already)
  GENERIC: new Set(['sweep', 'pass', 'choke', 'technique', 'basic', 'drill', 'submission', 'sub']),
  // Dropped from group names when used as context
  CONTEXT_SKIP: new Set(['guard', 'escape', 'defence', 'takedown', 'judo', 'all', 'technique']),
  SECTION_TYPE: { sweeps: 'sweep', submissions: 'sub', control: 'control' },

  tokens(text) {
    let s = String(text || '').toLowerCase().replace(/&/g, ' and ').replace(/[/→>+,()]/g, ' ');
    s = s.replace(/[^a-z0-9\s-]/g, '').replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
    for (const [re, to] of this.PHRASES) s = s.replace(re, to);
    const out = [];
    for (let w of s.split(' ')) {
      if (!w || this.STOP.has(w)) continue;
      if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
      w = this.SYNONYMS[w] || w;
      if (!out.includes(w)) out.push(w);
    }
    return out;
  },

  // Every needle word is in the haystack: an exact word, or (4+ letters)
  // part of a run-together word like "overhookarmbar"
  _has(needles, hay, joined) {
    return needles.every(w => hay.includes(w) || (w.length >= 4 && joined.includes(w)));
  },

  // ── Diary items (cached per diary state) ───────────────────

  _itemsCache: null,

  _signature() {
    let latest = '';
    const all = DiaryStore.getAll();
    for (const e of all) if ((e.updatedAt || '') > latest) latest = e.updatedAt;
    return all.length + '|' + latest;
  },

  // Flat list of { date, kind: 'drill'|'hit'|'tapped', type, words, joined,
  // name, from } — one per drilled technique, drill name and roll sub
  diaryItems() {
    const sig = this._signature();
    if (this._itemsCache && this._itemsCache.sig === sig) return this._itemsCache.items;
    const items = [];
    const push = (date, kind, type, name, from) => {
      const own = this.tokens(name);
      const words = own.concat(this.tokens(from).filter(w => !own.includes(w)));
      if (!words.length) return;
      items.push({ date, kind, type, words, joined: words.join(''), name: String(name || '').trim(), from: String(from || '').trim() });
    };
    for (const e of DiaryStore.getAll()) {
      for (const d of e.drills || []) {
        if (String(d.name || '').trim()) push(e.date, 'drill', null, d.name, '');
        for (const t of d.techniques || []) {
          if (String(t.name || '').trim()) push(e.date, 'drill', t.type || null, t.name, d.name);
        }
      }
      for (const r of e.rolls || []) {
        for (const s of r.subs || []) {
          if (!String(s.technique || '').trim() && !String(s.from || '').trim()) continue;
          push(e.date, s.type === 'sub' ? 'hit' : 'tapped', 'sub', s.technique, s.from);
        }
      }
    }
    this._itemsCache = { sig, items };
    return items;
  },

  // ── Curriculum moves ───────────────────────────────────────

  // Counted moves of a stage with their matching rules:
  // [{ id, name, status, groupId, groupName, sectionKey, sectionName, mode, need, req, ctx, type, aliases }]
  stageMoves(stageId) {
    const template = BeltData.getStageTemplate(stageId);
    if (!template) return [];
    const started = BeltStore.isStageStarted(stageId);
    const out = [];
    for (const sec of template.sections) {
      for (const grp of sec.groups) {
        if (grp.requirementMode === 'informational') continue;
        const moves = started
          ? BeltStore.countedMoves(BeltStore.movesForGroup(stageId, grp.id))
          : grp.defaultMoves.map(t => ({ id: 'u-' + t.id, name: t.name, status: 'not_started' }));
        for (const m of moves) {
          out.push({
            id: m.id, name: m.name, status: m.status || 'not_started',
            groupId: grp.id, groupName: grp.name || '', sectionKey: sec.key, sectionName: sec.name,
            mode: grp.requirementMode,
            need: grp.requirementMode === 'target_count' ? (grp.targetCount || 0) : null,
            req: this.tokens(m.name).filter(w => !this.GENERIC.has(w)),
            ctx: this.tokens(grp.name).filter(w => !this.CONTEXT_SKIP.has(w)),
            type: this.SECTION_TYPE[sec.key] || null,
            aliases: String(m.diaryAliases || '').split(/[,;\n]/).map(a => this.tokens(a)).filter(a => a.length)
          });
        }
      }
    }
    return out;
  },

  // How many curriculum moves (all stages) share each move-name word set —
  // a name used once is distinctive enough to match without its group
  _nameUse() {
    const sig = BeltData.STAGES.map(s => s.id + (BeltStore.isStageStarted(s.id) ? (BeltStore._state.stages[s.id].updatedAt || '1') : '0')).join('|');
    if (this._useCache && this._useCache.sig === sig) return this._useCache.use;
    const use = new Map();
    for (const s of BeltData.STAGES) {
      const seen = new Set();
      for (const m of this.stageMoves(s.id)) {
        const key = m.req.slice().sort().join(' ');
        if (!key || seen.has(key + '@' + m.groupId)) continue;
        seen.add(key + '@' + m.groupId);
        if (!use.has(key)) use.set(key, new Set());
        use.get(key).add(m.groupId + '@' + m.sectionKey);
      }
    }
    this._useCache = { sig, use };
    return use;
  },

  matches(move, item, use) {
    if (item.kind === 'tapped') return false;
    if (move.aliases.some(a => this._has(a, item.words, item.joined))) return true;
    if (move.type && item.type && item.type !== move.type) return false;
    if (item.kind === 'hit' && move.type !== 'sub' && move.sectionKey !== 'submissions') return false;
    if (move.req.length && !this._has(move.req, item.words, item.joined)) return false;
    const key = move.req.slice().sort().join(' ');
    const distinctive = move.req.length > 0 &&
      (move.req.length > 1 || move.req[0].length >= 5) &&
      (use.get(key) || new Set()).size <= 1;
    if (distinctive) return true;
    if (!move.ctx.length) return move.req.length > 0;
    return this._has(move.ctx, item.words, item.joined);
  },

  // Map moveId → { days: [dates asc], hits, hitDays, last, lastDrill }
  practice(stageId) {
    const items = this.diaryItems();
    const use = this._nameUse();
    const out = new Map();
    for (const m of this.stageMoves(stageId)) {
      const days = new Set(), hitDays = new Set();
      let hits = 0;
      for (const it of items) {
        if (!this.matches(m, it, use)) continue;
        if (it.kind === 'hit') { hits++; hitDays.add(it.date); }
        else days.add(it.date);
      }
      const d = [...days].sort(), h = [...hitDays].sort();
      const lastDrill = d.length ? d[d.length - 1] : null;
      const lastHit = h.length ? h[h.length - 1] : null;
      out.set(m.id, {
        days: d, hits, hitDays: h, lastDrill,
        last: [lastDrill, lastHit].filter(Boolean).sort().pop() || null
      });
    }
    return out;
  },

  daysSince(key, todayKey) {
    if (!key) return null;
    return Math.round((DiaryStore.parseKey(todayKey) - DiaryStore.parseKey(key)) / 864e5);
  },

  // 'recent' | 'stale' | 'never' for a practice record
  freshness(p, todayKey) {
    if (!p || !p.last) return 'never';
    return this.daysSince(p.last, todayKey) > this.STALE_DAYS ? 'stale' : 'recent';
  },

  // ── Stages & readiness ─────────────────────────────────────

  _rankIdx(id) { return BeltData.RANKS.findIndex(r => r.id === id); },

  // The stage right after the current dated rank (null without rank dates)
  nextStageId() {
    const cur = BeltStore.currentRank();
    if (!cur) return null;
    const curIdx = this._rankIdx(cur.rank.id);
    const next = BeltData.STAGES
      .filter(s => this._rankIdx(BeltData.stageRankId(s)) > curIdx)
      .sort((a, b) => this._rankIdx(BeltData.stageRankId(a)) - this._rankIdx(BeltData.stageRankId(b)))[0];
    return next ? next.id : null;
  },

  // The stage to work on: next after the current rank, else the first started
  // stage that is not fully ready, else White Stripe 1
  focusStageId() {
    const next = this.nextStageId();
    if (next) return next;
    for (const s of BeltData.STAGES) {
      if (!BeltStore.isStageStarted(s.id)) continue;
      if (this.stageMoves(s.id).some(m => !BeltStore.isReady(m))) return s.id;
    }
    return BeltData.STAGES[0].id;
  },

  // { parts: [{ key, label, frac, text }], pct } — classes (next stage with a
  // dated start only), curriculum marked ready, required moves drilled in the
  // last STALE_DAYS. Target groups count their best `need` moves.
  readiness(stageId, todayKey) {
    todayKey = todayKey || DiaryStore.todayKey();
    const meta = BeltData.getStageMeta(stageId);
    if (!meta) return null;
    const practice = this.practice(stageId);
    const groups = new Map();
    for (const m of this.stageMoves(stageId)) {
      if (!groups.has(m.groupId)) groups.set(m.groupId, { need: m.need, moves: [] });
      groups.get(m.groupId).moves.push(m);
    }
    let need = 0, ready = 0, drilled = 0;
    for (const g of groups.values()) {
      const n = g.need != null ? g.need : g.moves.length;
      need += n;
      ready += Math.min(n, g.moves.filter(m => BeltStore.isReady(m)).length);
      drilled += Math.min(n, g.moves.filter(m => this.freshness(practice.get(m.id), todayKey) === 'recent').length);
    }
    const parts = [];
    const win = BeltStore.stageClassWindow(meta);
    if (meta.minimumClasses && win && win.start && !win.reached && stageId === this.nextStageId()) {
      const n = DiaryStore.sessionsBetween(win.start, null);
      parts.push({ key: 'classes', label: 'Classes', frac: Math.min(1, n / meta.minimumClasses),
        text: `${n} of ${meta.minimumClasses}` });
    }
    if (need) {
      parts.push({ key: 'ready', label: 'Marked ready', frac: ready / need, text: `${ready} of ${need}` });
      parts.push({ key: 'drilled', label: `Drilled in ${this.STALE_DAYS} days`, frac: drilled / need, text: `${drilled} of ${need}` });
    }
    if (!parts.length) return null;
    const pct = Math.round(parts.reduce((a, p) => a + p.frac, 0) / parts.length * 100);
    return { parts, pct, reached: !!(win && win.reached) };
  },

  // ── Roll analytics ─────────────────────────────────────────

  _clean(raw) { return String(raw || '').trim().replace(/\s+/g, ' '); },

  // Subs in rolls between start and end (null = open), grouped.
  _rollTally(startKey, endKey) {
    const t = { rolls: 0, hit: 0, tapped: 0, finished: 0, clean: 0, hitCombos: new Map(), tapCombos: new Map(), belts: new Map(), firstHit: new Map() };
    for (const e of DiaryStore.getAll()) {
      if ((startKey && e.date < startKey) || (endKey && e.date > endKey)) continue;
      for (const r of e.rolls || []) {
        t.rolls++;
        let hit = 0, tap = 0;
        for (const s of r.subs || []) {
          const tech = this._clean(s.technique), from = this._clean(s.from);
          const map = s.type === 'sub' ? t.hitCombos : s.type === 'subbed' ? t.tapCombos : null;
          if (!map) continue;
          if (s.type === 'sub') hit++; else tap++;
          if (!tech) continue;
          const key = tech.toLowerCase() + '|' + from.toLowerCase();
          if (!map.has(key)) map.set(key, { technique: tech, from, count: 0, last: e.date });
          const c = map.get(key);
          c.count++;
          if (e.date > c.last) c.last = e.date;
        }
        t.hit += hit; t.tapped += tap;
        if (hit) t.finished++;
        if (!tap) t.clean++;
        const belt = r.belt || null;
        if (!t.belts.has(belt)) t.belts.set(belt, { belt, rolls: 0, hit: 0, tapped: 0 });
        const b = t.belts.get(belt);
        b.rolls++; b.hit += hit; b.tapped += tap;
      }
    }
    return t;
  },

  // First date each submission (by name) was ever hit
  _firstHits() {
    const first = new Map();
    for (const e of DiaryStore.getAll().slice().reverse()) {
      for (const r of e.rolls || []) for (const s of r.subs || []) {
        const tech = this._clean(s.technique);
        if (s.type !== 'sub' || !tech) continue;
        const k = tech.toLowerCase();
        if (!first.has(k)) first.set(k, { technique: tech, date: e.date });
      }
    }
    return first;
  },

  // Review-page roll analytics. buckets = DiaryStore.training().buckets (may
  // be empty). Returns null without rolls in range.
  rolls(startKey, endKey, todayKey, buckets) {
    todayKey = todayKey || DiaryStore.todayKey();
    const cur = this._rollTally(startKey, endKey);
    if (!cur.rolls) return null;
    const end = endKey || todayKey;

    // Previous period of equal length (only for a bounded range)
    let prev = null;
    if (startKey) {
      const len = this.daysSince(startKey, end) + 1;
      const pEnd = DiaryStore.addDays(startKey, -1);
      const p = this._rollTally(DiaryStore.addDays(pEnd, -(len - 1)), pEnd);
      if (p.rolls >= 3) prev = p;
    }

    const rate = (n, d) => d ? n / d : 0;
    const combos = map => [...map.values()].sort((a, b) =>
      b.count - a.count || b.last.localeCompare(a.last) || a.technique.localeCompare(b.technique));
    const hitCombos = combos(cur.hitCombos), tapCombos = combos(cur.tapCombos);

    // Trend per bucket
    const trend = (buckets || []).map(b => {
      const t = this._rollTally(b.start, b.end);
      return { start: b.start, end: b.end, partial: b.partial, rolls: t.rolls, hit: t.hit, tapped: t.tapped };
    });

    // Findings, most useful first
    const findings = [];
    const label = c => c.technique + (c.from ? ' from ' + c.from : '');
    const times = n => n === 1 ? 'once' : n === 2 ? 'twice' : n + ' times';
    if (tapCombos[0] && tapCombos[0].count >= 2) {
      findings.push({ tone: 'loss', text: `You’ve been caught in a ${label(tapCombos[0])} ${times(tapCombos[0].count)}.` });
    }
    if (hitCombos[0] && hitCombos[0].count >= 2) {
      findings.push({ tone: 'win', text: `Your go-to finish: ${label(hitCombos[0])} — ${times(hitCombos[0].count)}.` });
    }
    if (prev) {
      const fmt = n => (Math.round(n * 10) / 10).toFixed(1);
      const h0 = rate(prev.hit, prev.rolls), h1 = rate(cur.hit, cur.rolls);
      const t0 = rate(prev.tapped, prev.rolls), t1 = rate(cur.tapped, cur.rolls);
      if (Math.abs(h1 - h0) >= 0.1) {
        findings.push({ tone: h1 > h0 ? 'win' : 'loss',
          text: `Subs per roll ${h1 > h0 ? 'up' : 'down'} to ${fmt(h1)} from ${fmt(h0)} in the period before.` });
      }
      if (Math.abs(t1 - t0) >= 0.1) {
        findings.push({ tone: t1 < t0 ? 'win' : 'loss',
          text: `Taps per roll ${t1 < t0 ? 'down' : 'up'} to ${fmt(t1)} from ${fmt(t0)} in the period before.` });
      }
    }
    const belts = [...cur.belts.values()].filter(b => b.belt && b.rolls >= 3);
    if (belts.length) {
      const score = b => (b.hit - b.tapped) / b.rolls;
      const name = b => DiaryStore.BELTS.find(([k]) => k === b.belt)[1].toLowerCase();
      const worst = belts.slice().sort((a, b) => score(a) - score(b))[0];
      const best = belts.slice().sort((a, b) => score(b) - score(a))[0];
      if (worst.tapped > worst.hit) {
        findings.push({ tone: 'loss', text: `Toughest partners: ${name(worst)} belts — ${worst.hit}–${worst.tapped} in ${worst.rolls} rolls.` });
      }
      if (best !== worst && best.hit > best.tapped) {
        findings.push({ tone: 'win', text: `Best record against ${name(best)} belts — ${best.hit}–${best.tapped} in ${best.rolls} rolls.` });
      }
    }
    if (startKey) {
      const fresh = [...this._firstHits().values()]
        .filter(f => f.date >= startKey && f.date <= end)
        .sort((a, b) => b.date.localeCompare(a.date));
      if (fresh.length) {
        const names = fresh.slice(0, 3).map(f => f.technique);
        findings.push({ tone: 'win', text: `New in your game: ${names.join(', ')}${fresh.length > 3 ? ` + ${fresh.length - 3} more` : ''} — first hit this period.` });
      }
    }

    return {
      rolls: cur.rolls, hit: cur.hit, tapped: cur.tapped,
      perRollHit: rate(cur.hit, cur.rolls), perRollTapped: rate(cur.tapped, cur.rolls),
      finishPct: Math.round(rate(cur.finished, cur.rolls) * 100),
      cleanPct: Math.round(rate(cur.clean, cur.rolls) * 100),
      prev: prev ? { rolls: prev.rolls, perRollHit: rate(prev.hit, prev.rolls), perRollTapped: rate(prev.tapped, prev.rolls),
        finishPct: Math.round(rate(prev.finished, prev.rolls) * 100), cleanPct: Math.round(rate(prev.clean, prev.rolls) * 100) } : null,
      hitCombos, tapCombos, trend, findings
    };
  },

  // ── Focus list ─────────────────────────────────────────────

  // Up to `limit` items: [{ kind: 'defend'|'curriculum'|'revisit', title,
  // detail, reason, nav, stageId? }]
  focus(todayKey, limit) {
    todayKey = todayKey || DiaryStore.todayKey();
    limit = limit || 4;
    const defend = [], curriculum = [], revisit = [];
    const ago = d => d === 1 ? 'yesterday' : d + ' days ago';

    // 1. What keeps catching you in rolls
    const since = DiaryStore.addDays(todayKey, -(this.WEAK_DAYS - 1));
    const t = this._rollTally(since, todayKey);
    const caught = [...t.tapCombos.values()].sort((a, b) => b.count - a.count || b.last.localeCompare(a.last));
    if (caught[0] && caught[0].count >= 2) {
      const c = caught[0];
      defend.push({ kind: 'defend', title: `Defend the ${c.technique}`, detail: c.from ? 'from ' + c.from : '',
        reason: `Caught ${c.count}× in the last ${this.WEAK_DAYS} days`, nav: 'dy-review' });
    } else {
      // No repeated sub — fall back to the position you get finished from most
      const froms = new Map();
      for (const e of DiaryStore.getAll()) {
        if (e.date < since || e.date > todayKey) continue;
        for (const r of e.rolls || []) for (const s of r.subs || []) {
          const from = this._clean(s.from);
          if (!from || (s.type !== 'sub' && s.type !== 'subbed')) continue;
          const k = from.toLowerCase();
          if (!froms.has(k)) froms.set(k, { from, hit: 0, tapped: 0 });
          froms.get(k)[s.type === 'sub' ? 'hit' : 'tapped']++;
        }
      }
      const worst = [...froms.values()].filter(f => f.tapped >= 3 && f.tapped > f.hit)
        .sort((a, b) => (b.tapped - b.hit) - (a.tapped - a.hit))[0];
      if (worst) {
        defend.push({ kind: 'defend', title: `Escapes from ${worst.from}`, detail: '',
          reason: `Subbed ${worst.tapped}× there, hit ${worst.hit}, in ${this.WEAK_DAYS} days`, nav: 'dy-review' });
      }
    }

    // 2. Curriculum gaps in the stage you're working on
    const stageId = this.focusStageId();
    const meta = BeltData.getStageMeta(stageId);
    const practice = this.practice(stageId);
    const statusRank = { drilling: 0, learning: 1, not_started: 2 };
    const gaps = this.stageMoves(stageId)
      .filter(m => !BeltStore.isReady(m))
      .map(m => ({ m, p: practice.get(m.id) }))
      .filter(({ p }) => !p.last || this.daysSince(p.last, todayKey) > this.FRESH_DAYS)
      .sort((a, b) => {
        const da = a.p.last ? this.daysSince(a.p.last, todayKey) : Infinity;
        const db = b.p.last ? this.daysSince(b.p.last, todayKey) : Infinity;
        return db - da || (statusRank[a.m.status] ?? 3) - (statusRank[b.m.status] ?? 3);
      });
    // Spread picks across groups before doubling up on one
    const firstPerGroup = [], rest = [], groupsUsed = new Set();
    for (const g of gaps) {
      if (groupsUsed.has(g.m.groupId)) rest.push(g);
      else { groupsUsed.add(g.m.groupId); firstPerGroup.push(g); }
    }
    for (const { m, p } of firstPerGroup.concat(rest)) {
      const ctx = [m.groupName, m.sectionName].filter(Boolean).join(' · ');
      curriculum.push({ kind: 'curriculum', title: m.name, detail: ctx, stageId, nav: 'bt-stage',
        reason: `${meta.title} · ${p.last ? 'last drilled ' + ago(this.daysSince(p.last, todayKey)) : 'not drilled yet'}` });
    }

    // 3. Diary techniques you used to drill but haven't lately
    const seen = new Map();
    for (const it of this.diaryItems()) {
      if (it.kind !== 'drill' || !it.type || !it.name) continue;
      const k = it.type + '|' + it.name.toLowerCase();
      if (!seen.has(k)) seen.set(k, { name: it.name, type: it.type, days: new Set(), last: it.date });
      const s = seen.get(k);
      s.days.add(it.date);
      if (it.date > s.last) s.last = it.date;
    }
    const curNames = new Set(curriculum.map(c => c.title.toLowerCase()));
    const stale = [...seen.values()]
      .filter(s => s.days.size >= 2 && this.daysSince(s.last, todayKey) > this.REVISIT_DAYS && !curNames.has(s.name.toLowerCase()))
      .sort((a, b) => b.days.size - a.days.size || a.last.localeCompare(b.last));
    const typeName = { sweep: 'sweep', sub: 'submission', control: 'control' };
    for (const s of stale) {
      revisit.push({ kind: 'revisit', title: `Revisit ${s.name}`, detail: typeName[s.type] || '', nav: 'dy-review',
        reason: `Drilled on ${s.days.size} days · last ${ago(this.daysSince(s.last, todayKey))}` });
    }

    // Mix: one defend, two curriculum, one revisit — then fill with curriculum
    const out = [...defend.slice(0, 1), ...curriculum.slice(0, 2), ...revisit.slice(0, 1)];
    for (const c of curriculum.slice(2)) { if (out.length >= limit) break; out.push(c); }
    for (const r of revisit.slice(1)) { if (out.length >= limit) break; out.push(r); }
    return out.slice(0, limit);
  }
};
