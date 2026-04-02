import bcrypt from "bcryptjs";
import { pool } from "../db";
import { normalizeRoomCode, isValidRoomCode } from "../utils/validation";
import { Room } from "../types/chat";

export async function getRoomByCode(code: string): Promise<Room | null> {
  const normalizedCode = normalizeRoomCode(code);

  const result = await pool.query<Room>(
    `
    select id, code, password_hash, created_at, last_empty_at
    from public.rooms
    where code = $1
    `,
    [normalizedCode]
  );

  return result.rows[0] ?? null;
}

export async function createRoom(code: string, password: string): Promise<Room> {
  const normalizedCode = normalizeRoomCode(code);

  if (!isValidRoomCode(normalizedCode)) {
    throw new Error("Código de sala inválido. Usa 3 a 32 caracteres: letras, números, _ ou -");
  }

  const existing = await getRoomByCode(normalizedCode);
  if (existing) {
    throw new Error("Esse código de sala já existe.");
  }

  const passwordHash =
    password.trim() === "" ? null : await bcrypt.hash(password, 10);

  const result = await pool.query<Room>(
    `
    insert into public.rooms (code, password_hash)
    values ($1, $2)
    returning id, code, password_hash, created_at, last_empty_at
    `,
    [normalizedCode, passwordHash]
  );

  return result.rows[0];
}

export async function verifyRoomPassword(
  room: Room,
  password: string
): Promise<boolean> {
  if (!room.password_hash) {
    return password.trim() === "";
  }

  return bcrypt.compare(password, room.password_hash);
}

export async function markRoomActive(roomId: string): Promise<void> {
  await pool.query(
    `
    update public.rooms
    set last_empty_at = null
    where id = $1
    `,
    [roomId]
  );
}

export async function markRoomEmpty(roomId: string): Promise<void> {
  await pool.query(
    `
    update public.rooms
    set last_empty_at = now()
    where id = $1
    `,
    [roomId]
  );
}