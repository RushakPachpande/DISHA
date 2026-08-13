# Product Requirements Document (PRD)
## ASM PGDM Induction Engagement & Gamification Platform

**Version:** 1.0  
**Status:** Prototype planning / implementation baseline  
**Client:** ASM (Audyogik Shikshan Mandal)  
**Expected initial student volume:** ~80  
**Initial groups:** 10  
**Default group capacity:** 8  
**Induction duration:** Dynamic; not hardcoded

### 1. Purpose
Create a mobile-first web platform for ASM's PGDM induction program that combines onboarding, a personalized Chairman welcome experience, daily QR attendance, time-bound MCQ quizzes, student group participation, individual/group leaderboards, administration, and reporting.

The experience should feel like a connected digital induction journey rather than a collection of separate tools.

### 2. Confirmed Product Objectives
- Smooth digital student onboarding.
- Personalized first interaction through a pre-generated Chairman video.
- One attendance session per day using a unique, short-lived QR.
- Attendance protected by server-side time validation and campus geofencing.
- Daily administrator-configured MCQ quiz events.
- Individual quiz attempts with question and option randomization.
- Fair server-authoritative timers and automatic submission.
- Admin-controlled exceptional quiz re-attempts.
- Student-selected groups with administrator override.
- Dynamic group capacity, defaulting to 8.
- Daily and cumulative leaderboard capability.
- Simple two-role model: Student and Administrator.
- Centralized reporting and exports.
- Standalone deployment with no shared runtime components with BrainPulses or LevelUP.

### 3. Users and Roles

#### Student
Can register, log in, complete profile, view the personalized/generic Chairman video, select a group, mark attendance, take quizzes, view permitted scores/history, and view permitted leaderboards.

#### Administrator
Can manage students, groups, quiz events/questions, attendance sessions, Chairman video settings, leaderboard visibility, score/answer visibility, exceptional group changes, exceptional quiz re-attempts, and exports.

No additional admin roles are required for the initial release.

### 4. Registration and Authentication
Registration is open; there is no pre-approved master student list.

Required registration:
- Email
- Password
- Confirm password
- Phone number

Business rules:
- Email must be valid and globally unique.
- Phone number must be valid and globally unique.
- Duplicate email or duplicate phone must prevent registration.
- Email + password is the only login mechanism.
- Passwords are securely hashed.
- Administrator can manually reset a student's password.

After registration, the student must complete the profile before continuing.

### 5. Student Profile
Required:
- Full name
- Email
- Phone number
- PGDM specialization

PGDM specialization is an administrator-managed CRUD list and is selected by students from the configured options.

No additional student fields are required for MVP.

### 6. Student Onboarding Journey
```text
Registration
  ↓
Profile Completion
  ↓
Personalized Chairman Welcome
  ↓
Group Selection
  ↓
Student Dashboard
```

The Chairman welcome is displayed once after successful profile completion.

### 7. Personalized Chairman Video
Pre-generated videos will be stored in the backend/server project under:

`personalized videos/`

The registration/profile flow will use the student's first name to map to a reusable video filename, e.g.:

`Rahul → videos/Rahul.mp4`

The implementation should preferably persist the resolved video filename/path in the database rather than repeatedly relying on filename convention.

If a personalized video is unavailable:
- A generic Chairman video is shown.
- The fallback behavior is administrator-configurable.

The feature must have an Admin enable/disable toggle for future operational needs.

A database flag such as `chairman_video_viewed` controls one-time display.

### 8. Group Management
Initial configuration:
- 10 groups
- Default capacity: 8 students/group
- Capacity is configurable by Admin.

Students choose their own group. Once confirmed, group selection is locked from the student UI.

Admin can override group assignment in exceptional cases.

The system must enforce capacity server-side and prevent assignment beyond configured capacity.

Because students have freedom to choose, no score normalization/balancing algorithm is required for MVP. The group leaderboard remains based on the specified total-score model.

### 9. Daily Attendance
One attendance session per day.

Admin creates the session and activates a unique QR for that day.

QR/session data must be:
- Session-specific
- Time-bound
- Non-permanent
- Validated server-side

