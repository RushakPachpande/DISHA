# Student Quiz Report --- Implementation Specification

## 1. Objective

Build a dedicated **Quiz Report** section in the existing PGDM 2026
Induction Platform.

The implementation must reproduce the behavior and information
architecture shown in the provided reference screenshots:

1.  **Quiz Report Summary**
2.  **Detailed Quiz Report**

The feature must use the project's existing data model, authentication,
UI components, date handling, reporting infrastructure, export
infrastructure, and styling conventions wherever possible.

Do not rebuild existing infrastructure unnecessarily.

------------------------------------------------------------------------

# 2. Reference Screens

The target experience contains two screens.

## Screen A --- Quiz Report Summary

Navigation:

`Reports > Quiz Report`

Header filters:

-   Date range
-   Group
-   Mentor
-   Export Report

Overview KPI cards:

1.  Total Quizzes
2.  Total Participants
3.  Average Quiz Score
4.  Average Participation %
5.  Highest Individual Score
6.  Highest Group Score
7.  Top Individual
8.  Top Group

Quiz Summary table:

  Column
  -----------------
  Quiz Name
  Date
  Attended
  Not Attended
  Participation %
  Highest Score
  Avg Score
  Top Individual
  Top Group

Clicking a quiz name must open its detailed report.

------------------------------------------------------------------------

## Screen B --- Detailed Quiz Report

Header:

`Detailed Quiz Report: <Quiz Name>`

Actions:

-   Back to Quiz Summary
-   Export Detailed Report

### Quiz Overview

Show:

-   Total Eligible Students
-   Attended
-   Not Attended
-   Participation %
-   Average Score
-   Highest Score
-   Lowest Score
-   Average Time Taken
-   Total Questions
-   Passing Score

### Student Performance

Columns:

-   Sl. No.
-   Student Name
-   Group Name
-   Quiz Name
-   Date
-   Correct Answer
-   Wrong Answer
-   Unanswered
-   Score
-   Start Time
-   Submitted Time
-   Time Taken

Required interactions:

-   Student search
-   Pagination
-   Sorting where supported by existing table patterns

### Score Distribution

Ranges:

-   90--100
-   80--89
-   70--79
-   60--69
-   Below 60

Display:

-   Student count
-   Percentage
-   Donut/pie visualization matching existing UI style

### Group Performance

Columns:

-   Rank
-   Group Name
-   Participants
-   Average Score
-   Total Score

### Top & Bottom Performers

Top performers:

-   Top 5 students by score

Lowest performers:

-   Bottom 5 students by score

------------------------------------------------------------------------

# 3. Important Implementation Principle

Do **not** turn the existing general Reports page into this entire
feature.

Keep the existing Reports functionality intact and add a dedicated
quiz-report flow.

Recommended routing:

``` text
/admin/reports
    Existing Reports

/admin/reports/quiz
    New Quiz Report Summary

/admin/reports/quiz/:quizId
    New Detailed Quiz Report
```

------------------------------------------------------------------------

# 4. Existing Project Analysis

The uploaded project already contains reporting infrastructure and
quiz-related data.

The implementation should first inspect the existing codebase and reuse:

-   Existing Reports routes
-   Existing Reports page/components
-   Existing quiz data model
-   Existing QuizAttempt model
-   Existing StudentResponse model
-   Existing Group model
-   Existing mentor/group relationships
-   Existing date utilities
-   Existing IST date handling
-   Existing pagination
-   Existing KPI/card components
-   Existing table components
-   Existing export functionality
-   Existing authentication and authorization
-   Existing loading/error/empty-state patterns
-   Existing chart library

Do not introduce a new library when an existing project dependency can
solve the requirement.

------------------------------------------------------------------------

# 5. Required Discovery Before Coding

Before modifying code, the implementation agent must inspect:

### Frontend

Find:

-   Existing Reports page
-   Existing report routes
-   Existing quiz pages
-   Existing student tables
-   Existing group leaderboard UI
-   Existing KPI cards
-   Existing chart components
-   Existing pagination
-   Existing export buttons
-   Existing filters
-   Existing API client/query patterns

