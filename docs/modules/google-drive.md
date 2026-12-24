# Google Drive Export

Staff can copy a ticket attachment into the company's Google Drive with one click. Each
ticket has one Drive folder, chosen once; after that every **Save to Drive** goes there.
The copy is made in the background, checked against the original, and recorded so anyone
can see what was saved, where, by whom and when.

> [!NOTE]
> **Who:** `admin`, `superadmin` and, since 2026-12-24, `agent` (`DRIVE_EXPORT_ROLES=agent`
> on the server; unset it to go back to admins only, no deploy needed). End users never get
> access.

## How it works for staff

1. An admin connects the **company Google account** once, in
   [Admin Settings → Google Drive](/modules/contacts-and-admin#google-drive-tab).
2. On a ticket, the **Drive folder bar** shows the ticket's folder. The first **Save to
   Drive** on a ticket without one opens the folder picker; the file is saved as soon as a
   folder is chosen.
3. Each attachment shows its state: *Queued*, *Saving*, *Retrying*, *Checking*, *Saved* (with
   a link to the file), or *Needs attention*. The page keeps itself up to date.
4. **Save all to Drive (N)** in the folder bar saves every file on the ticket that is not yet
   in its folder and not on its way, one after another. Files that failed keep their own
   *Try again*. With no folder chosen, it opens the picker first. If someone changes the
   ticket's folder meanwhile, it stops.
5. **Check again** looks at a saved file in Drive and reports if it has since been changed,
   moved, put in the bin or can no longer be found. The app never deletes or overwrites Drive
   files.

Only folders inside the **approved root folder** (`GOOGLE_DRIVE_ROOT_FOLDER_ID`) can be used.

## Guarantees

| Property | How |
| --- | --- |
| **Idempotent** | Saving the same file to the same folder twice creates one Drive file. A second ticket asking for the same file reuses it, but only after checking it is still intact in Drive; otherwise it is refused (`existing_copy_<state>`) and logged as `reuse_refused`. |
| **Verified** | The upload's size and MD5 are compared with the S3 original before it counts as saved. |
| **Fail-safe** | Temporary failures retry with backoff (about 10 attempts over ~3 hours). If Google's answer is lost mid-upload, the worker checks Drive before trying again, so a file is never duplicated. |
| **Durable** | Jobs live in the database. A worker restart or deploy resumes interrupted uploads (resumable sessions are stored encrypted). |
| **Auditable** | Every request, retry, failure, merge, deletion and Drive change is an event in `drive.export_events`, and shows in the ticket's history drawer. |

Ticket merges carry export history to the surviving ticket. Deleting a ticket or attachment
keeps its exports, their history and the Drive files.

## Limits

- Files over **250 MB** are refused.
- The worker keeps 200 MB of disk free, and spools each file to a temporary file while
  hashing it.
- One worker copies one file at a time. Running more than one `drive_worker` is safe (jobs
  are claimed in the database), but not needed at current volumes.

## Where things live

| Part | Location |
| --- | --- |
| API | [Google Drive API](/backend/drive-api) — `api/drive_api/` |
| Worker | [`drive_worker`](/backend/workers#drive-export-worker) — `worker/run_drive_worker.py` |
| Tables | [`drive` schema](/backend/data-model#schema-drive) |
| Ticket UI | `DriveDestinationBar.vue`, `DriveExportStatus.vue`, `DriveFolderPicker.vue`, `composables/useTicketDrive.js` |
| Admin UI | `views/global/DriveSettings.vue` (the Google Drive tab) |
| Settings | [Configuration → Google Drive](/backend/configuration#google-drive) |
| Design notes | `docs/drive-export-plan.md` in the backend repository |
| Public pages | `/about.html`, `/privacy.html`, `/terms.html` (frontend `public/`), used by Google's consent screen |

## Operating notes

- **Connecting:** Google may show "Google hasn't verified this app". Choose *Advanced →
  continue*. Sign in with the approved account (`GOOGLE_DRIVE_ACCOUNT_EMAIL`); any other
  account is refused.
- **Needs reconnecting:** if Google stops accepting the sign-in (password change, access
  removed), the Drive tab says so. Waiting exports continue once the same account is
  reconnected.
- **Exports needing attention:** listed on the Google Drive tab, with **Try again**.
- **Disconnecting** stops new exports, clears the stored credentials and tries to revoke
  Google's access. Files already in Drive and all history are kept.
