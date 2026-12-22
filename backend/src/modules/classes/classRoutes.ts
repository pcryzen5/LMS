import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { enforceStrictSessionTenant } from '../../middleware/phase4Tenancy.js';
import { requireMinimumRole } from '../../middleware/tenancy.js';
import { requireWritableSubscription } from '../../services/billing/entitlementService.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  addTeachersToClassSubject,
  bootstrapSubjects,
  bulkEnrollStudentsInClass,
  createClass,
  createSubject,
  deleteClass,
  deleteSubject,
  enrollStudentInClass,
  enrollStudentInClassByEmail,
  getClassById,
  listClasses,
  listClassStudents,
  listSubjects,
  removeStudentFromClass,
  removeTeacherFromClassSubject,
  replaceSubjectTeachersForClass,
  updateClass,
  updateSubject,
} from './classController.js';

export const subjectRoutes = Router({ mergeParams: true });
subjectRoutes.use(requireAuth, enforceStrictSessionTenant);

subjectRoutes.get('/', asyncHandler(listSubjects));
subjectRoutes.post(
  '/',
  requireMinimumRole('TENANT_ADMIN'),
  requireWritableSubscription,
  asyncHandler(createSubject)
);
subjectRoutes.post(
  '/bootstrap',
  requireMinimumRole('TENANT_ADMIN'),
  requireWritableSubscription,
  asyncHandler(bootstrapSubjects)
);
subjectRoutes.patch(
  '/:subjectId',
  requireMinimumRole('TENANT_ADMIN'),
  requireWritableSubscription,
  asyncHandler(updateSubject)
);
subjectRoutes.delete(
  '/:subjectId',
  requireMinimumRole('TENANT_ADMIN'),
  requireWritableSubscription,
  asyncHandler(deleteSubject)
);

export const classRoutes = Router({ mergeParams: true });
classRoutes.use(requireAuth, enforceStrictSessionTenant);

classRoutes.get('/', asyncHandler(listClasses));
classRoutes.post(
  '/',
  requireMinimumRole('TENANT_ADMIN'),
  requireWritableSubscription,
  asyncHandler(createClass)
);
classRoutes.get('/:classId', asyncHandler(getClassById));
classRoutes.patch(
  '/:classId',
  requireMinimumRole('TENANT_ADMIN'),
  requireWritableSubscription,
  asyncHandler(updateClass)
);
classRoutes.delete(
  '/:classId',
  requireMinimumRole('TENANT_ADMIN'),
  requireWritableSubscription,
  asyncHandler(deleteClass)
);

// Assign one or multiple TEACHER users per subject on a class
classRoutes.put(
  '/:classId/subjects/:subjectId/teachers',
  requireMinimumRole('TENANT_ADMIN'),
  requireWritableSubscription,
  asyncHandler(replaceSubjectTeachersForClass)
);
classRoutes.post(
  '/:classId/teachers',
  requireMinimumRole('TENANT_ADMIN'),
  requireWritableSubscription,
  asyncHandler(addTeachersToClassSubject)
);
classRoutes.delete(
  '/:classId/subjects/:subjectId/teachers/:teacherUserId',
  requireMinimumRole('TENANT_ADMIN'),
  requireWritableSubscription,
  asyncHandler(removeTeacherFromClassSubject)
);

// Class roster & manual / email student enrollment
classRoutes.get(
  '/:classId/students',
  requireMinimumRole('TEACHER'),
  asyncHandler(listClassStudents)
);
classRoutes.post(
  '/:classId/enrollments',
  requireMinimumRole('TENANT_ADMIN'),
  requireWritableSubscription,
  asyncHandler(enrollStudentInClass)
);
classRoutes.post(
  '/:classId/enrollments/bulk',
  requireMinimumRole('TENANT_ADMIN'),
  requireWritableSubscription,
  asyncHandler(bulkEnrollStudentsInClass)
);
classRoutes.post(
  '/:classId/enroll-email',
  requireMinimumRole('TENANT_ADMIN'),
  requireWritableSubscription,
  asyncHandler(enrollStudentInClassByEmail)
);
classRoutes.delete(
  '/:classId/enrollments/:studentUserId',
  requireMinimumRole('TENANT_ADMIN'),
  requireWritableSubscription,
  asyncHandler(removeStudentFromClass)
);
