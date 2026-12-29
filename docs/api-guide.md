# Team Board API guide (for the Flutter apps)

This guide is for the mobile and desktop apps. The full list of fields and responses is in the OpenAPI file. This guide covers the rules that the file does not show.

## Addresses

Ask the server developer for the address of the test server and for test accounts.

| Path | What |
|---|---|
| `/api/v1/...` | The API |
| `/api/auth/...` | Sign in, sign out, password reset |
| `/api/v1/openapi.json` | OpenAPI contract, no login needed. The same file is [openapi/openapi.json](../openapi/openapi.json) |
| `/api/v1/docs` | The contract as a web page |

## Generate the Dart client

You need Java for the generator.

```bash
npx @openapitools/openapi-generator-cli@2.45.0 version-manager set 7.29.0

npx @openapitools/openapi-generator-cli@2.45.0 generate \
  -i https://test-server.example.com/api/v1/openapi.json \
  -g dart-dio \
  -o packages/openapi

cd packages/openapi
dart pub get
dart run build_runner build
```

- The first command writes `openapitools.json`, which pins the generator version. Commit it.
- The last step is required. Without it the package does not compile.
- The contract has no server address. Pass yours: `Openapi(basePathOverride: 'https://test-server.example.com')`.
- After sign-in, call `setBearerAuth('bearerAuth', token)`.
- The sign-in, sign-out and password reset calls are **not** in the OpenAPI file. Write them by hand.

Generate again when the contract changes. We do not plan breaking changes in `/api/v1`. CI checks every pull request on the server for them.

## Sign in

1. `POST /api/auth/sign-in/email` with `{ "email": "...", "password": "..." }`.
2. On 200, read the **`set-auth-token`** response header. Save it with `flutter_secure_storage`.
3. Send `Authorization: Bearer <token>` on every later request.
4. Call `GET /api/v1/me` to get the current user.

Do **not** use the `token` field in the response body. The server refuses it.

Do not keep cookies, and do not send an `Origin` header. The server can answer 403 if you do.

Flutter web is not supported: the server sends no CORS headers.

### Sign-in errors

| Status | `code` | Cause |
|---|---|---|
| 400 | `INVALID_EMAIL`, `VALIDATION_ERROR`, `PASSWORD_TOO_LONG`, `BAD_REQUEST` | Bad email, missing field, password over 128 characters, or bad JSON |
| 401 | `INVALID_EMAIL_OR_PASSWORD` | Wrong email or password |
| 401 | `FAILED_TO_CREATE_SESSION` | Right password, but the account is deactivated |
| 403 | `INVALID_ORIGIN`, `MISSING_OR_NULL_ORIGIN` | A cookie without an `Origin` header, or a foreign `Origin` header |
| 413 | see below | The body is over 64 KB |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | The body was not sent as JSON |
| 429 | none | Too many attempts |
| 500 | do not rely on it | Server error |

**For every 401 at sign-in, show the same message: "Email or password is incorrect."** Do not depend on `FAILED_TO_CREATE_SESSION`. It may change.

Errors under `/api/auth` look like `{ "message": "...", "code": "..." }`. `code` can be missing. This is not the `/api/v1` format. Only 413 and 500 use the `/api/v1` format there.

### How long the token works

- A session lasts **7 days**.
- Using it extends it. When you use the token more than one day after the last extension, the session gets 7 new days.
- So the user signs in again only after about a week without using the app.
- **The token string never changes.** Save it once, at sign-in. You do not need to read `set-auth-token` again.
- Each sign-in makes a new session. Other devices stay signed in.

A session ends early when:

| Event | Which sessions end |
|---|---|
| Sign-out | Only this one |
| The user resets the password | All of the user's sessions |
| An admin deactivates the user | All of the user's sessions. Reactivating does not bring them back |

A change of role or team does not end a session. Call `GET /api/v1/me` to see the new values.

