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
