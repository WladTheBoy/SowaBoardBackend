# Projektstruktur

_Zuletzt aktualisiert: 2026-12-02 – Theme- und Akzentfarbe pro User_

## Überblick

SowaBoardBackend ist die REST-API für SowaBoard, ein Projekt-Board mit Projekten, Tickets und Seiten (Dokumentation pro Projekt). Dazu kommen Freundschaften und 1:1-Chats zwischen befreundeten Benutzern. Das Backend läuft auf Bun mit Hono, validiert alle Ein- und Ausgaben mit Zod und erzeugt daraus die OpenAPI-Spezifikation. Daten liegen in PostgreSQL und werden über Drizzle ORM angesprochen. Das Frontend ist eine Electron/React-App in einem separaten Repository (`../SowaBoard`), die ihren API-Client aus der OpenAPI-Spezifikation dieses Backends generiert.

## Verzeichnisbaum

```
SowaBoardBackend/
├── index.ts              # App-Einstieg: CORS, defaultHook, onError/notFound, Health-Routen, Router-Mounting, OpenAPI/Swagger, Bun-Server-Export
├── auth.ts               # JWT-Secret-Prüfung, Token-Erzeugung, authMiddleware, AuthEnv-Typ
├── validation.ts         # Format der Validierungsfehler: validationHook, validationErrorSchema, validationErrorResponse
├── responses.ts          # Gemeinsames Fehlerformat (errorSchema) und Logging von DB-Fehlern (createDatabaseErrorReporter)
├── db.ts                 # postgres-Client + Drizzle-Instanz (db)
├── db/
│   ├── schema.ts         # Drizzle-Tabellen, Enums, Konstanten (Status, Prioritäten, Farben, User- und Projektrollen, Freundschafts-, Einladungs- und Chat-Typen)
│   ├── errors.ts         # Erkennung von Postgres-Fehlern (isUniqueViolation, isForeignKeyViolation, isUsernameConflict, isEmailConflict), sicheres Logging (describeDatabaseError)
│   ├── friendships.ts    # areFriends (angenommene Freundschaft, anderer User nicht gelöscht)
│   └── projectAccess.ts  # Mitgliedschaftsprüfung für Projekte (isProjectMember, getProjectRole)
├── routes/
│   ├── auth.ts           # /auth/register, /auth/login, /auth/me
│   ├── users.ts          # /users CRUD (geschützt)
│   ├── projects.ts       # /projects CRUD (geschützt, nur Mitglieder, Löschen nur Owner)
│   ├── projectMembers.ts # /projects/{id}/members: Liste, Entfernen, Verlassen; /projects/{id}/transfer-ownership (geschützt)
│   ├── projectInvitations.ts # /projects/{id}/invitations, /project-invitations: Einladen, Annehmen, Ablehnen, Zurückziehen (geschützt)
│   ├── tickets.ts        # /tickets CRUD, /ticket-statuses, /ticket-priorities (geschützt)
│   ├── pages.ts          # /pages CRUD (geschützt, Seitenhierarchie)
│   ├── friends.ts        # /friends, /friends/requests (geschützt)
│   └── conversations.ts  # /conversations, Nachrichten, Lesemarker (geschützt, nur Mitglieder)
├── tests/
│   ├── helpers.ts        # request() über server.fetch, Test-User (mit E-Mail) anlegen, Freundschaft herstellen, einladen und annehmen (inviteAndAccept), Aufräumen
│   ├── auth.test.ts      # Tests für E-Mail bei Registrierung, Eindeutigkeit und Sichtbarkeit
│   ├── errors.test.ts    # Tests für describeDatabaseError (keine Parameterwerte im Log)
│   ├── projects.test.ts  # Tests für Projektmitgliedschaft, Owner-/Member-Rechte, geteilte Tickets und Pages
│   ├── projectInvitations.test.ts # Tests für Einladungen, Mitgliederliste, Entfernen und Verlassen
│   ├── users.test.ts     # Tests für Theme- und Akzentfarbe (Standardwerte, PATCH, Validierung, Rechte)
│   ├── friends.test.ts   # Tests für /friends
│   └── conversations.test.ts # Tests für /conversations
├── drizzle/              # Generierte SQL-Migrationen 0000–0012 + meta/ (Snapshots, Journal)
├── drizzle.config.ts     # drizzle-kit-Konfiguration (Schema, Ausgabeordner, DATABASE_URL)
├── docs/                 # Projektdokumentation für Claude und Entwickler (inkl. decisions/ für ADRs)
├── .env.example          # Vorlage für Umgebungsvariablen
├── CLAUDE.md             # Verbindliche Arbeitsregeln für Claude
├── README.md             # Einrichtung und Endpunktübersicht (deutsch)
├── package.json
├── bun.lock
└── tsconfig.json
```

