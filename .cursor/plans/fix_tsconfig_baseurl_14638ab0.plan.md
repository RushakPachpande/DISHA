---
name: Fix tsconfig baseUrl
overview: "Silence the TypeScript 6 `baseUrl` deprecation in both frontend tsconfigs by matching the LevelUP pattern: keep `baseUrl` + `@/*` paths, and add `ignoreDeprecations: \"6.0\"`."
todos:
  - id: tsconfig-admin
    content: "Add ignoreDeprecations: \"6.0\" to admin/tsconfig.app.json"
    status: completed
  - id: tsconfig-student
    content: "Add ignoreDeprecations: \"6.0\" to student/tsconfig.app.json"
    status: completed
  - id: verify-tsc
    content: Typecheck admin/ and student/ with tsc -b
    status: completed
isProject: false
---

# Fix `baseUrl` deprecation in student/admin tsconfigs

## Cause

[`admin/tsconfig.app.json`](admin/tsconfig.app.json) and [`student/tsconfig.app.json`](student/tsconfig.app.json) both set:

```json
"baseUrl": ".",
"paths": { "@/*": ["./src/*"] }
```

Cursor’s TypeScript 6 language service deprecates `baseUrl`. The apps still compile with **TypeScript ~5.8**, which still needs `baseUrl` for `paths` — so removing `baseUrl` would break `tsc -b` and `@/` imports.

## Fix

Add the same flag LevelUP already uses in [`reference-apps/LevelUP/levelup-admin/tsconfig.app.json`](reference-apps/LevelUP/levelup-admin/tsconfig.app.json):

```json
"ignoreDeprecations": "6.0",
"baseUrl": ".",
"paths": { "@/*": ["./src/*"] }
```

Apply this in both:

- [`admin/tsconfig.app.json`](admin/tsconfig.app.json)
- [`student/tsconfig.app.json`](student/tsconfig.app.json)

Vite aliases in [`admin/vite.config.ts`](admin/vite.config.ts) and [`student/vite.config.ts`](student/vite.config.ts) stay unchanged.

## Verify

Run `npx tsc -b --pretty false` in `admin/` and `student/` to confirm path aliases still type-check. No runtime or UI changes.