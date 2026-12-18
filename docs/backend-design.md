# Raptee Support backend design

Proposed for review · Five staging users · Continuous production service

## Purpose and boundaries

Give each rider a private case history and let authorized support staff share a queue across devices. Preserve messages through disconnects, deployments and retries. A support case is the conversation for v1. A rider can have multiple cases. This phase covers Raptee Support only.

The existing Next.js app already signs JWTs with jose, offers preview and OIDC sessions, stores cases and messages, and refreshes the inbox through EventSource and PostgreSQL notifications. Preview assigns a workspace per browser. Raptee staff share an inbox while riders have separate identities. Changing only the database URL would preserve the wrong isolation model.

## Components and deployment

```mermaid
flowchart TD
  R[Rider and agent clients] -->|HTTPS and WSS| L[HTTPS load balancer]
  L --> N[Next.js UI and API]
  L -->|/ws| W[WebSocket gateway]
  N --> A[Identity and permissions]
  W --> A
  A --> P[OTP provider or existing identity service]
  N --> C[Case and message service]
  W --> C
  C --> D[(Private PostgreSQL)]
  D -->|Change signals| W
  N -->|Authorize uploads and downloads| S[Private S3 media]
  R -->|Short lived signed upload| S
  S --> Q[Media validation worker]
  Q --> D
```

Keep one TypeScript repository and shared business logic. Start with one ECS task running Next.js and a small Node WebSocket process. Route /ws through a reverse proxy in the task if the service exposes one port. Confirm upgrade forwarding and idle timeouts in staging. The current standalone Next.js build needs an explicit gateway build and startup path. Keep HTTP send and SSE refresh available during migration. Scale gateways separately only when connection counts or deployments justify it.

Use private RDS PostgreSQL with encrypted connections, migrations, backups and a restore rehearsal. Only application roles should reach the database. Use a separate media bucket from deployment archives. Keep provider credentials and signing keys in Secrets Manager. Separate staging and production databases, keys, buckets and provider settings. Use synthetic staging records and controlled test recipients.

## Identity and sessions

1. POST /api/auth/otp/start accepts channel, destination and login surface. Normalize phones to E.164 and emails according to the staff directory. Return a generic accepted response and opaque challenge ID even for unknown accounts. Send only to eligible destinations.
2. Prefer Raptee's existing verified rider identity service if available. Otherwise use managed OTP verification. Bind each challenge to the normalized destination, purpose and initiating session. Proposed defaults are five minutes, five attempts and 60 seconds between sends. Rate limit by destination, IP and device across tasks, cap SMS spend and invalidate prior codes on resend. Never log codes or tokens.
3. POST /api/auth/otp/verify consumes the challenge once. Verify the provider result and recheck account status. Map a rider to an immutable Support UUID (`cs_id`). An unfamiliar number must never inherit vehicle records without verified ownership. Keep account recovery and number changes separate. For staff, require an active invitation or directory entry. Never accept a role from a login payload. Email OTP alone is one factor. Prefer corporate SSO with MFA for privileged staff.
4. Issue a signed access JWT with sub, session ID, issuer, audience, issued time and expiry. Start with 15 minutes. Pin algorithm and validate signature and claims. Keep web tokens in Secure, HttpOnly, SameSite cookies with exact Origin checks on writes. Native clients use OS secure storage. Rotate opaque refresh tokens on use, store only hashes, and revoke the session family on reuse. Serialize browser refresh across tabs. Proposed absolute session limits are 12 hours for agents and 30 days for riders.
5. Logout revokes the device session. Account suspension revokes all sessions and disconnects active sockets. Recheck membership on protected actions and before outgoing delivery. Keep preview role selection unavailable in real environments. Fail startup if live mode lacks database, signing configuration or PUBLIC_ORIGIN.