## Frontend und Electron

Nicht Teil dieses Repositorys. Das Frontend liegt in `../SowaBoard` (Electron, React, Tailwind, eigene `CLAUDE.md` und `/docs`).

- Der Main-Prozess leitet API-Anfragen an `VITE_API_BASE_URL` (Standard `http://localhost:3000`) weiter (`src/main/api.ts`).
- Der API-Client wird aus `openapi/openapi.yaml` erzeugt (`bun run api:generate`, openapi-typescript + openapi-fetch).
- **Folge für das Backend:** Nach Änderungen an Routen oder Schemas muss die Spezifikation unter `/openapi.yaml` neu heruntergeladen, im Frontend unter `openapi/openapi.yaml` abgelegt und der Client neu generiert werden.

## Backend (Bun / Hono / Zod / OpenAPI / Swagger)

- **Einstiegspunkt / Server-Start:** `index.ts` exportiert `{ port, fetch }` als Default, Bun startet daraus den Server. Entwicklung mit `bun run dev` (Watch-Modus). Port aus `PORT`, Standard 3000.
- **Routen-Struktur:** Jede Datei in `routes/` exportiert eine eigene `OpenAPIHono<AuthEnv>`-Instanz (`usersRoutes`, `authRoutes`, `pagesRoutes`, `projectsRoutes`, `projectMembersRoutes`, `projectInvitationsRoutes`, `ticketsRoutes`, `friendsRoutes`, `conversationsRoutes`). `index.ts` hängt alle unter `/` ein. Die Pfade stehen vollständig in den Routendateien.
- **Fehlerbehandlung (`index.ts`):**
  - Das Haupt-App wird mit `defaultHook: validationHook` erzeugt. Die eingehängten Router erben den Hook, weil `@hono/zod-openapi` ihn zur Laufzeit in den Eltern-Apps sucht. Die Router brauchen deshalb keinen eigenen Hook.
  - `app.onError`: Eine `HTTPException`, zum Beispiel bei kaputtem JSON, wird zu `{ error }` mit ihrem Status. Alles andere wird gefiltert über `describeDatabaseError` geloggt und als `500 { error: "Internal server error" }` beantwortet.
  - `app.notFound` liefert `404 { error: "Not found" }`.
- **Zod-Schemas (Ort):** Direkt in der jeweiligen Routendatei, oben definiert (z. B. `ticketInputSchema`, `pageCreateSchema`). Es gibt keine gemeinsame Schema-Datei. Braucht eine andere Routendatei das Schema einer Ressource, wird es aus deren Routendatei exportiert und importiert, nicht kopiert (Beispiele: `projectSchema` aus `routes/projects.ts`; `usernameSchema`, `emailSchema`, `passwordSchema` und `userSummarySchema` aus `routes/users.ts`). `routes/users.ts` und `routes/projects.ts` importieren selbst keine anderen Routendateien, damit keine Zirkelimporte entstehen. Erlaubte Werte für Status, Prioritäten und Farben kommen als `as const`-Arrays aus `db/schema.ts`.
- **OpenAPI / Swagger:** OpenAPI 3.1, erzeugt über `app.getOpenAPI31Document`. Die Spezifikation liegt unter `GET /openapi.yaml` (als YAML-Download), die Swagger-UI unter `GET /docs`. Das Security-Schema `BearerAuth` ist in `index.ts` registriert.
- **Öffentliche Routen:** `/`, `/health/db`, `/docs`, `/openapi.yaml`, `/auth/register`, `/auth/login`. Alle anderen Routen erfordern ein JWT.