### Backend

Find:

-   Existing Reports routes
-   Quiz routes
-   QuizAttempt queries
-   StudentResponse queries
-   Group queries
-   Mentor/group relationships
-   Existing leaderboard calculations
-   Existing report aggregation functions
-   Existing export endpoint
-   Existing date utilities

### Database

Confirm the actual schema and field names for:

-   Quiz
-   Question
-   QuizAttempt
-   StudentResponse
-   Student
-   Group
-   Mentor/AdminUser
-   Quiz status
-   Attempt status
-   Authoritative attempt/retry behavior

Do not assume field names. Use the schema in the repository as the
source of truth.

------------------------------------------------------------------------

# 6. Backend Architecture

Recommended structure:

``` text
api/src/modules/reports/routes.ts

api/src/lib/quiz-report.ts
```

The route should remain thin.

Recommended flow:

``` text
HTTP Request
    ↓
Validate query parameters
    ↓
Resolve filters
    ↓
Call quiz-report service
    ↓
Aggregate data
    ↓
Return typed response
```

Avoid placing large Prisma/database aggregation logic directly inside
Express route handlers.

------------------------------------------------------------------------

# 7. API --- Quiz Report Summary

Create:

``` http
GET /api/reports/quiz-summary
```

Supported query parameters:

``` text
startDate=YYYY-MM-DD
endDate=YYYY-MM-DD
groupId=<id|all>
mentorId=<id|all>
```

Example:

``` text
GET /api/reports/quiz-summary?startDate=2026-08-13&endDate=2026-08-20&groupId=all&mentorId=all
```

The date range must be inclusive.

------------------------------------------------------------------------

## 7.1 Summary Response

Recommended shape:

``` ts
{
  filters: {
    startDate: string;
    endDate: string;
    groups: Group[];
    mentors: Mentor[];
  };

  overview: {
    totalQuizzes: number;
    totalParticipants: number;
    averageQuizScorePct: number;
    averageParticipationPct: number;

    highestIndividualScorePct: number;
    highestIndividualName: string | null;
    highestIndividualGroup: string | null;

    highestGroupScore: number;
    highestGroupName: string | null;
  };

  quizzes: [
    {
      id: string;
      name: string;
      date: string;

      eligible: number;
      attended: number;
      notAttended: number;

      participationPct: number;
      highestScorePct: number;
      averageScorePct: number;

      topIndividual: {
        name: string;
        group: string;
        scorePct: number;
      } | null;

      topGroup: {
        name: string;
        score: number;
        averageScorePct: number;
      } | null;
    }
  ];
}
```

Use the repository's actual TypeScript conventions and types if
different.

------------------------------------------------------------------------

# 8. API --- Detailed Quiz Report

Create:

``` http
GET /api/reports/quiz/:quizId
```

Optional query parameters:

``` text
groupId=<id|all>
mentorId=<id|all>
search=<student search>
page=<number>
pageSize=<number>
sortBy=<field>
sortOrder=asc|desc
```

------------------------------------------------------------------------

## 8.1 Detailed Response

Recommended structure:

``` ts
{
  quiz: {
    id: string;
    name: string;
    date: string;
    totalQuestions: number;
    passingScorePct: number;
  };

  overview: {
    totalEligibleStudents: number;
    attended: number;
    notAttended: number;
    participationPct: number;

    averageScorePct: number;
    highestScorePct: number;
    lowestScorePct: number;

    averageTimeMinutes: number;
  };

  students: [
    {
      studentId: string;
      studentName: string;
      groupName: string;

      quizName: string;
      date: string;

      correctAnswers: number;
      wrongAnswers: number;
      unanswered: number;

      score: number;
      maxScore: number;
      scorePct: number;

      startTime: string | null;
      submittedTime: string | null;
      timeTakenMinutes: number | null;

      status: string;
    }
  ];

  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };

  scoreDistribution: [
    {
      range: string;
      students: number;
      percentage: number;
    }
  ];

  groups: [
    {
      rank: number;
      groupId: string;
      groupName: string;
      participants: number;
      averageScorePct: number;
      totalScore: number;
    }
  ];

  topPerformers: StudentPerformance[];

  bottomPerformers: StudentPerformance[];
}
```

