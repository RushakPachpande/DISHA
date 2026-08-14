type YoutubePlayer = {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  destroy: () => void;
};

type YoutubeNamespace = {
  Player: new (
    element: HTMLElement | string,
    options: {
      videoId: string;
      width?: string | number;
      height?: string | number;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (event: { target: YoutubePlayer }) => void;
        onStateChange?: (event: { data: number; target: YoutubePlayer }) => void;
        onError?: () => void;
      };
    },
  ) => YoutubePlayer;
  PlayerState: {
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
    CUED: number;
  };
};

type YoutubeWindow = Window & {
  YT?: YoutubeNamespace;
  onYouTubeIframeAPIReady?: () => void;
};

let youtubeApiPromise: Promise<YoutubeNamespace> | null = null;

export function loadYoutubeApi(): Promise<YoutubeNamespace> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('YouTube API is not available'));
  }
  const win = window as YoutubeWindow;
  if (win.YT?.Player) return Promise.resolve(win.YT);
  if (youtubeApiPromise) return youtubeApiPromise;

  youtubeApiPromise = new Promise((resolve, reject) => {
    const previous = win.onYouTubeIframeAPIReady;
    win.onYouTubeIframeAPIReady = () => {
      previous?.();
      if (win.YT?.Player) resolve(win.YT);
      else reject(new Error('YouTube API failed to load'));
    };

    const src = 'https://www.youtube.com/iframe_api';
    if (!document.querySelector(`script[src="${src}"]`)) {
      const script = document.createElement('script');
      script.src = src;
      script.async = true;
      script.onerror = () => {
        youtubeApiPromise = null;
        reject(new Error('YouTube API failed to load'));
      };
      document.head.appendChild(script);
    }

    if (win.YT?.Player) resolve(win.YT);
  });

  return youtubeApiPromise;
}

export type { YoutubePlayer, YoutubeNamespace };
