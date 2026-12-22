import { CourseStatus, TenantRole } from '@prisma/client';
import { Request, Response } from 'express';
import path from 'path';
import { z } from 'zod';
import { getPrivateStorageProvider } from '../../integrations/storage/privateStorageProvider.js';
import {
  assertLearnerOrStaff,
  assertStudentCourseEnrollment,
  isStaffRole,
} from '../../middleware/phase4Tenancy.js';
import { assertCoordinatorGradeScope } from '../../middleware/tenancy.js';
import { createAuditEvent } from '../../services/auditService.js';
import { assertTeacherCanAccessCourse } from '../../services/teacherScopeService.js';
import { AppError } from '../../utils/errors.js';
import { prisma } from '../../utils/prisma.js';
import { sendSuccess } from '../../utils/response.js';

export const PRIVATE_RESOURCE_PREFIX = 'private:';
export const VIDEO_LINK_FILE_TYPE = 'video_link';
export const MAX_LESSON_DOCUMENT_BYTES = 5 * 1024 * 1024; // 5 MB (fits within 8 MB JSON body limit for base64)

export const ALLOWED_DOCUMENT_EXTENSIONS = [
  'pdf',
  'doc',
  'docx',
  'ppt',
  'pptx',
  'xls',
  'xlsx',
  'txt',
  'png',
  'jpg',
  'jpeg',
] as const;

const MIME_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  txt: 'text/plain; charset=utf-8',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
};

// Strictly allow inline display only for safe non-HTML/non-SVG types.
const INLINE_SAFE_EXTENSIONS = new Set(['pdf', 'txt', 'png', 'jpg', 'jpeg']);
const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg']);

export type ResourcePreviewMode = 'iframe' | 'image' | 'docx' | null;

const uploadLessonResourceSchema = z.object({
  title: z.string().min(1).max(200).trim().optional(),
  fileName: z.string().min(1).max(200),
  contentBase64: z.string().min(1),
});

function extractExtension(fileNameOrType?: string | null): string {
  if (!fileNameOrType) return '';
  const cleaned = fileNameOrType.trim().toLowerCase();
  if (cleaned.includes('.')) {
    return path.extname(cleaned).replace(/^\./, '').toLowerCase();
  }
  return cleaned.replace(/^\./, '');
}

function assertDocumentContentMatchesExtension(ext: string, buffer: Buffer): void {
  if (buffer.length === 0) {
    throw AppError.badRequest('Uploaded document cannot be empty');
  }
  if (ext === 'pdf') {
    const header = buffer.subarray(0, 5).toString('ascii');
    if (header !== '%PDF-') {
      throw AppError.badRequest('File content does not appear to be a valid PDF document');
    }
    return;
  }
  if (ext === 'docx' || ext === 'xlsx' || ext === 'pptx') {
    const isZip =
      buffer.length >= 4 &&
      buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      ((buffer[2] === 0x03 && buffer[3] === 0x04) || (buffer[2] === 0x05 && buffer[3] === 0x06));
    if (!isZip) {
      throw AppError.badRequest(`File content does not appear to be a valid .${ext} Office file`);
    }
    return;
  }
  if (ext === 'doc' || ext === 'xls' || ext === 'ppt') {
    const isOle2 =
      buffer.length >= 8 &&
      buffer[0] === 0xd0 &&
      buffer[1] === 0xcf &&
      buffer[2] === 0x11 &&
      buffer[3] === 0xe0;
    if (!isOle2) {
      throw AppError.badRequest(`File content does not appear to be a valid .${ext} Office file`);
    }
    return;
  }
  if (ext === 'png') {
    const isPng =
      buffer.length >= 4 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47;
    if (!isPng) {
      throw AppError.badRequest('File content does not appear to be a valid PNG image');
    }
    return;
  }
  if (ext === 'jpg' || ext === 'jpeg') {
    const isJpeg =
      buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    if (!isJpeg) {
      throw AppError.badRequest('File content does not appear to be a valid JPEG image');
    }
    return;
  }
  if (ext === 'txt') {
    if (buffer.includes(0x00)) {
      throw AppError.badRequest('Text document contains invalid binary data');
    }
  }
}

export interface SerializedLessonResource {
  id: string;
  lessonId: string;
  title: string;
  fileType: string | null;
  fileSizeBytes: number | null;
  isPrivate: boolean;
  previewable: boolean;
  previewMode: ResourcePreviewMode;
  downloadUrl: string;
  previewUrl: string | null;
  createdAt: Date;
}

function getPreviewMode(ext: string): ResourcePreviewMode {
  if (ext === 'pdf' || ext === 'txt') return 'iframe';
  if (IMAGE_EXTENSIONS.has(ext)) return 'image';
  if (ext === 'docx') return 'docx';
  return null;
}

