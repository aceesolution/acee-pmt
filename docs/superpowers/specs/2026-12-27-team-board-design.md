# Team Board — Design Spec

**Date:** 2026-12-27
**Status:** Draft for review
**Scope of this repo:** server, public API and web app. The Flutter mobile and desktop apps are built separately by the Flutter developer in her own repository, against the API defined here.

## 1. Purpose

The company pays for Slack and Trello. Chat will move to a self-hosted open-source chat app (installed separately, not part of this project). This project replaces Trello with a self-hosted, Trello-like board, and is the foundation for the later client-issue workflow:

> client posts an issue on the portal → front desk and team lead are notified → the right developer is found from the project record → a card is created and assigned → the developer moves it to Done → team lead, front desk and finally the client are notified.

The board is built first. The client portal and the automated workflow come later and reuse the board's cards, notifications and automation layer.

### Goals
- A Trello-like board for a small team (about 20 people), built in three phases, each usable on its own.
- One public, versioned API used by both the web app and the Flutter apps.
- Runs on the company's own server with no per-user fees.

### Non-goals (for now)
- Building a chat system (an open-source chat app is installed instead).
- The client portal and client-issue workflow (later projects, built on Phase 3 automation).
- Power-Ups marketplace, Map view, stickers, voting, Inbox/Planner calendar sync, AI features, guest accounts, SSO.
- Native mobile and desktop apps in this repo (built separately in Flutter).

## 2. Users and roles

Teams: **Development** and **Media**. Staff: CEO, HR, manager, team leads, developers, media staff, front desk.

| Role | Given to |
|---|---|
| `admin` | CEO, manager (HR: admin or member, decided per person) |
| `team_lead` | lead of each team |
| `member` | developers, media staff |
| `front_desk` | front desk staff |

Login is **email + password, invite only**. An admin invites a person by email with a role and team; the person sets their name and password from the invite link. There is no public sign-up. Password reset is by email.

### Permissions

| Action | Admin | Team lead | Member | Front desk |
|---|---|---|---|---|
| View all boards | ✓ | ✓ | ✓ | ✓ |
| Comment and @mention on any board | ✓ | ✓ | ✓ | ✓ |
| Create, edit, move cards | all boards | own team's board | own team's board | create on all boards; no edit or move |
| Add or remove card members | ✓ | own team | add or remove self only | ✓ when creating a card |
| Edit lists (columns), archive cards | ✓ | own team | – | – |
| Create, close or copy boards | ✓ | own team | – | – |
| Manage users, invites, teams, projects | ✓ | – | – | – |

Permission checks live in one server-side module and are applied on every API endpoint. The web UI hides actions a user cannot take, but the server is the only authority.

## 3. Architecture

```
Next.js web UI ─┐
Flutter mobile ─┼─> REST API /api/v1 (+ OpenAPI spec)  ──> PostgreSQL
Flutter desktop ┘   + SSE live event stream                 │  data
                                                            │  pg-boss job queue
                                                            │  LISTEN/NOTIFY events
                                                            ▼
                                       Worker (same codebase): email (SMTP),
                                       push (Firebase Cloud Messaging), scheduled jobs
```

- **One Next.js app** (Node runtime) serves the web UI and the REST API.
- **The web UI uses the same `/api/v1` API** as the Flutter apps. No web-only server actions for data changes, so web and mobile behave identically.
- **Live updates use Server-Sent Events (SSE).** Browsers and the app open one stream per board (and one per user for notifications). Changes are made through normal API requests. Postgres `LISTEN/NOTIFY` carries events between the app and worker processes.
- **A worker process** (same codebase, separate container) runs queued jobs: emails, push notifications, due-date reminders and position rebalancing.
- **PostgreSQL** holds all data and the job queue. No Redis.

### Tech stack

| Concern | Choice |
|---|---|
| Framework | Next.js (App Router), TypeScript |
| Database | PostgreSQL 16+ |
| ORM and migrations | Drizzle ORM + drizzle-kit |
| Auth | Better Auth: email and password; cookie sessions for web, bearer tokens for the apps |
| Validation and API docs | Zod schemas, which also generate the OpenAPI spec |
| Background jobs | pg-boss |
| Drag and drop | dnd-kit |
| Card ordering | fractional index keys (sortable strings) |
| Email | SMTP (provider to be chosen; Hostinger mail works) |
| Push | Firebase Cloud Messaging (server side) |
| Tests | Vitest, Playwright |
| Deployment | Docker Compose (app, worker, Postgres) behind Nginx with HTTPS |

Library versions and current APIs are confirmed when the implementation plan is written.

### Server

Hosting is decided separately from this spec. Options already discussed:
- a second small cloud VPS (recommended for production)
- the existing Hostinger VPS, with Docker memory limits and separate databases
- an office machine for staff-only tools, reached over a VPN

The app runs the same way on any of these. The staff board should sit behind a VPN (Tailscale or WireGuard) or Cloudflare Tunnel, not be exposed directly to the internet.

## 4. Data model

All ids are UUIDs. All timestamps are stored in UTC (`timestamptz`). Every mutable table has `created_at` and `updated_at`.

### Identity and organisation
```
teams              id, name
users              id, name, email (unique), role, team_id, avatar_key,
                   time_zone, active
invites            id, email, role, team_id, token_hash, expires_at,
                   invited_by, accepted_at
app_settings       office_time_zone, smtp settings reference, etc. (single row)
device_tokens      id, user_id, platform (ios | android | macos | windows | linux | web),
                   token, last_seen_at
(Better Auth adds its own session / account / verification tables)
(users.avatar_key is added in M3, together with file uploads)
```

### Client projects
```
projects           id, name, client_name, team_id, default_assignee_id, archived_at
```
`default_assignee_id` is used later by the portal workflow to find who worked on the project.

### Boards, lists, cards (Phase 1)
```
boards             id, team_id, name, background (colour or image key),
                   closed_at, created_by
board_stars        user_id, board_id                                  (PK both)

columns            id, board_id, name, position, is_done, wip_limit (nullable),
                   archived_at
                   → exactly one non-archived is_done column per board
                     (partial unique index on board_id where is_done and archived_at is null)

cards              id, board_id, column_id, project_id (nullable),
                   title, description (rich text stored as sanitised HTML or JSON),
                   priority (low | normal | high | urgent),
                   start_at, due_at, due_reminder (none | at_time | 1h | 1d | 2d),
                   due_complete (bool),
                   cover (nullable: { type: colour | attachment, value }),
                   position, version (int),
                   created_by, completed_at, archived_at
card_members       card_id, user_id                                   (PK both)
card_watchers      card_id, user_id                                   (PK both)

labels             id, board_id, name, colour
card_labels        card_id, label_id                                  (PK both)

checklists         id, card_id, title, position
checklist_items    id, checklist_id, text, done, position,
                   assignee_id (nullable), due_at (nullable)

comments           id, card_id, author_id, body, edited_at, deleted_at
comment_reactions  comment_id, user_id, emoji                         (PK all three)

attachments        id, card_id, uploader_id, file_name, mime_type, size,
                   storage_key
```

### History and notifications
```
activity           id, board_id, card_id (nullable), actor_id, type,
                   data (jsonb), created_at
notifications      id, user_id, type, card_id, actor_id, data (jsonb), read_at
```

