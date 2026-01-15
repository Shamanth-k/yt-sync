import { useRef, useCallback, useEffect } from 'react';
import type { PlaybackState } from '@shared/types';
import { SYNC_CONSTANTS } from '@shared/types';
import type { PlayerStateType } from '../types/youtube';
import { PlayerState } from '../types/youtube';

interface UseSyncOptions {
  isConnected: boolean;
  inRoom: boolean;
  getCurrentTime: () => number;
  isPlaying: () => boolean;
  play: () => void;
  pause: () => void;
  seekTo: (seconds: number) => void;
  loadVideo: (videoId: string, startSeconds?: number) => void;
  onSendPlay: (position: number) => void;
  onSendPause: (position: number) => void;
}

interface UseSyncReturn {
  handleServerSync: (playback: PlaybackState, serverTime: number) => void;
  handleLocalStateChange: (state: PlayerStateType) => void;
}

export function useSync({
  isConnected,
  inRoom,
  getCurrentTime,
  isPlaying,
  play,
  pause,
  seekTo,
  loadVideo,
  onSendPlay,
  onSendPause,
}: UseSyncOptions): UseSyncReturn {
  const lastSyncRef = useRef<PlaybackState | null>(null);
  const currentVideoIdRef = useRef<string | null>(null);
  const ignoringLocalEventsRef = useRef(false);
  const seekingRef = useRef(false);

  // Calculate expected position based on server state and elapsed time
  const calculateExpectedPosition = useCallback((playback: PlaybackState, serverTime: number): number => {
    if (!playback.isPlaying) {
      return playback.position;
    }
    // Account for time elapsed since server sent the state
    const elapsed = (Date.now() - serverTime) / 1000;
    return playback.position + elapsed;
  }, []);

  // Handle sync state from server
  const handleServerSync = useCallback((playback: PlaybackState, serverTime: number) => {
    console.log('[Sync] Received sync state:', playback, 'serverTime:', serverTime);
    lastSyncRef.current = playback;

    // Temporarily ignore local events while we sync
    ignoringLocalEventsRef.current = true;

    // Handle video change
    if (playback.videoId !== currentVideoIdRef.current) {
      console.log('[Sync] Loading new video:', playback.videoId);
      currentVideoIdRef.current = playback.videoId;
      const startPosition = calculateExpectedPosition(playback, serverTime);
      loadVideo(playback.videoId, startPosition);
      
      // Wait for video to load before trying to sync play state
      setTimeout(() => {
        if (playback.isPlaying) {
          play();
        }
        ignoringLocalEventsRef.current = false;
      }, 1000);
      return;
    }

    const expectedPosition = calculateExpectedPosition(playback, serverTime);
    const currentPosition = getCurrentTime();
    const drift = Math.abs(currentPosition - expectedPosition);

    console.log(`[Sync] Expected: ${expectedPosition.toFixed(2)}s, Current: ${currentPosition.toFixed(2)}s, Drift: ${drift.toFixed(2)}s`);

    // Correct drift if it exceeds threshold
    if (drift > SYNC_CONSTANTS.DRIFT_THRESHOLD) {
      console.log(`[Sync] Drift ${drift.toFixed(2)}s exceeds threshold, seeking...`);
      seekingRef.current = true;
      seekTo(expectedPosition);
      
      // Give time for seek to complete
      setTimeout(() => {
        seekingRef.current = false;
      }, 500);
    }

    // Sync play/pause state
    const currentlyPlaying = isPlaying();
    if (playback.isPlaying && !currentlyPlaying) {
      console.log('[Sync] Server says play, starting playback');
      play();
    } else if (!playback.isPlaying && currentlyPlaying) {
      console.log('[Sync] Server says pause, pausing playback');
      pause();
    }

    // Re-enable local event handling
    setTimeout(() => {
      ignoringLocalEventsRef.current = false;
    }, 100);
  }, [calculateExpectedPosition, getCurrentTime, isPlaying, loadVideo, pause, play, seekTo]);

  // Handle local player state changes (any user sends these to server for sync)
  const handleLocalStateChange = useCallback((state: PlayerStateType) => {
    // Ignore if we're syncing or not connected/in room
    if (ignoringLocalEventsRef.current || !isConnected || !inRoom) {
      return;
    }

    // Ignore buffering and seeking states
    if (state === PlayerState.BUFFERING || seekingRef.current) {
      return;
    }

    const currentPosition = getCurrentTime();

    switch (state) {
      case PlayerState.PLAYING:
        console.log('[Sync] Play at', currentPosition);
        onSendPlay(currentPosition);
        break;

      case PlayerState.PAUSED:
        console.log('[Sync] Pause at', currentPosition);
        onSendPause(currentPosition);
        break;

      case PlayerState.ENDED:
        console.log('[Sync] Video ended');
        onSendPause(currentPosition);
        break;
    }
  }, [isConnected, inRoom, getCurrentTime, onSendPlay, onSendPause]);

  // Periodic drift check for all users
  useEffect(() => {
    const interval = setInterval(() => {
      const lastSync = lastSyncRef.current;
      if (!lastSync || !lastSync.isPlaying) return;

      const currentPosition = getCurrentTime();
      if (currentPosition === 0) return; // Video not loaded yet

      // Calculate expected position
      const elapsed = (Date.now() - lastSync.timestamp) / 1000;
      const expectedPosition = lastSync.position + elapsed;
      const drift = Math.abs(currentPosition - expectedPosition);

      if (drift > SYNC_CONSTANTS.DRIFT_THRESHOLD && !seekingRef.current) {
        console.log(`[Sync] Drift check: ${drift.toFixed(2)}s, correcting...`);
        seekingRef.current = true;
        seekTo(expectedPosition);
        setTimeout(() => {
          seekingRef.current = false;
        }, 500);
      }
    }, SYNC_CONSTANTS.DRIFT_CHECK_INTERVAL);

    return () => clearInterval(interval);
  }, [getCurrentTime, seekTo]);

  return {
    handleServerSync,
    handleLocalStateChange,
  };
}
