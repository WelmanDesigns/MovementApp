// Insights tests — plain Node, no framework (same style as belt-tests.js). Run:
//   node tests/insights-tests.js
//
// Loads the Belt Tracker, DiaryStore (localStorage fallback) and Insights into
// one vm context, then checks diary → curriculum matching, readiness, roll
// analytics and the focus list.

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const JS_DIR = path.join(__dirname, '..', 'src', 'js');

let passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) { passed++; console.log('  ✓ ' + name); }
  else { failed++; console.log('  ✗ ' + name + (detail ? ' — ' + detail : '')); }
}
function section(name) { console.log('\n' + name); }

function makeContext(backing) {
  backing = backing || {};
  const ctx = vm.createContext({
    console,
    localStorage: {
      getItem: k => (k in backing ? backing[k] : null),
      setItem: (k, v) => { backing[k] = String(v); },
      removeItem: k => { delete backing[k]; }
    }
  });
  for (const f of ['belt-seed-generated.js', 'belt-data.js', 'belt-store.js', 'diary-store.js', 'insights.js']) {
    vm.runInContext(fs.readFileSync(path.join(JS_DIR, f), 'utf8'), ctx, { filename: f });
  }
  vm.runInContext('BeltStore.load();', ctx);
  return ctx;
}
const run = (ctx, code) => vm.runInContext(code, ctx);

let uid = 0;
const id = () => 'x' + (++uid);
const drill = (name, techs) => ({ id: id(), name, desc: '',
  techniques: (techs || []).map(([type, n]) => ({ id: id(), type, name: n })) });
const roll = (belt, subs) => ({ id: id(), belt, partner: '', noSub: !subs.length, notes: '',
  subs: subs.map(([type, technique, from]) => ({ id: id(), type, technique, from: from || '' })) });

async function seed(ctx, entries) {
  await run(ctx, 'DiaryStore.init()');
  for (const e of entries) {
    await run(ctx, `DiaryStore.save(${JSON.stringify({ date: e.date, drills: e.drills || [], rolls: e.rolls || [] })})`);
  }
}

// Practice record for a named move in a group of a stage
function practiceFor(ctx, stageId, groupId, name) {
  return run(ctx, `(() => {
    const m = Insights.stageMoves(${JSON.stringify(stageId)})
      .find(m => m.groupId === ${JSON.stringify(groupId)} && m.name === ${JSON.stringify(name)});
    if (!m) return 'missing';
    const p = Insights.practice(${JSON.stringify(stageId)}).get(m.id);
    return JSON.parse(JSON.stringify(p));
  })()`);
}