Attendance validation:
1. QR/token is valid.
2. Session is active.
3. Current date is correct.
4. Current time is inside the configured attendance window.
5. Student has not already marked attendance.
6. Student location is available.
7. Student is inside the configured campus radius.

Location:
- Admin configures campus latitude/longitude.
- Admin configures geofence radius; 50–150 m is an acceptable operating range.
- Student must grant location permission.
- If location is unavailable, attendance is blocked and the student is instructed to enable location and retry.
- If outside the allowed radius, attendance is blocked and a clear warning tells the student to move to the allowed location.

The backend, not the client, makes the final attendance decision.

### 10. Quiz Engine
Each induction quiz is a separate Quiz Event.

Admin configures:
- Quiz name
- Date
- Start time
- End/cutoff time
- Duration
- Questions
- Question shuffle
- Option shuffle
- Publish/unpublish state
- Score visibility
- Correct-answer visibility
- Leaderboard visibility

Required question model:
- Single-answer MCQ
- Multiple-answer MCQ
- Image-based MCQ support

The original raw requirements also listed numerical, subjective, True/False and scenario-based types; however, the confirmed MVP direction is MCQ-based. These additional types should remain extensibility considerations rather than be forced into the prototype.

Scoring:
- Correct = +1
- Wrong = 0
- No negative marking.

Questions and options may be randomized per student.

### 11. Quiz Timing and Fairness
The quiz has a start cutoff and an attempt duration.

Example:
- Quiz start: 11:00
- Start cutoff: 12:00
- Duration: 15 minutes

A student who starts at 11:59 receives the full 15 minutes.

Therefore:
- `quiz_end_time` is the start cutoff, not the individual attempt deadline.
- Each attempt receives `duration` from its server-recorded start time.
- The server is authoritative for the timer.
- Closing the browser does not stop the timer.
- When the attempt deadline expires, the backend marks the attempt `AUTO_SUBMITTED`.

Recommended attempt states:
`NOT_STARTED`, `IN_PROGRESS`, `SUBMITTED`, `AUTO_SUBMITTED`, `EXPIRED`, with re-attempt handling.

### 12. Quiz Reliability and Anti-Cheating
Implement practical browser-level preventive measures:
- Disable text selection where appropriate.
- Disable copy/cut/paste within the quiz.
- Disable context menu within the quiz.
- Handle keyboard copy shortcuts where practical.
- Warn/detect tab/window visibility changes.
- Persist answers progressively.
- Keep scoring and answer validation server-side.
- Never trust client-supplied score, timer, correct answer, or leaderboard data.

These measures cannot prevent use of a second physical device; ground invigilators handle that scenario.

### 13. Exceptional Re-attempt
Admin can grant a re-attempt to a student who experienced a genuine issue.

When granted:
- Previous attempt is invalidated/discarded for scoring.
- Previous score is excluded.
- Student receives a new attempt.
- The new attempt receives the full configured duration.
- Only the new valid attempt contributes to reporting and leaderboards.

### 14. Quiz Completion and Score Visibility
Admin controls whether a student can see their score after submission.

Admin can also control whether correct answers are shown.

The quiz itself remains one-attempt by default unless Admin explicitly grants a re-attempt.

### 15. Leaderboards
Supported:
- Daily individual
- Overall individual
- Daily group
- Overall group

Admin controls which boards are visible to students.

Default student-visible boards:
- Individual leaderboard
- Group leaderboard

Equal scores receive the same rank. No secondary tie-breaker is required.

Overall individual score is based on cumulative quiz scoring. Overall group scoring follows the existing total-score model.

### 16. Leaderboard Release
Leaderboard publication is not triggered immediately after the first student submits.

After the quiz start cutoff:
1. The backend identifies all valid active attempts.
2. It waits until all active attempts reach completion/submission/deadline.
3. Any expired active attempts are auto-submitted when their server timer expires.
4. Backend calculates final scores.
5. Backend calculates daily and cumulative rankings as applicable.
6. Leaderboards become available.

The system should prioritize correctness and stability over instant calculation.

### 17. Student Dashboard
The dashboard should provide:
- Student name
- Profile/account
- Logout
- Today's attendance
- Today's quiz status
- Group information
- Individual/group rank where enabled
- Leaderboard access
- Quiz history/performance where enabled

