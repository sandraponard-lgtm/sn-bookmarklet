/* sn-user-resources — Utilisateur (refonte sur le modèle de Project Navigator)
 * Source lisible ; le fichier servi est sn-user-resources.js (minifié : npm run build ou voir CONTEXT.md). */
(function () {
  'use strict';
  var VER = 'v2026-11-30.5';
  var ID = 'snus-overlay', CSSID = 'snus-style', LS = 'snus.v1';
  var old = document.getElementById(ID);
  if (old) { old._close && old._close(); return; }

  /* ---------- Utilitaires ---------- */
  var NF = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  var NF0 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
  var HEX32 = /^[0-9a-f]{32}$/i;
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function pd(s) { var a = s.split('-'); return new Date(+a[0], +a[1] - 1, +a[2]); }
  function addD(d, n) { var x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; }
  function mondayOf(d) { return addD(d, -((d.getDay() + 6) % 7)); }
  function frDate(s) { return s ? s.split('-').reverse().join('-') : ''; }
  function num(v) { var x = parseFloat(v); return isNaN(x) ? 0 : x; }
  function enc(s) { return encodeURIComponent(s); }
  function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      if (k === 'text') e.textContent = attrs[k];
      else if (k === 'cls') e.className = attrs[k];
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] != null) e.setAttribute(k, attrs[k]);
    }
    (kids || []).forEach(function (c) { if (c != null) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }
  function sv(o) { return o && typeof o === 'object' ? (o.value == null ? '' : String(o.value)) : (o == null ? '' : String(o)); }
  function dv(o) { return o && typeof o === 'object' ? (o.display_value == null ? '' : String(o.display_value)) : (o == null ? '' : String(o)); }

  /* ---------- Préférences (localStorage, jamais bloquant) ---------- */
  var P = { tab: 'ov', gran: 'm', sorts: {}, preset: 'cur', from: '', to: '', unit: 'h', costs: true, force: false, hm: 'p' };
  try { var raw = localStorage.getItem(LS); if (raw) Object.assign(P, JSON.parse(raw)); } catch (e) {}
  function save() { try { localStorage.setItem(LS, JSON.stringify(P)); } catch (e) {} }

  /* ---------- Authentification et détection ---------- */
  function wins() {
    var w = [window];
    try {
      var f = (function find(root, sel) {
        var r = root.querySelector(sel); if (r) return r;
        var all = root.querySelectorAll('*');
        for (var i = 0; i < all.length; i++) { var s = all[i].shadowRoot; if (s && (r = find(s, sel))) return r; }
        return null;
      })(document, 'iframe#gsft_main');
      if (f && f.contentWindow && f.contentWindow.location.href) w.unshift(f.contentWindow);
    } catch (e) {}
    try { w.push(window.top); } catch (e) {}
    return w;
  }
  var TOKEN = '';
  wins().forEach(function (w) { try { if (!TOKEN && w.g_ck) TOKEN = w.g_ck; } catch (e) {} });

  function detectUser() {
    var ws = wins();
    for (var i = 0; i < ws.length; i++) {
      var w = ws[i];
      try {
        var gf = w.g_form;
        if (gf && gf.getTableName && gf.getTableName() === 'sys_user') { var id = gf.getUniqueValue(); if (HEX32.test(id)) return id; }
      } catch (e) {}
      try {
        var u = w.location.href;
        for (var k = 0; k < 3; k++) {
          var m = u.match(/sys_user\.do\?(?:[^#]*&)?sys_id=([0-9a-f]{32})/i) || u.match(/sys_user\.do\/([0-9a-f]{32})/i) || u.match(/\/sys_user\/([0-9a-f]{32})/i);
          if (m) return m[1];
          try { u = decodeURIComponent(u); } catch (e) { break; }
        }
      } catch (e) {}
    }
    return '';
  }

  /* ---------- Accès API : T() renvoie une Response ---------- */
  var REQ = 0;
  function T(url) {
    REQ++;
    return fetch(url, { credentials: 'same-origin', headers: { Accept: 'application/json', 'X-UserToken': TOKEN } });
  }
  async function J(url) {
    var r = await T(url), tx = await r.text(), j = null;
    try { j = JSON.parse(tx); } catch (e) {}
    if (!r.ok) {
      var m = j && j.error && j.error.message, er = new Error('HTTP ' + r.status + (m ? ' – ' + m : ''));
      er.status = r.status; throw er;
    }
    return { j: j || {}, total: +r.headers.get('X-Total-Count') || 0 };
  }
  var TBL = '/api/now/table/', EXC = '&sysparm_exclude_reference_link=true';
  var modeUsed = 'agrégation serveur', fallbackWhy = '';

  /* Lecture paginée (500/page, ^ORDERBYsys_id, 40 pages max) */
  async function rows(table, q, fields, disp) {
    var out = [], off = 0, partial = false;
    for (var p = 0; p < 40; p++) {
      var u = TBL + table + '?sysparm_query=' + enc((q ? q + '^' : '') + 'ORDERBYsys_id') + '&sysparm_limit=500&sysparm_offset=' + off +
        '&sysparm_fields=' + enc(fields.join(',')) + (disp ? '&sysparm_display_value=all' : '') + EXC;
      var r = (await J(u)).j.result || [];
      out = out.concat(r);
      if (r.length < 500) return { rows: out, partial: false };
      off += 500;
      if (p === 39) partial = true;
    }
    return { rows: out, partial: partial };
  }

  /* Agrégation : serveur d'abord, repli ligne à ligne ; résultat normalisé [{g:{champ:valeur}, count, sum:{champ:nombre}}] */
  async function agg(table, q, o) {
    o = o || {};
    var sums = o.sum || [], grp = o.group || [];
    if (!P.force) {
      try {
        var u = '/api/now/stats/' + table + '?sysparm_query=' + enc(q || '') + '&sysparm_count=true' +
          (sums.length ? '&sysparm_sum_fields=' + enc(sums.join(',')) : '') + (grp.length ? '&sysparm_group_by=' + enc(grp.join(',')) : '');
        var res = (await J(u)).j.result;
        var arr = Array.isArray(res) ? res : (res ? [res] : []);
        return arr.map(function (x) {
          var g = {}; (x.groupby_fields || []).forEach(function (f) { g[f.field] = f.value; });
          var s = {}, xs = (x.stats && x.stats.sum) || {}; sums.forEach(function (f) { s[f] = num(xs[f]); });
          return { g: g, count: num(x.stats && x.stats.count), sum: s };
        });
      } catch (e) { modeUsed = 'lecture ligne à ligne'; fallbackWhy = e.message; }
    } else { modeUsed = 'lecture ligne à ligne'; fallbackWhy = 'forcé'; }
    var rr = await rows(table, q, sums.concat(grp), false), map = {}, list = [];
    if (rr.partial) modeUsed += ' (partiel)';
    rr.rows.forEach(function (r) {
      var key = grp.map(function (f) { return sv(r[f]); }).join('|'), it = map[key];
      if (!it) { it = map[key] = { g: {}, count: 0, sum: {} }; grp.forEach(function (f) { it.g[f] = sv(r[f]); }); sums.forEach(function (f) { it.sum[f] = 0; }); list.push(it); }
      it.count++; sums.forEach(function (f) { it.sum[f] += num(sv(r[f])); });
    });
    return list;
  }
  /* Allocations quotidiennes : le réel (heures et coûts) des lignes sans projet (top_task vide = hors projet) n'est pas compté ;
     l'alloué reste complet. Le réel exclu est exposé dans list.hp pour affichage informatif. */
  async function aggRAD(q, o) {
    var r = await Promise.all([agg('resource_allocation_daily', q + '^top_taskISNOTEMPTY', o), agg('resource_allocation_daily', q + '^top_taskISEMPTY', o)]);
    var map = {}, list = [], hp = { a: 0, c: 0 };
    function add(x) {
      var k = JSON.stringify(x.g), it = map[k];
      if (!it) { it = map[k] = { g: x.g, count: 0, sum: {} }; list.push(it); }
      it.count += x.count; for (var f in x.sum) it.sum[f] = (it.sum[f] || 0) + x.sum[f];
    }
    r[0].forEach(add);
    r[1].forEach(function (x) { hp.a += x.sum.actual_hours || 0; hp.c += x.sum.actual_cost || 0; x.sum.actual_hours = 0; if ('actual_cost' in x.sum) x.sum.actual_cost = 0; add(x); });
    list.hp = hp; return list;
  }
  function tot(list, f) { return list.reduce(function (a, x) { return a + (f === 'count' ? x.count : (x.sum[f] || 0)); }, 0); }

  /* ---------- Période ---------- */
  function periodOf() {
    var t = new Date(), y = t.getFullYear(), m = t.getMonth(), a, b;
    if (P.preset === 'prev') { a = new Date(y, m - 1, 1); b = new Date(y, m, 0); }
    else if (P.preset === 'q') { var q0 = Math.floor(m / 3) * 3; a = new Date(y, q0, 1); b = new Date(y, q0 + 3, 0); }
    else if (P.preset === 'y') { a = new Date(y, 0, 1); b = new Date(y, 11, 31); }
    else if (P.preset === 'custom' && P.from && P.to && P.from <= P.to) { return { f: P.from, t: P.to }; }
    else { a = new Date(y, m, 1); b = new Date(y, m + 1, 0); }
    return { f: ymd(a), t: ymd(b) };
  }
  function monthsIn(f, t) {
    var out = [], d = pd(f); d = new Date(d.getFullYear(), d.getMonth(), 1);
    while (ymd(d) <= t) { out.push(ymd(d)); d = new Date(d.getFullYear(), d.getMonth() + 1, 1); }
    return out;
  }
  function monthAligned(f, t) {
    var a = pd(f), b = pd(t);
    return a.getDate() === 1 && new Date(b.getFullYear(), b.getMonth() + 1, 0).getDate() === b.getDate();
  }

  /* ---------- État ---------- */
  var S = { uid: '', user: null, data: null, cache: {}, tab: P.tab, rel: null };
  var CAT_ALLOC = ['non_project_time', 'project_allocated'];

  /* ---------- Chargement des données de la vue d'ensemble ---------- */
  async function loadOverview(uid, per) {
    var key = [uid, 'ov', per.f, per.t, P.force].join('|');
    if (S.cache[key]) return S.cache[key];
    var t0 = performance.now(), r0 = REQ, U = 'user=' + uid;
    var wkF = ymd(addD(pd(per.f), -6)), wkT = ymd(addD(pd(per.t), 6)), moF = per.f.slice(0, 7) + '-01';
    var res = await Promise.all([
      J(TBL + 'sys_user/' + uid + '?sysparm_fields=name,user_name,email,title,manager,department,active&sysparm_display_value=all' + EXC),
      J(TBL + 'sys_user_grmember?sysparm_query=' + enc(U) + '&sysparm_fields=group&sysparm_display_value=all&sysparm_limit=100' + EXC),
      rows('sn_plng_att_core_resource_assignment', 'user_resource=' + uid + '^assignment_type=user^start_date<=' + per.t + '^end_date>=' + per.f, ['role', 'sys_id'], true),
      agg('resource_allocation', 'resource_assignment.user_resource=' + uid + '^start_date<=' + per.t + '^end_date>=' + per.f, {}),
      aggRAD(U + '^date>=' + per.f + '^date<=' + per.t, { sum: ['hours', 'actual_hours', 'allocated_cost', 'actual_cost'], group: ['date', 'type'] }),
      agg('resource_allocation_daily', U + '^date>=' + wkF + '^date<=' + wkT + '^top_taskISNOTEMPTY', { sum: ['actual_hours'] }),
      agg('time_card', U + '^week_starts_on>=' + wkF + '^week_starts_on<=' + per.t, { sum: ['total'], group: ['state'] }),
      agg('resource_aggregate_monthly', U + '^month_starts_on>=' + moF + '^month_starts_on<=' + per.t, { sum: ['hours'], group: ['month_starts_on', 'category'] }),
      agg('resource_aggregate_weekly', U + '^week_starts_on>=' + wkF + '^week_starts_on<=' + per.t, {}),
      agg('time_card', U + '^week_starts_on>=' + wkF + '^week_starts_on<=' + per.t + '^top_taskISNOTEMPTY^ORtaskISNOTEMPTY', { sum: ['total'], group: ['state'] })
    ]);
    var u = res[0].j.result || {};
    var groups = (res[1].j.result || []).map(function (x) { return dv(x.group); }).filter(Boolean);
    var roles = {}; res[2].rows.forEach(function (x) { var r = dv(x.role); if (r) roles[r] = 1; });
    var d = {
      uid: uid,
      user: { name: dv(u.name), login: sv(u.user_name), email: sv(u.email), title: sv(u.title), manager: dv(u.manager), dept: dv(u.department), active: sv(u.active) },
      groups: groups, roles: Object.keys(roles),
      cnt: { ra: res[2].rows.length, rl: tot(res[3], 'count'), rad: tot(res[4], 'count'), tc: tot(res[6], 'count'), ag: tot(res[7], 'count') + tot(res[8], 'count') },
      rad: res[4], radActWk: tot(res[5], 'actual_hours'), tc: res[6], tcP: res[9], aggM: res[7], per: per,
      ms: Math.round(performance.now() - t0), req: REQ - r0
    };
    console.debug('[snus] aperçu : ' + d.req + ' requêtes, ' + d.ms + ' ms, mode ' + modeUsed);
    S.cache[key] = d; return d;
  }

  /* ---------- Rendu : composants ---------- */
  function fH(hrs) { return P.unit === 'j' ? NF.format(hrs / 8) + ' j' : NF.format(hrs) + ' h'; }
  /* Infobulles « i » : comment chaque chiffre est obtenu */
  var TIPEL = null, TIPPIN = null;
  function tipBox() { if (!TIPEL || !TIPEL.isConnected) { TIPEL = h('div', { id: 'snus-tip', role: 'tooltip' }); ov.appendChild(TIPEL); } return TIPEL; }
  function tipShow(el, t) {
    var b = tipBox(); b.textContent = t; b.style.display = 'block';
    var r = el.getBoundingClientRect(), w = b.offsetWidth, hh = b.offsetHeight, x = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), innerWidth - w - 8), y = r.bottom + 8;
    if (y + hh > innerHeight - 8) y = Math.max(8, r.top - hh - 8);
    b.style.left = x + 'px'; b.style.top = y + 'px';
  }
  function tipHide() { if (TIPEL) TIPEL.style.display = 'none'; TIPPIN = null; }
  function ii(t) {
    var e = h('span', { cls: 'ii', 'aria-label': t, tabindex: '0', role: 'img', text: 'i' });
    e.addEventListener('mouseenter', function () { if (!TIPPIN) tipShow(e, t); });
    e.addEventListener('mouseleave', function () { if (TIPPIN !== e) tipHide(); });
    e.addEventListener('focus', function () { tipShow(e, t); });
    e.addEventListener('blur', function () { if (TIPPIN !== e) tipHide(); });
    e.addEventListener('click', function (ev) { ev.stopPropagation(); if (TIPPIN === e) tipHide(); else { TIPPIN = e; tipShow(e, t); } });
    return e;
  }
  var U1 = ' Heures, ou jours-homme (1 j = 8 h) selon le bouton Unité.';
  var NOP = ' Les lignes sans projet ne sont pas comptées.';
  var BASE = 'Ce à quoi la time card est comparée : la tâche, ou le projet si la carte n’a pas de tâche ; « hors projet » pour une carte sans projet ni tâche (absence…), qui n’est pas comparée.';
  var TIPS = {
    'mois|Capacité': 'Somme des agrégats mensuels (resource_aggregate_monthly) de catégorie « capacity » pour ce mois.' + U1,
    'mois|Alloué': 'Somme des heures allouées (hours) des allocations quotidiennes (resource_allocation_daily) de ce mois, lues ligne à ligne.' + U1,
    'mois|Réel': 'Somme des heures réelles (actual_hours) des allocations quotidiennes de ce mois.' + NOP + U1,
    'mois|Occupation': 'Alloué ÷ Capacité × 100. Calculé seulement pour un mois entier compris dans la période et avec une capacité > 0 ; rouge au-dessus de 100 %.',
    'mois|Agrégat alloué': 'Somme des agrégats mensuels de catégories « non_project_time » et « project_allocated » pour ce mois.' + U1,
    'mois|Écart (agrégat − alloc.)': 'Agrégat alloué − Alloué. ✓ si égal ; négatif = il manque de l’alloué dans les agrégats. « — » pour un mois partiel ou sans agrégat.' + U1,
    'mois|Coût alloué': 'Somme de allocated_cost des allocations quotidiennes du mois, dans la devise du rate model.',
    'mois|Coût réel': 'Somme de actual_cost des allocations quotidiennes du mois, dans la devise du rate model.' + NOP,
    'assignations|Effort': 'Champ « effort » de l’assignation, tel que saisi (non converti) ; voir Type d’effort.',
    'assignations|Alloué': 'Somme des heures allouées des allocations quotidiennes de l’allocation liée à cette assignation, sur la période.' + U1,
    'assignations|Réel': 'Somme de actual_hours des allocations quotidiennes de l’allocation liée à cette assignation, sur la période.' + NOP + U1,
    'allocations|Σ Alloué': 'Somme des colonnes de périodes : heures allouées (hours) de cette allocation sur la période.' + U1,
    'allocations|Σ Réel': 'Somme de actual_hours des allocations quotidiennes de cette allocation, sur la période.' + NOP + U1,
    'time-cards|Semaine': 'Premier jour de la semaine de la time card (week_starts_on) ; peut être un dimanche. La semaine couvre 7 jours à partir de cette date.',
    'time-cards|Total': 'Champ « total » de la time card (somme des 7 jours).' + U1,
    'time-cards|État': 'Pending, Submitted, Approved, Processed, Rejected ou Recalled. L’Écart n’est calculé que pour Approved et Processed.',
    'time-cards|Réel alloc.': 'Somme de actual_hours des allocations quotidiennes de l’utilisateur sur les 7 jours à partir de « Semaine », pour la même tâche (ou le même projet si la carte n’a pas de tâche). « — » pour une carte hors projet. Le montant ouvre la liste classique correspondante.' + U1,
    'time-cards|Lignes': 'Nombre de lignes d’allocations quotidiennes (avec du réel) qui composent le Réel alloc.',
    'time-cards|Base': BASE,
    'time-cards|Écart': 'Total − Réel alloc. (Approved / Processed seulement). ✓ si égal ; « — » pour une carte non approuvée ou hors projet.' + U1,
    'time-cards-quotidien|Heures': 'Champ time_worked de la table time_card_daily pour ce jour.' + U1,
    'time-cards-quotidien|Jour de la carte': 'Valeur du même jour de la semaine dans la time card (champs monday…sunday) ; en rouge si elle diffère de Heures.' + U1,
    'time-cards-quotidien|Réel alloc.': 'actual_hours des allocations quotidiennes de ce jour, pour la même tâche (ou le même projet si la carte n’a pas de tâche) ; « — » pour une carte hors projet.' + U1,
    'time-cards-quotidien|Base': BASE,
    'time-cards-quotidien|Écart': 'Heures − Réel alloc. du jour (Approved / Processed seulement). ✓ si égal.' + U1,
    'allocations-quotidiennes|Type': 'project_work (travail de projet) ou ktlo (activité courante, hors projet).',
    'allocations-quotidiennes|Alloué': 'Champ hours de la ligne quotidienne.' + U1,
    'allocations-quotidiennes|Réel': 'Champ actual_hours de la ligne ; 0 pour une ligne sans projet (non comptée).' + U1,
    'allocations-quotidiennes|Taux horaire': 'Champ allocated_hourly_rate de la ligne (devise du rate model).',
    'allocations-quotidiennes|Coût alloué': 'Champ allocated_cost de la ligne.',
    'allocations-quotidiennes|Coût réel': 'Champ actual_cost de la ligne ; 0 pour une ligne sans projet.',
    'agregats|Capacité': 'Agrégats de catégorie « capacity » de la période (resource_aggregate_monthly ou weekly).' + U1,
    'agregats|Disponibilité': 'Agrégats de catégorie « availability » de la période.' + U1,
    'agregats|Alloué agrégat': 'Agrégats de catégories « non_project_time » et « project_allocated ».' + U1,
    'agregats|Réel agrégat': 'Agrégats de catégorie « project_actual » (réel de projet). « — » = aucune ligne d’agrégat, ce qui n’est pas 0.' + U1,
    'agregats|Occupation': 'Alloué agrégat ÷ Capacité × 100.',
    'agregats|Utilisation': 'Somme du champ « utilization » des agrégats de catégorie « availability ».',
    'agregats|Alloué alloc.': 'Somme de hours des allocations quotidiennes sur la même période.' + U1,
    'agregats|Écart alloué': 'Alloué agrégat − Alloué alloc. ✓ si égal ; négatif = il manque de l’alloué dans les agrégats.' + U1,
    'agregats|Réel alloc.': 'Somme de actual_hours des allocations quotidiennes sur la même période.' + NOP + U1,
    'agregats|Écart réel': 'Réel agrégat − Réel alloc. ✓ si égal ; négatif = il manque du réel dans les agrégats.' + U1
  };
  var DL_TIP = 'Heures saisies ce jour de la semaine dans la time card (champs monday…sunday).' + U1;
  function tipOf(name, label) {
    var l = String(label).replace(/ \((h|j)\)$/, ''), t = TIPS[name + '|' + l];
    if (!t && name === 'time-cards' && ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'].indexOf(l) >= 0) t = DL_TIP;
    return t || '';
  }
  function tile(label, value, sub, cls, tip) {
    return h('div', { cls: 'tile ' + (cls || '') }, [h('div', { cls: 'tl' }, [label, tip ? ii(tip) : null]), h('div', { cls: 'tv', text: value }), sub ? h('div', { cls: 'ts', text: sub }) : null]);
  }
  function listLink(tbl, q) { return '/' + tbl + '_list.do?sysparm_query=' + enc(q); }
  function link(text, href, cls) { return h('a', { cls: cls || 'ql', href: href, target: '_blank', rel: 'noopener', text: text }); }

  var TABS = [
    { k: 'ov', t: 'Vue d’ensemble', c: '#3758F9' },
    { k: 'ra', t: 'Assignations', c: '#8B5CF6', cnt: 'ra' },
    { k: 'rl', t: 'Allocations', c: '#8B5CF6', cnt: 'rl' },
    { k: 'tc', t: 'Time cards', c: '#0EA5E9', cnt: 'tc' },
    { k: 'ag', t: 'Agrégats', c: '#8B5CF6', cnt: 'ag' }
  ];
  function quickLinks(k, uid, per) {
    var L = [];
    if (k === 'ra') L = [['Resource Assignments', listLink('sn_plng_att_core_resource_assignment', 'user_resource=' + uid)], ['Resource Plans (groupe)', listLink('resource_plan', 'user_resource=' + uid)]];
    if (k === 'rl') L = [['Resource Allocation', listLink('resource_allocation', 'resource_assignment.user_resource=' + uid)], ['Resource Allocation Daily (période)', listLink('resource_allocation_daily', 'user=' + uid + '^date>=' + per.f + '^date<=' + per.t)]];
    if (k === 'tc') L = [['Time Card', listLink('time_card', 'user=' + uid)], ['Time Card Daily', listLink('time_card_daily', 'time_card.user=' + uid)]];
    if (k === 'ag') L = [['Aggregate Monthly', listLink('resource_aggregate_monthly', 'user=' + uid)], ['Aggregate Weekly', listLink('resource_aggregate_weekly', 'user=' + uid)]];
    return L.map(function (x) { return link(x[0] + ' ↗', x[1]); });
  }

  function heatmap(d, mode) {
    var per = d.per, byDay = {}, today = ymd(new Date());
    d.rad.forEach(function (x) { var k = x.g.date; byDay[k] = byDay[k] || { h: 0, r: 0 }; byDay[k].h += x.sum.hours; byDay[k].r += x.sum.actual_hours; });
    var wrap = h('div', { cls: 'hm' });
    ['L', 'M', 'M', 'J', 'V', 'S', 'D'].forEach(function (x) { wrap.appendChild(h('div', { cls: 'hmh', text: x })); });
    var cur = mondayOf(pd(per.f)), end = addD(mondayOf(pd(per.t)), 6);
    for (; cur <= end; cur = addD(cur, 1)) {
      var k = ymd(cur), v = byDay[k] || { h: 0, r: 0 }, inP = k >= per.f && k <= per.t, past = k <= today, e = v.r - v.h, hasE = past && (v.h || v.r), cl, val = '';
      if (mode === 'e') { cl = hasE ? (Math.abs(e) < 0.005 ? ' ok' : e < 0 ? ' under' : ' over') : ''; val = hasE ? (Math.abs(e) < 0.005 ? '✓' : (e > 0 ? '+' : '') + fN(e)) : ''; }
      else { var hr = mode === 'r' ? v.r : v.h; cl = hr > 8 ? ' over' : hr > 4 ? ' l3' : hr > 0 ? (hr > 2 ? ' l2' : ' l1') : ''; val = hr ? fN(hr) : ''; }
      var tip = frDate(k) + ' : planifié ' + fH(v.h) + ' · réalisé ' + fH(v.r) + (hasE ? ' · écart ' + (e > 0 ? '+' : '') + fH(e) : past ? '' : ' (à venir)');
      wrap.appendChild(h('div', { cls: 'hc' + (inP ? '' : ' out') + cl + ((cur.getDay() + 6) % 7 > 4 ? ' we' : ''), title: tip }, [h('span', { cls: 'hd', text: String(cur.getDate()) }), h('span', { cls: 'hv', text: val })]));
    }
    return wrap;
  }
  var HM_LEG = { p: 'Gris : rien · bleu : 0–2 h, 2–4 h, 4–8 h · rouge : plus de 8 h planifiées', r: 'Gris : rien · bleu : 0–2 h, 2–4 h, 4–8 h · rouge : plus de 8 h réalisées', e: 'Écart = réalisé − planifié (jours passés uniquement) · vert : ✓ conforme · orange : moins réalisé que planifié · rouge : plus réalisé que planifié' };
  function heatCard(d) {
    var box = h('div'), bar = h('div', { cls: 'tools' });
    function draw() {
      box.innerHTML = ''; bar.innerHTML = '';
      [['p', 'Planifié'], ['r', 'Réalisé'], ['e', 'Écart']].forEach(function (m) { bar.appendChild(h('button', { cls: 'btn sm ' + (P.hm === m[0] ? 'on' : 'sec'), text: m[1], onclick: function () { P.hm = m[0]; save(); draw(); } })); });
      box.appendChild(heatmap(d, P.hm));
      box.appendChild(h('div', { cls: 'mt', text: HM_LEG[P.hm] + '. Planifié = heures allouées ; réalisé = heures réelles (actual_hours) des allocations quotidiennes ; l’infobulle donne les trois valeurs.' }));
    }
    draw();
    return [bar, box];
  }

  function monthRows(d) {
    var per = d.per, cap = {}, al = {}, radM = {}, radA = {}, radC = {}, radAC = {};
    d.aggM.forEach(function (x) { var m = x.g.month_starts_on, c = x.g.category; if (c === 'capacity') cap[m] = (cap[m] || 0) + x.sum.hours; if (CAT_ALLOC.indexOf(c) >= 0) al[m] = (al[m] || 0) + x.sum.hours; });
    d.rad.forEach(function (x) { var m = x.g.date.slice(0, 7) + '-01'; radM[m] = (radM[m] || 0) + x.sum.hours; radA[m] = (radA[m] || 0) + x.sum.actual_hours; radC[m] = (radC[m] || 0) + x.sum.allocated_cost; radAC[m] = (radAC[m] || 0) + x.sum.actual_cost; });
    return monthsIn(per.f, per.t).map(function (m) {
      var last = ymd(new Date(pd(m).getFullYear(), pd(m).getMonth() + 1, 0)), full = m >= per.f && last <= per.t;
      return { m: m, full: full, cap: cap[m] || 0, hasCap: cap[m] != null, al: radM[m] || 0, ac: radA[m] || 0, cAl: radC[m] || 0, cAc: radAC[m] || 0, aggAl: al[m], hasAgg: al[m] != null };
    });
  }

  function alerts(d, mrs) {
    var A = [];
    mrs.forEach(function (r) { if (r.full && r.hasCap && r.cap > 0 && r.al > r.cap + 0.005) A.push(['err', 'Surallocation ' + r.m.slice(0, 7).split('-').reverse().join('-') + ' : ' + fH(r.al) + ' alloués pour ' + fH(r.cap) + ' de capacité']); });
    var byDay = {}; d.rad.forEach(function (x) { byDay[x.g.date] = (byDay[x.g.date] || 0) + x.sum.hours; });
    var over = Object.keys(byDay).filter(function (k) { return byDay[k] > 8.005; }).length;
    if (over) A.push(['warn', over + ' jour(s) avec plus de 8 h allouées sur la période']);
    var st = {}; d.tc.forEach(function (x) { st[x.g.state] = x; });
    [['Rejected', 'rejetée(s)', 'err'], ['Pending', 'en attente de soumission (Pending)', 'warn'], ['Submitted', 'soumise(s), en attente d’approbation', 'warn'], ['Recalled', 'rappelée(s)', 'warn']].forEach(function (s) {
      if (st[s[0]] && st[s[0]].count) A.push([s[2], st[s[0]].count + ' time card(s) ' + s[1] + ' (' + fH(st[s[0]].sum.total) + ')']);
    });
    function apprOf(L) { var a = 0; L.forEach(function (x) { if (x.g.state === 'Approved' || x.g.state === 'Processed') a += x.sum.total; }); return a; }
    var appr = apprOf(d.tcP), apprAll = apprOf(d.tc), noPrj = apprAll - appr;
    if (Math.abs(appr - d.radActWk) > 0.005 && (appr || d.radActWk)) A.push(['warn', 'Écart time cards approuvées (avec projet ou tâche) / heures réelles des allocations (semaines entières) : ' + fH(appr) + ' vs ' + fH(d.radActWk) + (noPrj > 0.005 ? ' · ' + fH(noPrj) + ' de time cards approuvées hors projet (absences…) non comptées' : '')]);
    return A;
  }

  /* Test de fiabilité des agrégats (historique complet) */
  async function reliability(uid) {
    var U = 'user=' + uid, r0 = REQ;
    var r = await Promise.all([
      aggRAD(U, { sum: ['hours', 'actual_hours'], group: ['date', 'type'] }),
      agg('resource_aggregate_monthly', U, { sum: ['hours'], group: ['month_starts_on', 'category'] }),
      agg('resource_aggregate_weekly', U, { sum: ['hours'], group: ['category'] }),
      J(TBL + 'resource_aggregate_monthly?sysparm_query=' + enc(U + '^ORDERBYDESCsys_updated_on') + '&sysparm_limit=1&sysparm_fields=sys_updated_on' + EXC),
      J(TBL + 'resource_allocation_daily?sysparm_query=' + enc(U + '^ORDERBYDESCsys_updated_on') + '&sysparm_limit=1&sysparm_fields=sys_updated_on' + EXC)
    ]);
    var M = {}, i;
    function mo(m) { return M[m] || (M[m] = { m: m, pw: 0, ot: 0, ra: 0, aPa: 0, aNp: 0, aAct: 0 }); }
    r[0].forEach(function (x) { var m = mo(x.g.date.slice(0, 7) + '-01'); if (x.g.type === 'project_work') m.pw += x.sum.hours; else m.ot += x.sum.hours; m.ra += x.sum.actual_hours; });
    r[1].forEach(function (x) { var m = mo(x.g.month_starts_on); if (x.g.category === 'project_allocated') m.aPa += x.sum.hours; else if (x.g.category === 'non_project_time') m.aNp += x.sum.hours; else if (x.g.category === 'project_actual') m.aAct += x.sum.hours; });
    var list = Object.keys(M).sort().map(function (k) { return M[k]; });
    list.forEach(function (m) {
      m.dAl = (m.aPa + m.aNp) - (m.pw + m.ot); m.dAct = m.aAct - m.ra;
      m.ok = Math.abs(m.dAl) < 0.01 && Math.abs(m.dAct) < 0.01;
    });
    var wk = {}; r[2].forEach(function (x) { wk[x.g.category] = x.sum.hours; });
    var mAl = list.reduce(function (a, m) { return a + m.aPa + m.aNp; }, 0), wAl = (wk.project_allocated || 0) + (wk.non_project_time || 0);
    return {
      list: list, nok: list.filter(function (m) { return m.ok; }).length, wkDiff: wAl - mAl,
      aggUpd: ((r[3].j.result || [])[0] || {}).sys_updated_on || '', radUpd: ((r[4].j.result || [])[0] || {}).sys_updated_on || '', req: REQ - r0
    };
  }

  function renderOverview(box, d) {
    var per = d.per, mrs = monthRows(d), aligned = monthAligned(per.f, per.t);
    var cap = mrs.reduce(function (a, r) { return a + r.cap; }, 0), hasCap = mrs.some(function (r) { return r.hasCap; });
    var al = tot(d.rad, 'hours'), ac = tot(d.rad, 'actual_hours'), cAl = tot(d.rad, 'allocated_cost'), cAc = tot(d.rad, 'actual_cost');
    var occ = hasCap && cap > 0 && aligned ? al / cap * 100 : null;

    var u = d.user;
    box.appendChild(h('div', { cls: 'card id' }, [
      h('div', { cls: 'idn', text: u.name || d.uid }),
      h('div', { cls: 'ids', text: [u.title, u.dept, u.email].filter(Boolean).join(' · ') }),
      h('div', { cls: 'idm' }, [
        u.manager ? h('span', { cls: 'chip', text: 'Manager : ' + u.manager }) : null,
        h('span', { cls: 'chip', text: 'Groupes : ' + (d.groups.length ? d.groups.join(', ') : '—') }),
        h('span', { cls: 'chip', text: 'Rôle(s) ressource : ' + (d.roles.length ? d.roles.join(', ') : '—') }),
        link('Fiche ↗', '/sys_user.do?sys_id=' + d.uid, 'ql')
      ])
    ]));

    var cn = h('div', { cls: 'tiles' });
    TABS.filter(function (x) { return x.cnt; }).forEach(function (x) {
      var t = tile(x.t, NF0.format(d.cnt[x.cnt]), x.k === 'ag' ? 'lignes (mensuel + hebdo)' : 'sur la période', 'click');
      t.style.borderTopColor = x.c; t.addEventListener('click', function () { setTab(x.k); });
      cn.appendChild(t);
    });
    box.appendChild(cn);

    var ks = h('div', { cls: 'tiles' }, [
      tile('Capacité', hasCap ? fH(cap) : 'n/d', hasCap ? (aligned ? 'agrégats mensuels' : 'mois entiers (période partielle)') : 'aucun agrégat sur la période', '', 'Somme des agrégats mensuels de catégorie « capacity » sur les mois couverts par la période.'),
      tile('Alloué', fH(al), 'allocations quotidiennes', '', 'Somme des heures allouées (hours) des allocations quotidiennes de la période.'),
      tile('Réel', fH(ac), 'heures réalisées', '', 'Somme des heures réelles (actual_hours) des allocations quotidiennes de la période.' + NOP),
      tile('Taux d’occupation', occ == null ? 'n/d' : NF.format(occ) + ' %', 'alloué / capacité', occ == null ? '' : occ > 100 ? 'bad' : occ >= 80 ? 'good' : '', 'Alloué ÷ Capacité × 100. Calculé seulement quand la période est composée de mois entiers et que la capacité est > 0 ; rouge au-dessus de 100 %, vert à partir de 80 %.')
    ]);
    if (P.costs) {
      ks.appendChild(tile('Coût alloué', NF.format(cAl), 'devise du rate model', '', 'Somme de allocated_cost des allocations quotidiennes de la période.'));
      ks.appendChild(tile('Coût réel', NF.format(cAc), 'devise du rate model', '', 'Somme de actual_cost des allocations quotidiennes de la période.' + NOP));
    }
    box.appendChild(ks);

    var A = alerts(d, mrs), ab = h('div', { cls: 'card' }, [h('div', { cls: 'ct', text: 'Alertes' })]);
    if (!A.length) ab.appendChild(h('div', { cls: 'al ok', text: '✓ Aucune alerte sur la période' }));
    A.forEach(function (a) { ab.appendChild(h('div', { cls: 'al ' + a[0], text: (a[0] === 'err' ? '● ' : '▲ ') + a[1] })); });
    var hp = d.rad.hp;
    if (hp && (hp.a > 0.005 || hp.c > 0.005)) ab.appendChild(h('div', { cls: 'mt', text: 'Réel hors projet non compté (lignes sans projet) : ' + fH(hp.a) + (P.costs ? ' · coût ' + NF.format(hp.c) : '') + '. Il est exclu du réel, des coûts réels et des écarts de tout le bookmarklet ; l’alloué reste complet.', title: 'Lien : lignes quotidiennes sans projet de la période' }), link('Voir ces lignes ↗', listLink('resource_allocation_daily', 'user=' + d.uid + '^date>=' + per.f + '^date<=' + per.t + '^top_taskISEMPTY^actual_hours>0')));
    box.appendChild(ab);

    var days = (pd(per.t) - pd(per.f)) / 864e5 + 1;
    var ld = h('div', { cls: 'card' }, [h('div', { cls: 'ct', text: 'Charge sur la période : planifié / réalisé / écart par jour' })]);
    if (days <= 92) heatCard(d).forEach(function (n) { ld.appendChild(n); });
    else ld.appendChild(h('div', { cls: 'mt', text: 'Période longue : voir le détail par mois ci-dessous.' }));
    var R2 = mrs.map(function (r) {
      var diff = r.hasAgg && r.full ? r.aggAl - r.al : null, o = r.full && r.hasCap && r.cap > 0 ? r.al / r.cap * 100 : null;
      var c = [C(r.m.slice(0, 7).split('-').reverse().join('-') + (r.full ? '' : ' (partiel)'), { d: r.m }), C(r.hasCap ? fN(r.cap) : '—', { n: r.hasCap ? r.cap : null }), C(fN(r.al), { n: r.al }), C(fN(r.ac), { n: r.ac }),
        C(o == null ? '—' : NF.format(o) + ' %', { n: o, cls: o != null && o > 100 ? 'bad' : '' }), C(r.hasAgg ? fN(r.aggAl) : '—', { n: r.hasAgg ? r.aggAl : null }),
        diff == null ? C('—') : Math.abs(diff) < 0.01 ? C('✓', { cls: 'good', n: 0 }) : C((diff > 0 ? '+' : '') + fN(diff), { cls: 'bad', n: diff })];
      if (P.costs) c.push(C(NF.format(r.cAl), { n: r.cAl }), C(NF.format(r.cAc), { n: r.cAc }));
      return { c: c, r: r };
    });
    var cols2 = ['Mois', 'Capacité' + uS(), 'Alloué' + uS(), 'Réel' + uS(), 'Occupation', 'Agrégat alloué' + uS(), 'Écart (agrégat − alloc.)' + uS()].concat(P.costs ? ['Coût alloué', 'Coût réel'] : []).map(function (x, i) { return { l: x, num: i > 0 }; });
    ld.appendChild(dtable({ name: 'mois', cols: cols2, rows: R2, totals: function (vis) {
      var a = 0, b2 = 0, c = 0, e = 0, f = 0, g = 0; vis.forEach(function (x) { a += x.r.cap; b2 += x.r.al; c += x.r.ac; e += x.r.cAl; f += x.r.cAc; });
      var t = [C('Σ'), C(fN(a)), C(fN(b2)), C(fN(c)), C(a > 0 ? NF.format(b2 / a * 100) + ' %' : '—'), C(''), C('')]; if (P.costs) t.push(C(NF.format(e)), C(NF.format(f))); return t; } }));
    box.appendChild(ld);

    box.appendChild(relCard(d.uid));
  }


  function relCard(uid) {
    var rel = h('div', { cls: 'card' }, [h('div', { cls: 'ct', text: 'Fiabilité des agrégats' })]);
    var relOut = h('div', { cls: 'mt', text: 'Compare, sur tout l’historique de l’utilisateur, les allocations quotidiennes aux agrégats mensuels et hebdomadaires.' });
    var btn = h('button', { cls: 'btn', text: 'Tester la fiabilité', onclick: async function () {
      btn.disabled = true; relOut.textContent = 'Test en cours…';
      try { S.rel = await reliability(uid); S.rel.uid = uid; drawRel(relOut, S.rel); } catch (e) { relOut.textContent = 'Échec du test : ' + e.message; relOut.className = 'mt bad'; }
      btn.disabled = false;
    } });
    rel.appendChild(btn); rel.appendChild(relOut);
    if (S.rel && S.rel.uid === uid) drawRel(relOut, S.rel);
    return rel;
  }

  function drawRel(out, r) {
    out.textContent = ''; out.className = '';
    var ok = r.nok === r.list.length && Math.abs(r.wkDiff) < 0.01;
    out.appendChild(h('div', { cls: 'al ' + (ok ? 'ok' : 'err'), text: (ok ? '✓ Agrégats concordants' : '● Écarts détectés') + ' : ' + r.nok + ' / ' + r.list.length + ' mois concordent' + (Math.abs(r.wkDiff) >= 0.01 ? ' · hebdo ≠ mensuel de ' + NF.format(r.wkDiff) + ' h' : ' · hebdo = mensuel') }));
    out.appendChild(h('div', { cls: 'mt', text: 'Dernière mise à jour : agrégats mensuels ' + (r.aggUpd || 'n/d') + ' · allocations quotidiennes ' + (r.radUpd || 'n/d') + ' · ' + r.req + ' requêtes (' + modeUsed + ')' }));
    var bad = r.list.filter(function (m) { return !m.ok; });
    if (bad.length) {
      var t = h('table', { cls: 'tb' }, [h('thead', null, [h('tr', null, [['Mois', ''], ['Écart alloué (agrégat − alloc.)', 'Agrégats mensuels « non_project_time » + « project_allocated » − heures allouées des allocations quotidiennes du mois, en heures. Négatif = il manque de l’alloué dans les agrégats.'], ['Écart réel (agrégat − alloc.)', 'Agrégats mensuels « project_actual » − heures réelles des allocations quotidiennes du mois (lignes sans projet exclues), en heures. Négatif = il manque du réel dans les agrégats.']].map(function (x, i) { return h('th', { cls: i ? 'n' : '' }, [x[0], x[1] ? ii(x[1]) : null]); }))])]), b = h('tbody');
      bad.forEach(function (m) { b.appendChild(h('tr', null, [h('td', { text: m.m.slice(0, 7).split('-').reverse().join('-') }), h('td', { cls: 'n bad', text: NF.format(m.dAl) + ' h' }), h('td', { cls: 'n bad', text: NF.format(m.dAct) + ' h' })])); });
      t.appendChild(b); out.appendChild(h('div', { cls: 'tw' }, [t]));
    }
  }

  /* ---------- Tableau générique : tri, filtre, totaux, export, en-têtes ↗ ---------- */
  function norm(x) { return String(x).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
  function fN(hrs) { return NF.format(P.unit === 'j' ? hrs / 8 : hrs); }
  function uS() { return P.unit === 'j' ? ' (j)' : ' (h)'; }
  function C(t, o) { var c = { t: t == null ? '' : String(t) }; if (o) for (var k in o) c[k] = o[k]; return c; }
  function empty(c) { return c.t === '' || c.t === '—'; }
  function dtable(o) {
    var stt = { sort: null, asc: true, q: '', act: null }, sm = P.sorts[o.name];
    if (sm) o.cols.forEach(function (c, i) { if (c.l === sm.l) { stt.sort = i; stt.asc = sm.asc; } });
    var wrap = h('div'), tw = h('div', { cls: 'tw' }), cnt = h('span', { cls: 'mt' });
    var fq = h('input', { cls: 'fld sm', type: 'search', placeholder: 'Filtrer…', oninput: function () { stt.q = fq.value; draw(); } });
    var vis = [];
    function lines() {
      var L = [o.cols.map(function (c) { return c.l; })];
      vis.forEach(function (r) { L.push(r.c.map(function (c) { return c.t.replace(/ /g, ' '); })); });
      if (o.totals) L.push(o.totals(vis).map(function (c) { return c.t.replace(/ /g, ' '); }));
      return L;
    }
    function copy(txt) {
      try { navigator.clipboard.writeText(txt); } catch (e) { var ta = h('textarea'); ta.value = txt; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch (e2) {} ta.remove(); }
    }
    var tools = h('div', { cls: 'tools' }, [o.rows.length > 3 ? fq : null, cnt, h('span', { cls: 'sp' }),
      h('button', { cls: 'btn sec sm', text: 'Copier', title: 'TSV, collable dans Excel', onclick: function (e) { copy(lines().map(function (l) { return l.join('\t'); }).join('\n')); e.target.textContent = 'Copié ✓'; setTimeout(function () { e.target.textContent = 'Copier'; }, 1200); } }),
      h('button', { cls: 'btn sec sm', text: 'CSV', onclick: function () {
        var csv = '﻿' + lines().map(function (l) { return l.map(function (v) { return '"' + v.replace(/"/g, '""') + '"'; }).join(';'); }).join('\r\n');
        var a = h('a', { href: URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })), download: (o.name || 'export') + '.csv' }); document.body.appendChild(a); a.click(); a.remove();
      } })]);
    function cmp(a, b) {
      var x = a.c[stt.sort], y = b.c[stt.sort];
      if (empty(x) !== empty(y)) return empty(x) ? 1 : -1;      // vides toujours en bas
      if (empty(x)) return 0;
      var r = x.n != null && y.n != null ? x.n - y.n : x.d && y.d ? (x.d < y.d ? -1 : x.d > y.d ? 1 : 0) : x.t.localeCompare(y.t, 'fr', { numeric: true });
      return stt.asc ? r : -r;
    }
    function draw() {
      var q = norm(stt.q);
      vis = o.rows.filter(function (r) { return !q || r.c.some(function (c) { return norm(c.t).indexOf(q) >= 0; }); });
      if (stt.sort != null) {
        var emp = [], ok = [];
        vis.forEach(function (r) { (empty(r.c[stt.sort]) ? emp : ok).push(r); });
        ok.sort(cmp); vis = ok.concat(emp);
      }
      var tr = h('tr');
      o.cols.forEach(function (c, i) {
        var th = h('th', { cls: c.num ? 'n' : '', text: c.l + (stt.sort === i ? (stt.asc ? ' ▲' : ' ▼') : ''), onclick: function () { if (stt.sort === i) stt.asc = !stt.asc; else { stt.sort = i; stt.asc = true; } if (o.name) { P.sorts[o.name] = { l: c.l, asc: stt.asc }; save(); } draw(); } });
        var tp = c.tip || tipOf(o.name, c.l); if (tp) th.appendChild(ii(tp));
        if (c.href) th.appendChild(h('a', { cls: 'hl', href: c.href, target: '_blank', rel: 'noopener', title: 'Ouvrir la liste classique filtrée', text: '↗', onclick: function (e) { e.stopPropagation(); } }));
        tr.appendChild(th);
      });
      if (o.rowAction) tr.appendChild(h('th', { text: o.rowAction.head || '' }));
      var tb = h('tbody');
      vis.forEach(function (r) {
        var row = h('tr');
        r.c.forEach(function (c, i) {
          var td = h('td', { cls: (o.cols[i].num ? 'n ' : '') + (c.cls || ''), title: c.t });
          td.appendChild(c.href ? h('a', { cls: 'cl', href: c.href, target: '_blank', rel: 'noopener', text: c.t }) : document.createTextNode(c.t));
          if (i === 0 && r.open) td.appendChild(h('a', { cls: 'ro', href: r.open, target: '_blank', rel: 'noopener', title: 'Ouvrir', text: '↗' }));
          row.appendChild(td);
        });
        if (o.rowAction) row.appendChild(h('td', null, [h('button', { cls: 'btn sm ' + (stt.act === r ? 'on' : 'sec'), text: o.rowAction.label, title: o.rowAction.title || '', onclick: function () { stt.act = r; draw(); o.rowAction.onclick(r); } })]));
        tb.appendChild(row);
      });
      var tf = h('tfoot');
      if (o.totals) { var fr = h('tr'); o.totals(vis).forEach(function (c, i) { fr.appendChild(h('td', { cls: (o.cols[i].num ? 'n ' : '') + (c.cls || ''), text: c.t })); }); if (o.rowAction) fr.appendChild(h('td')); tf.appendChild(fr); }
      tw.textContent = ''; tw.appendChild(h('table', { cls: 'tb' }, [h('thead', null, [tr]), tb, tf]));
      cnt.textContent = vis.length + ' / ' + o.rows.length + ' ligne(s)' + (o.note ? ' · ' + o.note : '');
    }
    draw(); wrap.appendChild(tools); wrap.appendChild(tw); return wrap;
  }
  function phLine(t) { return h('div', { cls: 'ph', text: t }); }

  /* ---------- Onglet Assignations ---------- */
  async function loadRA(uid, per) {
    var r = await Promise.all([
      rows('sn_plng_att_core_resource_assignment', 'user_resource=' + uid + '^assignment_type=user^start_date<=' + per.t + '^end_date>=' + per.f,
        ['number', 'top_task', 'task', 'parent', 'group_resource', 'effort', 'effort_type', 'start_date', 'end_date', 'resource_status', 'resource_allocation', 'sys_id'], true),
      aggRAD('user=' + uid + '^date>=' + per.f + '^date<=' + per.t, { sum: ['hours', 'actual_hours', 'allocated_cost', 'actual_cost'], group: ['allocation'] })
    ]);
    var byAl = {}; r[1].forEach(function (x) { byAl[x.g.allocation] = x.sum; });
    return { ra: r[0].rows, partial: r[0].partial, byAl: byAl, per: per, uid: uid };
  }
  function drawRA(box, d) {
    var rowsT = d.ra.map(function (x) {
      var al = d.byAl[sv(x.resource_allocation)] || { hours: 0, actual_hours: 0, allocated_cost: 0, actual_cost: 0 }, pj = sv(x.top_task), tk = sv(x.task), ef = num(sv(x.effort));
      var c = [C(sv(x.number)), C(dv(x.top_task) || '—', pj ? { href: '/pm_project.do?sys_id=' + pj } : null), C(dv(x.task) || '—', tk ? { href: '/pm_project_task.do?sys_id=' + tk } : null),
        C(dv(x.group_resource) || '—'), C(dv(x.parent) || '—'), C(NF.format(ef), { n: ef }), C(dv(x.effort_type) || '—'), C(frDate(sv(x.start_date)), { d: sv(x.start_date) }), C(frDate(sv(x.end_date)), { d: sv(x.end_date) }),
        C(dv(x.resource_status) || '—'), C(fN(al.hours), { n: al.hours }), C(fN(al.actual_hours), { n: al.actual_hours })];
      if (P.costs) c.push(C(NF.format(al.allocated_cost), { n: al.allocated_cost }), C(NF.format(al.actual_cost), { n: al.actual_cost }));
      return { c: c, open: '/sn_plng_att_core_resource_assignment.do?sys_id=' + sv(x.sys_id), al: al, ef: ef, et: dv(x.effort_type) };
    });
    var cols = [{ l: 'N°', href: listLink('sn_plng_att_core_resource_assignment', 'user_resource=' + d.uid + '^assignment_type=user') }, { l: 'Projet' }, { l: 'Tâche' }, { l: 'Groupe' }, { l: 'Parent' }, { l: 'Effort', num: 1 }, { l: 'Type d’effort' }, { l: 'Début' }, { l: 'Fin' }, { l: 'Statut' },
      { l: 'Alloué' + uS(), num: 1, href: listLink('resource_allocation_daily', 'user=' + d.uid + '^date>=' + d.per.f + '^date<=' + d.per.t) }, { l: 'Réel' + uS(), num: 1 }];
    if (P.costs) cols.push({ l: 'Coût alloué', num: 1 }, { l: 'Coût réel', num: 1 });
    box.appendChild(h('div', { cls: 'card' }, [h('div', { cls: 'ct', text: 'Assignations de niveau Utilisateur chevauchant la période' }), h('div', { cls: 'mt', text: 'Alloué / réel : allocations quotidiennes de la période, rattachées à chaque assignation. Les assignations de niveau Groupe sont exclues (double comptage).' }),
      dtable({ name: 'assignations', cols: cols, rows: rowsT, note: d.partial ? 'partiel (40 pages)' : '', totals: function (vis) {
        var t = [C('Σ'), C(''), C(''), C(''), C(''), C(''), C(''), C(''), C(''), C('')], types = {};
        vis.forEach(function (r) { types[r.et] = (types[r.et] || 0) + r.ef; });
        var ks = Object.keys(types); if (ks.length === 1) t[5] = C(NF.format(types[ks[0]]), { n: types[ks[0]] }); else if (ks.length > 1) t[5] = C(ks.length + ' types');
        var sh = 0, sa = 0, sc = 0, sr = 0; vis.forEach(function (r) { sh += r.al.hours; sa += r.al.actual_hours; sc += r.al.allocated_cost; sr += r.al.actual_cost; });
        t.push(C(fN(sh)), C(fN(sa))); if (P.costs) t.push(C(NF.format(sc)), C(NF.format(sr)));
        return t; } })]));
  }

  /* ---------- Onglet Time cards ---------- */
  var DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'], DL = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
  var STC = { Pending: 'pend', Submitted: 'subm', Approved: 'appr', Processed: 'proc', Rejected: 'rej', Recalled: 'rec' };
  async function loadTC(uid, per) {
    var lo = ymd(addD(pd(per.f), -6)), hi = ymd(addD(pd(per.t), 6));
    var r = await Promise.all([
      rows('time_card', 'user=' + uid + '^week_starts_on>=' + lo + '^week_starts_on<=' + per.t, ['sys_id', 'week_starts_on', 'task', 'top_task', 'state', 'total', 'time_sheet', 'approved_on'].concat(DAYS), true),
      agg('resource_allocation_daily', 'user=' + uid + '^actual_hours>0^top_taskISNOTEMPTY^date>=' + lo + '^date<=' + hi, { sum: ['actual_hours'], group: ['task', 'top_task', 'date'] })
    ]);
    return { tc: r[0].rows, partial: r[0].partial, rad: r[1], per: per, uid: uid };
  }
  function drawTC(box, d) {
    function approvedSt(st) { return st === 'Approved' || st === 'Processed'; }
    function radFor(mode, key, w0) {
      var lo = w0, hi = ymd(addD(pd(w0), 6)), h1 = 0, n = 0;
      d.rad.forEach(function (x) {
        if (x.g.date < lo || x.g.date > hi) return;
        if ((mode === 'top' ? x.g.top_task : x.g.task) === key) { h1 += x.sum.actual_hours; n += x.count; }
      });
      return { h: h1, n: n };
    }
    var CI = {};
    var R = d.tc.map(function (x) {
      var w0 = sv(x.week_starts_on), st = sv(x.state), tot = num(sv(x.total)), tk = sv(x.task), tp = sv(x.top_task), approved = approvedSt(st);
      var mode = !tk && !tp ? 'none' : (!tk || tk === tp) ? 'top' : 'task', key = mode === 'top' ? tp : tk, rf = mode === 'none' ? null : radFor(mode, key, w0);
      var base = mode === 'none' ? 'hors projet (absence…)' : mode === 'top' ? 'projet' : 'tâche';
      var diff = approved && rf ? tot - rf.h : null, ts = sv(x.time_sheet);
      var q = 'user=' + d.uid + '^date>=' + w0 + '^date<=' + ymd(addD(pd(w0), 6)) + '^actual_hours>0' + (mode === 'top' ? '^top_task=' + tp : mode === 'task' ? '^task=' + tk : '');
      var days = DAYS.map(function (k) { var v = num(sv(x[k])); return C(v ? fN(v) : '', { n: v ? v : null }); });
      var c = [C(frDate(w0), { d: w0 }), C(dv(x.top_task) || '—', tp ? { href: '/pm_project.do?sys_id=' + tp } : null), C(dv(x.task) || '—', tk && tk !== tp ? { href: '/pm_project_task.do?sys_id=' + tk } : null)].concat(days,
        [C(fN(tot), { n: tot }), C(st, { cls: 'st st-' + (STC[st] || 'pend') }), C(dv(x.time_sheet) || '—', ts ? { href: '/time_sheet.do?sys_id=' + ts } : null), C(sv(x.approved_on) ? frDate(sv(x.approved_on).slice(0, 10)) + sv(x.approved_on).slice(10, 16) : '—', { d: sv(x.approved_on) }),
          rf ? C(fN(rf.h), { n: rf.h, href: listLink('resource_allocation_daily', q) }) : C('—'), rf ? C(String(rf.n), { n: rf.n }) : C('—'), C(base),
          diff == null ? C('—') : Math.abs(diff) < 0.01 ? C('✓', { cls: 'good', n: 0 }) : C((diff > 0 ? '+' : '') + fN(diff), { cls: 'bad', n: diff })]);
      CI[sv(x.sys_id)] = { w0: w0, st: st, mode: mode, key: key, tk: tk, tp: tp, tkL: dv(x.task) || '—', tpL: dv(x.top_task) || '—', days: DAYS.map(function (k) { return num(sv(x[k])); }), approved: approved, base: base };
      return { c: c, open: '/time_card.do?sys_id=' + sv(x.sys_id), days: DAYS.map(function (k) { return num(sv(x[k])); }), tot: tot, diff: diff, id: sv(x.sys_id), lab: frDate(w0) + ' · ' + (dv(x.task) || dv(x.top_task) || 'sans projet') + ' · ' + st };
    });
    var cols = [{ l: 'Semaine', href: listLink('time_card', 'user=' + d.uid + '^week_starts_on>=' + ymd(addD(pd(d.per.f), -6)) + '^week_starts_on<=' + d.per.t) }, { l: 'Projet' }, { l: 'Tâche' }]
      .concat(DL.map(function (x) { return { l: x, num: 1 }; }), [{ l: 'Total' + uS(), num: 1 }, { l: 'État' }, { l: 'Time sheet' }, { l: 'Approuvée le' }, { l: 'Réel alloc.' + uS(), num: 1 }, { l: 'Lignes', num: 1 }, { l: 'Base' }, { l: 'Écart' + uS(), num: 1 }]);
    box.appendChild(h('div', { cls: 'card' }, [h('div', { cls: 'ct', text: 'Time cards (semaines chevauchant la période)' }),
      h('div', { cls: 'mt', text: 'Réel alloc. : heures réelles (actual_hours) des allocations quotidiennes sur les 7 jours à partir de « Semaine » ; Lignes : nombre de lignes quotidiennes qui le composent ; le montant est un lien vers la liste classique correspondante. Base : tâche ou projet de la time card ; une time card sans projet ni tâche (absence, temps hors projet) est « hors projet » : elle n’est pas comparée au réel des allocations, qui ne porte que le réel de projet. Écart (Approved / Processed seulement) : total de la time card moins Réel alloc.' }),
      dtable({ name: 'time-cards', cols: cols, rows: R, note: d.partial ? 'partiel (40 pages)' : '', rowAction: { head: 'Détail', label: 'Détail', title: 'Afficher le détail quotidien de cette time card', onclick: function (r) { loadDet(r.id, r.lab); } }, totals: function (vis) {
        var t = [C('Σ'), C(''), C('')], sd = [0, 0, 0, 0, 0, 0, 0], st = 0, sg = 0, any = false;
        vis.forEach(function (r) { r.days.forEach(function (v, i) { sd[i] += v; }); st += r.tot; if (r.diff != null) { sg += r.diff; any = true; } });
        sd.forEach(function (v) { t.push(C(v ? fN(v) : '')); });
        t.push(C(fN(st)), C(''), C(''), C(''), C(''), C(''), C(''), C(!any ? '—' : Math.abs(sg) < 0.01 ? '✓' : (sg > 0 ? '+' : '') + fN(sg), { cls: any ? (Math.abs(sg) < 0.01 ? 'good' : 'bad') : '' }));
        return t; } })]));

    /* détail quotidien (time_card_daily), à la demande : bouton « Détail » sur chaque ligne */
    var out = h('div'), ctt = h('div', { cls: 'ct', text: 'Détail quotidien des time cards' }), allBtn = h('button', { cls: 'btn sec sm', text: 'Toutes les time cards', onclick: function () { loadDet('', 'toutes les time cards'); } });
    var dcard = h('div', { cls: 'card' }, [ctt, h('div', { cls: 'mt', text: 'Non chargé par défaut (une ligne par jour et par time card, table time_card_daily). Clique sur « Détail » dans une ligne du tableau.' }), h('div', { cls: 'tools' }, [allBtn]), out]);
    async function loadDet(tcid, label) {
      var lo = ymd(addD(pd(d.per.f), -6)), hi = ymd(addD(pd(d.per.t), 6)), key = [d.uid, 'tcd', d.per.f, d.per.t, tcid, P.force].join('|'), ld = S.cache[key];
      ctt.textContent = 'Détail quotidien : ' + label; out.textContent = ''; out.appendChild(phLine('Chargement…')); allBtn.disabled = true;
      try { dcard.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (e0) {}
      try {
        if (!ld) ld = S.cache[key] = await rows('time_card_daily', 'time_card.user=' + d.uid + '^date>=' + lo + '^date<=' + hi + (tcid ? '^time_card=' + tcid : '') + '^ORDERBYdate', ['sys_id', 'date', 'time_card', 'time_worked'], true);
        out.textContent = ''; out.appendChild(drawTCDaily(ld, d, CI));
      } catch (e) { out.textContent = ''; out.appendChild(h('div', { cls: 'err-box', text: e.message + (e.status ? ' [' + e.status + ']' : '') })); }
      allBtn.disabled = false;
    }
    box.appendChild(dcard);
  }
  function drawTCDaily(ld, d, CI) {
    function radDay(mode, key, date) {
      var h1 = 0, n = 0;
      d.rad.forEach(function (x) { if (x.g.date !== date) return; if ((mode === 'top' ? x.g.top_task : x.g.task) === key) { h1 += x.sum.actual_hours; n += x.count; } });
      return { h: h1, n: n };
    }
    var R = ld.rows.map(function (x) {
      var id = sv(x.time_card), c = CI[id], dt = sv(x.date), tw = num(sv(x.time_worked));
      if (!c) return { c: [C(frDate(dt), { d: dt }), C('(hors liste)', { href: '/time_card.do?sys_id=' + id }), C('—'), C('—'), C('—'), C(fN(tw), { n: tw }), C('—'), C('—'), C('—'), C('—')], tw: tw, cd: 0, ra: 0, diff: null, open: '/time_card_daily.do?sys_id=' + sv(x.sys_id) };
      var off = Math.round((pd(dt) - pd(c.w0)) / 864e5), cd = off >= 0 && off < 7 ? c.days[(pd(dt).getDay() + 6) % 7] : null, rf = c.mode === 'none' ? null : radDay(c.mode, c.key, dt);
      var diff = c.approved && rf ? tw - rf.h : null, mism = cd != null && Math.abs(cd - tw) > 0.005;
      var cells = [C(frDate(dt), { d: dt }), C(frDate(c.w0), { href: '/time_card.do?sys_id=' + id, d: c.w0 }), C(c.tpL, c.tp ? { href: '/pm_project.do?sys_id=' + c.tp } : null), C(c.tkL, c.tk && c.tk !== c.tp ? { href: '/pm_project_task.do?sys_id=' + c.tk } : null), C(c.st, { cls: 'st st-' + (STC[c.st] || 'pend') }),
        C(fN(tw), { n: tw }), C(cd == null ? '—' : fN(cd), { n: cd, cls: mism ? 'bad' : '' }),
        rf ? C(fN(rf.h), { n: rf.h, href: listLink('resource_allocation_daily', 'user=' + d.uid + '^date=' + dt + '^actual_hours>0' + (c.mode === 'top' ? '^top_task=' + c.tp : c.mode === 'task' ? '^task=' + c.tk : '')) }) : C('—'), C(c.base),
        diff == null ? C('—') : Math.abs(diff) < 0.01 ? C('✓', { cls: 'good', n: 0 }) : C((diff > 0 ? '+' : '') + fN(diff), { cls: 'bad', n: diff })];
      return { c: cells, tw: tw, cd: cd || 0, ra: rf ? rf.h : 0, diff: diff, open: '/time_card_daily.do?sys_id=' + sv(x.sys_id) };
    });
    var cols = [{ l: 'Date' }, { l: 'Semaine' }, { l: 'Projet' }, { l: 'Tâche' }, { l: 'État' }, { l: 'Heures' + uS(), num: 1 }, { l: 'Jour de la carte' + uS(), num: 1 }, { l: 'Réel alloc.' + uS(), num: 1 }, { l: 'Base' }, { l: 'Écart' + uS(), num: 1 }];
    return h('div', null, [h('div', { cls: 'mt', text: 'Heures : time_worked de la table time_card_daily. Jour de la carte : valeur du même jour dans la time card (en rouge si elle diffère des Heures). Réel alloc. et Écart : mêmes règles que le tableau ci-dessus, jour par jour (Approved / Processed seulement).' }),
      dtable({ name: 'time-cards-quotidien', cols: cols, rows: R, note: ld.partial ? 'partiel (40 pages)' : '', totals: function (vis) {
        var a = 0, b = 0, e = 0, g = 0, any = false; vis.forEach(function (r) { a += r.tw; b += r.cd; if (r.diff != null) { g += r.diff; any = true; } });
        return [C('Σ'), C(''), C(''), C(''), C(''), C(fN(a)), C(fN(b)), C(''), C(''), C(!any ? '—' : Math.abs(g) < 0.01 ? '✓' : (g > 0 ? '+' : '') + fN(g), { cls: any ? (Math.abs(g) < 0.01 ? 'good' : 'bad') : '' })]; } })]);
  }

  /* ---------- Découpage en périodes (mois / semaines ; agrégats : semaines à partir du lundi) ---------- */
  function buckets(f, t, gran) {
    var out = [];
    if (gran === 'w') { for (var d = mondayOf(pd(f)); ymd(d) <= t; d = addD(d, 7)) out.push({ k: ymd(d), lo: ymd(d), hi: ymd(addD(d, 6)), l: 'S ' + pad(d.getDate()) + '-' + pad(d.getMonth() + 1) }); }
    else monthsIn(f, t).forEach(function (m) { var a = pd(m); out.push({ k: m, lo: m, hi: ymd(new Date(a.getFullYear(), a.getMonth() + 1, 0)), l: m.slice(0, 7).split('-').reverse().join('-') }); });
    return out;
  }
  function bucketOf(date, gran) { return gran === 'w' ? ymd(mondayOf(pd(date))) : date.slice(0, 7) + '-01'; }
  function granBar(onchange) {
    function btn(g, txt) { return h('button', { cls: 'btn sm ' + (P.gran === g ? '' : 'sec'), text: txt, onclick: function () { P.gran = g; save(); onchange(); } }); }
    return h('div', { cls: 'tools' }, [h('span', { cls: 'mt', text: 'Granularité :' }), btn('m', 'Mensuel'), btn('w', 'Hebdomadaire')]);
  }

  /* ---------- Onglet Allocations ---------- */
  async function loadRL(uid, per) {
    var r = await Promise.all([
      rows('resource_allocation', 'resource_assignment.user_resource=' + uid + '^start_date<=' + per.t + '^end_date>=' + per.f,
        ['sys_id', 'number', 'task', 'resource_assignment', 'resource_assignment.top_task', 'resource_plan', 'start_date', 'end_date', 'distribution_type'], true),
      aggRAD('user=' + uid + '^date>=' + per.f + '^date<=' + per.t, { sum: ['hours', 'actual_hours', 'allocated_cost', 'actual_cost'], group: ['allocation', 'date'] })
    ]);
    return { al: r[0].rows, partial: r[0].partial, rad: r[1], per: per, uid: uid };
  }
  function drawRL(box, d) {
    var gran = P.gran, bk = buckets(d.per.f, d.per.t, gran), byAl = {}, info = {};
    d.al.forEach(function (x) { info[sv(x.sys_id)] = x; });
    d.rad.forEach(function (x) {
      var o = byAl[x.g.allocation] = byAl[x.g.allocation] || { b: {}, h: 0, a: 0, c: 0, ca: 0 }, k = bucketOf(x.g.date, gran);
      o.b[k] = (o.b[k] || 0) + x.sum.hours; o.h += x.sum.hours; o.a += x.sum.actual_hours; o.c += x.sum.allocated_cost; o.ca += x.sum.actual_cost;
    });
    var ids = d.al.map(function (x) { return sv(x.sys_id); });
    Object.keys(byAl).forEach(function (k) { if (ids.indexOf(k) < 0) ids.push(k); });
    var NONE = '__none__', noneLink = listLink('resource_allocation_daily', 'user=' + d.uid + '^date>=' + d.per.f + '^date<=' + d.per.t + '^allocationISEMPTY');
    var R = ids.map(function (id) {
      var x = info[id], o = byAl[id] || { b: {}, h: 0, a: 0, c: 0, ca: 0 }, pj = x ? sv(x['resource_assignment.top_task']) : '', tk = x ? sv(x.task) : '';
      var c = [id === '' ? C(o.a > 0.005 ? 'Sans allocation (réel hors planification)' : 'Sans allocation', { href: noneLink, cls: 'bad' }) : C(x ? sv(x.number) : 'Allocation ' + id.slice(0, 6) + '…', { href: '/resource_allocation.do?sys_id=' + id }), C(x ? dv(x['resource_assignment.top_task']) || '—' : '—', pj ? { href: '/pm_project.do?sys_id=' + pj } : null),
        C(x ? dv(x.task) || '—' : '—', tk ? { href: '/pm_project_task.do?sys_id=' + tk } : null), C(x ? dv(x.resource_assignment) || '—' : id === '' ? '—' : '(sans assignation)'), C(x ? dv(x.resource_plan) || '—' : '—'),
        C(x ? frDate(sv(x.start_date)) : '—', { d: x ? sv(x.start_date) : '' }), C(x ? frDate(sv(x.end_date)) : '—', { d: x ? sv(x.end_date) : '' })];
      bk.forEach(function (b) { var v = o.b[b.k] || 0; c.push(C(v ? fN(v) : '', { n: v ? v : null })); });
      c.push(C(fN(o.h), { n: o.h }), C(fN(o.a), { n: o.a }));
      if (P.costs) c.push(C(NF.format(o.c), { n: o.c }), C(NF.format(o.ca), { n: o.ca }));
      return { c: c, o: o, id: id === '' ? NONE : id };
    });
    var cols = [{ l: 'N°', href: listLink('resource_allocation', 'resource_assignment.user_resource=' + d.uid) }, { l: 'Projet' }, { l: 'Tâche' }, { l: 'Assignation' }, { l: 'Plan' }, { l: 'Début' }, { l: 'Fin' }]
      .concat(bk.map(function (b) { return { l: b.l, num: 1, tip: 'Heures allouées (hours) de cette allocation sur ' + b.l + '.' + U1 }; }), [{ l: 'Σ Alloué' + uS(), num: 1, href: listLink('resource_allocation_daily', 'user=' + d.uid + '^date>=' + d.per.f + '^date<=' + d.per.t) }, { l: 'Σ Réel' + uS(), num: 1 }]);
    if (P.costs) cols.push({ l: 'Coût alloué', num: 1 }, { l: 'Coût réel', num: 1 });
    var card = h('div', { cls: 'card' }, [h('div', { cls: 'ct', text: 'Allocations par ' + (gran === 'w' ? 'semaine' : 'mois') + ' (heures allouées)' }),
      h('div', { cls: 'mt', text: 'Alloué et réel : allocations quotidiennes de la période. Coûts dans la devise du rate model de chaque allocation (non convertis).' }),
      granBar(function () { render(); }),
      dtable({ name: 'allocations', cols: cols, rows: R, note: d.partial ? 'partiel (40 pages)' : '', rowAction: { head: 'Détail', label: 'Détail', title: 'Afficher le détail quotidien de cette allocation', onclick: function (r) { loadDet(r.id, r.c[0].t + (r.c[2].t !== '—' ? ' · ' + r.c[2].t : '')); } }, totals: function (vis) {
        var t = [C('Σ'), C(''), C(''), C(''), C(''), C(''), C('')];
        bk.forEach(function (b) { var v = 0; vis.forEach(function (r) { v += r.o.b[b.k] || 0; }); t.push(C(v ? fN(v) : '')); });
        var h1 = 0, a1 = 0, c1 = 0, c2 = 0; vis.forEach(function (r) { h1 += r.o.h; a1 += r.o.a; c1 += r.o.c; c2 += r.o.ca; });
        t.push(C(fN(h1)), C(fN(a1))); if (P.costs) t.push(C(NF.format(c1)), C(NF.format(c2)));
        return t; } })]);
    box.appendChild(card);

    /* détail quotidien, à la demande : bouton « Détail » sur chaque ligne */
    var out = h('div'), ctt = h('div', { cls: 'ct', text: 'Détail quotidien' }), allBtn = h('button', { cls: 'btn sec sm', text: 'Toutes les allocations', onclick: function () { loadDet('', 'toutes les allocations'); } });
    var dcard = h('div', { cls: 'card' }, [ctt, h('div', { cls: 'mt', text: 'Non chargé par défaut (une ligne par jour et par allocation). Clique sur « Détail » dans une ligne du tableau.' }), h('div', { cls: 'tools' }, [allBtn]), out]);
    async function loadDet(al, label) {
      var key = [d.uid, 'rld', d.per.f, d.per.t, al, P.force].join('|'), ld = S.cache[key];
      var alQ = al === NONE ? '^allocationISEMPTY' : al ? '^allocation=' + al : '';
      ctt.textContent = 'Détail quotidien : ' + label; out.textContent = ''; out.appendChild(phLine('Chargement…')); allBtn.disabled = true;
      try { dcard.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (e0) {}
      try {
        if (!ld) ld = S.cache[key] = (await rows('resource_allocation_daily', 'user=' + d.uid + '^date>=' + d.per.f + '^date<=' + d.per.t + alQ + '^ORDERBYdate',
          ['sys_id', 'date', 'allocation', 'top_task', 'task', 'type', 'hours', 'actual_hours', 'allocated_hourly_rate', 'allocated_cost', 'actual_cost'], true));
        out.textContent = ''; out.appendChild(drawDaily(ld, d, info));
      } catch (e) { out.textContent = ''; out.appendChild(h('div', { cls: 'err-box', text: e.message + (e.status ? ' [' + e.status + ']' : '') })); }
      allBtn.disabled = false;
    }
    box.appendChild(dcard);
  }
  function drawDaily(ld, d, info) {
    var R = ld.rows.map(function (x) {
      var nop = !sv(x.top_task), hr = num(sv(x.hours)), ac = nop ? 0 : num(sv(x.actual_hours)), cc = num(sv(x.allocated_cost)), ca = nop ? 0 : num(sv(x.actual_cost)), al = sv(x.allocation), nb = !al ? 'Sans allocation' : info[al] ? sv(info[al].number) : 'Allocation ' + al.slice(0, 6) + '…', dt = sv(x.date), pj = sv(x.top_task);
      var c = [C(frDate(dt), { d: dt }), C(nb, al ? { href: '/resource_allocation.do?sys_id=' + al } : { cls: 'bad' }), C(nop ? '— (hors projet : réel non compté)' : dv(x.top_task) || '—', pj ? { href: '/pm_project.do?sys_id=' + pj } : null), C(dv(x.task) || '—'), C(dv(x.type) || '—'), C(fN(hr), { n: hr }), C(fN(ac), { n: ac }), C(NF.format(num(sv(x.allocated_hourly_rate))), { n: num(sv(x.allocated_hourly_rate)) })];
      if (P.costs) c.push(C(NF.format(cc), { n: cc }), C(NF.format(ca), { n: ca }));
      return { c: c, hr: hr, ac: ac, cc: cc, ca: ca, open: '/resource_allocation_daily.do?sys_id=' + sv(x.sys_id) };
    });
    var cols = [{ l: 'Date' }, { l: 'Allocation' }, { l: 'Projet' }, { l: 'Tâche' }, { l: 'Type' }, { l: 'Alloué' + uS(), num: 1 }, { l: 'Réel' + uS(), num: 1 }, { l: 'Taux horaire', num: 1 }];
    if (P.costs) cols.push({ l: 'Coût alloué', num: 1 }, { l: 'Coût réel', num: 1 });
    return dtable({ name: 'allocations-quotidiennes', cols: cols, rows: R, note: ld.partial ? 'partiel (40 pages)' : '', totals: function (vis) {
      var a = 0, b = 0, c = 0, e = 0; vis.forEach(function (r) { a += r.hr; b += r.ac; c += r.cc; e += r.ca; });
      var t = [C('Σ'), C(''), C(''), C(''), C(''), C(fN(a)), C(fN(b)), C('')]; if (P.costs) t.push(C(NF.format(c)), C(NF.format(e))); return t; } });
  }

  /* ---------- Onglet Agrégats ---------- */
  async function loadAG(uid, per, gran) {
    var w = gran === 'w', bk = buckets(per.f, per.t, gran), lo = bk[0].lo, hi = bk[bk.length - 1].hi, col = w ? 'week_starts_on' : 'month_starts_on', U = 'user=' + uid;
    var r = await Promise.all([
      agg(w ? 'resource_aggregate_weekly' : 'resource_aggregate_monthly', U + '^' + col + '>=' + lo + '^' + col + '<=' + hi, { sum: ['hours', 'utilization'], group: [col, 'category'] }),
      aggRAD(U + '^date>=' + lo + '^date<=' + hi, { sum: ['hours', 'actual_hours'], group: ['date'] })
    ]);
    return { ag: r[0], rad: r[1], bk: bk, col: col, gran: gran, lo: lo, hi: hi, per: per, uid: uid };
  }
  function drawAG(box, d) {
    var M = {}; d.bk.forEach(function (b) { M[b.k] = { cap: null, av: null, al: null, ac: null, ut: null, rh: 0, ra: 0 }; });
    d.ag.forEach(function (x) {
      var m = M[x.g[d.col]]; if (!m) return; var c = x.g.category, hh = x.sum.hours;
      if (c === 'capacity') m.cap = (m.cap || 0) + hh; else if (c === 'availability') { m.av = (m.av || 0) + hh; m.ut = (m.ut || 0) + x.sum.utilization; }
      else if (CAT_ALLOC.indexOf(c) >= 0) m.al = (m.al || 0) + hh; else if (c === 'project_actual') m.ac = (m.ac || 0) + hh;
    });
    d.rad.forEach(function (x) { var m = M[bucketOf(x.g.date, d.gran)]; if (m) { m.rh += x.sum.hours; m.ra += x.sum.actual_hours; } });
    function nz(v) { return v == null ? C('—') : C(fN(v), { n: v }); }
    function ec(v) { return v == null ? C('—') : Math.abs(v) < 0.01 ? C('✓', { cls: 'good', n: 0 }) : C((v > 0 ? '+' : '') + fN(v), { cls: 'bad', n: v }); }
    var R = d.bk.map(function (b) {
      var m = M[b.k], has = m.cap != null || m.al != null || m.ac != null, occ = m.cap > 0 && m.al != null ? m.al / m.cap * 100 : null;
      var dAl = has ? (m.al || 0) - m.rh : null, dAc = has ? (m.ac || 0) - m.ra : null;
      return { m: m, dAl: dAl, dAc: dAc, c: [C(b.l, { d: b.k }), nz(m.cap), nz(m.av), nz(m.al), nz(m.ac), occ == null ? C('—') : C(NF.format(occ) + ' %', { n: occ, cls: occ > 100 ? 'bad' : '' }),
        m.ut == null ? C('—') : C(NF.format(m.ut) + ' %', { n: m.ut }), C(fN(m.rh), { n: m.rh }), ec(dAl), C(fN(m.ra), { n: m.ra }), ec(dAc)] };
    });
    var T0 = d.gran === 'w' ? 'resource_aggregate_weekly' : 'resource_aggregate_monthly';
    var cols = [{ l: d.gran === 'w' ? 'Semaine (lundi)' : 'Mois', href: listLink(T0, 'user=' + d.uid + '^' + d.col + '>=' + d.lo + '^' + d.col + '<=' + d.hi) }, { l: 'Capacité' + uS(), num: 1 }, { l: 'Disponibilité' + uS(), num: 1 }, { l: 'Alloué agrégat' + uS(), num: 1 }, { l: 'Réel agrégat' + uS(), num: 1 }, { l: 'Occupation', num: 1 }, { l: 'Utilisation', num: 1 },
      { l: 'Alloué alloc.' + uS(), num: 1, href: listLink('resource_allocation_daily', 'user=' + d.uid + '^date>=' + d.lo + '^date<=' + d.hi) }, { l: 'Écart alloué' + uS(), num: 1 }, { l: 'Réel alloc.' + uS(), num: 1 }, { l: 'Écart réel' + uS(), num: 1 }];
    box.appendChild(h('div', { cls: 'card' }, [h('div', { cls: 'ct', text: 'Agrégats ' + (d.gran === 'w' ? 'hebdomadaires' : 'mensuels') + ' (' + frDate(d.lo) + ' → ' + frDate(d.hi) + ')' }),
      h('div', { cls: 'mt', text: 'Les périodes sont prises entières (' + (d.gran === 'w' ? 'semaines du lundi au dimanche' : 'mois complets') + '). Écart = agrégat − allocations quotidiennes sur la même période. Occupation = alloué agrégat / capacité.' }),
      granBar(function () { render(); }),
      dtable({ name: 'agregats', cols: cols, rows: R, totals: function (vis) {
        var S2 = { cap: 0, av: 0, al: 0, ac: 0, rh: 0, ra: 0, dA: 0, dC: 0, hc: false, ha: false }, hasD = false;
        vis.forEach(function (r) { var m = r.m; S2.cap += m.cap || 0; S2.av += m.av || 0; S2.al += m.al || 0; S2.ac += m.ac || 0; S2.rh += m.rh; S2.ra += m.ra; if (r.dAl != null) { S2.dA += r.dAl; S2.dC += r.dAc; hasD = true; } });
        return [C('Σ'), C(fN(S2.cap)), C(fN(S2.av)), C(fN(S2.al)), C(fN(S2.ac)), C(S2.cap > 0 ? NF.format(S2.al / S2.cap * 100) + ' %' : '—'), C(''), C(fN(S2.rh)), hasD ? ec(S2.dA) : C('—'), C(fN(S2.ra)), hasD ? ec(S2.dC) : C('—')]; } })]));
    box.appendChild(relCard(d.uid));
  }

  var LOADERS = { ra: loadRA, tc: loadTC, rl: loadRL, ag: loadAG }, DRAW = { ra: drawRA, tc: drawTC, rl: drawRL, ag: drawAG };
  async function renderTab(tab) {
    var per = S.data.per, key = [S.uid, tab.k, per.f, per.t, P.force, tab.k === 'ag' ? P.gran : ''].join('|'), ld = S.cache[key], t0 = performance.now(), r0 = REQ;
    if (!ld) {
      main.textContent = ''; main.appendChild(phLine('Chargement…'));
      try { ld = S.cache[key] = await LOADERS[tab.k](S.uid, per, P.gran); console.debug('[snus] ' + tab.t + ' : ' + (REQ - r0) + ' requêtes, ' + Math.round(performance.now() - t0) + ' ms, mode ' + modeUsed); }
      catch (e) { if (S.tab === tab.k) errBox(e, function () { delete S.cache[key]; renderTab(tab); }); return; }
    }
    if (S.tab !== tab.k || !S.data || ld.uid !== S.uid) return;
    main.textContent = ''; DRAW[tab.k](main, ld); mode.textContent = 'Mode : ' + modeUsed + (fallbackWhy ? ' (' + fallbackWhy + ')' : '') + ' · ' + REQ + ' requêtes cumulées'; mode.title = mode.textContent;
  }

  /* ---------- Coque : overlay, barre du haut, onglets ---------- */
  var CSS = [
    '#snus-overlay{position:fixed;inset:0;z-index:2147483647;display:flex;font-family:Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;background:rgba(9,14,52,.40);backdrop-filter:blur(4px);padding:16px}',
    '#snus-overlay *{box-sizing:border-box}',
    '#snus-win{margin:auto;width:90vw;height:90vh;display:flex;flex-direction:column;background:#fff;border:1px solid #E5E7EB;border-radius:12px;box-shadow:0 25px 50px -12px rgba(9,14,52,.25);overflow:hidden;color:#1F2937;font-size:13px}',
    '#snus-top{display:flex;align-items:center;gap:8px;padding:8px 14px;border-bottom:1px solid #E5E7EB;flex-wrap:nowrap}',
    '#snus-top>*{flex-shrink:0;white-space:nowrap}#snus-top .fld,#snus-top .btn{padding:5px 9px;font-size:12px}#snus-top input[type=date]{width:128px}',
    '#snus-top>input[type=text],#snus-top>input:not([type]){flex:1 1 150px;min-width:110px;max-width:260px}',
    '#snus-top>#snus-mode{flex:1 1 0;min-width:0;overflow:hidden;text-overflow:ellipsis;text-align:right}',
    '@media (max-width:1180px){#snus-top{flex-wrap:wrap}#snus-top>#snus-mode{flex:1 1 100%;text-align:left}}',
    '#snus-top h2{margin:0;font-size:15px;font-weight:700;color:#090E34}',
    '.ver{font-size:11px;color:#6B7280;font-weight:400;margin-left:6px}',
    '.fld{padding:7px 10px;border:1px solid #D1D5DB;border-radius:8px;font:inherit;background:#fff;color:#374151;outline:none}',
    '.fld:focus{border-color:#3758F9;box-shadow:0 0 0 3px rgba(55,88,249,.12)}.fld.det{border-color:#22C55E;background:#F0FDF4}',
    '.btn{padding:7px 14px;border-radius:8px;border:1px solid #3758F9;background:#3758F9;color:#fff;font:inherit;font-weight:500;cursor:pointer}.btn:hover{background:#1B44C8}.btn:disabled{opacity:.5;cursor:default}',
    '.btn.sec{background:#fff;color:#374151;border-color:#D1D5DB}.btn.sec:hover{background:#F3F4F6}.btn.on{background:#EEF2FF;color:#3758F9;border-color:#3758F9}',
    '.sp{flex:1}',
    '#snus-overlay :focus-visible{outline:2px solid #3758F9;outline-offset:2px}',
    '#snus-close{margin-left:auto;width:30px;height:30px;border-radius:8px;border:1px solid #E5E7EB;background:#F3F4F6;color:#6B7280;cursor:pointer;font-size:16px}#snus-close:hover{background:#FEF2F2;color:#DC2626;border-color:#FECACA}',
    '#snus-mode{font-size:11px;color:#6B7280}',
    '#snus-tabs{display:flex;gap:4px;padding:8px 16px;background:#F9FAFB;border-bottom:1px solid #E5E7EB;flex-wrap:wrap}',
    '.tab{padding:5px 12px;border-radius:9999px;border:1px solid #E5E7EB;background:#fff;font:inherit;font-size:12px;font-weight:600;cursor:pointer;color:#374151}.tab:hover{background:#F3F4F6}.tab.act{color:#fff;border-color:transparent}',
    '.tab .bg{margin-left:6px;font-weight:500;opacity:.85}',
    '#snus-main{flex:1;overflow:auto;padding:14px 18px;background:#F9FAFB}',
    '.card{background:#fff;border:1px solid #E5E7EB;border-radius:10px;padding:12px 14px;margin-bottom:12px}',
    '.ct{font-weight:700;color:#090E34;margin-bottom:8px}.idn{font-size:17px;font-weight:700;color:#090E34}.ids{color:#6B7280;margin:2px 0 8px}',
    '.idm{display:flex;gap:6px;flex-wrap:wrap;align-items:center}.chip{background:#F3F4F6;border-radius:9999px;padding:2px 10px;font-size:12px}',
    '.ql{color:#3758F9;text-decoration:none;font-size:12px;margin-right:10px}.ql:hover{text-decoration:underline}',
    '.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:12px}',
    '.tile{background:#fff;border:1px solid #E5E7EB;border-top:3px solid #D1D5DB;border-radius:10px;padding:10px 12px}.tile.click{cursor:pointer}.tile.click:hover{background:#F9FAFB}',
    '.tl{font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:#6B7280;font-weight:600}.tv{font-size:20px;font-weight:700;color:#090E34;margin-top:2px}.ts{font-size:11px;color:#6B7280}',
    '.tile.bad .tv{color:#DC2626}.tile.good .tv{color:#16A34A}',
    '.al{padding:3px 0}.al.err{color:#B42318}.al.warn{color:#B45309}.al.ok{color:#16A34A}',
    '.mt{color:#6B7280;font-size:12px;margin:6px 0}.bad{color:#DC2626}.good{color:#16A34A}',
    '.hm{display:grid;grid-template-columns:repeat(7,52px);gap:3px;margin:4px 0}.hmh{font-size:10px;color:#6B7280;text-align:center}',
    '.hc{height:38px;border-radius:5px;background:#F3F4F6;font-size:10px;color:#6B7280;display:flex;flex-direction:column;justify-content:space-between;padding:2px 4px}.hc .hd{line-height:1}.hc .hv{font-size:11px;font-weight:600;text-align:right;line-height:1}',
    '.hc.l1{background:#DBEAFE}.hc.l2{background:#93C5FD}.hc.l3{background:#3B82F6;color:#fff}.hc.over{background:#DC2626;color:#fff}.hc.ok{background:#D1FAE5;color:#065F46}.hc.under{background:#FED7AA;color:#9A3412}.hc.out{opacity:.35}.hc.we{outline:1px dashed #D1D5DB}',
    '.tw{overflow:auto;max-height:50vh;border:1px solid #E5E7EB;border-radius:6px;margin-top:8px}',
    '.tb{border-collapse:collapse;width:100%}.tb th{position:sticky;top:0;background:#F3F4F6;text-align:left;padding:6px 10px;border-bottom:1px solid #E5E7EB;font-size:12px;white-space:nowrap}',
    '.tb td{padding:5px 10px;border-bottom:1px solid #F3F4F6;white-space:nowrap}.n{text-align:right!important;font-variant-numeric:tabular-nums}',
    '.pick{padding:8px 12px;border:1px solid #E5E7EB;border-radius:8px;background:#fff;margin-bottom:6px;cursor:pointer}.pick:hover{background:#EEF2FF;border-color:#3758F9}',
    '.err-box{background:#FEF2F2;border:1px solid #FECACA;color:#B42318;border-radius:8px;padding:10px 12px;margin-bottom:10px}',
    '.ph{color:#6B7280;margin-bottom:10px}',
    '.fld.sm,.btn.sm{padding:4px 8px;font-size:12px}',
    '.tools{display:flex;gap:8px;align-items:center;margin:6px 0 0}',
    '.tb tfoot td{position:sticky;bottom:0;background:#F3F4F6;font-weight:700;border-top:2px solid #D1D5DB}.tb th{cursor:pointer;user-select:none}',
    '#snus-tip{display:none;position:fixed;z-index:2147483647;max-width:340px;padding:8px 11px;border-radius:8px;background:#111827;color:#fff;font-size:12px;font-weight:400;line-height:1.45;text-transform:none;letter-spacing:0;box-shadow:0 8px 24px rgba(0,0,0,.25);pointer-events:none;white-space:normal}',
    '.ii{display:inline-block;width:13px;height:13px;line-height:13px;margin-left:4px;border-radius:50%;background:#E5E7EB;color:#4B5563;font:italic 600 10px Georgia,serif;text-align:center;cursor:help;vertical-align:middle;text-transform:none;letter-spacing:0}.ii:hover{background:#3758F9;color:#fff}',
    '.hl{margin-left:4px;color:#3758F9;text-decoration:none;font-weight:700}.cl{color:#3758F9;text-decoration:none}.cl:hover{text-decoration:underline}',
    '.ro{margin-left:6px;color:#3758F9;text-decoration:none;visibility:hidden;font-size:11px}.tb tr:hover .ro{visibility:visible}.tb tbody tr:hover td{background:#F7FAFC}',
    '.st{font-weight:600}.st-pend{color:#6B7280}.st-subm{color:#B45309}.st-appr{color:#16A34A}.st-proc{color:#0E7490}.st-rej{color:#DC2626}.st-rec{color:#C2410C}'
  ].join('');

  var st = h('style', { id: CSSID }); st.textContent = CSS;
  var ov = h('div', { id: ID }), win = h('div', { id: 'snus-win', role: 'dialog', 'aria-label': 'Utilisateur : charge et time cards' });
  var inp = h('input', { cls: 'fld', placeholder: 'Nom, e-mail ou sys_id' });
  var preset = h('select', { cls: 'fld', onchange: function () { P.preset = preset.value; save(); syncDates(); if (P.preset !== 'custom') refresh(false); } },
    [['cur', 'Mois courant'], ['prev', 'Mois précédent'], ['q', 'Trimestre'], ['y', 'Année civile'], ['custom', 'Personnalisé']].map(function (x) { return h('option', { value: x[0], text: x[1] }); }));
  var dFrom = h('input', { type: 'date', cls: 'fld', onchange: function () { P.from = dFrom.value; P.preset = 'custom'; preset.value = 'custom'; save(); refresh(false); } });
  var dTo = h('input', { type: 'date', cls: 'fld', onchange: function () { P.to = dTo.value; P.preset = 'custom'; preset.value = 'custom'; save(); refresh(false); } });
  var bUnit = h('button', { cls: 'btn sec', onclick: function () { P.unit = P.unit === 'h' ? 'j' : 'h'; save(); syncBtns(); render(); } });
  var bCost = h('button', { cls: 'btn sec', onclick: function () { P.costs = !P.costs; save(); syncBtns(); render(); } });
  var bForce = h('button', { cls: 'btn sec', title: 'Désactive l’agrégation serveur (test du repli)', onclick: function () { P.force = !P.force; save(); syncBtns(); refresh(true); } });
  var bRe = h('button', { cls: 'btn sec', text: 'Recalculer', onclick: function () { refresh(true); } });
  var mode = h('span', { id: 'snus-mode' }), main = h('div', { id: 'snus-main' }), tabs = h('div', { id: 'snus-tabs' });
  var bLoad = h('button', { cls: 'btn', text: 'Charger', onclick: function () { search(inp.value.trim()); } });
  inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') search(inp.value.trim()); });
  function syncDates() { var p = periodOf(); dFrom.value = p.f; dTo.value = p.t; preset.value = P.preset; }
  function syncBtns() {
    bUnit.textContent = 'Unité : ' + (P.unit === 'j' ? 'jours-homme' : 'heures');
    bCost.textContent = P.costs ? 'Coûts : oui' : 'Coûts : non'; bCost.className = 'btn sec' + (P.costs ? ' on' : '');
    bForce.textContent = P.force ? 'Ligne à ligne : forcé' : 'Forcer ligne à ligne'; bForce.className = 'btn sec' + (P.force ? ' on' : '');
  }
  win.appendChild(h('div', { id: 'snus-top' }, [h('h2', null, [h('span', { text: 'Utilisateur' }), h('span', { cls: 'ver', text: VER })]), inp, bLoad, preset, dFrom, dTo, bUnit, bCost, bRe, bForce, mode,
    h('button', { id: 'snus-close', title: 'Fermer (Échap)', 'aria-label': 'Fermer', text: '✕', onclick: close })]));
  win.appendChild(tabs); win.appendChild(main); ov.appendChild(win);
  document.head.appendChild(st); document.body.appendChild(ov);
  function onKey(e) { if (e.key === 'Escape') close(); }
  function close() { ov.remove(); st.remove(); document.removeEventListener('keydown', onKey, true); }
  ov._close = close; document.addEventListener('keydown', onKey, true);
  ov.addEventListener('click', function (e) { if (!e.target.classList || !e.target.classList.contains('ii')) tipHide(); });
  ov.addEventListener('scroll', tipHide, true);

  function setTab(k) { S.tab = k; P.tab = k; save(); render(); }
  function drawTabs() {
    tabs.textContent = '';
    TABS.forEach(function (x) {
      var b = h('button', { cls: 'tab' + (S.tab === x.k ? ' act' : ''), onclick: function () { setTab(x.k); } }, [h('span', { text: x.t }), S.data && x.cnt ? h('span', { cls: 'bg', text: NF0.format(S.data.cnt[x.cnt]) }) : null]);
      if (S.tab === x.k) b.style.background = x.c;
      tabs.appendChild(b);
    });
  }
  function errBox(e, retry) {
    main.textContent = '';
    main.appendChild(h('div', { cls: 'err-box' }, [h('div', { text: (e.status === 403 ? 'Accès refusé (ACL) ' : '') + e.message + (e.status ? ' [' + e.status + ']' : '') }), h('button', { cls: 'btn', style: 'margin-top:8px', text: 'Réessayer', onclick: retry })]));
  }
  function render() {
    drawTabs(); mode.textContent = S.data ? 'Mode : ' + modeUsed + (fallbackWhy ? ' (' + fallbackWhy + ')' : '') + ' · ' + S.data.req + ' requêtes · ' + S.data.ms + ' ms' : ''; mode.title = mode.textContent;
    main.textContent = '';
    if (!S.data) return;
    var tab = TABS.filter(function (x) { return x.k === S.tab; })[0] || TABS[0];
    if (tab.k === 'ov') return renderOverview(main, S.data);
    if (LOADERS[tab.k]) return renderTab(tab);
    main.appendChild(h('div', { cls: 'ph', text: tab.t + ' : ' + NF0.format(S.data.cnt[tab.cnt]) + ' enregistrement(s) sur la période (' + frDate(S.data.per.f) + ' → ' + frDate(S.data.per.t) + '). Détail intégré au lot 3 ; en attendant, liens vers les listes classiques :' }));
    main.appendChild(h('div', { cls: 'card' }, quickLinks(tab.k, S.uid, S.data.per)));
  }
  async function refresh(clear) {
    if (!S.uid) return;
    if (clear) { S.cache = {}; S.rel = null; modeUsed = 'agrégation serveur'; fallbackWhy = ''; }
    main.textContent = ''; main.appendChild(h('div', { cls: 'ph', text: 'Chargement…' }));
    try {
      S.data = await loadOverview(S.uid, periodOf());
      if (S.rel) S.rel.uid = S.uid;
      render();
    } catch (e) { S.data = null; drawTabs(); errBox(e, function () { refresh(true); }); }
  }
  async function search(q) {
    if (!q) return;
    if (HEX32.test(q)) { S.uid = q; S.rel = null; inp.classList.remove('det'); return refresh(true); }
    main.textContent = ''; main.appendChild(h('div', { cls: 'ph', text: 'Recherche…' }));
    try {
      var r = (await J(TBL + 'sys_user?sysparm_query=' + enc('nameLIKE' + q + '^ORemailLIKE' + q + '^ORuser_nameLIKE' + q + '^ORDERBYname') + '&sysparm_limit=20&sysparm_fields=sys_id,name,email,title,active&sysparm_display_value=all' + EXC)).j.result || [];
      if (!r.length) { main.textContent = ''; main.appendChild(h('div', { cls: 'err-box', text: 'Aucun utilisateur trouvé pour « ' + q + ' ».' })); return; }
      if (r.length === 1) { S.uid = sv(r[0].sys_id); S.rel = null; return refresh(true); }
      main.textContent = ''; main.appendChild(h('div', { cls: 'ph', text: r.length + ' résultats, choisis un utilisateur :' }));
      r.forEach(function (x) { main.appendChild(h('div', { cls: 'pick', text: dv(x.name) + ' · ' + dv(x.email) + (dv(x.title) ? ' · ' + dv(x.title) : '') + (sv(x.active) === 'false' ? ' (inactif)' : ''), onclick: function () { S.uid = sv(x.sys_id); S.rel = null; inp.value = S.uid; refresh(true); } })); });
    } catch (e) { errBox(e, function () { search(q); }); }
  }

  /* ---------- Démarrage ---------- */
  syncDates(); syncBtns(); drawTabs();
  var det = detectUser();
  if (det) { inp.value = det; inp.classList.add('det'); S.uid = det; refresh(true); }
  else main.appendChild(h('div', { cls: 'ph', text: 'Aucune fiche utilisateur détectée : saisis un nom, un e-mail ou un sys_id, puis « Charger ».' }));
})();
