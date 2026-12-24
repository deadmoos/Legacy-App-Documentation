# Google Drive API

Blueprints in `api/drive_api/routes/drive_routes.py`: `drive_bp` at **`/api/drive`** and
`ticket_drive_bp` at **`/api/tickets`**. All routes need a session (🔒). See
[Google Drive Export](/modules/google-drive) for the feature itself.

**Who:** "Drive users" are `admin` and `superadmin`, plus any staff role listed in
`DRIVE_EXPORT_ROLES` (only `agent` is accepted). `end_user` is always refused. Ticket routes
also require that the caller can see the ticket (`404` otherwise).

**Errors** return `{ "error": "<message>", "code": "<reason>", "failure_class": "<class>" }`.
Drive routes never return `401` for a Google problem, because the frontend treats `401` as
"signed out".

| `failure_class` | HTTP |
| --- | --- |
| `not_configured`, `transient` | 503 |
| `not_connected`, `auth`, `storage`, `missing_source`, `changed_source`, `integrity` | 409 |
| `permission`, `invalid_destination`, `too_large` | 422 |

## Connection

| Route | Who | Purpose |
| --- | --- | --- |
| `GET /api/drive/connection` | any staff | `{ configured, enabled, status }`; admins also get `account`, `connected_at`. `enabled` is false for staff outside the pilot. `status`: `connected`, `needs_reconnect` or `not_connected`. |
| `POST /api/drive/connect` | admin | Starts Google sign-in; returns `{ url }` to send the browser to. |
| `GET /api/drive/callback` | admin (browser) | Google's redirect. Always redirects to `/dashboard/admin-settings?drive=<result>` (`connected`, `wrong_account`, `missing_scope`, `cancelled`…). |
| `DELETE /api/drive/connection` | admin | Disconnects and tries to revoke Google's access. Returns `google_revoked`. |

## Folders

| Route | Purpose |
| --- | --- |
| `GET /api/drive/folders?parent=<id>` | Folders inside `parent` (default: the approved root). |
| `GET /api/drive/folders?search=<text>` | Folders under the approved root whose name matches (up to 100 characters). |

Both return a page of folders and a `next_page_token`; pass it back as `page_token` for more.
| `POST /api/drive/validate-folder` `{ folder_id }` | Checks the folder is inside the approved root and writable. |

## Ticket folder

| Route | Purpose |
| --- | --- |
| `GET /api/tickets/<id>/drive-destination` | The ticket's folder, with its path and whether it is still usable. |
| `PUT /api/tickets/<id>/drive-destination` `{ folder_id }` | Sets or changes it (logged as `drive_folder_changed`). Exports already requested keep their folder. |

## Exports

| Route | Purpose |
| --- | --- |
| `POST /api/tickets/<id>/attachments/<att>/export` `{ folder_id }` | Save to Drive. `folder_id` is the folder the user saw; if the ticket's folder changed meanwhile the request is refused with `destination_changed`. Also the "try again" button: repeating it is harmless. Returns `202` with the export. |
| `POST /api/tickets/<id>/attachments/<att>/exports/<export>/check` | Looks at a saved file in Drive again and updates its `availability`. Never copies anything. |
| `GET /api/tickets/<id>/attachments/export-status` | `{ attachments, destination, connection_status }`; the ticket page polls this. |
| `GET /api/drive/jobs` | admin: exports that need attention or have taken over 15 minutes. |
| `POST /api/drive/jobs/<export>/retry` | admin: queue a stuck export again. |

### Export states

`queued` → `saving` → `saved`, with `retrying` / `verifying` (checking Drive after an
unconfirmed upload) on the way, or `needs_attention` when retries run out or the problem
needs a person. A saved export also has an `availability`: `available`, `changed`,
`trashed`, `moved` or `inaccessible`, set by **Check again** or by a later reuse.

### Refusals worth knowing

| `code` | Meaning |
| --- | --- |
| `no_destination` | The ticket has no folder yet; the UI opens the picker. |
| `destination_outdated` | The ticket's folder is no longer usable; choose another. |
| `destination_changed` | Someone changed the ticket's folder after the page loaded. |
| `existing_copy_changed` / `_trashed` / `_moved` / `_inaccessible` | This folder already had this file, but that copy is no longer intact. Put it right in Drive or choose another folder. |
| `missing_source` / `changed_source` | The S3 original is gone or differs from what was recorded. |
