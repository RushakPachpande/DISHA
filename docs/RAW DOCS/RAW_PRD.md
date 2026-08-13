# Product Requirements Document (PRD)

## PGDM Induction Engagement & Gamification Platform

**Version:** 1.0  
**Document Type:** Product Requirement Document  
**Target Users:** PGDM Students  
**Primary Users:** Students and Administrators  
**Expected Student Volume:** Approximately 80 students  
**Number of Groups:** 10  
**Maximum Group Size:** 8 students  

---

## 1. Product Overview

The PGDM Induction Engagement & Gamification Platform is a web-based platform designed to provide an interactive digital experience for PGDM students during their induction program.

The platform will combine:

- Student registration and profile creation
- Personalized Chairman welcome video
- Daily attendance through QR scanning
- Daily time-bound quizzes
- Student group allocation
- Individual leaderboard
- Group leaderboard
- Administrative management and reporting

The objective is to make the induction program more engaging and competitive while giving the institute a centralized system to track student participation, attendance, quiz performance, and group performance.

---

## 2. Product Objectives

The platform should:

- Provide a smooth digital onboarding experience for PGDM students.
- Personalize the first interaction using the student's name.
- Allow students to mark attendance digitally using QR codes.
- Provide a different quiz each day.
- Restrict quizzes to administrator-defined dates and time windows.
- Allow students to participate individually while competing as part of a group.
- Create healthy competition through individual and group leaderboards.
- Prevent students from changing their group after selection.
- Ensure that a group cannot exceed 8 participants.
- Give administrators complete control over students, groups, attendance, quizzes, and leaderboards.
- Maintain a centralized database of student activity and performance.

---

## 3. User Roles

### 3.1 Student

The student will be able to:

- Register using email and password.
- Complete their profile.
- View their personalized Chairman welcome video.
- Access the home page.
- Scan the attendance QR code.
- Select a group if they have not already selected one.
- Participate in the active daily quiz.
- View their individual ranking.
- View their group ranking.
- View their quiz performance/history.

### 3.2 Administrator

The administrator will be able to:

- Manage students.
- View student registrations.
- Manage groups.
- Define group names.
- View group capacity.
- Manage quizzes.
- Configure quiz availability.
- Configure quiz duration.
- Upload/manage questions.
- Generate attendance QR codes.
- Monitor attendance.
- View quiz participation.
- View individual leaderboard.
- View group leaderboard.
- Export data.

---

## 4. High-Level Student Journey

```text
Registration
     ↓
Email + Password
     ↓
Profile Details
     ↓
Name + Phone + PGDM Specialization
     ↓
Account Created
     ↓
Home Page
     ↓
Personalized Chairman Video
(Shown Only Once)
     ↓
Student Dashboard
     ↓
┌───────────────┬──────────────────┐
│               │                  │
Attendance      Participate        Leaderboard
                in Quiz
                   │
                   ↓
            Group Selection
            (if not selected)
                   │
                   ↓
             Today's Quiz
                   │
                   ↓
              Submit Quiz
                   │
                   ↓
            Score / Performance
                   │
                   ↓
           Leaderboard Updated
```

---

## 5. Module 1 — Student Registration

### 5.1 Registration Screen

The first screen will allow the student to create an account.

### Required Fields

- Email Address
- Password
- Confirm Password

### System Validations

**Email:**

- Must be in a valid email format.
- Email must be unique.
- A registered email cannot create another account.

**Password:**

- Password must meet defined security requirements.
- Password and confirm password must match.

### Registration CTA

`Register`

After successful registration, the student will proceed to the profile completion screen.

---

## 6. Module 2 — Student Profile

After registration, the student will be asked to provide additional information.

### Required Information

| Field | Example |
|---|---|
| Name | Rahul Sharma |
| Email | rahul@example.com |
| Phone | 9876543210 |
| PGDM Specialization | Marketing |

The email used during registration will automatically be associated with the profile and should not need to be entered again.

### Profile Validation

- Name is mandatory.
- Phone number is mandatory.
- PGDM specialization is mandatory.
- Phone number format should be validated.
- The student should not be able to proceed without completing mandatory information.

---

## 7. Module 3 — Personalized Chairman Welcome

After profile completion, the student will reach the Home Page.

The first time the student opens the Home Page, a personalized Chairman welcome video will be displayed.

### Requirement

The video should address the student by name.

Example:

