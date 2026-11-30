# API-Übersicht

_Zuletzt aktualisiert: 2026-11-30 – Globale Admin-Rolle_

Kurzüberblick über alle Endpunkte. Die verbindliche Detaildokumentation ist Swagger unter `GET /docs`, die Spezifikation liegt unter `GET /openapi.yaml`. Schema-Namen beziehen sich auf die Zod-Konstanten in der jeweiligen Routendatei.

**Allgemein:**
- Geschützte Endpunkte (JWT: ja) erwarten `Authorization: Bearer <token>`. Ohne gültiges Token kommt 401, wenn die Auth-Abfrage an der DB scheitert, kommt 503.
- Fehlerantworten der Handler haben die Form `{ "error": string }` (`errorSchema`).
- Ungültige Eingaben werden von Zod mit 400 abgewiesen. Das gilt für alle Endpunkte mit Body, Pfad- oder Query-Parametern. Dafür gibt es keinen eigenen `defaultHook`, die Antwort hat deshalb das Standardformat von `@hono/zod-openapi` (`{ success: false, error: <ZodError> }`) und nicht `errorSchema`. In Swagger ist 400 nicht dokumentiert.
- Alle IDs sind UUIDs.
- Eine Datenbankfehler-Antwort (500) ist bei allen DB-Endpunkten möglich und wird unten nicht extra aufgeführt.

## Health (`index.ts`)

| Methode | Pfad            | Zweck                               | Response                          | JWT  | Statuscodes |
| ------- | --------------- | ----------------------------------- | --------------------------------- | ---- | ----------- |
| GET     | `/`             | Backend läuft                       | Text                              | nein | 200         |
| GET     | `/health/db`    | Datenbankverbindung prüfen          | `{ status, database }`            | nein | 200, 503    |
| GET     | `/openapi.yaml` | OpenAPI-3.1-Spezifikation als YAML  | YAML-Datei                        | nein | 200         |
| GET     | `/docs`         | Swagger-UI                          | HTML                              | nein | 200         |

## Auth (`routes/auth.ts`)

| Methode | Pfad             | Zweck                                  | Request                                  | Response             | JWT  | Statuscodes   |
| ------- | ---------------- | -------------------------------------- | ---------------------------------------- | -------------------- | ---- | ------------- |
| POST    | `/auth/register` | Account anlegen, Token direkt erhalten | `{ username, password }` (`usernameSchema`, `passwordSchema`) | `authResponseSchema` | nein | 201, 409      |
| POST    | `/auth/login`    | Anmelden                               | `{ username, password }`                 | `authResponseSchema` | nein | 200, 401      |
| GET     | `/auth/me`       | Eigenen Account abrufen                | –                                        | `userSchema` (`id`, `username`, `role`) | ja   | 200, 401, 503 |

`authResponseSchema`: `{ accessToken, tokenType: "Bearer", expiresIn, user: { id, username, role } }`. Das Token ist 3600 Sekunden gültig. `role` ist `admin` oder `user`, die Registrierung legt immer `user` an.

## Users (`routes/users.ts`)

User-Verwaltung mit globaler Rolle (`admin` / `user`). Gelöschte User (`isDeleted = true`) erscheinen nirgends mehr.

| Methode | Pfad          | Zweck                                | Wer darf                  | Request                                              | Response       | Statuscodes        |
| ------- | ------------- | ------------------------------------ | ------------------------- | ---------------------------------------------------- | -------------- | ------------------ |
| POST    | `/users`      | User anlegen                         | nur Admin                 | `{ username, password, role? }`, `role` Standard `user` | `userSchema` | 201, 403, 409      |
| GET     | `/users`      | Aktive User auflisten                | alle angemeldeten         | –                                                    | `userSchema[]` | 200                |
| GET     | `/users/{id}` | User abrufen                         | alle angemeldeten         | `userIdParams`                                       | `userSchema`   | 200, 404           |
| PATCH   | `/users/{id}` | Username, Passwort und/oder Rolle ändern | eigener Account oder Admin, `role` nur Admin | `{ username?, password?, role? }`, mindestens ein Feld | `userSchema` | 200, 403, 404, 409 |
| DELETE  | `/users/{id}` | Account soft-löschen (`is_deleted`)  | eigener Account oder Admin | `userIdParams`                                      | –              | 204, 403, 404, 409 |

`userSchema` (Users): `{ id, username, role, isDeleted }`. Alle Endpunkte erfordern ein JWT.

- **403 `Forbidden`:**
  - Ein normaler User ruft `POST /users` auf.
  - Ein normaler User ändert oder löscht einen fremden Account.
  - Ein normaler User sendet das Feld `role`, egal mit welchem Wert.
- **409:**
  - Der Username ist vergeben. Das gilt auch für `POST /auth/register`.
  - Ein Admin ändert seine eigene Rolle (`Admins cannot change their own role`). Sendet er seine bisherige Rolle, ist das erlaubt.
  - Ein Admin löscht seinen eigenen Account (`Admins cannot delete their own account`).
