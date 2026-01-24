# YT-Sync

A free, real-time "listen together" web app using the YouTube IFrame Player API. Multiple users can join a room, watch/listen to the same video in sync, and chat.

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                        Client (Vite + React + TS)           │
│  ┌─────────────────┐  ┌──────────────┐  ┌───────────────┐  │
│  │ YouTube IFrame  │  │  WebSocket   │  │     Sync      │  │
│  │    Player API   │  │    Client    │  │     Logic     │  │
│  └─────────────────┘  └──────────────┘  └───────────────┘  │
└───────────────────────────────┬─────────────────────────────┘
                                │ WebSocket
                                │
┌───────────────────────────────┴─────────────────────────────┐
│                   Server (Node.js + Express + ws)           │
│  ┌─────────────────┐  ┌──────────────┐  ┌───────────────┐  │
│  │  Room Manager   │  │   WebSocket  │  │   Database    │  │
│  │  (In-Memory)    │  │    Server    │  │   (Optional)  │  │
│  └─────────────────┘  └──────────────┘  └───────────────┘  │
└───────────────────────────────┬─────────────────────────────┘
                                │
                    ┌───────────┴───────────┐
                    │  PostgreSQL (Neon)    │
                    │  - Chat persistence   │
                    │  - Room metadata      │
                    └───────────────────────┘
```

## Sync Model

### Host-Listener Architecture
- **First user** to join a room becomes the **host**
- Only the host can control playback (play, pause, seek, change video)
- Listeners receive sync state and adjust their players accordingly
- If host disconnects, the next user is automatically promoted to host

### Timeline Convergence
Sync is based on **timeline position**, not audio streaming:

1. Host performs action (play/pause/seek) → Client sends event with `position` + `timestamp`
2. Server receives event → Updates authoritative room state → Broadcasts `SYNC_STATE` to all clients
3. Clients receive sync state → Calculate expected position → Correct drift if needed

### Drift Correction
```
Expected Position = server.position + ((now - serverTime) / 1000)
Drift = |currentPosition - expectedPosition|

If drift > DRIFT_THRESHOLD (2 seconds):
    Seek to expected position
```

## Features (MVP)

- ✅ Join room by ID (creates room if doesn't exist)
- ✅ Shared playback sync (host controls, listeners sync)
- ✅ Text chat via same WebSocket connection
- ✅ Late join resync (new users receive current state)
- ✅ Host disconnect handling (automatic promotion)
- ✅ Chat persistence (optional, with PostgreSQL)

## Explicit Exclusions

- ❌ No perfect sync claims (best-effort within 2s threshold)
- ❌ No audio redistribution (each client plays from YouTube directly)
- ❌ No UI polish (logic-first approach)
- ❌ No queues, reactions, or voice chat
- ❌ No serverless or Socket.IO (raw WebSocket only)

## Project Structure

```
yt-sync/
├── client/                 # Vite + React + TypeScript
│   ├── src/
│   │   ├── hooks/
│   │   │   ├── useYouTubePlayer.ts   # YouTube IFrame API wrapper
│   │   │   ├── useWebSocket.ts       # WebSocket client
│   │   │   └── useSync.ts            # Sync logic & drift correction
│   │   ├── types/
│   │   │   └── youtube.d.ts          # YouTube API types
│   │   ├── App.tsx                   # Main application
│   │   └── App.css                   # Minimal styles
│   └── vite.config.ts
│
├── server/                 # Node.js + Express + ws
│   └── src/
│       ├── index.ts                  # HTTP & WebSocket server
│       ├── roomManager.ts            # Room & user management
│       ├── database.ts               # PostgreSQL (optional)
│       └── types.ts                  # Server-side types
│
└── shared/                 # Shared TypeScript types
    └── types.ts                      # Message types, constants
```

## Quick Start

### Prerequisites
- Node.js 18+
- npm or yarn

### Installation

```bash
# Install server dependencies
cd server
npm install