### Authentifizierung (`auth.ts`)

- HS256-JWT, Issuer `sowaboard-backend`, Laufzeit 1 Stunde (`accessTokenLifetimeSeconds`). Es gibt kein Refresh-Token.
- Ohne `JWT_SECRET` mit mindestens 32 Byte startet der Server nicht.
- `authMiddleware` prüft das Token und ob `sub` eine UUID ist. Danach lädt sie den User aus der DB, gelöschte User werden abgewiesen. Ergebnis: `c.get("authenticatedUser")` mit `{ id, username, email, role }`. Die Rolle steht nicht im JWT, sie wird bei jeder Anfrage aus der DB gelesen. Rollenänderungen wirken dadurch sofort, ohne neues Token.
- Fehler: 401 bei ungültigem Token oder unbekanntem User, 503 wenn die DB-Abfrage scheitert.
- Die Middleware wird pro Router über `router.use("/pfad", authMiddleware)` und `router.use("/pfad/*", authMiddleware)` eingebunden.
- **Mehrfache Registrierungen:** Hono führt die eingehängten Router zu einer Routenliste zusammen, und `/pfad/*` passt auch auf `/pfad`. Auf einen Request können deshalb mehrere Registrierungen passen, bei `/projects/{id}/members` zum Beispiel drei. `authMiddleware` prüft zuerst, ob `authenticatedUser` schon gesetzt ist, und ruft dann direkt `next()` auf. JWT-Prüfung und User-Abfrage laufen so pro Request nur einmal. Voraussetzung: Nur `authMiddleware` setzt `authenticatedUser`.

### Datenbank / Persistenz

PostgreSQL über `postgres` (postgres.js) und `drizzle-orm/postgres-js`. Das Schema steht in `db/schema.ts`, die Migrationen erzeugt drizzle-kit nach `drizzle/`.

| Tabelle             | Zweck / wichtige Spalten                                                                                     | Beziehungen                                         |
| ------------------- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------- |
| `users`             | `id` (uuid), `username` (unique `users_username_unique`), `email` (nullable, kleingeschrieben, Unique-Index `users_email_unique` auf `lower(email)`), `password` (Bun-Hash), `is_deleted` (Soft-Delete), `role` (pg-Enum `user_role`: `admin`/`user`, Standard `user`), `theme_color` (Hex `#rrggbb`, Hintergrund, Standard `#f7f6f1`), `accent_color` (Hex `#rrggbb`, Standard `#213b59`) | –                                                   |
| `projects`          | `id` (uuid), `name`, `color` (pg-Enum `project_color`)                                                      | Mitglieder über `project_members`                   |
| `project_members`   | PK `(project_id, user_id)`, `role` (pg-Enum `project_member_role`: `owner`/`member`, Standard `member`), `joined_at`. Index `project_members_user_id_idx`, partieller Unique-Index `project_members_single_owner` (höchstens ein Owner pro Projekt) | `project_id` -> `projects.id`, `user_id` -> `users.id` |
| `project_invitations` | `id`, `project_id`, `inviter_id`, `invitee_id`, `status` (pg-Enum `project_invitation_status`: `pending`/`accepted`/`declined`), `created_at`, `responded_at`. Partieller Unique-Index `project_invitations_pending_unique` auf `(project_id, invitee_id)` bei `pending`, Index auf `invitee_id`, Check `project_invitations_not_self` | `project_id` -> `projects.id`, `inviter_id`/`invitee_id` -> `users.id` |
| `tickets`           | `id`, `project_id`, `title`, `description`, `priority`, `assignee` (freier Text), `status`, `label`          | `project_id` -> `projects.id`, `priority`/`status` -> Lookup-Tabellen |
| `ticket_statuses`   | `value` (PK): `todo`, `in-progress`, `done` (in Migration 0002 eingetragen)                                    | –                                                   |
| `ticket_priorities` | `value` (PK): `Niedrig`, `Mittel`, `Hoch` (in Migration 0002 eingetragen)                                      | –                                                   |
| `pages`             | `id`, `project_id`, `title` (Standard `Unbenannte Seite`), `content`, `icon`, `parent_id`, `order`, `created_by_id`, `updated_by_id`, `created_at`, `updated_at` | `project_id` -> `projects.id`, `parent_id` -> `pages.id`, `created_by_id`/`updated_by_id` -> `users.id` |

