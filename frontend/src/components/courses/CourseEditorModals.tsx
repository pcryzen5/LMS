import { Download, ExternalLink, FileText, Trash2, Upload, Video } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useToast } from '../../context/ToastContext';
import { api } from '../../services/api';
import { listClasses, listSubjects } from '../../services/classApi';
import {
  addCourseLesson,
  addCourseSection,
  CourseDetailResponse,
  deleteCourse,
  deleteCourseLesson,
  deleteCourseSection,
  deleteLessonResource,
  EditableLessonType,
  LessonResourceItem,
  listMediaAssets,
  updateCourse,
  updateCourseLesson,
  updateCourseSection,
  uploadLessonResource,
  VideoAssetSummary,
} from '../../services/learningApi';
import {
  AssignmentItem,
  CodingExerciseItem,
  GradeLevel,
  QuizSummary,
  SchoolClassSummary,
  SubjectItem,
} from '../../types';
import { parseVideoLink } from '../../utils/videoUrl';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { Modal } from '../ui/Modal';
import { Select } from '../ui/Select';

const ACCEPTED_DOCUMENT_TYPES = '.pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.png,.jpg,.jpeg';
const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;

function formatBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      resolve(result);
    };
    reader.onerror = () => reject(new Error('Failed to read selected file'));
    reader.readAsDataURL(file);
  });
}

function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 60);
}

const LESSON_TYPE_OPTIONS: Array<{ value: EditableLessonType; label: string }> = [
  { value: 'TEXT', label: 'Text / Reading' },
  { value: 'VIDEO', label: 'Video' },
  { value: 'DOCUMENT', label: 'Document' },
  { value: 'QUIZ_REF', label: 'Quiz Reference' },
  { value: 'ASSIGNMENT_REF', label: 'Assignment Reference' },
  { value: 'CODE_LAB_REF', label: 'Coding Lab Reference' },
];

const STATUS_OPTIONS = [
  { value: 'DRAFT', label: 'Draft (hidden from students)' },
  { value: 'PUBLISHED', label: 'Published (visible to enrolled students)' },
  { value: 'ARCHIVED', label: 'Archived' },
];

const SKILL_LEVEL_OPTIONS = [
  { value: 'Beginner', label: 'Beginner' },
  { value: 'Intermediate', label: 'Intermediate' },
  { value: 'Advanced', label: 'Advanced' },
];

export type SectionItem = CourseDetailResponse['sections'][number];
export type LessonItem = SectionItem['lessons'][number];

interface EditCourseModalProps {
  isOpen: boolean;
  onClose: () => void;
  tenantId: string;
  isOwnerOrAdmin: boolean;
  course: CourseDetailResponse;
  onUpdated: () => Promise<void> | void;
  onDeleted: () => void;
}