The experience should be mobile-first and visually aligned to ASM branding with modern gamification.

### 18. Admin Panel
Separate Admin frontend.

Dashboard metrics should include:
- Registered students
- Profile completion
- Groups and occupancy
- Today's attendance
- Quiz participation
- Completion percentage
- Average score
- Top individual
- Top group

Admin modules:
- Student management
- PGDM specialization CRUD
- Group management
- Quiz management
- Question management
- Attendance management
- Chairman video configuration
- Leaderboard/score/answer visibility controls
- Re-attempt controls
- Reports and exports

### 19. Reporting
Downloadable reports should support Excel and CSV.

Expected reports:
- Student report
- Attendance report
- Quiz participation/performance report
- Group report
- Daily leaderboard
- Overall leaderboard
- Any logically required operational report from the implemented modules

### 20. Security
- Secure password hashing.
- Authenticated Student/Admin APIs.
- Student data isolation.
- Server-side score validation.
- Server-side answer validation.
- Server-side group-capacity validation.
- Secure, short-lived attendance QR tokens.
- Server-side time validation.
- Server-side geofence validation.
- Input validation.
- Rate limiting where appropriate.
- Secure session/token handling.
- No client-side authority over score, rank, attendance or quiz deadlines.

Audit logging is not required for the initial release, although the architecture should not prevent adding it later.

### 21. Non-Functional Requirements
Initial load: ~80 students.

The system should remain stable during:
- Attendance opening
- Quiz start
- Quiz submissions
- Leaderboard release

The architecture should scale beyond the initial cohort without redesigning the core domain model.

### 22. Deployment
Three independent applications:
1. Student frontend
2. Admin frontend
3. Backend/API server

Target architecture:
- Student frontend: Azure Static Web Apps
- Admin frontend: deployment appropriate to the final infrastructure plan
- Backend: VPS
- PostgreSQL: Docker Compose
- ORM: Prisma
- Reverse proxy: Nginx
- HTTPS: TLS with modern HTTP/2/HTTP/3-capable configuration as supported by the hosting/proxy stack

No shared application components or runtime dependencies with BrainPulses or LevelUP.

### 23. ASM Design Direction
Use the supplied ASM logo as the primary visual reference.

Brand direction:
- ASM Blue
- ASM Green
- White/light surfaces
- Institutional credibility
- Modern gamification
- Clean cards, progress indicators, rankings, status states
- Strong mobile readability
- Avoid making the interface look like a generic LMS/admin template

### 24. MVP Acceptance Summary
The prototype/MVP is successful when:
- A student can register exactly once per unique email/phone.
- Student can complete profile.
- Correct personalized/generic Chairman video is shown once.
- Student can select and lock a group.
- Admin can override group assignment.
- Admin can configure a daily attendance session and QR.
- Attendance only succeeds within time, QR validity and geofence.
- Student can create one quiz attempt within the start cutoff.
- Student receives full duration.
- Browser closure does not stop server timer.
- Attempt auto-submits at deadline.
- Admin can grant a clean re-attempt.
- Quiz answers are randomized where configured.
- Scores are calculated server-side.
- Leaderboards wait for active attempts before release.
- Same-score students receive the same rank.
- Admin can control score, answer and leaderboard visibility.
- Reports can be exported.
- Student/Admin applications are independently deployable.


---

# Business Requirements Document (BRD)
## ASM PGDM Induction Engagement & Gamification Platform

**Purpose:** Business framing and prototype approval baseline  
**Client:** ASM  
**Delivery priority:** Critical prototype requirement; target prototype planning window: 5 hours

## 1. Business Need
ASM's PGDM induction program requires a centralized digital experience that makes student onboarding and induction activities more interactive while giving the institute a reliable way to monitor attendance, participation, performance and group competition.

The platform should replace fragmented/manual tracking with a single induction experience.

## 2. Business Goals
1. Digitize student onboarding.
2. Create a memorable first interaction through a personalized Chairman welcome.
3. Make attendance quick, controlled and harder to misuse.
4. Introduce daily competitive quizzes.
5. Encourage healthy group competition.
6. Provide transparent individual and group rankings.
7. Give the administrator operational control without unnecessary role complexity.
8. Produce downloadable operational reports.
9. Create an extensible foundation for future induction activities.

