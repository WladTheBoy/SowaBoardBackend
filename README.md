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

3. Backend starten:

   ```bash
   bun run index.ts
   ```

4. Verbindung prüfen: `http://localhost:3000/health/db` sollte bei erfolgreicher Verbindung Folgendes liefern:

   ```json
   {"status":"ok","database":"connected"}
   ```

Die Datenbankverbindung ist in `db.ts` eingerichtet und verwendet Drizzle ORM mit dem PostgreSQL-Treiber. Tabellen und Migrationen können ergänzt werden, sobald das Datenbankschema feststeht.

## Typprüfung

```bash
bun run typecheck
```