When `/api/v1` answers 401, delete the token and show the sign-in screen.

### Sign out

`POST /api/auth/sign-out` with the bearer header and the body `{}`. Then delete the token.

Do not send `Content-Type: application/json` with an empty body: the answer is 400 and the session stays.

Sign-out answers 200 even if the token is already dead.

### Other calls under `/api/auth`

Only these exist: `sign-in/email`, `sign-out`, `get-session`, `request-password-reset` and `reset-password`. Others answer 404. The apps do not need `get-session`. To change the profile, use `PATCH /api/v1/me`.

## Examples

Replace the host, email and password with yours.

### Sign in

`-i` prints the response headers.

```bash
curl -i https://test-server.example.com/api/auth/sign-in/email \
  -H 'Content-Type: application/json' \
  -d '{"email":"you@example.com","password":"your-password"}'
```

Response (shortened):

```http
HTTP/1.1 200 OK
set-auth-token: <your-token>

{"redirect":false,"token":"<do-not-use>","user":{"name":"Example Member","email":"you@example.com", ...}}
```

### The current user

Copy the value of `set-auth-token`:

```bash
TOKEN='<your-token>'

curl https://test-server.example.com/api/v1/me \
  -H "Authorization: Bearer $TOKEN"
```

```json
{"user":{"id":"00000000-0000-4000-8000-000000000001","name":"Example Member","email":"you@example.com","role":"member","teamId":"00000000-0000-4000-8000-000000000002","active":true,"image":null,"timeZone":null}}
```

### A validation error

```bash
curl -X PATCH https://test-server.example.com/api/v1/me \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"timeZone":"+05:45"}'
```

Status 422:

```json
{"error":{"code":"VALIDATION_FAILED","message":"Some fields are invalid","details":{"issues":[{"path":"timeZone","message":"Unknown time zone"}]}}}
```

### Sign out

```bash
curl -X POST https://test-server.example.com/api/auth/sign-out \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{}'
```

```json
{"success":true}
```

## Password reset

1. `POST /api/auth/request-password-reset` with `{ "email": "...", "redirectTo": "/reset-password" }`.
2. The answer is 200 whether or not the email has an account.
3. The user gets an email with a link. It works for 1 hour. The new password is entered on the web page. After that, the user's other reset links stop working.

**Always send `redirectTo`, with exactly this value.** Without it the answer is still 200, but the link in the email does not work.

## Accept an invite

An invite email links to the web page `/invite/<token>`. The link works for 7 days. A new invite for the same email replaces the old one. If the app opens this link:

1. `POST /api/v1/invites/accept` with `{ "token": "<token>", "name": "...", "password": "..." }`.
2. On 201, sign in with the email from the response and the new password.

Errors: 404 (link wrong, used or expired), 409 (the email already has an account), 413 (body over 64 KB), 422 (bad fields), 429 (too many attempts).

## Errors under `/api/v1`

```json
{ "error": { "code": "FORBIDDEN", "message": "You don't have permission to do this", "details": {} } }
```

| Status | `code` | Meaning |
|---|---|---|
| 401 | `UNAUTHENTICATED` | No valid token |
| 403 | `FORBIDDEN` | Signed in but not allowed. Also a request with a foreign `Origin` header and no bearer token |
| 404 | `NOT_FOUND` | It does not exist |
| 409 | `CONFLICT` | It clashes with existing data, for example a team name that is taken |
| 413 | `PAYLOAD_TOO_LARGE` | The body is over 64 KB |
| 422 | `VALIDATION_FAILED` | Bad input |
| 429 | `RATE_LIMITED` | Too many attempts. Only `invites/accept` does this |
| 500 | `INTERNAL` | Server error |

For 422, `details.issues` is usually a list of `{ "path": "...", "message": "..." }`. `path` is the field name, or `""` for the whole body. `details` is empty when the body is not JSON, and when admins try to change their own role or deactivate themselves. Then show `message`.

