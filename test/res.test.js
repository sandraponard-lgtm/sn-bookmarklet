'use strict';
const test = require('node:test');
const assert = require('node:assert');
const R = require('../src/sn-project-resources.src.js');

const f = (v, d) => ({ value: String(v), display_value: d == null ? String(v) : String(d) });
const asg = (o) => ({ sys_id: f(o.id), number: f(o.id), assignment_type: f(o.type || 'user', o.type === 'group' ? 'Group' : 'User'),
  user_resource: f(o.user || '', o.userName || ''), group_resource: f(o.group || '', o.group || ''), task: f(o.task || ''), parent: f(o.parent || ''),
  effort: f(o.effort || '10'), effort_type: f('pd', 'Person days'), start_date: f(''), end_date: f('') });
const grp = (task, user, c, h, ah, ac, rc, alloc) => ({ groupby_fields: [{ field: 'task', value: task }, { field: 'user', value: user }].concat(alloc ? [{ field: 'allocation', value: alloc }] : []),
  stats: { count: String(c), sum: { hours: String(h), actual_hours: String(ah), man_days: String(h / 8), actual_man_days: String(ah / 8), allocated_cost: String(ac), actual_cost: String(rc) } } });

/* Hiérarchie SC_HIER : chapeau P, sous-projets S1 (tâche T1) et S2 (tâche T2) */
const nodes = () => ({
  P: { sys_id: 'P', number: 'PRJ0010458', isProject: true, isRoot: true },
  S1: { sys_id: 'S1', number: 'PRJ0010461', isProject: true, parent: 'P' },
  S2: { sys_id: 'S2', number: 'PRJ0010477', isProject: true, parent: 'P' },
  T1: { sys_id: 'T1', number: 'PRJTASK0011670', parent: 'S1' },
  T2: { sys_id: 'T2', number: 'PRJTASK0011703', parent: 'S2' }
});

function makeIO(d) {
  const calls = [];
  return { calls,
    status() {},
    async rows(url) {
      calls.push(url);
      const table = url.split('/api/now/table/')[1].split('?')[0];
      if (d.failRows && d.failRows.includes(table)) throw new Error('HTTP 403');
      return { rows: (d[table] || []).filter(r => !d.filter || d.filter(table, url, r)), total: 0, partial: false };
    },
    async stats(url) {
      calls.push(url);
      if (url.includes('sysparm_group_by=allocation.resource_assignment.assignment_type')) return d.radByType || [];
      if (url.includes('resource_aggregate_monthly') && url.includes('sysparm_group_by=task,category')) return d.aggByTask || [];
      if (d.failStats && url.includes('resource_allocation_daily') && url.includes('group_by')) throw new Error('HTTP 400');
      if (url.includes('resource_aggregate_monthly') && url.includes('group_by')) {
        if (url.includes('userIN')) { if (d.failGlob) throw new Error('HTTP 403'); return d.aggGlob || []; }
        return d.aggProj || [];
      }
      if (url.includes('resource_aggregate_monthly')) return { stats: { sum: { hours: url.includes('project_allocated') ? d.aggAlloc : d.aggActual } } };
      if (url.includes('taskISEMPTY')) return { stats: { count: String(d.noTask || 0), sum: { hours: String(d.noTaskH || 0) } } };
      return d.rad || [];
    } };
}
const base = () => ({
  sn_plng_att_core_resource_assignment: [
    asg({ id: 'RA1', user: 'U1', userName: 'Chloé Garnier', task: 'T1', effort: '20' }),
    asg({ id: 'RA2', user: 'U2', userName: 'Alice Martin', task: 'T2', effort: '10' })],
  sys_user: [{ sys_id: f('U1'), name: f('Chloé Garnier') }, { sys_id: f('U2'), name: f('Alice Martin') }],
  rad: [grp('T1', 'U1', 85, 160, 4, 8000, 200), grp('T2', 'U2', 23, 80, 40, 4000, 2000)],
  aggAlloc: '240', aggActual: '44'
});

test('buildScope : chapeau + sous-projets, propriétaire de chaque tâche', () => {
  const sc = R.buildScope(nodes());
  assert.strictEqual(sc.root, 'P');
  assert.deepStrictEqual(sc.subs.sort(), ['S1', 'S2']);
  assert.strictEqual(sc.ownerOf.T1, 'S1');
  assert.strictEqual(sc.parentOf.S1, 'P');
  assert.strictEqual(sc.hasAnc, false);
});