export function extractExternalVideoUrl(
  resources: Array<{ fileType: string | null; fileUrl: string }>
): string | null {
  const linkRow = resources.find((r) => r.fileType === VIDEO_LINK_FILE_TYPE);
  if (!linkRow) return null;
  try {
    const parsed = new URL(linkRow.fileUrl);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return linkRow.fileUrl;
    }
  } catch {
    return null;
  }
  return null;
}

export function serializeLessonDocuments<
  T extends {
    id: string;
    lessonId: string;
    title: string;
    fileUrl: string;
    fileType: string | null;
    fileSizeBytes: number | null;
    createdAt: Date;
  },
>(lessonId: string, resources: T[]): SerializedLessonResource[] {
  return resources
    .filter((r) => r.fileType !== VIDEO_LINK_FILE_TYPE)
    .map((r) => serializeLessonResource(lessonId, r));
}

export function serializeLessonResource(
  lessonId: string,
  resource: {
    id: string;
    lessonId: string;
    title: string;
    fileUrl: string;
    fileType: string | null;
    fileSizeBytes: number | null;
    createdAt: Date;
  }
): SerializedLessonResource {
  const isPrivate = resource.fileUrl.startsWith(PRIVATE_RESOURCE_PREFIX);
  const ext = extractExtension(resource.fileType) || extractExtension(resource.title);
  const inlineSafe = INLINE_SAFE_EXTENSIONS.has(ext);
  const previewMode = getPreviewMode(ext);
  const previewable = previewMode !== null;

  if (isPrivate) {
    const baseUrl = `/api/v1/lessons/${encodeURIComponent(lessonId)}/resources/${encodeURIComponent(resource.id)}/file`;
    return {
      id: resource.id,
      lessonId: resource.lessonId,
      title: resource.title,
      fileType: resource.fileType,
      fileSizeBytes: resource.fileSizeBytes,
      isPrivate: true,
      previewable,
      previewMode,
      downloadUrl: baseUrl,
      previewUrl: inlineSafe ? `${baseUrl}?disposition=inline` : null,
      createdAt: resource.createdAt,
    };
  }

  return {
    id: resource.id,
    lessonId: resource.lessonId,
    title: resource.title,
    fileType: resource.fileType,
    fileSizeBytes: resource.fileSizeBytes,
    isPrivate: false,
    previewable,
    previewMode,
    downloadUrl: resource.fileUrl,
    previewUrl: inlineSafe ? resource.fileUrl : null,
    createdAt: resource.createdAt,
  };
}

function sanitizeHeaderFilename(title: string, ext: string): string {
  const base = title.replace(/[^a-zA-Z0-9._ -]/g, '_').trim() || 'document';
  if (ext && !base.toLowerCase().endsWith(`.${ext}`)) {
    return `${base}.${ext}`;
  }
  return base;
}

export async function uploadLessonResource(req: Request, res: Response): Promise<Response> {
  const { lessonId } = req.params;
  const data = uploadLessonResourceSchema.parse(req.body);

  const lesson = await prisma.lesson.findUnique({
    where: { id: lessonId },
    include: { section: { include: { course: true } } },
  });
  if (!lesson || lesson.section.course.tenantId !== req.tenantId) {
    throw AppError.notFound('Lesson not found');
  }

  if (req.tenantRole === TenantRole.TEACHER) {
    await assertTeacherCanAccessCourse(req.tenantId!, req.user!.id, lesson.section.course);
  }
  assertCoordinatorGradeScope(
    req,
    lesson.section.course.gradeId,
    'Grade coordinators can only modify lessons in their assigned grade'
  );

  const ext = extractExtension(data.fileName);
  if (!ext || !(ALLOWED_DOCUMENT_EXTENSIONS as readonly string[]).includes(ext)) {
    throw AppError.badRequest(
      `Unsupported file type. Allowed types: ${ALLOWED_DOCUMENT_EXTENSIONS.join(', ')}`
    );
  }

  const cleanedBase64 = data.contentBase64.replace(/^data:[^;]+;base64,/, '').trim();
  if (!cleanedBase64 || !/^[A-Za-z0-9+/=\r\n]+$/.test(cleanedBase64)) {
    throw AppError.badRequest('Invalid base64 file payload');
  }
  const buffer = Buffer.from(cleanedBase64, 'base64');
  if (buffer.length > MAX_LESSON_DOCUMENT_BYTES) {
    throw AppError.badRequest('Document exceeds maximum allowed size of 5 MB');
  }
  assertDocumentContentMatchesExtension(ext, buffer);

  const storage = getPrivateStorageProvider();
  const saved = await storage.saveAttachment({
    tenantId: req.tenantId!,
    assignmentId: `lesson_${lessonId}`,
    fileName: data.fileName,
    mimeType: MIME_BY_EXT[ext] ?? 'application/octet-stream',
    contentBase64: cleanedBase64,
    allowedFileTypes: [...ALLOWED_DOCUMENT_EXTENSIONS],
    maxFileSizeBytes: MAX_LESSON_DOCUMENT_BYTES,
  });

  const displayTitle = data.title || saved.sanitizedFileName;
  const resource = await prisma.lessonResource.create({
    data: {
      lessonId,
      title: displayTitle,
      fileUrl: `${PRIVATE_RESOURCE_PREFIX}${saved.storageKey}`,
      fileType: ext,
      fileSizeBytes: saved.sizeBytes,
    },
  });

  await createAuditEvent({
    userId: req.user!.id,
    tenantId: req.tenantId!,
    action: 'LESSON_RESOURCE_UPLOADED',
    entityType: 'LessonResource',
    entityId: resource.id,
    metadata: {
      lessonId,
      courseId: lesson.section.courseId,
      fileType: ext,
      sizeBytes: saved.sizeBytes,
    },
    ipAddress: req.ip,
  });

  return sendSuccess(res, serializeLessonResource(lessonId, resource), 201);
}

