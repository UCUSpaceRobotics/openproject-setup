# OpenProject with extension

Currently a prototype
OpenProject `.ics` feeds -> Google Calendars. Bun + Elysia + Postgres backend, Vite + React frontend.

## Run

```sh
bun run "ext-web:dev" # development for ui
bun run "ext-web:build" # compile ui to javascript
bun run "ext-server:start" # start server on PORT 3000 (after ui was built)
bun run "ext-server:test" # run tests + typecheck
bun run "openapi:start" # start postgres with docker-compose.yaml
bun run "openapi:stop" # stops docker compose containers without deleting volumes

```

## How it works

- **Login**: nickname must be an active user in OpenProject's DB (`users.login`). Passwords are separate,
  set by an admin on the *Users* page (stored hashed in `app_users`). Admin = `users.admin` in OpenProject,
  checked on every request. `BOOTSTRAP_ADMIN_*` creates the first password.
- **Pages**: admins get Calendars (Google / OpenProject / Connections) and Users. Ordinary users get a placeholder.
- **Connections**: `UNIQUE` on both columns -> one `.ics` link <-> one Google calendar.
- **Sync** (every 30 min, `:00`/`:30`): per connection, fetch `.ics`, compare event hashes with `synced_events`,
  then create / update / delete in Google. Event ids are derived from (connection, UID), so a re-run is idempotent.
- **Errors**: no retries. Each failure is stored in `sync_errors`, the run continues with the next calendar,
  and at the end one email with all errors goes to every active OpenProject admin (`users.mail`).
  A connection stops at its first error; progress is saved, so the next run resumes.

## Setup notes / limits

- Google: create a service account, put its JSON key at `GOOGLE_SERVICE_ACCOUNT_FILE`, and share each calendar
  with its `client_email` (permission: make changes to events). Calendar ID is in the calendar's settings.
- Events removed from the `.ics` are deleted from Google; events added manually to Google are never touched.
- Recurring events are passed on as `RRULE`/`EXDATE`. Single-occurrence edits (`RECURRENCE-ID`) are skipped.
- An `.ics` response that isn't a `VCALENDAR` is treated as an error, so an HTML login page can't wipe a calendar.
