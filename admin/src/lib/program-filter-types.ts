export const PROGRAM_FILTER_STORAGE_KEY = 'disha.admin.programFilter';
export const PROGRAM_FILTER_PANEL_STORAGE_KEY = 'disha.admin.programFilterPanelOpen';

/** Multi-college under one course name; courseIds are per-college course row UUIDs. */
export type ProgramFilter = {
  collegeIds: string[];
  courseIds: string[];
};

export type CourseOffering = {
  collegeId: string;
  collegeName: string;
  courseId: string;
  courseName: string;
};

export type CourseGroup = {
  /** Canonical display name (first offering's name). */
  name: string;
  /** Lowercased trim key for grouping. */
  key: string;
  offerings: CourseOffering[];
};

export type ProgramFilterState = {
  filter: ProgramFilter | null;
  filterReady: boolean;
  canUseFilter: boolean;
  draftCourseName: string | null;
  draftCollegeIds: string[];
  setDraftCourseName: (name: string) => void;
  /** Switch course type (discards previous) and commit all colleges under it. */
  selectCourseType: (courseName: string) => Promise<void>;
  /** Switch to a course type (if needed) and toggle/select a college under it. */
  selectCollegeUnderCourse: (courseName: string, collegeId: string) => Promise<void>;
  toggleCollege: (collegeId: string) => void;
  applyFilter: () => Promise<void>;
  resetFilter: () => Promise<void>;
  pending: boolean;
  filterTransitioning: boolean;
  filterLabel: string;
  primaryLabel: string;
};
