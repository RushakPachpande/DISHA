# API Reference

Induction API HTTP endpoints, grouped by domain. Generated from Express route modules under `api/src/modules/*/routes.ts` and `api/src/app.ts`.

## Conventions

- **Base URL:** API host (local default port `3001`). Most routes are under `/api`.
- **Auth:** Send `Authorization: Bearer <access_token>`. Student and admin portals also use HTTP-only refresh cookies (`POST /api/auth/refresh`).
- **Roles:** `student`, `admin`, `super_admin`, `mentor`, `chairman`. Column **Auth** lists required role middleware (`Any` = any valid session; `No` = public).
- **Program scope:** Many admin routes also require `collegeId` / `courseId` query (or scoped session) via `requireProgramScope` / `requireProgramFilter` — not repeated in every Auth cell.
- **Request schemas:** Collapsible examples below each section come from Zod `validateBody` schemas. Responses are mostly ad-hoc JSON (examples only where noted).
- **Out of scope:** CloudBeaver reverse proxy (`/cloudbeaver`).

**Endpoint count:** 195 (including system/media and non-prod `/api/dev`).

---

## 1. System

Source: `api/src/app.ts`

| Method | Path | Description | Auth |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | Liveness check; returns service name and server time. | No |
| `GET` | `/media/questions/*` | Serves static question image/media files from MEDIA_DIR. | No |
| `GET` | `/media/chairman/:filename` | Streams a chairman video/media file (Bearer or media access_token). | media token or session |

<details>
<summary><b>View Schemas (GET /health)</b></summary>

**Response (200 OK):**

```json
{
  "ok": true,
  "service": "induction-api",
  "time": "2026-01-01T00:00:00.000Z"
}
```

</details>

---

## 2. Public (`/api/public`)

Source: `api/src/modules/public/routes.ts`

| Method | Path | Description | Auth |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/public/colleges` | Lists active colleges and their active courses for registration. | No |
| `GET` | `/api/public/registration-policy` | Returns registration policy metadata for a course (?courseId). | No |
| `GET` | `/api/public/policies/:filename` | Downloads a registration policy PDF for a course (?courseId). | No |
---

## 3. Authentication (`/api/auth`)

Source: `api/src/modules/auth/routes.ts`

| Method | Path | Description | Auth |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/register` | Registers a new student and returns auth session. | No |
| `POST` | `/api/auth/login` | Student login; returns access token and sets refresh cookie. | No |
| `POST` | `/api/auth/admin/login` | Admin/mentor/chairman portal login. | No |
| `POST` | `/api/auth/refresh` | Rotates refresh cookie and returns a new access token. | No |
| `POST` | `/api/auth/logout` | Revokes current session and clears refresh cookie. | Any |
| `POST` | `/api/auth/password` | Changes password for the authenticated user. | Any |
| `GET` | `/api/auth/me` | Returns the current authenticated actor (student or portal user). | Any |

