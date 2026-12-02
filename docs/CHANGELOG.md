# Changelog

Chronologisches Protokoll aller Änderungen durch Claude. Neue Einträge kommen oben dazu.

## 2026-12-02 – Theme- und Akzentfarbe pro User

**Typ:** feat
**Zusammenfassung:** Jeder User hat `themeColor` (Hintergrund, Standard `#f7f6f1`) und `accentColor` (Standard `#213b59`) als Hex-Strings. Die Felder stehen in allen User-Antworten und `/auth/me` und lassen sich per `PATCH /users/{id}` ändern (eigener Account oder Admin).
**Geänderte Dateien:**
- `db/schema.ts` – Spalten `theme_color`, `accent_color`, Konstanten `DEFAULT_THEME_COLOR`, `DEFAULT_ACCENT_COLOR`
- `drizzle/0012_open_nebula.sql` – neu, zwei `ADD COLUMN` mit Default
- `routes/users.ts` – `hexColorSchema`, `userSchema`, `userFields`, `PATCH`-Body
- `routes/auth.ts`, `auth.ts` – Felder in Register, Login, `/auth/me` und `authenticatedUser`
- `tests/users.test.ts` – neu (6 Tests)
- `docs/PROJECT_STRUCTURE.md`, `docs/API.md` – nachgetragen
  **Hinweise:** Abwärtskompatibel, nur neue Felder in den Antworten. Das Frontend muss die OpenAPI-Spec neu laden und `bun run api:generate` ausführen. Die Migration muss auf jeder Umgebung per `bun run db:migrate` angewendet werden.

## 2026-12-02 – Keine sensiblen Daten im Fehler-Log

**Typ:** fix
**Zusammenfassung:** DB-Fehler wurden roh geloggt, inklusive aller Query-Parameter (Passwort-Hashes, E-Mails, Seiteninhalte, Nachrichten). Jetzt geben alle vier Log-Stellen nur eine Whitelist-Beschreibung aus (`describeDatabaseError`): Postgres-Code, Constraint, Tabelle, Spalte und SQL mit Platzhaltern. Parameter sowie Postgres-`message` und `detail` werden nicht mehr geloggt, weil sie Werte enthalten können.
**Geänderte Dateien:**
- `db/errors.ts` – `describeDatabaseError`, Hilfsfunktion `readString`
- `responses.ts` – `createDatabaseErrorReporter` loggt die Beschreibung statt des Fehlers
- `auth.ts` – Log bei fehlgeschlagener User-Abfrage
- `index.ts` – Logs in `onError` und im DB-Health-Check
- `tests/errors.test.ts` – neu (2 Tests)
- `docs/PROJECT_STRUCTURE.md` – Konvention, Verzeichnisbaum, Bekannte Probleme
  **Hinweise:** Keine API-Änderung. Das Log enthält weniger Details: Welcher Wert einen Fehler ausgelöst hat, steht nicht mehr darin, nur noch Code, Constraint und SQL.

## 2026-12-02 – Duplikate in den Routendateien aufgeräumt

**Typ:** refactor
**Zusammenfassung:** `errorSchema` und das Logging von DB-Fehlern liegen zentral in `responses.ts`. Die User-Schemas (`usernameSchema`, `emailSchema`, `passwordSchema`, `userSummarySchema`) werden aus `routes/users.ts` wiederverwendet. Die FK-Prüfung ist als `isForeignKeyViolation` nach `db/errors.ts` gewandert. Die OpenAPI-Spec ist byte-identisch zu vorher, die Log-Ausgaben sind wörtlich gleich.
**Geänderte Dateien:**
- `responses.ts` – neu: `errorSchema`, `createDatabaseErrorReporter`
- `db/errors.ts` – `isForeignKeyViolation`, gemeinsame Hilfsfunktion `causeChainContains` für die `cause`-Kette
- `routes/*.ts` (alle 9) – lokale `errorSchema` und `reportDatabaseError` durch `responses.ts` ersetzt
- `routes/users.ts` – User-Schemas exportiert, `userSummarySchema` neu
- `routes/auth.ts`, `routes/friends.ts`, `routes/projectInvitations.ts`, `routes/conversations.ts` – User-Schemas aus `routes/users.ts` importiert (`conversations.ts`: Feld `partner`)
- `routes/projects.ts` – `isReferencedProject` durch `isForeignKeyViolation` ersetzt
- `docs/PROJECT_STRUCTURE.md` – Verzeichnisbaum, Konventionen, Bekannte Probleme
  **Hinweise:** Keine API-Änderung, das Frontend muss nichts tun. Offen bleibt das Logging sensibler Daten, jetzt behebbar an einer Stelle in `responses.ts`.

