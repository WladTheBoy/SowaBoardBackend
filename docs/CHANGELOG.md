# Changelog

Chronologisches Protokoll aller Änderungen durch Claude. Neue Einträge kommen oben dazu.

## 2026-11-30 – Projektdokumentation angelegt

**Typ:** docs
**Zusammenfassung:** Ordner `/docs` angelegt und den aktuellen Stand des Backends erfasst: Architektur, Datenmodell, Zugriffsmodell, Konventionen und eine Übersicht aller Endpunkte. Code wurde nicht geändert.
**Geänderte Dateien:**
- `docs/PROJECT_STRUCTURE.md` – neu, Projektstruktur, Datenbank, Auth, Scripts, Umgebungsvariablen, Konventionen, bekannte Probleme
- `docs/API.md` – neu, Übersicht aller 29 Endpunkte mit Schemas, JWT-Pflicht und Statuscodes
- `docs/CHANGELOG.md` – neu, dieses Protokoll
  **Hinweise:** Offene Punkte stehen in `PROJECT_STRUCTURE.md` unter „Bekannte Probleme“: fehlende Berechtigungsprüfung bei `/users` und Username-Konflikt in `routes/users.ts` (als Nächstes geplant). Außerdem gibt es kein einheitliches Format für Zod-Validierungsfehler (400) und 400 ist nicht in Swagger dokumentiert (siehe `API.md`).
