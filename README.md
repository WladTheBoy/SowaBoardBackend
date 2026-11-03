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

   `.env` ist in `.gitignore` eingetragen. Zugangsdaten gehören nicht ins Repository.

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

- `POST /users` — User anlegen (`username`, `password`)
- `GET /users` — User auflisten
- `GET /users/{id}` — User abrufen
- `PATCH /users/{id}` — Username und/oder Passwort ändern
- `DELETE /users/{id}` — User löschen

Passwörter müssen mindestens 8 Zeichen lang sein und werden mit Bun gehasht in der Datenbank gespeichert. API-Antworten enthalten nie Passwort oder Hash. Usernamen müssen zwischen 3 und 50 Zeichen lang sein und eindeutig sein. `DELETE /users/{id}` setzt `is_deleted` auf `true`, statt den Datensatz physisch zu entfernen. Gelöschte User werden in Listen und bei Einzelabrufen nicht mehr angezeigt; neue User starten mit `is_deleted = false`.

**Wichtig:** Diese CRUD-Endpunkte haben noch keine Authentifizierung. Sie sind für lokale Entwicklung gedacht und sollten nicht öffentlich bereitgestellt werden, bevor Zugriffsschutz eingerichtet ist.

## Typprüfung

```bash
bun run typecheck
```
