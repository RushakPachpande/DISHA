---
name: Dense rank fix
overview: "Replace competition RANK (1, 2, then 8 after a tie) with dense rank: same score shares a number, the next distinct score is +1. Sort stays attempted-first, then score, then a stable name/id tie-break."
todos:
  - id: dense-rank
    content: Rewrite assignRanks to DENSE_RANK (increment on score change) and add id tie-breakers to sort helpers
    status: completed
  - id: verify-rank
    content: tsc --noEmit in api/; confirm no leftover 3000/5173/5174 listeners
    status: completed
isProject: false
---

# Fix ranking: dense rank, no skipped numbers

## Why you see 1, 2, then 8

[`assignRanks`](api/src/lib/leaderboard.ts) is SQL **`RANK()`** (competition / 1224). On a new score it sets `lastRank = i + 1` (the **position** in the list):

```38:47:api/src/lib/leaderboard.ts
export function assignRanks<T extends { score: number }>(rows: T[]): (T & { rank: number })[] {
  let lastScore: number | null = null;
  let lastRank = 0;
  return rows.map((row, i) => {
    if (lastScore === null || row.score !== lastScore) {
      lastRank = i + 1;  // gap: 5 people tied for 3rd → next is 8
      lastScore = row.score;
    }
    return { ...row, rank: lastRank };
  });
}
```

Example: scores `100, 90, 80, 80, 80, 80, 80, 70` → **1, 2, 3, 3, 3, 3, 3, 8**.

You chose **dense rank** (SQL `DENSE_RANK()`): same score shares a rank; next distinct score is **+1**, never a skip. Same example → **1, 2, 3, 3, 3, 3, 3, 4**.

```mermaid
flowchart LR
  sort["Sort: attempted then score desc then name id"]
  dense["DENSE_RANK on score"]
  out["1 2 3 3 3 4 — no gaps"]
  sort --> dense --> out
```

## Ranking contract (server-owned)

All four boards (`dailyIndividual`, `dailyGroup`, `overallIndividual`, `overallGroup`) keep the same pipeline. Only the rank number changes.

**1. Sort (unchanged intent, more deterministic)**

- Attempted first (submitted / auto-submitted), then non-attempters.
- Then score descending.
- Then name (`localeCompare`), then `studentId` / `groupId` so ties are stable across requests.

**2. Dense rank on score**

- First row → rank 1.
- Same score as previous → same rank.
- New score → previous rank + 1.
- Non-attempters (score 0) share the last rank with any 0-score attempters; they still **sit below** them because of the sort.

**3. Groups**

Same function: sum of member scores, attempted groups first, then dense rank on that total.

## Code change

In [`api/src/lib/leaderboard.ts`](api/src/lib/leaderboard.ts):

- Rewrite `assignRanks` to increment `lastRank += 1` when `score` changes (not `i + 1`).
- Add `studentId` / `groupId` to the existing compare helpers.
- Document the contract in a short comment (DENSE_RANK, no gaps).

No schema, no route, no UI contract change. Student podium still picks one row each for ranks 1–3; admin medals still use `rank <= 3`. Reports / home ranks pick up the new numbers automatically.

## Verify

- `npx tsc --noEmit` in `api/` (frontends untouched unless types complain).
- Mentally check: 2 unique top scores + 5-way tie + next score → 1, 2, 3, 3, 3, 3, 3, 4 (not 8).
- Do not leave listeners on 3000 / 5173 / 5174.