> "Welcome Rahul to the PGDM Induction Program..."

The exact video personalization mechanism will be finalized during technical design.

### Video Display Rule

The Chairman video should be displayed only once per student.

A database flag should be maintained:

```text
chairman_video_viewed = TRUE / FALSE
```

**Initial value:**

```text
FALSE
```

**After the student watches/opens the video:**

```text
TRUE
```

The system should not automatically show the video again on subsequent visits.

---

## 8. Module 4 — Home Page

The Home Page will be the primary student dashboard.

### Header

Display:

- Student Name
- Profile/account option
- Logout

### Main Sections

#### 1. Attendance

A prominent attendance section should be available at the top.

Example:

**Today's Attendance**

`Scan QR to Mark Attendance`

**Status:**

- Pending
- Present
- Closed/Unavailable

#### 2. Participate in Quiz

Display:

- Today's quiz name
- Quiz status
- Start time
- End time
- Duration
- Attempt status

**Possible states:**

- Upcoming
- Live
- Completed
- Expired

#### 3. Group

Display:

- Group Name
- Group Status
- Number of members

If the student has not selected a group:

> "Select your group to participate in the group leaderboard."

#### 4. Leaderboard

Display quick access to:

- Individual Leaderboard
- Group Leaderboard

---

## 9. Module 5 — Attendance Through QR

Attendance will be marked by scanning a QR code displayed by the administrator/institute.

### Student Flow

```text
Home Page
    ↓
Today's Attendance
    ↓
Scan QR
    ↓
System Validates QR
    ↓
Validate Date & Time
    ↓
Validate Attendance Session
    ↓
Mark Student Present
    ↓
Show Confirmation
```

---

## 10. Attendance Session

The administrator should create an attendance session for each relevant day/session.

Example:

**PGDM Induction — Day 1**

**Attendance Window:**

`10:00 AM – 10:30 AM`

The system generates a QR code associated with that session.

### QR Code Requirements

Each QR should be associated with:

- Attendance Session ID
- Date
- Session
- Start Time
- End Time
- Status

The QR should not be permanently valid.

### Attendance Validation

When the student scans the QR, the system should validate:

- Is the QR valid?
- Is the attendance session active?
- Is the current date correct?
- Is the current time within the allowed window?
- Has this student already marked attendance?

If all validations pass:

```text
Attendance = Present
```

### Duplicate Attendance

If the student has already marked attendance for the session:

> "Attendance has already been marked for today's session."

The system should not create another attendance record.

---

## 11. Module 6 — Group Management

There will be:

- **10 Groups**
- **Maximum 8 Students per Group**

For approximately 80 students:

```text
10 groups × 8 students = 80 students
```

---

## 12. Group Creation

The administrator will create the 10 groups from the Admin Panel.

The administrator can define only the group name.

Example:

| Group ID | Group Name | Maximum Members |
|---|---|---:|
| G01 | Phoenix | 8 |
| G02 | Titans | 8 |
| G03 | Mavericks | 8 |
| G04 | Warriors | 8 |
| G05 | Spartans | 8 |
| G06 | Avengers | 8 |
| G07 | Pioneers | 8 |
| G08 | Challengers | 8 |
| G09 | Visionaries | 8 |
| G10 | Trailblazers | 8 |

The actual names can be configured by the administrator.

---

## 13. Group Selection

Group selection will happen only once.

If a student has not selected a group, when they access the quiz or group section, the platform will show:

### Choose Your Group

Example:

```text
Choose Your Group

○ Phoenix
  6 / 8 Members

○ Titans
  8 / 8 Members — FULL

○ Mavericks
  7 / 8 Members

○ Warriors
  5 / 8 Members

[Confirm Group]
```

### Group Capacity Rule

A group cannot have more than 8 students.

If a group reaches 8 students:

```text
Group Status = Full
```

The group should no longer be selectable by new students.

---

## 14. Group Selection Confirmation

Before final submission:

> "Once you select a group, you cannot change your group later. Are you sure you want to join Phoenix?"

Options:

- Confirm
- Go Back

After confirmation:

```text
student.group_id = G01
group_selection_locked = TRUE
```

---

## 15. Group Change Restriction

Students cannot change their group after selection.

The student interface should not contain a "Change Group" option.

If an exceptional change is required, only an authorized administrator should be able to modify the group from the Admin Panel.

Any administrative group change should be logged.

---

## 16. Group Assignment Logic

Each student will have:

