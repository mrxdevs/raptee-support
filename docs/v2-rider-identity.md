# V2 rider identity and support

**Status — design reference for later implementation.** The endpoints and tables below are proposed. This document makes no changes to running services or stored data.

**Core decision.** Dino-Backend must save or resolve a permanent user profile before it issues a V2 login JWT. A verified phone is enough for the first login. The rider can add profile details, a DMS lead and vehicle access later. Keep V1 working during the transition.

| Project | Responsibility |
| --- | --- |
| Dino-Backend | Verify OTP, manage permanent identities and sessions, integrate with DMS and return authorized vehicles |
| Dino-App | Keep the existing screens, consume V2 login results, synchronize device data and route the user |
| Raptee Support | Link verified external identities to Raptee Support customers and maintain private general and vehicle conversations |

## What the current code does

The following observations come from local source review. The live schema and deployed service routing still need verification.

- Dino-App's `lib/screens/v4/login_module/guest_user/repo/validateOTP.dart` calls the separate `otp-final` service at `/accounts/authenticate/validateOtp` for both environment branches. Dino-Backend also exposes `/api/v1/authenticate/validateOtp` through `src/routes/authRoutes.js`. Confirm the issuer and upstream relationship before switching clients. Changing only the backend V1 controller may leave mobile login unchanged.
- The OTP screen starts `/api/v1/app/upsertUser` in the background with an empty lead ID when none is available. The backend's `src/controllers/user_tracking/upsertUserController.js` requires a lead ID and looks up users by that value. A valid login can therefore leave no user row.
- Home initialization can return before the write if no vehicle is assigned. Its once-per-session flag is set before the write succeeds. Splash updates an existing FCM token only when a lead ID and token are available.
- The reported mandatory V1 `users` columns are `app_version`, `last_login`, `lead_id`, `fcm_token`, `last_active_at` and `platform`. Leave them intact. Never substitute a shared dummy lead ID because V1 updates records by lead ID.
- [Current Support authentication](support-auth.md) uses a separate web OTP flow. [Rider resolution](../src/auth/mobile.ts) checks V1 device access and links a verified phone to a permanent Support `cs_id`. The current access response's `devices[].user_id` is a nullable **lead ID**. It cannot serve as the V2 UUID. [Chat queries](../src/chat/service.ts) group cases by rider and optional VIN.

## Dino-Backend

### Identity and data model

Use a backend-generated, immutable UUID v4 as `user_id`. Catalyst manages its own ROWID. Keep ROWID internal for storage and migration. A phone number is a verified login identifier that can change. A DMS lead is optional, and `devices.cust_id` identifies the vehicle owner. A secondary rider always has their own user identity.

| Proposed store | Required data | Optional data and behaviour |
| --- | --- | --- |
| `user_profiles` | Unique `user_id` (36 characters), unique normalized `phone` for phone login, `last_login` for successful logins | `name`, `email`, `lead_id`, `profile_url`, `blood_group`, `agreed_on_policy`, `agreed_on_policy_date`, `last_active_at`, `registered_at` |
| `user_sessions` | Unique `session_id`, `user_id`, `last_login`, active or revoked state | `platform`, `app_version`, `device_model`, `fcm_token`, `last_active_at`, expiry and revocation timestamps. One row per session allows multiple devices. |
| Existing `user_access` | Retain `phone`, `vin_no`, `user_type` for V1 | Add nullable `user_id` during migration. Resolve grants by verified user and VIN in V2. Reconcile changes and revocations in both versions. |
| Existing `devices` | Keep DMS owner and motorcycle details | Use VIN to look up bike details. A shared grant never transfers ownership. |

If future login methods extend beyond phone, use verified provider identities linked to the UUID. Keep phone mandatory only for the phone login flow. Require account recovery or verified linking for phone changes and reassignment. Never transfer history based solely on a newly verified replacement number.

### Proposed API contract

All paths below are relative to `/api/v2`. Agree on names and response schemas before building clients.

