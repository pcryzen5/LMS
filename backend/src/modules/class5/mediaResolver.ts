import fs from 'fs/promises';
import { existsSync } from 'fs';
import path from 'path';
import { config } from '../../config/index.js';

export const CLASS5_MEDIA_FOLDER_NAME = 'media _content_5';

const GITHUB_KNOWN_TEXTBOOK = 'Grade_5_Information_Technology_Textbook.pdf';
const GITHUB_KNOWN_VIDEOS = ['lecture1.mp4', 'lecture2.mp4'] as const;
const GITHUB_PROBE_CACHE_TTL_MS = 5 * 60 * 1000;

const VIDEO_MIME_BY_EXT: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.m4v': 'video/x-m4v',
  '.ogg': 'video/ogg',
};

export interface TextbookMediaInfo {
  available: boolean;
  source: 'github' | 'local';
  filename: string | null;
  absolutePath: string | null;
  remoteUrl: string | null;
  sizeBytes: number | null;
  mimeType: 'application/pdf';
  folderName: string;
}

export interface VideoLectureSlotInfo {
  slot: number;
  chapterNumber: number;
  title: string;
  status: 'AVAILABLE' | 'COMING_SOON';
  available: boolean;
  filename: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  streamUrl: string | null;
  fallbackMessage: string | null;
  lessonId?: string | null;
  lessonProgressStatus?: string | null;
  lastPositionMs?: number | null;
}

export interface DiscoveredVideo {
  slot: number;
  source: 'github' | 'local';
  filename: string;
  absolutePath: string | null;
  remoteUrl: string | null;
  mimeType: string;
  sizeBytes: number;
}

interface RemoteProbeCacheEntry {
  available: boolean;
  sizeBytes: number;
  remoteUrl: string;
  expiresAt: number;
}

const remoteProbeCache = new Map<string, RemoteProbeCacheEntry>();

function buildGitHubRawUrl(baseUrl: string, filename: string): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  return `${cleanBase}/${encodeURIComponent(filename)}`;
}

