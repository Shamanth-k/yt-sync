import { useEffect, useRef, useCallback, useState } from 'react';
import type {
  ClientMessage,
  ServerMessage,
  RoomUser,
  PlaybackState,
  ChatMessage,
} from '@shared/types';

interface UseWebSocketOptions {
  onRoomJoined?: (data: {
    roomId: string;
    userId: string;
    isHost: boolean;
    users: RoomUser[];
    playback: PlaybackState | null;
  }) => void;
  onRoomError?: (error: string) => void;
  onUserJoined?: (user: RoomUser) => void;
  onUserLeft?: (userId: string, userName: string) => void;
  onSyncState?: (playback: PlaybackState, serverTime: number) => void;
  onChatMessage?: (message: ChatMessage) => void;
  onChatHistory?: (messages: ChatMessage[]) => void;
  onHostChanged?: (newHostId: string, newHostName: string) => void;
  onRoomClosed?: (reason: string) => void;
}

interface UseWebSocketReturn {
  isConnected: boolean;
  connect: () => void;
  disconnect: () => void;
  joinRoom: (roomId: string, userName: string) => void;
  leaveRoom: () => void;
  sendPlay: (position: number) => void;
  sendPause: (position: number) => void;
  sendSeek: (position: number) => void;
  sendVideoChange: (videoId: string) => void;
  sendChatMessage: (content: string) => void;
  requestSync: () => void;
}

export function useWebSocket(options: UseWebSocketOptions): UseWebSocketReturn {
  const wsRef = useRef<WebSocket | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const reconnectTimeoutRef = useRef<number | null>(null);
  const reconnectAttemptsRef = useRef(0);
  const maxReconnectAttempts = 5;

  // Store callbacks in refs
  const optionsRef = useRef(options);
  useEffect(() => {
    optionsRef.current = options;
  }, [options]);

  const handleMessage = useCallback((event: MessageEvent) => {
    try {
      const message: ServerMessage = JSON.parse(event.data);
      const opts = optionsRef.current;

      switch (message.type) {
        case 'ROOM_JOINED':
          opts.onRoomJoined?.({
            roomId: message.roomId,
            userId: message.userId,
            isHost: message.isHost,
            users: message.users,
            playback: message.playback,
          });
          break;

        case 'ROOM_ERROR':
          opts.onRoomError?.(message.error);
          break;

        case 'USER_JOINED':
          opts.onUserJoined?.(message.user);
          break;

        case 'USER_LEFT':
          opts.onUserLeft?.(message.userId, message.userName);
          break;

        case 'SYNC_STATE':
          opts.onSyncState?.(message.playback, message.serverTime);
          break;

        case 'CHAT_MESSAGE':
          opts.onChatMessage?.(message.message);
          break;

        case 'CHAT_HISTORY':
          opts.onChatHistory?.(message.messages);
          break;

        case 'HOST_CHANGED':
          opts.onHostChanged?.(message.newHostId, message.newHostName);
          break;

        case 'ROOM_CLOSED':
          opts.onRoomClosed?.(message.reason);
          break;
      }
    } catch (error) {
      console.error('[WS] Failed to parse message:', error);
    }
  }, []);

  // Store handleMessage in a ref so connect doesn't need to depend on it
  const handleMessageRef = useRef(handleMessage);
  useEffect(() => {
    handleMessageRef.current = handleMessage;
  }, [handleMessage]);

  const connect = useCallback(() => {
    // Check if already connected or connecting
    if (wsRef.current) {
      const state = wsRef.current.readyState;
      if (state === WebSocket.OPEN || state === WebSocket.CONNECTING) {
        return;
      }
      // Clean up old connection
      wsRef.current = null;
    }

    // Determine WebSocket URL
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const host = import.meta.env.DEV ? 'localhost:3001' : window.location.host;
    const url = `${protocol}//${host}`;

    console.log('[WS] Connecting to', url);
    
    try {
      const ws = new WebSocket(url);

      ws.onopen = () => {
        console.log('[WS] Connected');
        setIsConnected(true);
        reconnectAttemptsRef.current = 0;
      };

      ws.onclose = () => {
        console.log('[WS] Disconnected');
        setIsConnected(false);
        wsRef.current = null;

        // Auto-reconnect with backoff
        if (reconnectAttemptsRef.current < maxReconnectAttempts) {
          const delay = Math.min(1000 * Math.pow(2, reconnectAttemptsRef.current), 30000);
          console.log(`[WS] Reconnecting in ${delay}ms...`);
          reconnectTimeoutRef.current = window.setTimeout(() => {
            reconnectAttemptsRef.current++;
            connect();
          }, delay);
        }
      };

      ws.onerror = (error) => {
        console.error('[WS] Error:', error);
      };

      ws.onmessage = (event) => handleMessageRef.current(event);

      wsRef.current = ws;
    } catch (error) {
      console.error('[WS] Failed to create WebSocket:', error);
    }
  }, []);

  const disconnect = useCallback(() => {
    if (reconnectTimeoutRef.current) {
      clearTimeout(reconnectTimeoutRef.current);
      reconnectTimeoutRef.current = null;
    }
    reconnectAttemptsRef.current = maxReconnectAttempts; // Prevent auto-reconnect
    wsRef.current?.close();
    wsRef.current = null;
    setIsConnected(false);
  }, []);

  const send = useCallback((message: ClientMessage) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(message));
    } else {
      console.warn('[WS] Cannot send - not connected');
    }
  }, []);

  const joinRoom = useCallback((roomId: string, userName: string) => {
    send({ type: 'JOIN_ROOM', roomId, userName });
  }, [send]);

  const leaveRoom = useCallback(() => {
    send({ type: 'LEAVE_ROOM' });
  }, [send]);

  const sendPlay = useCallback((position: number) => {
    send({ type: 'PLAY', position, timestamp: Date.now() });
  }, [send]);

  const sendPause = useCallback((position: number) => {
    send({ type: 'PAUSE', position, timestamp: Date.now() });
  }, [send]);

  const sendSeek = useCallback((position: number) => {
    send({ type: 'SEEK', position, timestamp: Date.now() });
  }, [send]);

  const sendVideoChange = useCallback((videoId: string) => {
    send({ type: 'VIDEO_CHANGE', videoId, timestamp: Date.now() });
  }, [send]);

  const sendChatMessage = useCallback((content: string) => {
    send({ type: 'CHAT_MESSAGE', content });
  }, [send]);

  const requestSync = useCallback(() => {
    send({ type: 'REQUEST_SYNC' });
  }, [send]);

  const sendPing = useCallback(() => {
    send({ type: 'PING' });
  }, [send]);

  // Heartbeat ping to keep connection alive
  useEffect(() => {
    const pingInterval = setInterval(() => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        sendPing();
      }
    }, 25000); // Send ping every 25 seconds

    return () => clearInterval(pingInterval);
  }, [sendPing]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
      wsRef.current?.close();
    };
  }, []);

  return {
    isConnected,
    connect,
    disconnect,
    joinRoom,
    leaveRoom,
    sendPlay,
    sendPause,
    sendSeek,
    sendVideoChange,
    sendChatMessage,
    requestSync,
  };
}