export const EditCourseModal: React.FC<EditCourseModalProps> = ({
  isOpen,
  onClose,
  tenantId,
  isOwnerOrAdmin,
  course,
  onUpdated,
  onDeleted,
}) => {
  const { success, error: showError } = useToast();

  const [title, setTitle] = useState(course.title);
  const [slug, setSlug] = useState(course.slug);
  const [summary, setSummary] = useState(course.summary || '');
  const [description, setDescription] = useState(course.description || '');
  const [category, setCategory] = useState(course.category || 'Programming');
  const [skillLevel, setSkillLevel] = useState(course.skillLevel || 'Beginner');
  const [targetGrade, setTargetGrade] = useState(course.targetGrade || '');
  const [estimatedHours, setEstimatedHours] = useState(String(course.estimatedHours ?? 10));
  const [status, setStatus] = useState<'DRAFT' | 'PUBLISHED' | 'ARCHIVED'>(
    (course.status as 'DRAFT' | 'PUBLISHED' | 'ARCHIVED') || 'DRAFT'
  );
  const [gradeId, setGradeId] = useState(course.gradeId || '');
  const [classId, setClassId] = useState(course.classId || '');
  const [subjectId, setSubjectId] = useState(course.subjectId || '');

  const [grades, setGrades] = useState<GradeLevel[]>([]);
  const [classes, setClasses] = useState<SchoolClassSummary[]>([]);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setTitle(course.title);
    setSlug(course.slug);
    setSummary(course.summary || '');
    setDescription(course.description || '');
    setCategory(course.category || 'Programming');
    setSkillLevel(course.skillLevel || 'Beginner');
    setTargetGrade(course.targetGrade || '');
    setEstimatedHours(String(course.estimatedHours ?? 10));
    setStatus((course.status as 'DRAFT' | 'PUBLISHED' | 'ARCHIVED') || 'DRAFT');
    setGradeId(course.gradeId || '');
    setClassId(course.classId || '');
    setSubjectId(course.subjectId || '');
    setConfirmDelete(false);

    if (isOwnerOrAdmin) {
      Promise.all([
        api.get<GradeLevel[]>(`/tenants/${tenantId}/grades`).catch(() => []),
        listClasses(tenantId).catch(() => []),
        listSubjects(tenantId).catch(() => []),
      ]).then(([g, c, s]) => {
        setGrades(g);
        setClasses(c);
        setSubjects(s);
      });
    }
  }, [isOpen, course, tenantId, isOwnerOrAdmin]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedSlug = slugify(slug || title);
    if (cleanedSlug.length < 2) {
      showError('Slug must be at least 2 lowercase letters, numbers, or hyphens.');
      return;
    }
    const hours = Number(estimatedHours);
    if (!Number.isFinite(hours) || hours < 1) {
      showError('Estimated hours must be at least 1.');
      return;
    }

    setSaving(true);
    try {
      await updateCourse(course.id, {
        title: title.trim(),
        slug: cleanedSlug,
        summary: summary.trim(),
        description: description.trim(),
        category: category.trim() || undefined,
        skillLevel,
        targetGrade: targetGrade.trim() || undefined,
        estimatedHours: hours,
        status,
        ...(isOwnerOrAdmin
          ? {
              gradeId: gradeId || null,
              classId: classId || null,
              subjectId: subjectId || null,
            }
          : {}),
      });
      success('Course updated');
      onClose();
      await onUpdated();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to update course');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await deleteCourse(course.id);
      success(`Deleted "${course.title}"`);
      onClose();
      onDeleted();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to delete course');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Edit Course"
      maxWidth="lg"
      footer={
        confirmDelete ? (
          <div className="flex w-full items-center justify-between gap-2">
            <span className="text-xs font-medium text-red-700">
              Delete this course and all its sections/lessons?
            </span>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => setConfirmDelete(false)}>
                Cancel
              </Button>
              <Button size="sm" variant="danger" onClick={handleDelete} isLoading={deleting}>
                Confirm Delete
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex w-full items-center justify-between gap-2">
            <Button
              size="sm"
              variant="ghost"
              className="text-red-600 hover:bg-red-50"
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 className="h-3.5 w-3.5 mr-1" /> Delete Course
            </Button>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button size="sm" variant="green" type="submit" form="edit-course-form" isLoading={saving}>
                Save Changes
              </Button>
            </div>
          </div>
        )
      }
    >
      <form id="edit-course-form" onSubmit={handleSave} className="space-y-4">
        <Input
          label="Course Title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          required
          minLength={2}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label="URL Slug"
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            helperText="Lowercase letters, numbers, hyphens"
            required
          />
          <Select
            label="Publication Status"
            value={status}
            onChange={(e) => setStatus(e.target.value as 'DRAFT' | 'PUBLISHED' | 'ARCHIVED')}
            options={STATUS_OPTIONS}
          />
        </div>

        <Input
          label="Summary"
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          placeholder="Short one-line overview"
        />

        <div>
          <label className="block text-sm font-medium text-ink-secondary mb-1.5">
            Description
          </label>
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Full course description..."
            className="w-full rounded-xl border border-slate-200 bg-white/80 px-3 py-2 text-sm text-ink-primary focus:border-brandBlue-500 focus:outline-none focus:ring-2 focus:ring-brandBlue-500/20"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Input
            label="Category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          />
          <Select
            label="Skill Level"
            value={skillLevel}
            onChange={(e) => setSkillLevel(e.target.value)}
            options={SKILL_LEVEL_OPTIONS}
          />
          <Input
            label="Estimated Hours"
            type="number"
            min={1}
            value={estimatedHours}
            onChange={(e) => setEstimatedHours(e.target.value)}
            required
          />
        </div>

        <Input
          label="Target Grade Label"
          value={targetGrade}
          onChange={(e) => setTargetGrade(e.target.value)}
          placeholder="e.g. Grade 5"
        />

        {isOwnerOrAdmin && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            <Select
              label="Grade"
              value={gradeId}
              onChange={(e) => setGradeId(e.target.value)}
              options={[
                { value: '', label: 'Unassigned (All)' },
                ...grades.map((g) => ({ value: g.id, label: g.name })),
              ]}
            />
            <Select
              label="Classroom"
              value={classId}
              onChange={(e) => setClassId(e.target.value)}
              options={[
                { value: '', label: 'No classroom' },
                ...classes.map((c) => ({ value: c.id, label: c.name })),
              ]}
            />
            <Select
              label="Subject"
              value={subjectId}
              onChange={(e) => setSubjectId(e.target.value)}
              options={[
                { value: '', label: 'No subject' },
                ...subjects.map((s) => ({ value: s.id, label: `${s.name} (${s.code})` })),
              ]}
            />
          </div>
        )}
      </form>
    </Modal>
  );
};