------------------------------------------------------------------------

# 9. Critical Business Rules

These rules must be implemented consistently.

## 9.1 Attended

Use the project's authoritative quiz-attempt logic.

Recommended definition:

``` text
Attended =
authoritative attempt exists
AND attempt is not still in progress
```

Do not treat simply opening a quiz as attendance.

Before implementing, inspect the actual attempt status values and
authoritative-attempt behavior in the repository.

------------------------------------------------------------------------

## 9.2 Eligible Students

Eligible students must be determined using the same student/group
eligibility rules used by the existing platform.

Do not simply use the total number of students in the database.

For a group-filtered report:

``` text
Eligible = students belonging to the selected group
```

For a mentor-filtered report:

``` text
Mentor
  ↓
Mentor's group
  ↓
Students in that group
```

If the existing project has a different mentor/group relationship,
follow the actual schema.

------------------------------------------------------------------------

## 9.3 Participation %

``` text
Participation % =
Attended / Eligible × 100
```

Example:

``` text
Eligible = 80
Attended = 76

Participation = 95%
```

Round for display according to the project's existing percentage
formatting convention.

------------------------------------------------------------------------

# 10. Score Calculation

For each attempt:

``` text
Score % =
score / maxScore × 100
```

Use the actual stored score/maxScore fields where authoritative.

Do not recalculate the final score from raw responses unless the
platform's scoring architecture requires it.

------------------------------------------------------------------------

# 11. Correct / Wrong / Unanswered

The detailed student report must separately calculate:

``` text
Correct
Wrong
Unanswered
```

For a quiz with 40 questions:

``` text
Correct = 30
Wrong = 5
Unanswered = 5

30 + 5 + 5 = 40
```

Recommended logic:

``` text
Correct =
responses where isCorrect = true

Answered =
questions/responses actually answered

Wrong =
Answered - Correct

Unanswered =
Total Questions - Answered
```

Do not use:

``` text
Wrong = maxScore - correct
```

because this cannot correctly represent unanswered questions.

If the project uses marks rather than one point per question, use the
response/question structure to determine correctness and answered state
while preserving the actual score calculation.

------------------------------------------------------------------------

# 12. Reattempt / Authoritative Attempt Rule

The report must follow the platform's existing authoritative-attempt
behavior.

If a student has multiple attempts:

-   Do not count the student multiple times.
-   Use the attempt marked authoritative by the existing application
    logic.
-   Do not invent a new retry-selection rule.

This rule must be consistent across:

-   Attended
-   Score
-   Correct/wrong/unanswered
-   Student performance
-   Top performers
-   Bottom performers
-   Group performance

------------------------------------------------------------------------

# 13. Average Score

For a single quiz:

``` text
Average Score =
average of student score percentages
```

Example:

``` text
Student A = 90%
Student B = 80%
Student C = 70%

Average = 80%
```

Exclude students who did not attend from the average score.

Do not include zero-score absent students as score attempts.

------------------------------------------------------------------------

# 14. Average Time Taken

Calculate from:

``` text
submittedAt - startedAt
```

Use the platform's authoritative timestamps.

Exclude records where valid start/submission timestamps do not exist.

Display in minutes:

``` text
36 min
```

------------------------------------------------------------------------

# 15. Highest / Lowest Score

For a quiz:

``` text
Highest Score = maximum submitted/authoritative attempt score %
Lowest Score = minimum submitted/authoritative attempt score %
```

Absent students are excluded.

------------------------------------------------------------------------

# 16. Top Individual

Top individual is the highest-scoring student within the selected
filters.

Sort:

``` text
scorePct DESC
```

For ties, follow the project's existing leaderboard tie-breaking
behavior.

