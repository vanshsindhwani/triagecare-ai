# TriageCare AI

A clinical intake, intelligent symptom triage, and real-time hospital appointment management portal built with **React**, **Node.js**, **Express**, **Socket.IO**, and a custom **TF-IDF & Cosine Similarity** triage engine.

---

## Project Overview

In busy outpatient clinics and community healthcare centers, patients often struggle to identify which medical specialist they need or how urgent their symptoms are before booking an appointment. Manual front-desk triaging slows down intake, creates uneven specialist queues, and delays attention for high-urgency cases.

**TriageCare AI** addresses this by providing a unified web portal where patients can describe their symptoms in plain language, automatically receive a recommended department, assigned doctor, and urgency level (`High`, `Medium`, or `Low`), and book available consultation slots with instant synchronization across doctor and administrator dashboards.

---

## Key Features & User Portals

### Core Capabilities
- **Automated Symptom Triage**: Validates free-text symptom descriptions, filters gibberish/numeric-only input, evaluates clinical urgency with negation awareness, and routes patients to the best-matching medical department.
- **Consultation Slot Management**: Displays already-booked consultation slots as unavailable during appointment selection.
- **Real-Time Multi-Portal Sync**: Broadcasts new bookings, consultation status updates, and database resets instantaneously across connected browser sessions using Socket.IO.
- **Environment-Aware Configuration**: Supports configurable ports (`PORT`), strict `CORS_ORIGINS` allowlisting, and optional database/NLP service URLs via `.env`.

### Three Dedicated Portals

| Portal | Intended Users | Primary Capabilities |
| :--- | :--- | :--- |
| **Patient / Caregiver** | Patients seeking care | Free-text symptom triage, consultation slot booking with token generation (`TC-1001+`), appointment history tracking, personal health vitals logging with trend bar charts, and medication reminders. |
| **Doctor / Specialist** | Attending physicians | Department-scoped consultation queue, search by patient/token/symptoms, status filtering (`Booked`, `In Progress`, `Completed`), high-urgency visibility, and one-click consultation completion. |
| **Hospital Administrator** | Clinic & hospital ops | Hospital-wide intake registry with detailed record inspection, summary metrics (total bookings, high-priority cases, active departments, fee totals), department/doctor/keyword CRUD, and system record reset. |

---

## Technology Stack

| Layer | Technologies Used |
| :--- | :--- |
| **Frontend** | React 19, Vite 8, JavaScript (JSX), Custom CSS3 (`src/index.css`), Socket.IO Client |
| **Backend** | Node.js, Express 5, TypeScript (executed via `tsx`), Socket.IO 4, `cors`, `dotenv` |
| **NLP & Triage Engine** | Custom TypeScript Vector Space Model (TF-IDF + Cosine Similarity), rule-based negation-aware urgency engine, optional HTTP bridge for external Sentence-BERT service |
| **Database & Storage** | Mongoose 9 (connection layer & schema models), local JSON persistent storage adapter (`data_store.json`), browser `localStorage` |
| **Tooling & Quality** | ESLint (`@eslint/js`, React Hooks & Refresh plugins), npm |

---

## Symptom Triage Approach

The triage engine (`src/triageEngine.ts`) processes patient descriptions through a structured multi-stage pipeline before returning a department recommendation and priority level:

1. **Input Validation (`validateSymptomInput`)**: Ensures symptom text contains meaningful alphabetic content and rejects empty strings, ultra-short entries, or numeric/gibberish inputs.
2. **Urgency Assessment (`assessUrgency`)**: Performs rule-based classification with clause-level negation checks. It splits input into clauses (by punctuation and conjunctions such as `but` and `however`), scans each clause for negation terms (`no`, `not`, `without`, `never`, `denies`, etc.), and classifies non-negated clauses as `High` (for indicators such as *chest pain*, *shortness of breath*, *seizure*, or *stroke*), `Medium` (for indicators such as *fever*, *pain*, *vomiting*, or *migraine*), or `Low` by default when neither indicator list matches.
3. **TF-IDF & Cosine Similarity Routing (`tokenize`, `cosineSimilarity`)**:
   - Cleans and tokenizes patient input while removing common stop words.
   - Calculates Inverse Document Frequency (IDF) weights across the active hospital department keyword profiles (`departments`).
   - Computes the cosine similarity score between the patient's symptom vector and each department vector (supporting exact and prefix keyword matching), returning the highest-scoring department, matched clinical indicators, and confidence score—or routing to **General Medicine** when no specific indicators match.
4. **Optional External Semantic Bridge**: When `SENTENCE_BERT_URL` is configured and reachable, `triagePatientSymptoms()` forwards the symptom text to `POST ${SENTENCE_BERT_URL}/triage` (with a 1.5-second timeout) and seamlessly falls back to the built-in TF-IDF Cosine Similarity engine if no external service is running.
5. **Client-Side Fallback (`src/data.js`)**: If the backend API is temporarily unreachable, `findDepartment()` provides an offline keyword-matching fallback in the browser.

---

## Database Architecture

TriageCare AI is structured around a dual-layer persistence architecture:

- **MongoDB & Mongoose Layer (`src/db/mongodb.ts`, `src/models/`)**: Defines typed Mongoose schemas and models for the core clinical entities—`Appointment`, `Department`, `Vital`, and `Reminder`—and attempts a MongoDB connection at server startup via `connectToDatabase()` whenever `MONGODB_URI` is provided.
- **Persistent JSON & Local Storage Layer (`server.ts`, `src/data.js`)**: To ensure the application runs reliably out of the box without requiring an external database server, active API endpoints read from and write to a local persistent JSON store (`data_store.json`) initialized with default clinical departments (`Cardiology`, `Pulmonology`, `Neurology`, `Dermatology`, `Orthopedics`, `Gastroenterology`, `ENT`, `General Medicine`). On the client side, React state also caches records in `localStorage`.

