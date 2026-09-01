# DISHA Local Development (separate database)



Run the multi-college DISHA stack against a **dedicated Postgres** without touching the original induction database (`docker-compose.yml` on port **5433**).



| Stack | Compose | Host port | Database | CloudBeaver |

|-------|---------|-----------|----------|-------------|

| PGDM induction (legacy) | `docker-compose.yml` | 5433 | `induction` | 8978 |

| DISHA multi-college | `docker-compose-disha.yml` | **5435** | `disha_induction` | **8979** |



Only **one API** can use port **3001** at a time (`npm run dev` **or** `npm run dev:disha`). Both Docker stacks may run together.



## Command cheat sheet



| Task | Legacy (induction) | DISHA (transition) |

|------|-------------------|-------------------|

| Start DB | `npm run db:up` | `npm run db:disha:up` |

| Start DB + CloudBeaver | `docker compose -f docker-compose.yml -f docker-compose-cloudbeaver.yml up -d` | `npm run db:disha:stack:up` |

| Migrate | `cd api && npm run prisma:deploy` | `cd api && npm run prisma:deploy:disha` |

| Seed | `cd api && npm run prisma:wipe:seed` | `npm run db:disha:seed` |

| API | `cd api && npm run dev` | `cd api && npm run dev:disha` |

| Env file | `api/.env.dev` | `api/.env.disha` |

| CloudBeaver URL | `http://localhost:3001/cloudbeaver/` | same (when `dev:disha` is running) |



## One-time DISHA setup



1. Copy env templates (real files are gitignored):



   ```powershell

   copy api\.env.disha.example api\.env.disha

   ```



2. Start DISHA Postgres + CloudBeaver:



   ```powershell

   npm run db:disha:stack:up

   ```



3. Migrate and seed (wipes DISHA DB only):



   ```powershell

   npm run db:disha:setup

   ```



   Default admin after seed: `admin@disha.local` / `Admin@1234`



## Populate DISHA from legacy dev data



To test DISHA with your **real legacy induction data** (port 5433) instead of the demo seed:



1. Ensure **both** databases are running:



   ```powershell

   npm run db:up

   npm run db:disha:stack:up

   ```



2. Import (read-only on legacy; **replaces** all data in DISHA):



   ```powershell

   npm run db:disha:migrate

   npm run db:disha:import-legacy

   ```



   This wipes DISHA data tables, copies everything from `induction` on port **5433**, then runs multi-course backfill (PGDM course per college, student `college_id` preserved).



3. Start the DISHA API and log in with your **legacy admin credentials** from `admin_users` (not `admin@disha.local` unless that user exists in legacy data).



4. In the admin program scope bar, select **PGDM** under the college with the most students (shared entities like groups and quizzes are assigned to that primary college). Per-college student records remain under their own college scope.



| Command | Action |

|---------|--------|

| `npm run db:disha:import-legacy` | Copy legacy 5433 → DISHA 5435 + backfill |

| `npm run db:disha:import-legacy -- --dry-run` | Print steps without changing data |



   CloudBeaver admin (first login): `cbadmin` / `DevPassword1Example` — connection **DISHA Postgres** is preconfigured.



## Run apps against DISHA



```powershell

cd api

npm run dev:disha

```



```powershell

cd student

npm run dev

```



```powershell

cd admin

npm run dev

```



Student and admin use their usual `api/.env.dev` (API URL `http://localhost:3001`). Only the **API** must use `dev:disha` so it connects to port **5435** and CloudBeaver **8979**.



## Admin testing



1. Log in as `admin@disha.local`

2. Select **ASM** → **PGDM** or **MBA** in the program scope bar

3. All lists/reports respect the selected course



## Port 3001 already in use?



If `npm run dev` or `npm run dev:disha` fails with `EADDRINUSE`, stop the other API terminal first. The preflight script prints the process ID:



```powershell

Stop-Process -Id <PID> -Force

```



## Useful commands



| Command | Action |

|---------|--------|

| `npm run db:disha:stack:up` | Start DISHA Postgres + CloudBeaver |

| `npm run db:disha:stack:down` | Stop DISHA stack (data kept) |

| `npm run db:disha:up` | Postgres only |

| `npm run db:disha:cloudbeaver:up` | CloudBeaver only (db must be up) |

| `npm run db:disha:reset` | Wipe volume, migrate + seed fresh |

| `npm run db:disha:import-legacy` | Copy legacy dev DB (5433) into DISHA (5435) |



## Switch back to legacy induction



```powershell

npm run db:up

cd api

npm run dev

```



Legacy CloudBeaver: `docker compose -f docker-compose.yml -f docker-compose-cloudbeaver.yml up -d` (port **8978**).