| `friendships`       | `id`, `requester_id`, `addressee_id`, `status` (pg-Enum `friendship_status`: `pending`/`accepted`/`declined`/`blocked`), `created_at`, `responded_at`. Unique-Index `friendships_pair_unique` auf `(least, greatest)` der beiden IDs, Check `friendships_not_self` | `requester_id`/`addressee_id` -> `users.id` |
| `conversations`     | `id`, `type` (pg-Enum `conversation_type`, bisher nur `direct`), `direct_user_low_id`/`direct_user_high_id` (sortiertes Paar, nur bei `direct`), `created_at`, `last_message_at`. Unique-Index `conversations_direct_pair_unique`, Check `conversations_direct_pair_check` | `direct_user_*_id` -> `users.id` |
| `conversation_members` | PK `(conversation_id, user_id)`, `last_read_at`, `joined_at`, Index auf `user_id` | `conversation_id` -> `conversations.id`, `user_id` -> `users.id` |
| `messages`          | `id`, `conversation_id`, `sender_id`, `body` (Check 1 bis 4000 Zeichen), `client_message_id`, `created_at`, `deleted_at`. Index `(conversation_id, created_at desc, id desc)`, Unique `(sender_id, client_message_id)` | `conversation_id` -> `conversations.id`, `sender_id` -> `users.id` |

Alle Fremdschlüssel nutzen `ON DELETE no action`. Es gibt kein Cascade-Löschen.

`messages.created_at`, `conversations.last_message_at` und `conversation_members.last_read_at` haben Millisekunden-Präzision (`timestamp(3)`), damit sie exakt als JS-`Date` darstellbar sind. Der Pagination-Cursor und `unreadCount` hängen davon ab.

Migrationen:

| Datei                         | Inhalt                                                        |
| ----------------------------- | ------------------------------------------------------------- |
| `0000_crazy_stingray.sql`     | Tabelle `users`                                               |
| `0001_mean_toad_men.sql`      | `users.is_deleted`                                            |
| `0002_past_kitty_pryde.sql`   | `tickets`, Lookup-Tabellen samt Werten                        |
| `0003_gray_logan.sql`         | `projects`, `tickets.project_id` wird uuid mit FK             |
| `0004_petite_logan.sql`       | Enum `project_color`                                          |
| `0005_deep_frightful_four.sql`| `projects.user_id` (Eigentümer)                               |
| `0006_elite_whizzer.sql`      | Tabelle `pages`                                               |
| `0007_robust_wallow.sql`      | Enum `user_role`, `users.role` (Standard `user`)              |
| `0008_woozy_toxin.sql`        | Enums `friendship_status`, `conversation_type`, Tabellen `friendships`, `conversations`, `conversation_members`, `messages` |
| `0009_colossal_miracleman.sql`| `users.email` (nullable), Unique-Index `users_email_unique` auf `lower(email)` |
| `0010_lean_big_bertha.sql`    | Enum `project_member_role`, Tabelle `project_members`, Übernahme von `projects.user_id` als `owner` (manuell ergänztes `INSERT ... SELECT`), danach `projects.user_id` entfernt |
| `0011_common_zarda.sql`       | Enum `project_invitation_status`, Tabelle `project_invitations`                |
| `0012_open_nebula.sql`        | `users.theme_color`, `users.accent_color` (Text, NOT NULL, mit Standardfarben) |