interface SectionEditorModalProps {
  isOpen: boolean;
  onClose: () => void;
  courseId: string;
  section: SectionItem | null;
  defaultOrderIndex: number;
  onSaved: () => Promise<void> | void;
}

export const SectionEditorModal: React.FC<SectionEditorModalProps> = ({
  isOpen,
  onClose,
  courseId,
  section,
  defaultOrderIndex,
  onSaved,
}) => {
  const { success, error: showError } = useToast();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [orderIndex, setOrderIndex] = useState(String(defaultOrderIndex));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setTitle(section?.title || '');
    setDescription(section?.description || '');
    setOrderIndex(String(section ? section.orderIndex : defaultOrderIndex));
  }, [isOpen, section, defaultOrderIndex]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        title: title.trim(),
        description: description.trim() || null,
        orderIndex: Number.parseInt(orderIndex, 10) || 0,
      };
      if (section) {
        await updateCourseSection(section.id, payload);
        success('Section updated');
      } else {
        await addCourseSection(courseId, payload);
        success('Section added');
      }
      onClose();
      await onSaved();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to save section');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={section ? 'Edit Section' : 'Add Section / Module'}
      footer={
        <>
          <Button size="sm" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button size="sm" variant="green" type="submit" form="section-editor-form" isLoading={saving}>
            {section ? 'Save Section' : 'Add Section'}
          </Button>
        </>
      }
    >
      <form id="section-editor-form" onSubmit={handleSubmit} className="space-y-4">
        <Input
          label="Section Title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="e.g. Unit 1: Fractions & Decimals"
          required
          minLength={2}
        />
        <Input
          label="Description (Optional)"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="What students will learn in this section"
        />
        <Input
          label="Order Index"
          type="number"
          value={orderIndex}
          onChange={(e) => setOrderIndex(e.target.value)}
        />
      </form>
    </Modal>
  );
};

interface LessonEditorModalProps {
  isOpen: boolean;
  onClose: () => void;
  sectionId: string;
  sectionTitle: string;
  lesson: LessonItem | null;
  defaultOrderIndex: number;
  quizzes: QuizSummary[];
  assignments: AssignmentItem[];
  codingLabs: CodingExerciseItem[];
  onSaved: () => Promise<void> | void;
}

