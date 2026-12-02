# 0003 – Projektmitgliedschaft über eine Zwischentabelle mit Rolle

_Datum: 2026-12-02_

## Kontext

Bisher gehörte jedes Projekt genau einem User (`projects.user_id`). Künftig sollen Nutzer andere Nutzer, zum Beispiel Freunde, in Projekte einladen können. Ein Projekt braucht dafür mehrere Mitglieder, und ein User soll in mehreren Projekten sein können. Gleichzeitig soll es weiter jemanden geben, der allein das Projekt löschen darf.

## Entscheidung

- Neue Tabelle `project_members` mit PK `(project_id, user_id)` und der Spalte `role` (pg-Enum `project_member_role`: `owner`, `member`).
- Ein partieller Unique-Index `project_members_single_owner` auf `project_id` mit `WHERE role = 'owner'` sorgt dafür, dass ein Projekt höchstens einen Owner hat.
- `projects.user_id` entfällt. Migration 0010 überträgt die bisherigen Eigentümer als `owner` und entfernt danach die Spalte.
- Rechte: Alle Mitglieder lesen und ändern Projekt, Tickets und Pages. Nur der Owner löscht das Projekt.
- Die Prüfung liegt zentral in `db/projectAccess.ts` (`isProjectMember`, `getProjectRole`).

## Alternativen

- **`projects.user_id` behalten und `project_members` nur für weitere Mitglieder nutzen:** Dann gäbe es zwei Quellen für die Frage, wer Zugriff hat, und jede Prüfung müsste beide abfragen. Verworfen.
- **Zwischentabelle ohne Rolle, Owner weiter über `projects.user_id`:** Das wäre einfacher, aber Rechte wie „darf löschen“ oder später „darf einladen“ hingen dann an zwei Stellen. Eine Rollen-Spalte lässt sich um weitere Werte erweitern, ohne das Schema umzubauen.
- **Feingranulare Rechte pro Mitglied (einzelne Flags):** Für den aktuellen Bedarf zu viel. Bei Bedarf lässt sich das Enum erweitern.

## Konsequenzen

- Das Hinzufügen eines Mitglieds ist ein einzelnes `INSERT` in `project_members`. Die Einladungen (Nachtrag 2026-12-02) bauen darauf auf: Eine eigene Tabelle `project_invitations` hält offene, angenommene und abgelehnte Einladungen. Erst beim Annehmen entsteht in derselben Transaktion die Zeile in `project_members`. Niemand wird ungefragt Mitglied. Das Muster entspricht den Freundschaftsanfragen.
- Die Projekt-Antworten enthalten `role`, damit das Frontend Aktionen wie Löschen nur dem Owner anbietet.
- Mitglieder können ein Projekt verlassen, der Owner nicht. Er überträgt vorher die Owner-Rolle an ein Mitglied (`POST /projects/{id}/transfer-ownership`, Nachtrag 2026-12-02). Der Unique-Index erzwingt dabei, dass zuerst die alte Owner-Zeile herabgestuft und erst danach die neue hochgestuft wird, beides in einer Transaktion. Ein allgemeines Setzen von Rollen gibt es bewusst nicht, weil ein Rollenwechsel immer zwei Zeilen betrifft.
- Ein Projekt ohne Mitglieder ist für niemanden erreichbar. Das betrifft nur Altprojekte, bei denen `user_id` schon vorher `NULL` war.
