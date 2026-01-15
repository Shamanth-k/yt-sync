import type {
  RoomState,
  RoomUser,
  PlaybackState,
  ChatMessage,
  ClientMessage,
  ServerMessage,
} from '../../shared/types.ts';

// Re-export for convenience
export type { RoomState, RoomUser, PlaybackState, ChatMessage, ClientMessage, ServerMessage };

// Extended user with WebSocket reference
export interface ConnectedUser extends RoomUser {
  ws: import('ws').WebSocket;
}

// Extended room state with connected users
export interface ServerRoomState extends Omit<RoomState, 'users'> {
  users: Map<string, ConnectedUser>;
  chatHistory: ChatMessage[];
}

// Room manager state
export interface RoomManagerState {
  rooms: Map<string, ServerRoomState>;
  userToRoom: Map<string, string>; // userId -> roomId
}
