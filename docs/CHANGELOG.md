# Changelog

Chronologisches Protokoll aller Änderungen durch Claude. Neue Einträge kommen oben dazu.

## 2026-11-30 – Globale Admin-Rolle

**Typ:** feat
**Zusammenfassung:** User haben jetzt eine Rolle (`admin` oder `user`). Admins dürfen User anlegen, fremde Accounts ändern und löschen und Rollen vergeben. Normale User verwalten nur ihren eigenen Account. Admins können sich nicht selbst herabstufen oder löschen, so bleibt immer mindestens ein Admin übrig.
**Geänderte Dateien:**
- `db/schema.ts` – `USER_ROLES`, `UserRole`, Enum `user_role`, Spalte `users.role`
- `drizzle/0007_robust_wallow.sql`, `drizzle/meta/0007_snapshot.json`, `drizzle/meta/_journal.json` – Migration
- `auth.ts` – `authenticatedUser` enthält `role`, wird in `authMiddleware` mitgeladen
- `routes/auth.ts` – `role` in den Antworten von `/auth/register`, `/auth/login` und `/auth/me`
- `routes/users.ts` – `canManageUser`, `userFields`, `role` in Schema und Bodies, neue 403/409-Regeln, OpenAPI-Beschreibungen
- `README.md`, `docs/PROJECT_STRUCTURE.md`, `docs/API.md` – aktualisiert
  **Hinweise:**
  - Die Migration 0007 ist auf die Entwicklungs-DB angewendet. Andere Umgebungen brauchen `bun run db:migrate`.
  - Es gibt noch keinen Admin. Den ersten per SQL anlegen (siehe README).
  - Verhaltensänderung: `POST /users` ist nur noch für Admins erlaubt.
  - Neues Feld `role` in mehreren Antworten. Im Frontend `openapi/openapi.yaml` aktualisieren und `bun run api:generate` ausführen.
  - Manuell mit curl getestet, alle 22 Fälle bestanden.
  - In der DB liegen jetzt insgesamt 10 soft-gelöschte Test-User mit dem Präfix `test_claude_`.

## 2026-11-30 – Berechtigungsprüfung bei /users und Erkennung von Username-Konflikten

**Typ:** fix
**Zusammenfassung:** `PATCH` und `DELETE /users/{id}` sind nur noch für den eigenen Account erlaubt, sonst kommt 403. Die Erkennung von Username-Konflikten liegt jetzt zentral in `db/errors.ts` und prüft das richtige Feld `constraint_name`. Bisher lieferten `POST /users`, `PATCH /users/{id}` und `POST /auth/register` bei vergebenem Namen 500, jetzt 409.
**Geänderte Dateien:**
- `db/errors.ts` – neu, `isUsernameConflict` (durchläuft die `cause`-Kette, prüft `constraint_name`)
- `routes/auth.ts` – lokale `isUsernameConflict` entfernt, Import aus `db/errors.ts`
- `routes/users.ts` – lokale `isUsernameConflict` entfernt, Import aus `db/errors.ts`, Prüfung auf eigenen Account und 403 in OpenAPI bei PATCH/DELETE
- `docs/PROJECT_STRUCTURE.md`, `docs/API.md` – aktualisiert
  **Hinweise:** Verhaltensänderung bei PATCH/DELETE `/users/{id}` mit fremder ID (vorher erlaubt, jetzt 403). Das Frontend nutzt diese Endpunkte nicht. Die OpenAPI-Spec hat zwei neue 403-Antworten, im Frontend optional `openapi/openapi.yaml` aktualisieren und `bun run api:generate` ausführen. Manuell getestet mit curl gegen den lokalen Server, alle 10 Fälle bestanden. In der DB liegen vier soft-gelöschte Test-User mit dem Präfix `test_claude_`.

## 2026-11-30 – Projektdokumentation angelegt

**Typ:** docs
**Zusammenfassung:** Ordner `/docs` angelegt und den aktuellen Stand des Backends erfasst: Architektur, Datenmodell, Zugriffsmodell, Konventionen und eine Übersicht aller Endpunkte. Code wurde nicht geändert.
**Geänderte Dateien:**
- `docs/PROJECT_STRUCTURE.md` – neu, Projektstruktur, Datenbank, Auth, Scripts, Umgebungsvariablen, Konventionen, bekannte Probleme
- `docs/API.md` – neu, Übersicht aller 29 Endpunkte mit Schemas, JWT-Pflicht und Statuscodes
- `docs/CHANGELOG.md` – neu, dieses Protokoll
  **Hinweise:** Offene Punkte stehen in `PROJECT_STRUCTURE.md` unter „Bekannte Probleme“: fehlende Berechtigungsprüfung bei `/users` und Username-Konflikt in `routes/users.ts` (als Nächstes geplant). Außerdem gibt es kein einheitliches Format für Zod-Validierungsfehler (400) und 400 ist nicht in Swagger dokumentiert (siehe `API.md`).