test('SC_HIER : totaux du chapeau = somme des sous-projets, sans double comptage', async () => {
  const res = await R.analyze(nodes(), makeIO(base()));
  assert.strictEqual(res.total.h, 240);
  assert.strictEqual(res.total.ah, 44);
  assert.strictEqual(res.total.c, 12000);
  assert.strictEqual(res.total.ac, 2200);
  assert.strictEqual(res.byOwner.S1.h, 160);
  assert.strictEqual(res.byOwner.S2.ah, 40);
  assert.strictEqual(res.byOwner.P, undefined);          // le chapeau ne porte aucune ligne propre
  assert.strictEqual(res.users.length, 2);
  assert.strictEqual(res.names.U1, 'Chloé Garnier');
  assert.strictEqual(res.mode, 'agrégation serveur');
  assert.deepStrictEqual(res.checks.agg, { alloc: 240, actual: 44, radAlloc: 240, radActual: 44 });
});

test('repli ligne à ligne : mêmes totaux quand l\'agrégation échoue', async () => {
  const d = base(); d.failStats = true;
  d.resource_allocation_daily = [
    { task: f('T1'), user: f('U1'), hours: f(160), actual_hours: f(4), man_days: f(20), actual_man_days: f(0.5), allocated_cost: f(8000), actual_cost: f(200) },
    { task: f('T2'), user: f('U2'), hours: f(80), actual_hours: f(40), man_days: f(10), actual_man_days: f(5), allocated_cost: f(4000), actual_cost: f(2000) }];
  const res = await R.analyze(nodes(), makeIO(d));
  assert.strictEqual(res.mode, 'lecture ligne à ligne');
  assert.strictEqual(res.total.h, 240);
  assert.strictEqual(res.total.ac, 2200);
});

test('assignation de groupe : listée, jamais additionnée ; assignation sans tâche signalée', async () => {
  const d = base();
  d.sn_plng_att_core_resource_assignment.push(asg({ id: 'RG1', type: 'group', group: 'SC_RG - Functional', task: 'T1' }));
  const orphan = asg({ id: 'RA9', user: 'U1', userName: 'Chloé Garnier', task: '' });
  d.filter = (t, url, r) => !(t === 'sn_plng_att_core_resource_assignment' && url.includes('taskIN') && String(r.sys_id.value) === 'RA9');
  d.sn_plng_att_core_resource_assignment.push(orphan);
  const res = await R.analyze(nodes(), makeIO(d));
  assert.strictEqual(res.groups.length, 1);
  assert.strictEqual(res.total.h, 240);                  // le groupe n'ajoute rien
  assert.strictEqual(res.unattached.length, 1);          // RA9 n'est trouvée que par top_task
  assert.strictEqual(res.unattached[0].id, 'RA9');
});

test('ligne dont la tâche est hors périmètre : comptée à part', async () => {
  const d = base(); d.rad.push(grp('TX', 'U1', 3, 24, 0, 100, 0));
  const res = await R.analyze(nodes(), makeIO(d));
  assert.strictEqual(res.orphan.h, 24);
  assert.strictEqual(res.total.h, 240);
});

test('projet ouvert avec ancêtre : pas de contrôle top_task ni agrégats', async () => {
  const n = nodes(); n.A = { sys_id: 'A', number: 'PRJ_ANC', isProject: true, isAnc: true };
  const io = makeIO(base());
  const res = await R.analyze(n, io);
  assert.strictEqual(res.checks.agg, null);
  assert.strictEqual(res.checks.noTask, null);
  assert.ok(!io.calls.some(u => u.includes('top_task=P')));
});

test('listes d\'identifiants découpées en lots de 150', async () => {
  const n = { P: { sys_id: 'P', number: 'P', isProject: true, isRoot: true } };
  for (let i = 0; i < 400; i++) n['T' + i] = { sys_id: 'T' + i, number: 'T' + i, parent: 'P' };
  const io = makeIO({ rad: [] });
  await R.analyze(n, io);
  const radCalls = io.calls.filter(u => u.includes('/stats/resource_allocation_daily') && u.includes('group_by'));
  assert.strictEqual(radCalls.length, 3);                // 401 ids -> 3 lots
});

