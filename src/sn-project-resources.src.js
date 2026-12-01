/* sn-project-resources — Ressources d'un projet (module chargé depuis Project Navigator)
 * Source lisible ; le fichier servi est sn-project-resources.js (minifié, voir CONTEXT.md).
 *
 * Vue « projet » des ressources : qui est alloué sur le projet ouvert (et ses sous-projets), combien d'heures / de coût,
 * alloué vs réel. Lecture seule : aucune écriture sur l'instance.
 *
 * Règles de rattachement (constatées sur l'instance, voir sn-tables-reference.md) :
 *  - une allocation quotidienne (resource_allocation_daily) porte directement `task`, `top_task` et `user` ;
 *  - `top_task` vaut le projet RACINE de la hiérarchie, jamais un sous-projet : on rattache donc chaque ligne à son
 *    projet propriétaire en remontant la chaîne `parent` de sa tâche (window._snfusNodes) ;
 *  - seules les assignations de type `user` sont additionnées : l'allocation d'un groupe est le cumul de ses enfants. */
(function () {
  'use strict';
  var VER = 'v2026-12-01.4';
  var PAGE = 500, MAXPAGES = 40, CHUNK = 150, TOL = 0.01, HPD = 8;
  var ID = 'snfus-res-overlay', CSSID = 'snfus-res-style';
  var SUMF = ['hours', 'actual_hours', 'man_days', 'actual_man_days', 'allocated_cost', 'actual_cost'];
  var CATS_G = ['capacity', 'project_allocated', 'non_project_time', 'project_actual'];
  var RADQ = '^allocation.resource_assignment.assignment_type=user';

  /* ---------- Lecture des valeurs de l'API ---------- */
  function val(f) { return f && typeof f === 'object' ? (f.value == null ? '' : f.value) : (f == null ? '' : f); }
  function dsp(f) { return f && typeof f === 'object' ? (f.display_value == null ? '' : f.display_value) : (f == null ? '' : f); }
  function num(v) { var x = parseFloat(String(v == null ? '' : v).replace(',', '.')); return isNaN(x) ? 0 : x; }
  function chunks(a, n) { var o = []; for (var i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; }
  function enc(s) { return encodeURIComponent(s); }

  /* ---------- Périmètre : projet ouvert, sous-projets, tâches (depuis window._snfusNodes) ---------- */
  function buildScope(nodes) {
    var all = Object.keys(nodes || {}).map(function (k) { return nodes[k]; });
    var list = all.filter(function (n) { return !n.isAnc; });
    var root = null;
    list.forEach(function (n) { if (n.isRoot) root = n; });
    if (!root) return null;
    function owner(n) {
      var g = 0;
      while (n && !n.isProject && g++ < 100) n = nodes[n.parent];
      return n && n.isProject ? n.sys_id : null;
    }
    var ownerOf = {}, label = {}, parentOf = {}, taskLabel = {};
    list.forEach(function (n) {
      ownerOf[n.sys_id] = owner(n); taskLabel[n.sys_id] = n.number || n.sys_id;
      if (n.isProject) { label[n.sys_id] = n.number || n.sys_id; parentOf[n.sys_id] = owner(nodes[n.parent]); }
    });
    var subs = list.filter(function (n) { return n.isProject && !n.isRoot; }).map(function (n) { return n.sys_id; });
    return { root: root.sys_id, rootNumber: root.number || '', subs: subs, projects: [root.sys_id].concat(subs),
      ids: list.map(function (n) { return n.sys_id; }), ownerOf: ownerOf, label: label, parentOf: parentOf, taskLabel: taskLabel,
      hasAnc: all.some(function (n) { return n.isAnc; }) };
  }

  /* ---------- Normalisation ---------- */
  function normAssign(r) {
    return {
      id: String(val(r.sys_id)), number: String(val(r.number)), type: String(val(r.assignment_type)).toLowerCase(),
      user: String(val(r.user_resource)), userName: String(dsp(r.user_resource)), group: String(dsp(r.group_resource)),
      task: String(val(r.task)), parent: String(val(r.parent)), effort: String(val(r.effort)), etype: String(dsp(r.effort_type)),
      start: String(dsp(r.start_date)), end: String(dsp(r.end_date))
    };
  }
  function zero() { return { n: 0, h: 0, ah: 0, jh: 0, ajh: 0, c: 0, ac: 0 }; }
  function addTo(m, e) { m.n += e.n; m.h += e.h; m.ah += e.ah; m.jh += e.jh; m.ajh += e.ajh; m.c += e.c; m.ac += e.ac; return m; }
  function fromSums(n, s) {
    s = s || {};
    return { n: parseInt(n || '0', 10) || 0, h: num(s.hours), ah: num(s.actual_hours), jh: num(s.man_days), ajh: num(s.actual_man_days),
      c: num(s.allocated_cost), ac: num(s.actual_cost) };
  }

  /* ---------- Chargements ---------- */
  var AFIELDS = 'sys_id,number,assignment_type,user_resource,group_resource,task,top_task,parent,effort,effort_type,start_date,end_date';

  /* Assignations du périmètre : par tâche (taskIN), plus top_task=racine quand la racine est la tête de la hiérarchie
   * (permet de repérer celles qui ne sont rattachables à aucune tâche). */
  async function loadAssignments(io, sc) {
    var by = {}, partial = false, unattached = [];
    for (var c of chunks(sc.ids, CHUNK)) {
      var r = await io.rows('/api/now/table/sn_plng_att_core_resource_assignment?sysparm_query=' + enc('taskIN' + c.join(',') + '^ORDERBYsys_id') +
        '&sysparm_fields=' + AFIELDS + '&sysparm_display_value=all');
      partial = partial || r.partial;
      r.rows.forEach(function (x) { var a = normAssign(x); by[a.id] = a; });
    }
    if (!sc.hasAnc) {
      var t = await io.rows('/api/now/table/sn_plng_att_core_resource_assignment?sysparm_query=' + enc('top_task=' + sc.root + '^ORDERBYsys_id') +
        '&sysparm_fields=' + AFIELDS + '&sysparm_display_value=all');
      partial = partial || t.partial;
      t.rows.forEach(function (x) {
        var a = normAssign(x);
        if (!by[a.id]) { unattached.push(a); by[a.id] = a; }
      });
    }
    return { list: Object.keys(by).map(function (k) { return by[k]; }), unattached: unattached, partial: partial };
  }

  /* Allocations quotidiennes agrégées par (tâche, utilisateur) : agrégation serveur, repli ligne à ligne si elle échoue. */
  async function loadRad(io, sc, force) {
    var entries = {}, mode = 'agrégation serveur', partial = false;
    function put(task, user, alloc, e) { var k = task + '|' + user + '|' + alloc; entries[k] = entries[k] ? addTo(entries[k], e) : addTo(zero(), e); entries[k].task = task; entries[k].user = user; entries[k].alloc = alloc; }
    try {
      if (force === 'rows') throw new Error('repli forcé');
      for (var c of chunks(sc.ids, CHUNK)) {
        var res = await io.stats('/api/now/stats/resource_allocation_daily?sysparm_query=' + enc('taskIN' + c.join(',') + RADQ) +
          '&sysparm_count=true&sysparm_sum_fields=' + SUMF.join(',') + '&sysparm_group_by=task,user,allocation');
        if (!Array.isArray(res)) throw new Error('réponse stats inattendue');
        res.forEach(function (g) {
          var f = {}; (g.groupby_fields || []).forEach(function (x) { f[x.field] = x.value; });
          put(String(f.task || ''), String(f.user || ''), String(f.allocation || ''), fromSums(g.stats && g.stats.count, g.stats && g.stats.sum));
        });
      }
    } catch (e) {
      entries = {}; mode = 'lecture ligne à ligne'; partial = false;
      for (var c2 of chunks(sc.ids, CHUNK)) {
        var r = await io.rows('/api/now/table/resource_allocation_daily?sysparm_query=' + enc('taskIN' + c2.join(',') + RADQ + '^ORDERBYsys_id') +
          '&sysparm_fields=task,user,allocation,' + SUMF.join(',') + '&sysparm_display_value=all');
        partial = partial || r.partial;
        r.rows.forEach(function (x) {
          put(String(val(x.task)), String(val(x.user)), String(val(x.allocation)), { n: 1, h: num(val(x.hours)), ah: num(val(x.actual_hours)), jh: num(val(x.man_days)),
            ajh: num(val(x.actual_man_days)), c: num(val(x.allocated_cost)), ac: num(val(x.actual_cost)) });
        });
      }
    }
    return { list: Object.keys(entries).map(function (k) { return entries[k]; }), mode: mode, partial: partial };
  }

  async function loadNames(io, ids) {
    var names = {};
    ids = ids.filter(function (x, i, a) { return x && a.indexOf(x) === i; });
    for (var c of chunks(ids, CHUNK)) {
      try {
        var r = await io.rows('/api/now/table/sys_user?sysparm_query=' + enc('sys_idIN' + c.join(',') + '^ORDERBYsys_id') + '&sysparm_fields=sys_id,name');
        r.rows.forEach(function (u) { names[String(val(u.sys_id))] = String(val(u.name)); });
      } catch (e) { /* noms illisibles : on affichera les identifiants */ }
    }
    return names;
  }

  /* Allocation (resource_allocation) -> assignation (RA) : permet de détailler une ressource qui a plusieurs RA. */
  async function loadAllocMap(io, ids) {
    var map = {};
    ids = ids.filter(function (x, i, a) { return x && a.indexOf(x) === i; });
    for (var c of chunks(ids, CHUNK)) {
      try {
        var r = await io.rows('/api/now/table/resource_allocation?sysparm_query=' + enc('sys_idIN' + c.join(',') + '^ORDERBYsys_id') + '&sysparm_fields=sys_id,resource_assignment');
        r.rows.forEach(function (x) { map[String(val(x.sys_id))] = String(val(x.resource_assignment)); });
      } catch (e) { return map; }
    }
    return map;
  }

  /* Diagnostic d'un écart allocations / agrégats : où sont les heures, par type d'assignation et par rattachement des agrégats. */
  async function loadGapDiag(io, sc, assigns) {
    var out = { radByType: {}, aggBy: { racine: { alloc: 0, act: 0 }, sousProjet: { alloc: 0, act: 0 }, tache: { alloc: 0, act: 0 } }, multiRA: 0, error: '' };
    try {
      for (var c of chunks(sc.ids, CHUNK)) {
        var a = await io.stats('/api/now/stats/resource_allocation_daily?sysparm_query=' + enc('taskIN' + c.join(',')) +
          '&sysparm_count=true&sysparm_sum_fields=hours,actual_hours&sysparm_group_by=allocation.resource_assignment.assignment_type');
        (Array.isArray(a) ? a : []).forEach(function (g) {
          var f = gf(g), t = String(f['allocation.resource_assignment.assignment_type'] || '') || 'sans_assignation';
          var o = out.radByType[t] = out.radByType[t] || { n: 0, h: 0, ah: 0 };
          o.n += parseInt(g.stats && g.stats.count || '0', 10) || 0; o.h += sumH(g); o.ah += num(g.stats && g.stats.sum && g.stats.sum.actual_hours);
        });
        var b = await io.stats('/api/now/stats/resource_aggregate_monthly?sysparm_query=' + enc('taskIN' + c.join(',') + '^categoryINproject_allocated,project_actual') +
          '&sysparm_sum_fields=hours&sysparm_group_by=task,category');
        (Array.isArray(b) ? b : []).forEach(function (g) {
          var f = gf(g), t = String(f.task), k = t === sc.root ? 'racine' : (sc.subs.indexOf(t) >= 0 ? 'sousProjet' : 'tache');
          out.aggBy[k][f.category === 'project_actual' ? 'act' : 'alloc'] += sumH(g);
        });
      }
    } catch (e) { out.error = e && e.message ? e.message : String(e); }
    var seen = {};
    assigns.forEach(function (x) { if (x.type === 'user') { var k = x.user + '|' + x.task; seen[k] = (seen[k] || 0) + 1; } });
    out.multiRA = Object.keys(seen).filter(function (k) { return seen[k] > 1; }).length;
    return out;
  }

  /* Contrôles de couverture : uniquement quand la racine est la tête de la hiérarchie (top_task = racine pour tout le périmètre). */
  async function loadChecks(io, sc, radTotal) {
    var out = { noTask: null, agg: null };
    if (sc.hasAnc) return out;
    try {
      var s = await io.stats('/api/now/stats/resource_allocation_daily?sysparm_query=' + enc('top_task=' + sc.root + '^taskISEMPTY' + RADQ) + '&sysparm_count=true&sysparm_sum_fields=hours');
      var st = Array.isArray(s) ? s[0] : s;
      out.noTask = { n: parseInt(st && st.stats && st.stats.count || '0', 10) || 0, h: num(st && st.stats && st.stats.sum && st.stats.sum.hours) };
    } catch (e) { out.noTask = null; }
    try {
      var q = function (cat) { return io.stats('/api/now/stats/resource_aggregate_monthly?sysparm_query=' + enc('task=' + sc.root + '^category=' + cat) + '&sysparm_sum_fields=hours'); };
      var a = await q('project_allocated'), b = await q('project_actual');
      var one = function (x) { x = Array.isArray(x) ? x[0] : x; return num(x && x.stats && x.stats.sum && x.stats.sum.hours); };
      out.agg = { alloc: one(a), actual: one(b), radAlloc: radTotal.h, radActual: radTotal.ah };
    } catch (e) { out.agg = null; }
    return out;
  }

  /* ---------- Vue mensuelle : part du projet et charge globale de chaque ressource ----------
   * Part du projet : agrégats mensuels de la tête de hiérarchie (task = racine) ; si le projet ouvert n'est pas la tête,
   * repli sur les allocations quotidiennes agrégées en JS. Charge globale : agrégats mensuels de la personne, tous projets
   * (capacity ; project_allocated + non_project_time = alloué ; availability = capacité − alloué, non utilisée). */
  function mkey(v) { return String(v || '').slice(0, 7); }
  function gf(g) { var f = {}; (g.groupby_fields || []).forEach(function (x) { f[x.field] = x.value; }); return f; }
  function sumH(g) { return num(g.stats && g.stats.sum && g.stats.sum.hours); }
  async function loadMonthly(io, sc, users, radTotal) {
    var inSet = {}; users.forEach(function (u) { inSet[u] = true; });
    var proj = {}, source, partial = false;
    function pput(u, m, k, v) { if (!inSet[u] || !m) return; var o = ((proj[u] = proj[u] || {})[m] = proj[u][m] || { h: 0, ah: 0 }); o[k] += v; }
    var useRows = sc.hasAnc, reason = '';
    if (!useRows) {
      source = 'agrégats mensuels du projet';
      var res = await io.stats('/api/now/stats/resource_aggregate_monthly?sysparm_query=' + enc('task=' + sc.root + '^categoryINproject_allocated,project_actual') +
        '&sysparm_sum_fields=hours&sysparm_group_by=user,month_starts_on,category');
      if (!Array.isArray(res)) throw new Error('réponse stats inattendue');
      res.forEach(function (g) { var f = gf(g); pput(String(f.user), mkey(f.month_starts_on), f.category === 'project_actual' ? 'ah' : 'h', sumH(g)); });
      if (radTotal) {                                     /* agrégats rattachés ailleurs qu'à la racine, ou en retard : on ne s'y fie pas */
        var sumAgg = 0;
        Object.keys(proj).forEach(function (u) { Object.keys(proj[u]).forEach(function (m) { sumAgg += proj[u][m].h; }); });
        if (Math.abs(sumAgg - radTotal.h) > TOL) { useRows = true; proj = {}; reason = 'agrégats du projet racine non concordants (' + sumAgg.toFixed(2) + ' h contre ' + radTotal.h.toFixed(2) + ' h)'; }
      }
    }
    if (useRows) {
      source = 'allocations quotidiennes' + (reason ? ' — ' + reason : '');
      for (var c of chunks(sc.ids, CHUNK)) {
        var r = await io.rows('/api/now/table/resource_allocation_daily?sysparm_query=' + enc('taskIN' + c.join(',') + RADQ + '^ORDERBYsys_id') +
          '&sysparm_fields=user,date,hours,actual_hours&sysparm_display_value=all');
        partial = partial || r.partial;
        r.rows.forEach(function (x) { var u = String(val(x.user)), m = mkey(val(x.date)); pput(u, m, 'h', num(val(x.hours))); pput(u, m, 'ah', num(val(x.actual_hours))); });
      }
    }
    var mset = {};
    Object.keys(proj).forEach(function (u) { Object.keys(proj[u]).forEach(function (m) { if (proj[u][m].h || proj[u][m].ah) mset[m] = true; }); });
    var months = Object.keys(mset).sort(), glob = null, globError = '';
    if (months.length) {
      glob = {};
      try {
        for (var c2 of chunks(users, CHUNK)) {
          var gr = await io.stats('/api/now/stats/resource_aggregate_monthly?sysparm_query=' +
            enc('userIN' + c2.join(',') + '^month_starts_on>=' + months[0] + '-01^month_starts_on<=' + months[months.length - 1] + '-01^categoryIN' + CATS_G.join(',')) +
            '&sysparm_sum_fields=hours&sysparm_group_by=user,month_starts_on,category');
          if (!Array.isArray(gr)) throw new Error('réponse stats inattendue');
          gr.forEach(function (g) {
            var f = gf(g), u = String(f.user), m = mkey(f.month_starts_on), o = ((glob[u] = glob[u] || {})[m] = glob[u][m] || { cap: 0, alloc: 0, act: 0 }), v = sumH(g);
            if (f.category === 'capacity') o.cap += v; else if (f.category === 'project_actual') o.act += v; else o.alloc += v;
          });
        }
      } catch (e) { glob = null; globError = e && e.message ? e.message : String(e); }
    }
    return { months: months, proj: proj, glob: glob, globError: globError, source: source, partial: partial };
  }

  /* Surallocation : mois où la charge globale (alloué + hors projet) dépasse la capacité, pour une personne allouée à ce projet ce mois-là. */
  function overloads(mo) {
    var out = [];
    if (!mo || !mo.glob) return out;
    Object.keys(mo.glob).forEach(function (u) {
      Object.keys(mo.glob[u]).sort().forEach(function (m) {
        var g = mo.glob[u][m];
        if (g.cap > 0 && g.alloc > g.cap + TOL && mo.proj[u] && mo.proj[u][m] && mo.proj[u][m].h > 0) out.push({ user: u, month: m, rate: g.alloc / g.cap, alloc: g.alloc, cap: g.cap });
      });
    });
    return out;
  }

  /* ---------- Analyse ---------- */
  async function analyze(nodes, io, opts) {
    var sc = buildScope(nodes);
    if (!sc) return null;
    io.status('Assignations…');
    var as = await loadAssignments(io, sc);
    io.status('Allocations quotidiennes…');
    var rad = await loadRad(io, sc, opts && opts.force);
    var userIds = rad.list.map(function (e) { return e.user; }).concat(as.list.map(function (a) { return a.user; }));
    io.status('Détail des assignations…');
    var amap = await loadAllocMap(io, rad.list.map(function (e) { return e.alloc; }));
    rad.list.forEach(function (e) { e.ra = amap[e.alloc] || ''; });
    io.status('Noms des ressources…');
    var names = await loadNames(io, userIds);
    as.list.forEach(function (a) { if (a.user && !names[a.user] && a.userName) names[a.user] = a.userName; });

    var byUser = {}, byOwner = {}, total = zero(), orphan = zero();
    rad.list.forEach(function (e) {
      var owner = sc.ownerOf[e.task];
      if (!owner) { addTo(orphan, e); return; }
      var u = byUser[e.user] = byUser[e.user] || { id: e.user, owners: {}, ras: {}, raOwners: {}, total: zero() };
      u.owners[owner] = addTo(u.owners[owner] || zero(), e);
      u.ras[e.ra] = addTo(u.ras[e.ra] || zero(), e);
      var ro = u.raOwners[owner] = u.raOwners[owner] || {};
      ro[e.ra] = addTo(ro[e.ra] || zero(), e);
      addTo(u.total, e);
      byOwner[owner] = addTo(byOwner[owner] || zero(), e);
      addTo(total, e);
    });
    var userAssign = {}, groups = [];
    as.list.forEach(function (a) {
      if (a.type === 'group') { groups.push(a); return; }
      (userAssign[a.user] = userAssign[a.user] || []).push(a);
    });
    io.status('Contrôles…');
    var checks = await loadChecks(io, sc, total);
    var gapDiag = null, agc = checks.agg;
    if (agc && (Math.abs(agc.radAlloc - agc.alloc) > TOL || Math.abs(agc.radActual - agc.actual) > TOL)) { io.status('Diagnostic de l\'écart…'); gapDiag = await loadGapDiag(io, sc, as.list); }
    io.status('Vue mensuelle…');
    var monthly = null, monthlyError = '';
    try { monthly = await loadMonthly(io, sc, Object.keys(byUser), total); } catch (e) { monthlyError = e && e.message ? e.message : String(e); }
    return { ver: VER, ts: new Date().toISOString(), scope: sc, names: names, users: Object.keys(byUser).map(function (k) { return byUser[k]; }),
      byOwner: byOwner, total: total, orphan: orphan, assigns: as.list, userAssign: userAssign, groups: groups, unattached: as.unattached,
      checks: checks, gapDiag: gapDiag, assignById: (function () { var m = {}; as.list.forEach(function (a) { m[a.id] = a; }); return m; })(), monthly: monthly, monthlyError: monthlyError, mode: rad.mode, partial: rad.partial || as.partial };
  }

  /* man_days est arrondi à 2 décimales par ligne quotidienne : l'écart avec heures / 8 peut atteindre 0,005 JH par ligne. */
  function nativeJhGap(m) { return Math.abs(m.jh - m.h / HPD) > 0.005 * m.n + TOL; }

  var API = { loadAllocMap: loadAllocMap, loadGapDiag: loadGapDiag, loadMonthly: loadMonthly, overloads: overloads, nativeJhGap: nativeJhGap, HPD: HPD, buildScope: buildScope, normAssign: normAssign, fromSums: fromSums, loadAssignments: loadAssignments, loadRad: loadRad,
    analyze: analyze, VER: VER };
  if (typeof module !== 'undefined' && module.exports) { module.exports = API; return; }
  if (typeof document === 'undefined') return;

  /* ====================== Interface ====================== */
  var tabEl = document.getElementById('snfus-tab-ordy'), emb = !!tabEl && typeof window.snfusSetTab === 'function';
  var old = document.getElementById(ID);
  if (old && !emb) { old._close && old._close(); return; }
  if (old) old.remove();

  var NF = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  function fm(n) { return n == null ? '—' : NF.format(n); }
  function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      if (k === 'text') e.textContent = attrs[k];
      else if (k === 'cls') e.className = attrs[k];
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), attrs[k]);
      else e.setAttribute(k, attrs[k]);
    }
    (kids || []).forEach(function (c) { if (c != null) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }
  function token() {
    try { return (window.top && window.top.g_ck) || window.g_ck || ''; } catch (e) { return window.g_ck || ''; }
  }
  function realIO(statusEl) {
    var calls = 0;
    function get(u) {
      var hd = { Accept: 'application/json' }, t = token();
      if (t) hd['X-UserToken'] = t;
      calls++;
      return fetch(u, { headers: hd, credentials: 'same-origin' }).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + u.split('?')[0]);
        return r.json().then(function (j) { return { j: j, total: parseInt(r.headers.get('X-Total-Count') || '0', 10) || 0 }; });
      });
    }
    return {
      calls: function () { return calls; },
      status: function (m) { statusEl.textContent = m; },
      stats: function (u) { return get(u).then(function (r) { return r.j.result; }); },
      rows: async function (u) {
        var all = [], off = 0, total = 0;
        for (var p = 0; p < MAXPAGES; p++) {
          var r = await get(u + '&sysparm_limit=' + PAGE + '&sysparm_offset=' + off), x = r.j.result || [];
          total = r.total || total; all = all.concat(x); off += x.length;
          if (!x.length || (total ? off >= total : x.length < PAGE)) return { rows: all, total: total, partial: false };
        }
        return { rows: all, total: total, partial: true };
      }
    };
  }

  function csv(rows) {
    return '﻿' + rows.map(function (r) { return r.map(function (c) { return '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"'; }).join(';'); }).join('\r\n');
  }
  function download(name, text) {
    var a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' })), download: name });
    document.body.appendChild(a); a.click(); a.remove();
  }
  function getUnit() { try { return localStorage.getItem('snfus.res.unit') === 'jh' ? 'jh' : 'h'; } catch (e) { return 'h'; } }
  function setUnit(u) { try { localStorage.setItem('snfus.res.unit', u); } catch (e) { /* stockage indisponible */ } }
  function link(table, query, text) {
    return h('a', { href: '/' + table + '_list.do?sysparm_query=' + enc(query), target: '_blank', rel: 'noopener', text: text });
  }

  function render(body, res, rerender) {
    body.textContent = '';
    var sc = res.scope, unit = getUnit(), U = unit === 'jh' ? 'JH' : 'h';
    var lab = function (id) { return sc.label[id] || id.slice(0, 8); };
    var nm = function (id) { return res.names[id] || (id ? id.slice(0, 8) : '(sans nom)'); };
    var vh = function (m) { return unit === 'jh' ? m.h / HPD : m.h; }, va = function (m) { return unit === 'jh' ? m.ah / HPD : m.ah; };
    var t = res.total;

    /* Synthèse */
    body.appendChild(h('div', { cls: 'snr-band info' }, [
      h('b', { text: lab(sc.root) + ' — ' + res.users.length + ' ressource' + (res.users.length > 1 ? 's' : '') + ' · ' + sc.subs.length + ' sous-projet' + (sc.subs.length > 1 ? 's' : '') }),
      h('div', { text: 'Alloué ' + fm(vh(t)) + ' ' + U + ' · Réel ' + fm(va(t)) + ' ' + U + ' · Coût alloué ' + fm(t.c) + ' · Coût réel ' + fm(t.ac) +
        ' (devise du rate model, lignes quotidiennes des assignations utilisateur)' }),
      h('div', { cls: 'snr-sm', text: 'Chaque ligne est rattachée au projet propriétaire de sa tâche : le total du projet ouvert est la somme de ses sous-projets et de ses propres tâches, sans double comptage.' })
    ]));

    /* Alertes de couverture */
    var warn = [];
    if (res.partial) warn.push('Lecture partielle (limite de ' + MAXPAGES * PAGE + ' lignes par requête atteinte) : totaux incomplets.');
    if (res.checks.noTask && res.checks.noTask.n) warn.push(res.checks.noTask.n + ' ligne(s) d\'allocation (' + fm(res.checks.noTask.h) + ' h) rattachée(s) au projet sans tâche : non comptées ci-dessous.');
    if (res.unattached.length) warn.push(res.unattached.length + ' assignation(s) rattachée(s) au projet sans tâche du périmètre : ' + res.unattached.map(function (a) { return a.number; }).join(', ') + '.');
    if (res.groups.length) warn.push(res.groups.length + ' assignation(s) de groupe (' + res.groups.map(function (a) { return a.number + ' ' + a.group; }).join(', ') + ') : non additionnées, l\'allocation d\'un groupe est le cumul de ses membres.');
    if (res.orphan.n) warn.push(res.orphan.n + ' ligne(s) dont la tâche n\'est pas dans la hiérarchie chargée (' + fm(res.orphan.h) + ' h) : exclues.');
    var ov = overloads(res.monthly);
    if (ov.length) {
      var who = {}; ov.forEach(function (o) { (who[o.user] = who[o.user] || []).push(o); });
      warn.push('Surallocation (charge tous projets > capacité, sur des mois où la personne est allouée à ce projet) : ' + Object.keys(who).map(function (u) {
        return nm(u) + ' (' + who[u].slice(0, 4).map(function (o) { return monthLabel(o.month) + ' ' + Math.round(o.rate * 100) + ' %'; }).join(', ') + (who[u].length > 4 ? ', …' : '') + ')';
      }).join(' ; ') + '.');
    }
    if (res.monthlyError) warn.push('Vue mensuelle indisponible : ' + res.monthlyError + '.');
    else if (res.monthly && res.monthly.globError) warn.push('Charge globale (agrégats mensuels de la personne) illisible : ' + res.monthly.globError + '.');
    var ag = res.checks.agg;
    if (nativeJhGap(t)) warn.push('Jours-homme natifs (man_days) : ' + fm(t.jh) + ' JH contre ' + fm(t.h / HPD) + ' JH (heures / 8), écart supérieur à l\'arrondi par ligne : calendrier de la ressource différent de 8 h par jour ? Les JH affichés restent heures / 8.');
    if (ag) {
      var d1 = ag.radAlloc - ag.alloc, d2 = ag.radActual - ag.actual;
      if (Math.abs(d1) > TOL || Math.abs(d2) > TOL) warn.push('Écart entre les allocations quotidiennes et les agrégats mensuels rattachés au projet racine : alloué ' + fm(ag.radAlloc) + ' h (allocations) contre ' + fm(ag.alloc) + ' h (agrégats), réel ' + fm(ag.radActual) + ' h contre ' + fm(ag.actual) + ' h. Détail dans le diagnostic ci-dessous.');
    }
    if (warn.length) body.appendChild(h('div', { cls: 'snr-band warn' }, [h('b', { text: 'Points d\'attention' })].concat(warn.map(function (w) { return h('div', { text: '⚠ ' + w }); }))));
    else body.appendChild(h('div', { cls: 'snr-band ok' }, [h('b', { text: 'Aucun point d\'attention' }), h('div', { cls: 'snr-sm', text: ag ? 'Concorde avec les agrégats mensuels du projet racine (' + fm(ag.alloc) + ' h alloué, ' + fm(ag.actual) + ' h réel).' : 'Contrôle des agrégats non applicable (projet ouvert non racine, ou agrégats illisibles).' })]));

    if (res.gapDiag) body.appendChild(renderGap(res));

    /* Barre d'outils */
    body.appendChild(h('div', { cls: 'snr-tools' }, [
      h('span', { text: 'Unité :' }),
      h('button', { cls: 'snr-btn' + (unit === 'h' ? ' on' : ''), text: 'Heures', onclick: function () { setUnit('h'); rerender(); } }),
      h('button', { cls: 'snr-btn' + (unit === 'jh' ? ' on' : ''), text: 'Jours-homme', onclick: function () { setUnit('jh'); rerender(); } }),
      h('button', { cls: 'snr-btn', text: 'Tout replier', onclick: function () { toggleAll(body, false); } }),
      h('button', { cls: 'snr-btn', text: 'Tout déplier', onclick: function () { toggleAll(body, true); } }),
      h('button', { cls: 'snr-btn', text: 'Exporter (CSV)', onclick: function () { download('ressources-' + lab(sc.root) + '.csv', csv(csvRows())); } })
    ]));

    /* Tableau par projet puis ressource */
    function efforts(uid, owner) {
      var l = (res.userAssign[uid] || []).filter(function (a) { return !owner || sc.ownerOf[a.task] === owner; });
      return l.length ? l.map(function (a) { return a.effort + ' ' + a.etype; }).join(' + ') : '—';
    }
    function raName(rk) { var a = res.assignById[rk]; return a ? a.number : '(sans RA)'; }
    function raEffort(rk) { var a = res.assignById[rk]; return a ? a.effort + ' ' + a.etype : '—'; }
    function raRow(rk, m, g, pad) {
      var a = res.assignById[rk], tr = h('tr', { cls: 'snr-ra', 'data-g': g });
      tr.appendChild(h('td', { style: 'padding-left:' + pad + 'px' }, [a ? h('a', { href: '/sn_plng_att_core_resource_assignment.do?sys_id=' + rk, target: '_blank', rel: 'noopener', text: a.number }) : document.createTextNode('(sans RA)')]));
      [raEffort(rk), fm(vh(m)), fm(va(m)), m.h ? fm(m.ah / m.h * 100) + ' %' : '—', fm(m.c), fm(m.ac), fm(m.h / HPD)].forEach(function (c, k) { tr.appendChild(h('td', { cls: k === 0 ? '' : 'n', text: c })); });
      return tr;
    }
    var order = [];                                       /* projets en ordre d'arbre : racine, puis sous-projets par profondeur */
    (function walk(p, depth) {
      order.push({ id: p, depth: depth });
      sc.projects.filter(function (q) { return q !== p && sc.parentOf[q] === p; }).forEach(function (q) { walk(q, depth + 1); });
    })(sc.root, 0);
    var HEAD = ['Projet / ressource', 'Assigné', 'Alloué (' + U + ')', 'Réel (' + U + ')', 'Réel / alloué', 'Coût alloué', 'Coût réel', 'JH alloués (h / 8)'];
    var tb = h('tbody');
    var rowsOut = [];
    order.forEach(function (o, i) {
      var m = res.byOwner[o.id] || zero();
      /* Σ du projet = ses propres lignes + celles de ses sous-projets (descendants) */
      var sum = zero();
      sc.projects.forEach(function (q) {
        var x = q; var g = 0, inside = false;
        while (x && g++ < 50) { if (x === o.id) { inside = true; break; } x = sc.parentOf[x]; }
        if (inside && res.byOwner[q]) addTo(sum, res.byOwner[q]);
      });
      var own = res.users.filter(function (u) { return u.owners[o.id]; });
      var hasKids = own.length > 0;
      var tr = h('tr', { cls: 'snr-p', 'data-p': 'p' + i, 'data-d': String(o.depth) });
      var first = h('td', { style: 'padding-left:' + (8 + o.depth * 16) + 'px' }, [
        hasKids ? h('span', { cls: 'snr-tg', text: '▾', onclick: function () { toggleRows(tb, 'p' + i, tr); } }) : h('span', { cls: 'snr-tg', text: ' ' }),
        document.createTextNode(' ' + lab(o.id) + (o.id === sc.root ? ' (ouvert)' : ''))
      ]);
      tr.appendChild(first);
      [''].concat([vh(sum), va(sum), sum.h ? (sum.ah / sum.h * 100) : null, sum.c, sum.ac, sum.h / HPD]).forEach(function (c, k) {
        tr.appendChild(h('td', { cls: 'n', text: k === 0 ? '' : (k === 3 ? (c == null ? '—' : fm(c) + ' %') : fm(c)) }));
      });
      tb.appendChild(tr);
      rowsOut.push([lab(o.id), '', '', vh(sum), va(sum), sum.c, sum.ac]);
      own.sort(function (a, b) { return nm(a.id).localeCompare(nm(b.id), 'fr'); }).forEach(function (u) {
        var um = u.owners[o.id], ras = Object.keys(u.raOwners[o.id] || {}).sort(), multi = ras.length > 1;
        var ur = h('tr', { cls: 'snr-u', 'data-g': 'p' + i });
        ur.appendChild(h('td', { style: 'padding-left:' + (8 + o.depth * 16 + 22) + 'px' }, [
          link('sn_plng_att_core_resource_assignment', 'user_resource=' + u.id, nm(u.id)), multi ? document.createTextNode(' · ' + ras.length + ' RA') : null
        ]));
        [multi ? ras.length + ' RA' : efforts(u.id, o.id), fm(vh(um)), fm(va(um)), um.h ? fm(um.ah / um.h * 100) + ' %' : '—', fm(um.c), fm(um.ac), fm(um.h / HPD)].forEach(function (c, k) {
          ur.appendChild(h('td', { cls: k === 0 ? '' : 'n', text: c }));
        });
        tb.appendChild(ur);
        rowsOut.push([lab(o.id), nm(u.id), multi ? ras.length + ' RA' : efforts(u.id, o.id), vh(um), va(um), um.c, um.ac]);
        if (multi) ras.forEach(function (rk) {
          var rm = u.raOwners[o.id][rk];
          tb.appendChild(raRow(rk, rm, 'p' + i, 8 + o.depth * 16 + 44));
          rowsOut.push([lab(o.id), nm(u.id) + ' / ' + raName(rk), raEffort(rk), vh(rm), va(rm), rm.c, rm.ac]);
        });
      });
    });
    var tbl = h('table', { cls: 'snr-t' }, [h('thead', null, [h('tr', null, HEAD.map(function (x) { return h('th', { text: x }); }))]), tb]);
    body.appendChild(h('h3', { text: 'Par projet puis par ressource' }));
    body.appendChild(tbl);
    body.appendChild(h('p', { cls: 'snr-sm', text: 'La ligne d\'un projet est le cumul de ses ressources et de celles de ses sous-projets ; les ressources affichées dessous sont celles de ses propres tâches. Une ressource qui a plusieurs RA affiche son total, puis une ligne par RA.' }));

    /* Tableau par ressource : total sur tout le périmètre, puis une ligne par RA si la personne en a plusieurs */
    body.appendChild(h('h3', { text: 'Par ressource (total sur tout le projet)' }));
    var tb2 = h('tbody');
    res.users.slice().sort(function (a, b) { return b.total.h - a.total.h; }).forEach(function (u) {
      var ras = Object.keys(u.ras).sort(), multi = ras.length > 1, t2 = u.total;
      var tr2 = h('tr', { cls: 'snr-u2' });
      [nm(u.id) + (multi ? ' · ' + ras.length + ' RA' : ''), Object.keys(u.owners).map(lab).join(', '), multi ? ras.length + ' RA' : efforts(u.id), fm(vh(t2)), fm(va(t2)), t2.h ? fm(t2.ah / t2.h * 100) + ' %' : '—', fm(t2.c), fm(t2.ac)].forEach(function (c, k) {
        tr2.appendChild(h('td', { cls: k > 2 ? 'n' : '', text: c }));
      });
      tb2.appendChild(tr2);
      if (multi) ras.forEach(function (rk) {
        var rm = u.ras[rk], a = res.assignById[rk], r2 = h('tr', { cls: 'snr-ra' });
        r2.appendChild(h('td', { style: 'padding-left:24px' }, [a ? h('a', { href: '/sn_plng_att_core_resource_assignment.do?sys_id=' + rk, target: '_blank', rel: 'noopener', text: a.number }) : document.createTextNode('(sans RA)')]));
        ['', raEffort(rk), fm(vh(rm)), fm(va(rm)), rm.h ? fm(rm.ah / rm.h * 100) + ' %' : '—', fm(rm.c), fm(rm.ac)].forEach(function (c, k) { r2.appendChild(h('td', { cls: k > 1 ? 'n' : '', text: c })); });
        tb2.appendChild(r2);
      });
    });
    body.appendChild(h('table', { cls: 'snr-t' }, [
      h('thead', null, [h('tr', null, ['Ressource', 'Projets', 'Assigné', 'Alloué (' + U + ')', 'Réel (' + U + ')', 'Réel / alloué', 'Coût alloué', 'Coût réel'].map(function (x) { return h('th', { text: x }); }))]),
      tb2
    ]));
    body.appendChild(h('p', { cls: 'snr-sm', text: 'Une ligne par personne, tous sous-projets confondus ; ses RA sont détaillées dessous quand elle en a plusieurs.' }));
    renderMonths(body, res, unit, U, nm, rerender);
    body.appendChild(h('p', { cls: 'snr-sm', text: 'Ressources ' + VER + ' · mode : ' + res.mode + ' · ' + new Date(res.ts).toLocaleString('fr-FR') + ' · lecture seule. Charge totale de la personne sur tous ses projets : voir l\'outil « Utilisateur ».' }));

    function csvRows() {
      return [['Projet', 'Ressource', 'Assigné', 'Alloué (' + U + ')', 'Réel (' + U + ')', 'Coût alloué', 'Coût réel']].concat(rowsOut);
    }
  }
  function renderGap(res) {
    var g = res.gapDiag, lines = [], T = { user: 'utilisateur', group: 'groupe', sans_assignation: 'sans assignation' };
    var ty = Object.keys(g.radByType).map(function (k) { var o = g.radByType[k]; return (T[k] || k) + ' ' + fm(o.h) + ' h alloué / ' + fm(o.ah) + ' h réel (' + o.n + ' lignes)'; });
    lines.push('Allocations quotidiennes du périmètre, par type d\'assignation : ' + (ty.length ? ty.join(' ; ') : 'illisible') + '. Seul le type « utilisateur » est compté dans les totaux.');
    var a = g.aggBy, tot = { alloc: a.racine.alloc + a.sousProjet.alloc + a.tache.alloc, act: a.racine.act + a.sousProjet.act + a.tache.act };
    lines.push('Agrégats mensuels du périmètre, par rattachement (alloué / réel) : racine ' + fm(a.racine.alloc) + ' / ' + fm(a.racine.act) + ' h ; sous-projets ' + fm(a.sousProjet.alloc) + ' / ' + fm(a.sousProjet.act) + ' h ; tâches ' + fm(a.tache.alloc) + ' / ' + fm(a.tache.act) + ' h. Le contrôle ne compare que ceux rattachés à la racine.');
    lines.push(Math.abs(res.total.h - tot.alloc) <= TOL
      ? 'En additionnant tous les rattachements, l\'alloué des agrégats (' + fm(tot.alloc) + ' h) concorde avec les allocations : l\'écart vient du rattachement des agrégats, pas des allocations.'
      : 'Même en additionnant tous les rattachements, les agrégats (' + fm(tot.alloc) + ' h alloué, ' + fm(tot.act) + ' h réel) ne concordent pas avec les allocations (' + fm(res.total.h) + ' h, ' + fm(res.total.ah) + ' h) : à chercher du côté des assignations (types, doublons) ou des agrégats eux-mêmes.');
    if (g.multiRA) lines.push(g.multiRA + ' couple(s) personne × tâche ont plusieurs RA : leurs heures s\'additionnent côté allocations.');
    if (g.error) lines.push('Lecture incomplète : ' + g.error);
    return h('div', { cls: 'snr-band warn' }, [h('b', { text: 'Diagnostic de l\'écart' })].concat(lines.map(function (l) { return h('div', { cls: 'snr-sm', text: l }); })));
  }
  function monthLabel(m) { return m.slice(5, 7) + '/' + m.slice(2, 4); }
  function getView() { try { return localStorage.getItem('snfus.res.view') === 'occ' ? 'occ' : 'proj'; } catch (e) { return 'proj'; } }
  function setView(v) { try { localStorage.setItem('snfus.res.view', v); } catch (e) { /* stockage indisponible */ } }
  function renderMonths(body, res, unit, U, nm, rerender) {
    var mo = res.monthly;
    body.appendChild(h('h3', { text: 'Par mois' }));
    if (!mo || !mo.months.length) { body.appendChild(h('p', { cls: 'snr-sm', text: res.monthlyError ? 'Indisponible.' : 'Aucune donnée mensuelle pour ce périmètre.' })); return; }
    var view = getView(), k = unit === 'jh' ? 1 / HPD : 1;
    var users = res.users.map(function (u) { return u.id; }).sort(function (a, b) { return nm(a).localeCompare(nm(b), 'fr'); });
    function projCell(u, m) { var x = mo.proj[u] && mo.proj[u][m]; return x ? x : { h: 0, ah: 0 }; }
    function rate(u, m) { var g = mo.glob && mo.glob[u] && mo.glob[u][m]; return g && g.cap > 0 ? g.alloc / g.cap : null; }
    function monthRows() {
      var out = [['Ressource', 'Mois', 'Projet alloué (h)', 'Projet réel (h)', 'Charge totale (h)', 'Capacité (h)', 'Taux']];
      users.forEach(function (u) {
        mo.months.forEach(function (m) {
          var p = projCell(u, m), g = mo.glob && mo.glob[u] && mo.glob[u][m], r = rate(u, m);
          out.push([nm(u), m, p.h, p.ah, g ? g.alloc : '', g ? g.cap : '', r == null ? '' : Math.round(r * 1000) / 10 + ' %']);
        });
      });
      return out;
    }
    body.appendChild(h('div', { cls: 'snr-tools' }, [
      h('span', { text: 'Vue :' }),
      h('button', { cls: 'snr-btn' + (view === 'proj' ? ' on' : ''), text: 'Part du projet (alloué / réel)', onclick: function () { setView('proj'); rerender(); } }),
      h('button', { cls: 'snr-btn' + (view === 'occ' ? ' on' : ''), text: 'Occupation globale (tous projets)', onclick: function () { setView('occ'); rerender(); } }),
      h('button', { cls: 'snr-btn', text: 'Exporter les mois (CSV)', onclick: function () { download('ressources-mois-' + res.scope.rootNumber + '.csv', csv(monthRows())); } })
    ]));
    var head = ['Ressource'].concat(mo.months.map(monthLabel)).concat([view === 'occ' ? 'Pic' : 'Total']);
    var rows = [];
    users.forEach(function (u) {
      var cells = [], tot = { h: 0, ah: 0 }, peak = null;
      mo.months.forEach(function (m) {
        var p = projCell(u, m); tot.h += p.h; tot.ah += p.ah;
        if (view === 'proj') cells.push({ t: p.h || p.ah ? fm(p.h * k) + ' / ' + fm(p.ah * k) : '' });
        else {
          var r = rate(u, m), g = mo.glob && mo.glob[u] && mo.glob[u][m];
          if (r != null) peak = peak == null ? r : Math.max(peak, r);
          cells.push({ t: r == null ? (mo.glob ? '—' : '') : Math.round(r * 100) + ' %', cls: r == null ? '' : (r > 1 + TOL / 100 ? 'snr-over' : r > 0.85 ? 'snr-hi' : ''),
            title: g ? 'Projet : ' + fm(p.h) + ' h · Charge totale : ' + fm(g.alloc) + ' h · Capacité : ' + fm(g.cap) + ' h' : '' });
        }
      });
      cells.push(view === 'proj' ? { t: fm(tot.h * k) + ' / ' + fm(tot.ah * k) } : { t: peak == null ? '—' : Math.round(peak * 100) + ' %', cls: peak != null && peak > 1 + TOL / 100 ? 'snr-over' : '' });
      rows.push({ name: nm(u), cells: cells });
    });
    if (view === 'proj') {
      var sums = mo.months.map(function (m) { var t = { h: 0, ah: 0 }; users.forEach(function (u) { var p = projCell(u, m); t.h += p.h; t.ah += p.ah; }); return t; });
      var all = sums.reduce(function (a, t) { return { h: a.h + t.h, ah: a.ah + t.ah }; }, { h: 0, ah: 0 });
      rows.push({ name: 'Total', tot: true, cells: sums.map(function (t) { return { t: fm(t.h * k) + ' / ' + fm(t.ah * k) }; }).concat([{ t: fm(all.h * k) + ' / ' + fm(all.ah * k) }]) });
    }
    var tb = h('tbody', null, rows.map(function (r) {
      return h('tr', r.tot ? { cls: 'snr-p' } : null, [h('td', { text: r.name })].concat(r.cells.map(function (c) { return h('td', { cls: 'n ' + (c.cls || ''), text: c.t, title: c.title || '' }); })));
    }));
    body.appendChild(h('div', { cls: 'snr-scroll' }, [h('table', { cls: 'snr-t' }, [h('thead', null, [h('tr', null, head.map(function (x) { return h('th', { text: x }); }))]), tb])]));
    body.appendChild(h('p', { cls: 'snr-sm', text: view === 'proj'
      ? 'Cellule = alloué / réel du projet, en ' + U + ' (source : ' + mo.source + ').'
      : 'Taux = (alloué tous projets + hors projet) / capacité du mois, agrégats mensuels de la personne ; rouge au-dessus de 100 %, orange au-dessus de 85 % ; survol = détail en heures. Sans capacité : « — ».' }));
  }
  function toggleRows(tb, g, tr) {
    var open = tr.querySelector('.snr-tg').textContent === '▾';
    tr.querySelector('.snr-tg').textContent = open ? '▸' : '▾';
    Array.prototype.forEach.call(tb.querySelectorAll('tr[data-g="' + g + '"]'), function (r) { r.style.display = open ? 'none' : ''; });
  }
  function toggleAll(body, open) {
    Array.prototype.forEach.call(body.querySelectorAll('tr.snr-p'), function (tr) {
      var tg = tr.querySelector('.snr-tg');
      if (tg && tg.textContent.trim() && (tg.textContent === '▾') !== open) toggleRows(tr.parentNode, tr.getAttribute('data-p'), tr);
    });
  }

  var CSS = '#' + ID + '{position:fixed;inset:0;z-index:2147483647;background:rgba(15,23,42,.55);display:flex;align-items:flex-start;justify-content:center;font:13px/1.4 system-ui,Segoe UI,Arial,sans-serif;color:#111827}' +
    '#' + ID + ' .snr-box{background:#fff;margin:24px;max-width:1180px;width:100%;max-height:calc(100vh - 48px);overflow:auto;border-radius:8px;box-shadow:0 10px 40px rgba(0,0,0,.35)}' +
    '#' + ID + ' .snr-hd{position:sticky;top:0;background:#fff;border-bottom:1px solid #E5E7EB;padding:10px 16px;display:flex;gap:10px;align-items:center;z-index:2}' +
    '#' + ID + ' .snr-hd b{font-size:15px;flex:1}#' + ID + ' .snr-bd{padding:8px 16px 16px}' +
    '#' + ID + ' h3{margin:16px 0 6px;font-size:13px;text-transform:uppercase;letter-spacing:.04em;color:#374151}' +
    '#' + ID + ' .snr-btn{border:1px solid #6366F1;color:#4338CA;background:#EEF2FF;border-radius:5px;padding:4px 10px;cursor:pointer;font-size:12px}#' + ID + ' .snr-btn.on{background:#4338CA;color:#fff}' +
    '#' + ID + ' .snr-tools{display:flex;gap:6px;align-items:center;margin-top:10px;flex-wrap:wrap}' +
    '#' + ID + ' .snr-band{border-left:4px solid #9CA3AF;background:#F3F4F6;padding:8px 12px;border-radius:4px;margin-top:8px}' +
    '#' + ID + ' .snr-band.ok{border-color:#16A34A;background:#F0FDF4}#' + ID + ' .snr-band.warn{border-color:#D97706;background:#FFFBEB}#' + ID + ' .snr-band.info{border-color:#2563EB;background:#EFF6FF}' +
    '#' + ID + ' .snr-sm{font-size:11px;color:#4B5563;margin:4px 0}' +
    '#' + ID + ' .snr-t{border-collapse:collapse;width:100%;margin-top:4px}#' + ID + ' .snr-t th,#' + ID + ' .snr-t td{border-bottom:1px solid #E5E7EB;padding:3px 8px;text-align:left;font-size:12px;white-space:pre}' +
    '#' + ID + ' .snr-t th{background:#F9FAFB;position:sticky;top:44px}#' + ID + ' .snr-t td.n{text-align:right;font-variant-numeric:tabular-nums}' +
    '#' + ID + ' tr.snr-p td{font-weight:700;background:#F9FAFB}#' + ID + ' .snr-tg{cursor:pointer;display:inline-block;width:12px}#' + ID + ' a{color:#4338CA}#' + ID + ' .snr-scroll{overflow-x:auto}#' + ID + ' td.snr-over{background:#FEE2E2;color:#B91C1C;font-weight:700}#' + ID + ' td.snr-hi{background:#FEF3C7}#' + ID + ' .snr-scroll .snr-t th{position:static}#' + ID + ' tr.snr-ra td{color:#4B5563;font-size:11px;background:#FCFCFD}' +
    '#' + ID + '.snr-emb{position:static;inset:auto;z-index:auto;background:transparent;display:block;width:100%;flex:0 0 auto}#' + ID + '.snr-emb .snr-box{margin:0;max-width:none;max-height:none;overflow:visible;border-radius:0;box-shadow:none}';

  if (!document.getElementById(CSSID)) document.head.appendChild(h('style', { id: CSSID, text: CSS }));
  var statusEl = h('span', { cls: 'snr-sm', text: '' });
  var bodyEl = h('div', { cls: 'snr-bd' });
  var ov = h('div', { id: ID });
  function close() { ov.remove(); var s0 = document.getElementById(CSSID); if (s0) s0.remove(); document.removeEventListener('keydown', onKey, true); }
  function onKey(e) { if (e.key === 'Escape') close(); }
  ov._close = close;
  if (!emb) {
    document.addEventListener('keydown', onKey, true);
    ov.addEventListener('mousedown', function (e) { if (e.target === ov) close(); });
  }

  var cache = window._snfusResCache || (window._snfusResCache = {});
  async function run(force, mode) {
    var nodes = window._snfusNodes;
    bodyEl.textContent = '';
    if (!nodes || !Object.keys(nodes).length) { bodyEl.appendChild(h('p', { text: 'Chargez d\'abord la hiérarchie du projet.' })); return; }
    var sc = buildScope(nodes);
    if (!sc) { bodyEl.appendChild(h('p', { text: 'Projet racine introuvable dans la hiérarchie chargée.' })); return; }
    var again = function () { render(bodyEl, cache[sc.root], again); };
    if (!force && cache[sc.root]) { again(); statusEl.textContent = 'résultat en cache'; return; }
    bodyEl.appendChild(h('p', { text: 'Analyse en cours…' }));
    var t0 = Date.now(), io = realIO(statusEl);
    try {
      var res = await analyze(nodes, io, { force: mode });
      cache[sc.root] = res; again();
      statusEl.textContent = io.calls() + ' requêtes · ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s';
      console.debug('[snfus res]', io.calls(), 'requêtes', Date.now() - t0, 'ms', res.mode);
    } catch (e) {
      bodyEl.textContent = '';
      bodyEl.appendChild(h('p', { text: 'Erreur : ' + (e && e.message ? e.message : e) }));
      console.error('[snfus res]', e);
    }
  }
  ov.appendChild(h('div', { cls: 'snr-box' }, [
    h('div', { cls: 'snr-hd' }, [h('b', { text: 'Ressources du projet ' + VER }), statusEl,
      h('button', { cls: 'snr-btn', text: 'Recalculer', onclick: function () { run(true); } }),
      h('button', { cls: 'snr-btn', text: 'Forcer ligne à ligne', onclick: function () { run(true, 'rows'); } }),
      emb ? null : h('button', { cls: 'snr-btn', text: 'Fermer', onclick: close })]),
    bodyEl
  ]));
  if (emb) { window.snfusSetTab('ordy'); tabEl.innerHTML = ''; ov.className = 'snr-emb'; tabEl.appendChild(ov); }
  else document.body.appendChild(ov);
  run(false);
})();
