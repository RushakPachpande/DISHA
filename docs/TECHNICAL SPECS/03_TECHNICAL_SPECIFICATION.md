# Technical Architecture & Specification
## ASM PGDM Induction Engagement & Gamification Platform

**Status:** Implementation baseline  
**Architecture principle:** Three independent applications, one backend authority  
**Reference:** LevelUP may be used as read-only architectural/reference material if provided to the development workspace; no code/components/runtime dependencies are to be shared.

## 1. Architecture

```text
                    ┌──────────────────────┐
                    │      Student App     │
                    │ Vite + React + TS    │
                    │ Mobile-first         │
                    └──────────┬───────────┘
                               │ HTTPS
                               ▼
                    ┌──────────────────────┐
                    │      Backend API     │
                    │ Node + Express + TS  │
                    │ Auth / Rules / Jobs  │
                    └──────────┬───────────┘
                               │ Prisma
                               ▼
                    ┌──────────────────────┐
                    │     PostgreSQL       │
                    │      Docker          │
                    └──────────────────────┘
                               ▲
                               │
                    ┌──────────┴───────────┐
                    │      Admin App       │
                    │ Vite + React + TS    │
                    │ Responsive           │
                    └──────────────────────┘
```

### Deployment
- Student frontend: Azure Static Web Apps.
- Admin frontend: independently deployed frontend.
- Backend: VPS.
- Database: PostgreSQL in Docker Compose on server/VPS.
- Prisma handles data access/migrations.
- Nginx terminates/proxies HTTPS traffic.
- No shared runtime code between this platform and other NGI8 platforms.

## 2. Backend Responsibility
The backend is authoritative for:
- Authentication
- Registration uniqueness
- Profile state
- Group capacity/locking
- Attendance validation
- Geofence calculation
- QR validity
- Quiz availability
- Attempt creation
- Attempt deadlines
- Answer validation
- Score calculation
- Re-attempt invalidation
- Leaderboard calculation
- Report generation

The client must never be trusted for these values.

## 3. Suggested Backend Modules
```text
src/
  modules/
    auth/
    students/
    specializations/
    groups/
    chairman/
    attendance/
    quizzes/
    attempts/
    leaderboards/
    reports/
    admin/
  middleware/
  jobs/
  utils/
  config/
  prisma/
```

Use domain separation rather than one giant Express router.

## 4. Suggested Student App Structure
```text
src/
  app/
  routes/
  features/
    auth/
    onboarding/
    chairman/
    dashboard/
    attendance/
    groups/
    quiz/
    leaderboard/
    profile/
  components/
  services/
  hooks/
  types/
```

## 5. Suggested Admin App Structure
```text
src/
  app/
  routes/
  features/
    dashboard/
    students/
    groups/
    specializations/
    attendance/
    quizzes/
    questions/
    chairman/
    leaderboards/
    reports/
    settings/
  components/
  services/
  hooks/
  types/
```

## 6. Core Database Model
Recommended entities:

### User/Student
- id
- email UNIQUE
- passwordHash
- phone UNIQUE
- fullName
- specializationId
- groupId nullable
- groupSelectionLocked
- groupSelectedAt
- chairmanVideoViewed
- chairmanVideoFilename nullable
- accountStatus
- createdAt
- updatedAt

### Specialization
- id
- name UNIQUE
- active
- createdAt
- updatedAt

### Group
- id
- code
- name
- capacity
- active
- createdAt
- updatedAt

### AttendanceSession
- id
- date
- name
- startsAt
- endsAt
- qrTokenHash / secure token reference
- qrExpiresAt
- active
- latitude
- longitude
- radiusMeters
- createdAt

### AttendanceRecord
- id
- studentId
- sessionId
- scannedAt
- latitude
- longitude
- distanceMeters
- status
- UNIQUE(studentId, sessionId)

### Quiz
- id
- name
- scheduledDate
- startsAt
- startCutoffAt
- durationSeconds
- status
- questionShuffle
- optionShuffle
- scoreVisible
- answersVisible
- dailyLeaderboardVisible
- overallLeaderboardVisible
- dailyGroupLeaderboardVisible
- overallGroupLeaderboardVisible
- createdAt
- updatedAt

### Question
- id
- quizId
- type
- text
- imagePath nullable
- marks default 1
- active
- orderIndex

### QuestionOption
- id
- questionId
- text
- imagePath nullable
- isCorrect
- orderIndex

### QuizAttempt
- id
- studentId
- quizId
- startedAt
- deadlineAt
- submittedAt nullable
- status
- score
- isAuthoritative
- reattemptOf nullable
- createdAt
- updatedAt