<details>
<summary><b>View Schemas (`POST /api/auth/register` — `registerSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "firstName": "string",
  "lastName": "string",
  "email": "user@example.com",
  "password": "string",
  "confirmPassword": "string",
  "phone": "string",
  "specializationId": "00000000-0000-0000-0000-000000000000",
  "collegeId": "00000000-0000-0000-0000-000000000000",
  "courseId": "00000000-0000-0000-0000-000000000000",
  "agreedToPolicy": false,
  "hasMedicalCondition": false,
  "medicalCondition": "string",
  "emergencyContact": {
    "name": "string",
    "phone": "string",
    "relationship": "string"
  }
}
```

</details>

<details>
<summary><b>View Schemas (`POST /api/auth/login` — `loginSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "email": "user@example.com",
  "password": "string"
}
```

**Response (200 OK) — illustrative:**

```json
{
  "token": "eyJhbGciOi...",
  "student": { "id": "...", "email": "user@example.com" }
}
```

</details>

<details>
<summary><b>View Schemas (`POST /api/auth/refresh` — `refreshSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "audience": "student"
}
```

</details>

<details>
<summary><b>View Schemas (`POST /api/auth/password` — `changePasswordSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "currentPassword": "string",
  "newPassword": "string",
  "confirmPassword": "string"
}
```

</details>

---

## 4. Students (`/api/students`)

Source: `api/src/modules/students/routes.ts`

| Method | Path | Description | Auth |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/students/me` | Current student profile and onboarding state. | student |
| `PUT` | `/api/students/me` | Updates the current student profile. | student |
| `GET` | `/api/students/me/dashboard` | Student home dashboard summary. | student |
| `GET` | `/api/students/me/history` | Current student score/history breakdown. | student |
| `GET` | `/api/students/me/group-history` | Current student group score history. | student |
| `GET` | `/api/students/me/group` | Current student group membership details. | student |
| `POST` | `/api/students/me/group-selection` | Student selects or confirms group membership. | student |
| `GET` | `/api/students/me/chairman-video` | Resolves the assigned chairman video for the student. | student |
| `POST` | `/api/students/me/chairman-video/progress` | Records chairman video watch progress. | student |
| `POST` | `/api/students/me/chairman-video/complete` | Marks chairman video as completed. | student |
| `GET` | `/api/students` | Lists students (staff; program-scoped). | admin|mentor|super_admin |
| `GET` | `/api/students/ids` | Lists student IDs for bulk operations (staff). | admin|mentor|super_admin |
| `GET` | `/api/students/college-email/sample.xlsx` | Downloads college-email import sample workbook. | admin |
| `POST` | `/api/students/college-email/import` | Imports/updates college emails from workbook (multipart). | admin |
| `POST` | `/api/students/:id/password` | Admin resets a student password. | admin |
| `DELETE` | `/api/students/:id` | Deletes a student (admin password confirm). | admin |
| `GET` | `/api/students/:id/history` | Score history for a student (staff/chairman). | admin|mentor|chairman|super_admin |
| `GET` | `/api/students/:id` | Student detail for staff. | admin|mentor|super_admin |
| `POST` | `/api/students/bulk-update` | Bulk-updates students (group, active, etc.). | admin |
| `PATCH` | `/api/students/:id` | Admin patches a student record. | admin |

<details>
<summary><b>View Schemas (`PUT /api/students/me` — `profileSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "firstName": "string",
  "lastName": "string",
  "fullName": "string",
  "specializationId": "00000000-0000-0000-0000-000000000000",
  "collegeId": "00000000-0000-0000-0000-000000000000"
}
```

</details>

<details>
<summary><b>View Schemas (`POST /api/students/me/group-selection` — `groupSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "groupId": "00000000-0000-0000-0000-000000000000"
}
```

</details>

<details>
<summary><b>View Schemas (`POST /api/students/:id/password` — `resetPasswordSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "password": "string",
  "confirmPassword": "string",
  "mustChangePassword": false
}
```

</details>

<details>
<summary><b>View Schemas (`POST /api/students/bulk-update` — `bulkUpdateSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "ids": [
    "string"
  ],
  "groupId": "00000000-0000-0000-0000-000000000000",
  "specializationId": "00000000-0000-0000-0000-000000000000",
  "collegeId": "00000000-0000-0000-0000-000000000000",
  "courseId": "00000000-0000-0000-0000-000000000000",
  "isActive": false,
  "chairmanVideoFilename": "string",
  "chairmanVideoUrl": "string",
  "chairmanVideoViewed": false
}
```

</details>

<details>
<summary><b>View Schemas (`PATCH /api/students/:id` — `adminPatchSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "isActive": false,
  "groupId": "00000000-0000-0000-0000-000000000000",
  "password": "string",
  "fullName": "string",
  "email": "user@example.com",
  "phone": "string",
  "specializationId": "00000000-0000-0000-0000-000000000000",
  "collegeId": "00000000-0000-0000-0000-000000000000",
  "courseId": "00000000-0000-0000-0000-000000000000",
  "chairmanVideoFilename": "string",
  "chairmanVideoUrl": "string",
  "chairmanVideoViewed": false,
  "medicalCondition": "string",
  "collegeEmail": "user@example.com",
  "reResolveVideo": false
}
```

</details>

---

## 5. Specializations (`/api/specializations`)

Source: `api/src/modules/specializations/routes.ts`

| Method | Path | Description | Auth |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/specializations` | Lists active specializations for a course (?courseId). | No |
| `GET` | `/api/specializations/all` | Lists all specializations in program scope (admin). | admin |
| `POST` | `/api/specializations` | Creates a specialization. | admin |
| `PATCH` | `/api/specializations/:id` | Updates a specialization. | admin |
| `DELETE` | `/api/specializations/:id` | Deletes a specialization (admin password confirm). | admin |

