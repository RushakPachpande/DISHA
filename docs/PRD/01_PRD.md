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
