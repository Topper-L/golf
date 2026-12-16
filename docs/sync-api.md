# Sync API

The hosted app keeps the phone's copy in `localStorage` and mirrors it here when it is online. A later voice caller uses the same routes with a personal API key. Send `Content-Type: application/json`. Times are ISO-8601. A hole write older than the one already stored is ignored. A failed call does not erase the phone's copy.

All routes need the signed-in owner or that owner's personal API key.

| Method | Path | Body | Result |
| --- | --- | --- | --- |
| GET | `/api/me` | | `{ ok: true }` |
| GET | `/api/rounds` | | `{ rounds: [{ id, round, holes, updatedAt }] }` |
| GET | `/api/rounds/:id` | | One round, or 404 |
| PUT | `/api/rounds/:id` | `{ round, holes: { "<n>": { scores, marks, updatedAt } }, updatedAt }` | The stored round |
| PUT | `/api/rounds/:id/holes/:hole` | `{ scores, marks, updatedAt }` | `{ hole, scores, marks, updatedAt, kept }` |
| DELETE | `/api/rounds/:id` | | `{ ok: true }` |
| GET | `/api/players` | | `{ players, updatedAt }` |
| PUT | `/api/players` | `{ players, updatedAt }` | The stored list |
| GET | `/api/totals` | | `{ totals, moneyStart, updatedAt }` |
| PUT | `/api/totals` | `{ totals, moneyStart, updatedAt }` | The stored totals |

`scores` for a hole is one value per player, in player order. The newer `updatedAt` wins for that hole. Players and totals are one blob each; the newer `updatedAt` wins.
