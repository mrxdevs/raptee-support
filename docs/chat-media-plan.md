# Raptee Support · Location and media sharing

**Retention decision.** Keep all sent photos, videos, audio, captions and shared locations indefinitely by default. Temporary upload credentials and abandoned files have independent lifetimes. This document describes the design target. See [implementation and rollout](media-operations.md) for current behaviour and required AWS configuration.

## What a rider sees

Use the same attachment menu in [Thread](../src/ui/Thread.tsx) for `/rider`, the [popup widget](../public/widget.js) and public agent replies. Defer attachments in internal notes. Keep typing and text messages available when the camera, microphone, map or upload service is unavailable.

1. Choose **General support** or an authorized motorcycle. Tap **+** and choose Location, Photo, Video or Audio. Show the chosen destination throughout the preview.
2. Review the content locally, edit the title or caption, remove an item or cancel. Request camera, microphone or location permission only after the corresponding action. Allow file selection when capture is unsupported. Cancel stops recording and releases local media and object URLs.
3. **Send** locks the destination to this draft. Show per-file progress, then **Checking files**. A failed item offers retry, remove or cancel. Never silently redirect an upload if the selected VIN changes or access is revoked.
4. Publish one message only when every retained item is ready. Its timestamp, unread count and delivery receipts begin at publication. The recipient sees no broken or unscanned attachments. Retrying a completed send returns the original message.

### Proposed limits and presentation

| Type | Allowed per message | Before sending | In the conversation |
| --- | --- | --- | --- |
| Location | One static pin. Title up to 80 characters | Show pin, editable title, capture time and accuracy. Allow moving the pin or selecting manually. | Compact map above the title, time, accuracy and **Open in Maps**. Expand on tap. |
| Photos | 1–5 JPEG, PNG or WebP, 10 MB each, 40 megapixels each | Show a removable thumbnail strip, file sizes and optional shared caption. | One large image or a grid. Show four tiles and +1 for a fifth. Tap to zoom or swipe. |
| Video | One MP4 or MOV, 50 MB and 60 seconds maximum | Show a playable preview, duration and size. Offer trim or reselect when too long. | Poster frame with play control and duration. Stream on tap with seek, captions when supplied and full screen. No autoplay. |
| Audio | One M4A, MP3, Ogg or WebM audio file, 10 MB and 3 minutes maximum | Record or attach. Show timer, waveform, play back, discard and re-record. Stop at 3 minutes and wait for confirmation. | Play or pause, seek, elapsed and total time, 1× or 1.5× speed. Only one recording plays at a time. |

Use decimal MB. Accept exact limits and reject any exceeded limit. Apply 50 MB total per message, one media type per message, one optional 500-character caption for files, and a starting daily upload budget of 250 MB per rider across all VINs. Apply an independent staff budget per agent. Keep ordinary text at 4,000 characters. Start with two concurrent transfers per sender. Revisit limits using rejection rates, bandwidth and processing costs.

Reserve bytes atomically at intent creation, count retries once for the same verified bytes, and release unused reservations on cancellation or expiry. Rate-limit failed intents separately. Validate size and duration before upload where possible and enforce actual values again server-side. A 42 MB video lasting 75 seconds fails the duration check. A 63 MB clip lasting 40 seconds fails the size check. Explain what to reduce and preserve the draft. Validate codecs with real Android and iOS fixtures before advertising support. Explicitly reject unsupported HEIC files until conversion is tested.

### Location card

The rider can name a pickup point, for example **North gate, beside the charger**. Default to **Shared location** if blank. Show **Captured at 4:12 PM · Accurate to about 25 m** for GPS or **Manually placed pin** for an adjusted point. Display a stale-fix warning and offer refresh. Never imply ongoing tracking. Do not read vehicle telemetry or infer a location from a photo.

