# PGDM Induction Platform — External Activities & Marks
## Cursor Composer Implementation Requirement

**Target:** Existing `PGDM-INDUCTION` project  
**Priority:** Critical  
**Scope:** Add externally conducted individual/group activities, marks, imports, leaderboard integration and reporting.

---

## 1. CRITICAL IMPLEMENTATION RULES

This is an **extension of the existing platform**, not a greenfield feature.

Existing applications:
- `student/` — Student Vite + React app
- `admin/` — Admin Vite + React app
- `api/` — Express + Prisma + PostgreSQL backend

Before changing anything, inspect the actual repository.

### Mandatory
1. Reuse existing layouts, components, forms, tables, dialogs, notifications, validation, auth, API patterns, report/export utilities and leaderboard services wherever possible.
2. Modify/extend existing files rather than creating duplicate implementations.
3. Do not redesign unrelated functionality.
4. Do not alter existing quiz, attendance, authentication, group-selection or re-attempt behaviour except where explicitly required here.
5. Do not create a second leaderboard/scoring subsystem.
6. All sensitive rules/calculations must be enforced server-side.
7. Student/Admin/API remain independent applications.
8. LevelUP/BrainPulses/reference code, if present, is read-only reference only; do not share runtime code/dependencies.
9. Preserve the existing ASM design system and responsive behaviour.
10. Follow the project's actual naming/folder conventions after inspection.

---

# 2. BUSINESS REQUIREMENT

Induction activities are conducted physically outside the application. Activity hosts/invigilators award marks manually.

Examples:

| Activity | Type | Maximum |
|---|---|---:|
| Activity 1 | Individual | 50 |
| Activity 2 | Individual | 100 |
| GroupAct1 | Group | 20 |
| GroupAct2 | Group | 50 |

Hosts have discretion over awarded marks. For example, an activity out of 50 may result in:

```text
Student A = 10
Student B = 8
Student C = 15
Student D = 43
```

There is **no automatic rank-based marking or normalization**.

The platform must:
- store awarded marks;
- maintain leaderboard totals;
- maintain reports;
- support corrections;
- support Excel/CSV bulk import;
- avoid manual entry for every student/group.

---

# 3. CONCEPT: ACTIVITIES

Add a new Admin module called:

> **Activities**

Admin navigation should become approximately:

```text
Dashboard
Students
Groups
Attendance
Quizzes
Activities
Leaderboards
Reports
Settings
```

Two activity types:

```text
INDIVIDUAL
GROUP
```

### Individual Activity
Marks belong to one student and contribute to the individual total.

### Group Activity
Marks belong to one group and contribute to the group total.

---

# 4. IMPORTANT SCORING RULE

Do **not** distribute Group Activity marks to every group member's individual score.

Correct:

```text
Individual Total =
Quiz Individual Points + Individual Activity Points
```

```text
Group Total =
Quiz Group Points + Group Activity Points
```

Example:

```text
Phoenix Group Activity = 17/20
```

means:

```text
Phoenix group total += 17
```

It does NOT mean:

```text
Rahul +17
Priya +17
Amit +17
...
```

Do not introduce group-to-individual allocation unless explicitly requested in a future requirement.

---

# 5. ACTIVITY FIELDS

Create/extend an Activity domain entity with:

- `id`
- `name`
- `description` optional
- `type` — INDIVIDUAL/GROUP
- `maxMarks`
- `activityDate`
- `status`
- `countsForLeaderboard`
- `visibleToStudents`
- timestamps

Suggested status:

```text
DRAFT
ACTIVE
COMPLETED
```

Default:

```text
countsForLeaderboard = true
visibleToStudents = true
```

Do not invent unnecessary uniqueness constraints.

---

# 6. CREATE ACTIVITY — ADMIN

Reuse the existing Admin form system.

Required fields:

```text
Activity Name
Description
Activity Type
Maximum Marks
Activity Date
Include in Leaderboard
Visible to Students
```

Validation:
- name required;
- valid type;
- max marks > 0;
- marks must be numeric;
- backend must enforce all validation.

---

# 7. ADMIN ACTIVITIES PAGE

Create an Activities page consistent with the existing Admin design.

Required:
- page title/subtitle;
- Create Activity;
- search;
- filters;
- activity list/table;
- type;
- maximum marks;
- date;
- scored count;
- status;
- leaderboard inclusion;
- actions.

Desktop can use a table.

Mobile must use cards/stacked layouts instead of an unreadable compressed table.

