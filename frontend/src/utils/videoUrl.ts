export type VideoEmbedKind = 'youtube' | 'drive' | 'vimeo' | 'loom' | 'direct' | 'external';

export interface ParsedVideoLink {
  kind: VideoEmbedKind;
  label: string;
  originalUrl: string;
  embedUrl: string | null;
}

const DIRECT_VIDEO_EXT_RE = /\.(?:mp4|webm|ogg|mov|m4v)(?:$|[?#])/i;

function isSafeHttpUrl(raw: string): URL | null {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function extractYouTubeId(url: URL): string | null {
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  if (host === 'youtu.be') {
    const id = url.pathname.split('/').filter(Boolean)[0];
    return id && /^[A-Za-z0-9_-]{6,20}$/.test(id) ? id : null;
  }
  if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
    const v = url.searchParams.get('v');
    if (v && /^[A-Za-z0-9_-]{6,20}$/.test(v)) return v;
    const parts = url.pathname.split('/').filter(Boolean);
    if (
      parts.length >= 2 &&
      (parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live') &&
      /^[A-Za-z0-9_-]{6,20}$/.test(parts[1])
    ) {
      return parts[1];
    }
  }
  return null;
}

function extractGoogleDriveFileId(url: URL): string | null {
  const host = url.hostname.toLowerCase();
  if (host !== 'drive.google.com') return null;
  const fileMatch = url.pathname.match(/\/file\/d\/([A-Za-z0-9_-]{10,})/);
  if (fileMatch) return fileMatch[1];
  const idParam = url.searchParams.get('id');
  if (idParam && /^[A-Za-z0-9_-]{10,}$/.test(idParam)) return idParam;
  return null;
}

function extractVimeoId(url: URL): string | null {
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  if (host === 'vimeo.com') {
    const id = url.pathname.split('/').filter(Boolean).find((p) => /^\d{5,}$/.test(p));
    return id ?? null;
  }
  if (host === 'player.vimeo.com') {
    const m = url.pathname.match(/\/video\/(\d{5,})/);
    return m ? m[1] : null;
  }
  return null;
}

function extractLoomId(url: URL): string | null {
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  if (host !== 'loom.com') return null;
  const m = url.pathname.match(/\/(?:share|embed)\/([A-Za-z0-9]{10,})/);
  return m ? m[1] : null;
}

export function parseVideoLink(rawUrl?: string | null): ParsedVideoLink | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  const url = isSafeHttpUrl(rawUrl);
  if (!url) return null;

  const originalUrl = url.toString();

  const ytId = extractYouTubeId(url);
  if (ytId) {
    return {
      kind: 'youtube',
      label: 'YouTube Video (embedded)',
      originalUrl,
      embedUrl: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(ytId)}`,
    };
  }

  const driveId = extractGoogleDriveFileId(url);
  if (driveId) {
    return {
      kind: 'drive',
      label: 'Google Drive Video (embedded)',
      originalUrl,
      embedUrl: `https://drive.google.com/file/d/${encodeURIComponent(driveId)}/preview`,
    };
  }

  const vimeoId = extractVimeoId(url);
  if (vimeoId) {
    return {
      kind: 'vimeo',
      label: 'Vimeo Video (embedded)',
      originalUrl,
      embedUrl: `https://player.vimeo.com/video/${encodeURIComponent(vimeoId)}`,
    };
  }

  const loomId = extractLoomId(url);
  if (loomId) {
    return {
      kind: 'loom',
      label: 'Loom Video (embedded)',
      originalUrl,
      embedUrl: `https://www.loom.com/embed/${encodeURIComponent(loomId)}`,
    };
  }

  if (DIRECT_VIDEO_EXT_RE.test(url.pathname + url.search)) {
    return {
      kind: 'direct',
      label: 'Direct Video Stream',
      originalUrl,
      embedUrl: originalUrl,
    };
  }

  return {
    kind: 'external',
    label: 'External Video Link',
    originalUrl,
    embedUrl: null,
  };
}
