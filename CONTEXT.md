# sn-fusion / Project Navigator — Contexte développement

## Architecture
- Bookmarklet JS minifié (un seul fichier, ~82KB)
- Chargé via jsDelivr CDN : `https://cdn.jsdelivr.net/gh/sandraponard-lgtm/sn-bookmarklet@main/sn-project-hierarchy.js?t=DATE`
- Le `?t=DATE.now()` est dans le loader bookmark pour forcer le cache-bust

## Fonctions clés internes
| Fonction | Rôle |
|----------|------|
| `rn(n)` | Rendu d'une ligne de l'arbre (tree row) |
| `nn(n, {rec:e, isP:t})` | Rendu du panel détail. `e` = objet data ServiceNow |
| `o(n)` | Renderer générique d'un champ (dates, texte) |
| `oC(n)` | Renderer spécifique coûts : lit `e[n.f].value` (nombre brut EUR) + Intl.NumberFormat fr-FR |
| `tn(n)` | Parser numérique générique (pour les minilistes) |
| `tnCost(n)` | Parser coûts pour display dans ORDY tab |
| `l(n)` | Parser numérique dans la fonction recon (closure locale) |
| `T(url)` | fetch() wrapper → retourne une **Response** : toujours `await (await T(url)).json()` (tous les autres appels le font) |
| `sn(...)` | Rendu d'une minilist |
| `window.snfusOpenCostRecon` | Fonction réconciliation des coûts |

## Arrays de configuration
| Variable | Contenu |
|----------|---------|
| `l[]` | Boutons workspace (Project Workspace, Planning, Resources…) |
| `i[]` | Quick links nav avec `grp`: cl/cp/ex/ra/tc |
| `d[]` | Définitions minilists (ra, rad, tc, cp, ex) |
| `m[]` | Champs coûts : cost, capex_cost, opex_cost, budget_cost, work_cost |
| `q{}` | Groupes nav : Accès rapide / Plans de coût / Dépenses / Ressources / Cartes de temps |

## API ServiceNow — comportement des champs currency
Les champs de type `currency` retournent avec `sysparm_display_value=all` :
```json
{
  "cost": {
    "display_value": "€7,315.9579",        // converti en EUR, format US, trop de décimales
    "currency_display_value": "USD;8000.00", // valeur source en devise native
    "value": "7315.9579"                    // nombre brut EUR (à utiliser pour calculs)
  }
}
```
**Règle** : toujours utiliser `value` (nombre brut) pour les calculs et reformater avec `Intl.NumberFormat('fr-FR', {min/maxFractionDigits:2})`.

Les champs "project currency" simples (non-currency type) :
```json
{
  "amount_project_currency": {
    "display_value": "2,000",   // PIÈGE : virgule = séparateur milliers, pas décimale !
    "value": "2000"             // toujours utiliser value directement
  }
}
```

## Bugs corrigés (historique)
1. **CSS real newlines** dans JS string → utiliser `\\n` (littéral deux caractères)
2. **`D()` sur champs coûts** → retourne `"€7,315.9579"` → remplacé par `oC()` avec `Intl.NumberFormat`
3. **Parser `dvStr`** : `"2,000"` interprété comme `2.0` → utiliser `value` directement
4. **Recon sans `.json()`** (cause des 0.00) : `T()` retourne une Response ; la réconciliation lisait `e.result` directement → toujours vide. Corrigé en v2026-11-27.2 (wrapper local `J` = `T(u).then(r=>r.json())`). L'ancienne note « T() retourne du JSON parsé » était fausse.

## Tables ServiceNow utilisées
| Table | Usage | Champs clés |
|-------|-------|-------------|
| `pm_project` | Projet racine | sys_id, number, short_description, cost, work_cost, capex_cost, opex_cost, budget_cost |
| `pm_project_task` | Tâches | sys_id, number, short_description, parent, top_task, wbs, cost, work_cost |
| `fm_expense_line` | Lignes de dépense | source_id (→ projet), amount, amount_project_currency |
| `cost_plan` | Plans de coût | task (→ projet/tâche), actual_cost_project_currency, cost_default_currency |
| `resource_allocation_daily` | Allocations daily | allocation→resource_assignment→top_task, allocated_cost, actual_cost (decimal ; pas de planned_cost) |
| `sn_plng_att_core_resource_assignment` | Resource assignments | top_task, assignment_type (user/group) |