## 3. Business Scope

### In Scope
- Student registration/login
- Profile completion
- Personalized/generic Chairman video
- Group selection and admin override
- Daily attendance QR
- Location/geofence validation
- Daily MCQ quizzes
- Randomized questions/options
- Server-authoritative quiz timers
- Auto submission
- Exceptional re-attempt
- Individual/group leaderboards
- Admin dashboard
- Student/group/quiz/attendance management
- Excel/CSV exports
- Responsive UI

### Out of Scope for MVP
- Push notifications
- Email/WhatsApp reminders
- AI chatbot
- Conversational AI Chairman
- Badges/rewards
- Certificates
- Attendance bonus points
- Streaks/achievement system
- Faculty dashboard
- Multiple institutions/batches
- Native mobile application
- Additional activity types beyond the confirmed quiz model

## 4. Stakeholders
### Primary
- ASM management/academic team
- PGDM students
- NGI8 delivery/technology team

### Operational Administrator
A single Administrator role is sufficient for the initial system.

## 5. Business Workflows

### Student Onboarding
Registration → Profile → Chairman Welcome → Group Selection → Dashboard.

### Attendance
Admin creates/activates session → QR displayed → student scans → location permission → server validates QR/time/location → attendance marked.

### Quiz
Admin creates/publishes quiz → student starts before cutoff → full duration granted → responses saved progressively → submit/auto-submit → backend finalizes result → leaderboard waits for active attempts → rankings released.

### Re-attempt
Student faces genuine issue → Admin grants re-attempt → previous attempt invalidated → fresh attempt → new score becomes authoritative.

### Group Competition
Student selects available group → capacity enforced → selection locked → individual quiz score contributes to group score → group ranking calculated.

## 6. Business Rules
- Email and phone are globally unique.
- Email/password is the login method.
- Profile completion is mandatory.
- Chairman video is shown once by default.
- Generic fallback is available.
- Group capacity is configurable; default 8.
- Student group selection is locked after confirmation.
- Admin can override group.
- One attendance session per day.
- Attendance requires valid QR, time and location.
- Quiz start is allowed only before the configured cutoff.
- Once started, the student receives the full configured duration.
- Server timer is authoritative.
- Abandoned attempts become AUTO_SUBMITTED at deadline.
- Default quiz attempt is one.
- Admin may grant an exceptional re-attempt.
- Correct answer = +1, wrong = 0.
- Leaderboards are released after active attempts are complete.
- Equal scores receive equal rank.
- Admin controls display visibility of scores, answers and leaderboards.

## 7. Success Measures
### Onboarding
- Registration completion rate
- Profile completion rate

### Attendance
- Daily attendance rate
- Valid attendance rate
- Failed geofence/time/QR attempts for operational monitoring

### Quiz
- Participation rate
- Completion rate
- Average score
- Average time
- Auto-submission rate
- Re-attempt count

### Engagement
- Daily active students
- Leaderboard views
- Group participation
- Overall induction engagement

## 8. Business Risks and Mitigation
### Network instability
Mitigation: progressive response persistence, server-authoritative timer, controlled re-attempt.

### QR sharing
Mitigation: short-lived/session-specific QR + server time validation + geofence.

### GPS inaccuracies
Mitigation: configurable radius, permission/retry flow, backend distance validation.

### Uneven groups
Business accepts student freedom of choice; capacity remains configurable. No balancing algorithm is required.

### Leaderboard premature publication
Mitigation: backend waits for active attempts and deadline-based auto-submission before final calculation.

### Browser manipulation
Mitigation: server-side authority for all sensitive calculations and practical client-side restrictions.

## 9. Business Acceptance
The prototype is acceptable when the complete student journey can be demonstrated end-to-end and the Admin can configure the core induction activities without code changes.


---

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


---

# Prototype Plan
## ASM PGDM Induction Platform — Critical 5-Hour Planning Sprint

**Objective:** Produce a credible, reviewable prototype plan and implementation baseline within 5 hours.

