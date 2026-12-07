# 星万象美术馆

Responsive Chinese-language museum site, built for Node.js 24 with SQLite persistence.

## Run

```sh
npm install
npm run build
DATA_DIR=/data npm start
```

Mount a persistent volume at `/data` (or set `DATA_DIR` to the platform's persistent path). The SQLite database is `museum.sqlite` and uses WAL mode. Set `PORT` as required by the host. The server serves the built `dist/` site and its `/api/` endpoints from the same origin.

## Features

- Responsive home with a three-panel, Bosch-inspired triptych, museum introduction, and fixed install-app action.
- Independent `/birth`, `/garden`, `/artifact`, `/studio`, and `/wild` rooms. Garden map links its first artifact, “罐中有一座城”, to a rotatable, top-view and day/night ceramic interaction.
- Flippable material cards are explicitly examples until the school-provided images/source package is supplied. Archive items show “尚未收录” when no sketches, details, full images or student audio are available.
- Night studio lantern mode, colorable fish relay versions, and draggable shape collage (shape collage data stays in the current browser).
- Student submissions and fish relay versions persist in SQLite across devices.
- PWA manifest and install prompt. Use the browser's install/add-to-home-screen menu if the browser does not fire its install event.

## API

- `GET /api/health`
- `GET, POST /api/fish` — POST JSON: `{ "parent_id": null, "title": "...", "reason": "...", "head": "#f1ba70", "body": "#e68b54", "tail": "#8ca687" }`
- `GET, POST /api/submissions` — POST JSON: `{ "title": "...", "description": "...", "image_data": "data:image/jpeg;base64,..." }` (max 5 MB image)

### Migrate legacy records

The referenced original visit site and a source/media ZIP were not available to this repository task, so the existing site's records cannot be automatically exported or migrated. Export those records separately to JSON with `fish` and `submissions` arrays (submissions need base64 data URLs), set `MUSEUM_MIGRATION_TOKEN` on the server, then POST the JSON to `/api/migrate` with `Authorization: Bearer <token>`. Example:

```sh
curl -X POST https://your-host/api/migrate \
  -H 'Authorization: Bearer YOUR_MIGRATION_TOKEN' \
  -H 'Content-Type: application/json' --data-binary @legacy-export.json
```

Do not leave the migration token set longer than necessary. `/api/migrate` accepts up to 8 MB and up to 1,000 records of each type per request.

## Static-only hosting

`npm run build` creates `dist/`. Host `dist/` as static files, and route `/api/fish`, `/api/submissions`, and `/api/health` to a platform backend backed by persistent storage. The Node server here is the reference implementation and can be adapted to a platform's SQLite/database bindings. No production deployment target or credentials were provided, so this commit does not claim that a live deployment or cross-device verification has occurred.