- Student ID
- Group ID
- Group Name
- Group Selection Timestamp
- Group Selection Status

Example:

| Student | Group | Selection Time | Locked |
|---|---|---|---|
| Rahul | Phoenix | 10:32 AM | Yes |
| Priya | Titans | 10:35 AM | Yes |

---

## 17. Module 7 — Daily Quiz

The platform will contain a different quiz for each day.

Each quiz will be treated as a separate Quiz Event.

Example:

| Quiz ID | Day | Quiz Name | Date |
|---|---|---|---|
| Q001 | Day 1 | Business Basics | 13 Aug |
| Q002 | Day 2 | Marketing Challenge | 14 Aug |
| Q003 | Day 3 | Leadership Quiz | 15 Aug |

---

## 18. Quiz Scheduling

The administrator should be able to configure:

- Quiz date
- Quiz start time
- Quiz end time
- Quiz duration
- Quiz name
- Number of questions
- Question order/shuffling
- Quiz status

Example:

```text
Day 2 Quiz

Date: 14 August
Start: 11:00 AM
End: 12:00 PM
Duration: 15 minutes
```

---

## 19. Quiz Availability

The quiz should only be available during the configured time window.

### Before Start Time

Display:

> "Today's quiz will begin at 11:00 AM."

### During Active Window

Display:

> "Quiz is Live"

`Participate Now`

### After End Time

Display:

> "Today's quiz has ended."

Students should not be able to start a new attempt after the quiz end time.

---

## 20. Quiz Attempt

The student will take the quiz individually.

Group membership does not mean that students answer the quiz together.

Each student receives their own attempt.

The system records individual:

- Answers
- Score
- Time
- Completion status

---

## 21. Quiz Question Engine

The question engine should support configurable question types.

Potential question types:

- Single-answer MCQ
- Multiple-answer MCQ
- Image-based question
- Numerical answer
- Subjective answer
- True/False
- Scenario-based question

The final supported question types should be confirmed during technical design.

---

## 22. Quiz Question Randomization

The system should support question shuffling.

For example:

**Student A:**

```text
Question order:
1 → 4 → 8 → 2 → 6
```

**Student B:**

```text
Question order:
3 → 7 → 1 → 9 → 5
```

This prevents students sitting together from receiving the exact same question sequence.

For MCQs, option shuffling may also be enabled.

---

## 23. Quiz Timer

Each quiz can have an administrator-defined duration.

Example:

```text
15 minutes
```

The timer should:

- Start when the student starts the quiz.
- Remain visible.
- Display warning before expiry.
- Automatically submit when time expires.
- Record submission status.

Example warning:

> "2 minutes remaining."

---

## 24. Quiz Completion

After submission, the student should see:

> "Quiz Completed"

The student can see their score if this is enabled in the final configuration.

The quiz should not be attempted again.

---

## 25. One Attempt Rule

Each student can attempt a particular day's quiz only once.

Database status:

```text
NOT_STARTED
IN_PROGRESS
SUBMITTED
AUTO_SUBMITTED
EXPIRED
```

Once submitted:

```text
Attempt Locked = TRUE
```

---

## 26. Module 8 — Individual Leaderboard

The Individual Leaderboard will rank students based on their quiz performance.

Example:

| Rank | Student | Group | Marks |
|---:|---|---|---:|
| 1 | Rahul | Phoenix | 95 |
| 2 | Priya | Titans | 92 |
| 3 | Amit | Phoenix | 90 |

---

## 27. Individual Leaderboard — Daily

The daily leaderboard will be based on the marks obtained in that day's quiz.

Example:

### Day 3 Individual Leaderboard

| Rank | Student | Score |
|---:|---|---:|
| 1 | Student A | 98 |
| 2 | Student B | 95 |
| 3 | Student C | 93 |

---

## 28. Overall Individual Leaderboard

The platform should also be designed to support cumulative rankings across the induction program.

Example:

| Rank | Student | Day 1 | Day 2 | Day 3 | Total |
|---:|---|---:|---:|---:|---:|
| 1 | Rahul | 90 | 95 | 92 | 277 |
| 2 | Priya | 94 | 88 | 91 | 273 |
| 3 | Amit | 89 | 90 | 92 | 271 |

The exact scoring/aggregation methodology should be configurable.

---

## 29. Module 9 — Group Leaderboard

The Group Leaderboard will rank groups based on the total marks obtained by individual students belonging to that group.

