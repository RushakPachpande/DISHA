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