Suggested columns:

```text
Activity | Type | Max Marks | Date | Scores | Status | Actions
```

Actions may include:

```text
View
Enter/Edit Marks
Import
Export
Edit
```

Reuse existing UI components.

---

# 8. ACTIVITY DETAIL

Example:

```text
Activity 1
Individual Activity
Maximum: 50 marks
Date: 14 Aug 2026

[ Edit ] [ Import Marks ] [ Export ]

78 / 80 Students Scored

Student             Marks       Status
Rahul Sharma         14 / 50    Scored
Priya Patel           8 / 50    Scored
Amit Verma            15 / 50    Scored
Sneha Iyer             —        Not scored
```

For Group Activity, list groups instead of students.

Provide:
- search;
- score status;
- manual edit;
- delete/reset score;
- import;
- export.

---

# 9. SCORE DATA MODEL

Inspect the existing Prisma schema first.

If no equivalent generic score model exists, use:

### IndividualActivityScore

```text
id
activityId
studentId
marks
remarks
createdAt
updatedAt
```

Unique:

```text
(activityId, studentId)
```

### GroupActivityScore

```text
id
activityId
groupId
marks
remarks
createdAt
updatedAt
```

Unique:

```text
(activityId, groupId)
```

Use the project's existing naming, IDs, indexes and soft-delete conventions.

If an equivalent existing domain model can safely support this feature, extend it instead of creating redundant tables.

---

# 10. SCORE VALIDATION

For every score:

```text
0 <= marks <= activity.maxMarks
```

Reject:
- negative marks;
- marks greater than maximum;
- invalid student;
- invalid group;
- individual score against Group Activity;
- group score against Individual Activity.

Enforce this in the backend.

---

# 11. MANUAL SCORE ENTRY

Bulk import is primary, but Admin must be able to correct individual records.

Example:

```text
Rahul Sharma
Current: 10 / 50

New Marks
[ 14 ]

Remarks
[ Updated after host review ]

[ Cancel ] [ Save ]
```

Saving replaces the authoritative score.

It must NOT add a second score.

---

# 12. SCORE DELETE/RESET

Allow Admin to remove an incorrectly entered score.

After removal:

```text
Student → Not Scored
```

and the score no longer contributes to totals.

Do not delete the Activity merely to remove a score.

If the existing application has a soft-delete pattern, use it.

---

# 13. EXCEL/CSV IMPORT — PRIMARY WORKFLOW

Support:

- `.xlsx`
- `.csv`

Use existing project import/parser utilities where available.

Do not create a second spreadsheet infrastructure unnecessarily.

Required workflow:

```text
Select Activity
      ↓
Download Template (optional)
      ↓
Upload XLSX/CSV
      ↓
Parse
      ↓
Validate
      ↓
Preview
      ↓
Admin Confirm
      ↓
Transactional Upsert
      ↓
Score Aggregation / Leaderboard Update
      ↓
Import Result
```

Never directly insert an uploaded file without validation/preview.

---

# 14. IMPORT IDENTIFIERS

## Individual

Authoritative identifier:

> **Student Email**

Do not use student name as the primary identifier because names are not guaranteed unique.

Template:

```text
Student Email | Marks | Remarks
```

Optional convenience columns:

```text
Student Email | Student Name | Group Code | Marks | Remarks
```

Only email is authoritative.

## Group

Authoritative identifier:

> **Group Code**

Template:

```text
Group Code | Marks | Remarks
```

Do not rely only on display name.

---

# 15. DOWNLOADABLE TEMPLATES

Provide:

```text
[ Download Excel Template ]
[ Download CSV Template ]
```

Templates should be generated using actual existing students/groups where practical, or provide a blank structured template if that matches existing project conventions.

Do not make Admin manually discover identifiers.

---

# 16. IMPORT VALIDATION

## Individual
Validate:
1. required columns;
2. email exists;
3. email maps to one student;
4. student is eligible;
5. marks numeric;
6. marks >= 0;
7. marks <= maxMarks;
8. duplicate student rows in same file;
9. malformed/blank rows.

## Group
Validate:
1. required columns;
2. group code exists;
3. valid/active group according to existing rules;
4. marks numeric;
5. marks >= 0;
6. marks <= maxMarks;
7. duplicate group rows;
8. malformed/blank rows.

---

# 17. IMPORT PREVIEW

No database modification before confirmation.

Example:

