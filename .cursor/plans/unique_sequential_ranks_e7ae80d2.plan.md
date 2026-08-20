---
name: Unique sequential ranks
overview: Change leaderboard rank assignment from shared dense ranks to unique sequential places (1, 2, 3, 4…), keeping the existing score-then-earlier-submit sort so the first three podium cards become 1, 2, 3.
todos:
  - id: unique-ranks
    content: Change assignRanks() to sequential 1, 2, 3… after the existing score/time sort.
    status: completed
  - id: deploy-log
    content: Append deploy/CHANGES.md (API restart).
    status: completed
isProject: false
---

# Unique sequential leaderboard ranks

Ranks are computed on read in [`api/src/lib/leaderboard.ts`](api/src/lib/leaderboard.ts). Sort already puts higher score first, then earlier `tieBreakAt`. Only rank numbering still shares places.

Change `assignRanks()` from dense-on-score to list position:

```ts
export function assignRanks<T>(rows: T[]): (T & { rank: number })[] {
  return rows.map((row, index) => ({ ...row, rank: index + 1 }));
}
```

That is the only ranking change. All four boards (`dailyIndividual`, `dailyGroup`, `overallIndividual`, `overallGroup`) already call this helper after sort, so:

- Same score, earlier submit → Rank 1; later submit → Rank 2; next lower score → Rank 3.
- Student podium in [`student/src/pages/leaderboard.tsx`](student/src/pages/leaderboard.tsx) already takes the first three ordered rows; badges become 1, 2, 3 with gold/silver/bronze.
- Dashboard ranks, admin boards, and report exports reuse the same API ranks, so they stay aligned.

No frontend layout change, schema, env, or dependency change.

Append [`deploy/CHANGES.md`](deploy/CHANGES.md): pull + restart API. Existing student podium already displays `row.rank`, so a student rebuild is optional unless the VPS student build is stale.

Validate with `npx tsc --noEmit` in `api/`.