## ⚠ Types de montants — lire le bon nombre (confirmé sur SC_Pourpre)
| Type dico | Nombre à lire | Devise |
|---|---|---|
| `currency` (cost, work_cost, amount, allocated_cost de resource_plan/allocation…) | `.value` | EUR converti (devise de l'utilisateur) ; natif dans `currency_display_value` (`"USD;2000.00"`) |
| `currency2` (`*_project_currency`, `*_invst_currency`, `*_demand_currency` de pm_project, pm_project_task, resource_plan, resource_allocation) | **`currency_display_value.split(";")[1]`** — `.value` est un sys_id, PAS un nombre (`parseFloat` donne des valeurs fausses) | devise avant le `;` |
| `decimal` (cost_plan.*, cost_plan_breakdown.*, fm_expense_line.amount_project_currency, resource_allocation_daily.allocated_cost/actual_cost) | `.value` (jamais `display_value`) | devise du champ : project = USD ici |
- `actual_cost_project_currency` est `decimal` sur cost_plan mais `currency2` sur pm_project/pm_project_task/resource_plan/resource_allocation.
- Ne pas comparer/additionner un champ `currency` (EUR) et un `decimal` `*_project_currency` (USD) sans conversion ; ne pas suffixer « € » un `decimal` project currency.
- `resource_allocation_daily.planned_cost` n'existe pas (colonne retirée de la minilist RAD). `time_card` n'a aucun champ monétaire.
- Référence complète (tous champs et types) : doc de projet `sn-tables-reference.md`.

## Requêtes recon
```
fm_expense_line?sysparm_query=source_id=SYS_ID&sysparm_fields=amount_project_currency
cost_plan?sysparm_query=task=SYS_ID&sysparm_fields=actual_cost_project_currency
resource_allocation_daily?sysparm_query=allocation.resource_assignment.top_task=SYS_ID^allocation.resource_assignment.assignment_type=user&sysparm_fields=allocated_cost,actual_cost
```

## Données de démo (instance ispconsultingdemo08)
- Projet de test : PRJ0010436 `SC_Pourpre`, sys_id = `4934d4d5fb3c5b10d9ddf5028eefdc60`
- 1 expense line EXP0010110 : amount.value=1822.3235 (EUR affiché, natif USD;2000.00), amount_project_currency.value="2000" (USD)
- 1 cost plan Resource_Internal_Opex : actual_cost_project_currency.value="2000"
- RAD : allocated_cost présent (162.5, 150… = heures × 50, `decimal` en USD), actual_cost = chaîne vide "" (projet futur)
- Devise du projet = USD, devise fonctionnelle = USD, devise d'affichage de l'utilisateur = EUR

## Module « Diagnostic des coûts » (`sn-cost-diagnostic.js`) — v2026-11-28.1
- **Source lisible** : `src/sn-cost-diagnostic.src.js` ; **fichier servi (minifié)** : `sn-cost-diagnostic.js`. Build : `npx terser src/sn-cost-diagnostic.src.js -c -m -o sn-cost-diagnostic.js`, puis `node -e 'new Function(require("fs").readFileSync("sn-cost-diagnostic.js","utf8"))'`. Tests de la logique (API simulée, SC_Pourpre + 3 scénarios de sous-projets) : `node --test test/diag.test.js`.
- **Chargement** : bouton « 🔍 Diagnostic » (barre du haut, avec « 📊 Réconciliation » et « 👥 Ressources ») → `window.snfusOpenDiag()` injecte `sn-cost-diagnostic.js` depuis jsDelivr (`@main`). Pour tester une branche avant fusion : `window.snfusDiagRef='<sha du commit>'` dans la console, puis cliquer le bouton. Le résultat s'affiche dans la **console ORDY** (onglet ORDY, comme la réconciliation : `snfusSetTab('ordy')` puis écriture dans `#snfus-tab-ordy`) ; un clic sur le petit bouton ORDY d'une RA la remplace ; relancer le bouton recharge. Sans onglet ORDY (module chargé hors Project Navigator), repli sur une fenêtre modale. Lit `window._snfusNodes` (projet ouvert = `isRoot`, ancêtres `isAnc` ignorés). Lecture seule.
- **Mode « sous-projets » détecté à chaque ouverture, sur l'instance** (rien n'est supposé). Entrées : `work_cost` du projet ouvert (`actual_cost_project_currency`, currency2 → `currency_display_value`), Σ des lignes de dépense portées par le projet (hors Pending), copies remontées dont l'origine (chaîne `base_expense`) appartient à un sous-projet, Σ `work_cost` des sous-projets. Verdicts : `inclus_copie`, `inclus_calcul`, `separe`, `indetermine`, `sans_sous_projet`. Aucun verdict si : devises projet différentes, lecture partielle, `work_cost` illisible, sous-projets sans dépense, ou chiffres compatibles avec aucun modèle. Résultat exposé dans `window.snfusSubMode` et mis en cache par projet (`window._snfusDiagCache`, bouton Recalculer).
- **Propriétés** `com.snc.project.rollup.cost`, `glide.cost_mgmt.process_task_top_task`, `glide.cost_mgmt.calc_actual_cost` lues dans `sys_properties` à titre d'**indice** seulement (lecture possiblement bloquée par les droits : le verdict ne dépend pas d'elles) ; incohérence avec le verdict signalée dans le bandeau.
- **Pont de réconciliation** : lignes portées par le projet, propres / copies depuis ses tâches / copies depuis sous-projets / copies d'origine introuvable, lignes des tâches, Pending exclues, négatives (recall), recalled, sans cost plan, comparées à `work_cost`, Σ cost plans réel, Σ breakdowns requirement réel. Les copies ne s'additionnent jamais avec leur origine.
- **Breakdowns BÊTA** : par projet × période fiscale × `expense_type`, Σ `requirement` vs ligne(s) `task` (prévu et réel), écart brut sans verdict, dépenses comptées non copiées dont la date tombe dans la période (dates lues dans `fiscal_period.start_date/end_date`, non vérifié : colonne vide si illisible). Export CSV.
- **Vérifié sur ispconsultingdemo08 le 2026-11-30 (lecture seule, Chrome)** :
  - SC_Pourpre : pont conforme aux valeurs de référence (lignes portées 2 000 = copie remontée depuis la tâche, lignes des tâches 2 000, work_cost 2 000, écart 0, CP 2 000, breakdown requirement réel 2 000) ; breakdowns FY26: M11 / M12 corrects, colonne Dépenses = 2 000 / 0.
  - Propriétés lisibles avec ce compte : `com.snc.project.rollup.cost` = false, `glide.cost_mgmt.process_task_top_task` = true, `glide.cost_mgmt.calc_actual_cost` = true. Elles collent avec la copie remontée observée (process_task_top_task = true) ; le cumul des sous-projets se fait donc par copie de lignes et non par `rollup.cost`.
  - PRJ0010357 (4 sous-projets à plat, 14 lignes) : verdict `inclus_copie`, confiance élevée ; work_cost parent 860 = 5 copies dont l'origine est un sous-projet (200 + 200 + 400 + 50 + 10) ; le parent ne porte aucune ligne propre.
  - Incohérences de données révélées (jeu de démo « SC_test_ALM ») : sous-projet PRJ0010359 work_cost 0 alors que ses tâches portent 400 ; PRJ0010364 work_cost 10 pour 50 sur ses tâches ; breakdown 2026 M09 opex : task réel 660 vs requirement réel 610 (écart 50) ; Σ breakdowns requirement réel 810 ≠ work_cost 860.
  - PRJ0010046 / PRJ0010020 : work_cost renseigné (200 000 / 116 750) mais aucune ligne de dépense ; `actual_cost_project_currency` vide → repli sur `work_cost` natif ; verdict `indetermine` (aucun verdict sans lignes).
  - Dans la démo plusieurs projets partagent le même numéro (ex. 3 enregistrements PRJ0010046) : la saisie par numéro de la hiérarchie peut charger le mauvais ; utiliser le sys_id.
  - `fiscal_period` : champs `start` / `end` (datetime, fuseau variable selon la période) ; pas de `start_date` / `end_date`.
