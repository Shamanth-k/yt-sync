// Shared types for YT-Sync application
// Used by both client and server

// ============= Message Types =============

export type ClientMessageType =
  | 'JOIN_ROOM'
  | 'LEAVE_ROOM'
  | 'PLAY'
  | 'PAUSE'
  | 'SEEK'
  | 'VIDEO_CHANGE'
  | 'CHAT_MESSAGE'
  | 'REQUEST_SYNC'
  | 'PING';

export type ServerMessageType =
  | 'ROOM_JOINED'
  | 'ROOM_ERROR'
  | 'USER_JOINED'
  | 'USER_LEFT'
  | 'SYNC_STATE'
  | 'CHAT_MESSAGE'
  | 'CHAT_HISTORY'
  | 'HOST_CHANGED'
  | 'ROOM_CLOSED'
  | 'PONG';

// ============= Playback State =============

export interface PlaybackState {
  videoId: string;
  isPlaying: boolean;
  position: number; // seconds into video
  timestamp: number; // server timestamp when state was captured
}

// ============= Room State =============

export interface RoomUser {
  id: string;
  name: string;
  isHost: boolean;
  joinedAt: number;
}

export interface RoomState {
  roomId: string;
  users: RoomUser[];
  hostId: string | null;
  playback: PlaybackState | null;
  createdAt: number;
}

// ============= Chat =============

export interface ChatMessage {
  id: string;
  roomId: string;
  userId: string;
  userName: string;
  content: string;
  timestamp: number;
}

// ============= Client -> Server Messages =============

export interface JoinRoomMessage {
  type: 'JOIN_ROOM';
  roomId: string;
  userName: string;
}

export interface LeaveRoomMessage {
  type: 'LEAVE_ROOM';
}

export interface PlayMessage {
  type: 'PLAY';
  position: number;
  timestamp: number;
}

export interface PauseMessage {
  type: 'PAUSE';
  position: number;
  timestamp: number;
}

export interface SeekMessage {
  type: 'SEEK';
  position: number;
  timestamp: number;
}

export interface VideoChangeMessage {
  type: 'VIDEO_CHANGE';
  videoId: string;
  timestamp: number;
}

export interface ChatSendMessage {
  type: 'CHAT_MESSAGE';
  content: string;
}

export interface RequestSyncMessage {
  type: 'REQUEST_SYNC';
}

export interface PingMessage {
  type: 'PING';
}

export type ClientMessage =
  | JoinRoomMessage
  | LeaveRoomMessage
  | PlayMessage
  | PauseMessage
  | SeekMessage
  | VideoChangeMessage
  | ChatSendMessage
  | RequestSyncMessage
  | PingMessage;

// ============= Server -> Client Messages =============

export interface RoomJoinedMessage {
  type: 'ROOM_JOINED';
  roomId: string;
  userId: string;
  isHost: boolean;
  users: RoomUser[];
  playback: PlaybackState | null;
}

export interface RoomErrorMessage {
  type: 'ROOM_ERROR';
  error: string;
}

export interface UserJoinedMessage {
  type: 'USER_JOINED';
  user: RoomUser;
}

export interface UserLeftMessage {
  type: 'USER_LEFT';
  userId: string;
  userName: string;
}

export interface SyncStateMessage {
  type: 'SYNC_STATE';
  playback: PlaybackState;
  serverTime: number;
}

export interface ChatReceiveMessage {
  type: 'CHAT_MESSAGE';
  message: ChatMessage;
}

export interface ChatHistoryMessage {
  type: 'CHAT_HISTORY';
  messages: ChatMessage[];
}

export interface HostChangedMessage {
  type: 'HOST_CHANGED';
  newHostId: string;
  newHostName: string;
}

export interface RoomClosedMessage {
  type: 'ROOM_CLOSED';
  reason: string;
}

export interface PongMessage {
  type: 'PONG';
}

export type ServerMessage =
  | RoomJoinedMessage
  | RoomErrorMessage
  | UserJoinedMessage
  | UserLeftMessage
  | SyncStateMessage
  | ChatReceiveMessage
  | ChatHistoryMessage
  | HostChangedMessage
  | RoomClosedMessage
  | PongMessage;

// ============= Constants =============

export const SYNC_CONSTANTS = {
  // Drift threshold in seconds before forcing a seek
  DRIFT_THRESHOLD: 2.0,
  // How often clients should check drift (ms)
  DRIFT_CHECK_INTERVAL: 1000,
  // How often server broadcasts sync state (ms)
  SYNC_BROADCAST_INTERVAL: 5000,
  // Maximum chat message length
  MAX_CHAT_LENGTH: 500,
  // Maximum users per room
  MAX_USERS_PER_ROOM: 50,
  // Room name max length
  MAX_ROOM_ID_LENGTH: 50,
  // User name max length
  MAX_USER_NAME_LENGTH: 30,
} as const;
