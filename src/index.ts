import express from "express";
import http from "http";
import { WebSocketServer, WebSocket } from "ws";
import { env } from "./config/env";
import { pool } from "./db";
import {
  createRoom,
  getRoomByCode,
  markRoomActive,
  markRoomEmpty,
  verifyRoomPassword,
} from "./services/roomService";
import { getRoomMessages, insertMessage } from "./services/messageService";
import {
  addClientToRoom,
  broadcastToRoom,
  getClientSession,
  getRoomClientCount,
  getRoomUsernames,
  removeClientFromRoom,
  roomHasUsername,
} from "./ws/roomConnections";
import { ClientWsMessage } from "./ws/protocol";
import { isValidMessageContent, isValidUsername } from "./utils/validation";
import cors from "cors";

const app = express();

app.use(
  cors({
    origin: "*",
    methods: ["GET", "POST"],
  })
);

app.use(express.json());

app.get("/health", async (_req, res) => {
  try {
    const result = await pool.query("select 1 as ok");
    res.status(200).json({ ok: true, db: result.rows[0] });
  } catch (error) {
    console.error("Database connection error:");
    console.error(error);
    res.status(500).json({ ok: false });
  }
});

app.post("/rooms/create", async (req, res) => {
  try {
    const { code, password } = req.body as {
      code?: string;
      password?: string;
    };

    if (typeof code !== "string") {
      return res.status(400).json({ ok: false, error: "Room code is required." });
    }

    if (typeof password !== "string") {
      return res.status(400).json({ ok: false, error: "Invalid password." });
    }

    const room = await createRoom(code, password);

    return res.status(201).json({
      ok: true,
      room: {
        id: room.id,
        code: room.code,
        created_at: room.created_at,
      },
      messages: [],
    });
  } catch (error) {
    console.error("Error creating room:");
    console.error(error);

    const message =
      error instanceof Error ? error.message : "Internal error while creating room.";

    return res.status(400).json({
      ok: false,
      error: message,
    });
  }
});

app.post("/rooms/join", async (req, res) => {
  try {
    const { code, password } = req.body as {
      code?: string;
      password?: string;
    };

    if (typeof code !== "string") {
      return res.status(400).json({ ok: false, error: "Room code is required." });
    }

    if (typeof password !== "string") {
      return res.status(400).json({ ok: false, error: "Invalid password." });
    }

    const room = await getRoomByCode(code);

    if (!room) {
      return res.status(404).json({
        ok: false,
        error: "Room not found.",
      });
    }

    const passwordOk = await verifyRoomPassword(room, password);

    if (!passwordOk) {
      return res.status(401).json({
        ok: false,
        error: "Incorrect password.",
      });
    }

    await markRoomActive(room.id);

    const messages = await getRoomMessages(room.id);

    return res.status(200).json({
      ok: true,
      room: {
        id: room.id,
        code: room.code,
        created_at: room.created_at,
      },
      messages,
    });
  } catch (error) {
    console.error("Error joining room:");
    console.error(error);

    return res.status(500).json({
      ok: false,
      error: "Internal error while joining room.",
    });
  }
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

function sendJson(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

wss.on("connection", (ws) => {
  sendJson(ws, {
    type: "system",
    message: "WebSocket connection established.",
  });

  ws.on("message", async (data) => {
    try {
      const raw = data.toString();
      console.log("WS RECEIVED:", raw);
      const parsed = JSON.parse(raw) as ClientWsMessage;

      if (parsed.type === "join_room") {
        const username = parsed.username?.trim();
        const roomCode = parsed.roomCode?.trim();
        const password = parsed.password ?? "";

        if (!isValidUsername(username)) {
          sendJson(ws, {
            type: "join_error",
            error: "Invalid username. It must be between 1 and 32 characters.",
          });
          return;
        }

        const room = await getRoomByCode(roomCode);

        if (!room) {
          sendJson(ws, {
            type: "join_error",
            error: "Room not found.",
          });
          return;
        }

        const passwordOk = await verifyRoomPassword(room, password);

        if (!passwordOk) {
          sendJson(ws, {
            type: "join_error",
            error: "Incorrect password.",
          });
          return;
        }

        if (roomHasUsername(room.id, username)) {
          sendJson(ws, {
            type: "join_error",
            error: "That username is already in use in this room.",
          });
          return;
        }

        await markRoomActive(room.id);

        addClientToRoom({
          ws,
          username,
          roomId: room.id,
          roomCode: room.code,
        });

        sendJson(ws, {
          type: "join_success",
          room: {
            id: room.id,
            code: room.code,
            created_at: room.created_at,
          },
        });

        const systemMessage = await insertMessage(
          room.id,
          username,
          `${username} joined the room.`,
          "system"
        );

        broadcastToRoom(room.id, {
          type: "new_message",
          message: systemMessage,
        });

        return;
      }

      if (parsed.type === "chat_message") {
        const session = getClientSession(ws);

        if (!session) {
          sendJson(ws, {
            type: "error",
            error: "You have not joined a room yet.",
          });
          return;
        }

        const content = parsed.content?.trim();

        if (!isValidMessageContent(content)) {
          sendJson(ws, {
            type: "error",
            error: "Invalid message. It must be between 1 and 10000 characters.",
          });
          return;
        }

        const newMessage = await insertMessage(
          session.roomId,
          session.username,
          content,
          "chat"
        );

        broadcastToRoom(session.roomId, {
          type: "new_message",
          message: newMessage,
        });

        return;
      }

      if (parsed.type === "list_users") {
        const session = getClientSession(ws);

        if (!session) {
          sendJson(ws, {
            type: "error",
            error: "You have not joined a room yet.",
          });
          return;
        }

        const usernames = getRoomUsernames(session.roomId);

        sendJson(ws, {
          type: "users_list",
          users: usernames,
        });

        return;
      }

      sendJson(ws, {
        type: "error",
        error: "Unknown message type.",
      });
    } catch (error) {
      console.error("Error handling WebSocket message:");
      console.error(error);

      sendJson(ws, {
        type: "error",
        error: "Error processing message.",
      });
    }
  });

  ws.on("close", async () => {
    try {
      const session = removeClientFromRoom(ws);

      if (!session) {
        return;
      }

      const systemMessage = await insertMessage(
        session.roomId,
        session.username,
        `${session.username} left the room.`,
        "system"
      );

      broadcastToRoom(session.roomId, {
        type: "new_message",
        message: systemMessage,
      });

      const remaining = getRoomClientCount(session.roomId);
      if (remaining === 0) {
        await markRoomEmpty(session.roomId);
      }
    } catch (error) {
      console.error("Error closing WebSocket connection:");
      console.error(error);
    }
  });
});

server.listen(env.port, "0.0.0.0", () => {
  console.log(`Server running on port ${env.port}`);
});