// YouTube IFrame API types
// Based on https://developers.google.com/youtube/iframe_api_reference

// PlayerState constants
export const PlayerState = {
  UNSTARTED: -1,
  ENDED: 0,
  PLAYING: 1,
  PAUSED: 2,
  BUFFERING: 3,
  CUED: 5,
} as const;

export type PlayerStateType = typeof PlayerState[keyof typeof PlayerState];

export interface PlayerOptions {
  height?: string | number;
  width?: string | number;
  videoId?: string;
  playerVars?: PlayerVars;
  events?: PlayerEvents;
}

export interface PlayerVars {
  autoplay?: 0 | 1;
  cc_load_policy?: 0 | 1;
  color?: 'red' | 'white';
  controls?: 0 | 1 | 2;
  disablekb?: 0 | 1;
  enablejsapi?: 0 | 1;
  end?: number;
  fs?: 0 | 1;
  hl?: string;
  iv_load_policy?: 1 | 3;
  list?: string;
  listType?: 'playlist' | 'search' | 'user_uploads';
  loop?: 0 | 1;
  modestbranding?: 0 | 1;
  origin?: string;
  playlist?: string;
  playsinline?: 0 | 1;
  rel?: 0 | 1;
  start?: number;
  widget_referrer?: string;
}

export interface PlayerEvent {
  target: YouTubePlayer;
}

export interface OnStateChangeEvent extends PlayerEvent {
  data: PlayerStateType;
}

export interface OnPlaybackQualityChangeEvent extends PlayerEvent {
  data: string;
}

export interface OnPlaybackRateChangeEvent extends PlayerEvent {
  data: number;
}

export interface OnErrorEvent extends PlayerEvent {
  data: number;
}

export interface PlayerEvents {
  onReady?: (event: PlayerEvent) => void;
  onStateChange?: (event: OnStateChangeEvent) => void;
  onPlaybackQualityChange?: (event: OnPlaybackQualityChangeEvent) => void;
  onPlaybackRateChange?: (event: OnPlaybackRateChangeEvent) => void;
  onError?: (event: OnErrorEvent) => void;
  onApiChange?: (event: PlayerEvent) => void;
}

export interface YouTubePlayer {
  // Playback controls
  playVideo(): void;
  pauseVideo(): void;
  stopVideo(): void;
  seekTo(seconds: number, allowSeekAhead?: boolean): void;
  
  // Video info
  getCurrentTime(): number;
  getDuration(): number;
  getVideoUrl(): string;
  getVideoEmbedCode(): string;
  
  // Player state
  getPlayerState(): PlayerStateType;
  
  // Volume
  mute(): void;
  unMute(): void;
  isMuted(): boolean;
  setVolume(volume: number): void;
  getVolume(): number;
  
  // Playback rate
  setPlaybackRate(rate: number): void;
  getPlaybackRate(): number;
  getAvailablePlaybackRates(): number[];
  
  // Video loading
  cueVideoById(videoId: string, startSeconds?: number): void;
  loadVideoById(videoId: string, startSeconds?: number): void;
  cueVideoByUrl(mediaContentUrl: string, startSeconds?: number): void;
  loadVideoByUrl(mediaContentUrl: string, startSeconds?: number): void;
  
  // Player management
  destroy(): void;
  getIframe(): HTMLIFrameElement;
  
  // Size
  setSize(width: number, height: number): void;
}

// Global YT namespace type for window.YT
export interface YTNamespace {
  Player: new (elementId: string | HTMLElement, options: PlayerOptions) => YouTubePlayer;
  PlayerState: typeof PlayerState;
}

// Extend Window interface
declare global {
  interface Window {
    YT: YTNamespace;
    onYouTubeIframeAPIReady: () => void;
  }
}
