---
name: Chairman video links
overview: Add remote video URLs (Drive/YouTube/OneDrive/direct) to chairman mappings, keep automatic first-name assignment when a student submits their name after registration, and play that video on first login. Exact name matching stays primary; an optional free OpenRouter fallback can help only when the exact key misses.
todos:
  - id: schema
    content: Add ChairmanVideo sourceType/sourceUrl and Student.chairmanVideoUrl via a new Prisma migration
    status: completed
  - id: url-playback
    content: Parse/convert Drive/YouTube/OneDrive/direct URLs and return a playback object from GET /me/chairman-video
    status: completed
  - id: resolver
    content: Resolve FILE or URL mappings at profile save; skip initials; optional free OpenRouter fallback
    status: completed
  - id: admin-ui
    content: "Admin mapping form: first name + file upload or external link; Apply/assign URL mappings"
    status: completed
  - id: student-player
    content: "Student chairman page: video tag for files/direct URLs, iframe for embeds"
    status: completed
isProject: false
---

# Chairman video: remote links + auto first-name mapping

## Current state

Personalized chairman videos already exist:

- Admin maps **first name key → uploaded `.mp4`** in [`admin/src/pages/admin/chairman.tsx`](admin/src/pages/admin/chairman.tsx)
- After register, the student enters **full name** on profile setup ([`student/src/pages/profile-setup.tsx`](student/src/pages/profile-setup.tsx) → `PUT /api/students/me`)
- Server assigns a video via [`resolveChairmanVideo()`](api/src/lib/chairman.ts) using the first token of `fullName` (`"Venkatesh Murty"` → `venkatesh`)
- Onboarding then sends them to `/onboarding/chairman` on first login ([`api/src/lib/onboarding.ts`](api/src/lib/onboarding.ts))

**What is missing:** mappings can only point at files on disk. `resolveChairmanVideo()` also **requires the file to exist**, so a Google Drive / YouTube link could never be assigned or played.

Registration itself still has no name (email/phone/password only). Mapping therefore runs at **profile save**, which is the first moment the first name exists — immediately after registration, before the chairman video / dashboard. That matches the intended “register → map by first name → play on first login” flow. Name will **not** be moved onto the register form.

```mermaid
flowchart TD
  Admin["Admin saves mapping\nfirstName + file or URL"] --> Catalog["ChairmanVideo catalog"]
  Register["Student registers"] --> Profile["Profile: full name"]
  Profile --> Resolve["resolveChairmanVideo"]
  Catalog --> Resolve
  Resolve --> Snapshot["Student snapshot\nfilename or url"]
  Snapshot --> FirstLogin["First login: chairman page"]
```

## 1. Schema (new migration only)

Update [`api/prisma/schema.prisma`](api/prisma/schema.prisma):

- `ChairmanVideo`
  - add `sourceType` enum `FILE | URL` (default `FILE`)
  - keep `filename` but make it **nullable**
  - add nullable `sourceUrl`
- `Student`
  - add nullable `chairmanVideoUrl` (snapshot of the remote link, same pattern as `chairmanVideoFilename`)

Existing rows stay `FILE` + filename. New migration; do not edit old SQL.

Onboarding becomes “needed” when **either** `chairmanVideoFilename` **or** `chairmanVideoUrl` is set.

## 2. URL parsing and playback (server-owned)

New helper in [`api/src/lib/chairman.ts`](api/src/lib/chairman.ts) (or `chairman-url.ts`):

- Accept **https** URLs only; reject `javascript:`, `data:`, etc.
- Classify and convert to a playable form:
  - **YouTube** (`watch`, `youtu.be`, `shorts`, `embed`) → iframe `https://www.youtube.com/embed/{id}`
  - **Google Drive** (`/file/d/{id}/`, `open?id=`) → iframe `https://drive.google.com/file/d/{id}/preview`
  - **OneDrive / SharePoint** share links → embed URL when we can derive one; otherwise iframe the original https URL
  - **Direct media** (`.mp4` / `.webm` / `.m3u8` or unknown https) → `<video src>`
- Do **not** proxy remote bytes through the API (avoids SSRF and 80 MB upload limits). Drive/YouTube play in an iframe; the admin UI will note that Drive links must be **Anyone with the link can view**.

`GET /api/students/me/chairman-video` will return a playback object instead of only a media path:

