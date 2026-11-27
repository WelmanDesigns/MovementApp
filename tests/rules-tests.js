// IBJJF Rules tests — plain Node, no framework (same style as belt-tests.js).
// Run:  node tests/rules-tests.js
//
// Loads rules-data.js into a vm context, then checks the 2027 legality
// rulings and the integrity of units, cards and quiz lessons.

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const JS_DIR = path.join(__dirname, '..', 'src', 'js');

// ── Test harness ──────────────────────────────────────────────
let passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) { passed++; console.log('  ✓ ' + name); }
  else { failed++; console.log('  ✗ ' + name + (detail ? ' — ' + detail : '')); }
}
function section(name) { console.log('\n' + name); }

const ctx = vm.createContext({ console });
vm.runInContext(fs.readFileSync(path.join(JS_DIR, 'rules-data.js'), 'utf8'), ctx, { filename: 'rules-data.js' });
const run = code => vm.runInContext(code, ctx);
const legality = (age, gi, belt, tech) =>
  run(`(() => { const r = rulesCheckLegality(${JSON.stringify(age)}, ${JSON.stringify(gi)}, ${JSON.stringify(belt)}, ${JSON.stringify(tech)}); return r && { status: r.status, dq: r.status === 'illegal' && rulesIllegalPenalty(r.technique) === 'dq' }; })()`);

// ══ 1. 2027 legality rulings ══════════════════════════════════
section('2027 legality rulings');
{
  for (const gi of ['gi', 'nogi']) {
    check(`straight ankle lock illegal at white (${gi})`, legality('adult', gi, 'white', 'straight-ankle').status === 'illegal');
    check(`straight ankle lock legal at blue (${gi})`, legality('adult', gi, 'blue', 'straight-ankle').status === 'legal');
    check(`straight ankle lock illegal at Masters white (${gi})`, legality('master', gi, 'white', 'straight-ankle').status === 'illegal');
    const jg = legality('adult', gi, 'white', 'jump-guard');
    check(`jumping closed guard is a DQ at white (${gi})`, jg.status === 'illegal' && jg.dq, JSON.stringify(jg));
    check(`jumping closed guard legal at blue (${gi})`, legality('adult', gi, 'blue', 'jump-guard').status === 'legal');
  }
  check('heel hook legal for adult brown no-gi', legality('adult', 'nogi', 'brown', 'heel-hook').status === 'legal');
  check('heel hook illegal for Masters brown no-gi', legality('master', 'nogi', 'brown', 'heel-hook').status === 'illegal');
  check('heel hook illegal for adult black in gi', legality('adult', 'gi', 'black', 'heel-hook').status === 'illegal');
  for (const age of ['adult', 'master']) for (const belt of ['brown', 'black']) {
    check(`heel hook illegal (DQ) in gi for ${age} ${belt}`, legality(age, 'gi', belt, 'heel-hook').dq);
    check(`knee reap illegal in gi for ${age} ${belt}`, legality(age, 'gi', belt, 'knee-reap').status === 'illegal');
    check(`toe hold legal in gi for ${age} ${belt}`, legality(age, 'gi', belt, 'toe-hold').status === 'legal');
    check(`knee bar legal in gi for ${age} ${belt}`, legality(age, 'gi', belt, 'knee-bar').status === 'legal');
  }
  check('outward toe hold legal only in adult brown/black no-gi',
    legality('adult', 'nogi', 'black', 'toe-hold-outward').status === 'legal' &&
    legality('adult', 'gi', 'black', 'toe-hold-outward').status === 'illegal' &&
    legality('master', 'nogi', 'black', 'toe-hold-outward').status === 'illegal');
  check('knee-twisting lock follows the heel hook rule',
    legality('adult', 'nogi', 'brown', 'knee-twist').status === 'legal' && legality('master', 'nogi', 'brown', 'knee-twist').status === 'illegal');
  check('every banned hold is a DQ (rule 6.2.3 M)', legality('adult', 'gi', 'purple', 'knee-bar').dq && legality('adult', 'nogi', 'white', 'wrist-lock').dq);
  const sl = legality('adult', 'gi', 'white', 'single-leg-head-out');
  check('white belt single leg with head outside: illegal but no penalty', sl.status === 'illegal' && !sl.dq);
  check('Ezekiel and arm triangle legal for adult white belts',
    legality('adult', 'gi', 'white', 'ezekiel').status === 'legal' && legality('adult', 'nogi', 'white', 'arm-triangle').status === 'legal');
  check('closed-guard body squeeze banned for white, legal at blue',
    legality('adult', 'gi', 'white', 'guard-squeeze').status === 'illegal' && legality('adult', 'gi', 'blue', 'guard-squeeze').status === 'legal');
  check('slams and finger bending are DQs even for black belts',
    legality('adult', 'nogi', 'black', 'slam').dq && legality('adult', 'gi', 'black', 'finger-bend').dq);
  check('wrist lock still starts at blue',
    legality('adult', 'gi', 'white', 'wrist-lock').status === 'illegal' && legality('adult', 'gi', 'blue', 'wrist-lock').status === 'legal');
}

