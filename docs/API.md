# API-Übersicht

_Zuletzt aktualisiert: 2026-12-02 – Theme- und Akzentfarbe pro User_

Kurzüberblick über alle Endpunkte. Die verbindliche Detaildokumentation ist Swagger unter `GET /docs`, die Spezifikation liegt unter `GET /openapi.yaml`. Schema-Namen beziehen sich auf die Zod-Konstanten in der jeweiligen Routendatei.

**Allgemein:**
- Geschützte Endpunkte (JWT: ja) erwarten `Authorization: Bearer <token>`. Ohne gültiges Token kommt 401, wenn die Auth-Abfrage an der DB scheitert, kommt 503.
- Alle Fehlerantworten sind JSON und enthalten `error` als String (`errorSchema`).
- **400 bei ungültigen Eingaben:** Das gilt für Body, Pfad- und Query-Parameter. Die Antwort hat dann das Format `validationErrorSchema`:
  ```json
  {
    "error": "Invalid request",
    "details": [{ "path": "password", "message": "Too small: expected string to have >=8 characters" }]
  }
  ```
  `path` ist mit Punkten verbunden und leer, wenn sich der Fehler auf das ganze Objekt bezieht, etwa bei einem leeren PATCH-Body. In Swagger ist das bei allen Endpunkten mit Eingaben dokumentiert. Die Spalte „Statuscodes“ in den Tabellen unten nennt 400 nur, wenn es zusätzlich einen fachlichen 400-Fall gibt.
- **Kaputtes JSON im Body:** `400 { "error": "Malformed JSON in request body" }`.
- **Unbekannter Pfad:** `404 { "error": "Not found" }`.
- **500:** Ein Datenbankfehler im Handler liefert 500 mit einer endpunktspezifischen Meldung, das ist bei allen DB-Endpunkten möglich. Unerwartete Fehler außerhalb der Handler liefern `500 { "error": "Internal server error" }`. Beides wird unten nicht extra aufgeführt.
- Die Auth-Middleware läuft vor der Validierung. Ohne gültiges Token kommt deshalb 401, auch wenn der Body ungültig ist.
- Alle IDs sind UUIDs.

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
| POST    | `/auth/register` | Account anlegen, Token direkt erhalten | `{ username, email, password }` (`usernameSchema`, `emailSchema`, `passwordSchema`) | `authResponseSchema` | nein | 201, 409      |
| POST    | `/auth/login`    | Anmelden                               | `{ username, password }`                 | `authResponseSchema` | nein | 200, 401      |
| GET     | `/auth/me`       | Eigenen Account abrufen                | –                                        | `userSchema` (`id`, `username`, `email`, `role`, `themeColor`, `accentColor`) | ja   | 200, 401, 503 |

`authResponseSchema`: `{ accessToken, tokenType: "Bearer", expiresIn, user: { id, username, email, role, themeColor, accentColor } }`. Das Token ist 3600 Sekunden gültig. `role` ist `admin` oder `user`, die Registrierung legt immer `user` an.

- **E-Mail:** Pflichtfeld bei der Registrierung. Sie wird getrimmt und kleingeschrieben gespeichert, max. 254 Zeichen. Eine ungültige Adresse ergibt 400. Ist die Adresse vergeben, kommt `409 Email already exists`, auch bei anderer Groß-/Kleinschreibung.
- `email` ist `null` bei Accounts, die vor der Einführung der E-Mail angelegt wurden.
- Der Login läuft weiter nur über den Username.

## Users (`routes/users.ts`)

User-Verwaltung mit globaler Rolle (`admin` / `user`). Gelöschte User (`isDeleted = true`) erscheinen nirgends mehr.

| Methode | Pfad          | Zweck                                | Wer darf                  | Request                                              | Response       | Statuscodes        |
| ------- | ------------- | ------------------------------------ | ------------------------- | ---------------------------------------------------- | -------------- | ------------------ |
| POST    | `/users`      | User anlegen                         | nur Admin                 | `{ username, email, password, role? }`, `role` Standard `user` | `userSchema` | 201, 403, 409      |
| GET     | `/users`      | Aktive User auflisten                | alle angemeldeten         | –                                                    | `userSchema[]` | 200                |
| GET     | `/users/{id}` | User abrufen                         | alle angemeldeten         | `userIdParams`                                       | `userSchema`   | 200, 404           |
| PATCH   | `/users/{id}` | Username, E-Mail, Passwort, Rolle und/oder Farben ändern | eigener Account oder Admin, `role` nur Admin | `{ username?, email?, password?, role?, themeColor?, accentColor? }`, mindestens ein Feld | `userSchema` | 200, 403, 404, 409 |
| DELETE  | `/users/{id}` | Account soft-löschen (`is_deleted`)  | eigener Account oder Admin | `userIdParams`                                      | –              | 204, 403, 404, 409 |