### Zugriffsmodell

- **Projekte:** n:m zwischen Users und Projects über `project_members`, siehe `docs/decisions/0003-project-membership.md`.
  - Wer ein Projekt anlegt, wird `owner`. Projekt und Mitgliedschaft entstehen in einer Transaktion.
  - Alle Mitglieder dürfen das Projekt lesen und ändern (`PATCH`). Löschen darf nur der Owner, sonst 403. Nichtmitglieder bekommen 404.
  - Beim Löschen werden Mitgliedschaften und Projekt in einer Transaktion entfernt. Hängen noch Tickets oder Pages daran, wird alles zurückgerollt (409).
  - Projekt-Antworten enthalten `role`, die Rolle des angemeldeten Users.
  - Neue Mitglieder kommen nur über Einladungen dazu (siehe unten).
  - Altprojekte ohne Eigentümer (vor Migration 0005) haben kein Mitglied und sind für niemanden sichtbar.
- **Tickets und Pages:** erben die Rechte ihres Projekts, jedes Mitglied hat vollen Zugriff. Geprüft wird mit `isProjectMember(<tabelle>.projectId, userId)` aus `db/projectAccess.ts` (`exists`-Subquery auf `project_members`). Vor dem Anlegen oder Verschieben in ein Projekt prüft `getProjectRole`. Wer ein Projekt angibt, in dem er kein Mitglied ist, bekommt 404.
- **Projekt-Einladungen (`routes/projectInvitations.ts`):**
  - Nur der Owner lädt ein, und nur angenommene Freunde (`areFriends` aus `db/friendships.ts`). Die Freundschaft wird nur beim Einladen geprüft, nicht beim Annehmen.
  - Pro Person und Projekt gibt es höchstens eine offene Einladung, das garantiert der partielle Unique-Index. Nach einer Ablehnung kann erneut eingeladen werden. Angenommene und abgelehnte Einladungen bleiben als Verlauf stehen, zurückgezogene werden hart gelöscht.
  - Annehmen läuft in einer Transaktion: Einladung mit `FOR UPDATE` sperren, Status setzen, Mitglied mit `ON CONFLICT DO NOTHING` eintragen. Die Antwort ist das Projekt mit `role`.
  - Offene Einladungen eines Projekts sehen alle Mitglieder, zurückziehen darf nur der Owner. Fremde oder nicht offene Einladungen ergeben 404.
  - Beim Löschen eines Projekts werden zuerst alle Einladungen, dann die Mitgliedschaften gelöscht (eine Transaktion).
- **Projektmitglieder (`routes/projectMembers.ts`):** Die Liste sehen alle Mitglieder, Owner zuerst, gelöschte User ausgeblendet. Der Owner entfernt Mitglieder, ein Mitglied kann nur sich selbst entfernen (Verlassen). Der Owner kann nicht verlassen (409), er muss vorher die Owner-Rolle übertragen.
  - **Owner übertragen** (`POST /projects/{id}/transfer-ownership`): nur durch den Owner und nur an ein bestehendes Mitglied. Alles läuft in einer Transaktion (`transferOwnership`): eigene Zeile mit `FOR UPDATE` sperren und Rolle prüfen, Zielzeile sperren, dann zuerst den Aufrufer auf `member` und danach das Ziel auf `owner` setzen. Die Reihenfolge ist wegen `project_members_single_owner` nötig. Die Sperre sorgt dafür, dass zwei gleichzeitige Übertragungen nacheinander laufen. Offene Einladungen behalten den alten Owner als `inviter`, verwaltet werden sie danach vom neuen Owner.
