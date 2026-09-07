# Authentication & RBAC

The backend is the **authoritative** layer for identity and access. The frontend's role
getters only decide what UI to show; every real check lives here. This page covers how a
session is issued, how requests are authenticated, and how role + group rules scope data.

## Login → JWT in a cookie

`POST /api/auth/login` (`auth_routes.py`) verifies the password with **bcrypt** and, on
success, signs a **JWT** and sets it as an HttpOnly cookie:

```python
payload = {
    "user_id": user.id,
    "email": user.email,
    "org_id": user_org.org_id,
    "role": role.key,            # 'end_user' | 'agent' | 'admin' | 'superadmin'
    "group_ids": group_ids,
    "mailbox_ids": mailbox_ids,
    "exp": datetime.utcnow() + timedelta(hours=8),
}
token = jwt.encode(payload, JWT_SECRET_KEY, algorithm="HS256")

response.set_cookie("token", token, httponly=True, samesite="None", secure=True)
```

| Cookie attribute | Value | Effect |
| --- | --- | --- |
| `httponly` | `True` | JavaScript cannot read the token (XSS can't directly exfiltrate it). |
| `secure` | `True` | Sent only over HTTPS. |
| `samesite` | `None` | Sent cross-site — required because the SPA and API are different origins in dev, and proxied in prod. **This makes the app CSRF-relevant** (see below). |
| `exp` | 8 hours | Token lifetime. There is no refresh endpoint; users re-login after expiry. |

The login response **also** returns the raw `token` in its JSON body. The frontend ignores
it (it relies on the cookie), but it is worth knowing it's there.

> [!WARNING]
> `login()` looks up `user_org`/`role`/groups **before** checking that `user` is non-null.
> A login attempt with an unknown email raises an `AttributeError` (500) rather than a clean
> 401. Tracked in [Known Issues](/backend/known-issues#login-assumes-the-user-exists).

## Two auth paths

Routes verify the session in one of two ways. They are functionally similar but **return
different error shapes and different objects** — know which one you're in.

### `@token_required` decorator — `auth_routes.py`

Used by the **auth** and **email** blueprints (`auth`, `email`, `campaign`, `contacts`,
`segments`). Reads the `token` cookie or `Authorization: Bearer`, decodes it, loads the
`User`, and injects it as the first argument:

```python
@token_required
def some_route(current_user):
    ...
```

On failure it returns JSON: `{"message": "...", "status": "error"}` with 401 (missing /
expired / invalid) or 404 (user not found).

### `verify_jwt()` helper — `auth.py`

Used by the **tickets, notes, notifications, groups, mailboxes, and attendance**
blueprints. It re-derives org/role/groups from the database on every call and returns an
**enriched payload dict** (optionally with the `User`):

```python
user, payload = verify_jwt(return_user=True)
# payload = { user_id, email, org_id, role, group_ids, groups[{id,is_leader}], exp }
```

On failure it calls `abort(401 / 404)`, producing Flask's default HTML error response.

> [!NOTE]
> `verify_jwt` rebuilds `exp = utcnow() + 1 hour` inside the returned payload, but that
> value is **never re-signed or used** — it's dead data. The real session lifetime is the
> 8-hour `exp` baked in at login. The payload differs subtly from the login payload too
> (`groups` with leader flags here vs `mailbox_ids` at login). Documented in
> [Known Issues](/backend/known-issues#two-auth-paths-diverge).

Both paths accept the token from **either** the cookie or a bearer header, so the API is
usable from non-browser clients with `Authorization: Bearer <token>`.

## Roles

Four role keys live in `public.roles` and travel in the JWT as `role`:

| Role key | Typical scope |
| --- | --- |
| `superadmin` | Full org access; sees org + personal mailboxes. |
| `admin` | Manage users, groups, org mailboxes, contacts, spam rules; org-wide ticket access. |
| `agent` | Works tickets assigned to them; group leaders also see their group's queue. |
| `end_user` | Sees only their own tickets (as requester/assignee/personal mailbox). |

Authorization in handlers is almost always a **role-key check** plus **org scoping**, via
two small helpers:

```python
# tickets / groups / mailboxes
def is_admin(payload):
    return payload.get("role") in ["admin", "superadmin"]

# attendance
def require_admin(payload):
    if payload.get("role") not in ("admin", "superadmin"):
        abort(403, description="Admin access required")
```

> [!NOTE]
> The `permissions` / `role_permissions` tables exist for fine-grained actions (e.g.
> `ticket.read.own`) but the running code does **not** consult them — it authorizes on the
> role key and group membership. They're schema scaffolding for a future, more granular
> model.

## Ticket visibility

The heart of ticket authorization is `ticket_visibility_filter(payload, relaxed=False)` in
`tickets_api/utils/utils.py`. It returns a **pre-filtered `Ticket` query** that every
ticket-listing endpoint builds on, so visibility is enforced once and consistently.

| Role | Sees |
| --- | --- |
| `admin` / `superadmin` | Tickets on **org mailboxes** (`owner_user_id IS NULL`) + their **own personal** mailboxes + tickets assigned to them. With `relaxed=True` (calendar views only), also other users' personal mailboxes in the org. |
| `agent` **(group leader)** | Their group's tickets (`group_id IN leader_groups`) + tickets assigned to them. |
| `agent` **(member)** | Only tickets explicitly `assignee_id == self`. |
| `end_user` | Tickets where they are the requester (`requester_email == email`), the assignee, or the owner of the ticket's mailbox. |
| anything else | `Ticket.query.filter(False)` — no access. |

Because every list/detail/merge/batch/stats endpoint starts from this filter, a user can
never act on a ticket the filter excludes — even by guessing its id. The `relaxed` flag is
only honored for admins on the calendar endpoints.

## Group leadership

`group_members.is_leader` is the pivot between a plain agent and a queue owner. A leader's
JWT carries `groups: [{id, is_leader}]`; `ticket_visibility_filter` widens their view to
the whole group, and inbound auto-assignment can route a new ticket to the group leader
(see [Email Ingestion → auto-assignment](/backend/email-ingestion#auto-assignment)).

## Mailbox credential encryption

Per-mailbox IMAP/SMTP passwords are encrypted at rest with **Fernet** (symmetric, from
`MAILBOX_ENCRYPTION_KEY`) and stored as `bytea` (`imap_password_enc`, `smtp_password_enc`).
They are decrypted only in-process when polling IMAP or sending via SMTP. Details in
[Mailboxes API](/backend/mailboxes-api#credential-encryption).

## Password reset

A self-service OTP flow lives in `auth_routes.py`: `forgot-password` issues a 6-digit OTP
(10-min expiry, emailed via Mailgun), `verify-otp` checks it, and `reset-password` sets a
new bcrypt hash. Admins can also force-reset another user's password. Full reference in
[Auth API](/backend/auth-api#password-reset-otp).

## Security summary

| Property | Status |
| --- | --- |
| Password storage | ✅ bcrypt (`set_password`/`check_password`) |
| Token in JS-readable storage | ✅ No — HttpOnly cookie |
| Server-side authorization | ✅ Yes — role + org + group enforced per handler |
| Mailbox secrets at rest | ✅ Fernet-encrypted |
| CSRF protection | ❌ No anti-CSRF token; `SameSite=None` cookie + permissive CORS make state-changing requests CSRF-relevant |
| Consistent auth/error contract | ⚠️ Two mechanisms (`token_required` vs `verify_jwt`) with different error shapes |
| Unknown-email login | ⚠️ 500 instead of 401 (see Known Issues) |
| Fine-grained permissions | ⚠️ Tables exist but are unused; authz is role-key based |

These are expanded, with context, in [Known Issues & Gotchas](/backend/known-issues).