For Indian domestic SMS delivery, check the existing vendor, DLT entity, sender and approved templates before integrating. See [AWS India SMS registration](https://docs.aws.amazon.com/sms-voice/latest/userguide/registrations-sms-senderid-india.html).

## Logical PostgreSQL schema

Use UUID keys and UTC timestamps. Preserve existing case IDs, references, version checks and message sequence numbers. Use foreign keys to link cases to riders and messages to cases. Use separate public response types to exclude staff data.

| Table | Key fields and constraints |
|---|---|
| users | id, display_name, status, created_at |
| identities | user_id, provider, provider_subject, channel, verified_at, protected contact value. Unique provider subject per provider |
| riders | user_id PK, cs_id UUID unique and required, ownership_verified_at |
| agents | user_id PK, employee_id, team_id, status. Unique employee ID |
| roles, role_permissions, agent_roles | Named roles, permission codes and grants scoped by team. Unique grant per agent, role and scope |
| challenges | id, purpose, destination_digest, provider_ref, expires_at, attempts, consumed_at. Purge expired rows |
| sessions | id, user_id, device_id, expires_at, revoked_at |
| refresh_tokens | id, session_id, token_hash unique, used_at, expires_at. Retain used hashes until expiry for replay detection |
| cases | id, cs_id, vin_no nullable, team_id, owner_agent_id nullable, subject, category, status, version, last_seq, updated_at, request_key |
| messages | id, case_id, seq, sender_user_id, visibility, type, body nullable, payload JSONB, schema_version, request_key, created_at. Unique (case_id, seq) and (case_id, sender_user_id, request_key) |
| attachments | id, case_id, uploader_id, message_id nullable, object_key unique, detected_type, bytes, checksum, scan_status, expires_at |
| case_reads | case_id, user_id, last_read_seq, read_at. One row per pair, advances only |
| widget_responses | prompt_message_id, responder_id, value JSONB, submitted_at. Unique pair for single submission |
| audit_events | actor_id, action, target_id, timestamp, request_id. Record grants, assignment, sensitive access and moderation without copying chat bodies |

Index queue by team, status and updated time. Index rider history by cs_id, vin_no and updated time. Group cases with a null vin_no into one general timeline per cs_id. Use the unique case sequence index for paging. Add a case participant table only if guests or multiple riders are introduced.

## Authorization

| Actor | Initial scope |
|---|---|
| Rider | Own cases, public messages and public attachments only. May respond to prompts and confirm or reject resolution |
| Agent | Read team queue, claim unassigned cases, reply and add notes on assigned cases |
| Supervisor | Team reassignment, review and escalation |
| Admin | Manage staff and grants. Transcript access requires a separate permission |

Implement permission checks now, with only rider and agent workflows enabled initially. Centralize checks in the service layer for HTTP, sockets, search, exports and signed media URLs. Deny by default. Use a conditional update on owner and version so only one simultaneous claim succeeds. Staff notes must never appear in rider events, previews, unread counts or media links.

## Live messaging protocol

Authenticate WSS upgrades with the session cookie and allowed browser Origin. For native clients use a short-lived, single-use ticket obtained over authenticated HTTPS. Keep credentials out of URLs. Track a set of connections per user and session so multiple devices work. Close expired connections and reconnect after refresh.

1. Client subscribes to a case with its last received cursor. Server checks access, registers the subscription, then fetches missed visible messages. Deduplicate by message ID during catch-up.
2. Client sends a command such as the following. HTTP fallback uses the same request key and validation.

```json
{"event":"message.send","caseId":"<uuid>","requestKey":"<uuid>","type":"text","body":"Charging stopped 🔋"}
```

3. Server derives sender from the session. Lock the case row, check authorization and state, return the existing result on identical retry, reject conflicting reuse, increment last_seq, insert the message and update the case in one transaction. Acknowledge with message ID, sequence and server time after commit. Acknowledged means saved. Mark read only on an explicit visible-message receipt.
4. Extend the existing case trigger to signal changed case IDs. Each gateway fetches authorized changes for its connections. PostgreSQL notifications are transient. Reconcile after listener recovery and periodically while connected. Page through GET /api/conversations/{id}?after=N until caught up. Use server cursors because private notes can create sequence gaps.
5. Send heartbeat every 20 seconds, reconnect with jittered backoff, retry unacknowledged commands with the original key and bound outbound queues. Typing and presence expire automatically. On mobile resume, reconnect and sync. Use push notifications later for background alerts with no sensitive content.

## Message types

| Type | Contract and handling |
|---|---|
| Text and emoji | UTF-8 plain text, escaped on render. Emoji reactions can later use a separate unique message, user and emoji tuple |
| Image and video | Attachment IDs and optional caption. Start with JPEG, PNG, WebP up to 10 MB and MP4 up to 50 MB. Confirm mobile codecs before launch |
| Location | Explicit one-time share with latitude, longitude, accuracy and capture time. Validate ranges, offer a preview and retain indefinitely by default. Only newly sent pins inherit an optional configured expiry |
| Rating and feedback | Server-issued prompt with version, allowed values and expiry. Rider submits 1–5 and optional comment. Link to case and resolution. Track unanswered separately from low scores |
| Other widgets | Allowlisted versioned types for quick replies, service booking requests or resolution confirmation. Validate actions against current state. Render a text fallback for older clients. Never execute supplied HTML |

See [media setup and retention](media-operations.md) for the current implementation. For media, authorize a case-bound intent, generate a random quarantine key and issue a short-lived signed upload. Validate actual bytes, type and size, scan, strip sensitive metadata where appropriate and publish a separate immutable clean object. Bind the verified version to the message. Reject cross-case reuse. Reauthorize each download before issuing a short-lived URL. Expire orphan uploads and delete derived files with originals.

## Delivery plan and acceptance criteria

1. **Identity and persistence.** Introduce migrations, private PostgreSQL and verified logins. Replace seed identities, hardcoded ownership and preview workspaces. Hide unconnected telemetry, analytics and customer fields behind honest empty states. Two separate browsers must share the correct case while another rider cannot access it. Verify persistence across redeploys.
2. **Live text.** Deliver subscribe, send, acknowledgement, retry, reconnect, read state and staff notes. Exercise duplicate sends, concurrent claims, socket expiry and permission removal. Verify no staff content reaches the rider.
3. **Rich messages.** Add images, location, ratings and feedback, then video. Verify blocked uploads, expired links, invalid widget actions and duplicate responses.
4. **Production.** Confirm uptime and recovery targets. Run multiple app tasks across zones if uninterrupted service is required, evaluate Multi-AZ RDS, rehearse rollback and restore, and monitor OTP delivery, send-to-ack latency, reconnects, database saturation and scan failures. Add a durable outbox for external notifications that must survive worker outages.

Keep the preview deployment separate until acceptance. Use additive migrations, deploy compatible readers before writers and roll back application versions without dropping new data. Never import synthetic cases into production.

## Decisions for Raptee

Confirm the rider identity and vehicle ownership source, agent directory and OTP providers, team visibility rules, mobile client scope, media retention and production recovery targets. These affect identity linking, authorization and infrastructure sizing.