- **Users:** Es gibt eine globale Rolle (`users.role`), `admin` oder `user`. Sie betrifft nur die User-Verwaltung, Admins sehen keine fremden Projekte, Tickets oder Pages.
  - Admins haben keine Sonderrechte bei Projekten, sie brauchen dort eine Mitgliedschaft wie jeder andere User.
  - Lesen (`GET /users`, `GET /users/{id}`) ist für alle angemeldeten User erlaubt. Das Frontend nutzt die Liste für die Auswahl der Assignees.
  - **E-Mail:** Pflicht bei `/auth/register` und `POST /users`, änderbar per `PATCH`. Fremde E-Mails sieht nur ein Admin. Für alle anderen ist `email` bei fremden Usern `null` (`hideForeignEmail`, gleiche Regel wie `canManageUser`). Altaccounts ohne E-Mail haben `null`. Login läuft weiter nur über den Username. Eine Bestätigung per Mail gibt es nicht.
  - **Farben:** `themeColor` und `accentColor` sind Teil jedes User-Objekts, auch in `/auth/*` und im `authenticatedUser` der Middleware. Änderbar per `PATCH /users/{id}` mit den üblichen Rechten, validiert über `hexColorSchema` (exportiert aus `routes/users.ts`). Die Standardwerte stehen als `DEFAULT_THEME_COLOR` und `DEFAULT_ACCENT_COLOR` in `db/schema.ts`. Die DB prüft das Format nicht, nur die API.
  - `POST /users` ist nur für Admins erlaubt. Die öffentliche Registrierung (`/auth/register`) legt immer `user` an.
  - `PATCH` und `DELETE /users/{id}`: für den eigenen Account oder als Admin (`canManageUser` in `routes/users.ts`), sonst 403. Das Feld `role` dürfen nur Admins setzen.
  - Ein Admin kann weder seine eigene Rolle ändern noch seinen eigenen Account löschen (409). Admins werden nur von anderen Admins herabgestuft oder gelöscht, so bleibt immer mindestens ein Admin übrig.
  - Alle Berechtigungsprüfungen laufen vor der DB-Abfrage.
  - Den ersten Admin legt man per SQL an (siehe README).
- **Freundschaften:** Anfragen gehen nur per exaktem Benutzernamen (Groß-/Kleinschreibung zählt). Es gibt keine Suche nach Teilstrings.
  - Pro Benutzerpaar existiert höchstens eine Zeile in `friendships`. Eine abgelehnte Zeile wird bei einer neuen Anfrage wiederverwendet. Entfernte Freundschaften werden hart gelöscht.
  - Annehmen darf nur der Empfänger (Absender 403, Unbeteiligte 404). Ablehnen darf der Empfänger, zurückziehen der Absender.
  - `blocked` verhält sich bei einer Anfrage wie ein unbekannter Benutzer (404). Einen Endpunkt zum Blockieren gibt es noch nicht.
  - Gelöschte Benutzer gelten als unbekannt und erscheinen nicht in Listen.
- **Chats:** Jeder Chat-Endpunkt prüft die Mitgliedschaft in `conversation_members`. Nichtmitglieder bekommen 404, nicht 403.
  - Direktchats lassen sich nur mit angenommenen Freunden anlegen und beschreiben (403). Nach dem Entfernen der Freundschaft bleibt der Verlauf lesbar.
  - Pro Paar gibt es nur einen Direktchat. Das garantiert der Unique-Index, siehe `docs/decisions/0002-direct-conversation-uniqueness.md`.
  - **Live-Updates (geplant):** Ein späterer WebSocket setzt nach `insertMessage` in `routes/conversations.ts` an. Die Funktion liefert die gespeicherte Nachricht nach dem Commit. Die Empfänger stehen in `conversation_members`.

## Scripts (package.json)

| Script        | Zweck                                                       |
| ------------- | ----------------------------------------------------------- |
| `dev`         | `bun --watch index.ts`, Entwicklungsserver mit Auto-Reload  |
| `db:generate` | `drizzle-kit generate`, Migration aus `db/schema.ts` erzeugen |
| `db:migrate`  | `drizzle-kit migrate`, Migrationen auf die DB anwenden      |
| `typecheck`   | `bun check`, Typprüfung                                     |
| `test`        | `bun test`, Tests in `tests/`                                 |

