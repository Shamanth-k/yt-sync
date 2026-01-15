import type { WebSocket } from 'ws';
import type { ServerRoomState, ConnectedUser, ChatMessage } from './types.ts';
import type { 
  ServerMessage, 
  RoomJoinedMessage, 
  UserJoinedMessage, 
  UserLeftMessage, 
  SyncStateMessage,
  HostChangedMessage,
  RoomClosedMessage,
  ChatReceiveMessage,
  ChatHistoryMessage,
  RoomUser,
} from '../../shared/types.ts';
import { SYNC_CONSTANTS } from '../../shared/types.js';
import { saveChatMessage } from './database.js';

// Generate unique IDs
export function generateId(): string {
  return Math.random().toString(36).substring(2, 15) + Date.now().toString(36);
}

// Room storage
const rooms = new Map<string, ServerRoomState>();
const userToRoom = new Map<string, string>();
const wsToUser = new Map<WebSocket, string>();

// Send message to a specific WebSocket
function send(ws: WebSocket, message: ServerMessage): void {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(message));
  }
}

// Broadcast to all users in a room
function broadcast(roomId: string, message: ServerMessage, excludeUserId?: string): void {
  const room = rooms.get(roomId);
  if (!room) return;
  
  for (const [userId, user] of room.users) {
    if (userId !== excludeUserId) {
      send(user.ws, message);
    }
  }
}

// Get public user info (without ws reference)
function toPublicUser(user: ConnectedUser): RoomUser {
  return {
    id: user.id,
    name: user.name,
    isHost: user.isHost,
    joinedAt: user.joinedAt,
  };
}

// ============= Room Operations =============

export function joinRoom(
  ws: WebSocket,
  roomId: string,
  userName: string
): { success: boolean; error?: string } {
  // Validate inputs
  if (!roomId || roomId.length > SYNC_CONSTANTS.MAX_ROOM_ID_LENGTH) {
    return { success: false, error: 'Invalid room ID' };
  }
  if (!userName || userName.length > SYNC_CONSTANTS.MAX_USER_NAME_LENGTH) {
    return { success: false, error: 'Invalid user name' };
  }

  // Check if user already in a room
  const existingUserId = wsToUser.get(ws);
  if (existingUserId) {
    leaveRoom(ws);
  }

  // Get or create room
  let room = rooms.get(roomId);
  const isNewRoom = !room;
  
  if (!room) {
    room = {
      roomId,
      users: new Map(),
      hostId: null,
      playback: null,
      createdAt: Date.now(),
      chatHistory: [],
    };
    rooms.set(roomId, room);
    console.log(`[Room] Created room: ${roomId}`);
  }

  // Check room capacity
  if (room.users.size >= SYNC_CONSTANTS.MAX_USERS_PER_ROOM) {
    return { success: false, error: 'Room is full' };
  }

  // Create user
  const userId = generateId();
  const isHost = room.users.size === 0; // First user is host
  
  const user: ConnectedUser = {
    id: userId,
    name: userName,
    isHost,
    joinedAt: Date.now(),
    ws,
  };

  // Add user to room
  room.users.set(userId, user);
  userToRoom.set(userId, roomId);
  wsToUser.set(ws, userId);

  if (isHost) {
    room.hostId = userId;
  }

  console.log(`[Room] User ${userName} (${userId}) joined ${roomId} as ${isHost ? 'host' : 'listener'}`);

  // Send join confirmation to user
  const joinedMessage: RoomJoinedMessage = {
    type: 'ROOM_JOINED',
    roomId,
    userId,
    isHost,
    users: Array.from(room.users.values()).map(toPublicUser),
    playback: room.playback,
  };
  send(ws, joinedMessage);

  // Send chat history to new user
  if (room.chatHistory.length > 0) {
    const historyMessage: ChatHistoryMessage = {
      type: 'CHAT_HISTORY',
      messages: room.chatHistory.slice(-100), // Last 100 messages
    };
    send(ws, historyMessage);
  }

  // Notify other users
  if (!isNewRoom) {
    const userJoinedMessage: UserJoinedMessage = {
      type: 'USER_JOINED',
      user: toPublicUser(user),
    };
    broadcast(roomId, userJoinedMessage, userId);
  }

  // Send current sync state to late joiner
  if (room.playback && !isHost) {
    const syncMessage: SyncStateMessage = {
      type: 'SYNC_STATE',
      playback: room.playback,
      serverTime: Date.now(),
    };
    send(ws, syncMessage);
  }

  return { success: true };
}

export function leaveRoom(ws: WebSocket): void {
  const userId = wsToUser.get(ws);
  if (!userId) return;

  const roomId = userToRoom.get(userId);
  if (!roomId) return;

  const room = rooms.get(roomId);
  if (!room) return;

  const user = room.users.get(userId);
  if (!user) return;

  const wasHost = user.isHost;
  const userName = user.name;

  // Remove user
  room.users.delete(userId);
  userToRoom.delete(userId);
  wsToUser.delete(ws);

  console.log(`[Room] User ${userName} (${userId}) left ${roomId}`);

  // If room is empty, delete it
  if (room.users.size === 0) {
    rooms.delete(roomId);
    console.log(`[Room] Deleted empty room: ${roomId}`);
    return;
  }

  // Notify other users
  const leftMessage: UserLeftMessage = {
    type: 'USER_LEFT',
    userId,
    userName,
  };
  broadcast(roomId, leftMessage);

  // Handle host disconnect - promote next user
  if (wasHost) {
    const newHost = room.users.values().next().value as ConnectedUser;
    if (newHost) {
      newHost.isHost = true;
      room.hostId = newHost.id;

      const hostChangedMessage: HostChangedMessage = {
        type: 'HOST_CHANGED',
        newHostId: newHost.id,
        newHostName: newHost.name,
      };
      broadcast(roomId, hostChangedMessage);
      console.log(`[Room] New host in ${roomId}: ${newHost.name} (${newHost.id})`);
    }
  }
}

