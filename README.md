# QuizPulse

QuizPulse is a timed mock test platform with an exam rules engine. It provides students with a realistic test-taking experience including a server-side timer, question palette with mark-for-review, auto-save, and automatic submission based on time expiry, page leaves, or inactivity. Admins can create tests, manage questions, and view results.

---

## Features

- **Roles**: Student and Admin authentication with JWT
- **Timed Tests**: Server-side timer (stored in database, survives page refresh)
- **Question Palette**: Answered / unanswered / marked for review indicators
- **Mark for Review**: Flag questions to revisit later
- **Auto-Save**: Answers saved to server on every change
- **Exam Rules Engine**:
  - Leave-page detection with configurable limit (warn only, or auto-submit on Nth leave)
  - Inactivity auto-submit with configurable timeout (countdown banner, then auto-submit)
  - Auto-submit reasons recorded: `manual`, `time_up`, `left_page`, `idle`
- **Instructions Page**: Test metadata, rules summary, active attempt resume
- **Results Page**: Score breakdown, per-question answer review with correct answers
- **Leaderboard**: Per-test ranking with scores and completion times
- **Admin Management**: Create/edit/delete tests, add/edit/delete questions, configure rules

---

## Tech Stack

- **Frontend**: React 19, Vite 8, React Router 7, Axios, Lucide React
- **Backend**: Node.js, Express 5
- **Database**: MySQL (mysql2)
- **Auth**: JWT (jsonwebtoken), bcryptjs
- **Testing**: Playwright (E2E + visual checks)

---

## Screenshots

| # | Page | Preview |
|---|------|---------|
| 01 | Login | ![01-login](docs/screenshots/01-login.png) |
| 02 | Student Dashboard | ![02-student-dashboard](docs/screenshots/02-student-dashboard.png) |
| 03 | Instructions (DBMS Fundamentals) | ![03-instructions](docs/screenshots/03-instructions.png) |
| 04 | Leaderboard (DBMS Fundamentals) | ![04-leaderboard](docs/screenshots/04-leaderboard.png) |
| 05 | Result Page | ![05-result](docs/screenshots/05-result.png) |
| 06 | Admin Dashboard | ![06-admin-dashboard](docs/screenshots/06-admin-dashboard.png) |
| 07 | Manage Questions (React Fundamentals) | ![07-manage-questions](docs/screenshots/07-manage-questions.png) |
| 08 | Test Page (HTML and CSS Basics) | ![08-test-page](docs/screenshots/08-test-page.png) |

---

## Architecture

```
┌─────────────┐       HTTPS/REST       ┌─────────────┐       SQL        ┌──────────┐
│   Browser   │ ◄─────────────────────► │   Express   │ ◄──────────────► │  MySQL   │
│   (React)   │        JSON + JWT       │   (API)     │   parameterized  │          │
└─────────────┘                         └─────────────┘                  └──────────┘
```

- **Single-page React app** served by Vite dev server (port 5173) or built to static files
- **Express API** on port 5000, stateless, JWT-protected routes
- **MySQL** with tables: `users`, `tests`, `questions`, `attempts`, `answers`, `attempt_events`
- **Server-side timer**: `start_time` stored in `attempts` table, remaining time computed from `NOW()`
- **No correct answers sent to frontend** during a test; scoring happens on server at submit

---

## Getting Started

### Prerequisites

- Node.js 18+
- MySQL 8+
- npm

### Setup

1. **Create the database**
   ```bash
   mysql -u root -p < database/schema.sql
   ```

2. **Configure server**
   ```bash
   cd server
   cp .env.example .env
   # Edit .env with your MySQL credentials and a strong JWT_SECRET
   npm install
   ```

3. **Configure client**
   ```bash
   cd ../client
   cp .env.example .env
   # Edit .env if API URL differs
   npm install
   ```

4. **Run development servers** (two terminals)
   ```bash
   # Terminal 1 - API
   cd server
   npm run dev

   # Terminal 2 - Frontend
   cd client
   npm run dev
   ```

5. **Seed demo data** (optional)
   ```bash
   cd server
   npm run seed:demo
   ```

### Creating an Admin User

Register a normal user via the UI, then in MySQL:
```sql
UPDATE users SET role = 'admin' WHERE email = 'your@email.com';
```

---

## Automated Checks

Run the full check suite:
```bash
cd client
npm run check:all
```

**What it covers** (must all exit 0):
- `check:auth` — Login/Register UI at 4 viewports (password toggle, accessibility, no scroll)
- `check:rules` — Exam rules API + instructions page (migration, validation, rule text, resume)
- `check:autosubmit:api` — Auto-submit API (time up, leave, idle)
- `check:autosubmit:browser` — Browser auto-submit flow
- `check:leaveui` — Leave-page detection UI (7 scenarios, 4 viewports)
- `check:idleui` — Inactivity detection UI (7 scenarios, 4 viewports)
- `check:admin` — Admin layout (container, forms, tables, contrast, 4 viewports)
- `check:leaderboard` — Leaderboard layout and data
- `check:result` — Result page layout
- `check:rulesui` — Admin rules UI (values load from server, typeable inputs, validation, persistence)

All checks run headless Playwright at 1440×900, 1024×900, 768×900, 375×900.

---

## Design Decisions

- **Timer on server**: `start_time` persisted in `attempts`; remaining time = `duration_min * 60 - (NOW() - start_time)`. Page refresh never resets the timer.
- **Answers never sent to browser**: Correct options only sent to admin endpoints. Student endpoints exclude `correct_option`.
- **Auto-submit enforced on server**: When time/leaves/idle expires, server calculates score from `answers` table, writes `end_time`, `score`, `submit_reason`.
- **Idempotent submit**: Duplicate submit calls return the same result; client handles network retries safely.
- **Parameterized SQL**: All queries use `?` placeholders; no string concatenation.

---

## Known Limitations

- Leave-page and inactivity detection are deterrents, not foolproof supervision. A determined user can bypass client-side detection (e.g., DevTools, network throttling, virtual machines). Server-side checks mitigate but do not eliminate this.
- Local development setup only. No production Docker, reverse proxy, or CI/CD included.
- Single-tab assumption: opening the test in multiple tabs may cause inconsistent leave-page counts.

---

## Roadmap

- CSV import of questions for bulk test creation
- Student analytics dashboard (performance by topic, time per question, weak areas)
- Coding practice module (code execution, automated test cases, syntax highlighting)