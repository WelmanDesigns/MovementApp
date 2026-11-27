// Training Diary — rendering + interaction handlers.
// Screens: dy-home (heatmap + recent entries) and dy-entry (one class).
// App.js delegates data-action "dy-*" clicks to DiaryUI.handleAction, and
// input/change events inside .dy-entry-screen to handleInput/handleChange.
// Edits autosave (debounced); App.render calls DiaryUI.leave() on every
// screen change so the last edit is flushed and empty rows are pruned.

const DiaryUI = {
  HEATMAP_WEEKS: 26,

  _entry: null,      // entry open on dy-entry
  _saveTimer: null,
  _urls: [],         // object URLs for photo thumbnails

  // ── Helpers ──────────────────────────────────────────────────

  _fmtDate(key, withYear) {
    const d = DiaryStore.parseKey(key);
    const opts = { weekday: 'short', day: 'numeric', month: 'short' };
    if (withYear || d.getFullYear() !== new Date().getFullYear()) opts.year = 'numeric';
    return d.toLocaleDateString('en-GB', opts);
  },

  _summary(entry) {
    const d = entry.drills.length, r = entry.rolls.length;
    if (!d && !r) return 'Attended';
    const bits = [];
    if (d) bits.push(d + ' drill' + (d !== 1 ? 's' : ''));
    if (r) bits.push(r + ' roll' + (r !== 1 ? 's' : ''));
    return bits.join(' · ');
  },

  // Datalist id for a typed line: submissions only for subs, etc.
  LINE_LISTS: { sweep: 'dy-sweeps', sub: 'dy-subs', subbed: 'dy-subs', control: 'dy-controls' },

  _typeLabel(list, type) {
    const hit = list.find(([k]) => k === type);
    return hit ? hit[1] : '';
  },

  // ── Home ─────────────────────────────────────────────────────

  renderHome() {
    const today = DiaryStore.todayKey();
    const total = DiaryStore.count();
    const monthCount = DiaryStore.countBetween(today.slice(0, 8) + '01', today);
    const sub = total
      ? `${total} class${total !== 1 ? 'es' : ''} · ${monthCount} this month`
      : 'Tap below after class — it takes seconds';
    const hasToday = !!DiaryStore.get(today);
    const entries = DiaryStore.getAll();

    const list = entries.length ? entries.map(e => {
      const names = e.drills.map(d => d.name).filter(Boolean).join(', ');
      return `
        <button class="dy-entry-card" data-nav="dy-entry" data-date="${e.date}">
          <span class="dy-entry-card-top">
            <span class="dy-entry-card-date">${UI.esc(this._fmtDate(e.date))}</span>
            <span class="dy-entry-card-sum">${this._summary(e)}</span>
          </span>
          ${names ? `<span class="dy-entry-card-names">${UI.esc(names)}</span>` : ''}
        </button>`;
    }).join('') : '';

    return `
      <div class="screen dy-home-screen" role="main" aria-label="Diary">
        <header class="day-header">
          <button class="btn-back btn-back-label" data-action="dy-back"
            aria-label="Back to ${App.SCREEN_LABELS[App.diaryBackTarget().screen]}">
            <span>${App.SCREEN_LABELS[App.diaryBackTarget().screen]}</span>
          </button>
        </header>
        <header class="app-header">
          <h1>Diary</h1>
          <p class="dy-home-sub">${sub}</p>
        </header>

        ${this._heatmap(today)}

        <button class="dy-log-btn" data-nav="dy-entry" data-date="${today}">
          ${hasToday ? Icon.svg('pencil', 18) + ' Edit today' : Icon.svg('plus', 20) + ' Log today'}
        </button>

        <div class="dy-home-actions">
          <button class="dy-secondary-btn" data-action="dy-past-toggle" aria-expanded="false" aria-controls="dy-past">
            ${Icon.svg('calendar', 18)} Log a past class
          </button>
          <button class="dy-secondary-btn" data-nav="dy-review">
            ${Icon.svg('chart', 18)} Review
          </button>
        </div>
        <div class="dy-past" id="dy-past" hidden>
          <label class="dy-past-label" for="dy-past-date">Class date</label>
          <div class="dy-past-row">
            <input type="date" class="dy-input dy-past-input" id="dy-past-date"
              value="${DiaryStore.addDays(today, -1)}" max="${today}">
            <button class="dy-past-go" data-action="dy-past-go">Open</button>
          </div>
          <p class="dy-past-hint">Or tap any day on the calendar above.</p>
        </div>

        ${this.focusCard(4)}

        ${entries.length ? `<h2 class="home-section-title dy-recent-title">Recent</h2>
          <div class="dy-entry-list">${list}</div>` : ''}
      </div>`;
  },

  _heatmap(today) {
    const weeks = DiaryStore.heatmapWeeks(today, this.HEATMAP_WEEKS);
    let prevMonth = null;
    const months = weeks.map(col => {
      const m = DiaryStore.parseKey(col[0]).getMonth();
      const label = m !== prevMonth
        ? DiaryStore.parseKey(col[0]).toLocaleDateString('en-GB', { month: 'short' }) : '';
      prevMonth = m;
      return `<span>${label}</span>`;
    }).join('');

    const cells = weeks.map(col => col.map(key => {
      if (key > today) return '<span class="dy-cell dy-cell-future"></span>';
      const entry = DiaryStore.get(key);
      const lvl = DiaryStore.level(entry);
      const cls = `dy-cell dy-l${lvl}${key === today ? ' dy-cell-today' : ''}`;
      if (!entry) {
        // Empty past days open a draft — nothing is logged until something is added
        const label = `Log a class on ${this._fmtDate(key)}`;
        return `<button class="${cls}" data-nav="dy-entry" data-date="${key}" data-draft="1"
          title="${UI.esc(label)}" aria-label="${UI.esc(label)}"></button>`;
      }
      const label = `${this._fmtDate(key)}: ${this._summary(entry)}`;
      return `<button class="${cls}" data-nav="dy-entry" data-date="${key}"
        title="${UI.esc(label)}" aria-label="${UI.esc(label)}"></button>`;
    }).join('')).join('');

    return `
      <div class="dy-heatmap-wrap">
        <div class="dy-heatmap" style="--weeks:${weeks.length}">
          <div class="dy-hm-days" aria-hidden="true"><span>M</span><span></span><span>W</span><span></span><span>F</span><span></span><span></span></div>
          <div class="dy-hm-main">
            <div class="dy-hm-months" aria-hidden="true">${months}</div>
            <div class="dy-hm-grid">${cells}</div>
          </div>
        </div>
        <div class="dy-hm-legend" aria-hidden="true">
          Less <span class="dy-cell dy-l0"></span><span class="dy-cell dy-l1"></span><span class="dy-cell dy-l2"></span><span class="dy-cell dy-l3"></span> More
        </div>
      </div>`;
  },

  // Newest week sits on the right; scroll there on narrow screens
  afterRenderHome() {
    const wrap = document.querySelector('.dy-heatmap');
    if (wrap) wrap.scrollLeft = wrap.scrollWidth;
  },

  // ── Review ───────────────────────────────────────────────────

  REVIEW_RANGES: [['30', '30 days'], ['90', '3 months'], ['365', 'Year'], ['all', 'All time']],
  REVIEW_TOP: 8,
  _reviewRange: '90',

  // Rank filters: 'belt:blue' = the whole Blue belt, 'rank:blue-s1' = one rank
  _rankFilter(range) {
    const m = /^(belt|rank):(.+)$/.exec(range || '');
    if (!m || typeof BeltStore === 'undefined') return null;
    const period = BeltStore.rankPeriod(m[2], m[1] === 'belt');
    if (!period) return null;
    const rank = BeltData.getRank(m[2]);
    return { ...period, belt: rank.belt, whole: m[1] === 'belt' };
  },

  _rankRows(rf) {
    const pill = (val, label) => {
      const on = val === this._reviewRange;
      return `<button class="dy-range-btn${on ? ' active' : ''}" data-action="dy-review-range"
        data-range="${val}" aria-pressed="${on}">${label}</button>`;
    };
    if (typeof BeltStore === 'undefined' || !BeltStore.hasRankDates()) {
      return `<button class="dy-rank-link" data-nav="bt-ranks">${Icon.svg('belt', 16)} Add your rank dates to filter by belt</button>`;
    }
    const timeline = BeltStore.rankTimeline();
    const belts = [...new Set(timeline.map(p => p.rank.belt))];
    const cap = b => b.charAt(0).toUpperCase() + b.slice(1);
    let html = `<p class="dy-range-label">By rank</p>
      <div class="dy-range" role="group" aria-label="Belt">${belts.map(b => pill('belt:' + b, cap(b))).join('')}</div>`;
    if (rf) {
      const mine = timeline.filter(p => p.rank.belt === rf.belt);
      if (mine.length > 1) {
        html += `<div class="dy-range dy-range-sub" role="group" aria-label="Stripe">
          ${pill('belt:' + rf.belt, 'Whole belt')}
          ${mine.map(p => pill('rank:' + p.rank.id, p.rank.stripe ? 'Stripe ' + p.rank.stripe : 'No stripe')).join('')}
        </div>`;
      }
    }
    return html;
  },

  renderReview() {
    const today = DiaryStore.todayKey();
    const fmt = k => DiaryStore.parseKey(k).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    let rf = this._rankFilter(this._reviewRange);
    if (!rf && /^(belt|rank):/.test(this._reviewRange)) this._reviewRange = '90'; // date was cleared
    const start = rf ? rf.start : DiaryStore.rangeStart(this._reviewRange, today);
    const end = rf && rf.end ? rf.end : today;
    const s = DiaryStore.stats(start, end);
    const since = rf
      ? `${UI.esc(rf.label)} · ${fmt(rf.start)} – ${rf.end ? fmt(rf.end) : 'today'} · ${UI.esc(BeltStore.rankDuration(rf.start, rf.end ? DiaryStore.addDays(rf.end, 1) : null))}`
      : start ? 'Since ' + fmt(start) : 'Every class you have logged';

    const ranges = this.REVIEW_RANGES.map(([val, label]) => {
      const on = val === this._reviewRange;
      return `<button class="dy-range-btn${on ? ' active' : ''}" data-action="dy-review-range"
        data-range="${val}" aria-pressed="${on}">${label}</button>`;
    }).join('');
    const hours = Math.round(s.classMinutes / 6) / 10;
    const rankSummary = rf && s.classes
      ? `<p class="dy-rank-summary"><strong>${s.sessions}</strong> session${s.sessions !== 1 ? 's' : ''} · <strong>${hours}</strong> hour${hours !== 1 ? 's' : ''}</p>`
      : '';

    const tile = (value, label, cls) => `
      <div class="dy-tile"><span class="dy-tile-val${cls ? ' ' + cls : ''}">${value}</span><span class="dy-tile-label">${label}</span></div>`;

    const t = s.classes ? DiaryStore.training(start, end, today) : null;
    const r = s.rolls ? Insights.rolls(start, end, today, t ? t.buckets : []) : null;

    let body;
    if (!s.classes) {
      body = `<p class="dy-review-empty">No classes logged in this period.</p>`;
    } else {
      const record = (s.subsHit || s.subsTapped)
        ? `<span class="dy-win">${s.subsHit}</span><span class="dy-rec-sep">–</span><span class="dy-loss">${s.subsTapped}</span>`
        : '0';
      body = `
        ${rankSummary}
        <div class="dy-tiles">
          ${tile(s.sessions, 'Class' + (s.sessions !== 1 ? 'es' : ''))}
          ${tile(s.rolls, 'Roll' + (s.rolls !== 1 ? 's' : ''))}
          ${tile(record, 'Subs hit – tapped')}
          ${tile(s.drills, 'Drill' + (s.drills !== 1 ? 's' : ''))}
        </div>
        ${this._funTiles(t, tile)}
        ${this._milestoneCard(t)}

        ${this._reviewSection('Training rhythm', this._rhythmSub(t),
          this._rhythmChart(t), '')}

        ${this._reviewSection('Favourite training days', 'Classes by weekday',
          this._weekdayChart(t), '')}

        ${this._timesSection(t)}
        ${this._classTypesSection(t)}

        ${this._reviewSection('Top positions practiced', 'Times drilled',
          this._countBars(s.positions, 'pos', 'drill'),
          'Name your positions to see which ones you practise most.')}

        ${this._reviewSection('Techniques drilled', 'Sweeps · subs · control',
          this._techBars(s.techniques),
          'Add a sweep, submission or control to your drilled positions to see them here.')}

        ${this._rollInsights(r)}
        ${this._rollTrend(r, t)}
        ${this._comboSection(r)}

        ${this._reviewSection('Top submissions hit', 'In rolls',
          this._countBars(s.hits, 'hit', 'time'),
          s.subsHit
            ? 'Name the submission on your “I subbed” lines to rank them here.'
            : 'No submissions logged yet — add “+ I subbed” to a roll and name the technique.',
          this._untaggedNote(s.subsHit, s.hits))}

        ${this._reviewSection('Top submissions tapped to', 'In rolls',
          this._countBars(s.tapped, 'tap', 'time'),
          s.subsTapped
            ? 'Name the submission on your “Got subbed” lines to rank them here.'
            : 'No taps logged in this period.',
          this._untaggedNote(s.subsTapped, s.tapped))}

        ${this._reviewSection('Where subs happen', 'From position · hit–tapped',
          this._fromBars(s.subFrom),
          'Add the position to your sub lines (e.g. Kimura from Side control) to see where you finish and get caught.')}

        ${this._reviewSection('Rolls by partner belt', 'Rolls · hit–tapped',
          this._beltBars(s.byBelt),
          'Pick your partner’s belt on each roll to see this.')}`;
    }

    return `
      <div class="screen dy-review-screen" role="main" aria-label="Diary review">
        <header class="day-header">
          <button class="btn-back" data-nav="dy-home" aria-label="Back to diary">&#x2190;</button>
        </header>
        <header class="app-header">
          <h1>Review</h1>
          <p class="dy-home-sub">${since}</p>
        </header>
        <div class="dy-range" role="group" aria-label="Period">${ranges}</div>
        ${this._rankRows(rf)}
        ${body}
      </div>`;
  },

  // ── Review: roll analytics (Insights.rolls) ──────────────────

  _rollInsights(r) {
    if (!r) return '';
    const fmt = n => (Math.round(n * 10) / 10).toFixed(1);
    // Arrow vs the previous period; `good` says which direction is good
    const delta = (cur, prev, good, unit) => {
      if (prev == null) return '';
      const d = cur - prev;
      if (Math.abs(d) < (unit === '%' ? 1 : 0.05)) return '<span class="dy-delta">=</span>';
      const better = (d > 0) === (good === 'up');
      const shown = unit === '%' ? Math.abs(Math.round(d)) + '%' : fmt(Math.abs(d));
      return `<span class="dy-delta ${better ? 'dy-win' : 'dy-loss'}" title="vs the period before">${d > 0 ? '↑' : '↓'}${shown}</span>`;
    };
    const p = r.prev;
    const stat = (val, label, d) => `
      <div class="dy-rstat"><span class="dy-rstat-val">${val}${d}</span><span class="dy-rstat-label">${label}</span></div>`;
    const findings = r.findings.length
      ? `<ul class="dy-findings">${r.findings.map(f =>
          `<li class="dy-find dy-find-${f.tone}">${UI.esc(f.text)}</li>`).join('')}</ul>`
      : `<p class="dy-review-none">Name your subs and their positions on each roll to unlock insights here.</p>`;
    return `
      <section class="dy-review-card">
        <div class="dy-review-head">
          <h2 class="dy-review-title">Roll insights</h2>
          <span class="dy-review-sub">${r.rolls} roll${r.rolls !== 1 ? 's' : ''}</span>
        </div>
        <div class="dy-rstats">
          ${stat(r.finishPct + '%', 'Rolls with a finish', delta(r.finishPct, p && p.finishPct, 'up', '%'))}
          ${stat(r.cleanPct + '%', 'Rolls without a tap', delta(r.cleanPct, p && p.cleanPct, 'up', '%'))}
          ${stat(fmt(r.perRollHit), 'Subs per roll', delta(r.perRollHit, p && p.perRollHit, 'up'))}
          ${stat(fmt(r.perRollTapped), 'Taps per roll', delta(r.perRollTapped, p && p.perRollTapped, 'down'))}
        </div>
        ${findings}
        ${p ? `<p class="dy-review-note">Arrows compare with the same length of time just before (${p.rolls} rolls).</p>` : ''}
      </section>`;
  },

  // Subs hit (up) vs tapped (down) per week/month — diverging columns
  _rollTrend(r, t) {
    if (!r || !t || r.trend.filter(b => b.rolls).length < 2) return '';
    const max = Math.max(1, ...r.trend.map(b => Math.max(b.hit, b.tapped)));
    const every = Math.ceil(r.trend.length / 6);
    const cols = r.trend.map(b => {
      const lbl = this._bucketLabel(t, b, true);
      const tip = b.rolls
        ? `${lbl}: ${b.hit} hit, ${b.tapped} tapped in ${b.rolls} roll${b.rolls !== 1 ? 's' : ''}`
        : `${lbl}: no rolls`;
      const h = v => v ? Math.max(4, v / max * 100).toFixed(1) : 0;
      return `
        <button class="dy-col dy-div-col${b.partial ? ' dy-col-partial' : ''}" data-action="dy-col"
          data-tip="${UI.esc(tip)}" title="${UI.esc(tip)}" aria-label="${UI.esc(tip)}">
          <span class="dy-div-up"><span class="dy-div-fill dy-tone-hit" style="height:${h(b.hit)}%"></span></span>
          <span class="dy-div-down"><span class="dy-div-fill dy-tone-tap" style="height:${h(b.tapped)}%"></span></span>
        </button>`;
    }).join('');
    const labels = r.trend.map((b, i) => `<span>${i % every === 0 ? UI.esc(this._bucketLabel(t, b)) : ''}</span>`).join('');
    const unit = { week: 'Per week', month: 'Per month', quarter: 'Per quarter' }[t.unit];
    return `
      <section class="dy-review-card">
        <div class="dy-review-head">
          <h2 class="dy-review-title">Subs over time</h2>
          <span class="dy-review-sub">${unit} · hit ↑ tapped ↓</span>
        </div>
        <p class="dy-cols-readout" aria-live="polite">Tap a bar for details</p>
        <div class="dy-cols" style="--n:${r.trend.length}">
          <div class="dy-cols-plot dy-div-plot">${cols}</div>
          <div class="dy-cols-x" aria-hidden="true">${labels}</div>
        </div>
        <div class="dy-legend">
          <span class="dy-legend-item"><span class="dy-legend-dot dy-tone-hit"></span>Subs hit</span>
          <span class="dy-legend-item"><span class="dy-legend-dot dy-tone-tap"></span>Got subbed</span>
        </div>
      </section>`;
  },

  // Technique + position pairs: your finishes and where you get caught
  _comboSection(r) {
    if (!r || (!r.hitCombos.length && !r.tapCombos.length)) return '';
    const TOP = 5;
    const list = (rows, tone, verb) => {
      if (!rows.length) return `<p class="dy-review-none">None named yet.</p>`;
      const max = rows[0].count;
      const more = rows.length - TOP;
      return `<ol class="dy-bars">${rows.slice(0, TOP).map(c => this._barRow(
        c.technique + (c.from ? ' · ' + c.from : ''), c.count, c.count / max * 100, tone,
        `${c.technique}${c.from ? ' from ' + c.from : ''}: ${verb} ${c.count} time${c.count !== 1 ? 's' : ''}`)).join('')}</ol>` +
        (more > 0 ? `<p class="dy-review-more">+ ${more} more</p>` : '');
    };
    return `
      <section class="dy-review-card">
        <div class="dy-review-head">
          <h2 class="dy-review-title">Finishing combos</h2>
          <span class="dy-review-sub">Submission · position</span>
        </div>
        <h3 class="dy-combo-head dy-win">Your finishes</h3>
        ${list(r.hitCombos, 'hit', 'hit')}
        <h3 class="dy-combo-head dy-loss">Where you get caught</h3>
        ${list(r.tapCombos, 'tap', 'caught')}
      </section>`;
  },

  // ── Focus for next class (Insights.focus) ────────────────────

  FOCUS_ICONS: { defend: ['shield', 'danger'], curriculum: ['belt', 'belt'], revisit: ['refresh', 'diary'] },

  focusCard(limit) {
    if (typeof Insights === 'undefined') return '';
    let items;
    try { items = Insights.focus(DiaryStore.todayKey(), limit || 4); } catch (e) { console.error('Focus list failed', e); return ''; }
    if (!items.length) return '';
    const rows = items.map(it => {
      const [icon, tone] = this.FOCUS_ICONS[it.kind];
      const nav = it.nav === 'bt-stage'
        ? `data-nav="bt-stage" data-stage-id="${UI.esc(it.stageId)}"` : `data-nav="${it.nav}"`;
      return `
        <button class="focus-item" ${nav}>
          ${Icon.badge(icon, tone)}
          <span class="focus-text">
            <span class="focus-title">${UI.esc(it.title)}${it.detail ? ` <span class="focus-detail">${UI.esc(it.detail)}</span>` : ''}</span>
            <span class="focus-reason">${UI.esc(it.reason)}</span>
          </span>
          <span class="list-row-trail">${Icon.svg('chevron-right', 16)}</span>
        </button>`;
    }).join('');
    return `
      <section class="focus-card" aria-label="Focus for next class">
        <div class="focus-head">${Icon.svg('target', 18)}<h2>Focus for next class</h2></div>
        <div class="focus-list">${rows}</div>
      </section>`;
  },

  // ── Review charts (attendance patterns) ──────────────────────

  _funTiles(t, tile) {
    if (!t) return '';
    const hours = Math.round(t.minutes / 6) / 10;
    const perWeek = Math.round(t.perWeek * 10) / 10;
    const wk = n => n + ' wk' + (n !== 1 ? 's' : '');
    const third = t.streak.current === null
      ? tile(t.longestBreak + ' d', 'Longest break')
      : tile(wk(t.streak.current), 'Current streak', t.streak.current >= 4 ? 'dy-hot' : '');
    return `
        <div class="dy-tiles">
          ${tile(hours, 'Hours on the mat')}
          ${tile(perWeek, 'Classes / week')}
          ${third}
          ${tile(wk(t.streak.best), 'Best streak')}
        </div>`;
  },

  _milestoneCard(t) {
    if (!t) return '';
    const m = t.milestone;
    const prev = m.reached ? m.reached.count : 0;
    const pct = ((m.total - prev) / (m.next - prev)) * 100;
    const fmt = k => DiaryStore.parseKey(k).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    return `
      <section class="dy-review-card">
        <div class="dy-review-head">
          <h2 class="dy-review-title">Next milestone: ${m.next} classes</h2>
          <span class="dy-review-sub">All time</span>
        </div>
        <div class="dy-ms-track" role="progressbar" aria-valuemin="${prev}" aria-valuemax="${m.next}"
          aria-valuenow="${m.total}" aria-label="${m.total} of ${m.next} classes">
          <div class="dy-ms-fill" style="width:${Math.max(2, pct).toFixed(1)}%"></div>
        </div>
        <p class="dy-ms-text"><strong>${m.total}</strong> classes · <strong>${m.next - m.total}</strong> to go${m.reached
          ? ` · hit ${m.reached.count} on ${fmt(m.reached.date)}` : ''}</p>
      </section>`;
  },

  _bucketLabel(t, b, long) {
    const d = DiaryStore.parseKey(b.start);
    if (t.unit === 'week') return (long ? 'Week of ' : '') +
      d.toLocaleDateString('en-GB', long ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' });
    if (t.unit === 'quarter') {
      const q = 'Q' + (Math.floor(d.getMonth() / 3) + 1);
      return long ? q + ' ' + d.getFullYear() : q + " '" + String(d.getFullYear()).slice(2);
    }
    if (long) return d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
    // Short month labels; January carries the year so long ranges stay readable
    return d.getMonth() === 0
      ? "Jan '" + String(d.getFullYear()).slice(2)
      : d.toLocaleDateString('en-GB', { month: 'short' });
  },

  // Share as a whole percent; a small non-zero share reads "<1%", not "0%"
  _pct(n, total) {
    const p = total ? (n / total) * 100 : 0;
    return n > 0 && p < 0.5 ? '&lt;1%' : Math.round(p) + '%';
  },

  _rhythmSub(t) {
    return t ? `Avg ${Math.round(t.perUnit * 10) / 10} a ${t.unit}` : '';
  },

  // Belt held on a date (from Belt Tracker rank dates), or null
  _beltOn(key, timeline) {
    let belt = null;
    for (const p of timeline) if (p.start <= key) belt = p.rank.belt;
    return belt;
  },

  // Column chart. cols: [{ value, label (axis), tip, tone, faded }]. The peak
  // is labelled; tapping any column shows its tip in the readout line, since
  // phones have no hover.
  _columns(cols, opts) {
    const max = Math.max(1, ...cols.map(c => c.value));
    const peak = cols.reduce((bi, c, i) => (c.value > cols[bi].value ? i : bi), 0);
    const avgLine = opts.avg > 0 ? `
        <div class="dy-cols-avg" style="bottom:${Math.min(100, (opts.avg / max) * 100).toFixed(1)}%" aria-hidden="true">
          <span>avg ${Math.round(opts.avg * 10) / 10}</span>
        </div>` : '';
    const every = Math.ceil(cols.length / (opts.maxLabels || 7));
    const bars = cols.map((c, i) => `
        <button class="dy-col${c.faded ? ' dy-col-partial' : ''}" data-action="dy-col" data-tip="${UI.esc(c.tip)}"
          title="${UI.esc(c.tip)}" aria-label="${UI.esc(c.tip)}">
          <span class="dy-col-fill dy-tone-${c.tone}" style="height:${c.value ? Math.max(3, (c.value / max) * 100).toFixed(1) : 0}%">${
            i === peak && c.value > 0 ? `<span class="dy-col-val">${c.value}</span>` : ''}</span>
        </button>`).join('');
    const labels = cols.map((c, i) => `<span>${i % every === 0 ? UI.esc(c.label) : ''}</span>`).join('');
    return `
      <p class="dy-cols-readout" aria-live="polite">${UI.esc(opts.hint || 'Tap a bar for details')}</p>
      <div class="dy-cols" style="--n:${cols.length}">
        <div class="dy-cols-plot">${avgLine}${bars}</div>
        <div class="dy-cols-x" aria-hidden="true">${labels}</div>
      </div>
      ${opts.legend || ''}`;
  },

  _rhythmChart(t) {
    if (!t || !t.buckets.length) return '';
    const today = DiaryStore.todayKey();
    const timeline = (typeof BeltStore !== 'undefined' && BeltStore.hasRankDates()) ? BeltStore.rankTimeline() : [];
    const seen = [];
    const cols = t.buckets.map(b => {
      const belt = timeline.length ? this._beltOn(b.end < today ? b.end : today, timeline) : null;
      if (belt && !seen.includes(belt)) seen.push(belt);
      const n = b.sessions;
      const tip = `${this._bucketLabel(t, b, true)}: ${n} class${n !== 1 ? 'es' : ''}` +
        (b.end >= today ? ' so far' : '') +
        (belt ? ` · ${this._typeLabel(DiaryStore.BELTS, belt)} belt` : '');
      return { value: n, label: this._bucketLabel(t, b), tip, tone: belt ? 'belt-' + belt : 'pos', faded: b.partial };
    });
    const legend = seen.length > 1
      ? `<div class="dy-legend">${seen.map(b => `<span class="dy-legend-item"><span class="dy-legend-dot dy-tone-belt-${b}"></span>${this._typeLabel(DiaryStore.BELTS, b)} belt</span>`).join('')}</div>`
      : seen.length === 1 ? `<p class="dy-review-note">Coloured by your belt at the time.</p>` : '';
    return this._columns(cols, { avg: t.perUnit, legend, maxLabels: 6 });
  },

  _weekdayChart(t) {
    if (!t) return '';
    const names = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    const top = t.weekdays.indexOf(Math.max(...t.weekdays));
    const total = t.weekdays.reduce((a, b) => a + b, 0) || 1;
    const cols = t.weekdays.map((n, i) => ({
      value: n, label: names[i].slice(0, 3), tone: 'pos',
      tip: `${names[i]}: ${n} class${n !== 1 ? 'es' : ''} (${this._pct(n, total)})`
    }));
    return this._columns(cols, { hint: `Your go-to day: ${names[top]}` });
  },

  _timesSection(t) {
    if (!t) return '';
    const rows = [['early', 'Early bird', 'before 7am'], ['morning', 'Morning', '7am–noon'],
      ['afternoon', 'Afternoon', 'noon–5pm'], ['evening', 'Evening', 'after 5pm']];
    const total = rows.reduce((a, [k]) => a + t.times[k], 0);
    if (!total) return '';
    const max = Math.max(...rows.map(([k]) => t.times[k]));
    const persona = {
      early: 'You’re an early bird.', morning: 'You’re a morning roller.',
      afternoon: 'You’re an afternoon grappler.', evening: 'You’re an after-work grappler.'
    }[rows.find(([k]) => t.times[k] === max)[0]];
    const bars = `<ol class="dy-bars">${rows.filter(([k]) => t.times[k]).map(([k, label, range]) => {
      const n = t.times[k];
      return this._barRow(`${label} · ${range}`, `${n} <span class="dy-bar-detail">· ${this._pct(n, total)}</span>`,
        (n / max) * 100, 'pos', `${label} (${range}): ${n} class${n !== 1 ? 'es' : ''}`);
    }).join('')}</ol>`;
    return this._reviewSection('Time of day', 'Gym check-ins', bars, '', persona);
  },

  _classTypesSection(t) {
    if (!t || !t.classTypes.length) return '';
    const k = t.kit, total = k.gi + k.nogi + k.other;
    const pct = n => this._pct(n, total).replace("%", "");
    const segs = [['gi', 'Gi', k.gi], ['nogi', 'No-Gi', k.nogi], ['other', 'Not specified', k.other]].filter(x => x[2]);
    const split = (k.gi || k.nogi) ? `
      <div class="dy-split" role="img" aria-label="${segs.map(([, l, n]) => `${l} ${pct(n)}%`).join(', ')}">
        ${segs.map(([id, l, n]) => `<span class="dy-split-seg dy-kit-${id}" style="flex:${n}" title="${l}: ${n} (${pct(n)}%)"></span>`).join('')}
      </div>
      <div class="dy-legend dy-legend-split">${segs.map(([id, l, n]) =>
        `<span class="dy-legend-item"><span class="dy-legend-dot dy-kit-${id}"></span>${l} <strong>${pct(n)}%</strong></span>`).join('')}</div>` : '';
    return this._reviewSection('Class types', 'From gym attendance',
      split + this._countBars(t.classTypes, 'pos', 'class'), '');
  },

  _reviewSection(title, sub, bars, emptyText, note) {
    return `
      <section class="dy-review-card">
        <div class="dy-review-head">
          <h2 class="dy-review-title">${title}</h2>
          <span class="dy-review-sub">${sub}</span>
        </div>
        ${bars || `<p class="dy-review-none">${emptyText}</p>`}
        ${note ? `<p class="dy-review-note">${note}</p>` : ''}
      </section>`;
  },

  _barRow(name, valueText, widthPct, tone, tip) {
    return `
      <li class="dy-bar" title="${UI.esc(tip)}">
        <div class="dy-bar-head">
          <span class="dy-bar-name">${UI.esc(name)}</span>
          <span class="dy-bar-val">${valueText}</span>
        </div>
        <div class="dy-bar-track"><div class="dy-bar-fill dy-tone-${tone}" style="width:${Math.max(2, widthPct).toFixed(1)}%"></div></div>
      </li>`;
  },

  // Ranked list, bar length relative to the top item
  _countBars(rows, tone, unit) {
    if (!rows.length) return '';
    const top = rows.slice(0, this.REVIEW_TOP);
    const max = top[0].count;
    const more = rows.length - top.length;
    return `<ol class="dy-bars">${top.map(r => this._barRow(r.name, r.count, (r.count / max) * 100, tone,
      `${r.name}: ${r.count} ${unit}${r.count !== 1 ? 's' : ''}`)).join('')}</ol>` +
      (more > 0 ? `<p class="dy-review-more">+ ${more} more</p>` : '');
  },

  // Ranked drilled techniques, coloured by type
  _techBars(rows) {
    if (!rows.length) return '';
    const top = rows.slice(0, this.REVIEW_TOP);
    const max = top[0].count;
    const more = rows.length - top.length;
    return `<ol class="dy-bars">${top.map(r => {
      const type = this._typeLabel(DiaryStore.DRILL_TYPES, r.type);
      return this._barRow(r.name, `${r.count} <span class="dy-bar-detail">· ${type}</span>`,
        (r.count / max) * 100, r.type, `${r.name} (${type}): drilled ${r.count} time${r.count !== 1 ? 's' : ''}`);
    }).join('')}</ol>` + (more > 0 ? `<p class="dy-review-more">+ ${more} more</p>` : '');
  },

  // Positions subs came from: one bar split green (you hit) / red (you got caught)
  _fromBars(rows) {
    if (!rows.length) return '';
    const top = rows.slice(0, this.REVIEW_TOP);
    const max = Math.max(...top.map(r => r.hit + r.tapped));
    const more = rows.length - top.length;
    return `<ol class="dy-bars">${top.map(r => {
      const tip = `${r.name}: ${r.hit} sub${r.hit !== 1 ? 's' : ''} hit, ${r.tapped} tapped`;
      return `
      <li class="dy-bar" title="${UI.esc(tip)}">
        <div class="dy-bar-head">
          <span class="dy-bar-name">${UI.esc(r.name)}</span>
          <span class="dy-bar-val"><span class="dy-win">${r.hit}</span>–<span class="dy-loss">${r.tapped}</span></span>
        </div>
        <div class="dy-bar-track dy-bar-split">
          ${r.hit ? `<div class="dy-bar-fill dy-tone-hit" style="width:${(r.hit / max * 100).toFixed(1)}%"></div>` : ''}
          ${r.tapped ? `<div class="dy-bar-fill dy-tone-tap" style="width:${(r.tapped / max * 100).toFixed(1)}%"></div>` : ''}
        </div>
      </li>`;
    }).join('')}</ol>` + (more > 0 ? `<p class="dy-review-more">+ ${more} more</p>` : '');
  },

  // Rolls per partner belt (white → black), with subs hit–tapped against each
  _beltBars(rows) {
    if (!rows.some(r => r.belt)) return '';
    const max = Math.max(...rows.map(r => r.rolls));
    return `<ol class="dy-bars">${rows.map(r => {
      const name = r.belt ? this._typeLabel(DiaryStore.BELTS, r.belt) : 'Belt not set';
      const rec = `<span class="dy-win">${r.hit}</span>–<span class="dy-loss">${r.tapped}</span>`;
      return this._barRow(name, `${r.rolls} <span class="dy-bar-detail">· </span>${rec}`,
        (r.rolls / max) * 100, 'belt-' + (r.belt || 'none'),
        `${name}: ${r.rolls} roll${r.rolls !== 1 ? 's' : ''}, ${r.hit} subs hit, ${r.tapped} tapped`);
    }).join('')}</ol>`;
  },

  _untaggedNote(total, rows) {
    const tagged = rows.reduce((a, r) => a + r.count, 0);
    const missing = total - tagged;
    return rows.length && missing > 0 ? `${missing} more with no technique noted.` : '';
  },

  // ── Entry screen ─────────────────────────────────────────────

  // draft: the day isn't logged yet — nothing is saved until something is added
  // (or "Mark as attended" is tapped)
  renderEntry(entry, draft) {
    this._entry = entry;
    this._draft = !!draft;
    this._wasDraft = !!draft;
    const today = DiaryStore.todayKey();
    const isToday = entry.date === today;
    const names = DiaryStore.suggestions(Object.values(GameplanStore._libraryCache || {}));
    const opts = list => list.map(n => `<option value="${UI.esc(n)}"></option>`).join('');

    return `
      <div class="screen dy-entry-screen" role="main" aria-label="Diary entry">
        <header class="day-header dy-entry-top">
          <button class="btn-back" data-nav="dy-home" aria-label="Back to diary">&#x2190;</button>
          <span class="dy-saved" aria-live="polite"></span>
        </header>

        <div class="dy-date-row">
          <button class="dy-date-btn" data-action="dy-pick-date" aria-label="Change date">
            <span class="dy-date-main">${UI.esc(this._fmtDate(entry.date))}</span>
            <span class="dy-date-hint">${isToday ? 'Today' : 'Change'} ${Icon.svg('chevron-down', 14)}</span>
          </button>
          <input type="date" class="dy-date-input" data-field="date" value="${entry.date}" max="${today}" tabindex="-1" aria-hidden="true">
        </div>

        ${draft ? `<div class="dy-draft" role="status">
          <p>Not logged. Add drills or rolls below, or just mark the day.</p>
          <button class="dy-draft-btn" data-action="dy-mark-attended">${Icon.svg('check', 16)} Mark as attended</button>
        </div>` : ''}

        <datalist id="dy-positions">${opts(names.positions)}</datalist>
        <datalist id="dy-subs">${opts(names.subs)}</datalist>
        <datalist id="dy-sweeps">${opts(names.sweeps)}</datalist>
        <datalist id="dy-controls">${opts(names.controls)}</datalist>

        <section class="dy-section">
          <h2 class="home-section-title">Drills</h2>
          <div class="dy-rows" id="dy-drills">${entry.drills.map(d => this._drillRow(d)).join('')}</div>
          <button class="dy-add-btn" data-action="dy-add-drill">+ Position</button>
        </section>

        <section class="dy-section">
          <h2 class="home-section-title">Rolls</h2>
          <div class="dy-rows" id="dy-rolls">${entry.rolls.map(r => this._rollRow(r)).join('')}</div>
          <button class="dy-add-btn" data-action="dy-add-roll">+ Roll</button>
        </section>

        <button class="dy-delete-btn" data-action="dy-delete-entry"${draft ? ' hidden' : ''}>Delete entry</button>
      </div>`;
  },

  // Draft → real entry: drop the banner and show Delete
  _endDraft() {
    this._draft = false;
    const banner = document.querySelector('.dy-draft');
    if (banner) banner.remove();
    const del = document.querySelector('.dy-delete-btn');
    if (del) del.hidden = false;
  },

  _drillRow(d) {
    const camera = DiaryStore.photosEnabled() ? `
      <label class="dy-icon-btn" aria-label="${d.photoId ? 'Replace photo' : 'Add photo'}" title="Photo">
        ${Icon.svg('camera', 20)}<input type="file" accept="image/*" data-field="photo" hidden>
      </label>` : '';
    const photo = d.photoId ? `
      <div class="dy-photo">
        <img data-photo-id="${d.photoId}" alt="Photo for ${UI.esc(d.name || 'drill')}">
        <button class="dy-photo-remove" data-action="dy-remove-photo" aria-label="Remove photo">${Icon.svg('x', 14)}</button>
      </div>` : '';
    const adds = DiaryStore.DRILL_TYPES.map(([k, label]) =>
      `<button class="dy-mini-add dy-type-${k}" data-action="dy-add-line" data-type="${k}">+ ${label}</button>`).join('');
    return `
      <div class="dy-row" data-drill-id="${d.id}">
        <div class="dy-row-top">
          <input class="dy-input dy-input-strong" data-field="name" list="dy-positions" placeholder="Main position"
            value="${UI.esc(d.name)}" autocomplete="off" enterkeyhint="next" aria-label="Main position">
          ${camera}
          <button class="dy-icon-btn" data-action="dy-remove-row" aria-label="Remove position">${Icon.svg('x', 18)}</button>
        </div>
        <div class="dy-lines">${(d.techniques || []).map(t => this._lineRow(t, 'techniques')).join('')}</div>
        <div class="dy-mini-adds" role="group" aria-label="Add a technique from this position">${adds}</div>
        <textarea class="dy-input dy-text" data-field="desc" rows="2" placeholder="Key details (optional)">${UI.esc(d.desc)}</textarea>
        ${photo}
      </div>`;
  },

  _rollRow(r) {
    const belts = DiaryStore.BELTS.map(([k, label]) => {
      const on = r.belt === k;
      return `<button class="dy-belt dy-belt-${k}${on ? ' active' : ''}" data-action="dy-belt" data-belt="${k}"
        aria-pressed="${on}"><span class="dy-belt-dot" aria-hidden="true"></span>${label}</button>`;
    }).join('');
    const adds = DiaryStore.SUB_TYPES.map(([k, label]) =>
      `<button class="dy-mini-add dy-type-${k}" data-action="dy-add-line" data-type="${k}">+ ${label}</button>`).join('') +
      `<button class="dy-mini-add dy-no-sub${r.noSub ? ' active' : ''}" data-action="dy-no-sub"
        aria-pressed="${!!r.noSub}">No sub</button>`;
    return `
      <div class="dy-row" data-roll-id="${r.id}">
        <div class="dy-row-head">
          <span class="dy-row-label">Partner belt</span>
          <button class="dy-icon-btn" data-action="dy-remove-row" aria-label="Remove roll">${Icon.svg('x', 18)}</button>
        </div>
        <div class="dy-belts" role="group" aria-label="Partner belt">${belts}</div>
        <input class="dy-input" data-field="partner" placeholder="Name (optional)"
          value="${UI.esc(r.partner)}" autocomplete="off" enterkeyhint="next" aria-label="Partner name (optional)">
        <div class="dy-lines">${(r.subs || []).map(s => this._lineRow(s, 'subs')).join('')}</div>
        <div class="dy-mini-adds" role="group" aria-label="Add a submission">${adds}</div>
        <textarea class="dy-input dy-text" data-field="notes" rows="2" placeholder="What went right / wrong (optional)">${UI.esc(r.notes)}</textarea>
      </div>`;
  },

  // One typed line inside a row: a drill technique (list 'techniques', text in
  // .name) or a roll submission (list 'subs', text in .technique). The tag
  // cycles the type on tap.
  _lineRow(item, list) {
    const isTech = list === 'techniques';
    const types = isTech ? DiaryStore.DRILL_TYPES : DiaryStore.SUB_TYPES;
    const field = isTech ? 'name' : 'technique';
    const label = this._typeLabel(types, item.type);
    // Roll subs also record the position the sub came from
    const from = isTech ? '' : `
        <div class="dy-line-from">
          <span class="dy-from-label" aria-hidden="true">from</span>
          <input class="dy-input" data-field="from" list="dy-positions" autocomplete="off" enterkeyhint="done"
            placeholder="Position (e.g. Back control)" value="${UI.esc(item.from)}" aria-label="${label}: from position">
        </div>`;
    return `
      <div class="dy-line" data-line-id="${item.id}" data-list="${list}">
        <div class="dy-line-main">
          <button class="dy-tag dy-type-${item.type}" data-action="dy-cycle-type"
            aria-label="${label} — tap to change type">${label}</button>
          <input class="dy-input" data-field="${field}" list="${this.LINE_LISTS[item.type] || 'dy-subs'}" autocomplete="off"
            enterkeyhint="${isTech ? 'done' : 'next'}"
            placeholder="${this._linePlaceholder(item.type)}" value="${UI.esc(item[field])}" aria-label="${label}: technique">
          <button class="dy-icon-btn dy-line-x" data-action="dy-remove-line" aria-label="Remove ${label}">${Icon.svg('x', 16)}</button>
        </div>${from}
      </div>`;
  },

  _linePlaceholder(type) {
    return {
      sweep: 'Which sweep?', sub: 'Which submission?', control: 'Pin / control detail',
      subbed: 'Caught with what?'
    }[type] || 'Technique';
  },

  _setNoSub(r, on) {
    r.item.noSub = on;
    const btn = r.row.querySelector('.dy-no-sub');
    if (btn) {
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', on);
    }
  },

  // Find the line item (drill technique / roll sub) an element belongs to
  _lineFor(el, r) {
    const line = el.closest('.dy-line');
    if (!line || !r || !r.item) return null;
    const list = r.item[line.dataset.list] || [];
    return { line, list: line.dataset.list, item: list.find(x => x.id === line.dataset.lineId) };
  },

  // Load photo blobs into thumbnails after the entry screen is in the DOM
  afterRenderEntry() {
    document.querySelectorAll('.dy-entry-screen img[data-photo-id]').forEach(img => this._loadPhoto(img));
  },

  _loadPhoto(img) {
    DiaryStore.getPhoto(img.dataset.photoId).then(blob => {
      if (!blob || !img.isConnected) return;
      const url = URL.createObjectURL(blob);
      this._urls.push(url);
      img.src = url;
    }).catch(err => console.error('Photo load failed', err));
  },

  // ── Saving ───────────────────────────────────────────────────

  _scheduleSave() {
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => this.flush(true), 400);
  },

  // True when a drill or roll row holds anything worth keeping
  _keepDrill(d) {
    return (d.name || '').trim() || (d.desc || '').trim() || d.photoId ||
      (d.techniques || []).some(t => (t.name || '').trim());
  },
  _keepRoll(r) {
    return r.belt || (r.partner || '').trim() || (r.subs && r.subs.length) || r.noSub || (r.notes || '').trim();
  },
  _hasContent(e) {
    return e.drills.some(d => this._keepDrill(d)) || e.rolls.some(r => this._keepRoll(r));
  },

  flush(showHint) {
    clearTimeout(this._saveTimer);
    this._saveTimer = null;
    if (!this._entry) return Promise.resolve();
    // A draft (opened from an empty heatmap day) is only saved once it has content
    if (this._draft) {
      if (!this._hasContent(this._entry)) return Promise.resolve();
      this._endDraft();
    }
    return DiaryStore.save(this._entry).then(() => {
      if (showHint) this._flashSaved();
    }).catch(err => console.error('Diary save failed', err));
  },

  _flashSaved() {
    const el = document.querySelector('.dy-saved');
    if (!el) return;
    el.textContent = 'Saved ✓';
    el.classList.add('show');
    clearTimeout(this._hintTimer);
    this._hintTimer = setTimeout(() => el.classList.remove('show'), 1200);
  },

  // Called by App.render on every navigation
  leave() {
    if (this._entry && DiaryStore.get(this._entry.date) === this._entry) {
      const e = this._entry;
      // Unnamed drill techniques say nothing; a sub with no technique still counts
      e.drills.forEach(d => { d.techniques = (d.techniques || []).filter(t => (t.name || '').trim()); });
      e.drills = e.drills.filter(d => this._keepDrill(d));
      e.rolls = e.rolls.filter(r => this._keepRoll(r));
      if (this._wasDraft && !e.drills.length && !e.rolls.length) {
        clearTimeout(this._saveTimer);
        DiaryStore.delete(e.date);
      } else {
        this.flush(false);
      }
    }
    // An unsaved draft is simply dropped
    clearTimeout(this._saveTimer);
    this._draft = false;
    this._wasDraft = false;
    this._entry = null;
    this._urls.forEach(u => URL.revokeObjectURL(u));
    this._urls = [];
  },

  // ── Events ───────────────────────────────────────────────────

  _rowFor(el) {
    const row = el.closest('.dy-row');
    if (!row || !this._entry) return null;
    if (row.dataset.drillId) {
      return { row, kind: 'drills', item: this._entry.drills.find(d => d.id === row.dataset.drillId) };
    }
    return { row, kind: 'rolls', item: this._entry.rolls.find(r => r.id === row.dataset.rollId) };
  },

  handleAction(action, el) {
    const entry = this._entry;

    if (action === 'dy-add-drill' || action === 'dy-add-roll') {
      if (!entry) return;
      const isDrill = action === 'dy-add-drill';
      const item = isDrill
        ? { id: DiaryStore.newId(), name: '', desc: '', techniques: [] }
        : { id: DiaryStore.newId(), belt: null, partner: '', subs: [], noSub: false, notes: '' };
      (isDrill ? entry.drills : entry.rolls).push(item);
      const list = document.getElementById(isDrill ? 'dy-drills' : 'dy-rolls');
      list.insertAdjacentHTML('beforeend', isDrill ? this._drillRow(item) : this._rollRow(item));
      // Drills: straight into the position name. Rolls: belt first, so no keyboard.
      if (isDrill) {
        const input = list.lastElementChild.querySelector('input');
        if (input) input.focus();
      } else {
        list.lastElementChild.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
      this._scheduleSave();
      return;
    }

    if (action === 'dy-add-line') {
      const r = this._rowFor(el);
      if (!r || !r.item) return;
      const listKey = r.kind === 'drills' ? 'techniques' : 'subs';
      const line = { id: DiaryStore.newId(), type: el.dataset.type };
      if (listKey === 'techniques') line.name = '';
      else { line.technique = ''; line.from = ''; }
      (r.item[listKey] = r.item[listKey] || []).push(line);
      if (listKey === 'subs' && r.item.noSub) this._setNoSub(r, false);
      const box = r.row.querySelector('.dy-lines');
      box.insertAdjacentHTML('beforeend', this._lineRow(line, listKey));
      box.lastElementChild.querySelector('input').focus();
      this._scheduleSave();
      return;
    }

    if (action === 'dy-remove-line') {
      const r = this._rowFor(el);
      const l = this._lineFor(el, r);
      if (!l || !l.item) return;
      r.item[l.list] = r.item[l.list].filter(x => x !== l.item);
      l.line.remove();
      this._scheduleSave();
      return;
    }

    if (action === 'dy-cycle-type') {
      const r = this._rowFor(el);
      const l = this._lineFor(el, r);
      if (!l || !l.item) return;
      const types = l.list === 'techniques' ? DiaryStore.DRILL_TYPES : DiaryStore.SUB_TYPES;
      const i = types.findIndex(([k]) => k === l.item.type);
      l.item.type = types[(i + 1) % types.length][0];
      const focused = document.activeElement === el;
      l.line.outerHTML = this._lineRow(l.item, l.list);
      if (focused) {
        const tag = r.row.querySelector(`[data-line-id="${l.item.id}"] .dy-tag`);
        if (tag) tag.focus();
      }
      this._scheduleSave();
      return;
    }

    if (action === 'dy-no-sub') {
      const r = this._rowFor(el);
      if (!r || !r.item) return;
      const turnOn = !r.item.noSub;
      if (turnOn && r.item.subs.length) {
        const named = r.item.subs.filter(s => (s.technique || '').trim()).length;
        if (named && !confirm(`Mark as no sub? This clears the ${r.item.subs.length} submission line${r.item.subs.length !== 1 ? 's' : ''} on this roll.`)) return;
        r.item.subs = [];
        r.row.querySelector('.dy-lines').innerHTML = '';
      }
      this._setNoSub(r, turnOn);
      this._scheduleSave();
      return;
    }

    if (action === 'dy-belt') {
      const r = this._rowFor(el);
      if (!r || !r.item) return;
      const val = el.dataset.belt;
      r.item.belt = r.item.belt === val ? null : val; // tap again to clear
      r.row.querySelectorAll('.dy-belt').forEach(b => {
        const on = b.dataset.belt === r.item.belt;
        b.classList.toggle('active', on);
        b.setAttribute('aria-pressed', on);
      });
      this._scheduleSave();
      return;
    }

    if (action === 'dy-remove-row') {
      const r = this._rowFor(el);
      if (!r || !r.item) return;
      entry[r.kind] = entry[r.kind].filter(x => x !== r.item);
      if (r.item.photoId) DiaryStore.deletePhoto(r.item.photoId);
      r.row.remove();
      this._scheduleSave();
      return;
    }

    if (action === 'dy-remove-photo') {
      const r = this._rowFor(el);
      if (!r || !r.item || !r.item.photoId) return;
      DiaryStore.deletePhoto(r.item.photoId);
      delete r.item.photoId;
      r.row.outerHTML = this._drillRow(r.item);
      this._scheduleSave();
      return;
    }

    if (action === 'dy-mark-attended') {
      if (!entry) return;
      this._endDraft();
      this._wasDraft = false; // an empty day is now a deliberate "attended"
      this.flush(true);
      return;
    }

    if (action === 'dy-back') {
      const target = App.diaryBackTarget();
      App.render(target.screen, target.params);
      return;
    }

    if (action === 'dy-past-toggle') {
      const panel = document.getElementById('dy-past');
      if (!panel) return;
      panel.hidden = !panel.hidden;
      el.setAttribute('aria-expanded', String(!panel.hidden));
      if (!panel.hidden) document.getElementById('dy-past-date').focus();
      return;
    }

    if (action === 'dy-past-go') {
      const input = document.getElementById('dy-past-date');
      const date = input && input.value;
      if (!date) { if (input) input.focus(); return; }
      if (date > DiaryStore.todayKey()) { alert('That date is in the future.'); return; }
      App.render('dy-entry', { date });
      return;
    }

    if (action === 'dy-col') {
      const card = el.closest('.dy-review-card');
      const out = card && card.querySelector('.dy-cols-readout');
      if (out) out.textContent = el.dataset.tip;
      if (card) card.querySelectorAll('.dy-col.active').forEach(c => c.classList.remove('active'));
      el.classList.add('active');
      return;
    }

    if (action === 'dy-review-range') {
      this._reviewRange = el.dataset.range;
      App.render('dy-review');
      return;
    }

    if (action === 'dy-pick-date') {
      const input = document.querySelector('.dy-date-input');
      if (!input) return;
      try {
        input.showPicker();
      } catch (err) {
        // Older browsers: reveal the native input instead
        input.classList.add('dy-date-input-visible');
        input.focus();
      }
      return;
    }

    if (action === 'dy-delete-entry') {
      if (!entry) return;
      if (!confirm('Delete the entry for ' + this._fmtDate(entry.date, true) + '?')) return;
      const date = entry.date;
      this._entry = null;
      DiaryStore.delete(date).then(() => App.render('dy-home'));
    }
  },

  handleInput(e) {
    const field = e.target.dataset.field;
    if (!field || field === 'photo' || field === 'date') return;
    const r = this._rowFor(e.target);
    if (!r || !r.item) return;
    const v = e.target.value;
    const l = this._lineFor(e.target, r);
    if (l) {
      if (l.item) l.item[field] = v;
    } else {
      r.item[field] = v;
    }
    this._scheduleSave();
  },

  handleChange(e) {
    const field = e.target.dataset.field;
    if (field === 'photo') this._onPhoto(e.target);
    else if (field === 'date') this._onDate(e.target.value);
  },

  _onPhoto(input) {
    const file = input.files && input.files[0];
    const r = this._rowFor(input);
    if (!file || !r || !r.item) return;
    const item = r.item;
    const entry = this._entry;
    this._resize(file).then(blob => DiaryStore.savePhoto(blob)).then(id => {
      if (item.photoId) DiaryStore.deletePhoto(item.photoId);
      item.photoId = id;
      if (this._entry !== entry) { DiaryStore.save(entry); return; } // user navigated away
      const row = document.querySelector(`[data-drill-id="${item.id}"]`);
      if (row) {
        row.outerHTML = this._drillRow(item);
        const img = document.querySelector(`[data-drill-id="${item.id}"] img[data-photo-id]`);
        if (img) this._loadPhoto(img);
      }
      this.flush(true);
    }).catch(err => {
      console.error('Photo failed', err);
      alert('Could not add that photo.');
    });
  },

  // Longest side 1280px, JPEG 0.8 — keeps phone photos to a few hundred KB
  _resize(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const max = 1280;
        const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.naturalWidth * scale);
        canvas.height = Math.round(img.naturalHeight * scale);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        canvas.toBlob(b => (b ? resolve(b) : reject(new Error('Encode failed'))), 'image/jpeg', 0.8);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Unreadable image')); };
      img.src = url;
    });
  },

  // Move the open entry to another date (merging if that day already has one)
  _onDate(newDate) {
    const entry = this._entry;
    if (!entry || !newDate || newDate === entry.date) return;
    if (newDate > DiaryStore.todayKey()) {
      alert('That date is in the future.');
      App.render('dy-entry', { date: entry.date });
      return;
    }
    if (this._draft) {
      App.render('dy-entry', { date: newDate, draft: true });
      return;
    }
    const existing = DiaryStore.get(newDate);
    clearTimeout(this._saveTimer);
    let target;
    if (existing) {
      if (!confirm('There is already an entry on ' + this._fmtDate(newDate, true) + '. Merge this one into it?')) {
        App.render('dy-entry', { date: entry.date });
        return;
      }
      existing.drills = existing.drills.concat(entry.drills);
      existing.rolls = existing.rolls.concat(entry.rolls);
      target = existing;
    } else {
      target = Object.assign({}, entry, { date: newDate });
    }
    this._entry = null;
    DiaryStore.move(entry.date, target)
      .then(() => App.render('dy-entry', { date: newDate }));
  }
};