<details>
<summary><b>View Schemas (`POST /api/specializations` — `schema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "name": "string",
  "active": false
}
```

</details>

<details>
<summary><b>View Schemas (`DELETE /api/specializations/:id` — `confirmAdminPasswordSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "password": "string"
}
```

</details>

---

## 6. Colleges & Courses (`/api/colleges`)

Source: `api/src/modules/colleges/routes.ts`

| Method | Path | Description | Auth |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/colleges` | Public list of active colleges (and courses). | No |
| `GET` | `/api/colleges/all` | All colleges including inactive (admin/chairman). | admin|chairman|super_admin |
| `POST` | `/api/colleges` | Creates a college (super_admin). | super_admin |
| `PATCH` | `/api/colleges/:id` | Updates a college (super_admin). | super_admin |
| `GET` | `/api/colleges/:id/impact` | Delete-impact preview for a college. | admin |
| `POST` | `/api/colleges/:id/purge` | Purges a college and related data (password confirm). | super_admin |
| `DELETE` | `/api/colleges/:id` | Deletes a college (super_admin). | super_admin |
| `GET` | `/api/colleges/:collegeId/courses` | Lists courses under a college. | admin |
| `POST` | `/api/colleges/:collegeId/courses` | Creates a course under a college. | super_admin |
| `PATCH` | `/api/colleges/courses/:courseId` | Updates a course (incl. induction window). | super_admin |
| `DELETE` | `/api/colleges/courses/:courseId` | Deletes a course (super_admin). | super_admin |

<details>
<summary><b>View Schemas (`POST /api/colleges` — `schema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "name": "string",
  "active": false
}
```

</details>

<details>
<summary><b>View Schemas (`POST /api/colleges/:id/purge` — `confirmAdminPasswordSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "password": "string"
}
```

</details>

<details>
<summary><b>View Schemas (`POST /api/colleges/:collegeId/courses` — `courseSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "name": "string",
  "code": "string",
  "active": false,
  "inductionStartDate": "string",
  "inductionEndDate": "string"
}
```

</details>

<details>
<summary><b>View Schemas (`PATCH /api/colleges/courses/:courseId` — `coursePatchSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "name": "string",
  "code": "string",
  "active": false,
  "inductionStartDate": "string",
  "inductionEndDate": "string"
}
```

</details>

---

## 7. Groups (`/api/groups`)

Source: `api/src/modules/groups/routes.ts`

| Method | Path | Description | Auth |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/groups` | Lists active groups (students scoped to their course). | Any |
| `GET` | `/api/groups/all` | Lists all groups with members/mentor (admin, program-scoped). | admin |
| `POST` | `/api/groups` | Creates a group. | admin |
| `GET` | `/api/groups/:id/history` | Group score history (staff/chairman; mentors own group only). | admin|mentor|chairman|super_admin |
| `PATCH` | `/api/groups/:id` | Updates a group. | admin |
| `DELETE` | `/api/groups/:id` | Deletes a group (admin password confirm). | admin |

<details>
<summary><b>View Schemas (`POST /api/groups` — `schema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "code": "string",
  "name": "string",
  "capacity": 0,
  "active": false
}
```

</details>

<details>
<summary><b>View Schemas (`DELETE /api/groups/:id` — `confirmAdminPasswordSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "password": "string"
}
```

</details>

---

## 8. Chairman Videos (`/api/chairman`)

Source: `api/src/modules/chairman/routes.ts`

| Method | Path | Description | Auth |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/chairman/videos` | Lists chairman video mappings. | admin |
| `GET` | `/api/chairman/files` | Lists uploaded chairman media files. | admin |
| `GET` | `/api/chairman/mappings/sample.xlsx` | Sample workbook for chairman mappings import. | admin |
| `POST` | `/api/chairman/mappings/import` | Imports chairman video mappings from workbook (multipart). | admin |
| `POST` | `/api/chairman/auto-map` | Auto-maps students to chairman videos by first-name key. | admin |
| `POST` | `/api/chairman/videos` | Creates/upserts a chairman video mapping. | admin |
| `PATCH` | `/api/chairman/videos/:id` | Updates a chairman video mapping. | admin |
| `DELETE` | `/api/chairman/videos/:id` | Deletes a chairman video mapping. | admin |
| `POST` | `/api/chairman/videos/:id/apply` | Applies a mapping to matching students (optional reset viewed). | admin |
| `POST` | `/api/chairman/upload` | Uploads a chairman media file (multipart). | admin |
| `GET` | `/api/chairman/media/:filename` | Streams chairman media (auth/media token). | media token or session |

<details>
<summary><b>View Schemas (`POST /api/chairman/auto-map` — `autoMapSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "mode": "overwrite"
}
```

</details>

<details>
<summary><b>View Schemas (`POST /api/chairman/videos` — `mapSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "firstNameKey": "string",
  "sourceType": "string",
  "filename": "string",
  "sourceUrl": "string",
  "active": false
}
```

</details>

<details>
<summary><b>View Schemas (`PATCH /api/chairman/videos/:id` — `patchSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "firstNameKey": "string",
  "sourceType": "string",
  "filename": "string",
  "sourceUrl": "string",
  "active": false
}
```

</details>

<details>
<summary><b>View Schemas (`POST /api/chairman/videos/:id/apply` — `applySchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "resetViewed": false
}
```

</details>

---

## 9. Attendance (`/api/attendance`)

Source: `api/src/modules/attendance/routes.ts`

| Method | Path | Description | Auth |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/attendance/context` | Student attendance context (active session, geofence mode). | student |
| `GET` | `/api/attendance/history` | Student personal attendance history. | student |
| `POST` | `/api/attendance/mark` | Student marks attendance (QR / session token). | student |
| `POST` | `/api/attendance/check-in` | Student check-in with geolocation when required. | student |
| `GET` | `/api/attendance/admin` | Lists attendance sessions (admin). | admin |
| `POST` | `/api/attendance/admin` | Creates an attendance session. | admin |
| `PATCH` | `/api/attendance/admin/:id` | Updates an attendance session. | admin |
| `POST` | `/api/attendance/admin/:id/activate` | Activates a session (live QR / window). | admin |
| `POST` | `/api/attendance/admin/:id/deactivate` | Deactivates a live attendance session. | admin |
| `DELETE` | `/api/attendance/admin/:id` | Deletes an attendance session (password confirm). | admin |
| `GET` | `/api/attendance/admin/:id/status` | Live status for an attendance session. | admin |
| `GET` | `/api/attendance/admin/:id/records` | Attendance records for a session. | admin |
| `GET` | `/api/attendance/admin/:id/export` | Exports session attendance records. | admin |
| `PUT` | `/api/attendance/admin/:id/records/:studentId` | Manually sets a student attendance record. | admin |
| `DELETE` | `/api/attendance/admin/:id/records/:recordId` | Removes an attendance record by id. | admin |