// ============= Playback Operations =============

export function handlePlay(ws: WebSocket, position: number, timestamp: number): void {
  const { room, user } = getUserAndRoom(ws);
  if (!room || !user) return;

  // Any user can control playback
  if (!room.playback) return;

  // Calculate adjusted position based on time elapsed since client sent event
  const elapsed = (Date.now() - timestamp) / 1000;
  const adjustedPosition = position + elapsed;

  room.playback.isPlaying = true;
  room.playback.position = adjustedPosition;
  room.playback.timestamp = Date.now();

  broadcastSyncState(room);
  console.log(`[Playback] ${room.roomId} - ${user.name} played at ${adjustedPosition.toFixed(2)}s`);
}

export function handlePause(ws: WebSocket, position: number, timestamp: number): void {
  const { room, user } = getUserAndRoom(ws);
  if (!room || !user) return;

  // Any user can control playback
  if (!room.playback) return;

  room.playback.isPlaying = false;
  room.playback.position = position;
  room.playback.timestamp = Date.now();

  broadcastSyncState(room);
  console.log(`[Playback] ${room.roomId} - ${user.name} paused at ${position.toFixed(2)}s`);
}

export function handleSeek(ws: WebSocket, position: number, timestamp: number): void {
  const { room, user } = getUserAndRoom(ws);
  if (!room || !user) return;

  // Any user can control playback
  if (!room.playback) return;

  room.playback.position = position;
  room.playback.timestamp = Date.now();

  broadcastSyncState(room);
  console.log(`[Playback] ${room.roomId} - ${user.name} seeked to ${position.toFixed(2)}s`);
}

export function handleVideoChange(ws: WebSocket, videoId: string, timestamp: number): void {
  const { room, user } = getUserAndRoom(ws);
  if (!room || !user) return;

  // Any user can change video
  room.playback = {
    videoId,
    isPlaying: false,
    position: 0,
    timestamp: Date.now(),
  };

  broadcastSyncState(room);
  console.log(`[Playback] ${room.roomId} - Video changed to ${videoId}`);
}

export function handleRequestSync(ws: WebSocket): void {
  const { room, user } = getUserAndRoom(ws);
  if (!room || !user) return;

  if (room.playback) {
    const syncMessage: SyncStateMessage = {
      type: 'SYNC_STATE',
      playback: room.playback,
      serverTime: Date.now(),
    };
    send(user.ws, syncMessage);
  }
}

function broadcastSyncState(room: ServerRoomState): void {
  if (!room.playback) return;

  const syncMessage: SyncStateMessage = {
    type: 'SYNC_STATE',
    playback: room.playback,
    serverTime: Date.now(),
  };
  broadcast(room.roomId, syncMessage);
}

// ============= Chat Operations =============

export function handleChatMessage(ws: WebSocket, content: string): void {
  const { room, user } = getUserAndRoom(ws);
  if (!room || !user) return;

  // Validate content
  if (!content || content.length === 0) return;
  const trimmedContent = content.substring(0, SYNC_CONSTANTS.MAX_CHAT_LENGTH);

  const chatMessage: ChatMessage = {
    id: generateId(),
    roomId: room.roomId,
    userId: user.id,
    userName: user.name,
    content: trimmedContent,
    timestamp: Date.now(),
  };

  // Store in memory (keep last 100)
  room.chatHistory.push(chatMessage);
  if (room.chatHistory.length > 100) {
    room.chatHistory.shift();
  }

  // Persist to database (async, don't wait)
  saveChatMessage(chatMessage).catch((err: Error) => 
    console.error('[Chat] Failed to persist message:', err)
  );

  // Broadcast to all users
  const chatReceiveMessage: ChatReceiveMessage = {
    type: 'CHAT_MESSAGE',
    message: chatMessage,
  };
  broadcast(room.roomId, chatReceiveMessage);

  console.log(`[Chat] ${room.roomId} - ${user.name}: ${trimmedContent.substring(0, 50)}...`);
}

// ============= Helpers =============

function getUserAndRoom(ws: WebSocket): { room: ServerRoomState | null; user: ConnectedUser | null } {
  const userId = wsToUser.get(ws);
  if (!userId) return { room: null, user: null };

  const roomId = userToRoom.get(userId);
  if (!roomId) return { room: null, user: null };

  const room = rooms.get(roomId);
  if (!room) return { room: null, user: null };

  const user = room.users.get(userId);
  if (!user) return { room: null, user: null };

  return { room, user };
}

// Periodic sync broadcast (for drift correction)
setInterval(() => {
  for (const room of rooms.values()) {
    if (room.playback && room.playback.isPlaying) {
      // Update position based on elapsed time
      const elapsed = (Date.now() - room.playback.timestamp) / 1000;
      room.playback.position += elapsed;
      room.playback.timestamp = Date.now();
      
      broadcastSyncState(room);
    }
  }
}, SYNC_CONSTANTS.SYNC_BROADCAST_INTERVAL);

// Debug: Log room stats every minute
setInterval(() => {
  console.log(`[Stats] Active rooms: ${rooms.size}, Total users: ${userToRoom.size}`);
}, 60000);
