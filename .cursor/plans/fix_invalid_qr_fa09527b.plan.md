---
name: Fix invalid QR
overview: "Invalid QR is almost certainly the new JSON payload: phones often misread `{`/`\"` in dense H-correction QRs, so parse fails or the token/name is slightly wrong. Switch to a compact delimiter format, ease scanning, and treat the token as the lookup key with DB-backed today/window checks."
todos:
  - id: compact-qr-encode
    content: Switch QR encode to PGDM1|date|start|end|token|name and ECC M; date via istYmd
    status: completed
  - id: server-match
    content: Match payload to the token's DB session with IST date/HH:mm; keep today/window/geofence checks
    status: completed
  - id: student-split-parse
    content: Parse PGDM1| payload in the student scanner and POST the fields
    status: completed
isProject: false
---

# Fix Invalid QR on scan

## Why this happens

The QR is no longer a short token. It is JSON like `{"v":1,"n":"...","d":"...","s":"...","e":"...","t":"..."}` at **error correction H** ([`activate`](api/src/modules/attendance/routes.ts)). That is denser and full of quotes/braces, which phone cameras + html5-qrcode often decode as garbage.

Then either:

- [`parseAttendanceQr`](student/src/pages/attendance.tsx) `JSON.parse` fails → **Invalid QR code** immediately, or
- JSON parses but `t` / `n` is slightly wrong → token miss or [`assertQrPayloadMatchesSession`](api/src/lib/attendance.ts) fails → same title from the API

Refreshing/recreating the session does not help: every new QR is still JSON.

Token already uniquely identifies the session. Title/date/window in the QR are for binding; they must not be so strict that a one-character scan error rejects a valid live QR.

## Change the QR format

Encode a compact, quote-free string in [`encodeAttendanceQrPayload`](api/src/lib/attendance.ts):

```text
PGDM1|{YYYY-MM-DD}|{HH:mm}|{HH:mm}|{token}|{session name}
```

Name last so `|` inside the title (rare) can be rejoined. Date via `istYmd(session.date)` (not `toISOString().slice(0,10)`, which can shift the calendar day).

Activate: keep `QRCode.toDataURL(...)` but use **`errorCorrectionLevel: 'M'`** so the code is easier to scan.

## Server mark

Still require `token`, `name`, `scheduledDate`, `startTime`, `endTime` on POST.

1. Lookup session by `hashToken(token)` — fail `INVALID_QR`
2. Confirm payload date/start/end/name against **that DB session** (IST date + `HH:mm` + trimmed name)
3. Existing **today / active / in-window / geofence / duplicate** checks on the **DB session** (not on a second guessed session)

A leftover morning QR still resolves to morning and fails window/today. It cannot attach to afternoon.

## Student parser

Replace JSON parse with a `PGDM1|` splitter in [`attendance.tsx`](student/src/pages/attendance.tsx). If the prefix is missing or fields are incomplete → invalid QR. POST the split fields as today.

## Admin

No copy change required beyond the existing “date, time window, title, and token” line.

Re-activate the QR after this ships (old JSON codes will not parse).
