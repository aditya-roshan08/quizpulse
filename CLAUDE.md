# QuizPulse — Interactive Mock Test & Timer Portal

**Student project (VTU, 2022 scheme)** — Web Technology lab + portfolio

---

## Tech Stack
- **Frontend**: React (Vite), React Router, Axios
- **Backend**: Node.js + Express
- **Database**: MySQL (mysql2 package)
- **Auth**: JWT + bcryptjs
- **Later**: Socket.io (Live Battle Mode), Chart.js/Recharts (analytics)

---

## Core Features (build in this order)
1. **Register/Login** with roles: `student` and `admin`
2. **Admin** creates tests and adds MCQ questions
3. **Student** starts a test; **timer MUST be server-based** (store `start_time` in DB, calculate remaining time from it — page refresh must not reset timer)
4. **Question palette**: answered / unanswered / marked for review
5. **Auto-submit** when time ends; scoring done on **server only**
6. **Result page** and attempt history
7. **Later**: analytics charts, then Live Battle Mode with Socket.io

---

## Database Tables
```sql
users(user_id, name, email, password_hash, role)
tests(test_id, title, subject, duration_min, created_by)
questions(q_id, test_id, question_text, opt_a, opt_b, opt_c, opt_d,
          correct_option, marks)
attempts(attempt_id, user_id, test_id, start_time, end_time, score)
answers(answer_id, attempt_id, q_id, selected_option, is_marked)
```

---

## Folder Structure
```
quizpulse/
  server/  (config, routes, controllers, middleware, index.js)
  client/  (React app)
  database/schema.sql
  README.md
```

---

## Rules
- Build **ONE small feature at a time** and stop after each, so I can test it.
- Keep code **simple and readable** (student level), with clear naming.
- **Never hardcode secrets**; use `.env` and add `.env` to `.gitignore`.
- Use **parameterized SQL queries** (no string concatenation) to avoid SQL injection.
- **Never send correct answers to the frontend** while a test is running.
- Make **small, meaningful git commits** after each working feature.
- Explain what you do in **short comments** and a **brief summary** after each task (for learning).

---

## Notes
- This is a learning project — prioritize clarity over cleverness.
- Server-side timer is critical: `start_time` stored in `attempts` table, remaining time calculated as `duration_min * 60 - (NOW() - start_time)`.
- Auto-submit: when time expires, server calculates score from `answers` table, updates `attempts.score` and `attempts.end_time`.