- **Reste non vérifié** : le cas parent + sous-projets avec expense lines non copiées (mode `separe` ou `inclus_calcul`, vérifié seulement en simulation) ; sous-projets imbriqués sur plusieurs niveaux ; lecture de `sys_properties` avec le compte de l'instance cliente ; volume sur un gros projet (limite 40 pages × 500, lecture partielle signalée) ; une ligne `task` par période ou une par `expense_type` (observé : une par période et par type, M09 capex et opex séparés).
- Voir le doc de projet `sn-sous-projets-cout-rollup.md` pour les hypothèses et le plan de vérification sur l'instance.

## Module « Ressources du projet » (`sn-project-resources.js`) — v2026-12-01.4 (lots 1 à 3)
- **Source lisible** : `src/sn-project-resources.src.js` ; **fichier servi (minifié)** : `sn-project-resources.js`. Build : `npx terser src/sn-project-resources.src.js -c -m -o sn-project-resources.js`, puis `node -e 'new Function(require("fs").readFileSync("sn-project-resources.js","utf8"))'`. Tests (API simulée) : `node --test test/res.test.js`.
- **Chargement** : bouton « 👥 Ressources » (barre du haut, zone à droite des onglets Workspace / Accès rapide…) → `window.snfusOpenRes()` injecte le module depuis jsDelivr. Pour tester une branche : `window.snfusResRef='<sha>'` dans la console, puis cliquer le bouton. Lit `window._snfusNodes`. Lecture seule. Le résultat s'affiche dans la **console ORDY** (onglet ORDY, comme la réconciliation : `snfusSetTab('ordy')` puis écriture dans `#snfus-tab-ordy`) ; un clic sur le petit bouton ORDY d'une RA la remplace ; relancer le bouton recharge. Sans onglet ORDY (module chargé hors Project Navigator), repli sur une fenêtre modale.
- **Vue « projet »** (complément de la vue « Utilisateur », qui reste la référence pour la charge d'une personne sur tous ses projets) : ressources allouées sur le projet ouvert et ses sous-projets ; alloué / réel en heures ou jours-homme (jours-homme = heures / 8 ; le champ natif `man_days` est arrondi à 2 décimales par ligne quotidienne, 160 h donnaient 20,05 JH ; il ne sert qu'à signaler un calendrier différent de 8 h par jour), coûts en devise du rate model (decimal, sans « € »), taux réel / alloué ; tableau par projet puis ressource (repliable, la ligne du projet = cumul de ses descendants) et tableau par ressource ; export CSV.
- **Rattachement (constaté sur SC_HIER_Projet chapeau PRJ0010458, ispconsultingdemo08, 2026-12-01)** : `top_task` des assignations et des allocations quotidiennes vaut toujours le projet RACINE ; `top_task=<sous-projet>` renvoie 0 ligne. Les lignes sont donc lues par `taskIN<ids du périmètre>` (lots de 150) et rattachées au projet propriétaire en remontant `parent` (même logique que le Diagnostic). `resource_allocation_daily` porte directement `task`, `top_task`, `user`. Équivalent en liste classique : `task.parent.number=<sous-projet>` (stats vérifiées : 85 lignes, 160 h pour PRJ0010461 ; 23 lignes, 80 h pour PRJ0010477).
- **Pas de double comptage** : le chapeau ne porte aucune ligne propre ; son total (240 h allouées, 44 h réelles, coût alloué 12 000, réel 2 200) = SP1 (160 h / 4 h / 8 000 / 200) + SP2 (80 h / 40 h / 4 000 / 2 000). Filtre `allocation.resource_assignment.assignment_type=user` conservé ; les assignations de groupe sont listées mais jamais additionnées.
- **Performance** : agrégation serveur (`/api/now/stats`, `group_by=task,user`, 6 champs sommés) ; repli automatique ligne à ligne (bouton « Forcer ligne à ligne » pour le tester) ; mode, nombre de requêtes et durée affichés (et `console.debug`) ; cache par projet racine (`window._snfusResCache`), bouton Recalculer.
- **Contrôles de couverture** (affichés en « Points d'attention ») : assignations rattachées au projet (`top_task`) mais sans tâche du périmètre ; allocations quotidiennes `top_task=<racine>` sans `task` ; assignations de groupe ; lignes dont la tâche n'est pas dans la hiérarchie chargée ; lecture partielle ; écart avec `resource_aggregate_monthly` (`task=<racine>`, catégories `project_allocated` / `project_actual`, vérifié : 240 h / 44 h sur SC_HIER) — uniquement quand le projet ouvert est la tête de la hiérarchie.
- **Reste non vérifié** : assignations de groupe dans une hiérarchie (aucune sur SC_HIER) ; sous-projets imbriqués sur plusieurs niveaux (logique testée en simulation seulement) ; gros volumes (limite 40 pages × 500 en repli) ; ventilation des agrégats par sous-projet (ils portent la tête de la hiérarchie).
- **Lot 2 — vue par mois et charge globale (v2026-12-01.3)** : section « Par mois », deux vues (choix mémorisé, `snfus.res.view`) : « Part du projet » (alloué / réel du projet par ressource et par mois, total, h ou JH) et « Occupation globale » (taux = (project_allocated + non_project_time) / capacity du mois, tous projets confondus ; orange > 85 %, rouge > 100 %, survol = détail en heures, colonne Pic). Export CSV des mois. Alerte « Surallocation » dans les points d'attention (uniquement sur les mois où la personne est allouée à ce projet).
- **Sources du lot 2 (vérifiées sur SC_HIER, 2026-12-01)** : `resource_aggregate_monthly` en `stats` groupé par `user,month_starts_on,category` ; catégories observées : `capacity`, `availability` (= capacité − alloué, non utilisée), `project_allocated`, `project_actual` (`non_project_time` absente sur ces deux personnes mais prévue par la doc). Part du projet = `task=<racine>` (uniquement quand le projet ouvert est la tête de la hiérarchie) ; sinon repli sur les allocations quotidiennes agrégées par mois en JS. Charge globale = `userIN<ressources>` sur les mois du projet. Exemple : Chloé Garnier nov. 2026 capacité 168 h, alloué 39,75 h (tout sur ce projet) ; Alice Martin déc. 2026 capacité 184 h, alloué 85 h dont 80 h sur ce projet. Aucun cas de surallocation sur cette instance (couvert par un test simulé).
- **Reste non vérifié (lot 2)** : valeur réelle de `non_project_time` ; cas d'une personne sans capacité (affichée « — ») ; agrégats en retard (l'écart avec les allocations est signalé par le contrôle du lot 1 sur le projet racine).
- **Lot 3 (v2026-12-01.4)** : (1) boutons Réconciliation / Diagnostic / Ressources déplacés dans la barre du haut (`#snfus-nav-tools`, `margin-left:auto` dans `#snfus-nav-tabs`), plus dans le panneau COÛTS ; Diagnostic et Ressources s'affichent dans ORDY. (2) Regroupement par ressource : sous un projet, une personne qui a plusieurs RA affiche son total puis une ligne par RA (lien vers l'assignation) ; même chose dans « Par ressource (total sur tout le projet) » ; le détail vient de `resource_allocation_daily` groupé par `task,user,allocation` puis `resource_allocation.resource_assignment`. (3) Correctif : en-tête du tableau par mois écrasait les premières lignes (th sticky à 44 px dans un conteneur défilant). (4) **Écart allocations / agrégats** : le message ne suppose plus « jobs en retard » ; quand l'écart dépasse l'arrondi, un bloc « Diagnostic de l'écart » détaille les allocations par type d'assignation (user / group / sans assignation), les agrégats par rattachement (racine / sous-projet / tâche) et les personnes ayant plusieurs RA sur une même tâche. (5) Vue par mois : la part du projet vient des agrégats de la racine **uniquement s'ils concordent** avec les allocations (sinon repli sur les allocations quotidiennes, raison affichée).
- **Écart constaté sur l'instance cliente (non diagnostiqué, 2026-12-01)** : alloué 22 664 h (allocations) contre 11 404 h (agrégats rattachés à la racine), réel 17 284 h contre 18 804 h. Hypothèses : agrégats rattachés à des sous-projets ou des tâches et non à la racine ; heures comptées en double côté allocations ; réel des agrégats issu d'autres sources. À trancher avec le bloc « Diagnostic de l'écart ».
- À venir (lots suivants) : vue hebdomadaire, time cards du projet, écarts avec la réconciliation des coûts.