## 2026-12-02 – Gemeinsames Projekt-Schema

**Typ:** refactor
**Zusammenfassung:** `projectSchema` wird aus `routes/projects.ts` exportiert und in `routes/projectInvitations.ts` und `routes/projectMembers.ts` wiederverwendet. Die Kopien `joinedProjectSchema` und `projectWithRoleSchema` sind entfernt. Die OpenAPI-Spec ist byte-identisch zu vorher.
**Geänderte Dateien:**
- `routes/projects.ts` – `projectSchema` exportiert
- `routes/projectInvitations.ts` – `joinedProjectSchema` durch Import ersetzt, ungenutzten Import entfernt
- `routes/projectMembers.ts` – `projectWithRoleSchema` durch Import ersetzt, ungenutzten Import entfernt
- `docs/PROJECT_STRUCTURE.md`, `docs/API.md` – Konvention ergänzt, Schemanamen angepasst
  **Hinweise:** Keine API-Änderung, das Frontend muss nichts tun.

## 2026-12-02 – Owner-Rolle übertragen

**Typ:** feat
**Zusammenfassung:** Der Owner eines Projekts kann die Owner-Rolle über `POST /projects/{id}/transfer-ownership` an ein bestehendes Mitglied übertragen und wird selbst `member`. Danach kann er das Projekt auch verlassen.
**Geänderte Dateien:**
- `routes/projectMembers.ts` – Endpunkt, `transferOwnership` (Transaktion mit Zeilensperre), `transferOwnershipBody`, `projectWithRoleSchema`
- `tests/projectInvitations.test.ts` – 2 Tests für Übertragung und Fehlerfälle
- `README.md`, `docs/API.md`, `docs/PROJECT_STRUCTURE.md`, `docs/decisions/0003-project-membership.md` – aktualisiert
  **Hinweise:** Neuer Endpunkt, keine Migration. Im Frontend `openapi/openapi.yaml` aktualisieren und `bun run api:generate` ausführen.

## 2026-12-02 – Auth-Middleware nur einmal pro Request

**Typ:** perf
**Zusammenfassung:** `authMiddleware` lief bei jedem geschützten Request mehrfach, weil `/pfad` und `/pfad/*` beide passen und Router übergreifend zusammengeführt werden (bei `/projects/{id}/members` dreimal, sonst meist zweimal). Jetzt überspringt sie sich, wenn `authenticatedUser` schon gesetzt ist. Gemessen bei `GET /projects/{id}/members`: vorher 3 User-Abfragen pro Request, nachher 1.
**Geänderte Dateien:**
- `auth.ts` – Guard Clause am Anfang von `authMiddleware`
- `docs/PROJECT_STRUCTURE.md` – Abschnitt Authentifizierung ergänzt, Punkt unter Bekannte Probleme entfernt
  **Hinweise:** Keine API-Änderung, das Frontend muss nichts tun.

## 2026-12-02 – Projekt-Einladungen und Mitgliederverwaltung

**Typ:** feat
**Zusammenfassung:** Der Owner eines Projekts lädt Freunde ein, der Eingeladene nimmt an oder lehnt ab. Erst beim Annehmen wird er `member`. Dazu gibt es eine Mitgliederliste, das Entfernen von Mitgliedern durch den Owner und das Verlassen eines Projekts. Neu sind 8 Endpunkte, alle in OpenAPI und Swagger.
**Geänderte Dateien:**
- `db/schema.ts` – Enum `project_invitation_status`, Tabelle `project_invitations`
- `drizzle/0011_common_zarda.sql`, `drizzle/meta/0011_snapshot.json`, `drizzle/meta/_journal.json` – Migration
- `db/friendships.ts` – neu, `areFriends` aus `routes/conversations.ts` hierher verschoben
- `routes/conversations.ts` – nutzt `areFriends` aus `db/friendships.ts`
- `routes/projectMembers.ts` – neu: `GET /projects/{id}/members`, `DELETE /projects/{id}/members/{userId}`
- `routes/projectInvitations.ts` – neu: Einladen, Auflisten, Zurückziehen, eigene Einladungen, Annehmen, Ablehnen
- `routes/projects.ts` – `DELETE` löscht auch die Einladungen des Projekts
- `index.ts` – beide neuen Router eingehängt
- `tests/helpers.ts` – `inviteAndAccept` statt `addProjectMember`, Cleanup um Einladungen erweitert
- `tests/projects.test.ts` – Mitglieder über den echten Einladungsablauf
- `tests/projectInvitations.test.ts` – neu (8 Tests)
- `README.md`, `docs/PROJECT_STRUCTURE.md`, `docs/API.md`, `docs/decisions/0003-project-membership.md` – aktualisiert
  **Hinweise:**
  - Migration 0011 ist auf die Entwicklungs-DB angewendet (vom Entwickler ausgeführt). Andere Umgebungen brauchen `bun run db:migrate`.
  - Nur neue Endpunkte, bestehende sind unverändert. Im Frontend `openapi/openapi.yaml` aktualisieren und `bun run api:generate` ausführen.
  - Offen: Owner-Rolle übertragen, doppelte Auth-Abfrage unter `/projects/*` (siehe Bekannte Probleme), keine Benachrichtigung bei neuen Einladungen.