**The body is not always JSON.** An unknown path gives an HTML 404 page, a wrong method gives an empty 405, and the proxy in front of the server can send HTML errors. Check the status first.

`GET /api/v1/health` is different: it answers `{"status":"ok"}` (200) or `{"status":"unavailable"}` (503).

## Too many requests (429)

No response has a `Retry-After` header.

| Call | Limit | 429 response |
|---|---|---|
| Sign-in, per email and IP address | 10 failures in 15 minutes. A successful sign-in or password reset from that address clears the count | `message` only |
| Sign-in, per email from all addresses | 50 failures in 15 minutes. A password reset clears the count | `message` only |
| Sign-in, per IP address | 30 requests. The count clears after 60 seconds without one | `message`, and an `X-Retry-After` header (seconds) |
| Password reset request, per email and IP address | 3 in 15 minutes | `message` only |
| Password reset request, per email from all addresses | 10 in 15 minutes | `message` only |
| Password reset request, per IP address | 10 requests. The count clears after 5 minutes without one | `message`, and an `X-Retry-After` header |
| `invites/accept`, per IP address | 60 in 15 minutes | `/api/v1` format with `details.retryAfterSeconds` |

The other `/api/auth` calls have higher limits per IP address. People in one office can share one IP address. An IPv6 address counts as its /64 network.

## Field rules

**Names** (user, team, project, client, board): spaces at both ends are removed. One line, no tabs or other control characters (this includes U+2028, U+2029 and the characters that change the text direction, such as U+202E and U+200F), at least one letter or number. Any language is fine.

| Field | Maximum length |
|---|---|
| Team `name` | 60 |
| Board `name` | 60 |
| User `name` | 80 |
| Project `name`, `clientName` | 100 |

Lengths count like Dart's `String.length`.

- **Password:** 10 to 128 characters.
- **Email:** at most 254 characters in an invite. Capital letters do not matter.
- **Team:** `team_lead` and `member` need a `teamId`, in an invite and when an admin changes a user's role or team.
- **`teamId`** must be an existing team.
- **Board `background`** is a colour name: `green` (default), `blue`, `teal`, `purple`, `pink`, `orange`, `red` or `grey`. The shades are in the [design guide](design-guide.md).
- **`defaultAssigneeId`** must be an active user. `null` means nobody. A project keeps its assignee when that user is deactivated, and sending the same id again gives 422. In a `PATCH`, send this field only when the user changes it.
- **`PATCH` bodies** need at least one known field. Unknown fields are ignored.
- **`timeZone`** is an IANA name, for example `Asia/Kathmandu`. Offsets such as `+05:45` are refused. The server stores the text as you send it, so use the exact name. `null` in a response means "not set". You cannot send `null`.
- Admins cannot change their own role or deactivate themselves.

## Roles

`admin`, `team_lead`, `member`, `front_desk`. Hide the actions that a role cannot do. The server still checks every request.

## Endpoints now