------------------------------------------------------------------------

# 17. Bottom Performers

Bottom performers are the lowest-scoring students who actually attended.

Sort:

``` text
scorePct ASC
```

Return/display the bottom 5.

Absent students must not appear as bottom performers.

------------------------------------------------------------------------

# 18. Group Performance

Group performance must be calculated for the selected quiz only.

Do not reuse an overall induction leaderboard that includes other
activities or quizzes.

For every group:

``` text
Participants =
students who attended the selected quiz

Average Score =
average score percentage of attending students

Total Score =
sum of the actual quiz scores
```

Sort by the project's defined ranking rule. Default:

``` text
Average Score DESC
```

If the screenshot/product definition explicitly treats total score as
the ranking value, use total score consistently.

The implementation agent must verify the intended ranking rule from
existing product logic before finalizing.

------------------------------------------------------------------------

# 19. Score Distribution

Use these ranges:

``` text
90 - 100
80 - 89
70 - 79
60 - 69
Below 60
```

Each student must belong to exactly one range.

Example:

``` text
90–100 → 8
80–89  → 18
70–79  → 25
60–69  → 15
Below 60 → 6
```

The backend should return counts.

Frontend may calculate display percentages:

``` text
percentage =
rangeStudents / totalAttended × 100
```

------------------------------------------------------------------------

# 20. Date Handling

Use the project's existing IST date utilities.

Do not use browser-local timezone behavior for report boundaries.

The date filter is inclusive:

``` text
startDate <= quiz date <= endDate
```

For example:

``` text
13 Aug 2026 - 20 Aug 2026
```

must include both 13 Aug and 20 Aug.

------------------------------------------------------------------------

# 21. Frontend Routes

Add:

``` text
/admin/reports/quiz
/admin/reports/quiz/:quizId
```

Do not break the existing Reports route.

------------------------------------------------------------------------

# 22. Recommended Frontend Structure

Use a dedicated feature folder:

``` text
admin/src/
│
├── pages/admin/
│   ├── quiz-report.tsx
│   └── quiz-report-detail.tsx
│
├── components/
│   └── quiz-report/
│       ├── quiz-report-filters.tsx
│       ├── quiz-report-kpis.tsx
│       ├── quiz-summary-table.tsx
│       ├── quiz-overview.tsx
│       ├── student-performance-table.tsx
│       ├── score-distribution.tsx
│       ├── group-performance.tsx
│       └── performer-list.tsx
│
└── lib/
    └── quiz-report.ts
```

If the existing project has a different organization pattern, follow it
instead of forcing this exact structure.

------------------------------------------------------------------------

# 23. Summary Page UI

## Header

``` text
Reports > Quiz Report
```

Controls:

``` text
[ Date Range ]
[ All Groups ▼ ]
[ All Mentors ▼ ]
[ Export Report ]
```

------------------------------------------------------------------------

## KPI Cards

Create eight cards:

``` text
Total Quizzes
Total Participants
Average Quiz Score
Average Participation %
Highest Individual Score
Highest Group Score
Top Individual
Top Group
```

Definitions must match the backend business rules in this specification.

------------------------------------------------------------------------

# 24. Total Participants Definition

Use:

``` text
Unique students who attended at least one quiz
```

within the selected date range and filters.

Do not count each quiz attempt separately.

Example:

``` text
Student A attended Day 1
Student A attended Day 2
Student A attended Day 3

Total Participants = 1
```

------------------------------------------------------------------------

# 25. Quiz Summary Table

Columns:

``` text
Quiz Name
Date
Attended
Not Attended
Participation %
Highest Score
Avg Score
Top Individual
Top Group
```

Quiz Name must be clickable.

On click:

``` text
navigate(`/admin/reports/quiz/${quiz.id}`)
```

------------------------------------------------------------------------

# 26. Detailed Report UI

Header:

``` text
← Back to Quiz Summary

Detailed Quiz Report: Day 1 Quiz

[ Export Detailed Report ]
```

