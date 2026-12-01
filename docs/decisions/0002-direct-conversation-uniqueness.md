# 0002 – Eindeutige Direktchats über einen Unique-Index

_Datum: 2026-12-01_

Hinweis: Die Nummer 0001 ist im Frontend-Repository vergeben (`../SowaBoard/docs/decisions/0001-icons-lucide-react.md`). Dieses Repository führt die Nummerierung fort.

## Kontext

Pro Benutzerpaar darf es nur einen Direktchat geben. `POST /conversations` gibt einen bestehenden Chat zurück oder legt ihn an. Zwei gleichzeitige Requests (zum Beispiel beide Freunde öffnen den Chat im selben Moment) dürfen nicht zu zwei Chats führen.

Mitglieder stehen in `conversation_members`. Dort lässt sich die Regel „nur ein Direktchat pro Paar“ nicht als Constraint ausdrücken, weil sie zwei Zeilen betrifft.

## Entscheidung

`conversations` bekommt die Spalten `direct_user_low_id` und `direct_user_high_id`, das sortierte Benutzerpaar.

- Ein Unique-Index `conversations_direct_pair_unique` liegt auf beiden Spalten.
- Der Check `conversations_direct_pair_check` erzwingt bei `type = 'direct'` beide Werte und `low < high`.
- Angelegt wird mit `INSERT ... ON CONFLICT (direct_user_low_id, direct_user_high_id) DO NOTHING RETURNING id`. Bei leerem Ergebnis wird der bestehende Chat gelesen. Chat und Mitglieder entstehen in einer Transaktion.

Postgres wartet bei `ON CONFLICT` auf die konkurrierende Transaktion. Der zweite Request findet danach den Chat des ersten, ohne Fehler und ohne Retry. Ein Test in `tests/conversations.test.ts` prüft das mit drei gleichzeitigen Requests.

## Alternativen

- **Nur eine Transaktion (Prüfen, dann Anlegen):** Unter `READ COMMITTED` sehen beide Transaktionen „kein Chat vorhanden“ und legen je einen an. Das ist nicht ausreichend.
- **`SERIALIZABLE` mit Retry:** Das funktioniert, braucht aber eine Retry-Schleife für Serialisierungsfehler und gilt nur für Code, der daran denkt.
- **Advisory Lock auf das Paar:** Das funktioniert ebenfalls. Der Schutz liegt aber nur im Anwendungscode, und ein vergessener Lock an anderer Stelle hebelt ihn aus.

## Konsequenzen

- Die Datenbank garantiert die Regel selbst, unabhängig vom Code, der Chats anlegt.
- Das Paar steht doppelt, in `conversations` und in `conversation_members`. Beide werden in derselben Transaktion geschrieben.
- Gruppenchats lassen beide Spalten `NULL`. Postgres behandelt `NULL` im Unique-Index als verschieden, Gruppen kollidieren also nicht.
- Für `friendships` gilt dasselbe Prinzip über einen Ausdrucksindex auf `(least(requester_id, addressee_id), greatest(requester_id, addressee_id))`.