Example:

### Phoenix

| Student | Score |
|---|---:|
| Rahul | 95 |
| Priya | 90 |
| Amit | 85 |
| Sneha | 88 |
| Student 5 | 92 |
| Student 6 | 86 |
| Student 7 | 89 |
| Student 8 | 91 |
| **Group Total** | **716** |

The group score is:

```text
Sum of individual student scores
```

---

## 30. Group Leaderboard Ranking

Example:

| Rank | Group | Members | Total Marks |
|---:|---|---:|---:|
| 1 | Phoenix | 8 | 716 |
| 2 | Titans | 8 | 701 |
| 3 | Mavericks | 8 | 689 |
| 4 | Warriors | 8 | 672 |

The group with the highest total marks receives Rank 1.

---

## 31. Important Group Leaderboard Consideration

Because the requirement specifies total marks, the platform should ideally prevent uneven group sizes where possible.

For example:

```text
Phoenix = 8 students
Titans = 6 students
```

Phoenix naturally has a higher potential total.

Therefore, the platform should encourage all groups to reach their intended capacity of 8 students.

If the institute confirms that all 80 students will participate and there are exactly 10 groups, the expected final structure is:

```text
10 groups × 8 students = 80 students
```

---

## 32. Leaderboard Update Logic

After a student submits a quiz:

```text
Student submits quiz
        ↓
Calculate individual score
        ↓
Update student's daily score
        ↓
Calculate/update individual rank
        ↓
Identify student's group
        ↓
Recalculate group total
        ↓
Update group rank
```

This should happen automatically.

---

## 33. Student Dashboard — Recommended Final Structure

```text
------------------------------------------------
Welcome, Rahul

Group: Phoenix
Individual Rank: #4
Group Rank: #2
------------------------------------------------

TODAY'S ATTENDANCE

[ Scan QR ]

Status: Pending

------------------------------------------------

TODAY'S QUIZ

Marketing Challenge

Available:
11:00 AM - 12:00 PM

Duration: 15 Minutes

[ Participate in Quiz ]

------------------------------------------------

LEADERBOARD

Individual Leaderboard →
Group Leaderboard →
------------------------------------------------
```

The personalized Chairman video will be shown above/within the Home Page only during the student's first successful onboarding visit.

---

## 34. Admin Panel

The Admin Panel is a critical component of the platform.

### 34.1 Admin Dashboard

Display:

- Total Registered Students
- Total Students Completed Profile
- Total Groups
- Group Occupancy
- Today's Attendance
- Today's Quiz Participation
- Quiz Completion %
- Average Quiz Score
- Top Individual
- Top Group

---

## 35. Student Management

Admin should be able to:

- View all students.
- Search students.
- Filter students.
- View student profile.
- View group.
- View attendance.
- View quiz participation.
- View scores.
- Activate/deactivate account.

---

## 36. Group Management

Admin should be able to:

- Create groups.
- Rename groups.
- View members.
- View available seats.
- View full groups.
- View group score.
- View group rank.
- Manually change a student's group in exceptional cases.

### Group Capacity

**Maximum:** 8 students

The system should prevent assigning more than 8 students to a group.

---

## 37. Quiz Management

Admin should be able to:

- Create quiz.
- Add quiz title.
- Select date.
- Set start time.
- Set end time.
- Set duration.
- Add questions.
- Edit questions.
- Delete questions.
- Upload questions in bulk.
- Configure question shuffle.
- Configure option shuffle.
- Publish quiz.
- Unpublish quiz.
- Preview quiz.

---

## 38. Attendance Management

Admin should be able to:

- Create attendance session.
- Select date.
- Define attendance window.
- Generate QR.
- Activate/deactivate QR.
- View attendance.
- Export attendance.
- View late/absent students.

---

## 39. Reports

### Student Report

The system should capture:

- Student Name
- Email
- Phone
- PGDM Specialization
- Group
- Group selection date/time
- Attendance by day
- Quiz participation by day
- Quiz score by day
- Total score
- Individual rank

### Group Report

- Group Name
- Number of Members
- Individual member scores
- Daily group score
- Overall group score
- Group rank

### Attendance Report

| Student | Day 1 | Day 2 | Day 3 | Day 4 |
|---|---|---|---|---|
| Rahul | Present | Present | Present | Absent |
| Priya | Present | Present | Present | Present |

### Quiz Report