# Install client dependencies
cd ../client
npm install
```

### Running (Development)

**Terminal 1 - Server:**
```bash
cd server
npm run dev
```

**Terminal 2 - Client:**
```bash
cd client
npm run dev
```

Open http://localhost:5173 in multiple browser tabs to test sync.

### Database (Optional)

For chat persistence, set up a free PostgreSQL database on [Neon](https://neon.tech):

1. Create a free Neon account and database
2. Copy the connection string
3. Set environment variable:

```bash
# server/.env (create this file)
DATABASE_URL=postgresql://user:pass@host/dbname?sslmode=require
```

The server works without a database - chat will be in-memory only.

## Protocol

### Client → Server Messages

| Type | Description | Payload |
|------|-------------|---------|
| `JOIN_ROOM` | Join/create room | `{ roomId, userName }` |
| `LEAVE_ROOM` | Leave current room | - |
| `PLAY` | Host starts playback | `{ position, timestamp }` |
| `PAUSE` | Host pauses playback | `{ position, timestamp }` |
| `SEEK` | Host seeks to position | `{ position, timestamp }` |
| `VIDEO_CHANGE` | Host changes video | `{ videoId, timestamp }` |
| `CHAT_MESSAGE` | Send chat message | `{ content }` |
| `REQUEST_SYNC` | Request current state | - |

### Server → Client Messages

| Type | Description | Payload |
|------|-------------|---------|
| `ROOM_JOINED` | Successfully joined | `{ roomId, userId, isHost, users, playback }` |
| `ROOM_ERROR` | Join failed | `{ error }` |
| `USER_JOINED` | Another user joined | `{ user }` |
| `USER_LEFT` | Another user left | `{ userId, userName }` |
| `SYNC_STATE` | Authoritative playback state | `{ playback, serverTime }` |
| `CHAT_MESSAGE` | New chat message | `{ message }` |
| `CHAT_HISTORY` | Previous messages | `{ messages }` |
| `HOST_CHANGED` | New host promoted | `{ newHostId, newHostName }` |
| `ROOM_CLOSED` | Room was closed | `{ reason }` |

## Configuration

### Sync Constants (shared/types.ts)

```typescript
SYNC_CONSTANTS = {
  DRIFT_THRESHOLD: 2.0,        // Seconds before forcing seek
  DRIFT_CHECK_INTERVAL: 1000,  // Check drift every N ms
  SYNC_BROADCAST_INTERVAL: 5000, // Server broadcasts every N ms
  MAX_CHAT_LENGTH: 500,
  MAX_USERS_PER_ROOM: 50,
  MAX_ROOM_ID_LENGTH: 50,
  MAX_USER_NAME_LENGTH: 30,
}
```

## Constraints & Limitations

### YouTube IFrame API
- Requires embeddable videos (some videos are restricted)
- No access to raw audio/video streams
- Playback controlled via JavaScript API
- Each client plays independently from YouTube CDN

### Sync Accuracy
- **Best-effort sync**, not frame-accurate
- Typically within 0-2 seconds
- Network latency affects sync precision
- Buffering may cause temporary desync

### Scalability
- In-memory room state (no horizontal scaling)
- Single server instance
- Suitable for small to medium rooms (~50 users)


## Contributing

## Contributing

We welcome contributions of all kinds! Please see [CONTRIBUTING.md](CONTRIBUTING.md) for detailed guidelines.

### How to Contribute

1. **Fork the repository** and create your branch from `main`.
2. **Clone your fork** and set up the project locally (see above for setup instructions).
3. **Make your changes** with clear, descriptive commit messages.
4. **Test your changes** locally before submitting.
5. **Open a Pull Request** with a clear description of your changes and why they are needed.

### Areas to Contribute

- **Bug Fixes:** Help us squash bugs and improve stability.
- **Features:** Suggest and implement new features.
- **Documentation:** Improve or expand documentation for users and developers.
- **Testing:** Add or improve test coverage.
- **Performance:** Optimize code for better performance.

### Code Style

- Use consistent formatting (TypeScript, Prettier, ESLint rules apply).
- Write clear, maintainable code and comments where necessary.
- Keep pull requests focused and minimal.

### Reporting Issues

If you find a bug or have a feature request, please [open an issue](https://github.com/your-repo/yt-sync/issues) with:
- A clear title and description
- Steps to reproduce (if applicable)
- Screenshots or logs (if helpful)

### Community

- Be respectful and constructive in all interactions.
- Follow the [Code of Conduct](CODE_OF_CONDUCT.md) (if available).

---

Happy coding! 🚀