| Method and path | Who |
|---|---|
| `GET /api/v1/health` | public |
| `GET /api/v1/me` | signed in |
| `PATCH /api/v1/me` | signed in |
| `GET /api/v1/users` | signed in. `?includeInactive=true`: admin |
| `PATCH /api/v1/users/{id}` | admin |
| `GET /api/v1/teams` | signed in |
| `POST /api/v1/teams` | admin |
| `PATCH /api/v1/teams/{id}` | admin |
| `GET /api/v1/projects` | signed in. `?includeArchived=true` adds archived ones |
| `POST /api/v1/projects` | admin |
| `PATCH /api/v1/projects/{id}` | admin |
| `GET /api/v1/invites` | admin |
| `POST /api/v1/invites` | admin |
| `DELETE /api/v1/invites/{id}` | admin |
| `POST /api/v1/invites/accept` | public |
| `GET /api/v1/boards` | signed in. `?includeClosed=true` adds closed ones |
| `POST /api/v1/boards` | admin; a team lead for their own team |
| `GET /api/v1/boards/{id}` | signed in, also for a closed board |
| `GET /api/v1/boards/{id}/archived` | signed in, also for a closed board |
| `PATCH /api/v1/boards/{id}` | admin; a team lead for their own team |
| `PUT`, `DELETE /api/v1/boards/{id}/star` | signed in, also for a closed board |
| `POST /api/v1/boards/{id}/columns` | admin; a team lead for their own team |
| `PATCH /api/v1/columns/{id}` | admin; a team lead for their own team |
| `PATCH /api/v1/columns/{id}/move` | admin; a team lead for their own team |
| `POST /api/v1/columns/{id}/make-done` | admin; a team lead for their own team |
| `POST /api/v1/columns/{id}/cards` | admin and front desk; a team lead or member for their own team |
| `GET /api/v1/cards/{id}` | signed in, also for an archived card |
| `PATCH /api/v1/cards/{id}` | admin; a team lead or member for their own team. `archived`: admin; a team lead for their own team |
| `PATCH /api/v1/cards/{id}/move` | admin; a team lead or member for their own team |

Lists return everything. There are no pages yet. Users, teams, projects and boards are sorted by name without regard to upper and lower case, projects by client name first.

## Boards

- Everyone sees the boards of every team. Two boards can have the same name.
- A new board has four lists: To Do, In Progress, Review and Done. One list has `isDone: true`. Use this field and not the name, because lists can be renamed.
- `GET /api/v1/boards/{id}` answers `{ board, columns, cards }`. Archived lists and cards are left out. Both arrays are already in display order, so keep that order and group the cards by `columnId`.
- `GET /api/v1/boards/{id}/archived` answers `{ columns, cards }`: only what is archived, the last archived first. The list of an archived card can be active, and is then not in `columns`.
- `starred` is about the signed-in user only. Starring twice, or removing a star that is not there, also answers 204.
- `PATCH /api/v1/boards/{id}` takes `name`, `background` and `closed`. Send only what changes.
- A closed board can be opened and starred, but a change to it answers 409. Reopen it with `closed: false`; other fields may be in the same request.

### Lists

- The API calls a list a `column`. A new or restored list goes to the end of the board.
- `PATCH /api/v1/columns/{id}` takes `name`, `wipLimit` and `archived`. `wipLimit` is 1 to 999, or null for no limit. The API lets a list go over its limit, so only show a warning.
- Archiving answers 409 for the Done list and for a list that still has active cards. Show the message from the answer.
- To move a list, send `afterColumnId`: the list it comes after, or null for the first place.
- `POST /api/v1/columns/{id}/make-done` moves the Done marker to this list. Its cards get a `completedAt` date and the cards of the old Done list lose theirs, without a new `version`. Load the board again afterwards.

### Cards

- `POST /api/v1/columns/{id}/cards` takes `title` and, if there is one, `projectId`. The card goes to the bottom of the list. The project can belong to any team but must not be archived.
- `PATCH /api/v1/cards/{id}` takes `version` and what changes: `title`, `projectId` (null removes it), `archived`. Send the `version` you last received. Each change adds 1 to it.
- `PATCH /api/v1/cards/{id}/move` takes `version`, `columnId` (the list it goes to, also when that is its own list) and `afterCardId` (the card it comes after, or null for the top). It sets `completedAt` in the Done list and clears it elsewhere. A card that is already there keeps its `version`.
- A restored card goes to the bottom of its list. If that list is archived the answer is 409: restore the list first. An archived card cannot be changed, except in the request that restores it.
- 409 with `details.card` means that someone else changed the card first. Show that card and let the user try again. Other 409 answers have no `details.card`: the board is closed, or the card or list is archived.

Live events and push notifications come in M4.

## Asking for API changes

Send the server developer the screen, the data you need, and an example request and response.
