import { Pool } from 'pg';
import type { ChatMessage } from '../../shared/types.ts';

// Database connection pool
// Uses environment variable DATABASE_URL for Neon PostgreSQL
let pool: Pool | null = null;

export function initDatabase(): Pool | null {
  const connectionString = process.env.DATABASE_URL;
  
  if (!connectionString) {
    console.log('[DB] DATABASE_URL not set - running without persistence');
    return null;
  }

  pool = new Pool({
    connectionString,
    ssl: {
      rejectUnauthorized: false, // Required for Neon
    },
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  });

  pool.on('error', (err) => {
    console.error('[DB] Unexpected error on idle client:', err);
  });

  console.log('[DB] Database pool initialized');
  return pool;
}

// Initialize tables if they don't exist
export async function createTables(): Promise<void> {
  if (!pool) return;

  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS rooms (
        id VARCHAR(50) PRIMARY KEY,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        last_activity TIMESTAMPTZ DEFAULT NOW()
      );
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS chat_messages (
        id VARCHAR(50) PRIMARY KEY,
        room_id VARCHAR(50) NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
        user_id VARCHAR(50) NOT NULL,
        user_name VARCHAR(30) NOT NULL,
        content TEXT NOT NULL,
        timestamp BIGINT NOT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_chat_room_timestamp 
      ON chat_messages(room_id, timestamp DESC);
    `);

    console.log('[DB] Tables created/verified');
  } catch (error) {
    console.error('[DB] Failed to create tables:', error);
  }
}

// ============= Room Operations =============

export async function ensureRoomExists(roomId: string): Promise<void> {
  if (!pool) return;

  try {
    await pool.query(`
      INSERT INTO rooms (id) VALUES ($1)
      ON CONFLICT (id) DO UPDATE SET last_activity = NOW();
    `, [roomId]);
  } catch (error) {
    console.error('[DB] Failed to ensure room exists:', error);
  }
}

export async function updateRoomActivity(roomId: string): Promise<void> {
  if (!pool) return;

  try {
    await pool.query(`
      UPDATE rooms SET last_activity = NOW() WHERE id = $1;
    `, [roomId]);
  } catch (error) {
    console.error('[DB] Failed to update room activity:', error);
  }
}

// ============= Chat Operations =============

export async function saveChatMessage(message: ChatMessage): Promise<void> {
  if (!pool) return;

  try {
    // Ensure room exists first
    await ensureRoomExists(message.roomId);
    
    await pool.query(`
      INSERT INTO chat_messages (id, room_id, user_id, user_name, content, timestamp)
      VALUES ($1, $2, $3, $4, $5, $6);
    `, [
      message.id,
      message.roomId,
      message.userId,
      message.userName,
      message.content,
      message.timestamp,
    ]);
  } catch (error) {
    console.error('[DB] Failed to save chat message:', error);
  }
}

export async function getChatHistory(roomId: string, limit: number = 100): Promise<ChatMessage[]> {
  if (!pool) return [];

  try {
    const result = await pool.query(`
      SELECT id, room_id, user_id, user_name, content, timestamp
      FROM chat_messages
      WHERE room_id = $1
      ORDER BY timestamp DESC
      LIMIT $2;
    `, [roomId, limit]);

    return result.rows.map(row => ({
      id: row.id,
      roomId: row.room_id,
      userId: row.user_id,
      userName: row.user_name,
      content: row.content,
      timestamp: parseInt(row.timestamp, 10),
    })).reverse(); // Reverse to get chronological order
  } catch (error) {
    console.error('[DB] Failed to get chat history:', error);
    return [];
  }
}

// ============= Cleanup Operations =============

// Clean up old rooms and messages (run periodically)
export async function cleanupOldData(daysOld: number = 7): Promise<void> {
  if (!pool) return;

  try {
    const result = await pool.query(`
      DELETE FROM rooms 
      WHERE last_activity < NOW() - INTERVAL '${daysOld} days'
      RETURNING id;
    `);
    
    if (result.rowCount && result.rowCount > 0) {
      console.log(`[DB] Cleaned up ${result.rowCount} old rooms`);
    }
  } catch (error) {
    console.error('[DB] Failed to cleanup old data:', error);
  }
}

// Close database connections
export async function closeDatabase(): Promise<void> {
  if (pool) {
    await pool.end();
    console.log('[DB] Database pool closed');
  }
}

// Check if database is available
export function isDatabaseAvailable(): boolean {
  return pool !== null;
}
