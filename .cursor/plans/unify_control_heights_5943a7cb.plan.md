---
name: Unify Control Heights
overview: "Normalize control heights contextually across admin and student: 40px for regular form and table-action groups, 32px only when the entire group is intentionally compact, and preserve matched specialized/nested controls. Fix confirmed call-site mismatches, compact pagination, and the cross-app Textarea default without flattening all size variants."
todos:
  - id: admin-row-actions
    content: Normalize Activate/Deactivate and other mixed admin table action clusters to one contextual height
    status: completed
  - id: form-filter-controls
    content: Audit and align form, filter, selector, toolbar, and dialog control groups
    status: completed
  - id: student-audit
    content: Audit student control groups and align the cross-app Textarea minimum height
    status: completed
  - id: validate-responsive
    content: Run full verification and responsive browser checks on changed flows
    status: completed
  - id: deploy-note
    content: Record final admin/student rebuild requirements in deploy/CHANGES.md
    status: completed
isProject: false
---

# Unify Control Heights Across Frontends

## Height policy
- Keep the existing semantic size system in both independent apps: regular controls use 40px (`Input`, `SelectTrigger`, default/icon `Button`), compact groups use 32px (`sm`/`icon-sm`), and large controls remain intentional.
- Within one form row, filter bar, table action cluster, toolbar, or dialog footer, all adjacent interactive controls must use the same height.
- Use a shared 64px minimum-height floor for multiline `Textarea` controls in both apps; longer fields may opt into a larger minimum at the call site.
- Preserve intentional exceptions where context requires an inset or specialized control: password-eye buttons inside inputs, time-picker popover controls, sidebar-only matched 36px groups, switches, and large display selectors.
- Do not alter API behavior, variants/colors, action ordering, responsive structure, or shared component contracts.

## Normalize admin call sites
- Make all row-level Activate/Deactivate controls match adjacent 40px icon buttons in [admin/src/pages/admin/admins.tsx](admin/src/pages/admin/admins.tsx), [admin/src/pages/admin/mentors.tsx](admin/src/pages/admin/mentors.tsx), [admin/src/pages/admin/chairmen.tsx](admin/src/pages/admin/chairmen.tsx), [admin/src/pages/admin/colleges.tsx](admin/src/pages/admin/colleges.tsx), and [admin/src/pages/admin/specializations.tsx](admin/src/pages/admin/specializations.tsx). Use the standard Button size rather than accumulating `h-10` overrides.
- Normalize other mixed table action clusters where 32px labeled buttons currently sit beside 40px icon buttons: quiz actions in [admin/src/pages/admin/quizzes.tsx](admin/src/pages/admin/quizzes.tsx), reflection actions in [admin/src/pages/admin/reflections.tsx](admin/src/pages/admin/reflections.tsx), attendance actions in [admin/src/pages/admin/attendance.tsx](admin/src/pages/admin/attendance.tsx), activity actions in [admin/src/pages/admin/activities.tsx](admin/src/pages/admin/activities.tsx), and chairman mapping actions in [admin/src/pages/admin/chairman.tsx](admin/src/pages/admin/chairman.tsx).
- Align the inline mentor assignment selector with its regular table controls in [admin/src/pages/admin/mentors.tsx](admin/src/pages/admin/mentors.tsx), and make the page-size selector compact like its Previous/Next buttons in [admin/src/components/admin-pagination.tsx](admin/src/components/admin-pagination.tsx).
- Leave fully compact groups such as `TableSelectBar`, group-card `sm` + `icon-sm` actions, and time-picker internals unchanged.

## Audit student and shared controls
- Keep the already-aligned shared primitives in [student/src/components/ui/button-variants.ts](student/src/components/ui/button-variants.ts), [student/src/components/ui/input.tsx](student/src/components/ui/input.tsx), and [student/src/components/ui/select.tsx](student/src/components/ui/select.tsx) unchanged.
- Make every assessment ActionCard state use the same 48px footer CTA in [student/src/pages/assessment-list.tsx](student/src/pages/assessment-list.tsx), and align the two simultaneously visible attendance-card actions in [student/src/pages/home.tsx](student/src/pages/home.tsx).
- Make the mentor password submit use the same 48px CTA tier as other student password/auth forms in [student/src/pages/mentor-profile.tsx](student/src/pages/mentor-profile.tsx).
- Align [admin/src/components/ui/textarea.tsx](admin/src/components/ui/textarea.tsx) and [student/src/components/ui/textarea.tsx](student/src/components/ui/textarea.tsx) to the same `min-h-16` default while preserving each app's existing non-height styling and any explicit larger call-site override.
- Preserve inset controls such as [student/src/components/password-input.tsx](student/src/components/password-input.tsx) and [student/src/components/ui/input-group.tsx](student/src/components/ui/input-group.tsx), where the smaller inner button is intentional and does not compete with an adjacent control.
- Preserve the 36px segmented-control tier (`Tabs`/`ToggleGroup`) and matched 44px mobile header icon pair; these are internally consistent and intentionally distinct from form rows.

## Verification and deployment
- Run `npm run verify` because this is a multi-page, cross-frontend consistency pass; resolve only regressions caused by these edits.
- Reuse the already-running admin/student servers for visual checks. Inspect representative forms, filter bars, dialogs, and every changed table action cluster at 375px, 768px, and 1280px; confirm equal computed heights within each group and no new overflow.
- Update [deploy/CHANGES.md](deploy/CHANGES.md) with the final affected frontend rebuild steps and the contextual height policy.