## Version courante : v2026-12-01.4 (Ressources et Diagnostic dans la console ORDY, boutons en haut, RA, diagnostic d'écart, voir ci-dessus) — v2026-12-01.3 : vue par mois, occupation globale — v2026-12-01.2 : bouton « 👥 Ressources » et module lot 1 — précédente : v2026-12-01.1 (réconciliation : tri retiré, écart sur 9 colonnes, planifié masquable)
- Réconciliation : plus de tri au clic sur les en-têtes (`data-nosort` sur la table, garde dans le handler global `snfusSortInit`) ; l'ordre reste celui de l'arbre.
- Écart A − B : 9 colonnes (EX/RAD alloué/RAD réel séparés projet / tâches, CP, actual_cost_project_currency, work_cost) ; « — » si la colonne ne s'applique pas à la ligne ; défaut work_cost − actual_cost_project_currency.
- Bouton « Masquer / Afficher le planifié » (classe `snfus-hide-plan`, cellules `data-g=p`) ; choix gardé pour la session.
- Liens vers l'UI classique : `/<table>.do?sys_id=<id>` en direct (l'ancienne forme `/now/nav/ui/classic/params/target/<table>.do?sys_id=` non encodée ne marchait pas).
- Diagnostic (v2026-12-01.1) : indice « propriété peut-être modifiée après la création des données » retiré (inexact : `rollup` sur pm_project/planned_task est un indicateur « a des enfants », pas un réglage de coût ; 117/119 projets à false n'ont pas d'enfants, 68/85 à true en ont).

## Version précédente : v2026-11-30.5 (réconciliation : lecture simplifiée)
- Arbre : le bouton rouge ↗ au survol est remplacé par une icône 🔗 toujours visible avant le numéro (projets et tâches, UI classique).
- Réconciliation : les projets parents du projet ouvert sont affichés (gris, badge « parent »), exclus des totaux ; en-tête à 3 niveaux (Planifié / Réalisé → table → détail) ; plus de cumul ni de somme pour les champs actual_cost_project_currency / work_cost ; Écart = A − B sur deux colonnes choisies (listes déroulantes, défaut Σ EX − actual_cost_project_currency ; mesures ex, cp, ac, wc, ra, rr portées par data-* sur chaque ligne ; `snfusRecGap()`).

## Version précédente : v2026-11-30.4 (tâches d'un sous-projet)
- Piège confirmé sur l'instance : une tâche d'un sous-projet a `top_task` = projet **racine** (pas le sous-projet) et `sub_tree_root` = le sous-projet. Charger les tâches avec `top_task=<id>^ORsub_tree_root=<id>` ; avec `top_task` seul, un sous-projet ouvert n'avait aucune tâche (arbre et réconciliation vides). Vérifié sur SC_HIER (PRJ0010461 + tâche) et SC_test_ALM (PRJ0010357 : 5 projets, 9 tâches imbriquées).