### Rules
- **Card order:** `position` is a fractional index key, so a move writes one row. When keys in a column grow too long, a worker job rebalances that column.
- **Done:** moving a card into the board's `is_done` column sets `completed_at`; moving it out clears it. `due_complete` is the separate "dates complete" tick, as in Trello.
- **Archive, not delete:** cards, lists and boards are archived (or closed) and can be restored. Comments are soft-deleted.
- **Activity:** every change to a card, list or board writes an `activity` row in the same transaction as the change.
- **Optimistic concurrency:** card updates send the card's `version`. A stale version is rejected with HTTP 409 and the current card.
- **Search:** a generated `tsvector` column on cards (title, description) plus comments, with a GIN index (PostgreSQL full-text search).
- **Files** are stored on a disk volume under a random `storage_key`, outside any public folder.

Phase 2 and 3 tables (custom fields, templates, card links, automation rules) are designed in their own specs.

## 5. Features by phase

### Phase 1 — Core Trello (first release; first implementation plan)
- **Boards:** multiple boards per team, starring, backgrounds, close and reopen, copy board.
- **Lists:** create, rename, reorder, archive, move or copy to another board, collapse (remembered per browser), list limit with a visual warning when exceeded, one list marked as Done.
- **Cards:**
  - Rich-text description and multiple members.
  - Coloured, named labels and a priority.
  - Start date, due date, reminder, and a "complete" tick.
  - Multiple checklists, with items that can have an assignee and due date.
  - Attachments with image previews, and an image or colour cover.
  - Copy, move, archive and restore.
  - Watch a card, and see its activity history.
- **Comments:** @mentions, emoji reactions, edit, delete.
- **Search and filters:** search across boards; filter a board by label, member, priority, due date, keyword.
- **Notifications:** in-app bell and email (see section 7).
- **Live updates:** board changes appear for everyone without refresh.
- **Keyboard shortcuts:** the common Trello ones (open card, move between cards, assign self, add label, edit title, search, close).
- **Admin:** users and invites, teams, client projects, board lists.
- **Home:** your boards (starred first) and a "My cards" list sorted by due date.

### Phase 2 — Views and productivity
Table, Calendar, Timeline and Dashboard views; card and board templates; custom fields (text, number, date, dropdown, checkbox); linking cards; JSON/CSV export.

### Phase 3 — Automation (Butler-like)
Rules ("when … then …"), card buttons, board buttons, scheduled commands and due-date commands. The client-issue workflow is built on this layer.

## 6. Screens and main flows

### Screens
1. **Login, accept invite, reset password.**
2. **Home:** boards and "My cards".
3. **Board:**
   - Lists side by side with drag-and-drop cards.
   - Each card shows its cover, labels, title, member avatars, due date badge, checklist progress, and comment and attachment counts.
   - A filter bar and a board menu (activity, archived items, labels, settings).
4. **Card detail:** a pop-up over the board with its own URL, containing every card field, checklists, attachments, comments and activity.
5. **Notifications:** a bell with an unread count; a list that opens the card.
6. **Search:** results across boards.
7. **Admin:** users and invites, teams, projects, board settings.

### Flow: move a card
1. The UI moves the card immediately.
2. `PATCH /api/v1/cards/:id/move` with `{ columnId, position, version }`.
3. The server checks permission, then saves the move, activity and notifications in one transaction.
4. After commit, a `card.moved` event is sent on the board's SSE stream.
5. If the target is the Done list, `completed_at` is set and the Done notification rule runs.
6. On error, the UI returns the card to its old place and shows the reason.

### Flow: comment with @mention
1. The comment is saved; `@name` tokens are matched against active users.
2. Each mentioned user gets an in-app notification, and an email job and push job are queued.
3. The worker sends them, retrying on failure.

## 7. Notifications

Nobody is notified about their own action.