<details>
<summary><b>View Schemas (`POST /api/attendance/mark` — `markSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "token": "string",
  "name": "string",
  "scheduledDate": "string",
  "startTime": "string",
  "endTime": "string",
  "latitude": 0,
  "longitude": 0,
  "accuracy": 0
}
```

</details>

<details>
<summary><b>View Schemas (`POST /api/attendance/check-in` — `checkInSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "latitude": 0,
  "longitude": 0,
  "accuracy": 0
}
```

</details>

<details>
<summary><b>View Schemas (`POST /api/attendance/admin` — `sessionSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "name": "string",
  "scheduledDate": "string",
  "startTime": "string",
  "endTime": "string",
  "markMode": "qr",
  "latitude": 0,
  "longitude": 0,
  "radiusMeters": 0
}
```

</details>

<details>
<summary><b>View Schemas (`POST /api/attendance/admin/:id/activate` — `activateSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "rotate": false
}
```

</details>

<details>
<summary><b>View Schemas (`DELETE /api/attendance/admin/:id` — `confirmAdminPasswordSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "password": "string"
}
```

</details>

---

## 10. Quizzes (`/api/quizzes`)

Source: `api/src/modules/quizzes/routes.ts`

| Method | Path | Description | Auth |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/quizzes/active` | Lists active quizzes for the student. | student |
| `GET` | `/api/quizzes` | Lists quizzes (admin/chairman; program filter). | admin|chairman|super_admin |
| `POST` | `/api/quizzes` | Creates a quiz. | admin |
| `GET` | `/api/quizzes/admin/:id/export` | Exports quiz definition/results. | admin |
| `GET` | `/api/quizzes/admin/:id/responses` | Lists quiz responses/attempts for admin. | admin |
| `PATCH` | `/api/quizzes/admin/:id/attempts/:attemptId/disqualify` | Disqualifies a quiz attempt. | admin |
| `GET` | `/api/quizzes/:id` | Gets quiz detail (admin). | admin |
| `PATCH` | `/api/quizzes/:id` | Updates a quiz. | admin |
| `DELETE` | `/api/quizzes/:id` | Deletes a quiz (password confirm). | admin |
| `POST` | `/api/quizzes/:id/questions` | Adds a question to a quiz. | admin |
| `PATCH` | `/api/quizzes/:id/questions/:questionId` | Updates a quiz question. | admin |
| `DELETE` | `/api/quizzes/:id/questions/:questionId` | Deletes a quiz question. | admin |
| `POST` | `/api/quizzes/upload-image` | Uploads a quiz question image (multipart). | admin |
| `GET` | `/api/quizzes/:id/questions/sample.xlsx` | Sample questions import workbook. | admin |
| `POST` | `/api/quizzes/:id/import` | Imports quiz questions from workbook. | admin |

<details>
<summary><b>View Schemas (`POST /api/quizzes` — `quizSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "name": "string",
  "scheduledDate": "string",
  "startsAt": "string",
  "endsAt": "string",
  "startTime": "string",
  "endTime": "string",
  "durationSeconds": 0,
  "requireAttendance": false,
  "questionShuffle": false,
  "optionShuffle": false,
  "scoreVisible": false,
  "answersVisible": false,
  "dailyLeaderboardVisible": false,
  "overallLeaderboardVisible": false,
  "dailyGroupLeaderboardVisible": false,
  "overallGroupLeaderboardVisible": false,
  "countsForGroupLeaderboard": false,
  "status": "draft"
}
```

</details>

<details>
<summary><b>View Schemas (`PATCH /api/quizzes/admin/:id/attempts/:attemptId/disqualify` — `disqualifySchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "disqualified": false
}
```

</details>

<details>
<summary><b>View Schemas (`DELETE /api/quizzes/:id` — `confirmAdminPasswordSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "password": "string"
}
```

</details>

<details>
<summary><b>View Schemas (`POST /api/quizzes/:id/questions` — `questionSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "type": "single_mcq",
  "text": "string",
  "imagePath": "string",
  "marks": 0,
  "orderIndex": 0,
  "active": false,
  "options": false
}
```

</details>

---

## 11. Quiz Attempts (`/api/attempts`)

Source: `api/src/modules/attempts/routes.ts`

| Method | Path | Description | Auth |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/attempts/reattempts` | Lists quiz reattempt grants (admin). | admin |
| `POST` | `/api/attempts/start/:quizId` | Starts a quiz attempt for the student. | student |
| `GET` | `/api/attempts/:id` | Gets an in-progress or completed attempt. | student |
| `PUT` | `/api/attempts/:id/responses/:questionId` | Saves an answer for one quiz question. | student |
| `POST` | `/api/attempts/:id/submit` | Submits a quiz attempt for scoring. | student |
| `POST` | `/api/attempts/reattempt` | Grants a student a quiz reattempt. | admin |

<details>
<summary><b>View Schemas (`PUT /api/attempts/:id/responses/:questionId` — `responseSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "selectedOptionIds": [
    "string"
  ]
}
```

</details>

<details>
<summary><b>View Schemas (`POST /api/attempts/reattempt` — `reattemptSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "studentId": "00000000-0000-0000-0000-000000000000",
  "quizId": "00000000-0000-0000-0000-000000000000",
  "note": "string"
}
```

</details>

---

## 12. Activities (`/api/activities`)

Source: `api/src/modules/activities/routes.ts`

| Method | Path | Description | Auth |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/activities` | Lists activities (admin; program-scoped). | admin |
| `POST` | `/api/activities` | Creates an activity. | admin |
| `GET` | `/api/activities/:id` | Gets activity detail. | admin |
| `PUT` | `/api/activities/:id` | Updates an activity. | admin |
| `DELETE` | `/api/activities/:id` | Deletes an activity (password confirm). | admin |
| `GET` | `/api/activities/:id/scores` | Lists scores for an activity. | admin |
| `PUT` | `/api/activities/:id/scores/:entityId` | Upserts a student or group score. | admin |
| `DELETE` | `/api/activities/:id/scores/:entityId` | Deletes a student or group score. | admin |
| `GET` | `/api/activities/:id/template.xlsx` | Download Excel score import template. | admin |
| `GET` | `/api/activities/:id/template.csv` | Download CSV score import template. | admin |
| `POST` | `/api/activities/:id/import/validate` | Validates an activity score import file. | admin |
| `POST` | `/api/activities/:id/import/commit` | Commits a validated activity score import. | admin |
| `GET` | `/api/activities/:id/export` | Exports activity scores. | admin |

<details>
<summary><b>View Schemas (`POST /api/activities` — `createSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "name": "string",
  "description": "string",
  "type": "individual",
  "maxMarks": 0,
  "maxIndividualMarks": 0,
  "maxGroupMarks": 0,
  "activityDate": "string",
  "status": "draft",
  "countsForLeaderboard": false,
  "visibleToStudents": false,
  "groupIds": [
    "string"
  ]
}
```

</details>

<details>
<summary><b>View Schemas (`PUT /api/activities/:id` — `updateSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "name": "string",
  "description": "string",
  "type": "individual",
  "maxMarks": 0,
  "maxIndividualMarks": 0,
  "maxGroupMarks": 0,
  "activityDate": "string",
  "status": "draft",
  "countsForLeaderboard": false,
  "visibleToStudents": false,
  "groupIds": [
    "string"
  ]
}
```

</details>

<details>
<summary><b>View Schemas (`DELETE /api/activities/:id` — `confirmAdminPasswordSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "password": "string"
}
```

</details>

<details>
<summary><b>View Schemas (`PUT /api/activities/:id/scores/:entityId` — `scoreSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "marks": 0,
  "remarks": "string"
}
```

</details>

<details>
<summary><b>View Schemas (`POST /api/activities/:id/import/commit` — `commitSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "rows": []
}
```

</details>

---

## 13. Leaderboards (`/api/leaderboards`)

Source: `api/src/modules/leaderboards/routes.ts`

| Method | Path | Description | Auth |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/leaderboards/daily/individual` | Daily individual leaderboard. | Any |
| `GET` | `/api/leaderboards/daily/group` | Daily group leaderboard. | Any |
| `GET` | `/api/leaderboards/overall/individual` | Overall individual leaderboard. | Any |
| `GET` | `/api/leaderboards/overall/group` | Overall group leaderboard. | Any |
| `GET` | `/api/leaderboards/admin/overview` | Admin leaderboard overview (program-scoped). | Any |
---