- Nach dem Löschen eines Accounts ist dessen Token ungültig (401).
- Rollenänderungen wirken sofort, ohne neues Login.

## Projects (`routes/projects.ts`)

Es werden nur Projekte des angemeldeten Users sichtbar und bearbeitbar. Fremde Projekte ergeben 404.

| Methode | Pfad             | Zweck                       | Request                                   | Response          | JWT | Statuscodes   |
| ------- | ---------------- | --------------------------- | ----------------------------------------- | ----------------- | --- | ------------- |
| POST    | `/projects`      | Projekt anlegen             | `projectInputSchema` (`name`, `color`)    | `projectSchema`   | ja  | 201           |
| GET     | `/projects`      | Eigene Projekte auflisten   | –                                         | `projectSchema[]` | ja  | 200           |
| GET     | `/projects/{id}` | Projekt abrufen             | `projectIdParams`                         | `projectSchema`   | ja  | 200, 404      |
| PATCH   | `/projects/{id}` | Projekt ändern              | `projectInputSchema.partial()`            | `projectSchema`   | ja  | 200, 404      |
| DELETE  | `/projects/{id}` | Projekt löschen             | `projectIdParams`                         | –                 | ja  | 204, 404, 409 |

`projectSchema`: `{ id, name, color }`, `color` ist eines von `violet`, `orange`, `cyan`. 409 kommt, solange noch Tickets oder Pages auf das Projekt verweisen.

## Tickets (`routes/tickets.ts`)

Tickets erben die Rechte ihres Projekts.

| Methode | Pfad                 | Zweck                          | Request                                | Response                | JWT | Statuscodes |
| ------- | -------------------- | ------------------------------ | -------------------------------------- | ----------------------- | --- | ----------- |
| GET     | `/ticket-statuses`   | Erlaubte Status-Werte          | –                                      | `ticketStatusSchema[]`  | ja  | 200         |
| GET     | `/ticket-priorities` | Erlaubte Prioritäts-Werte      | –                                      | `ticketPrioritySchema[]`| ja  | 200         |
| POST    | `/tickets`           | Ticket anlegen                 | `ticketInputSchema`                    | `ticketSchema`          | ja  | 201, 404    |
| GET     | `/tickets`           | Tickets eigener Projekte       | –                                      | `ticketSchema[]`        | ja  | 200         |
| GET     | `/tickets/{id}`      | Ticket abrufen                 | `ticketIdParams`                       | `ticketSchema`          | ja  | 200, 404    |
| PATCH   | `/tickets/{id}`      | Ticket ändern                  | `ticketInputSchema.partial()`          | `ticketSchema`          | ja  | 200, 404    |
| DELETE  | `/tickets/{id}`      | Ticket hart löschen            | `ticketIdParams`                       | –                       | ja  | 204, 404    |

`ticketInputSchema`: `{ projectId, title, description, priority, assignee, status, label }`. Status ist einer von `todo`, `in-progress`, `done`, Priorität einer von `Niedrig`, `Mittel`, `Hoch`. `assignee` ist freier Text. Bei POST und PATCH mit einem `projectId`, das nicht dem User gehört, kommt 404.

## Pages (`routes/pages.ts`)

Seiten sind Projektdokumente mit optionaler Elternseite. Sie erben die Rechte ihres Projekts.

| Methode | Pfad                       | Zweck                                 | Request                                  | Response       | JWT | Statuscodes        |
| ------- | -------------------------- | ------------------------------------- | ---------------------------------------- | -------------- | --- | ------------------ |
| POST    | `/pages`                   | Seite anlegen                         | `pageCreateSchema`                       | `pageSchema`   | ja  | 201, 404           |
| GET     | `/pages?projectId=<uuid>`  | Eigene Seiten, optional nach Projekt  | `listPagesQuery`                         | `pageSchema[]` | ja  | 200                |
| GET     | `/pages/{id}`              | Seite abrufen                         | `pageIdParams`                           | `pageSchema`   | ja  | 200, 404           |
| PATCH   | `/pages/{id}`              | Titel, Inhalt, Icon, Eltern, Reihenfolge ändern | `pageUpdateSchema`             | `pageSchema`   | ja  | 200, 400, 404      |
| DELETE  | `/pages/{id}`              | Seite hart löschen                    | `pageIdParams`                           | –              | ja  | 204, 404, 409      |

- `pageCreateSchema`: `{ projectId, title?, content?, icon?, parentId?, order = 0 }`.
- `pageSchema`: zusätzlich `id`, `createdById`, `updatedById`, `createdAt`, `updatedAt` (ISO-Datum).
- Die Elternseite muss im selben Projekt liegen, sonst 404. Ein Zyklus in der Hierarchie ergibt 400. Seiten mit Unterseiten ergeben beim Löschen 409.
- Sortiert wird nach `order`, dann nach `createdAt`. Ersteller und Bearbeiter werden aus dem JWT gesetzt.
