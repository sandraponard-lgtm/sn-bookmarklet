'use strict';
const test = require('node:test');
const assert = require('node:assert');
const R = require('../src/sn-project-resources.src.js');

const f = (v, d) => ({ value: String(v), display_value: d == null ? String(v) : String(d) });
const asg = (o) => ({ sys_id: f(o.id), number: f(o.id), assignment_type: f(o.type || 'user', o.type === 'group' ? 'Group' : 'User'),
  user_resource: f(o.user || '', o.userName || ''), group_resource: f(o.group || '', o.group || ''), task: f(o.task || ''), parent: f(o.parent || ''),
  effort: f(o.effort || '10'), effort_type: f('pd', 'Person days'), start_date: f(''), end_date: f('') });
const grp = (task, user, c, h, ah, ac, rc) => ({ groupby_fields: [{ field: 'task', value: task }, { field: 'user', value: user }],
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
      if (d.failStats && url.includes('resource_allocation_daily') && url.includes('group_by')) throw new Error('HTTP 400');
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