| Student | Day | Quiz | Score | Status | Time |
|---|---|---|---:|---|---|
| Rahul | Day 1 | Quiz 1 | 85 | Submitted | 10:42 |
| Rahul | Day 2 | Quiz 2 | 92 | Auto Submitted | 15:00 |

---

## 40. Database — High-Level Structure

The platform should maintain the following major entities.

### Student

- Student ID
- Name
- Email
- Password Hash
- Phone
- PGDM Specialization
- Group ID
- Group Selection Timestamp
- Chairman Video Viewed
- Account Status
- Created At
- Updated At

### Group

- Group ID
- Group Name
- Maximum Capacity
- Current Members
- Status
- Created At

### Attendance Session

- Attendance Session ID
- Date
- Session Name
- Start Time
- End Time
- QR Token
- Status

### Attendance Record

- Attendance ID
- Student ID
- Attendance Session ID
- Scan Timestamp
- Status

### Quiz

- Quiz ID
- Quiz Name
- Date
- Start Time
- End Time
- Duration
- Status
- Question Shuffle
- Option Shuffle

### Question

- Question ID
- Quiz ID
- Question Type
- Question Text
- Image
- Options
- Correct Answer
- Marks
- Status

### Quiz Attempt

- Attempt ID
- Student ID
- Quiz ID
- Start Time
- End Time
- Score
- Status
- Auto Submitted

### Student Response

- Response ID
- Attempt ID
- Question ID
- Submitted Answer
- Correct Answer
- Marks
- Time Taken
- Submitted At

---

## 41. Key Business Rules

### Registration

- Email must be unique.
- Student must create a password.
- Student must complete mandatory profile details.

### Chairman Video

- Personalized Chairman video is shown only once.
- The system must maintain a video-viewed status.

### Attendance

- Attendance is session/date-specific.
- Student can mark attendance only when the QR session is active.
- Duplicate attendance is not allowed for the same session.

### Groups

- There will be 10 groups.
- Each group can have a maximum of 8 students.
- Student selects a group only once.
- Student cannot change the group from the student interface.
- Only authorized Admin can make an exceptional group change.

### Quiz

- Quiz is created separately for each day.
- Quiz is available only during its configured time window.
- Student takes the quiz individually.
- Student can attempt each daily quiz only once.
- Quiz timer is configurable.
- Quiz auto-submits when the timer expires.
- Question order can be randomized.
- MCQ option order can be randomized.

### Leaderboard

- Individual leaderboard is based on individual quiz marks.
- Group leaderboard is based on the total marks of students belonging to the group.
- Leaderboard should update automatically after quiz submission.

---

## 42. Notifications and System Messages

The platform should provide clear messages for important actions.

### Registration

> "Your account has been created successfully."

### Profile

> "Your profile has been completed successfully."

### Group Selection

> "Congratulations! You are now a member of Phoenix."

### Attendance

> "Attendance marked successfully for today's session."

### Quiz

> "Today's quiz is currently live."

### Quiz Expired

> "Today's quiz has ended. You can participate in the next scheduled quiz."

### Group Full

> "This group has reached its maximum capacity of 8 students. Please select another group."

### Group Locked

> "Your group selection is confirmed and cannot be changed."

---

## 43. Edge Cases

### Student Registers but Doesn't Complete Profile

The student should be taken back to the profile completion page on the next login.

### Student Registers but Doesn't Select a Group

The student can access general platform content, but group-dependent functionality should prompt them to select a group.

### All Groups Become Full

If all 10 groups have reached 8 students, the system should show:

> "All groups are currently full. Please contact the administrator."

Admin should be notified of this situation.

### Student Scans an Expired QR

Display:

> "Attendance for this session is currently closed."

### Student Scans the Same QR Twice

Display:

> "Your attendance has already been recorded."

### Student Opens Quiz Before Start Time

Display:

> "Today's quiz will start at [time]."

### Student Opens Quiz After End Time

Display:

> "Today's quiz has ended."

### Student Loses Internet During Quiz

The platform should ideally save responses progressively so that temporary connectivity issues do not result in loss of the entire attempt.

This should be finalized as a technical requirement during development planning.

---

## 44. Security Requirements

- Passwords must never be stored in plain text.
- Passwords should be stored using secure hashing.
- Student accounts must only access their own data.
- Students must not be able to manipulate their score or leaderboard position.
- Quiz answers should be validated server-side.
- Group capacity must be validated server-side.
- Attendance QR tokens should be secure and time-bound.
- Admin functions must require authenticated admin access.
- Administrative changes should be logged.