`userSchema` (Users): `{ id, username, email, role, isDeleted, themeColor, accentColor }`. Alle Endpunkte erfordern ein JWT.

- **Farben:** `themeColor` ist die Hintergrundfarbe, `accentColor` die Akzentfarbe. Beide sind Hex-Strings im Format `#rrggbb` (`hexColorSchema`). Eingaben werden getrimmt und in Kleinbuchstaben gespeichert, andere Formate (Kurzform `#fff`, ohne `#`, mit Alpha, Farbnamen) ergeben 400. Standard für neue und bestehende User: `themeColor` `#f7f6f1`, `accentColor` `#213b59`. `POST /users` und `POST /auth/register` nehmen keine Farben entgegen, geändert wird per `PATCH`. Die Farben sind für alle angemeldeten User sichtbar, auch bei fremden Usern.

- **Sichtbarkeit der E-Mail:** Die E-Mail steht nur beim eigenen Account oder wenn ein Admin anfragt in der Antwort. Bei fremden Usern ist `email` in `GET /users` und `GET /users/{id}` immer `null`.

- **403 `Forbidden`:**
  - Ein normaler User ruft `POST /users` auf.
  - Ein normaler User ändert oder löscht einen fremden Account.
  - Ein normaler User sendet das Feld `role`, egal mit welchem Wert.
- **409:**
  - Der Username ist vergeben (`Username already exists`) oder die E-Mail ist vergeben (`Email already exists`). Das gilt auch für `POST /auth/register`.
  - Ein Admin ändert seine eigene Rolle (`Admins cannot change their own role`). Sendet er seine bisherige Rolle, ist das erlaubt.
  - Ein Admin löscht seinen eigenen Account (`Admins cannot delete their own account`).
- Nach dem Löschen eines Accounts ist dessen Token ungültig (401).
- Rollenänderungen wirken sofort, ohne neues Login.

## Projects (`routes/projects.ts`)

Zugriff haben alle Mitglieder des Projekts (`project_members`). Nichtmitglieder bekommen 404. Wer ein Projekt anlegt, wird `owner`.

| Methode | Pfad             | Zweck                       | Request                                   | Response          | JWT | Statuscodes        |
| ------- | ---------------- | --------------------------- | ----------------------------------------- | ----------------- | --- | ------------------ |
| POST    | `/projects`      | Projekt anlegen             | `projectInputSchema` (`name`, `color`)    | `projectSchema`   | ja  | 201                |
| GET     | `/projects`      | Projekte mit Mitgliedschaft | –                                         | `projectSchema[]` | ja  | 200                |
| GET     | `/projects/{id}` | Projekt abrufen             | `projectIdParams`                         | `projectSchema`   | ja  | 200, 404           |
| PATCH   | `/projects/{id}` | Projekt ändern (Mitglieder) | `projectInputSchema.partial()`            | `projectSchema`   | ja  | 200, 404           |
| DELETE  | `/projects/{id}` | Projekt löschen (nur Owner) | `projectIdParams`                         | –                 | ja  | 204, 403, 404, 409 |

- `projectSchema`: `{ id, name, color, role }`. `color` ist eines von `violet`, `orange`, `cyan`. `role` ist die Rolle des angemeldeten Users im Projekt, `owner` oder `member`.
- DELETE durch ein Mitglied ohne Owner-Rolle ergibt `403 { "error": "Only the project owner can delete the project" }`.
- 409 kommt, solange noch Tickets oder Pages auf das Projekt verweisen. Die Mitgliedschaften bleiben dann erhalten.
- Mitglieder kommen über Einladungen dazu, siehe „Project Invitations“ und „Project Members“.

## Project Members (`routes/projectMembers.ts`)

| Methode | Pfad                              | Zweck                                   | Request        | Response                 | JWT | Statuscodes             |
| ------- | --------------------------------- | --------------------------------------- | -------------- | ------------------------ | --- | ----------------------- |
| GET     | `/projects/{id}/members`          | Mitglieder auflisten (für Mitglieder)   | `projectIdParams` | `projectMemberSchema[]` | ja  | 200, 404                |
| DELETE  | `/projects/{id}/members/{userId}` | Mitglied entfernen oder Projekt verlassen | `memberParams` | –                      | ja  | 204, 403, 404, 409      |
| POST    | `/projects/{id}/transfer-ownership` | Owner-Rolle an ein Mitglied übertragen (nur Owner) | `transferOwnershipBody` (`userId`) | `projectSchema` | ja | 200, 400, 403, 404 |

