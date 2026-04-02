export interface JoinRoomPayload {
  type: "join_room";
  roomCode: string;
  username: string;
  password: string;
}

export interface ChatMessagePayload {
  type: "chat_message";
  content: string;
}

export interface ListUsersPayload {
  type: "list_users";
}

export type ClientWsMessage =
  | JoinRoomPayload
  | ChatMessagePayload
  | ListUsersPayload;