| Method and path | Expected behaviour |
| --- | --- |
| `POST /auth/sendOtp` | Start a rate-limited challenge bound to destination and purpose. |
| `POST /auth/verifyOtp` | Verify the challenge once, resolve the user, persist login and session state, then issue JWT and return a minimal profile. |
| `POST /auth/exchange` | Optional transition for valid V1 tokens with unambiguous identity. Otherwise require fresh OTP. |
| `GET /user/profile` | Return the authenticated user's own profile. No second profile call is required to complete V2 login. |
| `PATCH /user/profile` | Update permitted fields only. Verify DMS lead association server-side before linking it. |
| `GET /app/checkDeviceAccess` | Return authorized vehicles with VIN and access type. An empty list is a successful response. Keep lead ID explicitly separate from user UUID. |
| `POST /app/session` | Register or refresh metadata for the authenticated session. Missing mobile fields must leave other sessions unchanged. |
| `PATCH /app/activity` | Throttle last-active updates. Record login time only on login. |
| `POST /auth/logout` | Revoke the current session and stop using its FCM token. |

**Login sequence**

1. Verify the OTP server-side and normalize the verified phone. Resolve a trusted existing identity or create a new UUID. Enforce uniqueness under concurrent requests and re-read the winning record on a duplicate insert.
2. Persist the profile and session before returning success. If the write fails, issue no JWT. Define a safe retry that neither reuses a consumed OTP nor creates duplicate profiles. Use a fresh challenge when needed.
3. Set JWT `sub` to the UUID. Bind the token to the session and validate its issuer, audience, expiry and intended client. Keep `phoneNumber` during compatibility if needed. Set token lifetime on the server. Avoid logging JWTs, OTPs and FCM tokens.
4. Return the minimal user data with the JWT. Fetch vehicle grants separately. DMS enrichment, notification permission and device metadata must never block profile creation.

Example first login response, with illustrative values only

```json
{
  "status": "success",
  "token": "<signed JWT>",
  "user": {
    "user_id": "550e8400-e29b-41d4-a716-446655440000",
    "phone": "+919876543210",
    "lead_id": null,
    "name": null,
    "is_new_user": true
  }
}
```

## Dino-App screen checklist

Preserve the current visual design for the first release. Separate authentication, profile, vehicle access and session calls behind V2 services. Keep the V1 client available during rollout.

| Screen or event | Change |
| --- | --- |
| Phone entry | Send a V2 OTP challenge and retain its reference for verification. |
| OTP submission | Wait for confirmed V2 login. Store the token securely, cache the returned profile and load vehicle access. Remove the background profile creation dependency. |
| Splash after app update | Validate the saved token. Exchange eligible V1 tokens once. Replace the cached session only after success. Retry temporary outages and prompt for OTP on invalid or ambiguous identity. |
| Asset loading and home | With bike access, follow existing asset loading and consent checks. Preserve the user's bike selection only while authorized. |
| Guest landing and walkthrough | With zero bikes and an existing lead, show guest landing. With neither, show the existing walkthrough. Keep general support accessible without requiring lead completion. |
| Lead form | Link the confirmed DMS lead to the same UUID. Refresh access after linking and preserve prior conversations. |
| Profile | Read and update permitted details through V2. Keep verified identity changes separate. |
| Session start, resume and FCM refresh | Update only this session, including for guests. Retry transient metadata failures with backoff. Never carry queued updates across account changes. |
| Support | Open general chat for zero bikes. For one bike, offer its chat and general support. For several bikes, offer a selector and general support. |
| Logout | Revoke the current session, clear local credentials, profile, selected VIN and cached private data. Leave other devices signed in. |

Start with these Dino-App files under `lib/`

- `screens/v4/login_module/guest_user/repo/validateOTP.dart` and `user_login_persistance.dart`
- `screens/v4/login_module/guest_user/screens/login_otp_screen.dart`
- `screens/v4/home_module/splash_screen.dart` and `screens/v4/home_module/repo/initialize_home_service.dart`
- `repo/app_user/user_sync_service.dart`, `user_access_sync_service.dart` and `user_activity_api.dart`