export const LessonEditorModal: React.FC<LessonEditorModalProps> = ({
  isOpen,
  onClose,
  sectionId,
  sectionTitle,
  lesson,
  defaultOrderIndex,
  quizzes,
  assignments,
  codingLabs,
  onSaved,
}) => {
  const { success, error: showError } = useToast();
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);
  const [type, setType] = useState<EditableLessonType>('TEXT');
  const [description, setDescription] = useState('');
  const [orderIndex, setOrderIndex] = useState(String(defaultOrderIndex));
  const [durationSec, setDurationSec] = useState('300');
  const [isPreview, setIsPreview] = useState(false);
  const [textContent, setTextContent] = useState('');
  const [videoAssetId, setVideoAssetId] = useState('');
  const [externalVideoUrl, setExternalVideoUrl] = useState('');
  const [videoAssets, setVideoAssets] = useState<VideoAssetSummary[]>([]);
  const [linkedQuizId, setLinkedQuizId] = useState('');
  const [linkedAssignmentId, setLinkedAssignmentId] = useState('');
  const [linkedCodingExerciseId, setLinkedCodingExerciseId] = useState('');
  const [resources, setResources] = useState<LessonResourceItem[]>([]);
  const [queuedFiles, setQueuedFiles] = useState<File[]>([]);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [deletingResourceId, setDeletingResourceId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setTitle(lesson?.title || '');
    setSlug(lesson?.slug || '');
    setSlugEdited(Boolean(lesson));
    setType(((lesson?.type as EditableLessonType) || 'TEXT'));
    setDescription(lesson?.description || '');
    setOrderIndex(String(lesson ? lesson.orderIndex : defaultOrderIndex));
    setDurationSec(String(lesson?.durationSec ?? 300));
    setIsPreview(Boolean(lesson?.isPreview));
    setTextContent(lesson?.textContent || '');
    setVideoAssetId(lesson?.videoAssetId || '');
    setExternalVideoUrl(lesson?.externalVideoUrl || '');
    setLinkedQuizId(lesson?.quizzes?.[0]?.id || '');
    setLinkedAssignmentId(lesson?.assignments?.[0]?.id || '');
    setLinkedCodingExerciseId(lesson?.codingExercises?.[0]?.id || '');
    setResources(lesson?.resources || []);
    setQueuedFiles([]);
    setUploadingDoc(false);
    setDeletingResourceId(null);

    listMediaAssets()
      .then((assets) => setVideoAssets(assets))
      .catch(() => setVideoAssets([]));
  }, [isOpen, lesson, defaultOrderIndex]);

  const handleTitleChange = (value: string) => {
    setTitle(value);
    if (!slugEdited) {
      setSlug(slugify(value));
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size > MAX_DOCUMENT_BYTES) {
      showError(`"${file.name}" exceeds the 5 MB upload limit.`);
      return;
    }

    if (!lesson) {
      setQueuedFiles((prev) => [...prev, file]);
      return;
    }

    setUploadingDoc(true);
    try {
      const contentBase64 = await readFileAsBase64(file);
      const uploaded = await uploadLessonResource(lesson.id, {
        title: file.name,
        fileName: file.name,
        contentBase64,
      });
      setResources((prev) => [...prev, uploaded]);
      success(`Uploaded "${file.name}"`);
      await onSaved();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to upload document');
    } finally {
      setUploadingDoc(false);
    }
  };

  const handleDeleteResource = async (resource: LessonResourceItem) => {
    if (!lesson) return;
    setDeletingResourceId(resource.id);
    try {
      await deleteLessonResource(lesson.id, resource.id);
      setResources((prev) => prev.filter((r) => r.id !== resource.id));
      success(`Removed "${resource.title}"`);
      await onSaved();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to delete document');
    } finally {
      setDeletingResourceId(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedSlug = slugify(slug || title);
    if (cleanedSlug.length < 2) {
      showError('Lesson slug must be at least 2 lowercase letters, numbers, or hyphens.');
      return;
    }

    const trimmedVideoUrl = externalVideoUrl.trim();
    if (type === 'VIDEO' && trimmedVideoUrl && !parseVideoLink(trimmedVideoUrl)) {
      showError('Video link must be a valid http:// or https:// URL.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        title: title.trim(),
        slug: cleanedSlug,
        type,
        description: description.trim() || null,
        orderIndex: Number.parseInt(orderIndex, 10) || 0,
        durationSec: Math.max(0, Number.parseInt(durationSec, 10) || 0),
        isPreview,
        textContent: textContent.trim() || null,
        videoAssetId: type === 'VIDEO' ? videoAssetId || null : null,
        externalVideoUrl: type === 'VIDEO' ? trimmedVideoUrl || null : null,
        linkedQuizId: type === 'QUIZ_REF' ? linkedQuizId || null : null,
        linkedAssignmentId: type === 'ASSIGNMENT_REF' ? linkedAssignmentId || null : null,
        linkedCodingExerciseId: type === 'CODE_LAB_REF' ? linkedCodingExerciseId || null : null,
      };
      if (lesson) {
        await updateCourseLesson(lesson.id, payload);
        success('Lesson updated');
      } else {
        const created = await addCourseLesson(sectionId, payload);
        if (type === 'DOCUMENT' && queuedFiles.length > 0) {
          for (const file of queuedFiles) {
            const contentBase64 = await readFileAsBase64(file);
            await uploadLessonResource(created.id, {
              title: file.name,
              fileName: file.name,
              contentBase64,
            });
          }
          success(
            `Lesson added with ${queuedFiles.length} document${queuedFiles.length === 1 ? '' : 's'}`
          );
        } else {
          success('Lesson added');
        }
      }
      onClose();
      await onSaved();
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Failed to save lesson');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={lesson ? 'Edit Lesson' : `Add Lesson to "${sectionTitle}"`}
      maxWidth="lg"
      footer={
        <>
          <Button size="sm" variant="outline" onClick={onClose} disabled={saving || uploadingDoc}>
            Cancel
          </Button>
          <Button
            size="sm"
            variant="green"
            type="submit"
            form="lesson-editor-form"
            isLoading={saving}
            disabled={uploadingDoc}
          >
            {lesson ? 'Save Lesson' : 'Add Lesson'}
          </Button>
        </>
      }
    >
      <form id="lesson-editor-form" onSubmit={handleSubmit} className="space-y-4">
        <Input
          label="Lesson Title"
          value={title}
          onChange={(e) => handleTitleChange(e.target.value)}
          placeholder="e.g. Lesson 1: Equivalent Fractions"
          required
          minLength={2}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label="URL Slug"
            value={slug}
            onChange={(e) => {
              setSlugEdited(true);
              setSlug(e.target.value);
            }}
            helperText="Unique within this section"
            required
          />
          <Select
            label="Lesson Type"
            value={type}
            onChange={(e) => setType(e.target.value as EditableLessonType)}
            options={LESSON_TYPE_OPTIONS}
          />
        </div>

        {/* TYPE-SPECIFIC SUPPORTED DATA SECTION */}
        {type === 'DOCUMENT' && (
          <div className="rounded-xl border border-brandTeal-200/80 bg-brandTeal-50/40 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-ink-primary">
                  Lesson Documents (PDF, Word, PPT, Excel, TXT, Images)
                </p>
                <p className="text-xs text-ink-muted">
                  PDFs, Word (.docx), images, and text preview inline. Legacy .doc, PPT, and Excel docs download safely. Max 5 MB per file.
                </p>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-brandTeal-300 bg-white px-3 py-1.5 text-xs font-semibold text-brandTeal-700 hover:bg-brandTeal-50 transition-colors">
                <Upload className="h-3.5 w-3.5" />
                {uploadingDoc ? 'Uploading...' : 'Upload File'}
                <input
                  type="file"
                  accept={ACCEPTED_DOCUMENT_TYPES}
                  onChange={handleFileSelected}
                  disabled={uploadingDoc}
                  className="sr-only"
                />
              </label>
            </div>

            {lesson ? (
              resources.length === 0 ? (
                <p className="text-xs text-slate-500 italic">
                  No documents uploaded yet. Click &ldquo;Upload File&rdquo; to attach a PDF or Word document.
                </p>
              ) : (
                <ul className="space-y-2">
                  {resources.map((res) => (
                    <li
                      key={res.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <FileText className="h-4 w-4 text-brandTeal-600 shrink-0" />
                        <span className="font-medium text-slate-900 truncate">{res.title}</span>
                        {res.fileType && (
                          <Badge variant="blue" size="sm">
                            {res.fileType.toUpperCase()}
                          </Badge>
                        )}
                        {res.fileSizeBytes ? (
                          <span className="text-slate-400">{formatBytes(res.fileSizeBytes)}</span>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-1">
                        {res.previewUrl && (
                          <a
                            href={res.previewUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="p-1 text-slate-500 hover:text-brandBlue-600"
                            title="Preview"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        )}
                        <a
                          href={res.downloadUrl}
                          className="p-1 text-slate-500 hover:text-brandGreen-600"
                          title="Download"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </a>
                        <button
                          type="button"
                          onClick={() => handleDeleteResource(res)}
                          disabled={deletingResourceId === res.id}
                          className="p-1 text-slate-400 hover:text-red-600 disabled:opacity-50"
                          title="Remove document"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )
            ) : queuedFiles.length === 0 ? (
              <p className="text-xs text-slate-500 italic">
                Select a PDF or Word doc now—it will upload automatically when you click &ldquo;Add Lesson&rdquo;.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {queuedFiles.map((f, idx) => (
                  <li
                    key={`${f.name}-${idx}`}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
                  >
                    <span className="flex items-center gap-2 truncate">
                      <FileText className="h-3.5 w-3.5 text-brandTeal-600 shrink-0" />
                      <span className="truncate font-medium text-slate-800">{f.name}</span>
                      <span className="text-slate-400">{formatBytes(f.size)}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setQueuedFiles((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-slate-400 hover:text-red-600"
                      title="Remove queued file"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {type === 'VIDEO' && (() => {
          const parsedLink = parseVideoLink(externalVideoUrl);
          return (
            <div className="rounded-xl border border-blue-200/80 bg-blue-50/40 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-primary">
                  <Video className="h-4 w-4 text-brandBlue-600" />
                  Video Link
                </span>
                {parsedLink && (
                  <Badge variant={parsedLink.embedUrl ? 'green' : 'blue'} size="sm">
                    {parsedLink.label}
                  </Badge>
                )}
              </div>

              <Input
                label="YouTube, Google Drive, Vimeo, Loom, MP4, or any video URL"
                type="url"
                value={externalVideoUrl}
                onChange={(e) => setExternalVideoUrl(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=... or https://drive.google.com/file/d/.../view"
              />

              <p className="text-xs text-slate-600">
                YouTube, Google Drive, Vimeo, Loom, and direct <code>.mp4/.webm</code> links play directly inside the lesson. For Google Drive, set sharing to <strong>Anyone with the link can view</strong>. Any other valid video link opens cleanly via an external player button.
              </p>

              {videoAssets.length > 0 && (
                <Select
                  label="Or link a Cloudflare Stream Video Asset (optional)"
                  value={videoAssetId}
                  onChange={(e) => setVideoAssetId(e.target.value)}
                  options={[
                    { value: '', label: 'None selected' },
                    ...videoAssets.map((asset) => ({
                      value: asset.id,
                      label: `${asset.title} (${asset.status})`,
                    })),
                  ]}
                />
              )}
            </div>
          );
        })()}

        {type === 'QUIZ_REF' && (
          <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-4 space-y-2">
            <Select
              label="Linked Course Quiz"
              value={linkedQuizId}
              onChange={(e) => setLinkedQuizId(e.target.value)}
              options={[
                { value: '', label: 'Select a quiz from this course...' },
                ...quizzes.map((q) => ({
                  value: q.id,
                  label: `${q.title} (${q.status})`,
                })),
              ]}
            />
            {quizzes.length === 0 && (
              <p className="text-xs text-slate-600">
                No quizzes exist for this course yet. Create one under Assessments &amp; Labs first.
              </p>
            )}
          </div>
        )}

        {type === 'ASSIGNMENT_REF' && (
          <div className="rounded-xl border border-amber-200/80 bg-amber-50/40 p-4 space-y-2">
            <Select
              label="Linked Practical Assignment"
              value={linkedAssignmentId}
              onChange={(e) => setLinkedAssignmentId(e.target.value)}
              options={[
                { value: '', label: 'Select an assignment from this course...' },
                ...assignments.map((a) => ({
                  value: a.id,
                  label: `${a.title} (${a.status})`,
                })),
              ]}
            />
            {assignments.length === 0 && (
              <p className="text-xs text-slate-600">
                No assignments exist for this course yet. Create one under Assessments &amp; Labs first.
              </p>
            )}
          </div>
        )}

        {type === 'CODE_LAB_REF' && (
          <div className="rounded-xl border border-cyan-200/80 bg-cyan-50/40 p-4 space-y-2">
            <Select
              label="Linked Coding Lab"
              value={linkedCodingExerciseId}
              onChange={(e) => setLinkedCodingExerciseId(e.target.value)}
              options={[
                { value: '', label: 'Select a coding lab from this course...' },
                ...codingLabs.map((ex) => ({
                  value: ex.id,
                  label: `${ex.title} (${ex.language})`,
                })),
              ]}
            />
            {codingLabs.length === 0 && (
              <p className="text-xs text-slate-600">
                No coding labs exist for this course yet. Create one under Assessments &amp; Labs first.
              </p>
            )}
          </div>
        )}

        <Input
          label="Short Description (Optional)"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Summary shown on the lesson"
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label="Order Index"
            type="number"
            value={orderIndex}
            onChange={(e) => setOrderIndex(e.target.value)}
          />
          <Input
            label="Duration (seconds)"
            type="number"
            min={0}
            value={durationSec}
            onChange={(e) => setDurationSec(e.target.value)}
          />
        </div>

        <label className="flex items-center gap-2 text-sm text-ink-secondary">
          <input
            type="checkbox"
            checked={isPreview}
            onChange={(e) => setIsPreview(e.target.checked)}
            className="rounded border-slate-300"
          />
          Allow preview
        </label>

        <div>
          <label className="block text-sm font-medium text-ink-secondary mb-1.5">
            {type === 'TEXT' ? 'Lesson Text Content' : 'Lesson Notes / Instructions (Optional)'}
          </label>
          <textarea
            rows={type === 'TEXT' ? 5 : 3}
            value={textContent}
            onChange={(e) => setTextContent(e.target.value)}
            placeholder={
              type === 'TEXT'
                ? 'Write the reading material for this lesson...'
                : 'Optional notes or instructions shown alongside this lesson...'
            }
            className="w-full rounded-xl border border-slate-200 bg-white/80 px-3 py-2 text-sm text-ink-primary focus:border-brandBlue-500 focus:outline-none focus:ring-2 focus:ring-brandBlue-500/20"
          />
        </div>
      </form>
    </Modal>
  );
};

interface ConfirmDeleteModalProps {
  isOpen: boolean;
  title: string;
  description: string;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}

export const ConfirmDeleteModal: React.FC<ConfirmDeleteModalProps> = ({
  isOpen,
  title,
  description,
  onClose,
  onConfirm,
}) => {
  const [busy, setBusy] = useState(false);

  const handleConfirm = async () => {
    setBusy(true);
    try {
      await onConfirm();
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      maxWidth="sm"
      footer={
        <>
          <Button size="sm" variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button size="sm" variant="danger" onClick={handleConfirm} isLoading={busy}>
            Delete
          </Button>
        </>
      }
    >
      <p className="text-sm text-slate-600">{description}</p>
    </Modal>
  );
};

export async function performDeleteSection(
  sectionId: string,
  onDone: () => Promise<void> | void,
  onSuccess: (msg: string) => void,
  onError: (msg: string) => void
) {
  try {
    await deleteCourseSection(sectionId);
    onSuccess('Section deleted');
    await onDone();
  } catch (err) {
    onError(err instanceof Error ? err.message : 'Failed to delete section');
  }
}

export async function performDeleteLesson(
  lessonId: string,
  onDone: () => Promise<void> | void,
  onSuccess: (msg: string) => void,
  onError: (msg: string) => void
) {
  try {
    await deleteCourseLesson(lessonId);
    onSuccess('Lesson deleted');
    await onDone();
  } catch (err) {
    onError(err instanceof Error ? err.message : 'Failed to delete lesson');
  }
}