Es gibt kein Lint-Script. Die Tests laufen über `server.fetch` aus `index.ts` gegen die Datenbank aus `.env`, ein laufender Server ist nicht nötig. Sie legen eigene User `test_claude_<zufall>` an und löschen alle angelegten Zeilen am Ende hart (`cleanupTestUsers`).

## Konfiguration & Umgebungsvariablen

| Name           | Zweck                                                       | Wo geprüft                                                    |
| -------------- | ----------------------------------------------------------- | ------------------------------------------------------------- |
| `DATABASE_URL` | PostgreSQL-Verbindungsstring                                | `db.ts`: wirft Fehler, wenn nicht gesetzt (keine Zod-Validierung) |
| `JWT_SECRET`   | Signaturschlüssel für JWTs, mindestens 32 Byte              | `auth.ts`: wirft Fehler beim Start (keine Zod-Validierung)    |
| `PORT`         | Server-Port, Standard 3000                                  | `index.ts`, nicht validiert                                   |
| `CORS_ORIGIN`  | Erlaubte Frontend-Origins, kommagetrennt, Standard `localhost:5173` und `127.0.0.1:5173` | `index.ts`: wirft Fehler, wenn die Liste leer ist |

Vorlage: `.env.example`. `.env` steht in `.gitignore`.

## Wichtige Konventionen im Projekt

- **Aufbau einer Route:** `router.openapi(createRoute({ method, path, summary, tags, security, request, responses }), handler)`. Jede mögliche Antwort, auch 404, 409 und 500, wird in `responses` mit Schema dokumentiert. Geschützte Routen setzen `security: [{ BearerAuth: [] }]`.
- **Handler:** holen Eingaben über `c.req.valid("json" | "param" | "query")`. Die DB-Logik steht in `try/catch`. Im `catch` werden bekannte Postgres-Fehlercodes ausgewertet (`23505` unique, `23503` FK), sonst gibt es `reportDatabaseError(operation, error)` und 500 mit `{ error: string }`.
- **Logging von DB-Fehlern:** Jede Routendatei legt oben `const reportDatabaseError = createDatabaseErrorReporter("<Ressource>")` aus `responses.ts` an. Keine eigenen `console.error`-Funktionen pro Datei.
- **Keine Fehlerobjekte roh loggen:** Jedes `console.error` mit einem Fehler gibt `describeDatabaseError(error)` aus `db/errors.ts` aus, nie `error` selbst. Ein roher `DrizzleQueryError` enthält in `message` und `params` alle Query-Parameter (Passwort-Hashes, E-Mails, Inhalte). Ein `PostgresError` enthält in `message` und `detail` teils die auslösenden Werte. `describeDatabaseError` arbeitet mit einer Whitelist:
  - bei Postgres-Fehlern: `name`, `code`, `severity`, `constraint`, `table`, `column` und `query` (SQL mit Platzhaltern)
  - bei anderen Fehlern: `name`, `message`, `code`, `stack`
  - nie: `params`, `detail`, Postgres-`message`
  
  Abgedeckt durch `tests/errors.test.ts`.