### StudentResponse
- id
- attemptId
- questionId
- selectedOptionIds / normalized response representation
- isCorrect
- marks
- answeredAt
- timeTakenSeconds

### ChairmanVideo
- id
- firstNameKey
- filename
- active

### SystemSettings
Use a controlled configuration store for values such as:
- Chairman video enabled
- Generic fallback enabled
- Generic video filename
- Default group capacity
- Attendance location enabled
- Campus latitude
- Campus longitude
- Geofence radius
- Relevant display settings

## 7. Registration
Flow:
1. Validate email.
2. Normalize email.
3. Normalize/validate phone.
4. Check unique email.
5. Check unique phone.
6. Hash password.
7. Create student.
8. Student completes profile.
9. Resolve first-name video mapping.
10. Persist resolved video filename/path.
11. Continue to group selection.

Both application validation and database unique constraints must enforce uniqueness.

## 8. Chairman Video Mapping
Recommended mapping:
```text
firstNameKey = normalized lowercase first name
filename = personalized videos/<resolved filename>
```

If a personalized asset does not exist:
- Use configured generic video if fallback is enabled.
- Otherwise continue without blocking the platform, unless Admin explicitly configures video as mandatory in a future enhancement.

Do not depend on direct filesystem exposure. Serve video through a controlled backend/static asset route or appropriate media-serving mechanism.

## 9. Geofencing
The browser requests location permission through the Geolocation API.

Client sends:
- latitude
- longitude
- accuracy
- attendance token/session identifier

Backend:
1. Validates token.
2. Validates session state.
3. Validates date/time.
4. Validates duplicate attendance.
5. Calculates distance between campus and student coordinates.
6. Rejects if distance > configured radius.
7. Records attendance only after all checks pass.

Use Haversine distance calculation or equivalent geodesic calculation.

Do not trust client-calculated distance.

Recommended stored operational values:
- submitted latitude
- submitted longitude
- reported accuracy
- calculated distance
- timestamp

## 10. QR Security
Do not encode sensitive authority into a static QR.

Recommended:
- random high-entropy token
- session association
- expiration
- server-side validation
- one session/day
- optional active/deactivate control
- QR display screen with live status

QR sharing after expiry should fail automatically.

## 11. Quiz Timing
Important distinction:

```text
quiz.startCutoffAt
        ↓
latest allowed start
        ↓
attempt.startedAt
        +
quiz.durationSeconds
        ↓
attempt.deadlineAt
```

Example:
```text
startCutoffAt = 12:00
duration = 15 min
student starts = 11:59
deadline = 12:14
```

The backend must enforce this.

## 12. Attempt Timer and Auto-Submission
The server must own the deadline.

The browser timer is only a UI representation.

When deadline is reached:
- Lock attempt.
- Evaluate responses.
- Calculate score.
- Mark `AUTO_SUBMITTED`.
- Mark authoritative attempt.
- Prevent further response changes.

A scheduled worker/job mechanism should process due attempts. Endpoints should also defensively detect expired attempts when accessed.

This avoids dependence on one long-running process or the browser.

## 13. Progressive Saving
Responses should be saved as they change or at a reliable short interval.

Recommended API:
- start attempt
- save/update response
- submit attempt
- get attempt state
- resume attempt

If a student reconnects before deadline, the API returns current authoritative attempt state and saved responses.

## 14. Re-attempt
Admin action:
`Grant Re-attempt`

Server transaction:
1. Verify admin.
2. Find current authoritative attempt.
3. Mark it invalid/non-authoritative.
4. Exclude its score from leaderboards/reports.
5. Create new attempt.
6. Set new deadline from new start time.
7. Record reason/note if desired, without requiring full audit infrastructure.
8. Student receives a fresh attempt.

Do not delete historical database rows unless there is a compelling operational reason; invalidate them so the system retains data integrity.

## 15. Question Randomization
At attempt start:
- Determine eligible quiz questions.
- Generate a deterministic/randomized question order for that attempt.
- If option shuffle enabled, generate option order for each question.

Store the attempt-specific ordering so that:
- Refreshing does not change order.
- Reconnection restores the same order.
- Backend grading maps selected option IDs to the actual question.

Never rely on frontend randomization alone.

## 16. Scoring
For MVP:
- Correct = +1
- Wrong = 0
- Unanswered = 0
- No negative marking.

Score must be calculated by backend from persisted responses and correct-option data.

## 17. Anti-Cheating Controls
Client-side:
- prevent selection/copy/paste where practical
- prevent context menu
- keyboard shortcut prevention where practical
- visibility-change warning
- quiz full-screen/immersive mode if supported
- clear warning that leaving the quiz is monitored

