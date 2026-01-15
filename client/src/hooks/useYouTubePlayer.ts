import { useEffect, useRef, useState, useCallback } from 'react';
import type { YouTubePlayer, PlayerStateType } from '../types/youtube';
import { PlayerState } from '../types/youtube';

interface UseYouTubePlayerOptions {
  containerId: string;
  onReady?: () => void;
  onStateChange?: (state: PlayerStateType) => void;
  onError?: (error: number) => void;
}

interface UseYouTubePlayerReturn {
  player: YouTubePlayer | null;
  isReady: boolean;
  loadVideo: (videoId: string, startSeconds?: number) => void;
  play: () => void;
  pause: () => void;
  seekTo: (seconds: number) => void;
  getCurrentTime: () => number;
  getPlayerState: () => PlayerStateType | null;
  isPlaying: () => boolean;
}

// Track API loading state globally
let apiLoaded = false;
let apiLoading = false;
const apiReadyCallbacks: (() => void)[] = [];

function loadYouTubeAPI(): Promise<void> {
  return new Promise((resolve) => {
    if (apiLoaded) {
      resolve();
      return;
    }

    apiReadyCallbacks.push(resolve);

    if (apiLoading) {
      return;
    }

    apiLoading = true;

    // Define the callback before loading the script
    window.onYouTubeIframeAPIReady = () => {
      apiLoaded = true;
      apiLoading = false;
      apiReadyCallbacks.forEach(cb => cb());
      apiReadyCallbacks.length = 0;
    };

    // Load the YouTube IFrame API script
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    document.body.appendChild(script);
  });
}

export function useYouTubePlayer({
  containerId,
  onReady,
  onStateChange,
  onError,
}: UseYouTubePlayerOptions): UseYouTubePlayerReturn {
  const playerRef = useRef<YouTubePlayer | null>(null);
  const [isReady, setIsReady] = useState(false);
  
  // Store callbacks in refs to avoid recreating player
  const onReadyRef = useRef(onReady);
  const onStateChangeRef = useRef(onStateChange);
  const onErrorRef = useRef(onError);

  useEffect(() => {
    onReadyRef.current = onReady;
    onStateChangeRef.current = onStateChange;
    onErrorRef.current = onError;
  }, [onReady, onStateChange, onError]);

  useEffect(() => {
    let mounted = true;

    async function initPlayer() {
      await loadYouTubeAPI();

      if (!mounted) return;

      // Check if container exists
      const container = document.getElementById(containerId);
      if (!container) {
        console.error(`[YouTube] Container ${containerId} not found`);
        return;
      }

      // Create player
      playerRef.current = new window.YT.Player(containerId, {
        height: '100%',
        width: '100%',
        playerVars: {
          autoplay: 0,
          controls: 1,
          disablekb: 0, // Allow keyboard controls for host
          enablejsapi: 1,
          modestbranding: 1,
          playsinline: 1,
          rel: 0,
          // Note: origin param causes postMessage warnings on localhost but is needed for production
          ...(window.location.hostname !== 'localhost' && { origin: window.location.origin }),
        },
        events: {
          onReady: () => {
            if (mounted) {
              setIsReady(true);
              onReadyRef.current?.();
            }
          },
          onStateChange: (event) => {
            if (mounted) {
              onStateChangeRef.current?.(event.data);
            }
          },
          onError: (event) => {
            console.error('[YouTube] Player error:', event.data);
            if (mounted) {
              onErrorRef.current?.(event.data);
            }
          },
        },
      });
    }

    initPlayer();

    return () => {
      mounted = false;
      if (playerRef.current) {
        try {
          playerRef.current.destroy();
        } catch (e) {
          // Player may already be destroyed
        }
        playerRef.current = null;
      }
    };
  }, [containerId]);

  const loadVideo = useCallback((videoId: string, startSeconds?: number) => {
    console.log('[YouTube] loadVideo called:', { videoId, startSeconds, isReady, hasPlayer: !!playerRef.current });
    if (playerRef.current && isReady) {
      playerRef.current.loadVideoById(videoId, startSeconds);
    } else {
      console.warn('[YouTube] Cannot load video - player not ready');
    }
  }, [isReady]);

  const play = useCallback(() => {
    if (playerRef.current && isReady) {
      playerRef.current.playVideo();
    }
  }, [isReady]);

  const pause = useCallback(() => {
    if (playerRef.current && isReady) {
      playerRef.current.pauseVideo();
    }
  }, [isReady]);

  const seekTo = useCallback((seconds: number) => {
    if (playerRef.current && isReady) {
      playerRef.current.seekTo(seconds, true);
    }
  }, [isReady]);

  const getCurrentTime = useCallback((): number => {
    if (playerRef.current && isReady) {
      return playerRef.current.getCurrentTime();
    }
    return 0;
  }, [isReady]);

  const getPlayerState = useCallback((): PlayerStateType | null => {
    if (playerRef.current && isReady) {
      return playerRef.current.getPlayerState();
    }
    return null;
  }, [isReady]);

  const isPlaying = useCallback((): boolean => {
    const state = getPlayerState();
    return state === PlayerState.PLAYING;
  }, [getPlayerState]);

  return {
    player: playerRef.current,
    isReady,
    loadVideo,
    play,
    pause,
    seekTo,
    getCurrentTime,
    getPlayerState,
    isPlaying,
  };
}
