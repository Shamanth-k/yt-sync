import { useState, useCallback, useRef, useEffect } from 'react';
import type { RoomUser, ChatMessage, PlaybackState } from '@shared/types';
import type { PlayerStateType } from './types/youtube';
import { useWebSocket } from './hooks/useWebSocket';
import { useYouTubePlayer } from './hooks/useYouTubePlayer';
import { useSync } from './hooks/useSync';
import './App.css';

// Extract video ID from YouTube URL
function extractVideoId(input: string): string | null {
  // If it's already a video ID (11 characters)
  if (/^[a-zA-Z0-9_-]{11}$/.test(input)) {
    return input;
  }

  // Try to extract from URL
  const patterns = [
    /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/)([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/v\/([a-zA-Z0-9_-]{11})/,
  ];

  for (const pattern of patterns) {
    const match = input.match(pattern);
    if (match) {
      return match[1];
    }
  }

  return null;
}

function App() {
  // Room state
  const [roomId, setRoomId] = useState('');
  const [userName, setUserName] = useState('');
  const [inRoom, setInRoom] = useState(false);
  const [isHost, setIsHost] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [users, setUsers] = useState<RoomUser[]>([]);
  const [currentVideoId, setCurrentVideoId] = useState<string | null>(null);

  // Chat state
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const chatContainerRef = useRef<HTMLDivElement>(null);

  // Video input
  const [videoInput, setVideoInput] = useState('');

  // Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Array<{
    id: string;
    title: string;
    thumbnail: string;
    duration: string;
    channel: string;
  }>>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [showSearchResults, setShowSearchResults] = useState(false);

  // Error state
  const [error, setError] = useState<string | null>(null);

  // WebSocket connection state (separate from ws.isConnected for hook ordering)
  const [isWsConnected, setIsWsConnected] = useState(false);

  // Sync state refs (needed before player is created)
  const handleLocalStateChangeRef = useRef<(state: PlayerStateType) => void>(() => {});
  const sendPlayRef = useRef<(position: number) => void>(() => {});
  const sendPauseRef = useRef<(position: number) => void>(() => {});

  // YouTube player
  const {
    isReady: playerReady,
    loadVideo,
    play,
    pause,
    seekTo,
    getCurrentTime,
    isPlaying,
  } = useYouTubePlayer({
    containerId: 'youtube-player',
    onReady: () => {
      console.log('[App] YouTube player ready');
    },
    onStateChange: (state) => {
      // Forward to sync handler
      handleLocalStateChangeRef.current(state);
    },
    onError: (errorCode) => {
      console.error('[App] YouTube error:', errorCode);
      setError(`YouTube error: ${errorCode}`);
    },
  });

  // Move YouTube player to target container when entering room
  useEffect(() => {
    const playerElement = document.getElementById('youtube-player');
    const targetContainer = document.getElementById('player-target');
    
    if (inRoom && playerElement && targetContainer) {
      // Move player to the room's player wrapper
      targetContainer.insertBefore(playerElement, targetContainer.firstChild);
    }
  }, [inRoom]);

  // Sync logic
  const { handleServerSync, handleLocalStateChange } = useSync({
    isConnected: isWsConnected,
    inRoom,
    getCurrentTime,
    isPlaying,
    play,
    pause,
    seekTo,
    loadVideo,
    onSendPlay: (position) => sendPlayRef.current(position),
    onSendPause: (position) => sendPauseRef.current(position),
  });

  // Wire up the state change handler
  useEffect(() => {
    handleLocalStateChangeRef.current = handleLocalStateChange;
  }, [handleLocalStateChange]);

  // Handle sync state from server
  const onSyncState = useCallback((playback: PlaybackState, serverTime: number) => {
    if (playback.videoId !== currentVideoId) {
      setCurrentVideoId(playback.videoId);
    }
    handleServerSync(playback, serverTime);
  }, [currentVideoId, handleServerSync]);

  // WebSocket
  const ws = useWebSocket({
    onRoomJoined: ({ roomId, userId, isHost, users, playback }) => {
      console.log('[App] Joined room:', roomId, 'as', isHost ? 'host' : 'listener');
      setInRoom(true);
      setUserId(userId);
      setIsHost(isHost);
      setUsers(users);
      setError(null);

      // Apply initial playback state
      if (playback && playerReady) {
        setCurrentVideoId(playback.videoId);
        handleServerSync(playback, Date.now());
      }
    },
    onRoomError: (error) => {
      console.error('[App] Room error:', error);
      setError(error);
    },
    onUserJoined: (user) => {
      console.log('[App] User joined:', user.name);
      setUsers(prev => [...prev, user]);
    },
    onUserLeft: (leftUserId, userName) => {
      console.log('[App] User left:', userName);
      setUsers(prev => prev.filter(u => u.id !== leftUserId));
    },
    onSyncState,
    onChatMessage: (message) => {
      setChatMessages(prev => [...prev, message]);
    },
    onChatHistory: (messages) => {
      setChatMessages(messages);
    },
    onHostChanged: (newHostId, newHostName) => {
      console.log('[App] Host changed to:', newHostName);
      setIsHost(newHostId === userId);
      setUsers(prev => prev.map(u => ({
        ...u,
        isHost: u.id === newHostId,
      })));
    },
    onRoomClosed: (reason) => {
      console.log('[App] Room closed:', reason);
      setInRoom(false);
      setError(`Room closed: ${reason}`);
    },
  });

  // Connect WebSocket on mount and wire up refs
  useEffect(() => {
    ws.connect();
    return () => ws.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Track WebSocket connection state
  useEffect(() => {
    setIsWsConnected(ws.isConnected);
  }, [ws.isConnected]);

  // Wire up send functions
  useEffect(() => {
    sendPlayRef.current = ws.sendPlay;
    sendPauseRef.current = ws.sendPause;
  }, [ws.sendPlay, ws.sendPause]);

  // Auto-scroll chat
  useEffect(() => {
    if (chatContainerRef.current) {
      chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight;
    }
  }, [chatMessages]);

  // Join room handler
  const handleJoinRoom = useCallback(() => {
    if (!roomId.trim() || !userName.trim()) {
      setError('Please enter room ID and username');
      return;
    }
    ws.joinRoom(roomId.trim(), userName.trim());
  }, [roomId, userName, ws]);

  // Leave room handler
  const handleLeaveRoom = useCallback(() => {
    ws.leaveRoom();
    setInRoom(false);
    setIsHost(false);
    setUserId(null);
    setUsers([]);
    setChatMessages([]);
    setCurrentVideoId(null);
  }, [ws]);

  // Load video handler (any user can load)
  const handleLoadVideo = useCallback(() => {
    const videoId = extractVideoId(videoInput.trim());
    if (!videoId) {
      setError('Invalid YouTube URL or video ID');
      return;
    }

    setCurrentVideoId(videoId);
    loadVideo(videoId, 0);
    ws.sendVideoChange(videoId);
    setVideoInput('');
    setError(null);
  }, [videoInput, loadVideo, ws]);

  // Search YouTube handler
  const handleSearch = useCallback(async () => {
    if (!searchQuery.trim()) return;
    
    setIsSearching(true);
    setError(null);
    
    try {
      const apiUrl = import.meta.env.DEV ? 'http://localhost:3001' : '';
      const response = await fetch(`${apiUrl}/api/search?q=${encodeURIComponent(searchQuery.trim())}`);
      
      if (!response.ok) {
        throw new Error('Search failed');
      }
      
      const data = await response.json();
      setSearchResults(data.videos || []);
      setShowSearchResults(true);
    } catch (err) {
      console.error('[App] Search error:', err);
      setError('Failed to search. Please try again.');
      setSearchResults([]);
    } finally {
      setIsSearching(false);
    }
  }, [searchQuery]);

  // Select video from search results
  const handleSelectVideo = useCallback((videoId: string) => {
    console.log('[App] Selecting video:', videoId, 'playerReady:', playerReady);
    
    if (!playerReady) {
      setError('Player not ready. Please wait a moment and try again.');
      return;
    }
    
    setCurrentVideoId(videoId);
    loadVideo(videoId, 0);
    ws.sendVideoChange(videoId);
    setShowSearchResults(false);
    setSearchQuery('');
    setSearchResults([]);
    setError(null);
  }, [loadVideo, ws, playerReady]);

  // Send chat message
  const handleSendChat = useCallback(() => {
    if (!chatInput.trim()) return;
    ws.sendChatMessage(chatInput.trim());
    setChatInput('');
  }, [chatInput, ws]);

  // Handle Enter key in chat
  const handleChatKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendChat();
    }
  }, [handleSendChat]);

  // Always render the player container, show/hide based on room state
  return (
    <div className="app">
      {/* YouTube Player Container - always rendered for API initialization */}
      <div className={`player-container-global ${inRoom ? 'in-room' : 'hidden'}`}>
        <div id="youtube-player"></div>
      </div>

      {!inRoom ? (
        // Join screen
        <div className="join-container">
          <h1>YT-Sync</h1>
          <p>Listen to YouTube together in sync</p>
          
          {error && <div className="error">{error}</div>}
          
          <div className="join-form">
            <input
              type="text"
              placeholder="Room ID"
              value={roomId}
              onChange={(e) => setRoomId(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleJoinRoom()}
            />
            <input
              type="text"
              placeholder="Your Name"
              value={userName}
              onChange={(e) => setUserName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleJoinRoom()}
            />
            <button onClick={handleJoinRoom} disabled={!ws.isConnected}>
              {ws.isConnected ? 'Join Room' : 'Connecting...'}
            </button>
          </div>

          <div className="status">
            Status: {ws.isConnected ? '🟢 Connected' : '🔴 Disconnected'}
          </div>
        </div>
      ) : (
        // Room view
        <div className="room-container">
          {/* Header */}
          <header className="room-header">
            <h2>Room: {roomId}</h2>
            <span className="role-badge">{isHost ? '👑 Host' : '👤 Listener'}</span>
            <button onClick={handleLeaveRoom} className="leave-btn">Leave</button>
          </header>

          {error && <div className="error">{error}</div>}

          <div className="room-content">
            {/* Player Section */}
            <div className="player-section">
              {/* Video controls - available to all users */}
              <div className="video-controls">
                {/* Search input */}
                <div className="search-input">
                  <input
                    type="text"
                    placeholder="🔍 Search for a song..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                  />
                  <button onClick={handleSearch} disabled={isSearching}>
                    {isSearching ? 'Searching...' : 'Search'}
                  </button>
                </div>

                {/* Search Results */}
                {showSearchResults && searchResults.length > 0 && (
                  <div className="search-results">
                    <div className="search-results-header">
                      <span>Search Results</span>
                      <button 
                        className="close-results" 
                        onClick={() => setShowSearchResults(false)}
                      >
                        ✕
                      </button>
                    </div>
                    <ul className="results-list">
                      {searchResults.map((video) => (
                        <li 
                          key={video.id} 
                          className="result-item"
                          onClick={() => handleSelectVideo(video.id)}
                        >
                          <img 
                              src={video.thumbnail} 
                              alt={video.title}
                              className="result-thumbnail"
                            />
                            <div className="result-info">
                              <div className="result-title">{video.title}</div>
                              <div className="result-meta">
                                <span>{video.channel}</span>
                                <span>•</span>
                                <span>{video.duration}</span>
                              </div>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Direct URL input (collapsible) */}
                  <details className="url-input-section">
                    <summary>Or paste YouTube URL</summary>
                    <div className="video-input">
                      <input
                        type="text"
                        placeholder="YouTube URL or Video ID"
                        value={videoInput}
                        onChange={(e) => setVideoInput(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && handleLoadVideo()}
                      />
                      <button onClick={handleLoadVideo}>Load</button>
                    </div>
                  </details>
                </div>

              {/* YouTube Player Placeholder (actual player is in global container) */}
              <div className="player-wrapper" id="player-target">
                {!currentVideoId && (
                  <div className="player-placeholder">
                    Search for a song above to start
                  </div>
                )}
              </div>

              {/* Sync status */}
              {currentVideoId && (
                <div className="sync-status">
                  🔄 Synced with room
                </div>
              )}
            </div>

            {/* Sidebar */}
            <div className="sidebar">
              {/* Users list */}
              <div className="users-section">
                <h3>Users ({users.length})</h3>
                <ul className="users-list">
                  {users.map((user) => (
                    <li key={user.id} className={user.id === userId ? 'current-user' : ''}>
                      {user.isHost ? '👑 ' : ''}{user.name}
                      {user.id === userId && ' (you)'}
                    </li>
                  ))}
                </ul>
              </div>

              {/* Chat */}
              <div className="chat-section">
                <h3>Chat</h3>
                <div className="chat-messages" ref={chatContainerRef}>
                  {chatMessages.map((msg) => (
                    <div key={msg.id} className="chat-message">
                      <span className="chat-user">{msg.userName}:</span>
                      <span className="chat-content">{msg.content}</span>
                    </div>
                  ))}
                  {chatMessages.length === 0 && (
                    <div className="chat-empty">No messages yet</div>
                  )}
                </div>
                <div className="chat-input">
                  <input
                    type="text"
                    placeholder="Type a message..."
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    onKeyDown={handleChatKeyDown}
                  />
                  <button onClick={handleSendChat}>Send</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