Server-side:
- authoritative timer
- server-side grading
- one-attempt rule
- attempt locking
- randomized question order
- randomized option order
- no client score input

Physical second-device cheating remains an on-ground invigilation concern.

## 18. Leaderboard Release Algorithm
Do not release final leaderboard merely because the nominal quiz cutoff has passed.

Algorithm:
```text
1. Quiz reaches startCutoffAt.
2. Identify all attempts that were validly started before cutoff.
3. Check active attempts.
4. If active attempts exist, wait.
5. When an attempt deadline is reached, auto-submit it.
6. Continue until no valid active attempt remains.
7. Calculate final daily scores.
8. Calculate group daily totals.
9. Calculate cumulative individual/group totals.
10. Assign ranks using competition ranking with equal scores sharing the same rank.
11. Mark leaderboard release state.
12. Student endpoints expose leaderboard.
```

For ~80 users, this can be implemented with a controlled worker/job rather than requiring real-time recalculation on every submission.

## 19. Ranking
Equal scores receive equal rank.

Recommended SQL/window-function approach:
- `RANK() OVER (ORDER BY score DESC)`

No secondary tie-breaker.

## 20. Group Scoring
Daily group score:
`SUM(authoritative member daily quiz scores)`

Overall group score:
`SUM(authoritative member cumulative scores)`

Group capacity remains configurable.

## 21. Reporting
Backend should provide report endpoints/services that generate:
- students
- attendance
- quiz attempts
- responses where appropriate
- daily leaderboard
- overall leaderboard
- group standings

Exports:
- CSV
- XLSX

## 22. API Surface (Initial)
### Auth
- POST `/auth/register`
- POST `/auth/login`
- POST `/auth/logout`
- GET `/auth/me`
- Admin password reset endpoint

### Student
- GET/PUT `/students/me`
- GET `/students/me/dashboard`
- GET `/students/me/chairman-video`
- POST `/students/me/group-selection`
- GET `/students/me/group`
- GET `/students/me/history`

### Attendance
- GET `/attendance/today`
- POST `/attendance/validate-and-mark`
- Admin CRUD/session/QR endpoints

### Quiz
- GET `/quizzes/active`
- POST `/quizzes/:id/start`
- PUT `/attempts/:id/responses/:questionId`
- POST `/attempts/:id/submit`
- GET `/attempts/:id`
- Admin quiz/question endpoints

### Leaderboards
- GET `/leaderboards/daily/individual`
- GET `/leaderboards/daily/group`
- GET `/leaderboards/overall/individual`
- GET `/leaderboards/overall/group`

### Admin
- dashboard
- students
- groups
- specializations
- chairman videos/settings
- attendance
- quizzes/questions
- re-attempt
- reports/exports
- configuration

Exact route naming may be refined during implementation.

## 23. Authentication
Use secure token/session strategy appropriate to the deployment.

Requirements:
- password hashing
- protected routes
- role checks
- refresh/session expiry strategy
- secure cookies if cookie-based auth is chosen
- CSRF protection if cookie authentication is used
- rate limiting on login/registration/password-reset-like operations

## 24. Validation
Use schema validation at API boundaries.

Validate:
- email
- phone
- password
- UUID/IDs
- date/time ranges
- quiz configuration
- group capacity
- coordinates
- question payloads
- report filters

## 25. Infrastructure
Docker Compose should at minimum support:
- PostgreSQL
- backend API
- optional worker process if separated

Nginx:
- HTTPS
- API reverse proxy
- security headers
- compression where appropriate
- request limits
- WebSocket support only if later required

HTTP/3 should be treated as a deployment optimization, not a functional dependency.

## 26. Performance
Avoid expensive full leaderboard recalculation on every request.

For the initial cohort:
- transactionally finalize attempts
- calculate leaderboard after quiz completion window
- cache/materialize released leaderboard results if useful
- use indexed foreign keys and unique constraints
- paginate Admin tables
- avoid loading all student response data into frontend memory

## 27. Prototype Priority
For the 5-hour prototype planning window, prioritize demonstrable flows:
1. Student registration/login/profile
2. Chairman video mapping/fallback
3. Group selection
4. Admin group management
5. Attendance QR + geofence concept
6. Admin quiz creation
7. Student quiz
8. Server timer model
9. Leaderboard release model
10. Admin dashboard/report structure

Do not spend prototype time on future enhancements.

## 28. Reference App Rule
If LevelUP source is supplied to the development environment:
- It is read-only reference material.
- Study its architecture, patterns and UX where relevant.
- Do not import shared code.
- Do not create runtime dependencies.
- Do not share database schemas.
- Do not share deployment.
- Do not modify LevelUP.
- Build this as an independent application.