```ts
{
  enabled, viewed, filename,
  playback: null | {
    mode: 'file' | 'embed' | 'direct',
    url: string,          // API media path, embed URL, or direct https
    provider: 'file' | 'youtube' | 'gdrive' | 'onedrive' | 'direct'
  }
}
```

Students still only receive **their** assigned source.

## 3. Auto-mapping after the student gives their name

Keep the trigger on `PUT /api/students/me` (and admin `reResolveVideo` / mapping **Apply**). Extend `resolveChairmanVideo()`:

1. Normalize first name: first **real** token of `fullName`, skipping initials (`M.`, `V.`). `"Venkatesh Murty"` → `venkatesh`; `"M. Venkatesh Murty"` → `venkatesh`.
2. **Exact catalog hit** on `ChairmanVideo.firstNameKey` + `active`.
   - `FILE`: assign if the file exists (same as today).
   - `URL`: assign the stored URL (no disk check).
3. Disk convention `{FirstToken}.mp4` (uploads without a mapping row).
4. Optional **free** OpenRouter fallback — only if exact match failed **and** `OPENROUTER_API_KEY` is set (see below).
5. Generic file fallback from settings, else none.

Persist `chairmanVideoFilename` **or** `chairmanVideoUrl` (the other cleared). Apply-to-students for URL mappings must stop requiring a file on disk.

**LLM:** not required for the example (`Venkatesh Murty` → mapping `Venkatesh`). Use it only as a fail-open nickname/spelling helper:

- Env: `OPENROUTER_API_KEY` (optional), `OPENROUTER_MODEL` defaulting to `openrouter/free` so we **never** call a paid model (`:free` variants / the free router only; reject any model id that is not `:free` and is not `openrouter/free`).
- Prompt: student first name + list of existing mapping keys → return one existing key or `null`. Accept the answer only if it is in the catalog.
- Timeout ~4s; on error/timeout, fall through to generic. No LLM call when the exact key already matches.

If the key is unset, behavior stays fully deterministic.

## 4. Admin: first name → file **or** link

[`admin/src/pages/admin/chairman.tsx`](admin/src/pages/admin/chairman.tsx) create/edit form:

- First name input (server still normalizes to `firstNameKey`)
- Source toggle: **Upload / file** vs **External link**
- File path: existing select + upload
- Link path: URL text field (Drive / OneDrive / YouTube / direct https)
- Save mapping as today (`POST/PATCH /api/chairman/videos`)

Table columns show file vs link, and Apply stays enabled for valid URL mappings.

Chairman **Students** tab + [`admin/src/pages/admin/students.tsx`](admin/src/pages/admin/students.tsx) assignment dropdown: uploaded files **and** saved URL mappings (not files-only). Clearing a video clears both filename and URL snapshots.

API create/patch schemas in [`api/src/modules/chairman/routes.ts`](api/src/modules/chairman/routes.ts): require `filename` for `FILE`, `sourceUrl` for `URL`; stop calling `assertChairmanFilename` on URL rows.

## 5. Student first-login player

[`student/src/pages/chairman.tsx`](student/src/pages/chairman.tsx):

- `mode: 'file'` — keep authenticated blob fetch into `<video>` (local media needs auth)
- `mode: 'direct'` — `<video src={url}>` (do **not** blob-fetch; CORS would fail)
- `mode: 'embed'` — responsive `<iframe>` (YouTube / Drive / OneDrive)

Continue → `POST .../chairman-video/complete` unchanged.

## 6. Files to touch

- Schema + new Prisma migration; seed mappings stay file-based
- [`api/src/lib/chairman.ts`](api/src/lib/chairman.ts), [`api/src/lib/onboarding.ts`](api/src/lib/onboarding.ts)
- [`api/src/modules/chairman/routes.ts`](api/src/modules/chairman/routes.ts), [`api/src/modules/students/routes.ts`](api/src/modules/students/routes.ts)
- [`api/src/config/env.ts`](api/src/config/env.ts) + [`api/.env.example`](api/.env.example) for optional OpenRouter
- Admin chairman + students pages; student chairman page
- README note: Drive links must be publicly viewable; mapping runs at profile save

## Out of scope

- Moving full name onto the registration form
- Proxying Drive/YouTube through the API
- Forcing the student to finish playback before Continue
- Generic fallback as a remote URL (keep `generic.mp4` in settings)