## Version précédente : v2026-11-30.3 (ancêtres du projet ouvert)
- `ln(n)` (chaîne des projets parents) était faux : il empilait le projet ouvert lui-même et omettait le projet racine le plus haut. Sur un sous-projet (ou une tâche d'un sous-projet), l'arbre affichait donc le sous-projet en double et jamais son vrai parent. Corrigé : `ln` renvoie les ancêtres (parent le plus proche en premier, racine incluse), sans le projet ouvert.

## Version précédente : v2026-11-30.2 (réconciliation : colonne actual_cost_project_currency)
- Réconciliation : nouvelle colonne « actual_cost_project_currency » (champ du projet/tâche, devise projet) ; la colonne « work_cost » lit désormais uniquement le champ `work_cost` (montant natif, comme le panneau Project Navigator) ; l'écart compare les deux.
- Correctif : en v2026-11-30.1 le pied de tableau de la réconciliation avait remplacé par erreur le pied (`<tfoot>`) des minilists (regex trop large) ; restauré, le pied de la réconciliation est corrigé au bon endroit. Piège : ne jamais remplacer `<tfoot>` par regex sans borner sur `snfusOpenCostRecon`.

## Version précédente : v2026-11-30.1 (réconciliation en arbre)
- Tableau « Réconciliation » : lignes dans l'ordre de l'arbre (sous-projets d'abord, puis tâches triées par wbs numérique, via `parent`), indentation par profondeur, ▾/▸ pour replier/déplier, boutons « Tout replier / Tout déplier ». Helpers : `_snfusRecOrder`, `_snfusRecRows`, `snfusRecToggle`, `snfusRecAll`.
- Sous chaque nœud qui a des enfants : ligne grise « Σ » = cumul du nœud + descendants (même colonne ; colonnes projet/tâches séparées par type). Attention : work_cost et RAD « sur le projet » d'un parent contiennent déjà ses enfants → double comptage dans le cumul (signalé dans la légende).
- Clic sur un chiffre de somme (EX, CP, RAD, cumuls, pieds de tableau) → vue liste filtrée (nouvel onglet) ; clic sur un champ (work_cost) ou sur la ligne → enregistrement. Liste du cumul work_cost = `planned_task_list` (sys_idIN).

## Version précédente : v2026-11-28.1 (hierarchie : bouton Diagnostic) — historique précédent ci-dessous
- v2026-11-28.1 : ajout du bouton « 🔍 Diagnostic » et du chargeur `snfusOpenDiag` (voir ci-dessus) ; aucun autre changement dans la réconciliation.

## Version précédente : v2026-11-27.15
- v2026-11-27.15 : compteurs RA / TC / CP / EX de l'arbre préchargés au chargement de la hiérarchie (6 requêtes `/api/now/stats?sysparm_count=true&sysparm_group_by=…` par lot de 150 nœuds, au lieu de 6 requêtes à chaque survol ; le survol reste le repli si l'API échoue). La réconciliation par agrégation découpe aussi ses requêtes en lots de 150 identifiants (limite de longueur d'URL).
- v2026-11-27.14 : repli ligne à ligne de la réconciliation : un seul appel RAD (allocated_cost + actual_cost) au lieu de deux (4 requêtes par nœud au lieu de 5).
- v2026-11-27.13 : réconciliation par agrégation serveur (`/api/now/stats`, sommes groupées par nœud : EX par source_id, CP par task, RAD par allocation.resource_assignment.task, projets par top_task) + 2 lectures groupées de work_cost : une poignée d'appels au lieu de 5 par nœud et plus de lignes à télécharger. Repli automatique sur l'ancienne lecture ligne à ligne si l'API stats échoue ; le mode utilisé est affiché dans l'en-tête de la réconciliation. Validé sur SC_Pourpre (mêmes valeurs que la lecture ligne à ligne).
- v2026-11-27.12 : (1) réconciliation, colonne « Écart » (max − min entre Σ EX, work_cost, Σ RAD réel, + Σ CP sur la ligne projet ; ✓ si < 0,01) ; (2) filtre rapide au-dessus des minilistes de plus de 3 lignes (insensible casse/accents, compteur n / N, les lignes Breakdown suivent leur ligne parente).
- v2026-11-27.11 : tri des colonnes sur toutes les tables (minilistes, breakdown, réconciliation) : clic sur un en-tête = tri croissant puis décroissant (▲/▼). Nombres (formats fr et US), dates jj-mm-aaaa et texte gérés ; valeurs vides toujours en dernier ; les liens ↗ des en-têtes ne déclenchent pas le tri ; la ligne Breakdown dépliée reste attachée à sa ligne Cost Plan. Délégation d'événement unique (`window.snfusSortInit`).
- v2026-11-27.10 : dans l'arbre, le lien au survol d'une ligne affiche « ↗ » seul (le mot « Classique » est retiré ; l'infobulle reste).
- v2026-11-27.9 : la minilist « Resource Alloc. Daily » est retirée de la partie principale (les RAD restent lues par la réconciliation). Le lien rapide « Resource Allocation » du menu Ressources reste disponible.
- v2026-11-27.8 : (1) Σ RAD alloué dédoublé projet / tâches comme EX et RAD réel ; (2) titres de colonnes de la réconciliation cliquables (↗) vers la liste filtrée correspondante (EX/RAD par colonne projet ou tâches, CP, work_cost) ; (3) barre de navigation en onglets (Workspace, Accès rapide, Plans de coût, Dépenses, Ressources, Cartes de temps) au lieu d'une rangée de boutons défilante : `snfusNavTab(g)`, panneaux `.snfus-np`.
- v2026-11-27.7 : réconciliation, les colonnes Σ EX et Σ RAD réel sont dédoublées en « sur le projet » (valeur de la ligne projet) et « sur les tâches » (valeurs des lignes tâches), pour distinguer visuellement le cumul du projet des lignes de tâches. Les lignes de total remplissent la colonne correspondante.
- v2026-11-27.6 : audit de la logique. Réconciliation : (1) projets parents exclus de la table et des totaux, « Σ Total projet » = projet ouvert uniquement (flags isAnc/isRoot posés dans le chargement de l'arbre), nouvelle ligne « Σ Total sous-projets » si besoin, lien RAD sur le projet ouvert ; (2) Σ EX ne compte que les lignes non Pending (`state!=pending`, la doc ne retient que les lignes Processed), lien ↗ Liste filtré pareil ; (3) pagination (500 par page, tri sys_id, 40 pages max) sur EX, CP et RAD au lieu d'une troncature silencieuse ; (4) format fr-FR, devise projet affichée dans l'en-tête, plus de console.log. Panneau de coûts : symbole de devise lu dans display_value au lieu de « € » en dur. Minilistes : « Σ (partiel a/b) » quand le total dépasse les lignes chargées ; breakdown limité à 500 au lieu de 50.
- v2026-11-27.5 : réconciliation, le Σ TOTAL unique est remplacé par deux lignes : « Σ Total projet » (lignes projet) et « Σ Total tâches » (lignes tâches), car le projet cumule déjà ses tâches (work_cost, RAD) et porte une copie des dépenses issues des time cards (fm_expense_line.base_expense renseigné ; `inherited` reste false). Les deux totaux sont deux lectures du même coût, à ne pas additionner.
- v2026-11-27.4 : liens « ↗ Liste » de la réconciliation filtrés sur le projet (EX : `source_idIN<sys_id des nœuds>`, CP : `taskIN<sys_id des nœuds>`, RAD : `allocation.resource_assignment.top_task=<projet>` + `assignment_type=user`).
- v2026-11-27.3 : liens « ↗ Liste » de la réconciliation corrigés (`${location.origin}` dans un template, pas `'+location.origin+'`) ; log console `[snfus recon]` par nœud (nb de lignes EX/CP/WC/RAD) pour diagnostiquer les 0.00.
- v2026-11-27.2 : réconciliation — résultats des requêtes enfin parsés (`.json()`), cause du 0.00 partout.
- Réconciliation : la colonne work_cost est lue en devise projet (`actual_cost_project_currency`, currency2 → `currency_display_value`) au lieu de `work_cost` (EUR converti), pour être comparable à Σ EX et Σ CP (USD).
- Réconciliation : Σ RAD filtre par `top_task` pour le projet et par `task` pour les tâches (comme les minilists).
- Diagnostic SC_Pourpre (2026-11-27) : requêtes saines (EX=2000, CP=2000 USD, RAD alloué=10000, réel=2000).

## Problème en cours (non résolu)
Note : le sys_id utilisé dans le script de diagnostic ci-dessous était tronqué (29 car. au lieu de 32) → il ne renvoie aucune ligne, donc "0.00" attendu avec ce script. Corrigé ici ; relancer le diagnostic avec l'id complet avant de conclure.
La réconciliation affiche tout à 0.00 malgré le fix `.json()`.
Piste : vérifier si la `T()` interne à snfus est la même que le fetch direct,
ou si `window._snfusNodes` est bien peuplé quand on appelle la réco.

Script de diagnostic à lancer dans la console :
```javascript
(async function() {
  const pid = '4934d4d5fb3c5b10d9ddf5028eefdc60';
  const T = url => fetch(url, {headers:{'Accept':'application/json','X-UserToken':window.g_ck||''}}).then(r=>r.json());
  const ex = await T(`/api/now/table/fm_expense_line?sysparm_query=source_id=${pid}&sysparm_fields=amount_project_currency&sysparm_limit=5&sysparm_display_value=all`);
  console.log('T() result type:', typeof ex, 'has .result:', !!ex.result);
  console.log('ex.result:', JSON.stringify(ex.result));
  console.log('window._snfusNodes:', window._snfusNodes ? Object.keys(window._snfusNodes).length + ' noeuds' : 'undefined');
})();
```

---

# Bookmarklet « Utilisateur » (`sn-user-resources.js`) — refonte

- **Source lisible** : `src/sn-user-resources.src.js` ; **fichier servi (minifié)** : `sn-user-resources.js`. Build : `npx terser src/sn-user-resources.src.js -c -m -o sn-user-resources.js`, puis contrôle `node -e 'new Function(require("fs").readFileSync("sn-user-resources.js","utf8"))'`.
- **Loader** : `javascript:(function(){var s=document.createElement('script');s.src='https://cdn.jsdelivr.net/gh/sandraponard-lgtm/sn-bookmarklet@main/sn-user-resources.js?t='+Date.now();document.body.appendChild(s)})()` (même nom de fichier que l'ancien : le bookmarklet existant est mis à jour sans changement).
- **Purge jsDelivr** : `https://purge.jsdelivr.net/gh/sandraponard-lgtm/sn-bookmarklet@main/sn-user-resources.js` (ou épingler un commit : `@<sha>`).
- Versions propres à ce fichier (`vAAAA-MM-JJ.N`, affichée dans l'en-tête).

## Version courante : v2026-11-30.5 (bouton « Détail » par ligne + infobulles « i » personnalisées)
- v2026-11-30.5 : **détail quotidien** des Allocations et des Time cards : une colonne **Détail** avec un bouton sur chaque ligne du tableau (remplace la liste de choix) ; le résultat s'affiche dans la carte « Détail quotidien : <libellé> » sous le tableau (défilement automatique) ; bouton « Toutes les allocations » / « Toutes les time cards » pour tout charger. Option `rowAction` de `dtable` (colonne ajoutée hors `cols`, donc absente des exports Copier / CSV ; ligne active en surbrillance).
- **Infobulles « i »** : le survol natif (`title`) ne s'affichait pas sur l'instance cliente ; remplacé par une bulle JS (`#snus-tip`, position fixe dans la fenêtre) : survol ou focus clavier = affichage, clic = épingle (clic ailleurs, défilement ou 2ᵉ clic = ferme). Textes toujours dans `TIPS`.

## v2026-11-30.4 (en-tête sur une ligne)
- v2026-11-30.4 : l'en-tête (titre, recherche, période, dates, boutons) tient sur **une seule ligne** et le bouton de fermeture reste en haut à droite : champs et boutons plus compacts, recherche extensible (110–260 px), texte « Mode : … » en fin de ligne tronqué avec points de suspension (texte complet au survol). Sous 1180 px de large, l'en-tête repasse sur plusieurs lignes (le texte de mode passe alors sur sa propre ligne).

## v2026-11-30.3 (alerte d'écart time cards : absences non comptées)
- v2026-11-30.3 : l'alerte « Écart time cards approuvées / heures réelles des allocations (semaines entières) » ne compte plus que les time cards **avec projet ou tâche** (`top_taskISNOTEMPTY^ORtaskISNOTEMPTY`, nouvelle stats `tcP` groupée par état) : les time cards sans projet ni tâche (absences, OOO) n'ont pas de réel d'allocation en face. Leur total approuvé est rappelé dans le texte de l'alerte (« … hors projet (absences…) non comptées »). Même cause que le faux écart des semaines d'absence corrigé en v2026-11-30.1. Les compteurs d'états (Pending, Submitted, Rejected, Recalled) continuent de compter toutes les time cards.

## v2026-11-30.2 (infobulles « i » sur les colonnes calculées)
- v2026-11-30.2 : petit « i » dans les en-têtes de colonnes et les tuiles de la vue d'ensemble ; au survol, explication de la façon dont le chiffre est obtenu (champ source, formule, catégories d'agrégats, exclusion du réel sans projet, unité h / j). Textes dans le dictionnaire `TIPS` (clé `<nom du tableau>|<libellé sans unité>`), appliqués par `dtable` via `tipOf()` ; `c.tip` dans la définition d'une colonne prime (colonnes de périodes des Allocations). Les exports Copier / CSV ne sont pas modifiés. Quand une colonne ou une formule change, mettre à jour `TIPS` dans le même commit.

## v2026-11-30.1 (time cards sans projet = hors projet, plus d'écart)
- v2026-11-30.1 : une time card **sans projet ni tâche** (absence, temps hors projet) n'est plus comparée au réel : Base « hors projet (absence…) », Réel alloc. / Lignes / Écart « — » (tableau des semaines et détail quotidien). Le mode « utilisateur (semaine) » est supprimé : il additionnait les heures d'absence aux cartes projet et les comparait à un réel qui ne les contient pas (faux Écart de +8 h pour 8 h d'absence), et n'avait plus de sens depuis que le réel sans projet n'est plus compté (v2026-11-27.8). Les cartes projet restent comparées au réel de leur tâche ou de leur projet.
- Constat (instance cliente, capture de Sandra) : chaque semaine en écart de +8 h contenait une time card Approved sans projet/tâche de 8 h (absence) ; réel alloc. 32 h = 40 h − 8 h d'absence.

## v2026-11-27.8 (réel hors projet non compté)
- v2026-11-27.8 : le réel (`actual_hours`) et les coûts réels (`actual_cost`) des lignes `resource_allocation_daily` **sans projet** (`top_task` vide) ne sont plus comptés nulle part (vue d'ensemble, allocations, assignations, time cards, agrégats, fiabilité, détail quotidien) ; l'alloué reste complet. Décision de Sandra : critère « sans projet uniquement » (pas le type KTLO), périmètre « partout ». Implémentation : `aggRAD()` lance deux stats (`top_taskISNOTEMPTY` / `top_taskISEMPTY`, réel remis à 0 pour la seconde), fusionne par clé de groupe et expose le réel exclu dans `list.hp` (affiché en information dans la carte Alertes, avec lien vers la liste classique) ; les requêtes « réel seul » filtrent `top_taskISNOTEMPTY`. Coût : deux requêtes au lieu d'une pour chaque stats de RAD.
- Détail quotidien des allocations : le réel d'une ligne sans projet est affiché 0 avec la mention « hors projet : réel non compté ». La ligne « Sans allocation » ne porte plus « réel hors planification » si son réel (hors projet exclu) est nul.
- Motivation : les agrégats (`project_actual`) ne portent que le réel de projet ; le réel sans projet créait un faux Écart réel (ex. −22 j sur un mois).

## v2026-11-27.7 (détail quotidien des time cards + signe des écarts unifié)
- v2026-11-27.7 : onglet **Time cards** — bouton « Charger le détail quotidien » (à la demande, filtre optionnel par time card) : lignes de `time_card_daily` (`date`, `time_card`, `time_worked`) avec Projet / Tâche / État, **Jour de la carte** (valeur du même jour dans la time card, rouge si ≠ Heures), **Réel alloc.** du jour (mêmes règles de base que le tableau des semaines) et **Écart** (Approved / Processed seulement ; base « utilisateur » : somme des time cards approuvées du jour). **Signe des écarts unifié** : agrégat − allocations quotidiennes partout (tableau mensuel de la vue d'ensemble, onglet Agrégats, bloc Fiabilité) ; un écart négatif = manque dans les agrégats.
- Constat : les champs monday…sunday d'une time card correspondent aux vrais jours de la semaine, même si `week_starts_on` est un dimanche (le dimanche de la semaine est le premier jour). `time_card_daily` n'a que `date`, `time_card`, `time_worked` (heures) ; filtrable par `time_card.user`.

## v2026-11-27.6 (calendrier de charge : planifié / réalisé / écart)
- v2026-11-27.6 : le calendrier de la vue d'ensemble a trois modes (Planifié, Réalisé, Écart ; choix mémorisé dans `hm`). Planifié = `hours` des allocations quotidiennes, réalisé = `actual_hours`, écart = réalisé − planifié (jours passés seulement ; ✓ vert si nul, orange si moins réalisé, rouge si plus). Chaque case affiche le jour et la valeur (suit l'unité h / j) ; l'infobulle donne les trois valeurs. Les seuils de couleur restent en heures.

## v2026-11-27.5 (ligne « sans allocation » + Écart des time cards explicable)
- v2026-11-27.5 : **Allocations** — la ligne issue des lignes quotidiennes à `allocation` vide s'appelle « Sans allocation (réel hors planification) » (plus de lien mort `resource_allocation.do?sys_id=`) ; son libellé est un lien vers la liste classique `resource_allocation_daily` filtrée `allocationISEMPTY` ; le détail quotidien accepte ce cas (option `__none__` → `^allocationISEMPTY`) et affiche une colonne **Projet** (top_task). **Time cards** — nouvelles colonnes **Réel alloc.** (actual_hours des allocations quotidiennes sur les 7 jours à partir de `week_starts_on`, lien vers la liste classique), **Lignes** (nombre de lignes quotidiennes) et **Base** (tâche / projet / utilisateur (semaine)) ; si la time card n'a ni projet ni tâche, l'Écart compare le total de toutes les time cards approuvées de la semaine au réel de l'utilisateur sur la semaine. Écart = total time card − Réel alloc. (Approved / Processed seulement).
- Non vérifié : cas « sans allocation » et base « utilisateur (semaine) » non reproductibles sur ispconsultingdemo08 (pas de telles données) ; à confirmer sur l'instance cliente.

## v2026-11-27.4 (lot 4 : finitions et recette)
- v2026-11-27.4 : tableau mensuel de la vue d'ensemble migré vers le tableau générique (tri, filtre, Σ, Copier, CSV) ; tri mémorisé par tableau (`sorts` dans `snus.v1`, retrouvé par libellé de colonne) ; focus visible, `role="dialog"`, `aria-label` sur la fermeture.
- Recette (lecture seule, 2026-11-27) : détection de l'utilisateur dans l'URL du Next Experience (`/now/nav/ui/classic/params/target/sys_user.do%3Fsys_id%3D…`) OK ; ouverture utile (9 requêtes) en ~300–330 ms ; période annuelle en hebdomadaire OK (53 semaines, 64 colonnes) ; utilisateur enfant de groupe (Émilie Rousseau) sans double comptage ; mode ligne à ligne = mêmes valeurs ; constats détaillés dans le doc de projet `sn-tables-reference-utilisateur.md`.
- Non mesuré : durée « avant » de l'ancien bookmarklet (test automatisé non concluant : 2 requêtes API en 31 s sans fin de chargement).
- Purge jsDelivr après fusion : `https://purge.jsdelivr.net/gh/sandraponard-lgtm/sn-bookmarklet@main/sn-user-resources.js`.

## v2026-11-27.3 (lot 3 : Allocations + Agrégats)
- v2026-11-27.3 : onglet **Allocations** (resource_allocation de l'utilisateur chevauchant la période, matrice allocation × mois ou semaines en heures allouées, Σ alloué / réel / coûts ; allocations présentes dans les RAD mais absentes de la liste affichées « sans assignation » pour que les totaux concordent ; **détail quotidien à la demande** par allocation). Onglet **Agrégats** (mensuel ou hebdomadaire : capacité, disponibilité, alloué et réel des agrégats, taux d'occupation, utilisation, alloué et réel des allocations quotidiennes avec colonnes **Écart**, bouton Tester la fiabilité). Granularité mensuelle / hebdomadaire commune, mémorisée (`gran`). Périodes d'agrégats prises entières (mois complets ou semaines lundi → dimanche).
- Constat : `resource_aggregate_weekly.week_starts_on` est un **lundi** (contrairement à `time_card.week_starts_on`, dimanche). `resource_allocation` se filtre par `resource_assignment.user_resource=<user>` (sûr : 1976 → 3) et se lit avec `resource_assignment.top_task` et `resource_assignment.task` en dot-walk (display_value=all renvoie la clé « resource_assignment.top_task »). `stats` groupé par `allocation,date` fonctionne (63 groupes en nov. 2026).
- Concordance nov. 2026 (David Bernard) : mensuel capacité 168 h, alloué 185,25 h (agrégat = RAD), réel 40 h ; hebdo 6 semaines, écarts ✓ ; Allocations Σ 185,25 h / 40 h / 9 262,50 / 2 000,00 ; mode ligne à ligne identique (29 requêtes cumulées contre 16).

## v2026-11-27.2 (lot 2 : Assignations + Time cards)
- v2026-11-27.2 : tableau générique `dtable` (en-têtes triables ▲/▼, vides en bas, nombres fr, dates, texte naturel ; filtre accent/casse insensible avec compteur n / N au-dessus de 3 lignes ; ligne Σ recalculée sur les lignes filtrées ; en-têtes ↗ vers listes classiques ; boutons Copier (TSV) et CSV (`;`, BOM)). Onglet **Assignations** (assignment_type=user chevauchant la période ; alloué / réel / coûts de la période via RAD groupées par `allocation`). Onglet **Time cards** (une ligne par time card, colonnes Lun→Dim, état coloré, lien time sheet, **Écart** = total Approved/Processed − heures réelles RAD de la même tâche et semaine). Chargement à l'ouverture de l'onglet, mis en cache. Requêtes de semaine élargies de 6 jours (voir constat ci-dessous).
- Constat : sur l'instance, `time_card.week_starts_on` peut être un **dimanche** (22-11-2026) alors que les champs jour restent nommés lundi→dimanche (lundi = 23-11) ; les semaines sont donc lues à partir de `week_starts_on` sur 7 jours, sans supposer le lundi.
- Constat : une même semaine peut porter deux time cards pour la même tâche (Submitted + Processed, 40 h chacune) ; la ligne Σ les additionne toutes (tous états confondus).

## v2026-11-27.1 (lot 1 : socle + vue d'ensemble)
- Overlay plein écran, détection de l'utilisateur (g_form / URL, iframe `gsft_main`), recherche par nom / e-mail / sys_id, onglets (Vue d'ensemble active ; Assignations, Allocations, Time cards, Agrégats = compteurs + liens vers listes classiques, détail aux lots 2 et 3).
- Sélecteur de période commun (mois courant par défaut, précédent, trimestre, année civile, personnalisé), unité h / jours-homme, coûts oui/non, mémorisés (`localStorage` `snus.v1`, try/catch).
- Données : 9 requêtes en parallèle (`/api/now/stats` pour RAD, time cards, agrégats ; `sys_user`, `sys_user_grmember`, assignations). Cache par (utilisateur, onglet, période, mode) ; « Recalculer » le vide. Repli automatique ligne à ligne (500/page, `^ORDERBYsys_id`, 40 pages) si l'agrégation échoue ; bouton « Forcer ligne à ligne » pour le tester ; mode, nombre de requêtes et durée affichés (et `console.debug`).
- Vue d'ensemble : identité, manager, groupes, rôles ressource, compteurs, KPI (capacité, alloué, réel, taux d'occupation, coûts), alertes (surallocation mensuelle, jours > 8 h, time cards Pending / Submitted / Rejected / Recalled, écart time cards approuvées vs heures réelles sur semaines entières), heatmap quotidienne (≤ 92 jours), tableau mensuel avec colonne Écart (RAD alloué vs agrégat mensuel), bouton **Tester la fiabilité** des agrégats (historique complet, RAD vs mensuel vs hebdo, dernières mises à jour).

### Constats instance (lecture seule, ispconsultingdemo08, David Bernard `f632d130fbb74710d9ddf5028eefdcd5`, 2026-11-27)
- `resource_aggregate_monthly` : champs `user`, `task`, `month_starts_on`, `category` / `parent_category`, `hours`, `man_days`, `fte`, `utilization`. Catégories : `capacity`, `availability` (porte `utilization`), `non_project_time` + `project_allocated` (parent `allocated`), `project_actual` (parent `actual`). `resource_aggregate_weekly` : mêmes champs avec `week_starts_on`.
- Concordance : Σ RAD `hours` (905,25) = non_project_time + project_allocated (625,25 + 280) ; Σ RAD `actual_hours` (40) = project_actual (40) ; 24 / 24 mois concordent ; hebdo = mensuel.
- `resource_allocation_daily.type` : `ktlo` (hors projet) / `project_work`. Filtre direct `user=<sys_id>` fonctionne.
- Contrôle `X-Total-Count` (sans filtre → avec filtre, nov. 2026) : assignations 352 → 3, allocations (`resource_assignment.user_resource`) 1976 → 3, RAD 95662 → 63, time cards 103 → 2, agrégats mensuels 61747 → 6, hebdo 57198 → 29. Aucun filtre ne renvoie toute la table.
- Agrégation serveur et repli ligne à ligne donnent les mêmes KPI (capacité 168 h, alloué 185,25 h, réel 40 h, coûts 9 262,50 / 2 000,00).
- Time cards de l'utilisateur : états Pending (2), Processed (1), Submitted (1).
- Non vérifié : rôles plateforme (`sys_user_has_role`, 0 ligne non héritée) ; devise du rate model (affichée sans symbole).
