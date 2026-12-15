# Règles et contraintes de l'application — condensé

Légende : **S** = envoyée au solveur dans `app_rules` (`lib/solver-rules.ts`) et appliquée par lui
(`app_rules.py`) ; **A** = appliquée par l'appli après le solveur (`lib/clinical-priority.ts`,
`lib/apply-structural-constraints.ts`, `lib/slot-blocking.ts`) — garantie finale.

## Disponibilité
- Congés, vacations, congrès : aucune affectation (S+A).
- Jour férié : tout fermé sauf Astreintes ATL et Gardes (S souple + A).
- Salle de coro / activités en maintenance : créneaux fermés (S via `room_maintenance` / `activity_maintenance`).
- NCT : ouverte uniquement aux dates du calendrier NCT (S+A).

## Gardes et astreintes
- Jamais deux nuits consécutives pour un médecin, y compris dimanche → lundi (S+A).
- Après une garde de nuit : demi-journée off le lendemain, pas de Coro / ATL / Rythmo (S+A).
- Vendredi nuit : tout le monde sauf O, W, M (B, G, A, P, Z, H, S, U), à égalité sur 26 semaines (S+A). L'interne I : Garde Matin uniquement (S+A).
- Préférences par jour (lun U, mar G/B/M/W, mer S/P (à égalité ; S cumule garde et ETT pédiatrique), jeu O/G) (S).
- Week-end : remplaçant seul possible sans médecin associé (A) ; roulement CH / W-O-M (solveur).

## Astreintes ATL Nuit (calendrier « Astreinte nuit »)
- Calendrier dédié, comme le calendrier NCT : saisie manuelle, « Remplir auto le mois » ou reprise du planning ;
  une case ATL Nuit modifiée dans le planning met le calendrier à jour, et inversement (A).
- Roulement habituel CH / W-O-M (S+A) ; une saisie manuelle prime sur le roulement (A).
- Nuits W/O/M : le médecin d'ATL Midi fait la nuit dans la mesure du possible (S souple + A).
- FV ne fait jamais d'astreinte ATL Nuit (S+A) ; jamais le médecin de garde de nuit le même soir (S+A) :
  jeudi avec FV présent → W ou M si O est de garde, sinon M, W ou O.
- M, W, O : jamais le même médecin deux nuits consécutives du lundi au jeudi (A ; CH non concerné).
- Week-end (vendredi, samedi, dimanche, semaines W/O/M) : **combo automatique dès qu'un M/W/O est de garde**
  le samedi et/ou le dimanche — garde samedi → astreinte dimanche ; garde dimanche → astreinte vendredi nuit + samedi (A).
  Sinon week-end mono : le même médecin du vendredi soir au dimanche (A).
- Nuits restées vides après génération : proposition par l'appli (roulement, ATL Midi, équité) (A).

## Garde Matin (lundi → vendredi)
- L'interne I est en doublon avec le médecin de Garde Matin (uniquement cette ligne ; pas s'il est en congé) (A).
- Le médecin de Garde Matin est aussi en Matin - Cs PSS avec l'indice (4) = 4 patients à voir, quel que soit le médecin (A), **lundi, mardi, mercredi et vendredi** (jamais le jeudi ni le week-end) — non obligatoire : retirée par l'admin, elle n'est pas remise.
- U : Cs Tessée lundi et mardi seulement s'il n'est pas de garde ce jour-là — la garde passe en priorité (A).
- S : ETT pédiatrique du mercredi après-midi annulée quand S est de garde le mercredi midi — la garde passe en priorité (S+A).

## Coronarographistes M, O, W
- Si les trois sont présents un jour : **chacun une seule vacation** (Coro matin, Coro après-midi ou nuit) (S souple `coro_one_each_per_day` + A).
- Coro d'abord pour M/O/W (S+A) ; jeudi après-midi : FV. ATL Matin/Midi suit Coro.
- O : jamais d'ETT (S+A).

## Échographies, consultations, Stress
- Groupe écho H, Z, G, B, S : ETT / Stress / Rééduc avant les Cs (S+A) ; Cs remplies par les médecins sans tâche principale.
- Stress : un médecin au plus une fois par semaine, rotation, si assez de médecins disponibles (S+A).
- Pré-op : un médecin différent chaque jour (S+A).
- Cs PSS exclu pour U/B/S ; Cs Tessée selon éligibilités DOC022 (S via `rules_override`).

## Entrées PSS
- Lundi, mardi : médecin de Garde Midi + un autre médecin ; mercredi → vendredi : Garde Midi seul (S+A).

## EE et infirmières
- Seuls O, V, R, DAAS occupent EE sans infirmière (Val / Véro) (S+A).
- Un seul médecin par infirmière, identique sur EE1 et EE2 (S+A).

## Hors site
- Cases librement modifiables ; propositions seulement les jours habituels : LFB/PSSL jeudi, IRM lundi/vendredi, Scinti lundi–mercredi (S+A). Cases grisées hors jours d'affectation.

## Saisies de l'admin
- Affectation forcée : un médecin grisé par une règle reste affectable par l'admin (avertissement), sauf en congé ; les règles automatiques ne le retirent plus (sauf congé / férié).
- Cases validées conservées, cases vidées volontairement non remplies (S+A).