## 2026-12-02 – Projekte mit mehreren Mitgliedern

**Typ:** feat
**Zusammenfassung:** User und Projekte stehen jetzt in einer n:m-Beziehung über die Tabelle `project_members` mit der Rolle `owner` oder `member`. Alle Mitglieder haben Zugriff auf Projekt, Tickets und Pages, löschen darf nur der Owner. Grundlage für spätere Einladungen.
**Geänderte Dateien:**
- `db/schema.ts` – Enum `project_member_role`, Tabelle `project_members`, `projects.userId` entfernt
- `drizzle/0010_lean_big_bertha.sql`, `drizzle/meta/0010_snapshot.json`, `drizzle/meta/_journal.json` – Migration mit Übernahme der bisherigen Eigentümer als `owner`
- `db/projectAccess.ts` – neu: `isProjectMember`, `getProjectRole`
- `routes/projects.ts` – Zugriff über Mitgliedschaft, Anlegen und Löschen in Transaktionen, Feld `role` in allen Antworten, 403 bei DELETE durch Nicht-Owner
- `routes/tickets.ts`, `routes/pages.ts` – Eigentümerprüfungen durch Mitgliedschaftsprüfung ersetzt
- `tests/helpers.ts` – `addProjectMember`, Cleanup räumt Projekte, Tickets, Pages und Mitgliedschaften auf
- `tests/projects.test.ts` – neu (6 Tests)
- `README.md` – Abschnitt Projekt- und Ticketzugriff, Page-Endpunkte, Hinweis zu Admins
- `docs/PROJECT_STRUCTURE.md`, `docs/API.md`, `docs/decisions/0003-project-membership.md` – aktualisiert bzw. neu
  **Hinweise:**
  - Migration 0010 ist auf die Entwicklungs-DB angewendet (dort gab es keine Projekte). Andere Umgebungen brauchen `bun run db:migrate`. Die Spalte `projects.user_id` wird dabei entfernt.
  - API: `role` ist neues Pflichtfeld in `projectSchema`, `DELETE /projects/{id}` kann 403 liefern. Im Frontend `openapi/openapi.yaml` aktualisieren und `bun run api:generate` ausführen.
  - Offen: Endpunkte zum Einladen, Entfernen und Verlassen sowie das Übertragen der Owner-Rolle.

## 2026-12-01 – E-Mail-Adresse für User

**Typ:** feat
**Zusammenfassung:** `users` hat jetzt die Spalte `email`. Bei `/auth/register` und `POST /users` ist sie Pflicht, per `PATCH /users/{id}` ist sie änderbar. Sie ist eindeutig ohne Rücksicht auf Groß-/Kleinschreibung und wird kleingeschrieben gespeichert. Fremde E-Mails sieht nur ein Admin.
**Geänderte Dateien:**
- `db/schema.ts` – Spalte `users.email` (nullable), Unique-Index `users_email_unique` auf `lower(email)`
- `drizzle/0009_colossal_miracleman.sql`, `drizzle/meta/0009_snapshot.json`, `drizzle/meta/_journal.json` – Migration
- `db/errors.ts` – `isEmailConflict`
- `auth.ts` – `authenticatedUser` enthält `email`
- `routes/auth.ts` – `emailSchema`, Register verlangt `email`, 409 `Email already exists`, `email` in allen User-Antworten
- `routes/users.ts` – `email` in `POST` (Pflicht) und `PATCH` (optional), 409 bei Konflikt, `hideForeignEmail` für `GET /users` und `GET /users/{id}`
- `tests/helpers.ts` – Test-User mit E-Mail, `tests/auth.test.ts` – neu (7 Tests)
- `README.md` – E-Mail bei Registrierung, `POST`/`PATCH /users`, Sichtbarkeit und Altaccounts
- `docs/PROJECT_STRUCTURE.md`, `docs/API.md` – aktualisiert
  **Hinweise:**
  - **Breaking Change:** `/auth/register` ohne `email` ergibt 400. Das Registrierungsformular im Frontend braucht ein E-Mail-Feld. Im Frontend `openapi/openapi.yaml` aktualisieren und `bun run api:generate` ausführen.
  - Die Migration 0009 ist auf die Entwicklungs-DB angewendet. Andere Umgebungen brauchen `bun run db:migrate`.
  - Bestehende Accounts haben `email = NULL`, bis sie per `PATCH` eine E-Mail setzen. Eine einmal gesetzte E-Mail lässt sich nicht wieder entfernen.
  - Offen: Login per E-Mail und eine Bestätigung per Mail sind nicht umgesetzt.

