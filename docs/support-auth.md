# Support authentication

## Mobile

Send the original mobile JWT as `Authorization: Bearer <token>` over HTTPS to
`GET /api/v1/auth/me` and each conversation request. No additional OTP is needed.

1. Support verifies HS256 with the raw UTF-8 DMS JWT_SECRET, checks exp, iat,
   source=app and phoneNumber, and always assigns the rider role.
2. Support forwards the unchanged bearer token to DMS GET /api/v1/app/checkDeviceAccess.
   DMS checks user_access by phone. A lead ID and vehicle metadata are optional.
3. The me endpoint returns only devices matching the verified phone and preserves
   secondary access. An empty list allows general chat. A nonempty list with no
   matching phone blocks login. Failed or malformed responses block access.

On 401 return to the app's authentication flow. Retry upstream outages (503)
with backoff. Never put tokens in URLs or logs.

## Browser

POST /api/v1/auth/otp with {"action":"start","target":"<email or +91 number>"}.
Keep the returned challengeId for the code entry screen. POST to the
same route with {"action":"verify","challengeId":"<id>","code":"<code>"}.
Codes expire after two minutes. SMS uses four digits and three attempts. Agent email uses six digits and five attempts. The browser receives an
eight-hour HTTP-only session cookie. In support mode use X-Support-Surface
with value agent or rider for browser requests, including DELETE /api/session
to sign out of just that portal. For EventSource use /api/events?surface=rider
or /api/events?surface=agent. The selector chooses a cookie. Access depends on
its signed role and the active staff record. Legacy cookies remain valid until
expiry only for their signed role. The app continues to use a bearer token.

## Chat contract

One shared timeline covers every case for a VIN in a tenant. Current primary and secondary riders see the full public history and attachments, even from before their access began. Agents alone can see notes. The earliest reference anchors the merged timeline. Sender IDs still control edits. The agent call action targets the most recent verified rider who wrote to the thread.

DMS cust_name is cached by VIN in vehicle_owners. Missing or conflicting names keep the last known name for that VIN, or a vehicle label until a verified name arrives. Phone-wide device_name is ignored. General chat stays private per verified rider and displays only the last four digits to identify the rider in the header. Empty grants allow general support. An unverifiable DMS response blocks access.


GET /api/conversations returns one entry per accessible VIN and a private general thread if present with latest, unread,
total_unread and pending (incoming message IDs for delivery acknowledgments).
For riders, append `?include=devices` to receive `{items, devices}` including
motorcycles with no messages yet. Use the returned case id even when earlier
cases exist. POST /api/conversations with body, a fresh UUID key and optional
`vin_no` to start or continue a thread. Omitted or null VIN means general
support. The server resolves cs_id from the signed session. A request cannot
choose a customer. GET /api/conversations/{id}?after=0 returns up to 100 messages.
Continue with the last seq. Refresh from zero on reconnect.

POST /api/conversations/{id} accepts the following JSON shapes.

```json
{"type":"message","key":"<new UUID>","body":"Thanks","note":false,"replyTo":"<public message UUID>"}
{"type":"receipt","ids":["<incoming message UUID>"],"read":false}
```

Omit replyTo for a standalone message. Reuse the same key when retrying.
Only agents may send notes. Reading notes requires both a verified staff session and an explicit X-Support-Surface agent request. Rider and widget pages are restricted to the rider session. Notes cannot be quoted. Set read to true when
the received message is visible in the focused chat. The first agent to
read a rider message clears its unread status for the support team.
Messages from before this release have no recorded receipts and may start unread.

## Temporary web rider integration — replace before production

After consuming a valid SMS challenge, Support signs a 60-second HS256 JWT
with the verified phoneNumber and source=web. Only the server uses it for
GET /app/checkDeviceAccess. Confirm DMS accepts this source in staging. A rejected
token or phone mismatch blocks login. Never retry as an app user.
Only the Support session cookie goes to the browser. Support resolves a verified
phone through `customer_identities` and creates a permanent `customers.cs_id`
UUID on first use. The verified number is stored server-side in PostgreSQL.
Web and app use the same UUID as their rider subject. Each authenticated chat
request checks current grants. The web server signs a fresh short-lived token
for this check. `customer_assets` holds the last observed grants for staff
context only. If verification fails, chat requests fail closed.

The startup migration adds nullable cs_id and vin_no to cases. After a fresh
login, first-time identity resolution attaches matching legacy rider-phone:
general cases and sender references using the previous HMAC algorithm. Keep
SESSION_SECRET unchanged for this step. Old phone-hash cookies require login
again. Signed dms: sessions keep their old history until expiry. Reconcile
dms: and web: histories separately with verified evidence. Never infer a VIN.
Phone verification alone cannot detect a recycled number. Review reassigned
numbers and arrange account recovery before enabling production access.

TODO when DMS OTP endpoints are available: replace webRiderAfterOtp and
local rider SMS challenges with DMS send/verify, use the returned JWT for
the same access check, and remove local issuance. Shared HS256 keys allow
signing wherever verification occurs. Plan a verification-only mechanism
with DMS and rotate the shared key during that migration.

Agents need an active record and allowed
domain. The bootstrap admin manages access through /api/v1/agents.

## Enable in an isolated environment

Set DATABASE_URL to a dedicated PostgreSQL database, PUBLIC_ORIGIN to the
exact HTTPS origin without trailing slash, AUTH_MODE=support and COOKIE_SECURE=true.
Configure the Qikberry and ZeptoMail variables from .env.example. Set JWT_SECRET
and a separate SESSION_SECRET (each at least 32 characters) server-side.
Restart and verify phone matching, device filtering, SMS and email
delivery, disabled agent rejection and rider isolation before rollout.