- **Postgres-Fehler erkennen:** Drizzle verpackt Treiberfehler in `DrizzleQueryError`. Der eigentliche `PostgresError` steckt in der `cause`-Kette, die deshalb durchlaufen werden muss. postgres.js nennt das Feld für den Constraint `constraint_name`, nicht `constraint`. Alle Prüfungen gehören nach `db/errors.ts` und nutzen dort `causeChainContains` (bisher `isUniqueViolation`, `isForeignKeyViolation`, `isUsernameConflict`, `isEmailConflict`).
- **Fehlerformat:** immer `{ error: "<englische Meldung>" }`. Das Schema dafür ist `errorSchema` aus `responses.ts`, keine eigenen Kopien pro Datei. Validierungsfehler haben zusätzlich `details: { path, message }[]` (`validationErrorSchema`). `path` ist mit Punkten verbunden und bei Regeln über das ganze Objekt leer.
- **400 in OpenAPI:** Jede Route mit `request` (Body, Params oder Query) trägt `400: validationErrorResponse` aus `validation.ts` in `responses` ein, direkt nach der 2xx-Antwort. Hat eine Route selbst eine fachliche 400-Antwort, wird das Schema eine `z.union([validationErrorSchema, errorSchema])` (Beispiel: `PATCH /pages/{id}`).
- **Felder auswählen:** pro Ressource ein `xxxFields`-Objekt (z. B. `pageFields`) für `select` und `returning`. Passwörter werden nie zurückgegeben.
- **IDs:** UUIDs, Pfadparameter werden mit `z.uuid()` validiert.
- **PATCH-Bodies:** Input-Schema mit `.partial().refine((body) => Object.keys(body).length > 0)`, damit leere Bodies abgewiesen werden.
- **Löschen:** User werden soft-gelöscht (`is_deleted`). Projekte, Tickets und Pages werden hart gelöscht. Projekte mit Tickets oder Pages ergeben 409 (über den FK-Fehler). Pages mit Unterseiten ergeben 409 (wird vorab geprüft).
- **Seitenhierarchie:** Die Elternseite muss im selben Projekt liegen. Zyklen werden per Schleife über die `parent_id`-Kette erkannt (`parentWouldCreateCycle`).
- **Sprache:** API-Texte, Meldungen und OpenAPI-Beschreibungen sind englisch. README und `/docs` sind deutsch. Die Prioritätswerte sind deutsch (`Niedrig`, `Mittel`, `Hoch`).
- **Projektzugriff:** Neue Routen mit Projektbezug prüfen nur über `isProjectMember` (in `where`-Klauseln) und `getProjectRole` (vorab, z. B. für 403 vs. 404) aus `db/projectAccess.ts`. Keine eigenen Joins auf `project_members` in den Routen, Ausnahme ist die Projektliste, die `role` mitselektiert.
- **Postgres-Constraints erkennen:** `isUniqueViolation(error, constraintName)` aus `db/errors.ts`. Bei Konflikten durch parallele Requests (zum Beispiel `friendships_pair_unique`, `messages_sender_client_message_unique`, `project_invitations_pending_unique`) wird einmal neu ausgewertet, statt 500 zu liefern.
- **Cursor-Pagination:** Kein Offset. Der Cursor ist opak (base64url aus `createdAt|id`), abgefragt wird mit `(created_at, id) < (cursor)` und `limit + 1`.
- **Tests:** Neue Endpunkte bekommen Tests in `tests/`. Test-User und ihre Daten werden in `afterAll` aufgeräumt.
- **Schemaänderungen:** `db/schema.ts` anpassen, dann `bun run db:generate` und `bun run db:migrate`. Feste Startwerte werden in der generierten Migration ergänzt (siehe 0002).

## Bekannte Probleme

- **`GET /users` listet alle aktiven Benutzer** für jeden angemeldeten User. Das widerspricht der Regel „keine durchsuchbare Liste aller Benutzer“ der Freundes-Funktion. Das Frontend nutzt die Liste für die Assignee-Auswahl, deshalb ist sie unverändert.
- **Unklare Meldung bei leeren PATCH-Bodies:** Die `refine`-Regeln („mindestens ein Feld“) haben keine eigene Meldung. Ein leerer Body liefert deshalb `details: [{ path: "", message: "Invalid input" }]`.
- Die Prüfung auf Unterseiten und das Löschen einer Page laufen nicht in einer Transaktion.
- **Rollenprüfung nicht atomar:** `PATCH /projects/{id}`, `DELETE /projects/{id}`, das Einladen und das Entfernen von Mitgliedern prüfen die Rolle mit `getProjectRole` und schreiben danach in einer eigenen Abfrage. Ein Mitglied, das genau in diesem Moment entfernt wird, kann so noch einen PATCH durchbringen. Die Folgen sind gering. Sauberer wäre die Prüfung in derselben Transaktion oder in der `where`-Klausel.