```text
IMPORT PREVIEW

Activity:
Activity 1 — Individual — 50 Marks

76 Valid
2 Errors

Student             Marks    Status
Rahul Sharma          10     ✓ Valid
Priya Patel            8     ✓ Valid
Amit Verma            15     ✓ Valid
Unknown Email         12     ✕ Student not found
Neha Gupta            55     ✕ Exceeds maximum 50

[ Cancel ] [ Import Valid Records ]
```

Errors must be explicit.

Never silently discard invalid records.

If the existing UI supports downloading validation errors, use it.

---

# 18. DUPLICATES INSIDE ONE FILE

If:

```text
rahul@example.com | 10
rahul@example.com | 15
```

do not choose one automatically.

Mark it as an error:

```text
Duplicate student in uploaded file
```

Admin corrects and re-uploads.

Same for duplicate Group Code.

---

# 19. RE-IMPORT = UPSERT

This is mandatory.

Initial:

```text
Rahul = 10
```

Second import:

```text
Rahul = 14
```

Final:

```text
Rahul = 14
```

NOT:

```text
24
```

The unique constraints ensure one authoritative score per activity/entity.

Import result should report:

```text
New records: 73
Updated records: 3
Errors: 0
```

---

# 20. TRANSACTIONAL IMPORT

Commit must be transactional.

Conceptually:

```text
BEGIN
validate confirmed records
bulk/upsert scores
update/recalculate affected score aggregation
COMMIT
```

On fatal failure:

```text
ROLLBACK
```

Never leave an import silently half-completed.

---

# 21. ACTIVITY-LEVEL LEADERBOARD TOGGLE

Each Activity has:

```text
Include in Overall Leaderboard
[ ON/OFF ]
```

If OFF:
- score remains stored;
- score appears in Admin reports;
- student visibility still follows `visibleToStudents`;
- score does not affect overall leaderboard.

Default ON.

---

# 22. STUDENT VISIBILITY

Each Activity has:

```text
Show Activity Score to Students
[ ON/OFF ]
```

If OFF:
- Admin sees score;
- Reports see score;
- leaderboard can still use it if enabled;
- Student APIs must not return the raw activity score.

Do not merely hide it in React. Enforce at backend/API level.

---

# 23. LEADERBOARD INTEGRATION

Do NOT build another leaderboard.

Extend the existing leaderboard aggregation.

### Individual

```text
Existing Quiz Individual Score
+
Individual Activity Scores
=
Individual Total
```

### Group

```text
Existing Quiz Group Score
+
Group Activity Scores
=
Group Total
```

Only Activities with `countsForLeaderboard = true` contribute.

Use the existing ranking/tie behaviour.

Do not change existing quiz scoring.

---

# 24. SCORE BREAKDOWN

Extend existing leaderboard/dashboard information where appropriate.

Student:

```text
YOUR SCORE

126 POINTS

Quiz Score       82
Activity Score   44

Overall Rank     #12
```

Admin:

```text
Rahul Sharma

Quiz Points       82
Activity Points   44
Total            126
Rank              #12
```

Do not expose hidden activity components to Students.

---

# 25. LEADERBOARD RECALCULATION

Activity score changes include:
- import;
- manual update;
- score deletion;
- leaderboard inclusion toggle.

Affected leaderboard totals must update.

Use the project's existing backend leaderboard architecture.

Do not recalculate the entire system on every React render.

For ~80 students, correctness and transactional integrity are more important than premature optimization.

---

# 26. RANKING

Use the existing ranking system.

If equal totals:

```text
#1 Rahul 126
#1 Priya 126
#3 Amit 121
```

Do not introduce a new tie-breaker.

Activity-level ranking, if shown, is informational only and does not replace overall rank.

---

# 27. REPORTING

Integrate into the existing Reports module.

Required reports:

## Activity Marks Report

```text
Activity
Type
Date
Maximum Marks
Student/Group
Identifier
Marks
Percentage
```

## Student Performance

```text
Student
Group
Quiz Points
Individual Activity Points
Total
Rank
```

## Group Performance

```text
Group
Quiz Points
Group Activity Points
Total
Rank
```

## Activity Performance

For individual:

```text
Rank
Student
Group
Marks
Percentage
```

For group:

```text
Rank
Group
Member Count
Marks
Percentage
```

Do not create a separate reporting application.

---

# 28. EXPORT

Support:

- XLSX
- CSV

Reuse existing Excel/CSV utilities.

Exports should include logical activity information and not leak internal/security fields.

