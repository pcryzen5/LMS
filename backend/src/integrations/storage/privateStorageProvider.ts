import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { config } from '../../config/index.js';
import { AppError } from '../../utils/errors.js';

const DANGEROUS_EXTENSIONS = new Set([
  'exe',
  'bat',
  'cmd',
  'sh',
  'ps1',
  'js',
  'mjs',
  'cjs',
  'msi',
  'dll',
  'vbs',
  'scr',
  'jar',
  'com',
  'pif',
]);

export interface SaveAttachmentInput {
  tenantId: string;
  assignmentId: string;
  fileName: string;
  mimeType: string;
  contentBase64: string;
  allowedFileTypes: string[];
  maxFileSizeBytes: number;
}

export interface SavedAttachmentMetadata {
  storageKey: string;
  sanitizedFileName: string;
  mimeType: string;
  sizeBytes: number;
}

export interface PrivateStorageProvider {
  saveAttachment(input: SaveAttachmentInput): Promise<SavedAttachmentMetadata>;
  readAttachment(storageKey: string): Promise<Buffer>;
  deleteAttachment(storageKey: string): Promise<void>;
}

export class LocalPrivateStorageProvider implements PrivateStorageProvider {
  private readonly storageRoot: string;

  constructor(rootDir?: string) {
    const configured = rootDir ?? config.PRIVATE_STORAGE_DIR;
    const currentDir = typeof __dirname !== 'undefined' ? __dirname : process.cwd();
    this.storageRoot = path.isAbsolute(configured)
      ? path.resolve(configured)
      : path.resolve(currentDir, '../../..', configured);
  }

  private resolveSafePath(storageKey: string): string {
    if (!storageKey || storageKey.includes('..') || path.isAbsolute(storageKey)) {
      throw AppError.badRequest('Invalid storage key');
    }
    const resolved = path.resolve(this.storageRoot, storageKey);
    const rootWithSep = this.storageRoot.endsWith(path.sep)
      ? this.storageRoot
      : `${this.storageRoot}${path.sep}`;
    if (!resolved.startsWith(rootWithSep)) {
      throw AppError.badRequest('Storage key escapes private storage root');
    }
    return resolved;
  }

  async saveAttachment(input: SaveAttachmentInput): Promise<SavedAttachmentMetadata> {
    const rawName = input.fileName.trim();
    if (!rawName || rawName.includes('..') || rawName.includes('/') || rawName.includes('\\')) {
      throw AppError.badRequest('Invalid attachment filename');
    }

    const sanitizedFileName = path.basename(rawName).replace(/[^a-zA-Z0-9._-]/g, '_');
    const ext = path.extname(sanitizedFileName).replace(/^\./, '').toLowerCase();

    if (!ext) {
      throw AppError.badRequest('Attachment filename must include a valid file extension');
    }

    if (DANGEROUS_EXTENSIONS.has(ext)) {
      throw AppError.badRequest(`Executable or script file type (.${ext}) is not allowed`);
    }

    const normalizedAllowed = input.allowedFileTypes.map((t) =>
      t.replace(/^\./, '').trim().toLowerCase()
    );
    if (!normalizedAllowed.includes(ext)) {
      throw AppError.badRequest(
        `File type .${ext} is not permitted. Allowed types: ${normalizedAllowed.join(', ')}`
      );
    }

    const cleanedBase64 = input.contentBase64.replace(/^data:[^;]+;base64,/, '').trim();
    if (!cleanedBase64 || !/^[A-Za-z0-9+/=\r\n]+$/.test(cleanedBase64)) {
      throw AppError.badRequest('Invalid base64 attachment payload');
    }

    const buffer = Buffer.from(cleanedBase64, 'base64');
    if (buffer.length === 0) {
      throw AppError.badRequest('Attachment file cannot be empty');
    }

    if (buffer.length > input.maxFileSizeBytes) {
      throw AppError.badRequest(
        `Attachment exceeds maximum allowed size of ${input.maxFileSizeBytes} bytes`
      );
    }

    const safeTenant = input.tenantId.replace(/[^a-zA-Z0-9_-]/g, '');
    const safeAssignment = input.assignmentId.replace(/[^a-zA-Z0-9_-]/g, '');
    const storageKey = path.posix.join(
      safeTenant,
      safeAssignment,
      `${crypto.randomUUID()}.bin`
    );

    const targetPath = this.resolveSafePath(storageKey);
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, buffer);

    return {
      storageKey,
      sanitizedFileName,
      mimeType: input.mimeType || 'application/octet-stream',
      sizeBytes: buffer.length,
    };
  }

  async readAttachment(storageKey: string): Promise<Buffer> {
    const targetPath = this.resolveSafePath(storageKey);
    try {
      return await fs.readFile(targetPath);
    } catch {
      throw AppError.notFound('Attachment file could not be located in private storage');
    }
  }

  async deleteAttachment(storageKey: string): Promise<void> {
    const targetPath = this.resolveSafePath(storageKey);
    await fs.unlink(targetPath).catch(() => null);
  }
}

let activeStorageProvider: PrivateStorageProvider = new LocalPrivateStorageProvider();

export function getPrivateStorageProvider(): PrivateStorageProvider {
  return activeStorageProvider;
}

export function setPrivateStorageProvider(provider: PrivateStorageProvider): void {
  activeStorageProvider = provider;
}