async function probeRemoteGitHubFile(filename: string): Promise<RemoteProbeCacheEntry | null> {
  const baseUrl = config.CLASS5_MEDIA_GITHUB_BASE_URL;
  if (!baseUrl) return null;

  const safeName = path.basename(filename);
  if (!safeName || safeName !== filename || safeName.includes('..')) {
    return null;
  }

  const cacheKey = `${baseUrl}::${safeName}`;
  const cached = remoteProbeCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.available ? cached : null;
  }

  const remoteUrl = buildGitHubRawUrl(baseUrl, safeName);
  const headers: Record<string, string> = {};
  if (config.CLASS5_MEDIA_GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${config.CLASS5_MEDIA_GITHUB_TOKEN}`;
  }

  try {
    const response = await fetch(remoteUrl, {
      method: 'HEAD',
      headers,
      signal: AbortSignal.timeout(5000),
    });
    const contentLength = Number.parseInt(response.headers.get('content-length') ?? '0', 10);
    const available = response.ok && Number.isFinite(contentLength) && contentLength > 0;
    const entry: RemoteProbeCacheEntry = {
      available,
      sizeBytes: available ? contentLength : 0,
      remoteUrl,
      expiresAt: Date.now() + GITHUB_PROBE_CACHE_TTL_MS,
    };
    remoteProbeCache.set(cacheKey, entry);
    return available ? entry : null;
  } catch {
    remoteProbeCache.set(cacheKey, {
      available: false,
      sizeBytes: 0,
      remoteUrl,
      expiresAt: Date.now() + 30_000,
    });
    return null;
  }
}

export function resolveClass5MediaDir(): string {
  const currentDir = typeof __dirname !== 'undefined' ? __dirname : process.cwd();
  const candidates = [
    process.env.CLASS5_MEDIA_DIR?.trim(),
    path.resolve(process.cwd(), CLASS5_MEDIA_FOLDER_NAME),
    path.resolve(process.cwd(), '..', CLASS5_MEDIA_FOLDER_NAME),
    path.resolve(currentDir, '../../../..', CLASS5_MEDIA_FOLDER_NAME),
  ].filter((c): c is string => Boolean(c));

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  return path.resolve(currentDir, '../../../..', CLASS5_MEDIA_FOLDER_NAME);
}

export function assertSafeChildPath(baseDir: string, filename: string): string {
  if (
    !filename ||
    filename.includes('..') ||
    filename.includes('/') ||
    filename.includes('\\') ||
    path.basename(filename) !== filename
  ) {
    throw new Error('Invalid media filename');
  }
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, filename);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error('Unsafe media path traversal attempt');
  }
  return resolvedTarget;
}

export async function detectTextbookPdf(): Promise<TextbookMediaInfo> {
  if (config.CLASS5_MEDIA_GITHUB_BASE_URL) {
    const remote = await probeRemoteGitHubFile(GITHUB_KNOWN_TEXTBOOK);
    if (remote) {
      return {
        available: true,
        source: 'github',
        filename: GITHUB_KNOWN_TEXTBOOK,
        absolutePath: null,
        remoteUrl: remote.remoteUrl,
        sizeBytes: remote.sizeBytes,
        mimeType: 'application/pdf',
        folderName: CLASS5_MEDIA_FOLDER_NAME,
      };
    }
  }

  const mediaDir = resolveClass5MediaDir();
  if (!existsSync(mediaDir)) {
    return {
      available: false,
      source: 'local',
      filename: null,
      absolutePath: null,
      remoteUrl: null,
      sizeBytes: null,
      mimeType: 'application/pdf',
      folderName: CLASS5_MEDIA_FOLDER_NAME,
    };
  }

  const entries = await fs.readdir(mediaDir, { withFileTypes: true });
  const pdfFiles = entries
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.pdf'))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  if (pdfFiles.length === 0) {
    return {
      available: false,
      source: 'local',
      filename: null,
      absolutePath: null,
      remoteUrl: null,
      sizeBytes: null,
      mimeType: 'application/pdf',
      folderName: CLASS5_MEDIA_FOLDER_NAME,
    };
  }

  const preferred =
    pdfFiles.find((name) => name === GITHUB_KNOWN_TEXTBOOK) ?? pdfFiles[0];
  const absolutePath = assertSafeChildPath(mediaDir, preferred);
  const stat = await fs.stat(absolutePath);

  return {
    available: stat.isFile() && stat.size > 0,
    source: 'local',
    filename: preferred,
    absolutePath,
    remoteUrl: null,
    sizeBytes: stat.size,
    mimeType: 'application/pdf',
    folderName: CLASS5_MEDIA_FOLDER_NAME,
  };
}

function extractSlotNumberFromFilename(filename: string): number | null {
  const stem = path.parse(filename).name;
  const keywordMatch = stem.match(/(?:lecture|video|chapter|ch|lesson)[_\-\s]*0*(\d+)/i);
  if (keywordMatch) {
    const n = Number.parseInt(keywordMatch[1], 10);
    if (Number.isInteger(n) && n >= 1 && n <= 99) return n;
  }
  const leadingMatch = stem.match(/^0*(\d+)(?:[_\-\s]|$)/);
  if (leadingMatch) {
    const n = Number.parseInt(leadingMatch[1], 10);
    if (Number.isInteger(n) && n >= 1 && n <= 99) return n;
  }
  return null;
}

async function discoverVideoFiles(): Promise<Map<number, DiscoveredVideo>> {
  const bySlot = new Map<number, DiscoveredVideo>();

  if (config.CLASS5_MEDIA_GITHUB_BASE_URL) {
    const probes = await Promise.all(
      GITHUB_KNOWN_VIDEOS.map(async (filename) => ({
        filename,
        probe: await probeRemoteGitHubFile(filename),
      }))
    );
    for (const { filename, probe } of probes) {
      if (!probe) continue;
      const slot = extractSlotNumberFromFilename(filename);
      const ext = path.extname(filename).toLowerCase();
      const mimeType = VIDEO_MIME_BY_EXT[ext];
      if (slot !== null && mimeType && !bySlot.has(slot)) {
        bySlot.set(slot, {
          slot,
          source: 'github',
          filename,
          absolutePath: null,
          remoteUrl: probe.remoteUrl,
          mimeType,
          sizeBytes: probe.sizeBytes,
        });
      }
    }
  }

  const mediaDir = resolveClass5MediaDir();
  if (!existsSync(mediaDir)) {
    return bySlot;
  }

  const entries = await fs.readdir(mediaDir, { withFileTypes: true });
  const videoNames = entries
    .filter((entry) => {
      if (!entry.isFile()) return false;
      const ext = path.extname(entry.name).toLowerCase();
      return Boolean(VIDEO_MIME_BY_EXT[ext]);
    })
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  const unnumbered: string[] = [];

  const numberedCandidates = videoNames
    .map((filename) => ({
      filename,
      slot: extractSlotNumberFromFilename(filename),
      mimeType: VIDEO_MIME_BY_EXT[path.extname(filename).toLowerCase()],
    }))
    .filter(
      (item): item is { filename: string; slot: number; mimeType: string } =>
        item.slot !== null && !bySlot.has(item.slot) && Boolean(item.mimeType)
    );

  const numberedStats = await Promise.all(
    numberedCandidates.map(async (item) => {
      const absolutePath = assertSafeChildPath(mediaDir, item.filename);
      const stat = await fs.stat(absolutePath);
      return { ...item, absolutePath, stat };
    })
  );

  for (const item of numberedStats) {
    if (!bySlot.has(item.slot) && item.stat.isFile() && item.stat.size > 0) {
      bySlot.set(item.slot, {
        slot: item.slot,
        source: 'local',
        filename: item.filename,
        absolutePath: item.absolutePath,
        remoteUrl: null,
        mimeType: item.mimeType,
        sizeBytes: item.stat.size,
      });
    }
  }

  for (const filename of videoNames) {
    if (extractSlotNumberFromFilename(filename) === null) {
      unnumbered.push(filename);
    }
  }

  const unnumberedStats = await Promise.all(
    unnumbered.map(async (filename) => {
      const absolutePath = assertSafeChildPath(mediaDir, filename);
      const stat = await fs.stat(absolutePath);
      return {
        filename,
        absolutePath,
        mimeType: VIDEO_MIME_BY_EXT[path.extname(filename).toLowerCase()],
        stat,
      };
    })
  );

  let nextSlot = 1;
  for (const item of unnumberedStats) {
    while (bySlot.has(nextSlot)) {
      nextSlot++;
    }
    if (item.stat.isFile() && item.stat.size > 0) {
      bySlot.set(nextSlot, {
        slot: nextSlot,
        source: 'local',
        filename: item.filename,
        absolutePath: item.absolutePath,
        remoteUrl: null,
        mimeType: item.mimeType,
        sizeBytes: item.stat.size,
      });
      nextSlot++;
    }
  }

  return bySlot;
}

export async function detectVideoLectures(
  courseId: string,
  chapterTitles: Array<{ chapterNumber: number; videoTitle: string }>
): Promise<VideoLectureSlotInfo[]> {
  const discovered = await discoverVideoFiles();
  const maxSlot = Math.max(9, ...Array.from(discovered.keys()));
  const titleByChapter = new Map(chapterTitles.map((c) => [c.chapterNumber, c.videoTitle]));
  const slots: VideoLectureSlotInfo[] = [];

  for (let slot = 1; slot <= maxSlot; slot++) {
    const media = discovered.get(slot);
    const title = titleByChapter.get(slot) ?? `Video Lecture ${slot}`;
    if (media) {
      slots.push({
        slot,
        chapterNumber: slot,
        title,
        status: 'AVAILABLE',
        available: true,
        filename: media.filename,
        mimeType: media.mimeType,
        sizeBytes: media.sizeBytes,
        streamUrl: `/api/v1/class5/courses/${encodeURIComponent(courseId)}/media/videos/${slot}`,
        fallbackMessage: null,
      });
    } else {
      slots.push({
        slot,
        chapterNumber: slot,
        title,
        status: 'COMING_SOON',
        available: false,
        filename: null,
        mimeType: null,
        sizeBytes: null,
        streamUrl: null,
        fallbackMessage:
          'Video lecture coming soon! Read this chapter in the interactive textbook or practice with the Chapter Quiz.',
      });
    }
  }

  return slots;
}

export async function resolveVideoFileBySlot(slotParam: string): Promise<DiscoveredVideo | null> {
  if (!/^\d{1,2}$/.test(slotParam)) {
    return null;
  }
  const slot = Number.parseInt(slotParam, 10);
  if (!Number.isInteger(slot) || slot < 1 || slot > 99) {
    return null;
  }
  const discovered = await discoverVideoFiles();
  return discovered.get(slot) ?? null;
}
