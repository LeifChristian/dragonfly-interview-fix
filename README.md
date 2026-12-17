# DragonFly Assignment Desk

Search the schedule, inspect an official's commitments and advance an
assignment one stage at a time. The desk remembers changes between runs.

[Run locally](#1-install-dependencies) | [Assignment flow](#assignment-flow) |
[Postman collection](docs/desk.postman_collection.json) | [API walkthrough](#api-walkthrough)

## Assignment flow

An official can receive multiple offers. Accepting one reserves a three-hour
block. Starts **less than three hours apart** conflict in either direction.
Exactly three hours apart is allowed. Later stages keep that commitment.

```mermaid
flowchart TD
  A[Select an assignment] --> B[POST advance with expected stage]
  B --> C[BEGIN IMMEDIATE and read current schedule]
  C --> D{Valid next step?}
  D -->|Missing, stale or closed| E[Return error without changing history]
  D -->|Accept offer| F{Overlapping commitment?}
  F -->|Yes| G[409 Conflict - refresh schedule]
  F -->|No| H[Append stage and insert outbox event]
  D -->|Later stage| H
  H -->|Write failure| I[Roll back both changes]
  H -->|Commit| J[Committed assignment and pending UUID]
  J --> K[Attempt local mock delivery]
  K --> L{Receipt saved or already present?}
  L -->|Yes| M[Mark delivered]
  L -->|Failure| N[Keep pending]
  M -->|Acknowledgement lost| N
  N -->|Restart, next success or timer| K
  J --> O[204 even if delivery deferred]
  O --> P[Reload schedule, counts and fill rate]
```

## API walkthrough

[Download the Postman v2.1 collection](docs/desk.postman_collection.json)
using GitHub's **Download raw file** button. Import the JSON into Postman.
Run the collection in order once against an **isolated desk**. It changes
one assignment all the way to Paid. After npm ci, this command starts an
in-memory API on a separate port from the normal desk.

```sh
node --import tsx --input-type=module -e "process.env.DESK_DB=':memory:'; process.env.PORT='5073'; await import('./api/src/server.ts')"
```

Set the collection variable **baseUrl** to **http://127.0.0.1:5073** for
that session. Stop and restart the disposable API before repeating.
The default baseUrl is http://127.0.0.1:5072 for a fresh standard server.

| Request | What to check |
| --- | --- |
| GET /api/schedule | Find two Offered rows for one official on overlapping games. |
| GET /api/games/:id | Check the selected game and crew assignments. |
| GET /api/dashboard | Capture open counts before advancing and compare afterward. |
| POST /api/assignments/:id/advance | Send no body. A stale X-Expected-Stage and a schedule conflict both return 409 with distinct messages. |
| GET /api/assignments/:id | Check that the blocked offer stayed Offered and the first history contains Offered, Accepted, Confirmed, Worked and Paid exactly once. |
| GET /api/fill-rate | Inspect 14 daily buckets and the comparison of acceptance and offer volumes. |

The original seed pairs **assignmentId** assignment-114 on **gameId**
game-039 with **conflictId** assignment-200. The runner sets **beforeOffered**
from the dashboard. For a custom seed, choose two overlapping open offers
with no existing conflict and set the three ID variables accordingly.
Mock receipts and retries are internal. Run npm test for rollback and
recovery checks. See [storage and mock delivery](#storage-and-mock-delivery).

## Interview documents

Read these before you start:

- [INTERVIEW_RULES.md](INTERVIEW_RULES.md) — workflow, time-box, and setup notes
- [PROCESS.md](PROCESS.md) — implementation and verification notes
- [RUBRIC_OVERVIEW.md](RUBRIC_OVERVIEW.md) — what the proctor observes

## Original interview brief

This starter is a small assignment desk for high school athletic
officials. It includes a Fastify API, a React + TypeScript dashboard, and
a seeded SQLite dataset of 70 games and about 200 officiating
assignments across three local associations.

Your job is to extend it so an assigner can advance an assignment to its
next stage and see the dashboard reflect open assignments per stage, games
that are short of a crew, and a basic fill-rate view.

## Domain primer (no athletics experience needed)

You do **not** need to know anything about high school sports to do this
challenge. Here is everything you need.

A **state association** governs high school athletics for a whole state.
Under it sit **local officiating associations**, and an **official**
belongs to one of those. An **assigner** works for a local association.
The assigner puts officials on games.

A **game** is one contest between a home school and an away school, in one
sport, at one level. Every game needs a **crew** — a fixed number of
officials, each in a named **position**. A varsity football crew is five
people: R, U, LJ, HL and BJ. A varsity basketball crew is three.

An **assignment** puts one official on one game in one position, for a
**fee**. The assignment moves through a lifecycle:

```
Offered → Accepted → Confirmed → Worked → Paid
```

Every stage change appends a **status event** to the assignment's history,
so the assignment carries its own audit trail. `Paid` is terminal.

One rule matters more than the rest. An official cannot work two games
that start within **three hours** of each other. The desk blocks the
second commitment. An open offer is not yet a commitment, so two
overlapping offers can sit in the system at the same time — but only one
of them can be accepted.

The assigner wants to know three things: where every assignment is
sitting, which games start soon without a full crew, and whether officials
accept offers as fast as the desk sends them. That's the whole domain.

## Time-box

**60 minutes**

Please keep your implementation tight and focused.

## What the starter provides

- **Fastify API** in `api/` with built-in SQLite (no database to install)
- **React + TypeScript** dashboard in `web/`
- **70 games and about 200 assignments** in `data/schedule.seed.json`, loaded on first use
- Existing dashboard and fill-rate endpoints
- Two starter tests in `api/src/__tests__/stage.test.ts`

> **Heads up:** parts of this starter were generated with AI and lightly reviewed. It runs, but it has rough edges — exactly the kind you'd inherit on a real team. Treat it as a codebase you've just been handed, not as a reference you should trust.

## Getting started

### Prerequisites

- Node.js 24 recommended (minimum 22.13 with node:sqlite)

No database installation is required.

### 1) Install dependencies

From the repo root:

```bash
npm ci
```

### 2) Run the app

```bash
npm run dev
```

This starts the API on port 5072 and the Vite dev server on port 5173.
Vite proxies `/api` to `http://127.0.0.1:5072`.

To run one side on its own:

```bash
npm run dev:api
npm run dev:web
```

The server initializes data/desk.sqlite once from data/schedule.seed.json.
Set DESK_DB to another local file to start a fresh independent desk or to
share a file between API processes on the same host. Set PORT per process.
On first initialization only, the bundled demo moves to the current UTC date.
The anchor is the later of the original generation date and the UTC day
after the last recorded event. Every kickoff and history event moves by
the same number of whole days. This preserves start times, overlaps and
history intervals without introducing future decisions. The demo generation
date records initialization and season years move by the anchor-year delta.

The original JSON, explicit SEED_PATH imports and injected fixtures keep
their dates. Existing databases never rebase, even after restart. They age
naturally and may eventually show no upcoming shortages. For a current demo
without losing changes, set DESK_DB to a new file and leave SEED_PATH unset.
The dashboard still checks real staffing over the next 168 hours.

Search by official, school, sport or assignment ID. Choose a row, review
the official and history, then advance. The client sends X-Expected-Stage
to reject stale clicks and refreshes after a write or conflict. Use Refresh
to see other sessions. GET /api/schedule includes closed assignments.
Future-dated history blocks an advance until the clock catches up.

### Storage and mock delivery

BEGIN IMMEDIATE obtains the SQLite writer lock before reading the schedule.
One commit persists the updated assignment with its appended history and
an outbox record keyed by a UUID. The local mock inserts that UUID and
payload into mock_receipts before marking delivery complete. Replaying
after a lost acknowledgement has no additional effect. Pending rows retry
on startup, after successful advances and every 15 seconds. No notification
leaves the machine. This deduplicates delivery, not arbitrary repeated
requests without the expected-stage header.

This single-host exercise keeps season-sized JSON snapshots, rewrites the
assignment snapshot per transition and retains receipts. SQLite operations
are synchronous with a five-second lock timeout. No multi-host coordination,
authentication, retention policy or external messaging is provided.

POST /api/assignments/:id/advance with no body advances one step. A target
stage or a transition past Paid returns 400, a missing ID 404, and a
scheduling conflict 409. Success returns 204. Refresh after direct API calls. Paid closes an assignment but still counts toward staffing.
Upcoming games start in the half-open interval [now, now + 168 hours).

Fill rate counts Offered and Accepted events independently over today
through now and the preceding 13 UTC dates. Both averages include idle
days. Keeping up means acceptances >= offers before rounding. With no
offers the UI shows No offers. This measures throughput, not conversion.

### 3) Run tests

```bash
npm test
```

You are expected to add your own tests for the transition logic and the
fill-rate behavior as part of the exercise.

## The build

### Advance an assignment and reflect it on the dashboard

- An endpoint to record a stage change for an assignment.
- The dashboard should show **open assignments per stage** and **games
  short of a crew**.
- An assignment can only move forward through the lifecycle. Decide what
  happens on an invalid transition and enforce it.
- Respect the three-hour block. An official who is already committed to an
  overlapping game cannot accept another one.

### Fill rate (deliberately under-specified)

Add a **fill-rate** view: roughly, how many assignments officials accept
per day, and whether that keeps up with the offers the desk sends. Make
reasonable decisions, state your assumptions, and move on.

### Fix what's wrong

The starter has at least one real bug in its existing logic — the kind
that passes a casual glance and a happy-path demo but is wrong. Find it,
explain it, fix it, and prove the fix.

## Acceptance criteria

- An assignment can be advanced to its next stage through the API
- Invalid backward transitions are rejected
- An official is never committed to two games that start within three hours
- The dashboard shows open assignments per stage
- The dashboard shows games short of a crew
- A fill-rate view is added with reasonable assumptions documented by you
- The starter bug is found, explained, fixed, and covered by tests

## Deliverables

1. **The code**, with clear run instructions.
2. **`PROCESS.md`** — what AI tools you used, where AI output was wrong,
   how you validated your code, your fill-rate assumptions, and what
   you'd do next.
3. **Tests** covering the transition logic and the fill-rate metric.

## Ground rules

- **AI is encouraged.** Use your real workflow.
- **Time-box is real.** Ship a coherent slice; cut scope openly rather
  than running over.
- **Don't gold-plate.** This is not a production system. We're not grading
  polish.

## Live Q&A

The coding challenge is followed immediately by a 15-minute live Q&A
with your interviewer.

## Maintainer notes

To regenerate the seed dataset:

```bash
npm run seed
# or pin the reference date:
node scripts/generate-seed.mjs --today=2026-09-16
```

This overwrites `data/schedule.seed.json` with a deterministic dataset of
70 games, dated relative to the reference date. Regeneration is optional. It does not update an initialized database.

## Process

See [INTERVIEW_RULES.md](INTERVIEW_RULES.md) for the interview workflow.