- `projectMemberSchema`: `{ userId, username, role, joinedAt }`. Sortiert: Owner zuerst, dann nach `joinedAt`. Gelöschte User erscheinen nicht.
- DELETE: Der Owner darf jedes Mitglied entfernen. Ein Mitglied darf nur sich selbst entfernen, sonst `403 { "error": "Only the project owner can remove other members" }`. Der Owner kann sich nicht selbst entfernen: `409 { "error": "The project owner cannot leave the project" }`. Unbekanntes Mitglied: `404 { "error": "Member not found" }`. Wer als Owner gehen will, überträgt vorher die Owner-Rolle.
- POST `transfer-ownership`: Der bisherige Owner wird `member`, das Ziel `owner`. Die Antwort ist das Projekt mit der neuen Rolle des Aufrufers (`role: "member"`). Fehlerfälle:
  - Nichtmitglied: 404 `Project not found`
  - Mitglied ohne Owner-Rolle: 403 `Only the project owner can transfer ownership`
  - An sich selbst: 400 `You already own this project`
  - Ziel ist kein Mitglied: 404 `Member not found`. Nur Mitglieder können Owner werden.

## Project Invitations (`routes/projectInvitations.ts`)

| Methode | Pfad                                         | Zweck                                | Request                    | Response                    | JWT | Statuscodes             |
| ------- | -------------------------------------------- | ------------------------------------ | -------------------------- | --------------------------- | --- | ----------------------- |
| POST    | `/projects/{id}/invitations`                 | Freund einladen (nur Owner)          | `createInvitationBody` (`userId`) | `projectInvitationSchema` | ja | 201, 400, 403, 404, 409 |
| GET     | `/projects/{id}/invitations`                 | Offene Einladungen des Projekts      | `projectIdParams`          | `projectInvitationSchema[]` | ja  | 200, 404                |
| DELETE  | `/projects/{id}/invitations/{invitationId}`  | Offene Einladung zurückziehen (nur Owner) | `projectInvitationParams` | –                      | ja  | 204, 403, 404           |
| GET     | `/project-invitations`                       | Eigene offene Einladungen            | –                          | `projectInvitationSchema[]` | ja  | 200                     |
| POST    | `/project-invitations/{id}/accept`           | Einladung annehmen                   | `invitationIdParams`       | `projectSchema`             | ja  | 200, 404                |
| POST    | `/project-invitations/{id}/decline`          | Einladung ablehnen                   | `invitationIdParams`       | –                           | ja  | 204, 404                |

- `projectInvitationSchema`: `{ id, project: { id, name, color }, inviter: { id, username }, invitee: { id, username }, status, createdAt }`. `status` ist `pending`, `accepted` oder `declined`. Listen enthalten nur `pending`, älteste zuerst.
- Die Accept-Antwort ist `projectSchema` aus `routes/projects.ts`, `{ id, name, color, role }` mit `role: "member"`.
- POST `/projects/{id}/invitations`, Fehlerfälle:
  - Nichtmitglied: 404 `Project not found`
  - Mitglied ohne Owner-Rolle: 403 `Only the project owner can invite members`
  - Sich selbst: 400 `You cannot invite yourself`
  - Kein angenommener Freund oder gelöscht: 403 `Only friends can be invited`
  - Schon Mitglied: 409 `User is already a member`
  - Schon offen eingeladen: 409 `User has already been invited`
- Annehmen und Ablehnen gehen nur für den Eingeladenen und nur bei offenen Einladungen, sonst 404 `Invitation not found`. Nach einer Ablehnung kann der Owner erneut einladen.

## Tickets (`routes/tickets.ts`)

Tickets erben die Rechte ihres Projekts: Jedes Mitglied darf sie lesen, anlegen, ändern und löschen.

| Methode | Pfad                 | Zweck                          | Request                                | Response                | JWT | Statuscodes |
| ------- | -------------------- | ------------------------------ | -------------------------------------- | ----------------------- | --- | ----------- |
| GET     | `/ticket-statuses`   | Erlaubte Status-Werte          | –                                      | `ticketStatusSchema[]`  | ja  | 200         |
| GET     | `/ticket-priorities` | Erlaubte Prioritäts-Werte      | –                                      | `ticketPrioritySchema[]`| ja  | 200         |
| POST    | `/tickets`           | Ticket anlegen                 | `ticketInputSchema`                    | `ticketSchema`          | ja  | 201, 404    |
| GET     | `/tickets`           | Tickets aller Projekte mit Mitgliedschaft | –                                      | `ticketSchema[]`        | ja  | 200         |
| GET     | `/tickets/{id}`      | Ticket abrufen                 | `ticketIdParams`                       | `ticketSchema`          | ja  | 200, 404    |
| PATCH   | `/tickets/{id}`      | Ticket ändern                  | `ticketInputSchema.partial()`          | `ticketSchema`          | ja  | 200, 404    |
| DELETE  | `/tickets/{id}`      | Ticket hart löschen            | `ticketIdParams`                       | –                       | ja  | 204, 404    |