## 14. Reports (`/api/reports`)

Source: `api/src/modules/reports/routes.ts`

| Method | Path | Description | Auth |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/reports/program-window` | Program induction date window. | admin|chairman|super_admin |
| `GET` | `/api/reports/dashboard/group-performance` | Dashboard group performance heatmap data. | admin|chairman|super_admin |
| `GET` | `/api/reports/dashboard/daywise-trend` | Dashboard day-wise performance trend. | admin|chairman|super_admin |
| `GET` | `/api/reports/group-matrix` | Group performance matrix. | admin|chairman|super_admin |
| `GET` | `/api/reports/group-matrix/:groupId` | Group matrix detail for one group. | admin|chairman|super_admin |
| `GET` | `/api/reports/dashboard` | Admin dashboard aggregate report. | admin|chairman|super_admin |
| `GET` | `/api/reports/overview` | Program overview report. | admin|chairman|super_admin |
| `GET` | `/api/reports/student` | Per-student report data. | admin|chairman|super_admin |
| `GET` | `/api/reports/attendance` | Attendance report data. | admin|chairman|super_admin |
| `GET` | `/api/reports/export` | Exports reports workbook. | admin|chairman|super_admin |
---

## 15. Reflections (`/api/reflections`)

Source: `api/src/modules/reflections/routes.ts`

| Method | Path | Description | Auth |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/reflections/active` | Active reflections for the student. | student |
| `GET` | `/api/reflections` | Lists reflections (admin). | admin |
| `POST` | `/api/reflections` | Creates a reflection assignment. | admin |
| `GET` | `/api/reflections/admin/:id/responses` | Lists reflection submissions/responses for admin. | admin |
| `PATCH` | `/api/reflections/admin/:id/submissions/:submissionId/points` | Sets points on a reflection submission. | admin |
| `PATCH` | `/api/reflections/admin/:id/answers/:answerId/review` | Reviews a single reflection answer. | admin |
| `POST` | `/api/reflections/admin/:id/reviews/bulk` | Bulk-reviews reflection submissions. | admin |
| `GET` | `/api/reflections/admin/:id/export` | Exports reflection submissions. | admin |
| `GET` | `/api/reflections/admin/:id/points/sample.xlsx` | Sample points import workbook. | admin |
| `POST` | `/api/reflections/admin/:id/points/import/validate` | Validates a points import file. | admin |
| `POST` | `/api/reflections/admin/:id/points/import/commit` | Commits a points import. | admin |
| `GET` | `/api/reflections/:id` | Gets reflection detail (auth; role-aware payload). | Any |
| `PATCH` | `/api/reflections/:id` | Updates a reflection. | admin |
| `DELETE` | `/api/reflections/:id` | Deletes a reflection (password confirm). | admin |
| `POST` | `/api/reflections/:id/questions` | Adds a reflection question. | admin |
| `PATCH` | `/api/reflections/:id/questions/:questionId` | Updates a reflection question. | admin |
| `DELETE` | `/api/reflections/:id/questions/:questionId` | Deletes a reflection question. | admin |
| `GET` | `/api/reflections/:id/questions/sample.xlsx` | Sample reflection questions workbook. | admin |
| `POST` | `/api/reflections/:id/import` | Imports reflection questions from workbook. | admin |
| `POST` | `/api/reflections/:id/questions/:questionId/answer` | Student saves an answer to a reflection question. | student |
| `POST` | `/api/reflections/:id/submit` | Student submits the reflection. | student |

