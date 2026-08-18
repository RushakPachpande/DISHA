---
name: Revamp T&C settings
overview: Revamp the admin Terms & Conditions card so admins edit a plain-text agreement sentence and a highlight phrase (turned into the student `<a>`), and choose either an uploaded PDF or an external URL. No Prisma migration — new keys go on existing SystemSetting rows.
todos:
  - id: settings-keys
    content: Add sourceType/sourceUrl to AppSettings, Zod PUT schema, seed defaults, and URL validation
    status: completed
  - id: public-policy
    content: Resolve public registration-policy url from FILE vs URL; set FILE on PDF upload
    status: completed
  - id: admin-card
    content: "Revamp Settings T&C card: agreement text, highlight, live preview, PDF vs link radios"
    status: completed
  - id: student-label
    content: Wrap highlight phrase in the register checkbox; keep legacy <a> parsing
    status: completed
  - id: deploy-log
    content: Add deploy/CHANGES.md entry for API restart and frontend rebuilds
    status: completed
isProject: false
---

# Revamp Terms & Conditions

Registration T&C already exists as **Registration policy** on Settings. The unused `registrationPolicyLabel` key, HTML `<a>` markup in the message, and PDF-only source are the gaps. This revamp keeps the same register-time checkbox and `agreedToPolicy` gate.

```mermaid
flowchart LR
  admin[Admin Settings]
  settings[SystemSetting keys]
  public["GET /api/public/registration-policy"]
  student[Student register checkbox]
  admin --> settings
  settings --> public
  public --> student
  admin -->|"POST PDF"| disk["MEDIA_DIR/policies"]
  disk --> public
  admin -->|"Save URL"| settings
```

## Admin UI — [admin/src/pages/admin/settings.tsx](admin/src/pages/admin/settings.tsx)

Rename the card to **Terms & Conditions**. Controls:

- **Require agreement** (existing switch)
- **Agreement text** — textarea bound to `registrationPolicyMessage` (plain sentence, no HTML). Placeholder: `I have read and agree to the Terms & Conditions`
- **Highlight text** — input bound to `registrationPolicyLabel` (the words that become the `<a>`). Helper: must appear in the agreement text
- **Live preview** of the checkbox label with the highlight styled as a link
- **Source** — `RadioGroup` (same pattern as [admin/src/pages/admin/chairman.tsx](admin/src/pages/admin/chairman.tsx)):
  - **Upload PDF** — existing file input (`POST /api/admin/settings/policy`, PDF, 10 MB). Show current filename + open link
  - **External link** — URL input saved with the rest of Settings. Open-in-new-tab preview when valid

Warn in the card if agreement is required but neither a PDF nor a URL is set (checkbox still shows; highlight is not clickable).

## Settings keys — no migration

[`SystemSetting`](api/prisma/schema.prisma) is key/value JSON. Add two keys in [api/src/lib/settings.ts](api/src/lib/settings.ts) (and seed via `DEFAULT_SETTINGS`):

| Key | Default | Role |
|---|---|---|
| `registrationPolicyLabel` | `Terms & Conditions` | Highlight / `<a>` text |
| `registrationPolicyMessage` | `I have read and agree to the Terms & Conditions` | Checkbox sentence |
| `registrationPolicySourceType` | `FILE` | `FILE` or `URL` |
| `registrationPolicySourceUrl` | `null` | External https/http URL |

Existing `registrationPolicyEnabled` and `registrationPolicyFilename` stay as they are.

## API

**PUT `/api/admin/settings`** in [api/src/modules/admin/routes.ts](api/src/modules/admin/routes.ts):

- Accept `registrationPolicySourceType` (`FILE` | `URL`)
- Accept `registrationPolicySourceUrl` (trim, max 2000, `null` if empty)
- Validate URL when type is `URL`: must parse as `http:` or `https:` (generic T&C links, not chairman-video parsing)
- Keep label max 80; message max 500, empty → `null`

**POST `/api/admin/settings/policy`**: after a successful PDF upload, also set `registrationPolicySourceType: 'FILE'` so the public URL switches back to the file.

**Public DTO** in [api/src/lib/policy.ts](api/src/lib/policy.ts) `publicRegistrationPolicy()`:

- `FILE` + file on disk → `url` = `/api/public/policies/<filename>` (unchanged)
- `URL` + valid `registrationPolicySourceUrl` → `url` = that absolute URL
- otherwise `url: null`

Student `assetUrl()` already returns absolute `http(s)` URLs unchanged ([student/src/lib/api.ts](student/src/lib/api.ts)).

Leave `GET /api/public/policies/:filename` as-is for uploaded PDFs.

## Student register — [student/src/pages/register.tsx](student/src/pages/register.tsx)

`PolicyAgreementLabel` takes `message`, `label`, and `url`:

1. If `message` still contains legacy `<a>…</a>`, keep current split (existing saved copy keeps working)
2. Else use `message` or fall back to `I have read and agree to the {label}`
3. Wrap the first case-insensitive match of `label` in `PolicyLink`
4. If the highlight is not in the sentence, append a space + linked highlight so the document remains reachable

Drop hardcoded `DEFAULT_LINK_TEXT`.

## Out of scope

- No new Prisma models or migrations
- T&C stays registration-only; acceptance is still not stored on `Student`
- Uploads stay PDF-only
- No student-guide rewrite (checkbox UX is the same)

## Deploy

Create [deploy/CHANGES.md](deploy/CHANGES.md) (file does not exist yet): pull → API restart → rebuild/re-serve admin and student. No new env vars, no `prisma migrate`.
