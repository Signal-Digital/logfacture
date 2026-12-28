# Pipeline en 7 étapes — correspondance

## Ce qui est en place (aucune donnée modifiée)

Le pipeline, la fiche opportunité et le formulaire affichent les 7 étapes
validées : **Contact établi → RDV planifié → Besoin qualifié → Offre envoyée →
Négociation → Gagnée / Perdue**.

C'est un **regroupement à l'affichage**. La table `pipeline_stages` et l'étape
de chaque opportunité restent celles de la 0.13 :
- aucune étape n'est renommée, fusionnée, archivée ou supprimée ;
- la probabilité utilisée reste celle de l'étape enregistrée (affichée sur la carte quand elle diffère de la colonne) ;
- déplacer une affaire vers une colonne l'affecte à l'étape existante qui représente ce groupe, comme un déplacement ordinaire (journalisé) ;
- la 0.13.1 relit donc la base exactement comme avant.

Une colonne **« À qualifier »** n'apparaît que si d'anciennes affaires sont
encore à une étape « avant tout contact ». Elle disparaît dès qu'elles sont déplacées.

| Étape 0.13 enregistrée | Affichée dans | Étape cible d'un déplacement |
|---|---|---|
| Nouveau prospect, À qualifier, À contacter | À qualifier (si non vide) | À qualifier |
| Contact établi, À recontacter | Contact établi | Contact établi |
| Audit gratuit proposé (30 %), Rendez-vous prévu (40 %) | RDV planifié | Rendez-vous prévu |
| Proposition commerciale envoyée (50 %) | Besoin qualifié | Proposition commerciale envoyée |
| Devis envoyé (60 %) | Offre envoyée | Devis envoyé |
| Négociation (75 %) | Négociation | Négociation |
| Client gagné | Gagnée | — |
| Perdu | Perdue | — |

Les étapes personnalisées sont rangées d'après leur type (gagnée, perdue), leur
statut associé, puis leur nom ; à défaut, dans « Contact établi ».

## Transformation de données proposée — NON appliquée, soumise à votre décision

Si vous souhaitez que les noms enregistrés correspondent aussi aux 7 étapes
(utile pour les exports et la 0.13.1), voici la transformation proposée. Elle
ne serait faite qu'avec votre accord, après sauvegarde, et reste réversible :

1. Renommer « Rendez-vous prévu » en « RDV planifié », « Proposition commerciale envoyée » en « Besoin qualifié », « Devis envoyé » en « Offre envoyée », « Client gagné » en « Gagnée », « Perdu » en « Perdue ».
2. Déplacer les affaires de « Audit gratuit proposé » vers « RDV planifié » (probabilité 30 % → 40 %) et celles de « À recontacter » vers « Contact établi » (10 % → 20 %), avec une ligne d'historique par affaire.
3. Archiver (sans supprimer) « Audit gratuit proposé », « À recontacter », « Nouveau prospect », « À qualifier », « À contacter » une fois vides.

Conséquences à valider : les prévisions pondérées changent pour les affaires
déplacées (point 2), et la 0.13.1 affichera les nouveaux noms.
