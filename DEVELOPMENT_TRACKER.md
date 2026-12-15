# Raptee.HV Support Platform Development Tracker

Last reviewed 2026-12-15. This is the shared checklist for frontend, backend and delivery work.

## Status and maintenance

- `[x]` means the item is complete and supported by evidence. `[ ]` means pending or unverified.
- Update this file after each work session. Record the relevant files, test results or other evidence in the verification log before checking implementation items.
- Prior design work is recorded from the earlier conversation. The Next.js source was subsequently imported from the supplied ZIP.
- Priorities are **P0** for foundations and core workflows, **P1** for integrations and operations, and **P2** for enhancements. The sequence is provisional.

## 1. Planning and design

- [x] Capture omnichannel support requirements and feasibility.
- [x] Propose architecture and core data flow.
- [x] Capture Raptee.HV visual direction and initial design tokens.
- [x] Design email synchronization, threading and templates.
- [x] Prepare a technical design document v0.1 in the prior conversation (reported; local files unverified).
- [ ] Confirm internal API contracts, corporate email provider and WhatsApp configuration.
- [ ] Confirm official brand assets, typography, permission policies and deployment requirements.

## 2. Frontend

### P0 — Foundation and support workspace

- [ ] Complete web tooling, including linting. Next.js routing, formatting and tests are present.
- [ ] Implement Raptee.HV theme tokens, responsive layouts, accessible controls and reusable components.
- [ ] Build sign-in, session expiry and permission-aware navigation.
- [ ] Build admin screens for users, roles and granular permissions.
- [ ] Build unified inbox with search, filters, unread counts, assignment and customer classification.
- [ ] Build conversation view with message history, composer, internal notes and delivery states.
- [ ] Build ticket detail, creation, status, priority, assignment, escalation and resolution controls.
- [ ] Show customer profile, verification state and previous tickets.
- [ ] Add loading, empty, error and access-denied states to core screens.

### P1 — Channels and context

- [ ] Add live chat updates, typing indicators, presence and agent collision warnings.
- [ ] Add attachment, camera and location sharing controls where supported.
- [ ] Build email compose, reply, reply-all, forward, CC and BCC controls.
- [ ] Build email template selection, variable preview and admin template management.
- [ ] Build mailbox and WhatsApp integration settings with connection status.
- [ ] Add WhatsApp conversation and approved template selection flows.
- [ ] Build permission-aware IoT, mobile console, service history and job card tabs.
- [ ] Add SOP search and suggested replies with source links and agent review.
- [ ] Build customer-facing ticket tracking, feedback and closure screens.
- [ ] Build supervisor dashboard for SLA, queue and resolution metrics.

### P2 — Enhancements

- [ ] Add saved inbox views, bulk assignment and configurable shortcuts.
- [ ] Add language selection and expanded accessibility checks.

## 3. Backend

### P0 — Foundation and support workflow

- [ ] Scaffold backend modules, configuration, database migrations and automated tests.
- [ ] Implement authentication, session management and server-side role permissions.
- [ ] Define PostgreSQL schemas for customers, conversations, messages, tickets, assignments and audit events.
- [ ] Implement customer lookup and distinguish matched identities from verified identities.
- [ ] Implement ticket creation, unique IDs, lifecycle transitions, assignment and history.
- [ ] Implement escalation, SLA timers and notifications with retry handling.
- [ ] Implement conversation APIs and message persistence with idempotency.
- [ ] Implement WebSocket authentication, message events, typing and presence using Redis where needed.
- [ ] Implement attachment upload, validation, access control and object storage.
- [ ] Publish API contracts and enforce request validation and consistent error responses.

### P1 — Integrations and knowledge

- [ ] Implement provider adapters and secure OAuth token storage and refresh for the selected email provider.
- [ ] Implement initial email sync, webhook or polling ingestion, reconciliation and deduplication.
- [ ] Implement email threading using message headers and safe ticket association.
- [ ] Implement sending, replies, forwarding and delivery failure tracking.
- [ ] Implement versioned email templates, permissions, variable validation and rendering.
- [ ] Implement WhatsApp webhook verification, ingestion, outbound messaging and approved templates.
- [ ] Implement provider-specific messaging window and delivery status handling.
- [ ] Integrate customer, IoT, mobile console, service history and job card APIs through permission-checked adapters.
- [ ] Audit sensitive operations and apply additional authorization to vehicle actions.
- [ ] Implement knowledge document ingestion, retrieval and source-linked suggestions.
- [ ] Implement feedback collection and customer closure authorization.
- [ ] Implement reporting endpoints for queue, SLA and resolution metrics.

### P2 — Enhancements

- [ ] Implement saved filters and bulk assignment APIs.
- [ ] Add configurable automation rules and multilingual templates.

## 4. Quality and delivery

- [ ] Add frontend component and end-to-end tests for core support workflows.
- [ ] Add backend unit, integration and API contract tests.
- [ ] Test role boundaries, customer isolation, attachment access and audit coverage.
- [ ] Test duplicate webhooks, retries, out-of-order events and provider failures.
- [ ] Test email threading and WhatsApp template and window rules against provider configuration.
- [ ] Test accessibility, responsive layouts and realtime behavior.
- [ ] Configure CI checks, environment secrets and deployment pipelines.
- [ ] Configure logs, metrics, alerts, backups and restore verification.
- [ ] Complete staging acceptance testing with support and service teams.
- [ ] Document setup, operations, rollback and incident procedures.

## 5. Verification log

| Date | Item | Evidence | Result |
| --- | --- | --- | --- |
| 2026-12-15 | Initial planning review | Prior Support System Guide conversation and workspace inspection | Planning captured; implementation unverified |
| 2026-12-15 | Next.js source import | Supplied ZIP; `npm test`, `npm run check`, `npm run build` | Passed on Windows |
