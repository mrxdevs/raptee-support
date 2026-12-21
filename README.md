# Raptee.HV Support

A Next.js 16 App Router application for two people working on the same case: a signed-in rider and a support agent. Includes a responsive inbox, a rider support portal, an embeddable launcher, a server-side chat API, database-backed transcripts, and case resolution.

## Test the two sides

1. Open `/` and choose **Enter agent test workspace**. Review Arjun’s charging case, send a public reply, then add an internal note. Propose a resolution from Case details.
2. Follow **Rider view** and choose **Sign in as test rider** in the same browser. Open Arjun’s case. The public reply appears in history. The internal note is staff-only. Choose **Yes, close my ticket** or **I still need help** under Case details. On a phone, open **Details** from the conversation.
3. Start a new case on the rider page, switch to the agent view, and claim it from Unassigned. Refresh to verify persistence.

Each preview browser receives an isolated sample workspace. Sign in at `/` first, then open `/rider` in a second tab of the same browser profile. Both roles stay signed in independently. Preview mode is for synthetic data. OIDC mode uses real identity claims, requires PostgreSQL and disables persona switching and sample seeding.

## Run locally

Use Node 24, npm and an empty data directory. Dependencies are pinned in the lockfile.

```sh
npm ci
cp .env.example .env.local
```

Set SESSION_SECRET in .env.local to the output of `openssl rand -hex 32`. Run `npm run dev` and open http://localhost:3000. The first preview login initializes embedded PostgreSQL in .data. Use a different directory through PREVIEW_DATA_DIR if required.

Build with `npm run build`. The Dockerfile packages the standalone server, public files and Next static assets. Set runtime environment variables on the container. For a persistent local preview, mount a writable volume at PREVIEW_DATA_DIR. Set COOKIE_SECURE=false only for local HTTP. For the Cloud test instance, HTTPS and secure cookies are enabled.

## Chat attachments

See [media setup and retention](docs/media-operations.md) for local preview, private AWS storage, optional map previews and validation.

## Architecture

See the [V2 identity and rider support plan](docs/v2-rider-identity.md) for the proposed Dino-Backend, Dino-App and Raptee Support changes, migration steps and release checks.

| Layer | Location | Responsibility |
|---|---|---|
| Next.js pages | app/page.tsx, app/rider, app/widget | Agent and rider entry points, web launcher destination |
| React features | src/ui | Session entry, responsive inbox, conversation, composer, context, case creation and confirmation |
| HTTP boundary | app/api | Runtime schema validation, origin checks, HTTP status mapping, no-store responses |
| Identity | src/auth | OIDC authorization code flow with PKCE, signed HTTP-only session, issuer-verified claims and staff-group mapping |
| Domain | src/chat | Ownership, visibility, claim/resolve/confirm/reopen transitions, replay detection and ordered transcripts |
| Persistence | src/db | PostgreSQL pool and transaction boundary, initial schema, scoped live-update notifications. Embedded PGlite uses the same schema for single-process testing. |
| Delivery | Dockerfile, .github/workflows/check.yml, tests | Multi-stage Node image, CI with a separate PostgreSQL service, domain regression suite |

POST writes verify browser Origin, validate input and authorize the session against the tenant and rider. A public message and a private note use distinct kinds. The history query removes internal notes before serialization. A write locks the case row and appends the next sequence inside the transaction. A unique sender request key makes retries safe; conflicting content returns 409. Workflow changes include the last observed version.

PostgreSQL emits a notification on committed case changes. Each application process maintains a shared LISTEN connection. Server-sent events send a refresh signal to authorized clients. Clients read the canonical transcript through the scoped API. Sequence catch-up and periodic polling recover missed signals. The SSE transport carries no message content. It intentionally differs from the original Socket.IO proposal for this web testing release.

## Routes and integration

| Route | Purpose |
|---|---|
| / | Agent workspace |
| /rider | Customer support history and new case |
| /widget | Compact rider entry point |
| /widget.js | Website launcher script that opens the support origin for sign-in |
| GET /api/session | Current identity and test-mode flag |
| /api/auth/start and /api/auth/callback | OIDC login and callback |
| GET/POST /api/conversations | Auth-scoped list and idempotent create |
| GET /api/conversations/{id}?after=N | Ticket and up to 100 visible messages after sequence N |
| POST /api/conversations/{id} | Idempotent message or versioned workflow command |
| GET /api/events | Scoped refresh stream |
| GET /api/health | Database readiness |

Embed the widget by loading `<script defer src="https://YOUR-SUPPORT-HOST/widget.js"></script>` on the website. The support window authenticates on its own origin. Confirm the identity provider’s existing Raptee SSO session and customer-subject mapping before connecting it to the production website.

## AWS staging deployment design

Publish the Docker image to ECR. Run stateless ECS Fargate tasks behind an HTTPS ALB. Set PUBLIC_ORIGIN to the external HTTPS origin and allow the exact callback URL at the IdP. Use AUTH_MODE=oidc, OIDC_ISSUER, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET, OIDC_AGENT_GROUP, SESSION_SECRET and a TLS-verified DATABASE_URL for private RDS PostgreSQL 16+. Supply secrets via Secrets Manager. The issuer must be explicitly approved to authenticate both riders and staff, and its staff-group claim must be administrator-controlled. Enforce employee MFA in the IdP. Rotate the session signing key to invalidate existing sessions.

Use the same signing key and database across replicas. Budget ten database pool connections plus one LISTEN connection per task. Use /api/health for target health and set the ALB idle timeout above the 20-second heartbeat. Run point-in-time backups, restore drills and concurrency tests before setting production capacity. The initialization code establishes the first schema under a database lock; introduce versioned migrations before evolving it. The Cloud deployment is a single-process pilot with isolated sample data. It has no dependency on an AWS account.

## Verification and remaining Phase 1 work

`npm test` checks concurrent request replay, ownership, tenant isolation, private note visibility, workflow conflicts and closure/reopening. CI repeats the suite against PostgreSQL, builds and checks types. The project follows the inbox, live support and confirm-resolution flows in Figma. The authenticated mobile browser layout shares the rider UI. Native Flutter integration, staging validation of scanned uploads, typing/presence, push notifications, workforce/team-based authorization and operational load/restore targets are subsequent work. The current agent permission covers the tenant’s support inbox.

GitHub publishing is deferred at the owner’s request. Only source, synthetic fixtures and product assets belong in the repository. Runtime secrets, the test database and build outputs are ignored.
