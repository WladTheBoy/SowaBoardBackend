# SowaBoardBackend

## Voraussetzungen

- Bun
- Eine PostgreSQL-Datenbank

## Einrichtung

1. Abhängigkeiten installieren:

   ```bash
   bun install
   ```

2. `.env.example` nach `.env` kopieren und `DATABASE_URL` durch den PostgreSQL-Verbindungsstring deiner Datenbank ersetzen. Bei einem Cloud-Anbieter verwendest du dessen Verbindungsstring samt eventuell erforderlicher Parameter.

   Erzeuge außerdem ein starkes JWT-Geheimnis (mindestens 32 zufällige Bytes) und trage es als `JWT_SECRET` in `.env` ein:

   ```powershell
   bun -e "console.log(Bun.randomBytes(32).toString('base64url'))"
   ```

   Setze `CORS_ORIGIN` auf die exakte Frontend-Origin (Schema, Host und Port), zum Beispiel `http://localhost:5173` für Vite. Mehrere Origins können kommasepariert angegeben werden. Ohne Eintrag sind `localhost:5173` und `127.0.0.1:5173` erlaubt. Nach Änderungen an `.env` das Backend neu starten.

   `.env` ist in `.gitignore` eingetragen. Zugangsdaten und JWT-Geheimnis gehören nicht ins Repository. Das Backend startet nicht ohne gültiges `JWT_SECRET`.

3. Backend im Entwicklungsmodus starten (startet automatisch neu, wenn sich Dateien ändern):

   ```bash
   bun run dev
   ```

4. Verbindung prüfen: `http://localhost:3000/health/db` sollte bei erfolgreicher Verbindung Folgendes liefern:

   ```json
   {"status":"ok","database":"connected"}
   ```

5. API-Dokumentation öffnen: `http://localhost:3000/docs`. Die OpenAPI-Spezifikation wird unter `http://localhost:3000/openapi.yaml` als YAML-Datei zum Download angeboten.

Die Datenbankverbindung ist in `db.ts` eingerichtet und verwendet Drizzle ORM mit dem PostgreSQL-Treiber. Lege zuerst eine PostgreSQL-Datenbank an und trage deren Verbindungsstring in `.env` ein. Die User-Tabelle wird anschließend per Migration angelegt:

```bash
bun run db:migrate
```

Wenn du später das Schema in `db/schema.ts` änderst, erzeuge zuerst eine neue Migration:

```bash
bun run db:generate
```

Die User-Endpunkte sind in Swagger unter `/docs` beschrieben:

- `POST /users` — User anlegen (`username`, `email`, `password`, optional `role`), nur für Admins
- `GET /users` — User auflisten
- `GET /users/{id}` — User abrufen
- `PATCH /users/{id}` — Username, E-Mail, Passwort und/oder Rolle ändern (eigener Account oder Admin, Rolle nur durch Admins)
- `DELETE /users/{id}` — User löschen (eigener Account oder Admin)

Passwörter müssen mindestens 8 Zeichen lang sein und werden mit Bun gehasht in der Datenbank gespeichert. API-Antworten enthalten nie Passwort oder Hash. Usernamen müssen zwischen 3 und 50 Zeichen lang sein und eindeutig sein. Die E-Mail-Adresse ist bei Registrierung und `POST /users` Pflicht, wird getrimmt und kleingeschrieben gespeichert und muss unabhängig von Groß-/Kleinschreibung eindeutig sein. Sie ist nur für den eigenen Account und für Admins sichtbar, bei fremden Usern liefern `GET /users` und `GET /users/{id}` `email: null`. `DELETE /users/{id}` setzt `is_deleted` auf `true`, statt den Datensatz physisch zu entfernen. Gelöschte User werden in Listen und bei Einzelabrufen nicht mehr angezeigt; neue User starten mit `is_deleted = false`.

Alle User-, Projekt- und Ticket-CRUD-Endpunkte erfordern ein gültiges JWT. Gelöschte Accounts werden bei jeder JWT-Prüfung abgewiesen.

Die Projekt-Endpunkte sind in Swagger unter `/docs` beschrieben:

- `POST /projects` — Projekt anlegen (`name`, `color`)
- `GET /projects` und `GET /projects/{id}` — Projekte abrufen
- `PATCH /projects/{id}` — Projekt ändern
- `DELETE /projects/{id}` — Projekt löschen; solange Tickets oder Pages darauf verweisen, kommt `409 Conflict`

Projekt-IDs werden als UUID erzeugt und als String zurückgegeben. Farben sind auf `violet`, `orange` und `cyan` beschränkt. `tickets.projectId` ist ein Fremdschlüssel auf `projects.id`, daher muss ein Projekt existieren, bevor Tickets dafür erstellt werden können.

Die Ticket-Tabelle und ihre Status-/Prioritätswerte werden ebenfalls über Drizzle verwaltet. Ticket-Status und -Priorität werden als Referenzen auf Lookup-Tabellen gespeichert. `assignee` bleibt vorerst ein einfacher String, da es noch keine Zuordnungstabelle gibt.

Pages sind authentifizierte Projekt-Dokumente mit Markdown-/Textinhalt und optionaler Elternseite. Endpunkte:

