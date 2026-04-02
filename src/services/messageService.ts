import { pool } from "../db";
import { ChatMessage, MessageType } from "../types/chat";

export async function getRoomMessages(roomId: string): Promise<ChatMessage[]> {
  const result = await pool.query<ChatMessage>(
    `
    select id, room_id, username, content, type, created_at
    from public.messages
    where room_id = $1
    order by created_at asc, id asc
    `,
    [roomId]
  );

  return result.rows;
}

export async function insertMessage(
  roomId: string,
  username: string,
  content: string,
  type: MessageType = "chat"
): Promise<ChatMessage> {
  const result = await pool.query<ChatMessage>(
    `
    insert into public.messages (room_id, username, content, type)
    values ($1, $2, $3, $4)
    returning id, room_id, username, content, type, created_at
    `,
    [roomId, username, content, type]
  );

  return result.rows[0];
}