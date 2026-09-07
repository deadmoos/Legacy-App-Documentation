# Deal Calculator API

**Blueprint:** `dealcalc_bp` · **Prefix:** `/api/deal-calc` · **Source:**
`api/dealcalc_api/routes/dealcalc_routes.py`, `api/dealcalc_api/services/calculations.py`

A property-investment calculator. It takes deal inputs, computes start-up costs, monthly
cash flow, year-1 ROI, and a 10-year projection, then lets a salesperson **share a tokenized
report** with an investor by email. Unlike the rest of the backend, these endpoints are
**unauthenticated** — they rely on the Flask **session** to carry a calculation between
requests.

## Flow

```
POST /calculate   ── inputs (+ media) ──► compute metrics ──► store in session
                                                                │
POST /send-link   ── investor email ────► read session ──► persist Deal (share_token)
   or /send_investor_link                                  └─► email share link (SMTP)
                                                                │
GET /shared/<token> ◄── investor opens link ── recompute from stored inputs
```

> [!IMPORTANT]
> `/calculate` writes the result into `session["inputs"]` / `session["results"]`, and the
> two send-link endpoints read it back. This means the **same session cookie** must travel
> with both requests. Flask's default session is a signed cookie (`SECRET_KEY`); because the
> SPA and API are cross-origin in development, the session cookie's `SameSite`/`Secure`
> attributes matter. If the session is lost between calls, send-link returns
> `"No active calculation in session"`. See
> [Known Issues](/backend/known-issues#deal-calculator-relies-on-server-side-session).

## Endpoints

### `GET /` — health

`{ "message": "Deal Calc API is running" }`.

### `POST /calculate`

`multipart/form-data`. Uploads any `media_files`, validates the numeric inputs, computes the
full metric set, and stashes inputs + results in the session.

**Required form fields:** `purchase_price`, `estimated_value`, `interest_rate`,
`predicted_rental_income`, `renovation_costs`, `building_survey_tier`, `house_price_growth`,
`rental_growth`. **Optional:** `media_files` (images/video — `png/jpg/jpeg/gif/mp4/mov/avi/webm`).

```json
// 200
{ "results": { …metrics… }, "inputs": { …, "uploaded_media": ["https://…s3…"] } }
```

| Response | When |
| --- | --- |
| `200` | Computed. |
| `400` | Missing required fields. |
| `500` | S3 upload error (`s3_client_error`) or other server error. |

Media files are uploaded to S3 under the `S3_PREFIX` (default `dealcalc/`) with a UUID-prefixed
key and returned as public `https://<bucket>.s3.<region>.amazonaws.com/...` URLs.

### `POST /send-link`

`{ "email": "investor@example.com" }`. Reads the session calculation, persists a `Deal` row
with a new `share_token` (UUID), and emails the share URL.

```json
// 200
{ "ok": true, "share_token": "<uuid>", "share_url": "https://…/deal-calculator/results/<uuid>" }
```

Returns `400` if `email` is missing or there is no active calculation in the session.

### `POST /send_investor_link`

The same behavior as `/send-link`, but reads `investor_email` from **form data** (legacy
path; the frontend exposes both). Returns `{ message, share_link, token }`.

### `GET /shared/<token>` — public report

Loads the `Deal` by `share_token` and **recomputes** the metrics from the stored inputs (the
cached output columns on the row are not trusted), returning `{ results, inputs, share_token }`.
`404` if the token is unknown. This is the endpoint the public investor link hits — no auth.

## The calculation engine

`services/calculations.py` is pure math (no DB, no I/O) orchestrated by
`calculate_metrics(**inputs)`. The model:

| Step | Rule |
| --- | --- |
| Stamp duty | Flat **5%** of purchase price. |
| Deposit | **25%** of purchase price (75% LTV). |
| Mortgage | Interest-only on 75% LTV at the annual `interest_rate`. |
| Building survey | Tier map: `1→£0, 2→£400, 3→£800, 4→£1200`. |
| Start-up costs | Deposit + stamp duty + £1,700 solicitors + renovation + £400 certificates + survey + first month's mortgage. |
| Monthly costs | Mortgage interest + 10% letting fee + (5% maintenance + £40 insurance) + 5% voids. |
| Monthly profit | `predicted_rental_income − total monthly costs`. |
| Year-1 ROI | Rental ROI + capital ROI, both over total start-up costs. |
| 10-year projection | Property value compounds by `house_price_growth`%/yr; rent by `rental_growth`%/yr; per-year equity, cumulative profit, and ROIs. |

All inputs must be `> 0` (`calculate_metrics` raises `ValueError` otherwise). Outputs are
rounded to 2 decimals.

The returned `results` object contains the key inputs, `startup_breakdown`,
`monthly_breakdown`, `monthly_profit`, `first_month_mortgage`, `total_startup_costs`, the
three year-1 ROI figures, and a `projections` array (one row per year).

## External dependencies

| Concern | Detail |
| --- | --- |
| **S3** | Media uploads via `boto3` (region `AWS_REGION`, bucket `AWS_S3_BUCKET`, prefix `S3_PREFIX`). |
| **SMTP** | Share emails sent directly via `smtplib` + `starttls` using `SMTP_SERVER` (default Office 365), `SMTP_SENDER`, `SMTP_PASSWORD`. Not Mailgun. |
| **Share URL** | Built from `FRONTEND_BASE_URL` (default the Vercel app) → `/deal-calculator/results/<token>`. |

> [!NOTE]
> Module-level code runs `s3 = boto3.client(...)` and `raise RuntimeError` if `AWS_S3_BUCKET`
> is unset — so this blueprint (and therefore the whole app) won't import without an S3 bucket
> configured. See [Configuration](/backend/configuration#environment-variables).

See the frontend [Deal Calculator module](/modules/deal-calculator) for the UI that drives
these endpoints.