---

# 29. STUDENT UI

Do not add Admin-level Activity management to Student.

Extend existing performance/dashboard areas only where useful.

Possible:

```text
Your Performance

Quiz Points        82
Activity Points    44
Total             126
Rank               #12

Activity Performance

Activity 1       14 / 50
Activity 2       78 / 100
```

Only show individual activity scores if the Activity allows student visibility.

---

# 30. API

Follow the existing API module/route conventions.

Conceptual endpoints:

```text
GET    /activities
POST   /activities
GET    /activities/:id
PUT    /activities/:id

GET    /activities/:id/scores
PUT    /activities/:id/scores/:entityId
DELETE /activities/:id/scores/:entityId

POST   /activities/:id/import/validate
POST   /activities/:id/import/commit

GET    /activities/:id/export
```

Adapt names to the existing project's routing conventions.

Validation endpoint must not modify the DB.

Commit endpoint performs the transaction.

---

# 31. SECURITY

For imports:
- validate file type;
- apply reasonable size limit;
- safely parse;
- reject malformed files;
- do not execute spreadsheet content;
- sanitize values shown in UI;
- never construct raw SQL from uploaded values.

For Student APIs:
- enforce `visibleToStudents` server-side.

For scoring:
- never trust frontend marks;
- never trust frontend totals;
- never trust frontend leaderboard values.

---

# 32. ACTIVITY TYPE IMMUTABILITY

Once an Activity has scores, do not casually allow:

```text
INDIVIDUAL → GROUP
GROUP → INDIVIDUAL
```

Preferred:
- Type editable only while no scores exist.
- Once scores exist, disable type change or require scores to be cleared first.

This prevents corruption.

---

# 33. MAXIMUM MARKS CHANGE

Example:

```text
Current max = 100
Rahul = 78
```

Attempt:

```text
max = 50
```

Must be rejected because 78 becomes invalid.

Increasing max is allowed if existing scores remain valid.

Do not silently scale/truncate marks.

---

# 34. ACTIVITY DELETION

If no scores exist:
- deletion can follow existing project conventions.

If scores exist:
- prefer archive/deactivate rather than hard-delete.

Historical scores must remain available for reports.

Use existing soft-delete/archive conventions if present.

---

# 35. DO NOT IMPLEMENT

Unless already required elsewhere, do not add:
- Activity Host accounts;
- Invigilator roles;
- host login;
- student activity submission forms;
- automated activity evaluation;
- attendance points;
- badges;
- certificates;
- rewards/currencies;
- AI evaluation;
- normalized scoring;
- weighted scoring;
- rank-based scoring;
- complex audit logs.

This requirement is specifically for recording externally awarded marks.

---

# 36. TESTING

Follow existing testing conventions.

Minimum coverage:

### Activity
- create Individual;
- create Group;
- invalid max;
- invalid type.

### Scores
- valid;
- zero;
- maximum;
- above maximum rejected;
- negative rejected;
- invalid student/group;
- duplicate prevented;
- update replaces score;
- delete removes contribution.

### Import
- valid CSV;
- valid XLSX;
- missing column;
- unknown email;
- unknown group;
- invalid marks;
- duplicate rows;
- re-import updates;
- transaction rollback.

### Leaderboard
- individual activity contributes;
- group activity contributes;
- group activity does not inflate individual totals;
- excluded activity does not contribute;
- update changes total;
- delete removes contribution;
- existing tie ranking unchanged.

### Visibility
- visible score returned;
- hidden score not returned.

---

# 37. ACCEPTANCE EXAMPLES

## Individual

Given:

```text
Activity 1
Individual
Maximum 50

Rahul = 10
Priya = 8
Amit = 15
```

Expected:

```text
Rahul Activity Points = 10
Priya Activity Points = 8
Amit Activity Points  = 15
```

If Rahul's quiz points = 82:

```text
Overall = 92
```

assuming leaderboard inclusion is ON.

## Group

Given:

```text
GroupAct1
Group
Maximum 20

Phoenix = 17
Titans = 14
```

If Phoenix quiz group points = 215:

```text
Phoenix Group Total = 232
```

Do not add 17 to every Phoenix member.

## Re-import

```text
Initial: Rahul = 10
Import:  Rahul = 14
Result:  Rahul = 14
```

## Excluded

```text
marks = 20
countsForLeaderboard = false
```

Score remains in reports but does not affect ranking.

---

# 38. IMPLEMENTATION ORDER

