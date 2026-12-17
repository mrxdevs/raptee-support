# Support authentication

## Mobile

Send the original mobile JWT as `Authorization: Bearer <token>` over HTTPS to
`GET /api/v1/auth/me` and each conversation request. No additional OTP is needed.

1. Support verifies HS256 with the raw UTF-8 DMS JWT_SECRET, checks exp, iat,
   source=app and phoneNumber, and always assigns the rider role.
2. Support forwards the unchanged bearer token to DMS GET /api/v1/user/profile.
   The phone must match. The profile row ID identifies the rider.
3. The me endpoint also calls GET /api/v1/app/checkDeviceAccess with that token.
   Only devices matching both phone and lead ID are returned. Secondary access
   stays secondary. A bike is optional for general chat.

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

GET /api/conversations returns one entry per rider with latest, unread,
total_unread and pending (incoming message IDs for delivery acknowledgments).
Use the returned id even when earlier cases exist. POST /api/conversations
with body and a UUID key starts or continues the same thread. No subject is
required. GET /api/conversations/{id}?after=0 returns up to 100 messages.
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
GET /user/profile. Confirm DMS accepts this source in staging. A rejected
token or phone mismatch blocks login. Never retry as an app user.
Only the Support session cookie goes to the browser. Mobile and web use
the same dms:<rowid> history with distinct message channels. Legacy web:
histories require separate reconciliation. Web does not fetch bike details.

TODO when DMS OTP endpoints are available: replace webRiderAfterOtp and
local rider SMS challenges with DMS send/verify, use the returned JWT for
the same profile check, and remove local issuance. Shared HS256 keys allow
signing wherever verification occurs. Plan a verification-only mechanism
with DMS and rotate the shared key during that migration.

Agents need an active record and allowed
domain. The bootstrap admin manages access through /api/v1/agents.

## Enable in an isolated environment

Set DATABASE_URL to a dedicated PostgreSQL database, PUBLIC_ORIGIN to the
exact HTTPS origin without trailing slash, AUTH_MODE=support and COOKIE_SECURE=true.
Configure the Qikberry and ZeptoMail variables from .env.example. Set JWT_SECRET
and a separate SESSION_SECRET (each at least 32 characters) server-side.
Restart and verify mobile profile matching, device filtering, SMS and email
delivery, disabled agent rejection and rider isolation before rollout.
