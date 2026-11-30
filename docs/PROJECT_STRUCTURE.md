# Projektstruktur

_Zuletzt aktualisiert: 2026-11-30 – Globale Admin-Rolle_

## Überblick

SowaBoardBackend ist die REST-API für SowaBoard, ein Projekt-Board mit Projekten, Tickets und Seiten (Dokumentation pro Projekt). Das Backend läuft auf Bun mit Hono, validiert alle Ein- und Ausgaben mit Zod und erzeugt daraus die OpenAPI-Spezifikation. Daten liegen in PostgreSQL und werden über Drizzle ORM angesprochen. Das Frontend ist eine Electron/React-App in einem separaten Repository (`../SowaBoard`), die ihren API-Client aus der OpenAPI-Spezifikation dieses Backends generiert.

## Verzeichnisbaum

```
SowaBoardBackend/
├── index.ts              # App-Einstieg: CORS, Health-Routen, Router-Mounting, OpenAPI/Swagger, Bun-Server-Export
├── auth.ts               # JWT-Secret-Prüfung, Token-Erzeugung, authMiddleware, AuthEnv-Typ
├── db.ts                 # postgres-Client + Drizzle-Instanz (db)
├── db/
│   ├── schema.ts         # Drizzle-Tabellen, Enums, Konstanten (Status, Prioritäten, Farben, Rollen)
│   └── errors.ts         # Erkennung von Postgres-Fehlern (isUsernameConflict)
├── routes/
│   ├── auth.ts           # /auth/register, /auth/login, /auth/me
│   ├── users.ts          # /users CRUD (geschützt)
│   ├── projects.ts       # /projects CRUD (geschützt, eigentümerbezogen)
│   ├── tickets.ts        # /tickets CRUD, /ticket-statuses, /ticket-priorities (geschützt)
│   └── pages.ts          # /pages CRUD (geschützt, Seitenhierarchie)
├── drizzle/              # Generierte SQL-Migrationen 0000–0007 + meta/ (Snapshots, Journal)
├── drizzle.config.ts     # drizzle-kit-Konfiguration (Schema, Ausgabeordner, DATABASE_URL)
├── docs/                 # Projektdokumentation für Claude und Entwickler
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
- **Routen-Struktur:** Jede Datei in `routes/` exportiert eine eigene `OpenAPIHono<AuthEnv>`-Instanz (`usersRoutes`, `authRoutes`, `pagesRoutes`, `projectsRoutes`, `ticketsRoutes`). `index.ts` hängt alle unter `/` ein. Die Pfade stehen vollständig in den Routendateien.
- **Zod-Schemas (Ort):** Direkt in der jeweiligen Routendatei, oben definiert (z. B. `ticketInputSchema`, `pageCreateSchema`). Es gibt keine gemeinsame Schema-Datei. Erlaubte Werte für Status, Prioritäten und Farben kommen als `as const`-Arrays aus `db/schema.ts`.
- **OpenAPI / Swagger:** OpenAPI 3.1, erzeugt über `app.getOpenAPI31Document`. Die Spezifikation liegt unter `GET /openapi.yaml` (als YAML-Download), die Swagger-UI unter `GET /docs`. Das Security-Schema `BearerAuth` ist in `index.ts` registriert.
- **Öffentliche Routen:** `/`, `/health/db`, `/docs`, `/openapi.yaml`, `/auth/register`, `/auth/login`. Alle anderen Routen erfordern ein JWT.

### Authentifizierung (`auth.ts`)

- HS256-JWT, Issuer `sowaboard-backend`, Laufzeit 1 Stunde (`accessTokenLifetimeSeconds`). Es gibt kein Refresh-Token.
- Ohne `JWT_SECRET` mit mindestens 32 Byte startet der Server nicht.
- `authMiddleware` prüft das Token und ob `sub` eine UUID ist. Danach lädt sie den User aus der DB, gelöschte User werden abgewiesen. Ergebnis: `c.get("authenticatedUser")` mit `{ id, username, role }`. Die Rolle steht nicht im JWT, sie wird bei jeder Anfrage aus der DB gelesen. Rollenänderungen wirken dadurch sofort, ohne neues Token.
- Fehler: 401 bei ungültigem Token oder unbekanntem User, 503 wenn die DB-Abfrage scheitert.
- Die Middleware wird pro Router über `router.use("/pfad", authMiddleware)` und `router.use("/pfad/*", authMiddleware)` eingebunden.

### Datenbank / Persistenz

PostgreSQL über `postgres` (postgres.js) und `drizzle-orm/postgres-js`. Das Schema steht in `db/schema.ts`, die Migrationen erzeugt drizzle-kit nach `drizzle/`.

| Tabelle             | Zweck / wichtige Spalten                                                                                     | Beziehungen                                         |
| ------------------- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------- |
| `users`             | `id` (uuid), `username` (unique `users_username_unique`), `password` (Bun-Hash), `is_deleted` (Soft-Delete), `role` (pg-Enum `user_role`: `admin`/`user`, Standard `user`) | –                                                   |
| `projects`          | `id` (uuid), `user_id` (Eigentümer, nullable), `name`, `color` (pg-Enum `project_color`)                     | `user_id` -> `users.id`                             |
| `tickets`           | `id`, `project_id`, `title`, `description`, `priority`, `assignee` (freier Text), `status`, `label`          | `project_id` -> `projects.id`, `priority`/`status` -> Lookup-Tabellen |
| `ticket_statuses`   | `value` (PK): `todo`, `in-progress`, `done` (in Migration 0002 eingetragen)                                    | –                                                   |
| `ticket_priorities` | `value` (PK): `Niedrig`, `Mittel`, `Hoch` (in Migration 0002 eingetragen)                                      | –                                                   |
| `pages`             | `id`, `project_id`, `title` (Standard `Unbenannte Seite`), `content`, `icon`, `parent_id`, `order`, `created_by_id`, `updated_by_id`, `created_at`, `updated_at` | `project_id` -> `projects.id`, `parent_id` -> `pages.id`, `created_by_id`/`updated_by_id` -> `users.id` |

Alle Fremdschlüssel nutzen `ON DELETE no action`. Es gibt kein Cascade-Löschen.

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

### Zugriffsmodell

- **Projekte:** gehören dem User, der sie anlegt (`projects.user_id`). Abfragen, Ändern und Löschen sind auf den Eigentümer beschränkt. Altprojekte mit `user_id = NULL` sind für niemanden sichtbar.
- **Tickets und Pages:** erben die Rechte ihres Projekts. Geprüft wird per `innerJoin` oder per `exists`-Subquery auf `projects.user_id` (`ticketOwnedByUser`, `pageOwnedByUser`). Wer ein Projekt angibt, das nicht ihm gehört, bekommt 404.
- **Users:** Es gibt eine globale Rolle (`users.role`), `admin` oder `user`. Sie betrifft nur die User-Verwaltung, Admins sehen keine fremden Projekte, Tickets oder Pages.
  - Lesen (`GET /users`, `GET /users/{id}`) ist für alle angemeldeten User erlaubt. Das Frontend nutzt die Liste für die Auswahl der Assignees.
  - `POST /users` ist nur für Admins erlaubt. Die öffentliche Registrierung (`/auth/register`) legt immer `user` an.
  - `PATCH` und `DELETE /users/{id}`: für den eigenen Account oder als Admin (`canManageUser` in `routes/users.ts`), sonst 403. Das Feld `role` dürfen nur Admins setzen.
  - Ein Admin kann weder seine eigene Rolle ändern noch seinen eigenen Account löschen (409). Admins werden nur von anderen Admins herabgestuft oder gelöscht, so bleibt immer mindestens ein Admin übrig.
  - Alle Berechtigungsprüfungen laufen vor der DB-Abfrage.
  - Den ersten Admin legt man per SQL an (siehe README).

## Scripts (package.json)

| Script        | Zweck                                                       |
| ------------- | ----------------------------------------------------------- |
| `dev`         | `bun --watch index.ts`, Entwicklungsserver mit Auto-Reload  |
| `db:generate` | `drizzle-kit generate`, Migration aus `db/schema.ts` erzeugen |
| `db:migrate`  | `drizzle-kit migrate`, Migrationen auf die DB anwenden      |
| `typecheck`   | `bun check`, Typprüfung                                     |

Es gibt keine Lint- und keine Test-Scripts und keine Tests.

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
- **Postgres-Fehler erkennen:** Drizzle verpackt Treiberfehler in `DrizzleQueryError`. Der eigentliche `PostgresError` steckt in der `cause`-Kette, die deshalb durchlaufen werden muss. postgres.js nennt das Feld für den Constraint `constraint_name`, nicht `constraint`. Gemeinsame Prüfungen gehören nach `db/errors.ts` (bisher `isUsernameConflict`).
- **Fehlerformat:** immer `{ error: "<englische Meldung>" }`. Jede Routendatei hat ihr eigenes `errorSchema`.
- **Felder auswählen:** pro Ressource ein `xxxFields`-Objekt (z. B. `pageFields`) für `select` und `returning`. Passwörter werden nie zurückgegeben.
- **IDs:** UUIDs, Pfadparameter werden mit `z.uuid()` validiert.
- **PATCH-Bodies:** Input-Schema mit `.partial().refine((body) => Object.keys(body).length > 0)`, damit leere Bodies abgewiesen werden.
- **Löschen:** User werden soft-gelöscht (`is_deleted`). Projekte, Tickets und Pages werden hart gelöscht. Projekte mit Tickets oder Pages ergeben 409 (über den FK-Fehler). Pages mit Unterseiten ergeben 409 (wird vorab geprüft).
- **Seitenhierarchie:** Die Elternseite muss im selben Projekt liegen. Zyklen werden per Schleife über die `parent_id`-Kette erkannt (`parentWouldCreateCycle`).
- **Sprache:** API-Texte, Meldungen und OpenAPI-Beschreibungen sind englisch. README und `/docs` sind deutsch. Die Prioritätswerte sind deutsch (`Niedrig`, `Mittel`, `Hoch`).
- **Schemaänderungen:** `db/schema.ts` anpassen, dann `bun run db:generate` und `bun run db:migrate`. Feste Startwerte werden in der generierten Migration ergänzt (siehe 0002).

## Bekannte Probleme

- **Format der Validierungsfehler:** Zod-Fehler (400) kommen im Standardformat von `@hono/zod-openapi` (`{ success: false, error: <ZodError> }`) statt als `{ error: string }`. Außerdem ist 400 in Swagger nicht dokumentiert. Es gibt keinen `defaultHook`.
- **Sensible Daten im Fehler-Log:** `reportDatabaseError` schreibt den ganzen `DrizzleQueryError` ins Log, inklusive der Query-Parameter. Bei fehlgeschlagenen Inserts oder Updates landen so Passwort-Hashes und Seiteninhalte in der Konsole.
- **`projects.isReferencedProject`:** liegt noch lokal in `routes/projects.ts` statt in `db/errors.ts`. Die Funktion funktioniert, weil sie nur `code` prüft.
- Mehrfach vorhandene Hilfsfunktionen und Schemas (`errorSchema`, `reportDatabaseError`, Username-/Passwort-Schemas) in den einzelnen Routendateien.
- Die Prüfung auf Unterseiten und das Löschen einer Page laufen nicht in einer Transaktion.