### Phase 1 — Repository inspection
Inspect:
- Prisma schema;
- leaderboard calculation;
- report/export services;
- Admin navigation/layout;
- table/form/dialog components;
- auth/role middleware;
- validation/error patterns;
- existing performance/dashboard components.

Create an internal change map:

```text
Existing file/module
→ Why it changes
→ What is extended
→ What genuinely new file is required
```

### Phase 2 — Database
- Add/extend Activity model.
- Add/extend score models.
- Add unique constraints/indexes.
- Migration.
- Generate Prisma client.

### Phase 3 — Backend
- CRUD.
- Manual scores.
- Import validation.
- Import commit.
- Export.
- Score aggregation.
- Student visibility.

### Phase 4 — Admin
- Navigation.
- Activity list.
- Create/edit.
- Detail.
- Manual scoring.
- Import wizard.
- Preview.
- Export.

### Phase 5 — Student
- Performance/activity breakdown only where required.
- Hidden-score enforcement.

### Phase 6 — Reports
- Activity;
- student;
- group;
- leaderboard/performance exports.

### Phase 7 — Tests / regression
Run existing checks and verify all existing modules.

---

# 39. NO REGRESSION

Verify all existing functionality remains operational:

- Registration
- Login
- Profile
- Chairman video
- Group selection
- Attendance
- Quiz creation
- Quiz attempt
- Quiz timer
- Auto-submit
- Re-attempt
- Existing leaderboards
- Existing reports
- Admin settings

The new Activities feature must not change quiz scoring semantics.

---

# 40. DEFINITION OF DONE

All must be true:

- [ ] Individual Activity creation works.
- [ ] Group Activity creation works.
- [ ] Maximum marks configurable.
- [ ] Leaderboard inclusion configurable.
- [ ] Student visibility configurable.
- [ ] Activity list works.
- [ ] Activity detail works.
- [ ] Manual score entry works.
- [ ] Score correction works.
- [ ] Score removal works.
- [ ] XLSX import works.
- [ ] CSV import works.
- [ ] Templates downloadable.
- [ ] Import preview works.
- [ ] Invalid rows clearly reported.
- [ ] Duplicate rows detected.
- [ ] Re-import updates existing scores.
- [ ] Import is transactional.
- [ ] Email is authoritative student identifier.
- [ ] Group Code is authoritative group identifier.
- [ ] Marks cannot exceed max.
- [ ] Negative marks rejected.
- [ ] Individual scores contribute to individual total.
- [ ] Group scores contribute to group total.
- [ ] Group scores are not multiplied into individual totals.
- [ ] Excluded activities do not affect leaderboard.
- [ ] Reports include activities.
- [ ] XLSX export works.
- [ ] CSV export works.
- [ ] Hidden scores are enforced server-side.
- [ ] Existing leaderboard tie behaviour remains unchanged.
- [ ] Existing quiz behaviour remains unchanged.
- [ ] Existing attendance remains unchanged.
- [ ] Existing re-attempt remains unchanged.
- [ ] Mobile Admin UI works.
- [ ] Desktop Admin UI works.
- [ ] No duplicate leaderboard/scoring system was created.
- [ ] No unnecessary unrelated files/features were rewritten.

---

# 41. FINAL CURSOR COMPOSER INSTRUCTION

Implement this feature **inside the existing `PGDM-INDUCTION` codebase**.

Do not create a new project.

First inspect the repository and produce a concise implementation plan based on the actual code.

**Do not assume file names or duplicate architecture from this document if the repository already has equivalent structures.**

Prefer:

```text
Existing component/service/model
        ↓
Extend it
```

over:

```text
Create parallel component/service/model
```

The implementation must work end-to-end:

```text
Activity Creation
      ↓
Activity Configuration
      ↓
Marks Entry / Excel / CSV
      ↓
Validation Preview
      ↓
Transactional Upsert
      ↓
Score Aggregation
      ↓
Individual / Group Leaderboard
      ↓
Reports / XLSX / CSV
      ↓
Student Visibility
```

After implementation:
1. run TypeScript checks;
2. run lint;
3. run existing tests;
4. validate Prisma migration/client;
5. build Student;
6. build Admin;
7. build API;
8. test all acceptance scenarios;
9. verify no regression in existing Quiz, Attendance, Group, Leaderboard and Reports functionality.

Do not claim completion if only the UI exists.

The feature is complete only when the complete backend-to-frontend flow works.
