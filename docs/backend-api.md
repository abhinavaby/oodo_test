# Backend integration guide

The frontend contract is defined in [openapi.yaml](./openapi.yaml) (OpenAPI
3.1). Implement its routes under `/api/v1` and preserve the JSON envelope
shapes. The current Express server is the original task-board example; it is
not the Playfield API and has intentionally not been modified. The separate
FastAPI foundation in `backend/` currently exposes account authentication and
profile routes using JWTs, not these business routes or the cookie-session
contract; it is not directly compatible without backend work or an agreed
adapter change.

## Conventions and security

- Success response: `{ "data": <resource>, "meta": { "requestId": "...", "generatedAt": "..." } }`.
- Error response: `{ "error": { "code": "...", "message": "...", "details": [] }, "meta": { ... } }`.
- Use `401` for no/expired session, `403` for role or branch-scope denial, `404`
  for inaccessible/missing records, `409` for stale availability or invalid
  state transitions, and `422` for invalid input.
- Authentication is an HttpOnly, SameSite session cookie named
  `playfield_session`. Set `Secure` in production and clear it on logout. The
  Vite proxy makes the local API same-origin to the browser. Do not return or
  persist session secrets in frontend storage.
- The frontend route guard is a prototype convenience only. The API must
  authenticate and authorize every call and every entity reference.
- `POST /auth/demo-login` is development-only; disable it in production.
- Staff reads/writes must be scoped to their current branch assignments.
  Customers may read only their own bookings and notifications. Admins have
  company-wide scope. Do not trust a caller-supplied branch/customer ID without
  checking the authenticated principal.
- Include a server-generated request ID in every response and correlate state
  changes with audit events.

## Resource and lifecycle rules

The frontend expects these core records:

| Resource | Important fields and relationships |
| --- | --- |
| User / role | Identity, active flag, one role (`admin`, `staff`, `customer`) |
| Branch | Name, address, city, IANA timezone, active/closed state |
| Sport | Stable ID and display metadata |
| Facility | Branch, sport, operating hours, slot length, reset buffer, enabled flag |
| Pricing rule | Facility, applicable weekdays/time range, multiplier or explicit rate |
| Availability hold | Customer, facility, date/time range, server expiry |
| Customer | Account link and contact details |
| Booking | Customer, facility, branch, scheduled times, price snapshot, source, status, payment status |
| Booking event | Actor, prior/next status, time and reason |
| Payment / refund | Booking, amount/currency, independent state, provider and environment |
| Session | Booking/facility, scheduled times and separately recorded actual start/end |
| Maintenance block | Facility, start/end, reason, active/cancelled state |
| Staff assignment | User-to-branch scope, role/title and audit history |
| Notification / audit log | User-facing status or immutable actor/action history |

Booking and payment are related but independent state machines. A cancellation
does not silently refund a payment; a refund does not silently cancel a booking.
Update the booking's `paymentStatus` projection when its payment changes, while
leaving its booking `status` untouched. Store confirmed booking price and
currency as a historical snapshot; never recalculate it after a pricing edit.

Allowed booking transitions:

| Current | Allowed next states |
| --- | --- |
| `pending` | `confirmed`, `cancelled` |
| `confirmed` | `checked_in`, `cancelled`, `no_show` |
| `checked_in` | `completed` |
| `completed`, `cancelled`, `no_show` | none |

Use the dedicated check-in route to record actual start and create a session.
Use session completion to record actual end and complete the linked booking.
Do not let generic booking updates bypass these operations.

## Availability and concurrency

For a requested local date and facility:

1. Reject inactive branches and disabled facilities for new reservations.
2. Generate slot boundaries from facility operating hours and slot duration
   using the branch's IANA timezone.
3. Remove past slots and any intervals overlapping confirmed/active bookings.
4. Apply the configured reset buffer around bookings so the adjacent slot
   respects the facility's buffer rule.
5. Remove intervals blocked by unexpired holds and scheduled maintenance.
6. Resolve the effective pricing rule for the slot and return its quote.

The availability endpoint is informational. `POST /availability/holds` must
recheck every consecutive slot in `durationMinutes` and create a short-lived
hold atomically. Durations must be multiples of the facility's `slotMinutes`
and may not exceed three hours. If `replaceHoldId` is supplied, verify that it
belongs to the caller and matches the same facility, date and start, then
replace it atomically; this lets a customer change duration without releasing
their original reservation window first. The prototype uses a five-minute
hold; production should choose and configure its own TTL.

Creating a booking with `holdId` must verify ownership, expiry, slot, duration
and facility association, then atomically consume the hold and create the
booking/payment records. The booking's scheduled end is the end of the held
range, and its immutable amount is the effective quote for the selected start
slot multiplied by the number of consecutive slots. A database exclusion
constraint, transaction/lock, or equivalent is needed to prevent concurrent
double-booking. Expired holds must cease to block slots even if cleanup has not
yet deleted them.

## Money and payment boundary

The prototype displays whole currency units (for example `2200` means ₹2,200
when the currency is INR) and
marks every test transaction `provider: "mock"` and `environment:
"development"`. No card credentials are requested or processed. The production
team should choose a single money representation for the live API, use
integer minor units or exact decimal arithmetic internally, validate currency,
and never use JavaScript floating-point totals as a ledger.

Real payment processing must be server-side and use the selected provider's
verified webhook/result as the source of truth. Do not confirm a paid booking
from a browser-only success response. Refund operations must be idempotent and
must reject amounts greater than the remaining refundable balance. Both
booking creation and refund calls accept an `Idempotency-Key`; the client uses
the slot hold ID for booking creation and a per-attempt key for refunds. Persist
the key and operation result on the server to make retries safe.