Use an authenticated map endpoint backed by [Amazon Location static maps](https://docs.aws.amazon.com/location/latest/APIReference/API_geomaps_GetStaticMap.html). Test regional availability, pricing, attribution and provider terms first. The client sends an opaque message ID. The server authorizes it and renders a map on demand. Avoid coordinates in application URLs, logs and analytics. For a private draft use a pin preview with user consent for rendering through the map provider. Disclose that opening an external maps app shares the coordinates. If the map fails, keep the title and explicit open action available. If permission is denied, support a manual pin or text directions.

## Storage and access

Use the existing AWS Mumbai staging environment initially. Separate staging and production resources. No new dependency on Dino Backend V2.

| Where | Stored data | Proposed lifecycle |
| --- | --- | --- |
| Browser memory | Draft previews and recording buffers | Clear on cancel, send, sign-out or account switch |
| Private S3 quarantine | Original upload at a random object key, pinned to a specific uploaded version | Delete after processing or rejection. Sweep abandoned uploads and noncurrent versions within 24 hours |
| Private S3 clean media | Sanitized full-size image and thumbnail, normalized video and poster, or playable audio and waveform | Keep sent objects indefinitely. Sweep unclaimed clean objects after 24 hours |
| RDS PostgreSQL | Message references, attachment IDs, scope, order, processing status, size, media type, dimensions, duration and expiry | No default expiry. If later enabled, retain a placeholder and remove expired content |
| Encrypted PostgreSQL message content | Message ID, encrypted title and coordinates, accuracy, capture time, source and expiry | Keep sent locations indefinitely. Do not persist the map image |

Keep file bytes out of PostgreSQL and ECS container storage. Use separate private buckets, public access blocked, encryption at rest and least-privilege roles. Do not place phone numbers, VINs, coordinates or original file names in S3 keys. Audit access by opaque identity and message IDs. Exclude precise location, URLs, tokens and file bodies from logs. Define backup retention and deletion on restore before rollout. A downloaded copy cannot be recalled.

### Request flow

1. **Authorize.** The server resolves `cs_id` and optional `vin_no` from the verified rider and selected conversation. Reuse [case authorization](../src/chat/service.ts) and current Dino grants. For a first message, bind the intent to the verified customer, selected VIN or general chat, sender and request key. Resolve the case in the final transaction. For agent replies derive scope from the accessible case. An owner cannot read another rider's files on a shared VIN.
2. **Upload.** Proposed `POST /api/uploads` issues one 5-minute signed S3 upload policy per file, bound to the quarantine key, size limit and checksum. Send files directly to S3 over HTTPS. Allow only approved client origins. Persist intent IDs, never signed URLs. Reauthorize retries. Quarantine versions prevent replacement of already validated bytes.
3. **Process.** S3 events feed SQS and a separate restricted worker. Deduplicate by intent and object version. Check file signatures, decode with resource limits, enforce dimensions and duration, scan for malware, normalize orientation and strip metadata including GPS. Generate a small thumbnail, an MP4 playback copy and poster, or an audio playback copy and waveform as appropriate. Publish only validated derivatives. Failed scans and timeouts stay private. Retry transient failures and alert on a dead-letter queue.
4. **Publish.** Add a content type separate from the existing sender kind. Extend the create and reply routes with a validated choice of text, location or ordered attachment IDs. Accept media without a text body. Store a generic fallback like **3 photos** or **Location shared** for older clients. Store sensitive content separately. Enforce sender, scope, expiry and single-use binding inside the message transaction. Identical retries reuse the message. Changed payloads with the same key return a conflict.
5. **Preview.** History returns authorized attachment descriptors. Lazy-load thumbnails. On tap reauthorize and issue a short-lived read link, initially 60 seconds. Refresh on authorized seek or reconnect. [S3 signed URLs](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html) can be reused until expiry. If immediate revocation is required, proxy authenticated range reads. Use an authenticated, non-cacheable endpoint for location. Quotes, notifications, inbox summaries and SSE must never contain coordinates, titles, signed links or raw attachments.
6. **Optional future expiry.** Enforce expiry on reads even if deletion jobs lag. Clear active players and cached previews on logout, access loss or expiry. Purge originals, derivatives, versions and sensitive fields with a retryable job. Show **Location expired** or **Media expired** in the original message position. Check cleanup against [OWASP upload guidance](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html) and review retention with support operations before launch.

## Release order and checks

1. Add the content contract, first-message binding, access checks and expiry handling. Launch the titled location card and photos first behind separate feature flags.
2. Add audio recording, playback and permission fallbacks. Add video last after measuring transcode time, mobile data use and playback compatibility.
3. Test in a 320 px rider view, the 480 px popup, desktop agent inbox, Android Chrome and iOS Safari. Cover denied permissions, slow networks, background interruptions, duplicate events, forged file types, exact limits and one byte or second over, failed scans, revoked grants mid-upload, expired links, quote privacy and two users on one VIN.
4. Track upload failures by reason, processing delay, storage, download traffic, map renders and deletion backlog. At 100 uploads/day averaging 5 MB, storage grows by about 15 GB every 30 days before previews, additional copies, quarantine and backups. Measure real usage before committing to quotas.
