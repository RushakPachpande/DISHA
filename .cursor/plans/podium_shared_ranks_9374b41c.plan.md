---
name: Podium shared ranks
overview: Update the student leaderboard podium to show the first three ordered leaderboard rows, including multiple students with the same shared rank, while preserving the API’s earlier-submission ordering.
todos: []
isProject: false
---

# Display shared ranks on the podium

- In [`student/src/pages/leaderboard.tsx`](student/src/pages/leaderboard.tsx), replace the current “find one student per rank” logic in `Podium` with:
  - filter out non-attempted rows;
  - take exactly the first three rows from the server-ordered leaderboard;
  - arrange those three as second row on the left, first row in the center, third row on the right, preserving the existing podium layout;
  - keep each row’s actual shared rank badge and medal styling.
- Example: API order `Rank 1 (earlier), Rank 1 (later), Rank 2` renders all three as `1, 1, 2`; the earlier Rank 1 remains the center card.
- Keep the full leaderboard table unchanged; it remains the source-of-truth ordering from the API.
- Append a student rebuild/static-serve entry to [`deploy/CHANGES.md`](deploy/CHANGES.md).
- Validate with `npm run build` in `student/`, formatting checks, and IDE diagnostics. No server, dependency, API, or database changes are needed for this addition.