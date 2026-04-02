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
    console.error("Erro na ligação à base de dados:");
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
      return res.status(400).json({ ok: false, error: "Código da sala em falta." });
    }

    if (typeof password !== "string") {
      return res.status(400).json({ ok: false, error: "Password inválida." });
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
    console.error("Erro ao criar sala:");
    console.error(error);

    const message =
      error instanceof Error ? error.message : "Erro interno ao criar sala.";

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
      return res.status(400).json({ ok: false, error: "Código da sala em falta." });
    }

    if (typeof password !== "string") {
      return res.status(400).json({ ok: false, error: "Password inválida." });
    }

    const room = await getRoomByCode(code);

    if (!room) {
      return res.status(404).json({
        ok: false,
        error: "Sala não encontrada.",
      });
    }

    const passwordOk = await verifyRoomPassword(room, password);

    if (!passwordOk) {
      return res.status(401).json({
        ok: false,
        error: "Password incorrecta.",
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
    console.error("Erro ao entrar na sala:");
    console.error(error);

    return res.status(500).json({
      ok: false,
      error: "Erro interno ao entrar na sala.",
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
    message: "Ligação WebSocket estabelecida.",
  });

  ws.on("message", async (data) => {
    
    try {
      const raw = data.toString();
      console.log("WS RECEBIDO:", raw);
      const parsed = JSON.parse(raw) as ClientWsMessage;

      if (parsed.type === "join_room") {
        const username = parsed.username?.trim();
        const roomCode = parsed.roomCode?.trim();
        const password = parsed.password ?? "";

        if (!isValidUsername(username)) {
          sendJson(ws, {
            type: "join_error",
            error: "Username inválido. Deve ter entre 1 e 32 caracteres.",
          });
          return;
        }

        const room = await getRoomByCode(roomCode);

        if (!room) {
          sendJson(ws, {
            type: "join_error",
            error: "Sala não encontrada.",
          });
          return;
        }

        const passwordOk = await verifyRoomPassword(room, password);

        if (!passwordOk) {
          sendJson(ws, {
            type: "join_error",
            error: "Password incorrecta.",
          });
          return;
        }

        if (roomHasUsername(room.id, username)) {
          sendJson(ws, {
            type: "join_error",
            error: "Esse username já está em uso nesta sala.",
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
          `${username} entrou na sala.`,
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
            error: "Ainda não entraste numa sala.",
          });
          return;
        }

        const content = parsed.content?.trim();

        if (!isValidMessageContent(content)) {
          sendJson(ws, {
            type: "error",
            error: "Mensagem inválida. Deve ter entre 1 e 10000 caracteres.",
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
            error: "Ainda não entraste numa sala.",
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
        error: "Tipo de mensagem desconhecido.",
      });
    } catch (error) {
      console.error("Erro ao tratar mensagem WebSocket:");
      console.error(error);

      sendJson(ws, {
        type: "error",
        error: "Erro ao processar mensagem.",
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
        `${session.username} saiu da sala.`,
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
      console.error("Erro ao fechar ligação WebSocket:");
      console.error(error);
    }
  });
});

server.listen(env.port, "0.0.0.0", () => {
  console.log(`Servidor a correr na porta ${env.port}`);
});