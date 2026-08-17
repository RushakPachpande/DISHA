---
name: Medical condition field
overview: Add a required Yes/No medical-condition question on student registration. If Yes, collect a declaration in a textarea and persist it as a nullable column on `students`. Admins can view it on the student record and in the students export.
todos:
  - id: schema-migration
    content: Add Student.medicalCondition and a new Prisma migration
    status: completed
  - id: api-register-admin
    content: Validate and persist on register; expose in publicStudent, admin PATCH, and students export
    status: completed
  - id: student-register-ui
    content: Add Yes/No + conditional textarea on student registration and pass it through auth.register
    status: completed
  - id: admin-ui
    content: Show medical condition on student list, detail, and edit dialog
    status: completed
isProject: false
---

# Medical condition on registration

## Data model

Add one nullable text column on [`api/prisma/schema.prisma`](api/prisma/schema.prisma) `Student`:

```prisma
medicalCondition String? @map("medical_condition")
```

- **Yes** + declaration → store trimmed text
- **No** → store `null`
- Existing students stay `null` (not collected)

Create a **new** Prisma migration (do not edit existing ones), e.g. `add_student_medical_condition`.

## API (server is source of truth)

In [`api/src/modules/auth/routes.ts`](api/src/modules/auth/routes.ts), extend `registerSchema`:

- `hasMedicalCondition: z.boolean()` (required)
- `medicalCondition: z.string().max(2000).optional()`
- Super-refine: if `hasMedicalCondition` is true, require a non-empty trimmed declaration; if false, ignore any leftover text and persist `null`

Write `medicalCondition` on `prisma.student.create`.

Expose it from [`api/src/lib/onboarding.ts`](api/src/lib/onboarding.ts) `publicStudent` so admin list/detail receive it automatically.

Allow admins to correct it in [`api/src/modules/students/routes.ts`](api/src/modules/students/routes.ts) `adminPatchSchema` (`medicalCondition: z.string().trim().max(2000).nullable().optional()`).

Add a `medicalCondition` column to the students Excel/CSV in [`api/src/modules/reports/routes.ts`](api/src/modules/reports/routes.ts) `studentRows()`.

## Student registration UI

In [`student/src/pages/register.tsx`](student/src/pages/register.tsx):

- Required Yes/No after specialization, using existing [`ToggleGroup`](student/src/components/ui/toggle-group.tsx) (already used for 2-option choices) inside `FieldSet` / `FieldLegend`: **Do you have any medical condition?**
- If Yes, show the existing [`Textarea`](student/src/components/ui/textarea.tsx) to declare the condition (required, max 2000)
- If No, hide the textarea and skip it
- Block submit until Yes/No is chosen, and until the declaration is filled when Yes
- Pass `hasMedicalCondition` and `medicalCondition` through [`student/src/lib/auth.tsx`](student/src/lib/auth.tsx) register payload

Students do **not** edit this after registration (onboarding/profile unchanged).

## Admin visibility

- [`admin/src/pages/admin/student-detail.tsx`](admin/src/pages/admin/student-detail.tsx): show Yes/No plus the declaration on Overview
- [`admin/src/pages/admin/students.tsx`](admin/src/pages/admin/students.tsx): compact Yes/No on the list; textarea on the edit dialog so staff can update it
- Reports students export includes the stored text (empty when none)

```mermaid
flowchart TD
  form[Registration form]
  yesNo{Has medical condition?}
  textarea[Show declaration textarea]
  skip[No extra field]
  api[POST /api/auth/register]
  db[(students.medical_condition)]
  admin[Admin detail / edit / export]

  form --> yesNo
  yesNo -->|Yes| textarea
  yesNo -->|No| skip
  textarea --> api
  skip --> api
  api --> db
  db --> admin
```