---

## Real-Time Communication with Socket.IO

Both Express REST routes and the Socket.IO server share the same Node.js HTTP server (`httpServer` in `server.ts`), keeping all open portals synchronized without manual page refreshes:

| Event | Direction | Trigger & Effect |
| :--- | :--- | :--- |
| `appointment:new` | Server → All Clients | Emitted on `POST /api/appointments`; immediately adds the new booking to Doctor and Admin queues and marks the slot as taken in Patient views. |
| `appointment:updated` | Server → All Clients | Emitted on `PATCH /api/appointments/:id`; reflects status transitions (`Booked` → `In Progress` → `Completed`) across all dashboards in real time. |
| `database:reset` | Server → All Clients | Emitted on `POST /api/reset`; clears cached appointments and restores default departments across connected clients. |

---

## Project Structure

```text
triagecare-ai/
├── public/
│   └── favicon.svg                 # Application icon
├── src/
│   ├── components/
│   │   ├── HealthTracker.jsx       # Patient vitals logger & 7-reading trend bar chart
│   │   ├── Reminders.jsx           # Medication & health task reminder scheduler
│   │   └── SymptomChecker.jsx      # Symptom intake form, triage display & slot booking
│   ├── db/
│   │   └── mongodb.ts              # Mongoose connection manager & status helper
│   ├── models/
│   │   ├── Appointment.ts          # Appointment Mongoose schema & model
│   │   ├── Department.ts           # Department Mongoose schema & model
│   │   ├── Reminder.ts             # Reminder Mongoose schema & model
│   │   └── Vital.ts                # Health vital Mongoose schema & model
│   ├── pages/
│   │   ├── AdminDashboard.jsx      # Hospital registry, analytics & department management
│   │   ├── Login.jsx               # Role-based portal sign-in (Patient, Doctor, Admin)
│   │   ├── PatientDashboard.jsx    # Tabbed patient workspace
│   │   └── StaffDashboard.jsx      # Department-scoped specialist consultation queue
│   ├── api.js                      # Centralized frontend API client with fallbacks
│   ├── App.jsx                     # Root state manager, Socket.IO sync & portal routing
│   ├── data.js                     # Default departments, offline triage fallback & localStorage helpers
│   ├── index.css                   # Application styling and responsive layout
│   ├── main.jsx                    # React 19 entry point
│   └── triageEngine.ts             # TF-IDF Cosine Similarity & urgency assessment engine
├── .env.example                    # Environment variable template
├── eslint.config.js                # ESLint configuration for JS/JSX
├── index.html                      # HTML entry document
├── package.json                    # Project metadata, scripts, and dependencies
├── server.ts                       # Unified Express 5 + Socket.IO + Vite server
└── vite.config.js                  # Vite configuration
```

---

## Installation & Local Execution

### Prerequisites
- **Node.js** (v20.19+ or v22.12+ required by Vite 8.3.7; tested on Node v22)
- **npm**

### Setup & Run
1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Configure environment variables (optional for local development)**:
   Copy `.env.example` to `.env` if you want to customize the port, database URI, or external service settings:
   ```bash
   cp .env.example .env
   ```

3. **Start the development server**:
   ```bash
   npm run dev
   ```
   This runs `tsx server.ts`, starting the unified Express API, Socket.IO server, and Vite frontend middleware on `http://localhost:3000` (by default).

### Other Available Scripts
- **Build frontend bundle**:
  ```bash
  npm run build
  ```
- **Run ESLint checks**:
  ```bash
  npm run lint
  ```

---

## Environment Configuration

All supported environment variables are documented in `.env.example` and loaded at startup via `dotenv`:

| Variable | Required | Default | Description |
| :--- | :--- | :--- | :--- |
| `PORT` | No | `3000` | Server listening port (validated integer between `1` and `65535`). |
| `NODE_ENV` | No | `development` | Runtime mode (`development` or `production`). Controls Vite middleware vs. static `dist/` serving and CORS rules. |
| `CORS_ORIGINS` | Production cross-origin only | `""` | Comma-separated list of allowed frontend origins (no wildcards). Local Vite origins (`http://localhost:3000`, `http://127.0.0.1:3000`) are allowed automatically in development. |
| `MONGODB_URI` | No | — | MongoDB / MongoDB Atlas connection string used by `connectToDatabase()`. If omitted or unreachable, the server uses `data_store.json`. |
| `SENTENCE_BERT_URL` | No | — | Base URL of an optional external Sentence-BERT microservice (`POST /triage`). Falls back to TF-IDF Cosine Similarity when offline or unset. |

---

## Future Scope

- **Full MongoDB CRUD Integration**: Wire all REST endpoints in `server.ts` directly to the existing Mongoose models (`Appointment`, `Department`, `Vital`, `Reminder`) for multi-instance cloud persistence.
- **Server-Side Authentication & RBAC**: Replace client-side demo sign-in checks with hashed passwords, JWT/session authentication, and server-enforced role middleware across all API routes and Socket.IO namespaces.
- **External Python Sentence-BERT Microservice**: Host a dedicated FastAPI/PyTorch transformer service at `SENTENCE_BERT_URL` for deep contextual symptom embeddings alongside the TF-IDF baseline.
- **Patient Notifications & Telehealth**: Integrate SMS/email OTP delivery, automated appointment reminders, and online payment gateway verification.
- **Cloud Deployment & Containerization**: Package the application with Docker for cloud hosting alongside a managed MongoDB Atlas cluster.