------------------------------------------------------------------------

# 27. Quiz Overview Cards

Display:

``` text
Total Eligible Students
Attended
Not Attended
Participation %
Average Score
Highest Score
Lowest Score
Average Time Taken
Total Questions
Passing Score
```

If the existing design system supports only a fixed number of cards per
row, use a responsive grid.

------------------------------------------------------------------------

# 28. Student Performance Table

Required columns:

``` text
Sl. No.
Student Name
Group Name
Quiz Name
Date
Correct Answer
Wrong Answer
Unanswered
Score
Start Time
Submitted Time
Time Taken
```

Add:

``` text
Search student...
```

Search should preferably support:

-   Student name
-   Email if available
-   Group name

Use server-side pagination if the dataset can become large.

Default page size:

``` text
10
```

Reuse existing pagination components.

------------------------------------------------------------------------

# 29. Table Sorting

At minimum, support sorting for:

-   Student name
-   Score
-   Correct answers
-   Wrong answers
-   Unanswered
-   Time taken

If the existing table framework already supports column sorting, use
that implementation.

------------------------------------------------------------------------

# 30. Top & Bottom Performers UI

Top:

``` text
Top Performers

1. Student Name — 96%
2. Student Name — 90%
3. Student Name — 85%
4. Student Name — 83%
5. Student Name — 78%
```

Bottom:

``` text
Lowest Performers

1. Student Name — 36%
2. Student Name — 38%
3. Student Name — 40%
4. Student Name — 42%
5. Student Name — 44%
```

Use actual data, not hardcoded sample names.

------------------------------------------------------------------------

# 31. Export Requirements

Reuse the existing export infrastructure.

Recommended API:

``` text
/api/reports/export
```

Support:

``` text
type=quiz-summary
type=quiz-detail
```

Example:

``` text
/api/reports/export?type=quiz-detail&quizId=<id>&format=xlsx
```

------------------------------------------------------------------------

## Summary Export Columns

``` text
Quiz
Date
Eligible
Attended
Not Attended
Participation %
Highest Score
Average Score
Top Individual
Top Group
```

------------------------------------------------------------------------

## Detailed Export Columns

``` text
Student Name
Email
Group
Quiz
Date
Correct
Wrong
Unanswered
Score
Max Score
Score %
Start Time
Submitted Time
Time Taken
Status
```

Exported values must match the report displayed on screen.

------------------------------------------------------------------------

# 32. Loading States

Use the project's existing skeleton/loading components.

Summary:

-   KPI skeletons
-   Table skeleton

Detail:

-   Overview card skeletons
-   Student table skeleton
-   Chart skeleton
-   Group table skeleton
-   Performer skeleton

Do not show blank white areas while loading.

------------------------------------------------------------------------

# 33. Empty States

Handle:

### No quizzes

``` text
No quizzes found for the selected date range.
```

### No students

``` text
No students found for this quiz.
```

### No matching search

``` text
No students match your search.
```

### No group performance

``` text
No group performance data available.
```

### Quiz not found

``` text
Quiz not found.
```

------------------------------------------------------------------------

# 34. Error Handling

For API failures:

``` text
Unable to load quiz report.
[Retry]
```

Do not expose raw server errors to users.

Log detailed errors using the project's existing logging pattern.

------------------------------------------------------------------------

# 35. Responsive Behavior

Desktop is the primary target because the reference design is
desktop-oriented.

Still ensure:

-   KPI cards wrap cleanly
-   Filters remain usable
-   Tables can horizontally scroll
-   Charts remain readable
-   Export button remains accessible
-   No content overlaps

Do not redesign the desktop layout unnecessarily.

------------------------------------------------------------------------

# 36. Performance Requirements

Avoid N+1 queries.

Bad:

``` text
For every quiz:
    query students
    query attempts
    query responses
```

Prefer:

-   Batched queries
-   Prisma aggregations
-   Grouped queries
-   Existing helper functions
-   Single well-designed reporting queries where practical

The detailed student table must be paginated.

