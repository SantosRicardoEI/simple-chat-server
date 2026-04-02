import { WebSocket } from "ws";

export interface ClientSession {
  ws: WebSocket;
  username: string;
  roomId: string;
  roomCode: string;
}

const roomConnections = new Map<string, Map<WebSocket, ClientSession>>();

export function addClientToRoom(session: ClientSession): void {
  const existingRoom = roomConnections.get(session.roomId);

  if (!existingRoom) {
    const newRoom = new Map<WebSocket, ClientSession>();
    newRoom.set(session.ws, session);
    roomConnections.set(session.roomId, newRoom);
    return;
  }

  existingRoom.set(session.ws, session);
}

export function removeClientFromRoom(ws: WebSocket): ClientSession | null {
  for (const [roomId, clients] of roomConnections.entries()) {
    if (clients.has(ws)) {
      const session = clients.get(ws) ?? null;
      clients.delete(ws);

      if (clients.size === 0) {
        roomConnections.delete(roomId);
      }

      return session;
    }
  }

  return null;
}

export function getClientSession(ws: WebSocket): ClientSession | null {
  for (const clients of roomConnections.values()) {
    const session = clients.get(ws);
    if (session) {
      return session;
    }
  }

  return null;
}

export function roomHasUsername(roomId: string, username: string): boolean {
  const clients = roomConnections.get(roomId);
  if (!clients) {
    return false;
  }

  for (const session of clients.values()) {
    if (session.username.toLowerCase() === username.toLowerCase()) {
      return true;
    }
  }

  return false;
}

export function getRoomClientCount(roomId: string): number {
  const clients = roomConnections.get(roomId);
  return clients ? clients.size : 0;
}

export function getRoomUsernames(roomId: string): string[] {
  const clients = roomConnections.get(roomId);
  if (!clients) {
    return [];
  }

  return Array.from(clients.values())
    .map((session) => session.username)
    .sort((a, b) => a.localeCompare(b));
}

export function broadcastToRoom(roomId: string, payload: unknown): void {
  const clients = roomConnections.get(roomId);
  if (!clients) {
    return;
  }

  const message = JSON.stringify(payload);

  for (const session of clients.values()) {
    if (session.ws.readyState === WebSocket.OPEN) {
      session.ws.send(message);
    }
  }
}