| Event | Who | In-app | Email | Push (apps) |
|---|---|---|---|---|
| Added to a card | the added member | ✓ | ✓ | ✓ |
| @mentioned | the mentioned user | ✓ | ✓ | ✓ |
| Card moved to Done | team lead of the board's team and the card's creator | ✓ | ✓ | ✓ |
| Due reminder (per card's reminder setting) | card members | ✓ | ✓ | ✓ |
| Due tomorrow (daily 09:00, office time zone) | card members | ✓ | ✓ | ✓ |
| Activity on a watched card | watchers | ✓ | – | – |
| Checklist item assigned | the assignee | ✓ | – | ✓ |

## 8. API and the Flutter apps

- **Versioned REST API** under `/api/v1`, JSON in and out, used by the web app and the Flutter apps.
- **The OpenAPI spec** is generated from the Zod schemas and served at `/api/v1/openapi.json`, with a documentation page. The Flutter developer generates a Dart client from it.
- **Auth:** web uses HTTP-only session cookies; apps use bearer tokens from Better Auth, stored in the device's secure storage. Logout revokes the token on the server.
- **Live events:** `GET /api/v1/boards/:id/events` and `GET /api/v1/me/events` (SSE), with `Last-Event-ID` resume.
- **Push:** `POST /api/v1/me/devices` registers a device token; `DELETE` removes it. The server sends through Firebase Cloud Messaging.
- **Uploads:** `POST /api/v1/cards/:id/attachments` (multipart), the same for web and apps.
- **Error format** for every non-2xx response:
  ```json
  { "error": { "code": "FORBIDDEN", "message": "Human readable", "details": {} } }
  ```
  Codes include `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `VALIDATION_FAILED`, `CONFLICT`, `RATE_LIMITED`, `PAYLOAD_TOO_LARGE`, `INTERNAL`.
- **Breaking changes** to `/api/v1` are not allowed. CI compares each new OpenAPI spec with the previous one and fails on a breaking change; such a change needs `/api/v2` or a coordinated release.

### Flutter developer: timeline and handoff

She builds each feature about one milestone behind the server.

| Milestone | Server and web (this repo) | Flutter (her repo) |
|---|---|---|
| Spec approved | Implementation plan, project setup | Read spec; set up Flutter, Firebase and Apple/Google developer accounts; design app screens |
| M1 | Auth, invites, users, teams | **Assigned here:** login and token flow against the test server |
| M2 | Boards, lists, cards, drag-and-drop | Boards and lists screens |
| M3 | Card details: members, labels, dates, checklists, comments, attachments | Board view and moving cards |
| M4 | Live updates, notifications, push sending | Card detail screens |
| M5 | Search, filters, keyboard shortcuts, polish | Live updates and push; testing; TestFlight or store release |

She can start screens before M1 using a mock server generated from the OpenAPI spec (for example Prism).

**Handoff package:**
1. This spec.
2. The OpenAPI spec and docs link.
3. An API guide covering tokens, SSE, uploads, push setup and error codes.
4. Test server URL and one account per role.
5. A milestone checklist of endpoints that are finished.
6. A process for requesting API changes (GitHub issues).

**Costs on her side (check current prices):** Apple Developer Program (about $99 a year; needed for iOS, iPhone push and signed macOS builds, including internal TestFlight), Google Play (about $25 once, or share the APK directly), optional Windows code-signing certificate.

Until Flutter desktop builds exist, staff can install the web app from Chrome or Edge.

## 9. Errors and edge cases

- **Validation:** every request body, query and parameter is validated with Zod. Failure returns `VALIDATION_FAILED` with field details.
- **Sorting:** the database sorts users, teams and projects by name (projects by client name first) without regard to case, with an ICU collation, and then by id.
- **Request size:** a JSON body over 64 KB returns 413 `PAYLOAD_TOO_LARGE`, under `/api/v1` and `/api/auth`. The size is counted while the body arrives. Uploads (M3) have their own limit.
- **Concurrent edits:** card `version` check; 409 `CONFLICT` returns the current card, and the client shows it.
- **Lists:**
  - A list with cards cannot be archived until its cards are moved or archived.
  - The Done list cannot be archived.
  - The Done marker can only be moved to another list, never removed.
- **Lost live connection:** the client reconnects with `Last-Event-ID`. If the server no longer has the missed events (more than 1,000 behind, or more than 10 minutes), it sends a `resync` event and the client reloads the board. Nginx proxy buffering is turned off for the event routes.
- **Uploads:**
  - Maximum 25 MB per file; the type is detected from file content.
  - Files are stored outside the public folder and served only to logged-in users.
  - Non-images are served with `Content-Disposition: attachment`; SVG is served as an attachment, never inline.
- **Email failures:** retried by pg-boss with exponential backoff. An invite is retried until its link expires after 7 days, at most once an hour; a reset email 12 times, in about 50 minutes. If the mail server says that the address itself is bad (a 5xx answer to `RCPT TO` with the code 5.1.1, 5.1.2, 5.1.3, 5.1.6 or 5.1.10), there are no retries. Every other refusal is retried, because wrong mail settings can cause it, for example `554 5.7.1 Relay access denied`. When the worker gives up it logs `email given up, will not be sent` with the job id, the kind and the error codes, never the address or the link.
- **Push failures:** retried by pg-boss with exponential backoff (5 attempts), then recorded as failed. Invalid push tokens are deleted.
- In-app notifications never depend on email or push.
- **Wrong settings:** the web server checks its environment variables when it starts and exits with a message that names the variable, never its value.
- **Deactivated users:** all sessions and tokens are revoked and login is refused. Their name remains on cards, comments and activity, marked as inactive.
- **Security:**
  - Rate limits on login, password reset and invite acceptance. Per email and client address in 15 minutes: 10 failed sign-ins, 3 reset requests. Per email from all addresses together: 50 and 10. The low limits count one address only, so that nobody can lock the owner out from elsewhere.
  - Invite and reset tokens are single-use, expire (invite 7 days, reset 1 hour) and are stored hashed. A completed reset ends the user's other reset links.
  - Passwords are hashed by Better Auth.
  - In production `APP_URL` must use https, except for localhost and 127.0.0.1.
  - Rich text is sanitised on the server.
  - CSRF protection on cookie-authenticated requests.
- **Time:** stored in UTC, shown in each user's time zone. Scheduled reminders use `office_time_zone`.
- **Operations:** `/health` endpoint; structured JSON logs; nightly `pg_dump` and upload-folder backup to off-site storage; a documented restore procedure that has been tested once.

## 10. Testing

- **Unit (Vitest):**
  - The full permission matrix (every role × every action).
  - Fractional position keys and rebalancing.
  - @mention parsing and notification recipient rules.
  - Done-list transitions.
- **API integration (Vitest + real PostgreSQL in Docker):** every endpoint, including one test per permission-table row, the 409 conflict path, upload limits and the error format.
- **Contract:** the OpenAPI spec is generated in CI and compared with the last release; breaking changes fail the build.
- **End to end (Playwright):**
  - Invite, then accept, then log in.
  - Create a board and a card, then drag it to Done.
  - Comment with an @mention, then the notification appears.
  - Two browsers see each other's changes live.
  - Upload a screenshot and see its preview.
- **Process:** tests are written before the code for each feature. GitHub Actions runs lint, type check, unit, integration, contract and e2e tests on every push.

## 11. Decisions deferred (with defaults)

| Decision | Default until decided |
|---|---|
| Production server | Develop locally in Docker; choose the server before M5 |
| SMTP provider | Hostinger mail; any SMTP works through settings |
| Office time zone | Set in `app_settings` at install |
| Product name | "Team Board" |
| HR's role | Admin or member, set per person when invited |

## Validation rules

What the API accepts, field by field. A value that breaks a schema rule returns 422; a value that breaks a uniqueness rule returns 409.

### Teams

Field `name`, on `POST /api/v1/teams` and `PATCH /api/v1/teams/{id}`. Tests are in `tests/integration/teams.test.ts`. The "team name rules" tests run once for POST and once for PATCH.

| Rule | Where enforced | Accepts (test) | Rejects (test) |
|---|---|---|---|
| Required string | schema | "Media" (`accepts a plain name`) | missing (`rejects a missing name with 422`), null (`rejects a null name with 422`), number (`rejects a numeric name with 422`) |
| Trimmed, then 1-60 characters | schema | 60 characters (`accepts 60 characters`, `accepts 60 characters inside spaces`); "  Media  " stored as "Media" (`accepts surrounding spaces, stored trimmed`) | "" (`rejects an empty name with 422`), "   " (`rejects a blank name with 422`), 61 characters (`rejects 61 characters with 422`) |
| No control characters, line or paragraph separators or bidi controls (`\p{Cc}`, `\p{Zl}`, `\p{Zp}`, `\p{Bidi_Control}`) inside the trimmed name | schema | "R&D / Media" (`accepts punctuation`) | "Med\u0000ia" (`rejects a NUL inside the name with 422`), "Med\nia" (`rejects a newline inside the name with 422`), "Med\tia" (`rejects a tab inside the name with 422`, `rejects a line separator inside the name with 422`, `rejects a paragraph separator inside the name with 422`, `rejects a right-to-left override inside the name with 422`, `rejects a bidi isolate inside the name with 422`, `rejects a right-to-left mark inside the name with 422`) |
| At least one letter or number (`\p{L}` or `\p{N}`) | schema | "मिडिया" (`accepts Nepali text`), "Team 1" (`accepts digits`), zero-width joiners (`accepts a zero-width joiner`, `accepts a joined emoji`) | "---" (`rejects punctuation only with 422`), "\u200b" (`rejects a zero-width space only with 422`) |
| Unique ignoring case | unique index on `lower(name)` | renaming "media" to "Media" on the same team (`lets a team change the case of its own name`) | creating another team's name in a different case (`refuses to create another team's name in a different case`, `gives one 201 and one 409 for two simultaneous creates in a different case`); renaming to it (`refuses to rename to another team's name in a different case`) |
| Creating or renaming a team still needs an active admin when it is written: one who is demoted or deactivated while the request is in flight gets 403 | service (`assertStillActiveAdmin`, in the transaction of the write) | | `creating a team is refused when the admin is demoted while the request is in flight`, `renaming a team is refused when the admin is demoted while the request is in flight`, and the same for "deactivated", in `tests/integration/removed-admin.test.ts` |

### Users

`PATCH /api/v1/users/{id}` (admins only), `GET`/`PATCH /api/v1/me` and `GET /api/v1/users`. Tests are in `tests/integration/users.test.ts`. The "user name rules" tests run once for `PATCH /users/{id}` and once for `PATCH /me`. A field left out of a PATCH stays unchanged; `teamId: null` clears the team; no other field accepts null. Fields an endpoint does not take are ignored.

| Rule | Where enforced | Accepts (test) | Rejects (test) |
|---|---|---|---|
| A session is required | route wrapper | cookie or bearer token (`returns the signed-in user via cookie or bearer token`) | no session (`requires a session`, for each of `GET /me`, `PATCH /me`, `GET /users` and `PATCH /users/{id}`) |
| Only admins change users | permissions | admin (`lets an admin change role and team`) | team lead, member or front desk, including on themselves (`forbids a team_lead from changing users`, `forbids a member from changing users`, `forbids a front_desk from changing users`) |
| The actor must still be an active admin when the change is made, not only when their session was read: 403 | service (`updateUser`, admin row locks) | active admin (`lets an admin change role and team`) | removed while the body was held back (`does not let them restore their own role`, `does not let them reactivate themselves`, `does not let them promote someone else after being demoted`, `does not let them promote someone else after being deactivated`) |
| Path `id` is a UUID of an existing user | schema, service | existing user (`lets an admin change role and team`) | not a UUID: 422 (`returns 422 for a user id that is not a UUID`); unknown: 404 (`returns 404 for an unknown user id`) |
| Body has at least one field the endpoint takes | schema | one field (`deactivates, reactivates and renames a member who has no team`) | `{}` or only other fields (`rejects an empty body with 422`, `rejects a body with only fields it does not take with 422`) |
| `name`: string | schema | "Sita Rai" (`accepts a plain name`) | null (`rejects a null name with 422`), number (`rejects a numeric name with 422`) |
| `name`: trimmed, then 1-80 characters | schema | 80 characters (`accepts 80 characters`, `accepts 80 characters inside spaces`); "  Sita  " stored as "Sita" (`accepts surrounding spaces, stored trimmed`) | "" (`rejects an empty name with 422`), "   " (`rejects a blank name with 422`), 81 characters (`rejects 81 characters with 422`) |
| `name`: no control characters, line or paragraph separators or bidi controls | schema | "Sita Rai" (`accepts a plain name`) | NUL, newline, tab, U+2028, U+2029, U+202E, U+2066, U+200F (`rejects a NUL inside the name with 422`, `rejects a newline inside the name with 422`, `rejects a tab inside the name with 422`, `rejects a line separator inside the name with 422`, `rejects a paragraph separator inside the name with 422`, `rejects a right-to-left override inside the name with 422`, `rejects a bidi isolate inside the name with 422`, `rejects a right-to-left mark inside the name with 422`) |
| `name`: at least one letter or number | schema | Nepali text and zero-width joiners (`accepts Nepali text`, `accepts a zero-width joiner`) | "---" (`rejects punctuation only with 422`), "\u200b" (`rejects a zero-width space only with 422`) |
| `role`: one of the four roles | schema | "team_lead" (`lets an admin change role and team`) | "owner" (`rejects an unknown role with 422`), null (`rejects a null role with 422`) |
| `active`: boolean | schema | true, false (`deactivates, reactivates and renames a member who has no team`) | "false" (`rejects a text active flag with 422`), null (`rejects a null active flag with 422`) |
| `teamId`: UUID of an existing team, or null | schema, service | existing team (`lets an admin change role and team`), null (`lets an admin clear the team while moving a user to a role without one`) | unknown team (`rejects an unknown teamId with 422`), not a UUID (`rejects a teamId that is not a UUID with 422`) |
| A patch with `role` or `teamId` must not leave a team lead or member without a team. Other patches are not checked | service | role change keeping the team (`lets an admin change the role of a user who already has a team`); deactivate or rename without a team (`deactivates, reactivates and renames a member who has no team`) | new role without a team (`requires a team when the role becomes member`, `requires a team when the role becomes team_lead`); `teamId: null` on a member (`refuses to clear a member's team`) |
| Admins cannot change their own role or deactivate themselves, however the id is capitalised | service | renaming themselves, resending their role (`lets an admin rename themselves and resend their own role`) | `does not let an admin deactivate themselves`, `does not let an admin change their own role` (id as stored and in upper case) |
| At least one active admin remains, also under simultaneous requests. Of two admins removing each other, the second gets 403, having lost admin | service, admin row locks | demoting one of two admins (`allows demoting an admin while another stays`) | `lets only one of two admins demoting each other at the same moment succeed`, `lets only one of two admins deactivating each other at the same moment succeed` |
| A second guard refuses to remove the last active admin with 409. The API cannot reach it: the actor is an active admin and cannot demote or deactivate themselves | service | | `refuses to demote the last active admin, whatever role the caller passes for them` |
| A change of `active` ends the user's sessions | service | unchanged flag keeps them (`keeps sessions when the active flag does not change`) | old session refused (`deactivating a user ends their sessions`, `reactivating a user does not bring back an old session`) |
| `PATCH /me` changes only `name` and `timeZone` | schema | both (`updates own name and time zone, and rejects an unknown time zone`) | `role`, `teamId`, `active`, `email` have no effect (`changes only the name when role, team, active and email are sent with it`) |
| `timeZone`: an IANA name known to the server, stored as sent. Offsets are refused. It cannot be cleared | schema | "UTC", "Asia/Kathmandu" (`stores the time zone UTC as sent`, `stores the time zone Asia/Kathmandu as sent`) | `rejects an unknown name as a time zone`, `rejects an empty string as a time zone`, `rejects a positive offset as a time zone`, `rejects a negative offset as a time zone`, `rejects an offset without a colon as a time zone`, `rejects an hour-only offset as a time zone`, `rejects an offset with a minus sign as a time zone`, `rejects a null time zone with 422`, `rejects a numeric time zone with 422` |
| `includeInactive`: "true" or "false" | schema | `returns only the public fields, ordered by name`, `sorts names without regard to case, and equal names always the same way` | "yes" (`rejects an includeInactive value other than true or false`) |
| Only admins see deactivated users | route | admin (`lists active users for any staff member; inactive ones only for admins`) | member: 403 (same test) |

### Projects

`GET`/`POST /api/v1/projects` and `PATCH /api/v1/projects/{id}`. Tests are in `tests/integration/projects.test.ts`. The "project name rules" tests run for `name` and `clientName`, each on POST and on PATCH. A field left out of a PATCH stays unchanged; `defaultAssigneeId: null` clears the assignee; no other field accepts null. Fields an endpoint does not take are ignored. Two projects may share a name.

| Rule | Where enforced | Accepts (test) | Rejects (test) |
|---|---|---|---|
| A session is required | route wrapper | admin session (`lets an admin create a project with a default assignee`) | no session: 401 (`requires a session`, for each of GET, POST and PATCH) |
| Any staff member lists; only admins create and change | permissions | member lists (`forbids non-admins from creating projects but lets them list`) | create: 403 (same test); change: 403 (`forbids a team_lead from changing projects`, `forbids a member from changing projects`, `forbids a front_desk from changing projects`) |
| Creating or changing a project still needs an active admin when it is written: one who is demoted or deactivated while the request is in flight gets 403 | service (`assertStillActiveAdmin`, in the transaction of the write) | no deadlock with a user change (`does not deadlock when a project gets an admin as default assignee during a user change`) | `creating a project is refused when the admin is demoted while the request is in flight`, `editing a project is refused when the admin is demoted while the request is in flight`, and the same for "deactivated", in `tests/integration/removed-admin.test.ts` |
| Path `id` is a UUID of an existing project | schema, service | existing project (`archives a project and hides it from the default list`) | not a UUID: 422 (`returns 422 for a project id that is not a UUID`); unknown: 404 (`returns 404 when updating an unknown project`) |
| PATCH body has at least one field the endpoint takes | schema | one field (`leaves the other fields unchanged`) | `{}` or only other fields (`rejects an empty body with 422`, `rejects a body with only fields it does not take with 422`) |
| `name`, `clientName`: required on create, string | schema | "Shop app" (`accepts a plain name`) | missing (`rejects a missing name with 422`), null (`rejects a null name with 422`), number (`rejects a numeric name with 422`) |
| `name`, `clientName`: trimmed, then 1-100 characters | schema | 100 characters (`accepts 100 characters`, `accepts 100 characters inside spaces`); "  Acme  " stored as "Acme" (`accepts surrounding spaces, stored trimmed`) | "" (`rejects an empty name with 422`), "   " (`rejects a blank name with 422`), 101 characters (`rejects 101 characters with 422`) |
| `name`, `clientName`: no control characters, line or paragraph separators or bidi controls | schema | "R&D / Web" (`accepts punctuation`) | NUL, newline, tab, U+2028, U+2029, U+202E, U+2066, U+200F (`rejects a NUL inside the name with 422`, `rejects a newline inside the name with 422`, `rejects a tab inside the name with 422`, `rejects a line separator inside the name with 422`, `rejects a paragraph separator inside the name with 422`, `rejects a right-to-left override inside the name with 422`, `rejects a bidi isolate inside the name with 422`, `rejects a right-to-left mark inside the name with 422`) |
| `name`, `clientName`: at least one letter or number | schema | Nepali text and zero-width joiners (`accepts Nepali text`, `accepts a zero-width joiner`) | "---" (`rejects punctuation only with 422`), "\u200b" (`rejects a zero-width space only with 422`) |
| `teamId`: UUID of an existing team, required on create, never null | schema, service | existing team (`lets an admin create a project with a default assignee`, `moves a project to another team`) | missing (`rejects a create without a teamId with 422`), null (`rejects a null teamId with 422 on create and update`), not a UUID (`rejects a teamId that is not a UUID with 422`), unknown team (`rejects an unknown team or an inactive default assignee`, `rejects an unknown teamId on update with 422`) |
| `defaultAssigneeId`: UUID of an active user of any team, or null. Omitted on create means null | schema, service | user of another team or of none (`accepts an active user from another team or none`), null clears (`lets an admin clear the default assignee`), omitted (`stores null when the default assignee is left out, and keeps it on update`) | deactivated (`rejects an unknown team or an inactive default assignee`, `rejects a deactivated user as the new default assignee`), unknown user (`rejects an unknown default assignee with 422`), not a UUID (`rejects a default assignee that is not a UUID with 422`) |
| The assignee is checked only when the patch contains `defaultAssigneeId` | service | renaming or archiving a project whose assignee was deactivated (`can still rename and archive a project whose assignee was deactivated`) | the deactivated assignee sent again (`rejects a deactivated user as the new default assignee`) |
| `archived`: boolean, on PATCH only | schema | true, false (`archives a project and hides it from the default list`) | "true" (`rejects a text archived flag with 422`), null (`rejects a null archived flag with 422`) |
| Archiving an archived project keeps the first date, also under simultaneous requests; archiving after a restore sets a new date | service | `sets a new date when archived again after a restore` | the date is not overwritten (`keeps the first archive date when archived again`, `gives simultaneous archive requests one date`) |
| `includeArchived`: "true" or "false"; archived projects are left out by default | schema | "true" (`archives a project and hides it from the default list`), "false" (`sorts the list by client name, then project name`) | "yes" (`rejects an includeArchived value other than true or false`) |

### Invites

`GET`/`POST /api/v1/invites` and `DELETE /api/v1/invites/{id}` (admins only), and `POST /api/v1/invites/accept` (public). Tests are in `tests/integration/invites.test.ts`. The "accept name rules" tests run on accept. Fields an endpoint does not take are ignored; only `teamId` accepts null. An invite is pending until it is accepted or deleted; a pending invite past its expiry date is expired.

| Rule | Where enforced | Accepts (test) | Rejects (test) |
|---|---|---|---|
| A session is required to list, create and revoke | route wrapper | admin session (`admin invites a member, who accepts and can log in with the right role and team`) | no session: 401 (`requires a session`, for each of GET, POST and DELETE) |
| Only admins list, create and revoke | permissions | admin (`lists pending invites for admins`) | team lead, member or front desk: 403 (`forbids a team_lead from managing invites`, `forbids a member from managing invites`, `forbids a front_desk from managing invites`) |
| Revoking an invite still needs an active admin when it is written: one who is demoted or deactivated while the request is in flight gets 403 | service (`assertStillActiveAdmin`, in the transaction of the write) | | `revoking an invite is refused when the admin is demoted while the request is in flight`, and the same for "deactivated", in `tests/integration/removed-admin.test.ts` |
| `email`: a valid address of at most 254 characters | schema | 254 characters (`accepts an email of 254 characters`) | missing, null, no domain, spaces, 255 characters (`rejects a missing email with 422`, `rejects a null email with 422`, `rejects an email without a domain with 422`, `rejects an email with surrounding spaces with 422`, `rejects an email of 255 characters with 422`) |
| `email` is stored in lower case | service, database check | "New.Dev@Example.com" stored as "new.dev@example.com" (`admin invites a member, who accepts and can log in with the right role and team`) | |
| No invite for an email that has an account, ignoring case: 409 | service | new address | existing account (`refuses to invite an email that already has an account`), other case or deactivated (`refuses an email that differs only in case from an active account`, `refuses an email that differs only in case from a deactivated account`) |
| `role`: one of the four roles | schema | each role (`accepts the role admin with or without a team`, `accepts the role front_desk with or without a team`) | "owner", null, missing (`rejects an unknown role with 422`, `rejects a null role with 422`, `rejects a missing role with 422`) |
| `teamId`: UUID of an existing team, or null. Omitted means null | schema, service | existing team | unknown team (`rejects an unknown teamId with 422`), not a UUID (`rejects a teamId that is not a UUID with 422`) |
| A team lead or member needs a team; an admin or front desk may have one or none | schema | `accepts the role admin with or without a team`, `accepts the role front_desk with or without a team` | null or omitted (`rejects a team_lead without a team with 422`, `rejects a member without a team with 422`) |
| One pending invite per email; a new one replaces the old, expired or not, also under simultaneous requests (one 201, one 409) | service, partial unique index | `re-inviting replaces the old invite so its link stops working`, `lets an expired invite be replaced` | `keeps one pending invite when two requests replace it at the same moment`, `keeps one pending invite when two first invites arrive at the same moment` |
| A re-invite that overlaps an accept of the same email gets 409 and leaves no pending invite | service (lookup repeated after the delete) | | `gives 409 when the earlier invite is accepted while the new one is being sent` |
| Accepted invites are kept when the email is invited again | service | `keeps the record of an accepted invite` | |
| The invite and its email job are stored together or not at all. Tests are in `tests/integration/invite-queue.test.ts` | service (one transaction) | one job (`stores exactly one job for an invite`) | job cannot be stored: the old link still works (`keeps the old invite and stores no new one when the job cannot be stored`); invite cannot be committed (`stores no job when the invite cannot be committed`) |
| An invite lasts 7 days | service | before then (`stores only the token hash, with an expiry 7 days ahead`) | after: 404 (`rejects an expired invite`) |
| An admin who is deactivated, or whose role changes from admin, loses every invite they sent that is not accepted, expired ones too, in the same transaction. A create still in flight gets 403. Accepted invites and other admins' invites stay | service (`updateUser`, `createInvite`, row locks) | accepted and other admins' invites (`keeps accepted invites and other admins' invites on deactivating them`, `keeps accepted invites and other admins' invites on demoting them`); renamed, moved to a team or sent their current values (`deletes nothing when the admin is renamed, moved to a team or sent their current values`); refused change (`deletes nothing when deactivating an admin is refused`, `deletes nothing when demoting an admin is refused`, `deletes nothing when demoting the last active admin is refused`); accept that commits first (`keeps the account from an accept that commits before deactivating the sender`, `keeps the account from an accept that commits before demoting the sender`) | deleted (`deletes their pending and expired invites on deactivating them`, `deletes their pending and expired invites on demoting them`); in flight (`refuses an invite that is in flight while deactivating its sender`, `refuses an invite that is in flight while demoting its sender`, `deletes an invite that was stored just before deactivating its sender`, `deletes an invite that was stored just before demoting its sender`); later accept: 404 (`gives 404 to an accept that comes while the sender is being deactivated`) |
| Only pending invites are listed, newest first, expired ones marked | service | `lists pending invites, newest first`, `lists an expired invite as expired` | accepted (`does not list accepted invites`) |
| Only a pending invite can be revoked: otherwise 404 | service | pending or expired (`revoking an invite stops its link working`, `lets an expired invite be revoked`) | unknown, accepted, revoked (`returns 404 when revoking an unknown invite`, `returns 404 when revoking an accepted invite`, `returns 404 when revoking a revoked invite`) |
| Path `id` is a UUID | schema | existing invite (`revoking an invite stops its link working`) | not a UUID: 422 (`returns 422 for an invite id that is not a UUID`) |
| `token`: string of 20 to 200 characters | schema | 20 and 200 characters reach the lookup (`looks up a token of 20 characters`, `looks up a token of 200 characters`) | missing, number, 19 or 201 characters (`rejects a missing token with 422`, `rejects a numeric token with 422`, `rejects a token of 19 characters with 422`, `rejects a token of 201 characters with 422`) |
| The token matches a pending, unexpired invite: otherwise 404 | service | current link | used (`an invite link works only once`), replaced, expired, revoked (tests above) |
| A link works once, also under simultaneous requests (one 201, one 404) | service | first use | `gives one 201 and one 404 for two simultaneous accepts of a token` |
| `name`: string, trimmed, 1-80 characters | schema | 80 characters (`accepts 80 characters`); "  Sita  " stored as "Sita" (`accepts surrounding spaces, stored trimmed`) | missing, null, number, "", "   ", 81 characters (`rejects a missing name with 422`, `rejects a null name with 422`, `rejects a numeric name with 422`, `rejects an empty name with 422`, `rejects a blank name with 422`, `rejects 81 characters with 422`) |
| `name`: no control characters, line or paragraph separators or bidi controls; at least one letter or number | schema | Nepali text, zero-width joiner (`accepts Nepali text`, `accepts a zero-width joiner`) | NUL, newline, tab, U+2028, U+2029, U+202E, U+2066, U+200F, "---", "\u200b" (`rejects a NUL inside the name with 422`, `rejects a newline inside the name with 422`, `rejects a tab inside the name with 422`, `rejects a line separator inside the name with 422`, `rejects a paragraph separator inside the name with 422`, `rejects a right-to-left override inside the name with 422`, `rejects a bidi isolate inside the name with 422`, `rejects a right-to-left mark inside the name with 422`, `rejects punctuation only with 422`, `rejects a zero-width space only with 422`) |
| `password`: string of 10 to 128 characters, not trimmed | schema, credentials | 10 and 128 characters (`accepts a password of 10 characters`, `accepts a password of 128 characters`) | missing, number, 9 or 129 characters (`rejects a missing password with 422`, `rejects a numeric password with 422`, `rejects a password of 9 characters with 422`, `rejects a password of 129 characters with 422`) |
| Email, role and team of the new account come from the invite | schema, service | | other values in the body have no effect (`takes role, team and email from the invite, not the request`) |
| An account created after the invite was sent: 409, and that account is not changed | service, unique constraint on `users.email` | | `refuses with 409 and changes nothing when the account appeared after the invite`, `gives 409 when the account appears while the invite is being accepted` |
| A failed accept leaves a valid invite usable | service transaction | `leaves the invite usable after a 422`, `leaves the invite usable after a 404`, `leaves the invite usable after a 409`, `leaves the invite usable after a 500` | |
| 60 accept requests per IP per 15 minutes: then 429. Requests that fail validation or are too large do not count (`does not count invalid or oversized requests towards the accept limit`) | route | 60 requests, and another address (`rate-limits invite acceptance by IP`); again 15 minutes after the first ones (`allows new accepts from the address 15 minutes after the first ones`) | the 61st (same test) |
| Responses hold only the public fields. No response or log holds the token, its hash, the link or the password | service, error logging | `returns exactly the invite fields`, `keeps secrets out of responses and logs` | `logs a database error while inviting without the query values`, `logs a database error while accepting without the query values`, `logs a queue failure without the invite link` |

### Boards

`GET`/`POST /api/v1/boards` and `GET /api/v1/boards/{id}`. Tests are in `tests/integration/boards.test.ts`. Fields an endpoint does not take are ignored. Two boards may share a name.

| Rule | Where enforced | Accepts (test) | Rejects (test) |
|---|---|---|---|
| A session is required | route wrapper | any role (`shows a member the boards of every team, by name without regard to case`) | no session: 401 (`requires a session`, for the list and for create; `answers no session with 401`) |
| Any role sees every board, also a closed one | permissions | `shows a … the boards of every team, by name without regard to case` and `lets a … open a closed board of another team`, for each role | |
| Admins create boards for any team, team leads for their own | service (`assertCanOnTeam`) | `answers a admin with 201 on their own team and 201 on another`, `answers a team_lead with 201 on their own team and 403 on another` | `answers a member with 403 on their own team and 403 on another`, and the same for front_desk |
| Role, team and active state are read again when the board is written | service (`lockActor`) | | 403 (`is refused when the lead is moved to another team while the request is in flight`, and the same for "demoted" and "deactivated") |
| `name`: the team name rules, 1-60 characters after trimming | schema (`singleLineName`) | `accepts surrounding spaces, stored trimmed`, `accepts 60 characters`, `accepts Nepali text` | `rejects a missing name with 422`, `rejects a null name with 422`, `rejects a blank name with 422`, `rejects 61 characters with 422`, `rejects a newline inside the name with 422`, `rejects punctuation only with 422` |
| `background`: one of eight colours, green when left out | schema | `accepts the colour …` for each, `is green when no colour is sent` | `rejects an unknown colour with 422`, `rejects a null colour with 422` |
| `teamId`: UUID of an existing team | schema, service | `returns the board and adds the four default lists, with Done marked` | `rejects a missing team with 422`, `rejects a null team with 422`, `rejects a team id that is not a UUID with 422`, `rejects an unknown team with 422` |
| Path `id` is a UUID of an existing board | schema, service | `returns active lists and cards in order, and leaves archived ones out` | `answers an id that is not a UUID with 422`, `answers an unknown id with 404` |
| `includeClosed`: "true" or "false"; closed boards are left out by default | schema | `leaves closed boards out unless asked` | `rejects an includeClosed value other than true or false` |

### Board settings

`PATCH /api/v1/boards/{id}` and `PUT`/`DELETE /api/v1/boards/{id}/star`. Tests are in `tests/integration/board-settings.test.ts`. The rules for `name`, `background` and the path `id` are those of "Boards".

| Rule | Where enforced | Accepts (test) | Rejects (test) |
|---|---|---|---|
| A session is required, `id` is a UUID of an existing board | route wrapper, service | `renames it and returns the board` | `answers no session with 401`, `answers an id that is not a UUID with 422`, `answers an unknown id with 404`, for change, star and unstar |
| Admins change every board, team leads their own team's | service (`assertCanOnTeam`) | `answers a admin with 200 on their own team and 200 on another`, `answers a team_lead with 200 on their own team and 403 on another` | the same test for member and front_desk: 403 |
| Role, team and active state are read again when the change is written | service (`lockActor`) | | 403 (`is refused when the lead is demoted while the request is in flight`, `refuses to star when the person is deactivated while the request is in flight`, and the same for "unstar") |
| At least one known field | schema | `changes the colour` | `rejects an empty body with 422`, `rejects only unknown fields with 422` |
| `name`, `background`: as when creating | schema | `accepts a name of 60 characters and every colour` | `rejects a null name with 422`, `rejects a blank name with 422`, `rejects 61 characters with 422`, `rejects an unknown colour with 422`, `rejects a null colour with 422` |
| `closed`: true or false | schema | `closes and reopens it` | `rejects a closed value that is text with 422`, `rejects a null closed value with 422` |
| A closed board changes only when the same request reopens it | service (`assertOpen`) | `can be renamed and reopened in one request`, `keeps the first date when it is closed again` | 409 (`answers a new name with 409`, `answers a new colour with 409`, `answers a new name with closed: true with 409`) |
| 403 comes before 409 | service | | `answers someone who may not change it with 403, not 409` |
| A request that changes nothing writes nothing | service | `writes nothing when nothing changes` | |
| Any role may star any board, also a closed one and also twice | permissions, service | `lets a … star and unstar a closed board of another team, also twice`, for each role | |

### Lists

`POST /api/v1/boards/{id}/columns` and `PATCH /api/v1/columns/{id}`. Tests are in `tests/integration/columns.test.ts`. "Both" means the test runs for creating and for changing.

| Rule | Where enforced | Accepts (test) | Rejects (test) |
|---|---|---|---|
| A session is required, `id` is a UUID of an existing board or list | route wrapper, service | `adds it at the end and returns it`, `renames it and sets its limit` | both: `answers no session with 401`, `answers an id that is not a UUID with 422`, `answers an unknown id with 404` |
| Admins manage every board's lists, team leads their own team's | service (`assertCanOnTeam`) | both: `asks a … for the right team`, for each role | the same test: 403 |
| Role, team and active state are read again when the change is written | service (`lockActor`) | | both: `is refused when the lead is demoted while the request is in flight` |
| A closed board's lists do not change; 403 comes before 409 | service (`assertOpen`) | | both: `answers 409 on a closed board, but 403 to someone who may not change it` |
| `name`: one line, 1–60 characters after trimming. Names may repeat | schema (`singleLineName`) | `works on a board without lists, and accepts 60 characters and a name that is taken` | both: `rejects a blank name with 422`, `rejects 61 characters with 422`, `rejects two lines with 422`; `rejects a null name with 422` |
| `wipLimit`: whole number 1–999, or null for none | schema, database check | `accepts the limit 1`, `999`, `null` | `rejects a limit of 0 with 422`, `1000`, `1.5`, `a limit that is text` |
| `archived`: true or false | schema | `archives a list that has only archived cards` | `rejects an archived value that is text with 422`, `rejects a null archived value with 422` |
| At least one known field when changing | schema | `renames it and sets its limit` | `rejects an empty body with 422`, `rejects only unknown fields with 422` |
| A list with active cards is not archived | service | `archives a list that has only archived cards` | 409 (`refuses a list with an active card, and leaves out the other changes too`) |
| The Done list is not archived | service | | 409 (`refuses the Done list`) |
| A new or restored list goes to the end, and no two lists share a place | service (`lastPosition`, `lockBoard`) | `restores it at the end`, `gives two lists created at once different places`, `renumbers the lists when the keys have grown too long` | |
| A request that changes nothing writes nothing | service | `writes nothing when nothing changes` | |

An archived list can still be renamed and given a limit.

### List order and the Done marker

`PATCH /api/v1/columns/{id}/move` and `POST /api/v1/columns/{id}/make-done`. Tests are in `tests/integration/column-order.test.ts`. "Both" means the test runs for moving and for marking.

| Rule | Where enforced | Accepts (test) | Rejects (test) |
|---|---|---|---|
| A session is required, `id` is a UUID of an existing list | route wrapper, service | `moves it to the front` | both: `answers no session with 401`, `answers an id that is not a UUID with 422`, `answers an unknown id with 404` |
| Admins manage every board's lists, team leads their own team's | service (`assertCanOnTeam`) | both: `answers a … on their own team and … on another`, for each role | the same test: 403 |
| Role, team and active state are read again when the change is written | service (`lockActor`) | | both: `is refused when the lead is demoted while the request is in flight` |
| A closed board's lists do not change; 403 comes before 409 | service (`assertOpen`) | | both: `answers 409 on a closed board, but 403 to someone who may not change it` |
| An archived list is not moved or marked | service (`assertActive`) | | both: `answers 409 for an archived list` |
| `afterColumnId` is required: a UUID, or null for the first place | schema | `moves it to the front` | `rejects no place with 422`, `rejects a place that is not a UUID with 422` |
| `afterColumnId` is another active list of the same board | service (`placeAfter`) | `moves it to the middle`, `moves it to the end` | `rejects a place that is not another active list of the board with 422` |
| No two active lists share a place | service (`lockBoard`) | `gives two lists moved to one place at once different keys` | |
| A board keeps exactly one Done list | service, unique index | `leaves one Done list after two requests at once` | |
| Cards are completed while their list is the Done list, archived cards too. Their `version` stays | service | `marks the list, completes its cards and reopens those of the old one, archived ones too` | |
| A request that changes nothing writes nothing | service | `writes nothing when it is already there`, `writes nothing when the list is already Done` | |

### Cards

`POST /api/v1/columns/{id}/cards`, `GET` and `PATCH /api/v1/cards/{id}`. Tests are in `tests/integration/cards.test.ts`. "Both" means the test runs for creating and for editing.

| Rule | Where enforced | Accepts (test) | Rejects (test) |
|---|---|---|---|
| A session is required, `id` is a UUID of an existing list or card | route wrapper, service | `adds it at the bottom of the list and records it` | creating, editing and reading: `answers no session with 401`, `answers an id that is not a UUID with 422`, `answers an unknown id with 404` |
| Any role reads every card, also an archived one | permissions | `lets a … read any team's card`, for each role; `answers 409 for an archived card, which can still be read` | |
| Admins create and edit on every board, leads and members on their own team's. Front desk creates on every board and edits none | service (`assertCanOnTeam`) | both: `allows a … what the role may do`, for each role | the same test: 403 |
| Role, team and active state are read again when the change is written | service (`lockActor`) | | both: `is refused when the member changes team while the request is in flight` |
| A closed board's cards do not change; 403 comes before 409 | service (`assertOpen`) | | both: `answers 409 on a closed board, but 403 to someone who may not change it` |
| No card is created in an archived list, and an archived card is not edited | service | | `answers 409 for an archived list`, `answers 409 for an archived card, which can still be read` |
| `title`: one line, 1–200 characters after trimming | schema (`singleLineName`) | `completes a card created in the Done list` (200 characters) | both: `rejects a title that is … with 422` for empty, only spaces, 201 characters, two lines, no letter or number, not text, cut inside an emoji |
| `projectId`: null, or a project of any team that is not archived. Checked only when it changes | service (`assertActiveProject`) | both: `accepts an active project of another team, not an unknown or archived one`; `writes nothing when nothing changes, also when the project was archived since` | the same test, and `is refused when the project is archived while the request is in flight` |
| `version`: whole number from 1, required when editing | schema | `changes title and project, adds one to the version and records both` | `rejects no version with 422`, `rejects version 0 with 422`, `rejects a version that is text with 422` |
| `version` is the current one. The answer to a stale one holds the current card and comes before the project check | service | `accepts one of two edits made at once` | `answers a stale version with 409 and the current card, before it checks the project` |
| At least one field to change | schema | `changes title and project, adds one to the version and records both` | `rejects nothing to change with 422` |
| A card is completed when it is created in the Done list | service | `completes a card created in the Done list` | |
| A new card goes to the bottom, and no two cards share a place | service (`lastPosition`, `lockBoard`) | `gives two cards created at once different places`, `keeps the order when the keys have grown too long` | |
| A request that changes nothing writes nothing | service | `writes nothing when nothing changes, also when the project was archived since` | |

### Moving cards

`PATCH /api/v1/cards/{id}/move`. Tests are in `tests/integration/card-move.test.ts`.

| Rule | Where enforced | Accepts (test) | Rejects (test) |
|---|---|---|---|
| A session is required, `id` is a UUID of an existing card | route wrapper, service | `moves it within its list, adds one to the version and records it` | `answers no session with 401`, `answers an id that is not a UUID with 422`, `answers an unknown id with 404` |
| Admins move cards on every board, leads and members on their own team's | service (`assertCanOnTeam`) | `answers a … on their own team and … on another`, for each role | the same test: 403 |
| Role, team and active state are read again when the change is written | service (`lockActor`) | | `is refused when the member changes team while the request is in flight` |
| A closed board's cards do not move; 403 comes before 409 | service (`assertOpen`) | | `answers 409 on a closed board, but 403 to someone who may not change it` |
| An archived card is not moved | service (`assertNotArchived`) | | `answers 409 for an archived card` |
| `version`, `columnId` and `afterCardId` are required; `afterCardId` may be null for the top | schema | `moves it to the top and to the bottom` | `rejects a missing or wrong … with 422`, for each |
| `version` is the current one, checked before the place | service (`assertCurrent`) | `accepts one of two moves of the same card at once` | `answers a stale version with 409 and the current card, before it checks the place` |
| `columnId` is an active list of the same board | service | `moves it into an empty list` | `rejects a list that is not an active list of the board with 422` |
| `afterCardId` is another active card of that list | service (`placeAfter`) | `moves it to the top and to the bottom` | `rejects a place that is not another active card of the list with 422` |
| A card is completed while it is in the Done list | service | `completes it in the Done list and reopens it outside`, `keeps the date when it moves within the Done list` | |
| No two active cards of a list share a place | service (`lockBoard`) | `gives two cards moved to one place at once different keys`, `keeps the order, and the other cards' versions, when the keys have grown too long` | |
| A request that changes nothing writes nothing | service | `writes nothing when it is already there` | |

### Archiving cards

`archived` in `PATCH /api/v1/cards/{id}`, and `GET /api/v1/boards/{id}/archived`. Tests are in `tests/integration/card-archive.test.ts`. The rules for the other card fields are under "Cards".

| Rule | Where enforced | Accepts (test) | Rejects (test) |
|---|---|---|---|
| `archived` is true or false | schema | `archives it, which takes it off the board`, `restores it at the bottom of its list` | `rejects the archived value … with 422` for text and null |
| Admins archive and restore on every board, leads on their own team's, members and front desk nowhere. A request that also edits needs both permissions | service (`assertCanOnTeam`) | `answers a … on their own team and … on another`, for each role | the same test: 403 |
| Role, team and active state are read again when the change is written | service (`lockActor`) | | `is refused when the lead is demoted while the request is in flight` |
| A closed board's cards do not change; 403 comes before 409 | service (`assertOpen`) | | `answers 409 on a closed board, but 403 to someone who may not archive` |
| `version` is the current one | service (`assertCurrent`) | `archives it, which takes it off the board` | `answers a stale version with 409 and the current card` |
| An archived card is edited only by the request that restores it | service (`assertNotArchived`) | `can restore and rename it in one request, and rename and archive it` | `answers 409 to a change of an archived card` |
| A card is not restored into an archived list | service | `restores it at the bottom of its list` | `answers 409 when its list is archived` |
| No two active cards of a list share a place | service (`lastPosition`, `lockBoard`) | `gives two cards restored at once different places` | |
| A restored card keeps its completion date | service | `keeps the completion date of a card restored into Done` | |
| A request that changes nothing writes nothing | service | `writes nothing when nothing changes, and keeps the first date` | |
| Any signed-in user reads the archive of any board, also a closed one | route wrapper, service | `lets a … see the archive of another team's closed board`, for each role; `returns archived lists and cards only, newest first` | `answers no session with 401`, `answers an id that is not a UUID with 422`, `answers an unknown id with 404` |

### First admin

`pnpm create-admin --email <email> --name <name>`, run on the server. It writes to the database without the API, so it applies these rules itself; a run that breaks one exits with code 1 and creates no user. The account is an active admin with no team. Tests are in `tests/integration/create-admin.test.ts`, which runs the script as a child process.

| Rule | Where enforced | Positive test | Negative test |
|---|---|---|---|
| `--email` and `--name` are both required, otherwise the usage text | script | both given (`creates an active admin with no team who can sign in`) | `shows the usage when --email is missing`, `shows the usage when --name is missing` |
| Only `--email` and `--name` are accepted. A stray argument or an unknown option shows the usage text, which repeats nothing that was typed | script | both given (`creates an active admin with no team who can sign in`) | `shows the usage for a stray argument without repeating it`, `shows the usage for an unknown option without repeating it` |
| `email`: a valid address of at most 254 characters, trimmed, stored in lower case | script | " Admin@Example.com " stored as "admin@example.com" (`creates an active admin with no team who can sign in`); 254 characters (`accepts an email of 254 characters`) | "not-an-email" (`rejects an address that is not an email`), 255 characters (`rejects an email of 255 characters`) |
| `email` has no account yet, ignoring case, also when one appears during the run; the existing user and password are not changed | script, unique constraint on `users.email` | new address (`creates an active admin with no team who can sign in`) | `refuses an email that already has an account`, `refuses an email that differs only in case from an account`, `reports an account that appears while it is being created` |
| `name`: the same rule as a user's name in the API | script (`singleLineName(80)`) | 80 characters (`accepts a name of 80 characters`); "  Dev Admin  " stored as "Dev Admin" (`removes the spaces around the name`) | `rejects a blank name`, `rejects a name of 81 characters`, `rejects a name with a line break` |
| `password`: 10 to 128 characters | script, credentials | `accepts a password of 10 characters`, `accepts a password of 128 characters` | `rejects a password of 9 characters`, `rejects a password of 129 characters` |
| The password comes from `ADMIN_PASSWORD`, or is typed at a terminal prompt that does not show it. Without either, the script does not wait | script | `ADMIN_PASSWORD` set (`creates an active admin with no team who can sign in`); the prompt is checked by hand | no terminal and no `ADMIN_PASSWORD` (`asks for ADMIN_PASSWORD instead of waiting when there is no terminal`) |

### Error logging

A database or queue error can carry query values: password hashes, session tokens, addresses and invite links. Only the message, code and stack of the driver's error are logged, never the error object or Drizzle's own message.

| Rule | Where enforced | Test |
|---|---|---|
| Unexpected errors in `/api/v1` routes | `errorResponse`, `errorSummary` | `tests/unit/http/errors.test.ts` (`logs a database error without its query parameters`), `tests/integration/error-summary.test.ts` (`keeps a stack that shows the calling line and no query values`) |
| Errors under `/api/auth` and in session reads | Better Auth settings (`onAPIError.throw`, `logger.log`), the auth route | `tests/integration/auth-logging.test.ts` (`keeps the password hash and reset token out of a failed password reset`, `keeps the session token out of a failed sign-in`, `keeps the email address out of a sign-in that cannot look the user up`, `keeps the session token out of a failed GET /api/auth/get-session`, `keeps the session token out of a failed GET /api/v1/me`, `summarises errors that are nested inside another log argument`) |
| Text from a request in Better Auth's log lines: control characters are replaced and it is cut to 300 characters | Better Auth settings (`logger.log`) | `tests/integration/auth-logging.test.ts` (`cannot start a new line, send terminal codes or fill the log`, `is also cleaned inside an object`) |
| Errors in the create-admin script | `errorSummary` | `tests/integration/create-admin.test.ts` (`keeps the password and its hash out of the output when the insert fails`) |
| Ordinary Better Auth errors keep their status and body | the auth route | `tests/integration/auth-logging.test.ts` (`answers a wrong password with 401 and logs no error`, `answers too many sign-ins with 429`, `answers an unknown reset token with 400`) |