// ══ 2. Data integrity ═════════════════════════════════════════
section('Data integrity');
{
  const missing = run(`(() => { const out = []; const L = RULES_LEGALITY;
    for (const t of L.techniques) for (const a of L.ageGroups) for (const g of L.giModes) for (const b of L.belts) {
      const r = rulesCheckLegality(a.id, g.id, b.id, t.id);
      if (!r || !['legal', 'illegal'].includes(r.status)) out.push([t.id, a.id, g.id, b.id].join('/'));
    } return out; })()`);
  check('every technique has a ruling for every division', missing.length === 0, missing.slice(0, 5).join(', '));
  const techIds = run('RULES_LEGALITY.techniques.map(t => t.id)');
  check('technique ids are unique', new Set(techIds).size === techIds.length);

  const data = run(`({ units: RULES_UNITS, cards: RULES_CARDS, lessons: RULES_LESSONS })`);

  const badUnits = data.units.filter(u =>
    (u.cards && !data.cards[u.cards]) || (u.lessons || []).some(id => !data.lessons[id]));
  check('every unit points at existing cards and lessons', badUnits.length === 0, badUnits.map(u => u.id).join(', '));

  check("What's New in 2027 unit exists with cards",
    data.units.some(u => u.id === 'changes2027') && (data.cards.changes2027 || []).length > 0);

  const cardIds = Object.values(data.cards).flat().map(c => c.id);
  check('card ids are unique', new Set(cardIds).size === cardIds.length);

  const tableProblems = Object.values(data.cards).flat()
    .filter(c => c.table && c.table.rows.some(r => r.length !== c.table.head.length)).map(c => c.id);
  check('card table rows match their header width', tableProblems.length === 0, tableProblems.join(', '));

  const questions = Object.values(data.lessons).flatMap(l => l.questions);
  const qIds = questions.map(q => q.id);
  check('question ids are unique', new Set(qIds).size === qIds.length);

  const badQ = questions.filter(q =>
    !Array.isArray(q.choices) || q.choices.length !== 4 ||
    !Number.isInteger(q.answer) || q.answer < 0 || q.answer >= q.choices.length).map(q => q.id);
  check('every question has 4 choices and a valid answer', badQ.length === 0, badQ.join(', '));

  const byId = Object.fromEntries(questions.map(q => [q.id, q]));
  check('lg-1: white belt straight ankle lock is illegal', /Illegal/.test(byId['lg-1'].choices[byId['lg-1'].answer]));
  check('pn-6: white belt jumping guard is a DQ', byId['pn-6'].choices[byId['pn-6'].answer] === 'Disqualification');
  check('lg-7: white belt jumping guard is a DQ', /disqualification/.test(byId['lg-7'].choices[byId['lg-7'].answer]));
}

// ── Result ────────────────────────────────────────────────────
console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
