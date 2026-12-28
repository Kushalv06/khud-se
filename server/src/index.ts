import "dotenv/config";
import http from "http";
import express, { type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import mongoose from "mongoose";
import { authRouter } from "./routes/auth";
import { voiceRouter } from "./routes/voice";
import { goalsRouter, sessionsRouter } from "./routes/goals";
import { receiptsRouter } from "./routes/receipts";
import { metricsRouter } from "./routes/metrics";
import { createLiveSttWebSocketServer } from "./ws/liveStt";
import { createDebateWebSocketServer } from "./ws/debate";

const app = express();
app.set("trust proxy", 1);
const port = Number(process.env.PORT) || 4000;
const mongoUri = process.env.MONGODB_URI;
const allowedOrigins = (process.env.CLIENT_ORIGIN ?? "http://localhost:5173")
  .split(",")
  .map((origin) => origin.trim())
  .filter((origin) => origin.length > 0);

app.use(
  cors({
    origin: allowedOrigins.length > 0 ? allowedOrigins : "http://localhost:5173",
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "x-voice-consent",
      "x-voice-language",
      "x-file-name",
    ],
  })
);
app.use(express.json());

app.get("/api/health", (_req: Request, res: Response) => {
  const dbStatus =
    mongoose.connection.readyState === 1 ? "connected" : "disconnected";
  res.json({ ok: true, db: dbStatus });
});

app.use("/api/auth", authRouter);
app.use("/api/voice", voiceRouter);
app.use("/api/goals", goalsRouter);
app.use("/api/sessions", sessionsRouter);
app.use("/api/receipts", receiptsRouter);
app.use("/api/metrics", metricsRouter);

app.use((_req: Request, res: Response) => {
  res.status(404).json({ error: "Route not found" });
});

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (
    typeof err === "object" &&
    err !== null &&
    "type" in err &&
    (err as { type?: unknown }).type === "entity.too.large"
  ) {
    res.status(413).json({ error: "Uploaded file exceeds the allowed size limit" });
    return;
  }

  if (
    err instanceof SyntaxError &&
    typeof err === "object" &&
    err !== null &&
    "body" in err
  ) {
    res.status(400).json({ error: "Invalid JSON body" });
    return;
  }

  console.error("Unhandled error:", err);
  res.status(500).json({ error: "Internal server error" });
});

async function start(): Promise<void> {
  if (mongoUri) {
    try {
      await mongoose.connect(mongoUri);
      console.log("MongoDB connected");
    } catch (err) {
      console.error("MongoDB connection failed:", err);
    }
  } else {
    console.warn("MONGODB_URI is not set; starting with database disconnected");
  }

  const server = http.createServer(app);
  const liveSttWss = createLiveSttWebSocketServer();
  const debateWss = createDebateWebSocketServer();

  server.on("upgrade", (req, socket, head) => {
    let pathname = "/";
    try {
      pathname = new URL(req.url ?? "/", "http://localhost").pathname;
    } catch {
      socket.destroy();
      return;
    }

    if (pathname === "/ws/live-stt") {
      liveSttWss.handleUpgrade(req, socket, head, (ws) => {
        liveSttWss.emit("connection", ws, req);
      });
    } else if (pathname === "/ws/debate") {
      debateWss.handleUpgrade(req, socket, head, (ws) => {
        debateWss.emit("connection", ws, req);
      });
    } else {
      socket.destroy();
    }
  });

  server.listen(port, () => {
    console.log(`Server listening on http://localhost:${port}`);
  });
}

void start();