## 1. Prototype Goal
The prototype should prove the most important business journey and demonstrate that the proposed architecture can support the real induction workflow.

The prototype is not expected to implement every reporting/export/edge case immediately. It must demonstrate the core product convincingly.

## 2. Prototype Scope

### Student App
- Mobile-first landing/login
- Registration
- Profile completion
- Chairman welcome screen
- Group selection
- Dashboard
- Attendance status/scan entry
- Quiz
- Timer
- Submission/result
- Leaderboard

### Admin App
- Admin login
- Dashboard
- Students
- Groups
- Specializations
- Attendance session/QR
- Quiz creation
- Question management
- Quiz configuration
- Leaderboard visibility/settings
- Re-attempt control
- Reports shell/export entry points

### Backend
- Authentication
- Student/profile
- Group logic
- Attendance session/token validation
- Geofence calculation
- Quiz/attempt lifecycle
- Server timer
- Auto-submission
- Re-attempt invalidation
- Scoring
- Leaderboard release

## 3. Five-Hour Execution Plan

### Hour 0–0:30 — Project Foundation
- Create independent Student, Admin and Server applications.
- Configure TypeScript.
- Configure environment variables.
- Establish Git/project structure.
- Configure API base communication.
- Establish PostgreSQL + Prisma.
- Create initial migration.

**Exit criterion:** All three applications start independently.

### Hour 0:30–1:15 — Data Model + Authentication
Implement:
- Student
- Specialization
- Group
- Admin credential/configuration
- Quiz
- Question
- Question option
- Attempt
- Response
- Attendance session
- Attendance record

Implement:
- Registration uniqueness
- Login
- Protected Student/Admin routes

**Exit criterion:** Student can register/login and Admin can login.

### Hour 1:15–2:00 — Student Onboarding
Implement:
- Profile completion
- First-name Chairman video mapping
- Generic fallback
- One-time video state
- Group selection
- Capacity enforcement
- Group locking

**Exit criterion:** New student can complete the complete Day 0 onboarding flow.

### Hour 2:00–2:45 — Attendance
Implement:
- Admin attendance session
- Unique QR/token
- Activation/expiry
- Student scan flow
- Browser geolocation
- Backend Haversine calculation
- Radius configuration
- Duplicate prevention

**Exit criterion:** A simulated student inside the configured radius can be marked present, while outside-radius/expired requests are rejected.

### Hour 2:45–3:45 — Quiz Engine
Implement:
- Admin quiz creation
- MCQ question creation
- Single/multiple answer
- Question shuffle
- Option shuffle
- Quiz start cutoff
- Server attempt start
- Full-duration deadline
- Progressive response save
- Submit
- Auto-submit

**Exit criterion:** A student can start before cutoff and receive the complete configured duration.

### Hour 3:45–4:30 — Leaderboards
Implement:
- Final attempt detection
- Active-attempt waiting state
- Auto-submit deadline handling
- Server-side score
- Daily individual ranking
- Daily group ranking
- Same-rank handling
- Visibility controls

**Exit criterion:** Leaderboard is not released while valid active attempts remain.

### Hour 4:30–5:00 — UI Polish + Demo Flow
Prioritize:
- ASM branding
- Mobile-first student UI
- Clear states
- Empty/loading/error states
- Admin responsive layout
- Demo data
- Dashboard cards
- Quiz timer
- Leaderboard presentation

**Exit criterion:** A stakeholder can follow the full product journey without technical explanation.

## 4. Recommended Demo Script

### Demo A — New Student
1. Open Student App.
2. Register with unique email/phone.
3. Complete profile.
4. Show personalized Chairman video.
5. Confirm one-time behavior.
6. Select group.
7. Show locked group.

### Demo B — Attendance
1. Admin creates Day 1 attendance.
2. Admin activates QR.
3. Student opens attendance.
4. Browser requests location.
5. Backend validates location/time/token.
6. Show Present.
7. Attempt duplicate scan and show rejection.

### Demo C — Quiz
1. Admin creates quiz.
2. Configure 15-minute duration.
3. Enable question/option shuffle.
4. Enable/disable score visibility.
5. Student starts before cutoff.
6. Show server-authoritative timer concept.
7. Submit or auto-submit.

