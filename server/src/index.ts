import express from "express";
import { WebSocketServer, WebSocket } from "ws";
import cors from "cors";
import playDl from "play-dl";
import type { ClientMessage } from "../../shared/types.ts";
import {
  joinRoom,
  leaveRoom,
  handlePlay,
  handlePause,
  handleSeek,
  handleVideoChange,
  handleChatMessage,
  handleRequestSync,
} from "./roomManager.js";
import { initDatabase, createTables, closeDatabase, cleanupOldData } from "./database.js";

const PORT = process.env.PORT || 3001;

// Initialize database (optional - runs without if DATABASE_URL not set)
const dbPool = initDatabase();
if (dbPool) {
  createTables().then(() => {
    console.log('[Server] Database tables ready');
  });
  
  // Run cleanup every hour
  setInterval(() => cleanupOldData(7), 60 * 60 * 1000);
}

const app = express();
app.use(cors());
app.use(express.json());

// Health check endpoint
app.get("/health", (_req, res) => {
  res.json({ status: "ok", timestamp: Date.now() });
});

// Server time endpoint (for client time sync)
app.get("/time", (_req, res) => {
  res.json({ serverTime: Date.now() });
});

// YouTube search endpoint
app.get("/api/search", async (req, res) => {
  const query = req.query.q as string;
  
  if (!query || query.trim().length === 0) {
    res.status(400).json({ error: "Search query is required" });
    return;
  }

  try {
    const results = await playDl.search(query, { limit: 10, source: { youtube: "video" } });
    
    const videos = results.map((video) => ({
      id: video.id,
      title: video.title,
      thumbnail: video.thumbnails?.[0]?.url || "",
      duration: video.durationRaw || "0:00",
      channel: video.channel?.name || "Unknown",
    }));

    res.json({ videos });
  } catch (error) {
    console.error("[Search] Error:", error);
    res.status(500).json({ error: "Search failed" });
  }
});

const server = app.listen(PORT, () => {
  console.log(`[Server] HTTP server listening on port ${PORT}`);
});

const wss = new WebSocketServer({ server });

console.log(`[Server] WebSocket server ready`);

wss.on("connection", (ws: WebSocket) => {
  console.log("[WS] New connection");

  ws.on("message", (data) => {
    try {
      const message: ClientMessage = JSON.parse(data.toString());
      handleMessage(ws, message);
    } catch (error) {
      console.error("[WS] Failed to parse message:", error);
    }
  });

  ws.on("close", () => {
    console.log("[WS] Connection closed");
    leaveRoom(ws);
  });

  ws.on("error", (error) => {
    console.error("[WS] Error:", error);
    leaveRoom(ws);
  });
});

function handleMessage(ws: WebSocket, message: ClientMessage): void {
  switch (message.type) {
    case "JOIN_ROOM":
      const result = joinRoom(ws, message.roomId, message.userName);
      if (!result.success) {
        ws.send(JSON.stringify({ type: "ROOM_ERROR", error: result.error }));
      }
      break;

    case "LEAVE_ROOM":
      leaveRoom(ws);
      break;

    case "PLAY":
      handlePlay(ws, message.position, message.timestamp);
      break;

    case "PAUSE":
      handlePause(ws, message.position, message.timestamp);
      break;

    case "SEEK":
      handleSeek(ws, message.position, message.timestamp);
      break;

    case "VIDEO_CHANGE":
      handleVideoChange(ws, message.videoId, message.timestamp);
      break;

    case "CHAT_MESSAGE":
      handleChatMessage(ws, message.content);
      break;

    case "REQUEST_SYNC":
      handleRequestSync(ws);
      break;

    case "PING":
      // Respond with PONG to keep connection alive
      ws.send(JSON.stringify({ type: "PONG" }));
      break;

    default:
      console.warn("[WS] Unknown message type:", (message as any).type);
  }
}

// Graceful shutdown
process.on("SIGTERM", async () => {
  console.log("[Server] SIGTERM received, shutting down...");
  wss.close();
  server.close();
  await closeDatabase();
  process.exit(0);
});

process.on("SIGINT", async () => {
  console.log("[Server] SIGINT received, shutting down...");
  wss.close();
  server.close();
  await closeDatabase();
  process.exit(0);
});
