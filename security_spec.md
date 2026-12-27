# SkyBridge Airlines Firestore Security Spec

## Data Invariants
1. All document IDs (`flightId`, `bookingId`, `passengerId`, `altId`, `policyId`, `runId`, `metaId`) must be non-empty alphanumeric/hyphen/underscore strings up to 64 characters.
2. `flights/{flightId}` documents require matching `flightNumber == flightId`, valid 3-letter uppercase IATA codes, valid status enum (`On Time`, `Boarding`, `Delayed`, `Cancelled`), and integer `seatsAvailable` between 0 and 400.
3. `bookings/{bookingId}` documents require matching `reference == bookingId`, optional `passengerId` linking to `/passengers/{passengerId}`, normalized lowercase `lastNameNormalized` for strict PNR + last-name verification, valid status/cabin enums, bounded `history` array (<= 25 entries), and positive `ticketPriceEur` <= 25000.
4. `passengers/{passengerId}` documents require matching `passengerId == docId`, `fullName`, normalized lowercase `lastNameNormalized`, `email`, `phone`, `loyaltyTier`, `preferredLanguage`, and 3-letter uppercase `homeAirport`. Updates are blocked in the demo UI.
5. `alternative_flights/{altId}` documents require matching `altId == docId`, valid flight number patterns for `originalFlightNumber` and `replacementFlightNumber`, integer `priority` (1–20), boolean `isSameAirport`, `fareWaiverNote`, and `reason`.
6. `airline_policies/{policyId}` documents require matching `id == policyId` in `['cancellation', 'delays', 'rebooking', 'refunds', 'baggage']`, bounded `highlights` (<= 12) and `fullText` (<= 20), and optional flat `eligibilityTable` map.
7. `agentTestRuns/{runId}` documents require matching `runId`, bounded `checks` array (<= 20 entries), integer totals matching `passedChecks + failedChecks <= totalChecks`, and summary <= 400 chars.
8. `demoMeta/{metaId}` only permits valid sentinel documents (`initialized`, `seedVersion`, `updatedAt`).
9. No arbitrary extra/shadow fields are allowed on any document create, and updates only permit whitelisted field diffs.
10. Default-deny catch-all blocks every unlisted collection path.

## Dirty Dozen Adversarial Payloads
1. Shadow field injection on `bookings/ABC123` (`{ ..., isAdmin: true }`).
2. Oversized document ID (`passengers/` + 500 chars).
3. Negative seat count on `flights/SB208` (`seatsAvailable: -5`).
4. Invalid flight status enum (`status: "Hijacked"`).
5. Mismatched `passengerId` vs doc ID (`passengers/PAX-101` containing `passengerId: "PAX-999"`).
6. Oversized `passengerName` (500 chars) on `bookings/ABC123`.
7. Unbounded `history` array (100 entries) on `bookings/ABC123`.
8. Invalid policy topic ID (`airline_policies/hacked_policy`).
9. Unlisted collection write (`users/hacker`, `admins/me`).
10. Invalid `alternative_flights` priority (`priority: 0` or `priority: 99`).
11. Invalid `homeAirport` regex on `passengers/PAX-101` (`homeAirport: "london"`).
12. `agentTestRuns` write with 50 checks exceeding max array guard.

Note: This demo portal uses fictional reservations and passenger records without end-user sign-in. Before deploying with real passenger PII, add Firebase Authentication and restrict booking and passenger reads/updates to authenticated owners or verified server functions.