### Demo D — Leaderboard
1. Use multiple demo students.
2. Complete attempts.
3. Keep one attempt active.
4. Show leaderboard remains pending.
5. Complete/auto-submit final attempt.
6. Calculate rankings.
7. Show same-score same-rank behavior.
8. Show group total.

### Demo E — Exceptional Re-attempt
1. Admin selects student.
2. Grants re-attempt.
3. Previous score becomes non-authoritative.
4. Student receives fresh attempt.
5. New result replaces previous result.

## 5. UI/UX Prototype Direction

### Student
Mobile-first:
- Bottom navigation or compact navigation
- Large touch targets
- Strong status cards
- One primary action per state
- Quiz optimized for one-hand/mobile use
- Sticky timer
- Clear progress
- Minimal distractions
- Leaderboard optimized for scanning

Suggested primary sections:
- Home
- Quiz
- Leaderboard
- Profile

Attendance can be a prominent Home action rather than a separate permanent tab.

### Admin
Responsive:
- Sidebar on desktop
- Compact navigation on mobile
- Dashboard cards
- Data tables on desktop
- Cards/drawers on mobile
- Wizard-like quiz creation
- Dedicated live QR screen

## 6. ASM Visual Direction
Use the provided ASM logo.

Suggested design language:
- Blue/green brand accents
- White/light backgrounds
- Rounded cards
- Strong typography hierarchy
- Modern ranking visuals
- Progress indicators
- Status chips
- Subtle motion
- Avoid excessive gaming aesthetics

The platform should feel like:
**ASM institutional credibility + modern student engagement.**

## 7. Prototype Data
Prepare:
- 10 demo groups
- 8 demo students per group where useful
- 2–3 sample quizzes
- 5–10 sample questions
- One active attendance session
- Sample Chairman personalized videos/fallback
- Demo leaderboard states

## 8. Prototype Acceptance Checklist
- [ ] Student registration works.
- [ ] Duplicate email rejected.
- [ ] Duplicate phone rejected.
- [ ] Login works with email/password.
- [ ] Profile completion works.
- [ ] Specialization is selectable from Admin-managed list.
- [ ] Chairman video maps by first name.
- [ ] Generic fallback works.
- [ ] Video is shown once.
- [ ] Group capacity is enforced.
- [ ] Group selection locks.
- [ ] Admin can override group.
- [ ] Attendance QR is unique and time-bound.
- [ ] Location permission is required.
- [ ] Outside-radius attendance is rejected.
- [ ] Duplicate attendance is rejected.
- [ ] Quiz start cutoff is enforced.
- [ ] Student receives full configured duration.
- [ ] Browser closure does not stop server deadline.
- [ ] Responses persist progressively.
- [ ] Attempt auto-submits.
- [ ] Admin can grant re-attempt.
- [ ] Previous attempt is excluded after re-attempt.
- [ ] Question shuffle works.
- [ ] Option shuffle works.
- [ ] Server calculates score.
- [ ] Leaderboard waits for active attempts.
- [ ] Equal scores receive same rank.
- [ ] Leaderboard visibility controls work.
- [ ] ASM branding is applied.
- [ ] Student UI works well on mobile.
- [ ] Admin UI works on desktop and mobile.

## 9. Immediate Post-Prototype Phase
After stakeholder approval:
1. Freeze requirements.
2. Freeze database schema.
3. Build production API modules.
4. Complete student UI.
5. Complete admin UI.
6. Add robust job/worker handling for deadlines.
7. Complete exports.
8. Add security hardening.
9. Add test coverage.
10. Configure production deployment.
11. Seed/configure ASM data.
12. Perform induction-day rehearsal.

## 10. Critical Operational Rehearsal
Before live induction:
- Test 80 concurrent registrations/logins where relevant.
- Test attendance opening with the expected cohort.
- Test all students starting a quiz within a short period.
- Test simultaneous submissions.
- Test abandoned attempts.
- Test network interruption/reconnection.
- Test re-attempt.
- Test geofence from inside and outside campus.
- Test expired QR.
- Test duplicate QR use.
- Test leaderboard release.
- Test all report exports.
- Test backup/restore procedure.
