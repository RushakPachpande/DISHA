---
name: QR session payload
overview: Encode session date, time window, title, and token in the attendance QR. On scan, the server must match all of those to one today-and-in-window session so leftover QRs cannot mark a previous session.
todos:
  - id: encode-qr-payload
    content: Encode name, date, start, end, and token into the activate QR JSON payload
    status: completed
  - id: validate-payload-mark
    content: Require those fields on POST /mark and match them to the token's DB session plus today/window
    status: completed
  - id: student-parse-admin-copy
    content: Parse QR JSON in the student app and POST all fields; update admin QR helper text
    status: completed
isProject: false
---

# Bind QR payload to the current session

The QR currently encodes **only the raw token** ([`QRCode.toDataURL(token)`](api/src/modules/attendance/routes.ts)). The student app posts that string as `token`. A leftover QR from morning or yesterday still points at **that** session. If that session were still `active` and its clock window somehow matched, it could be marked.

You want the QR to **identify** the session (date, window, title) plus the secret token, and for a scan to succeed only when that identity is **today’s live session**. Scanning an old QR must fail. It must not mark the old session, and it must not silently mark a different current session.

Server remains the authority. The student app only parses the QR and sends the fields; it does not decide pass/fail.

```mermaid
flowchart TD
  activate[Admin activates QR]
  payload["QR JSON: name, date, start, end, token"]
  scan[Student scans]
  post[POST /mark with all fields]
  lookup[Lookup session by token hash]
  match{Payload name date window match DB?}
  today{Session is today and now in window?}
  mark[Create present record]
  reject[Reject INVALID_QR or NOT_TODAY or WINDOW_CLOSED]
  activate --> payload --> scan --> post --> lookup --> match
  match -->|no| reject
  match -->|yes| today
  today -->|no| reject
  today -->|yes| mark
```

## QR contents

On activate, encode compact JSON (not a URL, not token-only):

```json
{"v":1,"n":"Day 1 - Inauguration","d":"2026-08-16","s":"12:00","e":"12:30","t":"<token>"}
```

- `n` = session title
- `d` = calendar date `YYYY-MM-DD`
- `s` / `e` = window `HH:mm` (same as create/edit)
- `t` = existing secret token (still stored only as `qrTokenHash`)

Helper `encodeAttendanceQrPayload` / time formatters in [`api/src/lib/attendance.ts`](api/src/lib/attendance.ts). [`activate`](api/src/modules/attendance/routes.ts) uses `QRCode.toDataURL(payloadJson, ...)`.

Existing token-only QRs stop working after re-activate (expected).

## Mark API

Extend [`markSchema`](api/src/modules/attendance/routes.ts):

- `token`, `name`, `scheduledDate`, `startTime`, `endTime` (plus existing lat/lng/accuracy)

[`validateAndMark`](api/src/lib/attendance.ts):

1. Resolve session by `hashToken(token)` — unknown token → `INVALID_QR`
2. Payload `name` / `scheduledDate` / `startTime` / `endTime` must equal the DB session (trim name; date via session calendar day; times from `startsAt`/`endsAt` as `HH:mm`) — mismatch → `INVALID_QR` (tamper or mixed leftover QR)
3. Keep existing checks: **today IST**, `active`, now inside window, geofence, no duplicate

A morning QR scanned in the afternoon fails at step 2 or 3. It cannot create a present record on morning, and cannot attach to afternoon.

## Student scan

In [`student/src/pages/attendance.tsx`](student/src/pages/attendance.tsx), parse decoded text as JSON `v:1`. If parse fails or required fields are missing, show invalid QR. Otherwise POST all fields. Duplicate the small parser in the student app (no shared package).

Treat `NOT_TODAY` / `INVALID_QR` as a failed scan, not a mark on some other session.

## Admin copy

Update the QR page line that says the code contains the token only ([`attendance-qr.tsx`](admin/src/pages/admin/attendance-qr.tsx)).

## Unchanged

- One live QR at a time (activate still deactivates others)
- Cascade delete of records
- Multiple sessions per day
- No schema/migration (payload is inside the QR image, not extra columns)