## 2026-12-01 – Freundschaften und 1:1-Chats

**Typ:** feat
**Zusammenfassung:** Benutzer senden sich Freundschaftsanfragen per exaktem Benutzernamen und chatten 1:1 nur mit angenommenen Freunden. Neu sind 11 Endpunkte unter `/friends` und `/conversations`, alle in OpenAPI und Swagger. Erstmals gibt es Tests (`bun test`, 21 Tests).
**Geänderte Dateien:**
- `db/schema.ts` – Enums `friendship_status`, `conversation_type`, Tabellen `friendships`, `conversations`, `conversation_members`, `messages`, Konstante `MESSAGE_BODY_MAX_LENGTH`
- `drizzle/0008_woozy_toxin.sql`, `drizzle/meta/0008_snapshot.json`, `drizzle/meta/_journal.json` – Migration
- `db/errors.ts` – `isUniqueViolation(error, constraintName)`, `isUsernameConflict` baut darauf auf
- `routes/friends.ts` – neu, Anfragen, Annehmen, Ablehnen, Freundesliste, Entfernen
- `routes/conversations.ts` – neu, Direktchat öffnen, Übersicht mit `lastMessage` und `unreadCount`, Nachrichten mit Cursor-Pagination, idempotentes Senden, Lesemarker
- `index.ts` – beide Router eingehängt, Tags `Friends` und `Conversations`
- `tests/helpers.ts`, `tests/friends.test.ts`, `tests/conversations.test.ts` – neu
- `package.json` – Script `test`
- `docs/PROJECT_STRUCTURE.md`, `docs/API.md` – aktualisiert, `docs/decisions/0002-direct-conversation-uniqueness.md` – neu
  **Hinweise:**
  - Die Migration 0008 ist auf die Entwicklungs-DB angewendet. Andere Umgebungen brauchen `bun run db:migrate`.
  - Im Frontend `openapi/openapi.yaml` aktualisieren und `bun run api:generate` ausführen (siehe `API.md`, letzter Abschnitt).
  - Die Tests laufen gegen die DB aus `.env` und löschen ihre Test-User am Ende hart.
  - Offen: `GET /users` listet weiter alle Benutzer (siehe „Bekannte Probleme“). Der WebSocket für Live-Updates folgt als eigene Aufgabe.

## 2026-11-30 – Einheitliches Fehlerformat (400, 404, 500)

**Typ:** fix
**Zusammenfassung:** Validierungsfehler kommen jetzt als `400 { error: "Invalid request", details: [{ path, message }] }` statt im ZodError-Standardformat und sind bei allen 19 Routen mit Eingaben in OpenAPI dokumentiert. Kaputtes JSON, unbekannte Pfade und unerwartete Fehler liefern ebenfalls JSON mit `error`.
**Geänderte Dateien:**
- `validation.ts` – neu, `validationHook`, `validationErrorSchema`, `validationErrorResponse`
- `index.ts` – `defaultHook: validationHook`, `app.onError` (HTTPException wird zu `{ error }`, sonst 500), `app.notFound` (404)
- `routes/auth.ts`, `routes/users.ts`, `routes/projects.ts`, `routes/tickets.ts`, `routes/pages.ts` – `400: validationErrorResponse` in allen Routen mit `request`, `PATCH /pages/{id}` mit Union aus beiden 400-Formen
- `docs/PROJECT_STRUCTURE.md`, `docs/API.md` – aktualisiert
  **Hinweise:**
  - Das 400-Format hat sich geändert, `success` und das ZodError-Objekt entfallen. Das Frontend liest nur `error` und zeigt jetzt „Invalid request“ statt seines eigenen Fallback-Texts.
  - Im Frontend `openapi/openapi.yaml` aktualisieren und `bun run api:generate` ausführen.
  - Manuell mit curl getestet, alle 14 Fälle bestanden.
  - Insgesamt 11 soft-gelöschte Test-User mit dem Präfix `test_claude_` in der DB.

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
