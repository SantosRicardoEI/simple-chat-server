export function normalizeRoomCode(code: string): string {
  return code.trim();
}

export function isValidRoomCode(code: string): boolean {
  return /^[A-Za-z0-9_-]{3,32}$/.test(code);
}

export function isValidUsername(username: string): boolean {
  const trimmed = username.trim();
  return trimmed.length >= 1 && trimmed.length <= 32;
}

export function isValidMessageContent(content: string): boolean {
  const trimmed = content.trim();
  return trimmed.length >= 1 && trimmed.length <= 10000;
}