# Auth API

**Blueprint:** `auth_bp` · **Prefix:** `/api/auth` · **Source:**
`api/auth_api/routes/auth_routes.py`

Identity endpoints: session login/logout, the current-user profile, admin user management,
and the OTP password-reset flow. Most routes use the `@token_required` decorator (injects
`current_user`); the public ones (login, OTP flow) do not. For the mechanics see
[Authentication & RBAC](/backend/authentication).

## Session

### `POST /login`

Authenticate with email + password. On success, signs an 8-hour JWT and sets it as the
HttpOnly `token` cookie (also returns it in the body).

```json
// request
{ "email": "agent@org.com", "password": "•••" }

// 200
{ "message": "Login successful!", "status": "success", "token": "<jwt>" }
```

| Response | When |
| --- | --- |
| `200` | Valid credentials. `Set-Cookie: token=…` issued. |
| `401` | Invalid credentials. |
| `403` | `user.is_active == false` (account disabled). |

> [!WARNING]
> An unknown email currently raises a `500` (the handler reads `user.id` before the
> existence check). See [Known Issues](/backend/known-issues#login-assumes-the-user-exists).

### `POST /logout`

Clears the `token` cookie (`expires=0`). No auth required. The session is cookie-only, so
this is the authoritative logout.

### `GET /me` 🔒

Returns the current user with org, role, and group membership — the call the frontend's
auth store uses to bootstrap a session.

```json
{
  "id": 7, "name": "Asha", "email": "asha@org.com",
  "timezone": "Europe/London", "role": "agent", "org_id": 1,
  "groups": [{ "id": 3, "is_leader": true }]
}
```

### `PATCH /me` 🔒

Update profile fields. Only `timezone` is whitelisted (other keys are ignored).

```json
// request → 200
{ "timezone": "Asia/Kolkata" }
```

### `GET /dashboard` 🔒

Minimal welcome payload (`id`, `name`, `email`). Used as a lightweight auth probe.

### `GET /user` 🔒

Returns `id`, `email`, `name`, `signature_url` wrapped as `{ "user": …, "status": "success" }`.

## User management (admin)

### `POST /signup` 🔒 (admin/superadmin)

Creates a user **within the caller's org** and assigns a role. The caller must be
`admin`/`superadmin` (checked against their own `UserOrg` role), or the route returns 403.

```json
// request
{ "name": "New Hire", "email": "n@org.com", "number": "•••",
  "password": "•••", "role": "agent" }   // role defaults to "end_user"
```

| Response | When |
| --- | --- |
| `201` | Created (new `User` + `UserOrg` in the caller's org). |
| `400` | Email or phone already exists. |
| `403` | Caller is not admin/superadmin. |

### `GET /users` 🔒 (admin/superadmin)

Every user in the caller's org, active **and** inactive, for Admin Settings:
`[{ id, name, email, number, role, is_active }]`. The assignee pickers use the active-only
`GET /api/tickets/users` instead.

### `PATCH /users/<user_id>` 🔒 (admin/superadmin) {#patch-users}

Edits a user in the caller's org. Send only the fields that change:

```json
{ "name": "Asha Rao", "email": "asha@org.com", "number": "07123 456789",
  "role": "admin", "password": "•••" }
```

- `name` is required if sent (up to 100 characters). `email` must look like an address and
  be unique (case-insensitive). `number` must be unique; an empty value removes it.
- `role` is one of `end_user`, `agent`, `admin`, `superadmin`. It takes effect on the user's
  next request, because roles are read from `user_orgs` on every request.
- `password` sets a new password (8–72 characters; bcrypt's limit). A blank value leaves it
  unchanged. Existing sessions are **not** signed out.
- **Nobody** can change their own role (so an org always keeps an admin) or set their own
  password here (use *Forgot password*).
- Only a **superadmin** can edit a superadmin or make someone one.
- Role changes and password resets are written to the app log with both user ids.

| Response | When |
| --- | --- |
| `200` | Saved; returns the user as in `GET /users`. |
| `400` | Invalid value, own role or own password. Nothing is saved. |
| `403` | Caller not admin/superadmin, or the superadmin rules above. |
| `404` | User not in the caller's org. |
| `409` | Email or phone number already used by someone else. |

### `DELETE /users/<user_id>` 🔒 (admin/superadmin)

**Soft-deactivates** a user (`is_active = false`) and safely re-homes their work in one
transaction. The request body is required:

```json
{
  "reassign": { "type": "user" | "group", "id": 12 },
  "mailbox_action": "disable" | "transfer"
}
```

What it does:

1. **Reassigns open tickets** — to a user (sets `assignee_id`, clears `group_id`) or to a
   group (sets `group_id`, clears `assignee_id`). Closed tickets are left alone.
2. **Handles the user's personal mailboxes** — `disable` turns them off; `transfer` makes
   them org mailboxes (`owner_user_id = null`, re-homed to the admin's org).
3. **Removes group memberships** and flips `is_active` to false.

| Response | When |
| --- | --- |
| `200` | Deactivated. |
| `400` | Missing `reassign`, invalid `mailbox_action`, or self-deactivation attempt. |
| `403` | Caller not admin/superadmin. |
| `500` | Any failure (transaction rolled back). |

## Password reset (OTP)

A self-service flow backed by `public.password_resets`:

| Endpoint | Auth | Behavior |
| --- | --- | --- |
| `POST /forgot-password` | public | Generates a 6-digit OTP (10-min expiry), stores it, deletes prior unused OTPs, and emails it via **Mailgun** (EU endpoint). Always returns success when the email exists; 404 if not. |
| `POST /verify-otp` | public | Validates `{ email, otp }` against the latest unused, unexpired OTP. Does not consume it. |
| `POST /reset-password` | public | With `{ email, otp, new_password }`, sets a new bcrypt hash and marks the OTP `used`. |

```json
// POST /forgot-password
{ "email": "asha@org.com" }   // → { "message": "OTP sent to your email", "status": "success" }
```

> [!CAUTION]
> Two handlers are registered for `POST /reset-password`: the public OTP version
> (`reset_password_with_otp`) and an admin "force reset another user" version
> (`reset_password`, which expects `{ user_id, new_password }` and an admin caller). Flask
> dispatches the **first-registered** rule, so the OTP version wins and the admin
> force-reset variant is effectively unreachable at this path. See
> [Known Issues](/backend/known-issues#duplicate-reset-password-route).

## Notes on auth context

`@token_required` reads the `token` cookie **or** `Authorization: Bearer <token>`, so these
endpoints work from non-browser clients too. The decorator returns JSON error envelopes
(`{"message", "status"}`) — distinct from the `abort()`-style errors used by the ticketing
endpoints. See [Architecture → two auth paths](/backend/architecture#two-auth-paths).