The backend should not return thousands of student rows when only 10 are
displayed.

------------------------------------------------------------------------

# 37. Caching / Freshness

Quiz reports should reflect recent submissions.

Do not introduce long-lived caching unless the project already has an
established cache strategy.

If existing React Query/API caching is used, ensure the report
invalidates or refetches appropriately after quiz submission/evaluation
updates.

------------------------------------------------------------------------

# 38. Security

Respect existing admin authorization.

The report must not expose:

-   Students outside the authorized admin's scope
-   Unauthorized group data
-   Unauthorized mentor data

Reuse the project's existing authorization middleware.

Do not add a separate authentication mechanism.

------------------------------------------------------------------------

# 39. Testing Requirements

## Summary tests

Test:

-   [ ] No quizzes
-   [ ] One quiz
-   [ ] Multiple quizzes
-   [ ] Date range
-   [ ] Start-date boundary
-   [ ] End-date boundary
-   [ ] Group filter
-   [ ] Mentor filter
-   [ ] Combined group + mentor filter
-   [ ] Unique participant count
-   [ ] Highest individual
-   [ ] Highest group
-   [ ] Average score
-   [ ] Average participation

## Detail tests

Test:

-   [ ] Quiz not found
-   [ ] Zero participants
-   [ ] All students attended
-   [ ] No students attended
-   [ ] Correct/wrong/unanswered
-   [ ] Perfect score
-   [ ] Zero score
-   [ ] Unanswered questions
-   [ ] Multiple attempts
-   [ ] Authoritative attempt
-   [ ] Average time
-   [ ] Top performers
-   [ ] Bottom performers
-   [ ] Score distribution
-   [ ] Group performance
-   [ ] Search
-   [ ] Pagination
-   [ ] Sorting
-   [ ] Export

## UI tests

Test:

-   [ ] Loading state
-   [ ] Empty state
-   [ ] Error state
-   [ ] Responsive layout
-   [ ] Navigation to detail
-   [ ] Back navigation
-   [ ] Filter persistence/behavior
-   [ ] Export button

------------------------------------------------------------------------

# 40. Data Integrity Checks

Before considering the implementation complete, verify:

``` text
Correct + Wrong + Unanswered = Total Questions
```

for every student.

Verify:

``` text
Attended + Not Attended = Eligible
```

for every quiz.

Verify:

``` text
Score % <= 100
```

unless the existing scoring system explicitly allows otherwise.

Verify:

``` text
Top Individual score >= every other participant score
```

Verify:

``` text
Bottom Performer score <= every other participant score
```

Verify:

``` text
Score Distribution total =
Attended students
```

These checks should be part of QA and can also be useful as
development-time assertions.

------------------------------------------------------------------------

# 41. Existing Logic That Must Not Be Accidentally Reused

Be careful with any existing function that calculates overall induction
performance.

A general group leaderboard may include:

-   Multiple quizzes
-   Activities
-   Other assessment points
-   Bonus points
-   Attendance points

The new detailed Quiz Report must calculate:

``` text
THIS QUIZ ONLY
```

Similarly, do not reuse a generic student performance calculation if it
does not distinguish:

``` text
Correct
Wrong
Unanswered
```

------------------------------------------------------------------------

# 42. Suggested Implementation Sequence

## Phase 1 --- Repository Discovery

-   [ ] Inspect existing Reports page
-   [ ] Inspect Reports routes
-   [ ] Inspect quiz schema
-   [ ] Inspect QuizAttempt schema
-   [ ] Inspect StudentResponse schema
-   [ ] Inspect student/group/mentor relationships
-   [ ] Inspect existing leaderboard functions
-   [ ] Inspect existing export logic
-   [ ] Inspect date/IST utilities
-   [ ] Inspect existing UI components

Do this before changing code.

------------------------------------------------------------------------

## Phase 2 --- Backend

