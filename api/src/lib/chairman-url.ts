import { AppError } from './errors.js';

export type ChairmanPlaybackMode = 'file' | 'embed' | 'direct';
export type ChairmanPlaybackProvider = 'file' | 'youtube' | 'gdrive' | 'onedrive' | 'direct';

export type ChairmanPlayback = {
  mode: ChairmanPlaybackMode;
  url: string;
  provider: ChairmanPlaybackProvider;
  videoId?: string;
};

const YOUTUBE_ID = /^[a-zA-Z0-9_-]{11}$/;

function hostnameOf(url: URL) {
  return url.hostname.replace(/^www\./, '').toLowerCase();
}

function youtubeIdFromUrl(url: URL): string | null {
  const host = hostnameOf(url);
  const isYoutube =
    host === 'youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'youtube-nocookie.com' ||
    host === 'youtu.be';
  if (!isYoutube) return null;

  if (host === 'youtu.be') {
    const id = url.pathname.split('/').filter(Boolean)[0] ?? '';
    return YOUTUBE_ID.test(id) ? id : null;
  }

  const fromQuery = url.searchParams.get('v');
  if (fromQuery && YOUTUBE_ID.test(fromQuery)) return fromQuery;

  const parts = url.pathname.split('/').filter(Boolean);
  const embedIdx = parts.findIndex(
    (p) => p === 'embed' || p === 'shorts' || p === 'live' || p === 'v',
  );
  if (embedIdx >= 0) {
    const id = parts[embedIdx + 1] ?? '';
    return YOUTUBE_ID.test(id) ? id : null;
  }
  return null;
}

function driveIdFromUrl(url: URL): string | null {
  const host = hostnameOf(url);
  if (host !== 'drive.google.com' && host !== 'docs.google.com') return null;

  const fromQuery = url.searchParams.get('id');
  if (fromQuery) return fromQuery;

  const match = url.pathname.match(/\/file\/d\/([^/]+)/);
  return match?.[1] ?? null;
}

function isOnedriveHost(host: string) {
  return (
    host === '1drv.ms' ||
    host.endsWith('onedrive.live.com') ||
    host.endsWith('sharepoint.com') ||
    host === 'onedrive.com'
  );
}

function onedriveEmbedUrl(url: URL): string {
  const host = hostnameOf(url);
  if (host.endsWith('sharepoint.com')) {
    const next = new URL(url.toString());
    if (!next.searchParams.get('action')) next.searchParams.set('action', 'embedview');
    return next.toString();
  }
  if (url.pathname.includes('/embed')) return url.toString();
  const resid = url.searchParams.get('resid') || url.searchParams.get('id');
  if (resid && host.endsWith('onedrive.live.com')) {
    return `https://onedrive.live.com/embed?resid=${encodeURIComponent(resid)}`;
  }
  return url.toString();
}

export function parseChairmanVideoUrl(raw: string): ChairmanPlayback {
  const trimmed = raw.trim();
  if (!trimmed) throw new AppError(400, 'Enter a video URL');

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new AppError(400, 'Enter a valid https video URL');
  }
  if (url.protocol !== 'https:') {
    throw new AppError(400, 'Video links must use https');
  }

  const youtubeId = youtubeIdFromUrl(url);
  if (youtubeId) {
    return {
      mode: 'embed',
      url: `https://www.youtube.com/embed/${youtubeId}`,
      provider: 'youtube',
      videoId: youtubeId,
    };
  }

  const driveId = driveIdFromUrl(url);
  if (driveId) {
    return {
      mode: 'embed',
      url: `https://drive.google.com/file/d/${encodeURIComponent(driveId)}/preview`,
      provider: 'gdrive',
    };
  }

  if (isOnedriveHost(hostnameOf(url))) {
    return {
      mode: 'embed',
      url: onedriveEmbedUrl(url),
      provider: 'onedrive',
    };
  }

  return {
    mode: 'direct',
    url: url.toString(),
    provider: 'direct',
  };
}

export function assertChairmanVideoUrl(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length > 2000) throw new AppError(400, 'Video URL is too long');
  parseChairmanVideoUrl(trimmed);
  return trimmed;
}

export function tryParseChairmanVideoUrl(raw: string): ChairmanPlayback | null {
  try {
    return parseChairmanVideoUrl(raw);
  } catch {
    return null;
  }
}