## Raptee Support

Raptee Support generates a permanent UUID called `cs_id` when it creates a customer. Reuse that `cs_id` for verified identities, asset access and conversations. When Dino V2 is ready, replace local rider OTP issuance and temporary web JWT signing with Dino V2 authentication. Link the verified Dino `user_id` to the existing `cs_id` using the verified issuer and subject. Keep agent authentication separate. Link email or other channels only after verified account linking.

Use one shared chat timeline per **tenant + VIN**. Enforce one general timeline per customer when VIN is null. Individual cases and messages keep their own IDs. Update list, history, writes, receipts, unread counts and live events to respect the same scope.

| Rider | Current access | Visible timelines |
| --- | --- | --- |
| Arun | Primary on VIN001 and VIN002 | Arun's general chat and two separate bike chats |
| Priya | Secondary on VIN001 | Priya's private general chat and the shared VIN001 chat with Arun. |
| Rahul | No bike or lead | General chat only. Adding a bike later leaves this chat intact. |

Authorize vehicle history and messages server-side using current access. On revocation, stop vehicle access and live delivery. Current primary and secondary riders can read the entire VIN transcript and attachments, including earlier access periods. An access service outage must never grant vehicle access. Decide separately whether an already authenticated rider can continue general chat during an outage. Authorized agents may search by VIN.

## Migration and rollout

1. **Audit and back up.** Verify Catalyst schema and actual OTP issuer in Development. Back up V1 data and test restoration. Run a read-only report of duplicates, invalid phones, conflicting leads and access grants without user records.
2. **Create additive V2 tables.** Keep a durable mapping from source environment, table and legacy ROWID to UUID. Use it for safe retries. Record conflicts for review. Never merge customers on a phone or lead match alone.
3. **Backfill in batches.** Copy validated profile, consent and activity fields. Preserve original creation time as registration provenance. Carry legacy device metadata only as inactive historical data. Never recreate an authenticated session or send notifications from an imported token. Checkpoint batches and rerun to prove UUID stability.
4. **Reconcile grants and history.** Link only confirmed user-access records. Resolve access-only users during verified login. Map old Support subjects such as `dms:<rowid>`, `web:…` and `rider-phone:…` using trusted evidence. Preserve case and message IDs. Keep uncertain histories isolated. Never infer a historical VIN from today's ownership.
5. **Run V1 and V2 together.** Capture V1 changes during backfill and replay them with retries. Reconcile missed writes and prevent stale V1 data from overwriting newer V2 identity changes. Define which service owns each field and how revocations propagate before enabling either client.
6. **Release gradually.** Validate backend first, then enable Support and a limited mobile cohort. Compare source counts, distinct mapped UUIDs, conflicts, grants, session errors and missing histories. Review unresolved records before retiring V1.
7. **Rollback.** Keep V1 endpoints and data available. Disable the affected V2 client path if needed, preserve V2-only users and writes, and reconcile before resuming. V1 cannot represent every leadless V2 user. Do not manufacture missing V1 values or delete V2 data during rollback.

## Release checks

- [ ] First login succeeds without lead, bike, FCM or app metadata. A failed profile write returns no token.
- [ ] Repeat and concurrent logins resolve one UUID. Completing a lead or adding a bike preserves it.
- [ ] Valid V1 migration, expired tokens, ambiguous identity and network failures follow distinct paths.
- [ ] Two devices retain separate FCM tokens. Web login and single-device logout leave the other device intact.
- [ ] Zero bikes, shared VIN, multiple VINs, revoked access, ownership transfer and phone reassignment preserve isolation.
- [ ] Web and app resolve the same customer. A different rider cannot read their history.
- [ ] Repeated migration, interrupted batches, V1 updates during rollout and rollback preserve all confirmed mappings and messages.

**Decisions still open.** Confirm the OTP service owner, token exchange eligibility, session lifetime and revocation policy, proof required for legacy account linking, and handling of general chat during vehicle-service outages. Review these before enabling production traffic.