test('JH natifs : l\'arrondi par ligne (20,05 pour 160 h) n\'est pas un écart ; un vrai écart est signalé', () => {
  assert.strictEqual(R.HPD, 8);
  assert.strictEqual(R.nativeJhGap({ n: 85, h: 160, jh: 20.05 }), false);   // 40 lignes à 1,75 h arrondies à 0,22
  assert.strictEqual(R.nativeJhGap({ n: 85, h: 160, jh: 22.86 }), true);    // calendrier à 7 h par jour
});

/* ---- Lot 2 : vue mensuelle ---- */
const ag = (user, month, cat, h) => ({ groupby_fields: [{ field: 'user', value: user }, { field: 'month_starts_on', value: month + '-01' }, { field: 'category', value: cat }], stats: { sum: { hours: String(h) } } });
const withMonthly = () => {
  const d = base();
  d.aggProj = [ag('U1', '2026-11', 'project_allocated', 39.75), ag('U1', '2026-11', 'project_actual', 4), ag('U1', '2026-12', 'project_allocated', 43),
    ag('U1', '2027-01', 'project_allocated', 39.5), ag('U1', '2027-02', 'project_allocated', 37.75), ag('U2', '2026-12', 'project_allocated', 80), ag('U2', '2026-12', 'project_actual', 40), ag('U9', '2026-12', 'project_allocated', 0)];
  d.aggGlob = [ag('U1', '2026-11', 'capacity', 168), ag('U1', '2026-11', 'project_allocated', 39.75), ag('U1', '2026-12', 'capacity', 184), ag('U1', '2026-12', 'project_allocated', 47.75),
    ag('U2', '2026-12', 'capacity', 184), ag('U2', '2026-12', 'project_allocated', 85), ag('U2', '2026-12', 'non_project_time', 8)];
  return d;
};

test('mois : part du projet (agrégats du projet racine) et charge globale par personne', async () => {
  const res = await R.analyze(nodes(), makeIO(withMonthly()));
  const mo = res.monthly;
  assert.deepStrictEqual(mo.months, ['2026-11', '2026-12', '2027-01', '2027-02']);
  assert.strictEqual(mo.source, 'agrégats mensuels du projet');
  assert.deepStrictEqual(mo.proj.U1['2026-11'], { h: 39.75, ah: 4 });
  assert.strictEqual(mo.proj.U9, undefined);                       // utilisateur sans ligne dans le périmètre : ignoré
  assert.deepStrictEqual(mo.glob.U2['2026-12'], { cap: 184, alloc: 93, act: 0 });   // alloué projet + hors projet
  assert.strictEqual(R.overloads(mo).length, 0);
});

test('surallocation : charge globale > capacité sur un mois où la personne est allouée au projet', async () => {
  const d = withMonthly();
  d.aggGlob.push(ag('U2', '2026-12', 'non_project_time', 120));    // 85 + 8 + 120 = 213 h pour 184 h de capacité
  const res = await R.analyze(nodes(), makeIO(d));
  const ov = R.overloads(res.monthly);
  assert.strictEqual(ov.length, 1);
  assert.strictEqual(ov[0].user, 'U2');
  assert.ok(Math.abs(ov[0].rate - 213 / 184) < 1e-9);
});

test('projet ouvert non racine : part du projet lue sur les allocations quotidiennes', async () => {
  const n = nodes(); n.A = { sys_id: 'A', number: 'PRJ_ANC', isProject: true, isAnc: true };
  const d = withMonthly();
  d.resource_allocation_daily = [
    { user: f('U1'), date: f('2026-11-03'), hours: f(2), actual_hours: f(2) }, { user: f('U1'), date: f('2026-11-04'), hours: f(1.75), actual_hours: f(0) },
    { user: f('U1'), date: f('2026-12-01'), hours: f(2), actual_hours: f(0) }];
  const res = await R.analyze(n, makeIO(d));
  assert.strictEqual(res.monthly.source, 'allocations quotidiennes');
  assert.deepStrictEqual(res.monthly.proj.U1['2026-11'], { h: 3.75, ah: 2 });
  assert.deepStrictEqual(res.monthly.months, ['2026-11', '2026-12']);
});

test('charge globale illisible : la vue projet reste disponible, l\'erreur est signalée', async () => {
  const d = withMonthly(); d.failGlob = true;
  const res = await R.analyze(nodes(), makeIO(d));
  assert.strictEqual(res.monthly.glob, null);
  assert.ok(res.monthly.globError.includes('403'));
  assert.deepStrictEqual(res.monthly.months, ['2026-11', '2026-12', '2027-01', '2027-02']);
  assert.strictEqual(R.overloads(res.monthly).length, 0);
});

