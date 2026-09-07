# Deal Calculator

A property-investment calculator. A user enters deal parameters (and optional media),
the backend computes projections, and the results render as cards, a chart, and a
projections table. Results can be **shared via a tokenized public link** and emailed to
investors.

- **Base route:** `/deal-calculator`
- **Source:** `src/modules/deal-calculator/`
- **API:** `src/api/deal-calc/dealCalcApi.js`

## Routes

Defined in `modules/deal-calculator/router.js`. The module is wrapped in
`DealCalcApp.vue`, a shell that loads module-scoped styles.

| Path | View | Auth | Notes |
| --- | --- | --- | --- |
| `/deal-calculator` | `views/DealCalcForm.vue` | **requiresAuth** | The input form. |
| `/deal-calculator/results` | `views/DealCalcResults.vue` | **requiresAuth** | Renders the most recent result. |
| `/deal-calculator/results/:token` | `views/DealCalcResults.vue` | **public** | Shareable tokenized report. |
| `/deal-calculator/share/:token` | `views/DealCalcResults.vue` | **public** | Alias of the shared report. |

> [!NOTE]
> The two `:token` routes are intentionally **public** (`requiresAuth: false`) so
> investors can view a shared report without an account. Access control for shared
> reports is therefore entirely **token-based and enforced by the backend**. See the
> hardening notes in [Planned Improvements](/planned-improvements#public-share-links).

## Flow

```
DealCalcForm ──submitDealData(FormData)──► POST /api/deal-calc/calculate
     │                                            │
     │   result saved to sessionStorage           ▼
     └────────────► router.push('/deal-calculator/results')
                                                  │
DealCalcResults reads sessionStorage first,       │
   else fetchSharedDeal(token) for shared links ──┘
```

### Input form — `DealCalcForm.vue`

- A reactive `form` object with fields such as `interest_rate`,
  `predicted_rental_income`, `renovation_costs`, `building_survey_tier`,
  `house_price_growth`, `rental_growth`, etc.
- Optional media files appended to a `FormData` payload (`media_files`).
- On submit, posts `multipart/form-data` to `/api/deal-calc/calculate`, stores the
  response in `sessionStorage` under `dealCalcResult`, and routes to the results page.
- On error, shows a native `alert('Submission failed…')`.

### Results — `DealCalcResults.vue` + `views/result-sections/*`

Prefers the `sessionStorage` result (set by the form); for shared links it calls
`fetchSharedDeal(token)`. Result sections live under `views/result-sections/`:

| Section | Purpose |
| --- | --- |
| `CardDisplay.vue` | Headline metric cards. |
| `ChartDisplay.vue` | Chart.js projection chart. |
| `ProjectionsTable.vue` | Year-by-year projection table. |
| `MediaCarousel.vue` | Swiper carousel of uploaded media. |
| `NextSteps.vue` | Call-to-action / next steps. |
| `email-report/emailReport.vue` | Email-the-report UI. |

## API client

```js
const dealCalcApi = axios.create({ baseURL: '/api/deal-calc' }) // no withCredentials
```

| Function | Method & path |
| --- | --- |
| `submitDealData(formData)` | `POST /calculate` (`multipart/form-data`) |
| `fetchSharedDeal(token)` | `GET /shared/:token` |
| `emailInvestorLink({ email, token })` | `POST /send-link` |
| `sendInvestorLink(email)` | `POST /send_investor_link` (form-data `investor_email`) |

> [!CAUTION]
> Like the other non-shared clients, `dealCalcApi` uses raw `axios.create(...)` and
> additionally **omits `withCredentials`**, so it relies on same-origin proxying for the
> session cookie. It also bypasses the 401 interceptor. See
> [API Layer](/architecture/api-layer#known-inconsistencies).

## Notes

- The result envelope kept in `sessionStorage` is cleared by the browser when the tab
  closes; it is not sensitive auth state but may contain deal figures.
- There are several `console.log` debug statements in this module's form/API code that
  should be removed before production (tracked in
  [Planned Improvements](/planned-improvements#code-hygiene--logging)).
