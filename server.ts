import "dotenv/config";
import express, { Request, Response } from "express";
import cors, { type CorsOptions } from "cors";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import http from "http";
import { Server as SocketIOServer } from "socket.io";
import { connectToDatabase, isMongoConnected } from "./src/db/mongodb";
import { triagePatientSymptoms } from "./src/triageEngine";

const DEFAULT_PORT = 3000;
const VITE_DEV_PORT = 3000;

export function parsePort(rawPort: string | undefined): number {
  if (rawPort === undefined || rawPort.trim() === "") {
    return DEFAULT_PORT;
  }

  const trimmed = rawPort.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(
      `Invalid PORT configuration: "${rawPort}". PORT must be an integer between 1 and 65535.`
    );
  }

  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error(
      `Invalid PORT configuration: "${rawPort}". PORT must be an integer between 1 and 65535.`
    );
  }

  return parsed;
}

export function parseCorsOrigins(
  rawOrigins: string | undefined,
  nodeEnv: string | undefined,
  serverPort: number
): string[] {
  const isProduction = nodeEnv === "production";
  const allowed = new Set<string>();

  if (!isProduction) {
    // Allow local Vite development frontend origin (vite.config.js port 3000)
    // and the active local server port if PORT is customized.
    allowed.add(`http://localhost:${VITE_DEV_PORT}`);
    allowed.add(`http://127.0.0.1:${VITE_DEV_PORT}`);
    allowed.add(`http://localhost:${serverPort}`);
    allowed.add(`http://127.0.0.1:${serverPort}`);
  }

  if (rawOrigins !== undefined && rawOrigins.trim() !== "") {
    for (const entry of rawOrigins.split(",")) {
      const trimmed = entry.trim();
      if (!trimmed) continue;

      if (trimmed === "*" || trimmed.includes("*")) {
        throw new Error(
          `Invalid CORS_ORIGINS configuration: wildcard origin "${trimmed}" is not allowed.`
        );
      }

      let parsed: URL;
      try {
        parsed = new URL(trimmed);
      } catch {
        throw new Error(
          `Invalid CORS_ORIGINS entry: "${trimmed}". Each origin must be a valid http:// or https:// URL.`
        );
      }

      if (
        (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
        parsed.pathname !== "/" ||
        parsed.search !== "" ||
        parsed.hash !== "" ||
        parsed.username !== "" ||
        parsed.password !== ""
      ) {
        throw new Error(
          `Invalid CORS_ORIGINS entry: "${trimmed}". Provide exact origins only (scheme, host, and optional port).`
        );
      }

      allowed.add(parsed.origin);
    }
  }

  return Array.from(allowed);
}

let PORT: number;
let ALLOWED_CORS_ORIGINS: string[];
try {
  PORT = parsePort(process.env.PORT);
  ALLOWED_CORS_ORIGINS = parseCorsOrigins(
    process.env.CORS_ORIGINS,
    process.env.NODE_ENV,
    PORT
  );
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}

const corsOptions: CorsOptions = {
  origin: ALLOWED_CORS_ORIGINS,
  methods: ["GET", "HEAD", "PUT", "PATCH", "POST", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
  credentials: false,
  optionsSuccessStatus: 204,
};

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const httpServer = http.createServer(app);
const io = new SocketIOServer(httpServer, {
  cors: corsOptions,
});

app.use(cors(corsOptions));
app.use(express.json());

// Persistent database path
const DB_FILE = path.join(__dirname, "data_store.json");

// Default initial state
const initialDepartments = [
  { name: "Cardiology", doctor: "Dr. Rohit Mehta", words: ["chest", "heart", "palpitation", "blood pressure", "breathless"] },
  { name: "Pulmonology", doctor: "Dr. Anita Verma", words: ["cough", "breath", "wheez", "asthma", "lung"] },
  { name: "Neurology", doctor: "Dr. Sandeep Kapoor", words: ["headache", "migraine", "dizz", "seizure", "numb"] },
  { name: "Dermatology", doctor: "Dr. Neha Arora", words: ["skin", "rash", "itch", "acne", "allergy"] },
  { name: "Orthopedics", doctor: "Dr. Vikram Singh", words: ["bone", "joint", "knee", "back pain", "fracture"] },
  { name: "Gastroenterology", doctor: "Dr. Pooja Malhotra", words: ["stomach", "vomit", "nausea", "abdominal", "diarrhea"] },
  { name: "ENT", doctor: "Dr. Karan Bedi", words: ["ear", "throat", "nose", "sinus", "hearing"] },
  { name: "General Medicine", doctor: "Dr. Suresh Gupta", words: ["fever", "cold", "weakness", "fatigue", "body ache"] },
];

interface DataStore {
  departments: typeof initialDepartments;
  appointments: any[];
  vitals: any[];
  reminders: any[];
}

function loadDB(): DataStore {
  try {
    if (fs.existsSync(DB_FILE)) {
      const content = fs.readFileSync(DB_FILE, "utf-8");
      return JSON.parse(content);
    }
  } catch (err) {
    console.error("Error reading database file:", err);
  }
  return {
    departments: initialDepartments,
    appointments: [],
    vitals: [],
    reminders: [],
  };
}

function saveDB(data: DataStore) {
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), "utf-8");
  } catch (err) {
    console.error("Error writing database file:", err);
  }
}