export async function deleteLessonResource(req: Request, res: Response): Promise<Response> {
  const { lessonId, resourceId } = req.params;

  const lesson = await prisma.lesson.findUnique({
    where: { id: lessonId },
    include: { section: { include: { course: true } } },
  });
  if (!lesson || lesson.section.course.tenantId !== req.tenantId) {
    throw AppError.notFound('Lesson not found');
  }

  if (req.tenantRole === TenantRole.TEACHER) {
    await assertTeacherCanAccessCourse(req.tenantId!, req.user!.id, lesson.section.course);
  }
  assertCoordinatorGradeScope(
    req,
    lesson.section.course.gradeId,
    'Grade coordinators can only modify lessons in their assigned grade'
  );

  const resource = await prisma.lessonResource.findFirst({
    where: { id: resourceId, lessonId },
  });
  if (!resource) {
    throw AppError.notFound('Resource not found on this lesson');
  }

  await prisma.lessonResource.delete({ where: { id: resourceId } });

  if (resource.fileUrl.startsWith(PRIVATE_RESOURCE_PREFIX)) {
    const storageKey = resource.fileUrl.slice(PRIVATE_RESOURCE_PREFIX.length);
    await getPrivateStorageProvider().deleteAttachment(storageKey);
  }

  await createAuditEvent({
    userId: req.user!.id,
    tenantId: req.tenantId!,
    action: 'LESSON_RESOURCE_DELETED',
    entityType: 'LessonResource',
    entityId: resourceId,
    metadata: { lessonId, courseId: lesson.section.courseId, title: resource.title },
    ipAddress: req.ip,
  });

  return sendSuccess(res, { message: 'Document deleted successfully' });
}

export async function downloadLessonResource(req: Request, res: Response): Promise<void> {
  assertLearnerOrStaff(req);
  const { lessonId, resourceId } = req.params;
  const tenantId = req.tenantId!;

  const lesson = await prisma.lesson.findUnique({
    where: { id: lessonId },
    include: {
      section: {
        include: {
          course: {
            select: {
              id: true,
              tenantId: true,
              authorId: true,
              status: true,
              gradeId: true,
              classId: true,
              subjectId: true,
            },
          },
        },
      },
    },
  });

  if (!lesson) {
    throw AppError.notFound('Lesson not found');
  }

  const course = lesson.section.course;
  if (course.tenantId !== tenantId) {
    throw AppError.forbidden('Cross-tenant access denied');
  }

  if (req.tenantRole === TenantRole.TEACHER) {
    await assertTeacherCanAccessCourse(tenantId, req.user!.id, course);
  }

  const isStaff = isStaffRole(req.tenantRole);
  if (!isStaff) {
    if (course.status !== CourseStatus.PUBLISHED) {
      throw AppError.forbidden('This course is not published');
    }
    if (course.gradeId && course.gradeId !== req.membership?.gradeId) {
      throw AppError.forbidden('This document is not available for your grade level');
    }
    await assertStudentCourseEnrollment(tenantId, req.user!.id, course.id);
  }

  const resource = await prisma.lessonResource.findFirst({
    where: { id: resourceId, lessonId },
  });
  if (!resource) {
    throw AppError.notFound('Document not found');
  }

  if (!resource.fileUrl.startsWith(PRIVATE_RESOURCE_PREFIX)) {
    throw AppError.badRequest('This resource is not stored as a private uploaded document');
  }

  const storageKey = resource.fileUrl.slice(PRIVATE_RESOURCE_PREFIX.length);
  const buffer = await getPrivateStorageProvider().readAttachment(storageKey);

  const ext = extractExtension(resource.fileType) || extractExtension(resource.title);
  const contentType = MIME_BY_EXT[ext] ?? 'application/octet-stream';
  const wantsInline = req.query.disposition === 'inline';
  const dispositionType =
    wantsInline && INLINE_SAFE_EXTENSIONS.has(ext) ? 'inline' : 'attachment';
  const fileName = sanitizeHeaderFilename(resource.title, ext);

  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Length', String(buffer.length));
  res.setHeader('Content-Disposition', `${dispositionType}; filename="${fileName}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.status(200).send(buffer);
}
