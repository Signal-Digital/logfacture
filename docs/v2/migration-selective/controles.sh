#!/bin/sh
# Signal Desk — migration sélective : empreintes de contrôle (lecture seule).
# Usage : ./controles.sh chemin/base.sqlite ID_CLIENT > empreintes-AVANT.txt
#         (puis la même commande après chaque étape, et comparer avec diff)
# Chaque ligne : table, nombre de lignes, empreinte SHA-256 du contenu trié.
# Les colonnes sont celles de la 0.13.1 (schéma 11, présentes aussi au schéma 14) : les empreintes restent
# comparables après la migration vers 2.0, qui n'ajoute que des colonnes.
set -eu
BASE="$1"; CLIENT="$2"
case "$CLIENT" in ''|*[!0-9]*) echo "ID_CLIENT doit être un nombre" >&2; exit 2;; esac
DIR="$(cd "$(dirname "$0")" && pwd)"
grep -v '^#' "$DIR/empreintes.txt" | while IFS='|' read -r TABLE COLS COND; do
  [ -z "$TABLE" ] && continue
  WHERE=""; [ -n "$COND" ] && WHERE="WHERE $(printf '%s' "$COND" | sed "s/:client/$CLIENT/g")"
  N=$(sqlite3 -readonly "$BASE" "SELECT COUNT(*) FROM $TABLE $WHERE")
  H=$(sqlite3 -readonly "$BASE" "SELECT $COLS FROM $TABLE $WHERE ORDER BY 1, 2" | shasum -a 256 | cut -c1-16)
  printf '%-24s %6s  %s\n' "$TABLE" "$N" "$H"
done
echo "--- état après sélection (attendu : 0 partout, sauf le client conservé)"
sqlite3 -readonly "$BASE" "
SELECT 'entreprises actives hors client', COUNT(*) FROM companies WHERE archived_at IS NULL AND merged_into_id IS NULL AND id <> $CLIENT
UNION ALL SELECT 'pistes actives (nouveau, analyse, qualifié)', COUNT(*) FROM prospect_candidates WHERE status IN ('nouveau','analyse','qualifie')
UNION ALL SELECT 'recherches actives', COUNT(*) FROM prospect_searches WHERE active = 1
UNION ALL SELECT 'campagnes non archivées', COUNT(*) FROM campaigns WHERE status <> 'archivee'
UNION ALL SELECT 'messages prévus', COUNT(*) FROM outreach_drafts WHERE status IN ('planifie','brouillon','approuve')
UNION ALL SELECT 'relances, appels, emails à faire hors client', COUNT(*) FROM activities WHERE status IN ('a_faire','en_cours') AND type IN ('relance','appel','email') AND company_id IS NOT NULL AND company_id <> $CLIENT
UNION ALL SELECT 'opportunités non gagnées actives hors client', COUNT(*) FROM opportunities WHERE status <> 'won' AND archived_at IS NULL AND company_id <> $CLIENT
UNION ALL SELECT 'réponses à traiter', COUNT(*) FROM inbox_messages WHERE status = 'a_traiter'
UNION ALL SELECT 'agent activé (0 attendu)', COALESCE((SELECT json_extract(value,'\$.enabled') FROM settings WHERE key='prospecting'), 0)
UNION ALL SELECT 'envois suspendus (1 attendu)', COALESCE((SELECT json_extract(value,'\$.sending_paused') FROM settings WHERE key='prospecting'), 1)
UNION ALL SELECT 'facturation récurrente auto (0 attendu)', COALESCE((SELECT json_extract(value,'\$.recurring_auto_issue') FROM settings WHERE key='automation'), 0)
UNION ALL SELECT 'relances de paiement auto (0 attendu)', COALESCE((SELECT json_extract(value,'\$.payment_reminders_auto') FROM settings WHERE key='automation'), 0);" | tr '|' '\t'