`ticketInputSchema`: `{ projectId, title, description, priority, assignee, status, label }`. Status ist einer von `todo`, `in-progress`, `done`, Priorität einer von `Niedrig`, `Mittel`, `Hoch`. `assignee` ist freier Text. Bei POST und PATCH mit einem `projectId`, in dem der User kein Mitglied ist, kommt 404.

## Pages (`routes/pages.ts`)

Seiten sind Projektdokumente mit optionaler Elternseite. Sie erben die Rechte ihres Projekts.

| Methode | Pfad                       | Zweck                                 | Request                                  | Response       | JWT | Statuscodes        |
| ------- | -------------------------- | ------------------------------------- | ---------------------------------------- | -------------- | --- | ------------------ |
| POST    | `/pages`                   | Seite anlegen                         | `pageCreateSchema`                       | `pageSchema`   | ja  | 201, 404           |
| GET     | `/pages?projectId=<uuid>`  | Seiten aller Projekte mit Mitgliedschaft, optional nach Projekt | `listPagesQuery`                         | `pageSchema[]` | ja  | 200                |
| GET     | `/pages/{id}`              | Seite abrufen                         | `pageIdParams`                           | `pageSchema`   | ja  | 200, 404           |
| PATCH   | `/pages/{id}`              | Titel, Inhalt, Icon, Eltern, Reihenfolge ändern | `pageUpdateSchema`             | `pageSchema`   | ja  | 200, 400, 404      |
| DELETE  | `/pages/{id}`              | Seite hart löschen                    | `pageIdParams`                           | –              | ja  | 204, 404, 409      |

- `pageCreateSchema`: `{ projectId, title?, content?, icon?, parentId?, order = 0 }`.
- `pageSchema`: zusätzlich `id`, `createdById`, `updatedById`, `createdAt`, `updatedAt` (ISO-Datum).
- Die Elternseite muss im selben Projekt liegen, sonst 404. Ein Zyklus in der Hierarchie ergibt `400 { "error": "Parent page would create a cycle" }`, ohne `details`. 400 hat bei `PATCH /pages/{id}` also zwei Formen. Seiten mit Unterseiten ergeben beim Löschen 409.
- Sortiert wird nach `order`, dann nach `createdAt`. Ersteller und Bearbeiter werden aus dem JWT gesetzt.

## Friends (`routes/friends.ts`)

Freundschaften wie bei Discord: Anfrage per exaktem Benutzernamen, der andere nimmt an. Es gibt keinen Endpunkt, der Benutzer per Teilstring sucht. Alle Endpunkte erfordern ein JWT.

| Methode | Pfad                              | Zweck                                             | Request                                  | Response                  | Statuscodes             |
| ------- | --------------------------------- | ------------------------------------------------- | ---------------------------------------- | ------------------------- | ----------------------- |
| POST    | `/friends/requests`               | Anfrage senden                                    | `sendFriendRequestBody` (`{ username }`) | `sentFriendRequestSchema` | 200, 201, 400, 404, 409 |
| GET     | `/friends/requests`               | Offene Anfragen, eingehend und ausgehend          | –                                        | `friendRequestListSchema` | 200                     |
| POST    | `/friends/requests/{id}/accept`   | Anfrage annehmen (nur Empfänger)                  | `requestIdParams`                        | `friendSchema`            | 200, 403, 404, 409      |
| POST    | `/friends/requests/{id}/decline`  | Ablehnen (Empfänger) oder zurückziehen (Absender) | `requestIdParams`                        | –                         | 204, 404, 409           |
| GET     | `/friends`                        | Freunde, nach Benutzername sortiert               | –                                        | `friendSchema[]`          | 200                     |
| DELETE  | `/friends/{userId}`               | Freundschaft entfernen                            | `friendUserIdParams`                     | –                         | 204, 404                |