(async () => {
  // ══ 1. Normalisation ════════════════════════════════════════
  section('Word normalisation');
  {
    const ctx = makeContext();
    const tok = s => run(ctx, `Insights.tokens(${JSON.stringify(s)}).join(' ')`);
    check('closed guard → full guard', tok('Closed guard') === 'full guard', tok('Closed guard'));
    check('knee on belly → knee ride', tok('Knee on belly') === 'knee ride', tok('Knee on belly'));
    check('arm lock / armlock / arm bar → armbar',
      tok('arm lock') === 'armbar' && tok('Armlock') === 'armbar' && tok('arm bar') === 'armbar');
    check('plurals and stop words drop', tok('Escapes from the Mount') === 'escape mount', tok('Escapes from the Mount'));
    check('& and hyphens', tok('Bow & Arrow') === 'bow arrow' && tok('Bow-and-Arrow') === 'bow arrow');
    check('spelling variants merge', tok('Bucecha') === tok('Buchecha') && tok('Toreado') === tok('Toreando'));
  }

  // ══ 2. Matching ═════════════════════════════════════════════
  section('Diary → curriculum matching');
  {
    const ctx = makeContext();
    await seed(ctx, [
      { date: '2026-10-01', drills: [drill('Closed guard', [['sub', 'Kimura'], ['sweep', 'Scissor sweep']])] },
      { date: '2026-10-08', drills: [drill('Closed guard', [['sub', 'Kimura']])] },
      { date: '2026-10-09', drills: [drill('Mount', [['sub', 'Armbar']])] },
      { date: '2026-10-10', drills: [drill('Knee on belly', [['sub', 'Arm bar']])] },
      { date: '2026-10-11', drills: [drill('Side control', [['sub', 'Kimura']])] },
      { date: '2026-10-12', rolls: [roll('blue', [['sub', 'Kimura', 'Closed guard'], ['subbed', 'Triangle', 'Closed guard']])] },
      { date: '2026-10-13', drills: [drill('Single leg takedown')] },
      { date: '2026-10-14', drills: [drill('Half guard', [['control', 'Top']])] },
      { date: '2026-10-15', drills: [drill('Closed guard', [['sub', 'Armlock']])] }
    ]);
    const kim = practiceFor(ctx, 'white-s1', 'submissions--full-guard', 'Kimura');
    check('Kimura (Full Guard) drilled on 2 days from closed guard', kim.days.length === 2, JSON.stringify(kim));
    check('…not counting the side-control kimura', !kim.days.includes('2026-10-11'));
    check('…and a roll finish from closed guard counts as a hit', kim.hits === 1 && kim.hitDays[0] === '2026-10-12');
    const sc = practiceFor(ctx, 'white-s1', 'sweeps--full-guard', 'Scissor');
    check('Scissor sweep matched', sc.days.length === 1 && sc.days[0] === '2026-10-01', JSON.stringify(sc));
    const ab = practiceFor(ctx, 'white-s1', 'submissions--mount', 'Armbar');
    check('Mount Armbar matched only from mount', ab.days.join() === '2026-10-09', JSON.stringify(ab));
    const kr = practiceFor(ctx, 'white-s2', 'submissions--knee-ride', 'Armbar');
    check('Knee Ride Armbar matched from "knee on belly" + "arm bar"', kr.days.join() === '2026-10-10', JSON.stringify(kr));
    const tri = practiceFor(ctx, 'white-s1', 'submissions--full-guard', 'Triangle');
    check('Getting triangled is not practice', tri.days.length === 0 && tri.hits === 0, JSON.stringify(tri));
    const sl = practiceFor(ctx, 'white-s3', 'takedowns--all', 'Single Leg');
    check('Untyped drill name matches a takedown', sl.days.join() === '2026-10-13', JSON.stringify(sl));
    const top = practiceFor(ctx, 'white-s3', 'control--half-guard', 'Top');
    check('Short name "Top" matches with its group context', top.days.join() === '2026-10-14', JSON.stringify(top));
    const bottom = practiceFor(ctx, 'white-s3', 'control--half-guard', 'Bottom');
    check('…and "Bottom" does not', bottom.days.length === 0);
    const basic = practiceFor(ctx, 'blue-s1', 'submissions--armlock--full', 'Basic');
    check('Generic "Basic" armlock (Full Guard) matches via group words only',
      basic.days.join() === '2026-10-15', JSON.stringify(basic));
  }

  section('Aliases');
  {
    const ctx = makeContext();
    await seed(ctx, [{ date: '2026-10-01', drills: [drill('Guard', [['sweep', 'Flower sweep']])] }]);
    const before = practiceFor(ctx, 'white-s1', 'sweeps--full-guard', 'See Saw');
    check('No match before alias', before.days.length === 0);
    run(ctx, `(() => {
      const st = BeltStore.getStageState('white-s1');
      const m = st.moves.find(m => m.groupId === 'sweeps--full-guard' && m.name === 'See Saw');
      BeltStore.updateMove('white-s1', m.id, { diaryAliases: 'flower sweep, pendulum' });
    })()`);
    const after = practiceFor(ctx, 'white-s1', 'sweeps--full-guard', 'See Saw');
    check('Alias "flower sweep" counts the drill', after.days.join() === '2026-10-01', JSON.stringify(after));
  }

  // ══ 3. Freshness + readiness ════════════════════════════════
  section('Freshness and readiness');
  {
    const ctx = makeContext();
    await seed(ctx, [
      { date: '2026-08-01', drills: [drill('Closed guard', [['sub', 'Omoplata']])] },
      { date: '2026-11-20', drills: [drill('Closed guard', [['sub', 'Kimura']])] }
    ]);
    const f = (name) => run(ctx, `(() => {
      const m = Insights.stageMoves('white-s1').find(m => m.groupId === 'submissions--full-guard' && m.name === ${JSON.stringify(name)});
      return Insights.freshness(Insights.practice('white-s1').get(m.id), '2026-11-27');
    })()`);
    check('Kimura recent', f('Kimura') === 'recent');
    check('Omoplata stale (>60 days)', f('Omoplata') === 'stale');
    check('Armlock never', f('Armlock') === 'never');

    run(ctx, `BeltStore.setRankDate('white', '2026-08-01')`);
    const r = run(ctx, `JSON.parse(JSON.stringify(Insights.readiness('white-s1', '2026-11-27')))`);
    check('Next stage after White is White Stripe 1', run(ctx, 'Insights.nextStageId()') === 'white-s1');
    const classes = r.parts.find(p => p.key === 'classes');
    check('Readiness counts classes since White toward 24', classes && classes.text === '2 of 24', JSON.stringify(r.parts));
    const drilled = r.parts.find(p => p.key === 'drilled');
    check('Readiness counts 1 move drilled in 60 days', drilled && drilled.text.startsWith('1 of '), JSON.stringify(drilled));
    check('Readiness pct is the mean of parts', r.pct === Math.round(r.parts.reduce((a, p) => a + p.frac, 0) / r.parts.length * 100));
  }

  // ══ 4. Roll analytics ═══════════════════════════════════════
  section('Roll analytics');
  {
    const ctx = makeContext();
    await seed(ctx, [
      // previous 30-day window: lots of taps
      { date: '2026-10-05', rolls: [roll('blue', [['subbed', 'Triangle', 'Closed guard']]), roll('blue', [['subbed', 'Armbar', 'Mount']])] },
      { date: '2026-10-15', rolls: [roll('white', [['subbed', 'Triangle', 'Closed guard']])] },
      // current window
      { date: '2026-11-01', rolls: [roll('white', [['sub', 'Kimura', 'Side control']]), roll('blue', [['subbed', 'Triangle', 'Closed guard']])] },
      { date: '2026-11-10', rolls: [roll('white', [['sub', 'Kimura', 'Side control']]), roll('blue', [['subbed', 'Triangle', 'Closed guard']])] },
      { date: '2026-11-20', rolls: [roll('white', [['sub', 'Omoplata', 'Closed guard']]), roll('blue', [])] }
    ]);
    const s = run(ctx, `JSON.parse(JSON.stringify(Insights.rolls('2026-10-29', '2026-11-27', '2026-11-27', [])))`);
    check('6 rolls in range', s.rolls === 6, s.rolls);
    check('3 hit, 2 tapped', s.hit === 3 && s.tapped === 2);
    check('Finish rate 50%', s.finishPct === 50, s.finishPct);
    check('Top tapped combo is Triangle from Closed guard ×2',
      s.tapCombos[0].technique === 'Triangle' && s.tapCombos[0].from === 'Closed guard' && s.tapCombos[0].count === 2);
    check('Top hit combo is Kimura from Side control ×2', s.hitCombos[0].technique === 'Kimura' && s.hitCombos[0].count === 2);
    check('Previous period compared', s.prev && s.prev.rolls === 3, JSON.stringify(s.prev));
    const txt = s.findings.map(f => f.text).join(' | ');
    check('Finding: caught in triangle', /caught in a Triangle from Closed guard twice/.test(txt), txt);
    check('Finding: taps per roll down', /Taps per roll down/.test(txt), txt);
    check('Finding: toughest partners blue', /Toughest partners: blue belts — 0–2 in 3 rolls/.test(txt), txt);
    check('Finding: new submissions this period', /New in your game: Omoplata, Kimura/.test(txt), txt);
    check('No rolls → null', run(ctx, `Insights.rolls('2025-01-01', '2025-01-31', '2026-11-27', [])`) === null);
  }

  // ══ 5. Focus list ═══════════════════════════════════════════
  section('Focus list');
  {
    const ctx = makeContext();
    await seed(ctx, [
      { date: '2026-08-01', drills: [drill('Butterfly', [['sweep', 'Hook sweep']])] },
      { date: '2026-08-05', drills: [drill('Butterfly', [['sweep', 'Hook sweep']])] },
      { date: '2026-11-01', drills: [drill('Closed guard', [['sub', 'Kimura']])],
        rolls: [roll('blue', [['subbed', 'Triangle', 'Closed guard']])] },
      { date: '2026-11-20', drills: [drill('Closed guard', [['sub', 'Lapel choke']])],
        rolls: [roll('blue', [['subbed', 'Triangle', 'Closed guard']])] }
    ]);
    const items = run(ctx, `JSON.parse(JSON.stringify(Insights.focus('2026-11-27', 4)))`);
    check('4 items', items.length === 4, JSON.stringify(items.map(i => i.title)));
    check('First: defend the Triangle', items[0].kind === 'defend' && items[0].title === 'Defend the Triangle' &&
      items[0].detail === 'from Closed guard', JSON.stringify(items[0]));
    const cur = items.filter(i => i.kind === 'curriculum');
    check('Curriculum items come from White Stripe 1 (no rank dates)', cur.length >= 2 && cur.every(c => c.stageId === 'white-s1'));
    check('Recently drilled Kimura is not suggested', !cur.some(c => c.title === 'Kimura' && /Full Guard/.test(c.detail)));
    check('Curriculum picks spread across groups', new Set(cur.map(c => c.detail)).size === cur.length, JSON.stringify(cur));
    const rv = items.find(i => i.kind === 'revisit');
    check('Revisit Hook sweep (2 days, last 114 days ago)', rv && rv.title === 'Revisit Hook sweep', JSON.stringify(rv));
    const empty = makeContext();
    await run(empty, 'DiaryStore.init()');
    const e = run(empty, `JSON.parse(JSON.stringify(Insights.focus('2026-11-27', 4)))`);
    check('Empty diary still gives curriculum items', e.length > 0 && e.every(i => i.kind === 'curriculum'));
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
