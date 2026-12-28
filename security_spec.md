# SkyBridge Airlines Firestore Security Spec (Zero-Trust Client Rules)

## Security Posture
All mutations and all customer/reservation reads run strictly on the Express backend via the Firebase Admin SDK (which bypasses client rules and enforces its own server-side verification).

## Collection Rules Matrix
1. **Public Read-Only Reference Collections** (`allow write: if false;` — Admin SDK writes only):
   - `flights/{flightId}`: `allow get` with `isValidId(flightId)`, `allow list` bounded by `request.query.limit <= 50`.
   - `alternative_flights/{altId}`: `allow get` with `isValidId(altId)`, `allow list` bounded by `request.query.limit <= 50`.
   - `airline_policies/{policyId}`: `allow get` with `isValidId(policyId)`, `allow list` bounded by `request.query.limit <= 20`.
2. **Server-Only Protected Collections** (`allow read, write: if false;` for ALL browser clients):
   - `bookings/{bookingId}` — accessed only after server-side PNR + normalized surname verification or valid HMAC Bearer token scoped to that PNR.
   - `passengers/{passengerId}` — joined server-side via `passengerId` strictly after booking verification; email/phone masked in AI agent responses.
   - `transactions/{transactionId}` — immutable server-committed receipts created inside atomic `runTransaction()` blocks alongside rebookings and refunds.
   - `agentTestRuns/{runId}` — server-persisted live verification run summaries.
   - `demoMeta/{metaId}` — server-managed initialization sentinel.
3. **Default-Deny Catch-All**: `match /{document=**} { allow read, write: if false; }` blocks every unlisted path.

## Server-Side Verification & Transaction Guarantees
- `POST /api/bookings/verify`: requires matching `reference` and `lastName` (compared using `crypto.timingSafeEqual` on SHA-256 digests of normalized surnames). Issues a short-lived HMAC-SHA256 Bearer token bound strictly to that single booking reference (held in browser memory only).
- `GET /api/bookings/me`, `POST /api/bookings/rebook`, `POST /api/bookings/refund`: verify the Bearer token server-side and enforce that the requested operation matches the token's booking reference.
- `POST /api/support/chat` and `POST /api/agents/test`: completely ignore any client-supplied snapshot arrays and read authoritative Firestore records directly via the Admin SDK.
- All rebookings and refunds run inside atomic `db.runTransaction(...)` blocks validating flight existence, non-cancelled target status, `seatsAvailable > 0`, refund eligibility, and terminal state before committing updates and writing a `transactions/{transactionId}` receipt.