-   [ ] Create quiz report service
-   [ ] Implement date filtering
-   [ ] Implement group filtering
-   [ ] Implement mentor filtering
-   [ ] Implement eligibility
-   [ ] Implement authoritative attendance
-   [ ] Implement participation
-   [ ] Implement score aggregation
-   [ ] Implement correct/wrong/unanswered
-   [ ] Implement summary endpoint
-   [ ] Implement detail endpoint
-   [ ] Implement score distribution
-   [ ] Implement group performance
-   [ ] Implement top/bottom performers
-   [ ] Implement pagination/search
-   [ ] Implement export

------------------------------------------------------------------------

## Phase 3 --- Summary Frontend

-   [ ] Add route
-   [ ] Build filters
-   [ ] Build KPI cards
-   [ ] Build Quiz Summary table
-   [ ] Add quiz navigation
-   [ ] Add export
-   [ ] Add loading state
-   [ ] Add empty state
-   [ ] Add error state

------------------------------------------------------------------------

## Phase 4 --- Detail Frontend

-   [ ] Add route
-   [ ] Build header
-   [ ] Build overview cards
-   [ ] Build student performance table
-   [ ] Add search
-   [ ] Add pagination
-   [ ] Add sorting
-   [ ] Build score distribution
-   [ ] Build group performance
-   [ ] Build top performers
-   [ ] Build bottom performers
-   [ ] Add export
-   [ ] Add loading/error/empty states

------------------------------------------------------------------------

## Phase 5 --- QA

-   [ ] Run backend tests
-   [ ] Run frontend tests
-   [ ] Test real database data
-   [ ] Verify calculations manually
-   [ ] Compare UI against reference screenshots
-   [ ] Verify responsive behavior
-   [ ] Verify export
-   [ ] Verify no regression to existing Reports pages

------------------------------------------------------------------------

# 43. Acceptance Criteria

The feature is complete only when all of the following are true:

1.  A user can open `Reports > Quiz Report`.
2.  The date range controls which quizzes appear.
3.  Group filtering works.
4.  Mentor filtering works.
5.  KPI cards show correct calculated values.
6.  Quiz Summary shows all required columns.
7.  Clicking a quiz opens the detailed report.
8.  Detailed report shows quiz overview metrics.
9.  Student Performance shows correct/wrong/unanswered separately.
10. Search works.
11. Pagination works.
12. Score distribution is correct.
13. Group performance is calculated for the selected quiz only.
14. Top 5 performers are correct.
15. Bottom 5 performers are correct.
16. Summary export works.
17. Detailed export works.
18. Loading, empty and error states work.
19. Existing Reports functionality continues to work.
20. No N+1 query pattern is introduced.
21. All date calculations use the project's IST handling.
22. Multiple attempts do not inflate participant counts.
23. Only authoritative attempts are used according to existing platform
    logic.
24. All displayed calculations can be reconciled against the underlying
    database.

------------------------------------------------------------------------

# 44. Definition of Done

The agent/developer must not mark this task complete merely because the
UI visually resembles the screenshot.

The task is complete only after:

``` text
Database
   ↓
Correct aggregation
   ↓
API
   ↓
Frontend
   ↓
Filters
   ↓
Export
   ↓
QA
```

are all verified.

The implementation should prioritize **data correctness over visual
similarity**.

The reference screenshot defines the desired UX/layout, while the
existing project/database defines the actual implementation architecture
and source of truth.

------------------------------------------------------------------------

# 45. Final Developer Instruction

Before coding:

1.  Inspect the uploaded repository.
2.  Identify the exact existing models, routes, components and
    utilities.
3.  Do not assume field names from this specification if the repository
    differs.
4.  Reuse existing architecture wherever possible.
5.  Implement backend calculations first.
6.  Validate API responses against real database records.
7.  Then implement the UI.
8.  Match the reference screenshots closely without breaking the
    existing design system.
9.  Test all business rules listed above.
10. Do not introduce unnecessary dependencies or database migrations.

If an existing implementation conflicts with this specification,
preserve existing platform conventions unless doing so would violate one
of the explicit Quiz Report business rules above. Document any such
deviation in the final implementation summary.
