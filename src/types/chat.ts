export type MessageType = "chat" | "system";

export interface Room {
  id: string;
  code: string;
  password_hash: string | null;
  created_at: string;
  last_empty_at: string | null;
}

export interface ChatMessage {
  id: number;
  room_id: string;
  username: string;
  content: string;
  type: MessageType;
  created_at: string;
}

export interface CreateRoomInput {
  code: string;
  password: string;
}

export interface JoinRoomInput {
  code: string;
  password: string;
}