- `POST /pages` — Seite in einem Projekt anlegen, in dem man Mitglied ist
- `GET /pages?projectId=<uuid>` — Seiten aller eigenen Projekte (Mitgliedschaft), optional nach Projekt filtern
- `GET /pages/{id}` — Seite abrufen
- `PATCH /pages/{id}` — Titel, Inhalt, Icon, Elternseite oder Sortierung ändern
- `DELETE /pages/{id}` — Seite löschen; Seiten mit Unterseiten müssen zuerst geleert werden

Seiten-IDs werden als UUID erzeugt. Eine Elternseite muss zum selben Projekt gehören; Zyklen in der Seitenhierarchie werden abgewiesen. Ersteller und letzter Bearbeiter werden aus dem JWT gesetzt. `created_at` und `updated_at` werden automatisch verwaltet.

Ticket-Endpunkte (ebenfalls in Swagger dokumentiert):

- `GET /ticket-statuses` und `GET /ticket-priorities` — verfügbare Werte laden
- `POST /tickets` — Ticket anlegen
- `GET /tickets` und `GET /tickets/{id}` — Tickets abrufen
- `PATCH /tickets/{id}` — Ticket ändern
- `DELETE /tickets/{id}` — Ticket vollständig löschen

Nach Schemaänderungen Migration erzeugen und anwenden:

```bash
bun run db:generate
bun run db:migrate
```

## Projekt- und Ticketzugriff

Ein Projekt kann mehrere Mitglieder haben, ein Nutzer kann in mehreren Projekten sein. Die Zuordnung steht in der Tabelle `project_members` mit der Rolle `owner` oder `member`. Wer ein Projekt anlegt, wird dessen `owner`. Pro Projekt gibt es höchstens einen Owner.

Alle Mitglieder dürfen das Projekt sehen und ändern und haben vollen Zugriff auf dessen Tickets und Pages. Löschen darf nur der Owner, andere Mitglieder bekommen `403`. Nichtmitglieder bekommen bei allen Projekt-, Ticket- und Page-Endpunkten `404`. Die Antworten der Projekt-Endpunkte enthalten im Feld `role` die Rolle des angemeldeten Nutzers.

Neue Mitglieder kommen über Einladungen dazu:

- `POST /projects/{id}/invitations` — der Owner lädt einen Freund per `userId` ein (nur angenommene Freunde)
- `GET /projects/{id}/invitations` — offene Einladungen eines Projekts (für Mitglieder)
- `DELETE /projects/{id}/invitations/{invitationId}` — der Owner zieht eine offene Einladung zurück
- `GET /project-invitations` — eigene offene Einladungen
- `POST /project-invitations/{id}/accept` — annehmen, danach ist man `member`
- `POST /project-invitations/{id}/decline` — ablehnen; der Owner kann danach erneut einladen

Mitglieder verwalten:

- `GET /projects/{id}/members` — Mitgliederliste, Owner zuerst
- `DELETE /projects/{id}/members/{userId}` — der Owner entfernt ein Mitglied, ein Mitglied verlässt mit der eigenen `userId` das Projekt. Der Owner kann das Projekt erst verlassen, wenn er die Owner-Rolle abgegeben hat.
- `POST /projects/{id}/transfer-ownership` — der Owner überträgt die Owner-Rolle per `userId` an ein Mitglied und wird selbst `member`

Projekte, die vor der Einführung der Eigentümer angelegt wurden, haben kein Mitglied und sind für niemanden sichtbar. Sie lassen sich direkt in der Datenbank einem Owner zuordnen:

```sql
INSERT INTO project_members (project_id, user_id, role)
VALUES ('<PROJECT_UUID>', '<USER_UUID>', 'owner');
```

## Authentifizierung

- `POST /auth/register` — Account mit `username`, `email` und `password` registrieren; liefert direkt ein JWT
- `POST /auth/login` — mit Username und Passwort anmelden; liefert ein JWT mit 1 Stunde Laufzeit
- `GET /auth/me` — authentifizierten Account abrufen

Für geschützte Aufrufe das Token als `Authorization: Bearer <token>` senden. `/`, `/health/db`, `/docs`, `/openapi.yaml`, Registrierung und Login bleiben öffentlich.

Der Login läuft über den Username, nicht über die E-Mail. Accounts, die vor Einführung der E-Mail angelegt wurden, haben `email: null`, bis sie selbst oder ein Admin per `PATCH /users/{id}` eine E-Mail setzen.

## Rollen und erster Admin

Jeder User hat die Rolle `admin` oder `user`. Über `/auth/register` registrierte Accounts sind immer `user`. Admins dürfen über `POST /users` Accounts anlegen, fremde Accounts ändern und löschen und Rollen vergeben. Normale User können nur ihren eigenen Account ändern und löschen. Ein Admin kann seine eigene Rolle nicht ändern und seinen eigenen Account nicht löschen. Das geht nur durch einen anderen Admin, so bleibt immer mindestens ein Admin übrig. Die Rolle betrifft nur die User-Verwaltung. Projekte, Tickets und Pages sehen auch Admins nur, wenn sie Mitglied des Projekts sind.

Nach der Migration gibt es noch keinen Admin. Den ersten Admin direkt in der Datenbank festlegen:

```sql
UPDATE users
SET role = 'admin'
WHERE username = '<USERNAME>';
```

Die Rolle wird bei jeder Anfrage aus der Datenbank gelesen. Die Änderung wirkt deshalb sofort, ohne neues Login.

## Typprüfung

```bash
bun run typecheck
```