## Endpoint groups

The OpenAPI document contains request and response schemas for every route.
The live adapter currently calls:

| Group | Routes | Expected authorization |
| --- | --- | --- |
| Authentication | `POST /auth/login`, `POST /auth/logout`, `GET /auth/session`; dev-only `POST /auth/demo-login` | Public login; all others authenticated |
| Discovery | `GET /sports`, `GET /branches`, `GET /facilities`, `GET /availability` | Public discovery or authenticated customer per deployment policy |
| Holds | `POST /availability/holds`, `DELETE /availability/holds/{holdId}` | Customer owns hold |
| Bookings | `GET/POST /bookings`, `POST /bookings/walk-ins`, `PATCH /bookings/{bookingId}`, `POST /bookings/{bookingId}/check-in` | Customer own booking; staff assigned branches; admin all |
| People | `GET /customers`, `GET/POST /staff`, `PATCH /staff/{staffId}`, `POST/DELETE /staff/assignments/{assignmentId}` | Staff/admin scope; staff directory and mutations admin-only |
| Payments | `GET /payments`, `POST /payments/{paymentId}/refunds` | Admin-only |
| Sessions | `GET /sessions`, `POST /sessions/{sessionId}/complete` | Assigned staff or admin |
| Maintenance | `GET/POST /maintenance`, `POST /maintenance/{maintenanceId}/cancel` | Assigned staff or admin |
| Notifications | `GET /notifications`, `PATCH /notifications/{notificationId}` | Current user only |
| Company | `GET /analytics/summary`, `GET /audit-logs`, `GET/PATCH /settings`, branch/facility CRUD | Admin-only except discovery reads |

## Request / response examples

### Find slots and hold a duration

```http
GET /api/v1/availability?date=2026-12-17&branchId=br-koramangala&sportId=football
Cookie: playfield_session=...
```

```json
{
  "data": [{
    "facility": { "id": "fac-turf-01", "name": "The Foundry · Pitch 01", "hourlyRate": 2200 },
    "branch": { "id": "br-koramangala", "name": "Koramangala Sports Hub", "timezone": "Asia/Kolkata" },
    "sport": { "id": "football", "name": "Football" },
    "slots": [
      { "start": "18:00", "end": "19:00", "amount": 2530, "currency": "INR" },
      { "start": "19:00", "end": "20:00", "amount": 2530, "currency": "INR" }
    ]
  }],
  "meta": { "requestId": "req_101", "generatedAt": "2026-12-16T08:30:00Z" }
}
```

```http
POST /api/v1/availability/holds
Content-Type: application/json
Cookie: playfield_session=...

{"facilityId":"fac-turf-01","date":"2026-12-17","start":"18:00","durationMinutes":120}
```

```json
{
  "data": {
    "id": "hold_77",
    "facilityId": "fac-turf-01",
    "branchId": "br-koramangala",
    "userId": "usr-customer-1",
    "date": "2026-12-17",
    "start": "18:00",
    "startAt": "2026-12-17T18:00:00+05:30",
    "endAt": "2026-12-17T20:00:00+05:30",
    "durationMinutes": 120,
    "amount": 5060,
    "currency": "INR",
    "expiresAt": "2026-12-16T08:35:00Z"
  },
  "meta": { "requestId": "req_102", "generatedAt": "2026-12-16T08:30:00Z" }
}
```

### Confirm booking

```http
POST /api/v1/bookings
Idempotency-Key: hold_77
Content-Type: application/json
Cookie: playfield_session=...

{"facilityId":"fac-turf-01","date":"2026-12-17","start":"18:00","durationMinutes":120,"holdId":"hold_77"}
```

`201` returns `{ data: { booking, payment, customer, facility }, meta }`.
The booking includes immutable `scheduledStart`, `scheduledEnd`,
`durationMinutes`, `amount`, `currency`, independent `status` and
`paymentStatus`, and `source: "online"`.
If another booking, a maintenance block, or an expired/mismatched hold makes
the slot invalid, respond `409` with a stable code such as `SLOT_UNAVAILABLE`
or `HOLD_EXPIRED`.

### Staff check-in and session completion

```http
POST /api/v1/bookings/bk_123/check-in
Cookie: playfield_session=...
```

On success return `{ data: { booking, session }, meta }`. Record the actual
start time on both records; preserve their scheduled times. When play ends:

```http
POST /api/v1/sessions/ses_123/complete
Cookie: playfield_session=...
```

Return `{ data: { session, booking }, meta }` with `actualEnd` populated and
both operational statuses completed.

### Admin refund

```http
POST /api/v1/payments/pay_123/refunds
Idempotency-Key: refund_9c1
Content-Type: application/json
Cookie: playfield_session=...

{"amount":500,"reason":"Customer request"}
```

On success return `{ data: refund, meta }`; update the payment and booking's
`paymentStatus` projection, but do not modify booking `status`.

## Frontend integration

1. Implement the contract and run the backend on the selected local API origin.
2. Copy `frontend/.env.example` to `frontend/.env.local`.
3. Set `VITE_API_MODE=live` and `VITE_API_PROXY_TARGET` to the backend origin.
4. Restart Vite. Same-origin proxy requests include the HttpOnly cookie.
5. Disable the demo-login endpoint, seed endpoints, and mock transactions in
   production. The API must be the authorization boundary.

Mock data persists in the browser under `playfield.mock-business.v1`; live mode
does not use that dataset. The React UI only calls the service layer, so
connecting the backend does not require replacing portal components.