<details>
<summary><b>View Schemas (`POST /api/reflections` — `reflectionSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "title": "string",
  "scheduledDate": "string",
  "startsAt": "string",
  "endsAt": "string",
  "startTime": "string",
  "endTime": "string",
  "status": "draft",
  "evaluationEnabled": false,
  "maxPoints": 0
}
```

</details>

<details>
<summary><b>View Schemas (`PATCH /api/reflections/admin/:id/submissions/:submissionId/points` — `submissionPointsSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "points": 0
}
```

</details>

<details>
<summary><b>View Schemas (`PATCH /api/reflections/admin/:id/answers/:answerId/review` — `reviewSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "decision": "approved",
  "reviewNotes": "string"
}
```

</details>

<details>
<summary><b>View Schemas (`POST /api/reflections/admin/:id/points/import/commit` — `pointsImportCommitSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "rows": 0
}
```

</details>

<details>
<summary><b>View Schemas (`DELETE /api/reflections/:id` — `confirmAdminPasswordSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "password": "string"
}
```

</details>

<details>
<summary><b>View Schemas (`POST /api/reflections/:id/questions` — `questionSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "text": "string",
  "expectedAnswer": "string",
  "orderIndex": 0,
  "required": false
}
```

</details>

<details>
<summary><b>View Schemas (`POST /api/reflections/:id/submit` — `submitAnswersSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "answers": {
    "questionId": "00000000-0000-0000-0000-000000000000",
    "text": "string"
  }
}
```

</details>

---

## 16. Assessments (`/api/assessments`)

Source: `api/src/modules/assessments/routes.ts`

| Method | Path | Description | Auth |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/assessments/active` | Active psychometric assessments for the student. | student |
| `GET` | `/api/assessments/attempts/:attemptId` | Student assessment attempt detail. | student |
| `PUT` | `/api/assessments/attempts/:attemptId/responses/:questionId` | Saves one assessment question response. | student |
| `POST` | `/api/assessments/attempts/:attemptId/submit` | Submits an assessment attempt. | student |
| `GET` | `/api/assessments` | Lists assessments (admin/chairman). | admin|chairman|super_admin |
| `POST` | `/api/assessments` | Creates an assessment. | admin |
| `GET` | `/api/assessments/:id/questions/sample.xlsx` | Sample assessment questions workbook. | admin |
| `POST` | `/api/assessments/:id/import` | Imports assessment questions from workbook. | admin |
| `GET` | `/api/assessments/:id/results` | Assessment results summary. | admin|chairman|super_admin |
| `GET` | `/api/assessments/:id/attempts/:attemptId` | Admin/chairman view of an assessment attempt. | admin|chairman|super_admin |
| `DELETE` | `/api/assessments/:id/attempts/:attemptId` | Deletes one assessment attempt. | admin |
| `POST` | `/api/assessments/:id/start` | Student starts an assessment attempt. | student |
| `POST` | `/api/assessments/:id/reset` | Resets assessment attempts for selected students. | admin |
| `GET` | `/api/assessments/:id` | Gets assessment detail (auth; role-aware). | Any |
| `PATCH` | `/api/assessments/:id` | Updates an assessment. | admin |
| `DELETE` | `/api/assessments/:id` | Deletes an assessment (password confirm). | admin |
| `POST` | `/api/assessments/:id/questions` | Adds an assessment question. | admin |
| `PATCH` | `/api/assessments/:id/questions/:questionId` | Updates an assessment question. | admin |
| `POST` | `/api/assessments/:id/questions/bulk-delete` | Bulk-deletes assessment questions. | admin |
| `DELETE` | `/api/assessments/:id/questions/:questionId` | Deletes an assessment question. | admin |

<details>
<summary><b>View Schemas (`PUT /api/assessments/attempts/:attemptId/responses/:questionId` — `responseSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "answeredYes": false
}
```

</details>

<details>
<summary><b>View Schemas (`POST /api/assessments` — `assessmentSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "name": "string",
  "type": "enneagram",
  "scheduledDate": "string",
  "startsAt": "string",
  "endsAt": "string",
  "startTime": "string",
  "endTime": "string",
  "durationSeconds": 0,
  "requireAttendance": false,
  "resultVisible": false,
  "allowPrevious": false,
  "status": "draft"
}
```

</details>

<details>
<summary><b>View Schemas (`DELETE /api/assessments/:id/attempts/:attemptId` — `confirmAdminPasswordSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "password": "string"
}
```

</details>

<details>
<summary><b>View Schemas (`POST /api/assessments/:id/reset` — `resetSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "mode": "continue",
  "studentId": "00000000-0000-0000-0000-000000000000",
  "studentIds": [
    "string"
  ],
  "all": true
}
```

</details>

<details>
<summary><b>View Schemas (`POST /api/assessments/:id/questions` — `questionSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "text": "string",
  "setKey": "string",
  "questionNo": 0,
  "orderIndex": 0,
  "active": false
}
```

</details>

<details>
<summary><b>View Schemas (`POST /api/assessments/:id/questions/bulk-delete` — `bulkDeleteSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "all": true
}
```

</details>

---

## 17. Mentor Portal (`/api/mentor`)

Source: `api/src/modules/mentor/routes.ts`

> Router-wide: `requireAuth` + `requireMentor`.

| Method | Path | Description | Auth |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/mentor/home` | Mentor home summary for assigned group. | mentor |
| `GET` | `/api/mentor/students` | Students in the mentor’s group. | mentor |
| `GET` | `/api/mentor/attendance` | Attendance overview for mentor’s group. | mentor |
| `GET` | `/api/mentor/quizzes` | Quiz progress for mentor’s group. | mentor |
| `GET` | `/api/mentor/reflections` | Reflection progress for mentor’s group. | mentor |
| `GET` | `/api/mentor/activities` | Activity scores for mentor’s group. | mentor |
| `GET` | `/api/mentor/assessments` | Assessment progress for mentor’s group. | mentor |
| `GET` | `/api/mentor/assessments/:id/students/:studentId` | One student’s assessment detail for mentor. | mentor |
---

## 18. Admin (`/api/admin`)

Source: `api/src/modules/admin/routes.ts`

| Method | Path | Description | Auth |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/admin/settings` | Loads program settings. | admin |
| `PUT` | `/api/admin/settings` | Updates program settings. | admin |
| `POST` | `/api/admin/emergency/sign-out-all` | Emergency: revoke sessions (optional freeze non-admin logins). | admin |
| `POST` | `/api/admin/settings/policy` | Uploads registration policy PDF (multipart). | admin |
| `GET` | `/api/admin/stats` | Admin program stats. | admin |
| `POST` | `/api/admin/account/password` | Portal user changes own password (staff/chairman). | admin|mentor|chairman|super_admin |
| `GET` | `/api/admin/admins` | Lists admin/mentor/chairman portal users. | admin |
| `POST` | `/api/admin/admins` | Creates a portal admin user. | admin |
| `PATCH` | `/api/admin/admins/:id` | Updates a portal admin user. | admin |
| `POST` | `/api/admin/admins/:id/password` | Resets a portal user’s password. | admin |
| `DELETE` | `/api/admin/admins/:id` | Deletes a portal user (password confirm). | admin |
| `GET` | `/api/admin/campus-locations` | Lists campus geofence locations. | admin |
| `POST` | `/api/admin/campus-locations` | Creates a campus location. | super_admin |
| `PATCH` | `/api/admin/campus-locations/:id` | Updates a campus location. | super_admin |
| `DELETE` | `/api/admin/campus-locations/:id` | Deletes a campus location. | super_admin |

<details>
<summary><b>View Schemas (`PUT /api/admin/settings` — `settingsSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "chairmanVideoEnabled": false,
  "genericFallbackEnabled": false,
  "genericVideoFilename": "string",
  "defaultGroupCapacity": 0,
  "attendanceLocationEnabled": false,
  "campusLatitude": 0,
  "campusLongitude": 0,
  "geofenceRadiusMeters": 0,
  "registrationPolicyEnabled": false,
  "registrationPolicyLabel": "string",
  "registrationPolicyMessage": "string",
  "registrationPolicySourceType": "FILE",
  "studentLeaderboardEnabled": false,
  "studentIndividualLeaderboardEnabled": false,
  "studentIndividualTodayEnabled": false,
  "studentIndividualOverallEnabled": false,
  "studentGroupLeaderboardEnabled": false,
  "studentGroupTodayEnabled": false,
  "studentGroupOverallEnabled": false,
  "nonAdminLoginsFrozen": false,
  "inductionStartDate": "string",
  "inductionEndDate": "string",
  "registrationPolicySourceUrl": "string"
}
```

</details>

<details>
<summary><b>View Schemas (`POST /api/admin/emergency/sign-out-all` — `signOutAllSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "freezeLogins": false,
  "password": "string"
}
```

</details>

<details>
<summary><b>View Schemas (`POST /api/admin/account/password` — `changePasswordSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "currentPassword": "string",
  "newPassword": "string",
  "confirmPassword": "string"
}
```

</details>

<details>
<summary><b>View Schemas (`POST /api/admin/admins` — `createAdminSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "name": "string",
  "email": "user@example.com",
  "password": "string",
  "confirmPassword": "string",
  "role": "admin",
  "groupId": "00000000-0000-0000-0000-000000000000",
  "courseId": "00000000-0000-0000-0000-000000000000",
  "mustChangePassword": false
}
```

</details>

<details>
<summary><b>View Schemas (`PATCH /api/admin/admins/:id` — `patchAdminSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "name": "string",
  "email": "user@example.com",
  "isActive": false,
  "groupId": "00000000-0000-0000-0000-000000000000",
  "courseId": "00000000-0000-0000-0000-000000000000"
}
```

</details>

<details>
<summary><b>View Schemas (`POST /api/admin/admins/:id/password` — `resetPasswordSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "password": "string",
  "confirmPassword": "string",
  "mustChangePassword": false
}
```

</details>

<details>
<summary><b>View Schemas (`DELETE /api/admin/admins/:id` — `confirmPasswordSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "password": "string"
}
```

</details>

<details>
<summary><b>View Schemas (`POST /api/admin/campus-locations` — `campusLocationSchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "name": "string",
  "latitude": 0,
  "longitude": 0,
  "sortOrder": 0
}
```

</details>

---

## 19. Dev (non-production only) (`/api/dev`)

Source: `api/src/modules/dev/routes.ts`

> Mounted only when `NODE_ENV !== 'production'`.

| Method | Path | Description | Auth |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/dev/prune/:target` | Dev-only data prune for a program-scoped target (password). | admin |

<details>
<summary><b>View Schemas (`POST /api/dev/prune/:target` — `pruneBodySchema`)</b></summary>

**Request Body (`application/json`):**

```json
{
  "password": "string"
}
```

</details>

---

## Maintenance

Regenerate this file when routes change by re-scanning `api/src/modules/*/routes.ts` and `api/src/app.ts` (see `to-do/api-reference.md`).