- `friendRequestSchema`: `{ id, user: { id, username }, createdAt }`. `user` ist immer das Gegenüber.
- `sentFriendRequestSchema`: zusätzlich `status`, `pending` oder `accepted`.
- `friendRequestListSchema`: `{ incoming: friendRequestSchema[], outgoing: friendRequestSchema[] }`, nur offene Anfragen, neueste zuerst.
- `friendSchema`: `{ id, username, since }`. `id` ist die User-ID des Freundes, `since` der Zeitpunkt der Annahme.
- **`POST /friends/requests`:**
  - 201: neue Anfrage. Das gilt auch, wenn eine frühere Anfrage abgelehnt wurde.
  - 200: Der andere hatte bereits eine offene Anfrage an mich gestellt. Sie wird direkt angenommen, `status: "accepted"`.
  - 400: Anfrage an sich selbst (`{ error }` ohne `details`).
  - 404: Benutzername unbekannt, Benutzer gelöscht oder blockiert.
  - 409: `Friend request already sent` oder `Already friends`.
- **Annehmen:** Der Absender bekommt 403, Unbeteiligte bekommen 404. Ist die Anfrage nicht mehr offen, kommt 409.
- **Ablehnen:** Unbeteiligte bekommen 404, eine nicht mehr offene Anfrage ergibt 409.
- **`DELETE /friends/{userId}`:** entfernt nur angenommene Freundschaften. Bestehende Chats bleiben lesbar, Senden ergibt danach 403.

## Conversations (`routes/conversations.ts`)

1:1-Chats zwischen Freunden. Jeder Endpunkt prüft die Mitgliedschaft. Nichtmitglieder bekommen 404, nicht 403. Alle Endpunkte erfordern ein JWT.

| Methode | Pfad                           | Zweck                              | Request                                                     | Response               | Statuscodes             |
| ------- | ------------------------------ | ---------------------------------- | ----------------------------------------------------------- | ---------------------- | ----------------------- |
| POST    | `/conversations`               | Direktchat mit einem Freund öffnen | `createConversationBody` (`{ userId }`)                     | `conversationSchema`   | 200, 201, 400, 403      |
| GET     | `/conversations`               | Eigene Chats                       | –                                                           | `conversationSchema[]` | 200                     |
| GET     | `/conversations/{id}/messages` | Nachrichten, neueste zuerst        | `listMessagesQuery` (`before?`, `limit` 1–100, Standard 50) | `messagePageSchema`    | 200, 404                |
| POST    | `/conversations/{id}/messages` | Nachricht senden                   | `sendMessageBody` (`{ body, clientMessageId }`)             | `messageSchema`        | 200, 201, 403, 404, 409 |
| POST    | `/conversations/{id}/read`     | Als gelesen markieren              | `conversationIdParams`                                      | –                      | 204, 404                |

- `messageSchema`: `{ id, conversationId, senderId, body, clientMessageId, createdAt }`.
- `conversationSchema`: `{ id, type: "direct", partner: { id, username }, lastMessage: messageSchema | null, unreadCount }`.
- `messagePageSchema`: `{ items: messageSchema[], nextCursor: string | null }`.
- **`POST /conversations`:**
  - 201: Chat neu angelegt. 200: bestehender Chat. Pro Paar gibt es nur einen Direktchat, auch bei gleichzeitigen Requests.
  - 400: Chat mit sich selbst.
  - 403: keine angenommene Freundschaft. Das gilt auch für unbekannte User-IDs.
- **`GET /conversations`:** sortiert nach der letzten Nachricht, Chats ohne Nachricht am Ende. `unreadCount` zählt Nachrichten anderer Mitglieder nach dem eigenen `/read`-Zeitpunkt.
- **Pagination:** `nextCursor` als `before` übergeben, um ältere Nachrichten zu laden. `null` heißt, es gibt keine älteren. Der Cursor ist opak und darf nicht zerlegt werden. Ein ungültiger Cursor ergibt 400.
- **Senden:**
  - `body` wird getrimmt, erlaubt sind 1 bis 4000 Zeichen. Leere Nachrichten ergeben 400.
  - `clientMessageId` erzeugt der Client als UUID. Ein erneutes Senden mit derselben ID liefert die gespeicherte Nachricht mit 200, statt sie doppelt anzulegen. Wurde die ID schon in einem anderen Chat verwendet, kommt 409.
  - 403: Die Freundschaft mit dem Partner besteht nicht mehr.

## OpenAPI-Spec ins Frontend übernehmen

1. Backend starten: `bun run dev`.
2. Spec herunterladen: `http://localhost:3000/openapi.yaml` im Browser öffnen oder `curl -o openapi.yaml http://localhost:3000/openapi.yaml`.
3. Datei im Frontend unter `openapi/openapi.yaml` ablegen und dort `bun run api:generate` ausführen.