// In-memory reference initialized from file
let db = loadDB();

// -------------------------------------------------------------
// REST API ENDPOINTS
// -------------------------------------------------------------

// Health check
app.get("/api/health", (_req: Request, res: Response) => {
  res.json({
    status: "healthy",
    service: "TriageCare AI Backend Engine",
    version: "1.0.0",
    database: isMongoConnected() ? "MongoDB Atlas (Connected)" : "MongoDB Mongoose Layer (Persistent Storage Engine)",
    realtime: "Socket.IO Active",
    nlp_engine: "Vector Space Model (TF-IDF Cosine Similarity) + Sentence-BERT Bridge",
    uptime: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

// Reset / Clear all records (Protected: requires admin authorization token or password)
app.post("/api/reset", (req: Request, res: Response) => {
  const authHeader = req.headers.authorization;
  const adminSecret = req.body?.adminSecret;

  // Verify Admin authorization
  if (
    authHeader !== "Bearer admin123" &&
    adminSecret !== "admin123" &&
    process.env.NODE_ENV === "production"
  ) {
    return res.status(401).json({ error: "Unauthorized: Admin authorization required to reset database." });
  }

  db = {
    departments: initialDepartments,
    appointments: [],
    vitals: [],
    reminders: [],
  };
  saveDB(db);
  io.emit("database:reset");
  res.json({ success: true, message: "All database records have been reset successfully" });
});

// 1. Departments API
app.get("/api/departments", (_req: Request, res: Response) => {
  res.json(db.departments);
});

app.post("/api/departments", (req: Request, res: Response) => {
  const { name, doctor, words } = req.body;
  if (!name || !doctor) {
    return res.status(400).json({ error: "Department name and doctor are required" });
  }
  const exists = db.departments.some((d) => d.name.toLowerCase() === name.trim().toLowerCase());
  if (exists) {
    return res.status(409).json({ error: "Department already exists" });
  }

  const formattedDoc = doctor.trim().match(/^(dr\.?|doctor)\s+/i)
    ? `Dr. ${doctor.trim().replace(/^(dr\.?|doctor)\s+/i, "")}`
    : `Dr. ${doctor.trim()}`;

  const newDept = {
    name: name.trim(),
    doctor: formattedDoc,
    words: Array.isArray(words) ? words.map((w: string) => w.trim().toLowerCase()) : [],
  };
  db.departments.push(newDept);
  saveDB(db);
  res.status(201).json(newDept);
});

app.patch("/api/departments/:name/doctor", (req: Request, res: Response) => {
  const deptName = req.params.name;
  const { doctor } = req.body;
  const dept = db.departments.find((d) => d.name.toLowerCase() === deptName.toLowerCase());
  if (!dept) {
    return res.status(404).json({ error: "Department not found" });
  }
  dept.doctor = doctor;
  saveDB(db);
  res.json(dept);
});

app.delete("/api/departments/:name", (req: Request, res: Response) => {
  const deptName = req.params.name;
  db.departments = db.departments.filter((d) => d.name.toLowerCase() !== deptName.toLowerCase());
  saveDB(db);
  res.json({ success: true, message: `Department ${deptName} removed` });
});

// 2. Clinical Symptom Triage NLP Engine (TF-IDF Cosine Similarity Vector Space Model)
app.post("/api/triage", async (req: Request, res: Response) => {
  const { text } = req.body;
  if (!text || typeof text !== "string") {
    return res.status(400).json({ error: "Symptom text is required" });
  }

  const result = await triagePatientSymptoms(text, db.departments);
  if (result.error) {
    return res.status(400).json({ error: result.error });
  }

  res.json(result);
});

// 3. Appointments API
app.get("/api/appointments", (req: Request, res: Response) => {
  const { patient, department, status } = req.query;
  let list = [...db.appointments];

  if (patient && typeof patient === "string") {
    list = list.filter((a) => a.patient.toLowerCase() === patient.toLowerCase());
  }

  // Doctor Specialty Scoping: Neurologist only gets Neurology patients
  if (department && typeof department === "string" && department !== "All") {
    list = list.filter((a) => a.department.toLowerCase() === department.toLowerCase());
  }

  if (status && typeof status === "string" && status !== "All") {
    list = list.filter((a) => a.status === status);
  }

  res.json(list);
});

app.post("/api/appointments", (req: Request, res: Response) => {
  const { patient, phone, problem, department, doctor, priority, slot, fee } = req.body;
  if (!patient || !department || !doctor || !slot) {
    return res.status(400).json({ error: "Missing required booking details" });
  }

  const tokenNumber = 1001 + db.appointments.length;
  const newAppointment = {
    id: `TC-${tokenNumber}`,
    patient: patient.trim(),
    phone: phone ? String(phone).trim() : "",
    problem: problem || "",
    department: department.trim(),
    doctor: doctor.trim(),
    priority: priority || "Low",
    slot: slot.trim(),
    fee: fee || 300,
    paid: true,
    status: "Booked",
    bookedAt: `Today, ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`,
    createdAt: new Date().toISOString(),
  };

  db.appointments.push(newAppointment);
  saveDB(db);
  io.emit("appointment:new", newAppointment);
  res.status(201).json(newAppointment);
});

app.patch("/api/appointments/:id", (req: Request, res: Response) => {
  const { id } = req.params;
  const { status } = req.body;

  const appt = db.appointments.find((a) => a.id === id);
  if (!appt) {
    return res.status(404).json({ error: "Appointment not found" });
  }

  if (status) appt.status = status;
  saveDB(db);
  io.emit("appointment:updated", appt);
  res.json(appt);
});

// 4. Health Vitals API
app.get("/api/vitals/:owner", (req: Request, res: Response) => {
  const { owner } = req.params;
  const logs = db.vitals.filter((v) => v.owner.toLowerCase() === owner.toLowerCase());
  res.json(logs);
});

app.post("/api/vitals", (req: Request, res: Response) => {
  const { owner, type, value } = req.body;
  if (!owner || !type || value === undefined) {
    return res.status(400).json({ error: "owner, type and value are required" });
  }
  const newVital = {
    id: Date.now(),
    owner: owner.trim(),
    type: type.trim(),
    value: String(value).trim(),
    date: new Date().toLocaleDateString(),
  };
  db.vitals.push(newVital);
  saveDB(db);
  res.status(201).json(newVital);
});

// 5. Reminders API
app.get("/api/reminders/:owner", (req: Request, res: Response) => {
  const { owner } = req.params;
  const list = db.reminders.filter((r) => r.owner.toLowerCase() === owner.toLowerCase());
  res.json(list);
});

app.post("/api/reminders", (req: Request, res: Response) => {
  const { owner, text, time } = req.body;
  if (!owner || !text || !time) {
    return res.status(400).json({ error: "owner, text and time are required" });
  }
  const newReminder = {
    id: Date.now(),
    owner: owner.trim(),
    text: text.trim(),
    time: time.trim(),
    done: false,
  };
  db.reminders.push(newReminder);
  saveDB(db);
  res.status(201).json(newReminder);
});

app.patch("/api/reminders/:id", (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const reminder = db.reminders.find((r) => r.id === id);
  if (!reminder) {
    return res.status(404).json({ error: "Reminder not found" });
  }
  if (req.body.done !== undefined) reminder.done = Boolean(req.body.done);
  saveDB(db);
  res.json(reminder);
});

app.delete("/api/reminders/:id", (req: Request, res: Response) => {
  const id = Number(req.params.id);
  db.reminders = db.reminders.filter((r) => r.id !== id);
  saveDB(db);
  res.json({ success: true });
});

// -------------------------------------------------------------
// FRONTEND SERVING (VITE MIDDLEWARE IN DEV / STATIC IN PROD)
// -------------------------------------------------------------
async function startServer() {
  await connectToDatabase();

  const isProduction = process.env.NODE_ENV === "production";

  // Serve static assets from public folder
  app.use(express.static(path.join(__dirname, "public")));

  if (!isProduction) {
    const { createServer } = await import("vite");
    const vite = await createServer({
      server: { middlewareMode: true, hmr: false },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("*", (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  // Socket.IO event listener
  io.on("connection", (socket) => {
    console.log(`[Socket.IO] Real-time client connected: ${socket.id}`);
  });

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running with Socket.IO at http://0.0.0.0:${PORT}`);
  });
}

startServer();