---

## 45. Performance Requirements

The platform should support the expected student population of approximately 80 students and should be designed so that it can scale to a larger student population in future.

The platform should particularly handle concurrent usage during:

- Attendance opening
- Quiz start
- Quiz submission
- Leaderboard refresh

These are expected peak-load periods.

---

## 46. Recommended MVP Scope

### Student

- Registration
- Login
- Profile completion
- Personalized Chairman video
- Home page
- Attendance QR scanning
- Group selection
- Daily quiz
- Individual leaderboard
- Group leaderboard

### Admin

- Student management
- Group creation
- Group capacity management
- Quiz creation
- Question management
- Quiz scheduling
- Attendance session/QR generation
- Attendance report
- Quiz report
- Individual leaderboard
- Group leaderboard
- Data export

---

## 47. Future Enhancements

The following can remain outside the initial MVP:

- Push notifications
- Email reminders
- WhatsApp reminders
- AI chatbot
- Conversational AI Chairman
- Gamification badges
- Points/rewards
- Certificates
- Multiple activity types beyond quizzes
- Bonus points for attendance
- Streaks
- Achievement system
- Real-time leaderboard animations
- Student performance analytics
- Faculty dashboard
- Multiple PGDM batches
- Multiple institutions
- Mobile application

---

## 48. Success Metrics

The platform can measure:

### Registration

- Registration completion rate
- Profile completion rate

### Attendance

- Daily attendance rate
- Attendance completion rate

### Quiz

- Quiz participation rate
- Quiz completion rate
- Average score
- Average time

### Engagement

- Daily active students
- Daily platform visits
- Leaderboard views
- Group participation
- Overall induction engagement

---

## 49. Recommended End-to-End Experience

The final student experience should feel like a digital induction journey, not a collection of separate features.

### DAY 0

```text
Registration
    ↓
Profile Completion
    ↓
Personalized Chairman Welcome
    ↓
Select Group
    ↓
Enter Dashboard
```

### DAY 1

```text
Scan Attendance QR
    ↓
Participate in Day 1 Quiz
    ↓
Individual Score
    ↓
Individual Leaderboard
    ↓
Group Score
    ↓
Group Leaderboard
```

### DAY 2

```text
Scan Attendance QR
    ↓
Participate in New Quiz
    ↓
Leaderboard Updates
```

### DAY 3

```text
Same Journey
```

### DAY N

```text
Final Individual Leaderboard
    ↓
Final Group Leaderboard
```

---

## 50. Open Product Decisions Before Development

The core platform requirements are now clear. Before development begins, the following items should be finalized:

- Chairman video technology — pre-generated personalized video, AI avatar, or another approach.
- Whether the student must select a group before accessing the quiz or only before the group leaderboard becomes active.
- Whether students can see their own score immediately after submitting the quiz.
- Whether the daily leaderboard is visible immediately or only after the quiz window closes.
- Whether an overall cumulative leaderboard is required in addition to daily leaderboards.
- Tie-breaking rule for equal individual scores.
- Whether group leaderboard is calculated per day, cumulatively, or both.
- What happens if a student does not select a group and all groups become full.
- Whether attendance should be one scan per day or multiple sessions per day.
- Whether the institute will provide the student master list before registration or students are completely self-registering.
- Whether email verification/OTP is required during registration.
- Whether students can see their historical quiz scores and attendance.
- Exact question types required for the quiz MVP.
- Quiz duration and number of questions per day.
- Whether quiz questions should be different for every student through randomization.
- Whether leaderboard scores should include only quiz marks or future activities/bonus points as well.

---

# Recommended Product Structure

For development, I would divide the platform into these modules:

1. **Module 1: Authentication & Registration**
2. **Module 2: Student Profile**
3. **Module 3: Personalized Chairman Experience**
4. **Module 4: Student Dashboard**
5. **Module 5: Attendance & QR**
6. **Module 6: Group Management**
7. **Module 7: Daily Quiz Engine**
8. **Module 8: Individual Leaderboard**
9. **Module 9: Group Leaderboard**
10. **Module 10: Admin Panel**
11. **Module 11: Database & Reporting**
12. **Module 12: Security, Notifications & System Controls**

This structure keeps the platform modular and will allow you to add additional induction activities later without redesigning the entire system.