/* ---- Lot 3 : RA, source mensuelle adaptative, diagnostic d'écart ---- */
test('plusieurs RA pour une même personne : total et détail par RA', async () => {
  const d = base();
  d.sn_plng_att_core_resource_assignment.push(asg({ id: 'RA3', user: 'U1', userName: 'Chloé Garnier', task: 'T1', effort: '5' }));
  d.rad = [grp('T1', 'U1', 60, 120, 3, 6000, 150, 'AL1'), grp('T1', 'U1', 25, 40, 1, 2000, 50, 'AL2'), grp('T2', 'U2', 23, 80, 40, 4000, 2000, 'AL3')];
  d.resource_allocation = [{ sys_id: f('AL1'), resource_assignment: f('RA1') }, { sys_id: f('AL2'), resource_assignment: f('RA3') }, { sys_id: f('AL3'), resource_assignment: f('RA2') }];
  const res = await R.analyze(nodes(), makeIO(d));
  const u1 = res.users.find(u => u.id === 'U1');
  assert.strictEqual(u1.total.h, 160);                              // total de la ressource = somme de ses RA
  assert.deepStrictEqual(Object.keys(u1.raOwners.S1).sort(), ['RA1', 'RA3']);
  assert.strictEqual(u1.raOwners.S1.RA1.h, 120);
  assert.strictEqual(u1.raOwners.S1.RA3.h, 40);
  assert.strictEqual(res.assignById.RA3.effort, '5');
  assert.strictEqual(res.total.h, 240);                             // le détail par RA n'ajoute rien
});

test('mois : agrégats du projet non concordants avec les allocations -> repli sur les allocations quotidiennes', async () => {
  const d = withMonthly();
  d.aggProj = [ag('U1', '2026-11', 'project_allocated', 10)];       // 10 h au lieu de 240 h
  d.resource_allocation_daily = [{ user: f('U1'), date: f('2026-11-03'), hours: f(2), actual_hours: f(2) }, { user: f('U2'), date: f('2026-12-01'), hours: f(8), actual_hours: f(8) }];
  const res = await R.analyze(nodes(), makeIO(d));
  assert.ok(res.monthly.source.startsWith('allocations quotidiennes'));
  assert.ok(res.monthly.source.includes('non concordants'));
  assert.deepStrictEqual(res.monthly.proj.U2['2026-12'], { h: 8, ah: 8 });
});

test('écart allocations / agrégats : diagnostic par type d\'assignation et par rattachement', async () => {
  const d = withMonthly();
  d.aggAlloc = '120'; d.aggActual = '44';                           // agrégats rattachés à la racine : 120 h sur 240 h
  d.radByType = [
    { groupby_fields: [{ field: 'allocation.resource_assignment.assignment_type', value: 'user' }], stats: { count: '108', sum: { hours: '240', actual_hours: '44' } } },
    { groupby_fields: [{ field: 'allocation.resource_assignment.assignment_type', value: 'group' }], stats: { count: '30', sum: { hours: '60', actual_hours: '0' } } }];
  d.aggByTask = [
    { groupby_fields: [{ field: 'task', value: 'P' }, { field: 'category', value: 'project_allocated' }], stats: { sum: { hours: '120' } } },
    { groupby_fields: [{ field: 'task', value: 'S2' }, { field: 'category', value: 'project_allocated' }], stats: { sum: { hours: '120' } } },
    { groupby_fields: [{ field: 'task', value: 'T1' }, { field: 'category', value: 'project_actual' }], stats: { sum: { hours: '44' } } }];
  const res = await R.analyze(nodes(), makeIO(d));
  const g = res.gapDiag;
  assert.strictEqual(g.radByType.user.h, 240);
  assert.strictEqual(g.radByType.group.h, 60);
  assert.strictEqual(g.aggBy.racine.alloc, 120);
  assert.strictEqual(g.aggBy.sousProjet.alloc, 120);               // le reste des agrégats est rattaché à un sous-projet
  assert.strictEqual(g.aggBy.tache.act, 44);
});

test('pas d\'écart : aucun diagnostic lancé', async () => {
  const io = makeIO(withMonthly());
  const res = await R.analyze(nodes(), io);
  assert.strictEqual(res.gapDiag, null);
  assert.ok(!io.calls.some(u => u.includes('group_by=allocation.resource_assignment.assignment_type')));
});
