# Chat media setup

The rider portal, widget and agent public reply composer share [ChatMedia](../src/ui/ChatMedia.tsx). Private notes remain text-only. See the [design plan](chat-media-plan.md) for follow-up work.

## Retention

Sent content has **no automatic expiry**. Leave `MEDIA_RETENTION_DAYS=0` and `LOCATION_RETENTION_DAYS=0` or omit both. Positive whole days apply separately to future uploads and pins when their messages are committed. Existing messages retain their original expiration, including null. Enabling a future retention policy requires a review of caches, backups and object versions before announcing deletion guarantees.

The message body contains a generic label. The server encrypts the title, coordinates, file references and caption in PostgreSQL. Agent inbox summaries and quotes show the label. Media retrieval checks the parent conversation and current VIN grant on each request, including byte-range reads.

## Local verification

- Run with `AUTH_MODE=preview`, local PostgreSQL or PGlite, a fixed SESSION_SECRET and no live credentials. Set `PREVIEW_MEDIA_DIR` to a private local directory outside public assets. The default is `.data/chat-files`.
- Install FFmpeg and FFprobe on PATH or configure `FFMPEG_PATH` and `FFPROBE_PATH`. The runtime Docker image includes FFmpeg. Preview mode accepts raw uploads only for local testing and bypasses S3 and malware scanning. Never expose preview mode to untrusted uploads.
- Run `npm test`. Set FFMPEG_PATH to enable the synthetic video and audio integration test. Run `npm run check` and `npm run build`. Test attachments in a public reply, refresh, open the same conversation as the recipient and check isolation from a different rider.
- Choose a point on the map or request a one-time GPS fix. The picker and previews with Amazon Location disabled request OpenStreetMap tiles for the visible area. The browser draws the pin locally. Configured Amazon Location previews use the server. Opening the Google Maps link shares the precise point with Google. No live tracking.

## AWS preparation before deploying

1. Use a dedicated stable secret named `MEDIA_CONTENT_KEY` containing 64 random hex characters. Keep it in Secrets Manager, provision it to all replicas, back it up securely and retain it across deployments. Losing or replacing this key without re-encryption makes existing content unreadable. Preview alone can derive its test key from SESSION_SECRET.
2. Configure `AWS_REGION`, a versioned private `UPLOAD_BUCKET` for `incoming/` and a separate private `MEDIA_BUCKET` for `clean/`. Block public access and require encrypted transport and encryption at rest. No expiration policy on sent media. Clean up abandoned originals and noncurrent versions in the incoming bucket using a lifecycle rule after the upload window. Keep clean object versions and backups in the retention review.
3. Limit upload POST CORS to the exact Support origins. Allow the runtime role to sign PutObject to incoming keys, inspect tags, fetch the scanned object version and read/write sanitized media. Restrict tagging to the scanning service. Configure [GuardDuty Malware Protection for S3 with scan-result tagging](https://docs.aws.amazon.com/guardduty/latest/ug/how-malware-protection-for-s3-gdu-works.html). No untagged or unsuccessful scan may publish. Test with a harmless staging fixture and verify the returned version and checksum.
4. Set `CHAT_MAPS=true` only after granting the server Amazon Location GetStaticMap access and checking region, attribution and usage costs. Disabled by default. A draft preview transmits coordinates through the Support server when enabled.
5. Run a staging round trip before releasing. Check bucket CORS, slow networks, audio range requests, camera formats, the map marker, rejected scans, worker memory, CPU and gateway timeouts. The first version normalizes media in the server process with two concurrent processing slots per process. Move processing to isolated workers before scaling. This release has no SQS provisioning, background upload resumption or in-app video trimming.

## Upload contract

1. POST `/api/uploads` with kind, bytes, base64 SHA-256 checksum and caseId or the selected vin for a first message. A missing VIN means general support. Budget is 250 decimal MB per rolling 24 hours and 30 reservations per minute per sender. Failed or abandoned reservations remain counted until the window rolls over.
2. POST the returned form fields and file directly to the S3 policy URL within five minutes. In preview the policy is null. POST raw bytes to `/api/uploads/{id}` instead.
3. POST `/api/uploads/{id}` to check readiness. Retry pending scans with backoff. Only ready uploads can be claimed, once and within 24 hours of reservation. Uploads are bound to the authenticated sender and case or the original first-message scope.
4. Send a normal conversation request with a fresh UUID key and a content object in place of body. For a reply include type message and note false. Reuse the request key only for an identical retry.

```json
{"type":"photo","ids":["550e8400-e29b-41d4-a716-446655440000"],"caption":"Charging port"}
```

```json
{"type":"location","pin":{"title":"North gate","lat":13.06,"lng":80.21,"accuracy":25,"captured":"2026-12-18T13:00:00.000Z"}}
```

5. Request authenticated GET `/api/uploads/{id}` for content or add `?preview=1` for a thumbnail, poster or waveform. Use the appropriate signed browser surface or bearer token.

## Maintenance

Run `npm run media:cleanup` from a source checkout with dev dependencies and the target environment explicitly loaded. Check the counts before running `npm run media:cleanup -- --apply` with a maintenance role that can delete clean objects. This operation removes up to 100 unclaimed files older than 24 hours or files linked to explicitly expired messages per run, including derivatives. It clears expired encrypted payloads and retains timeline placeholders. Repeat until caught up. It never targets sent messages with null expiry. Schedule this separately. No cleanup job or AWS resource is created by the code change.
