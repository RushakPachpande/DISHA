export const realStudentWhere = { isGhost: false } as const;

export const realActiveStudentWhere = { isActive: true, isGhost: false } as const;

export const realAttendanceRecordWhere = { student: realStudentWhere } as const;

export const realPresentAttendanceWhere = {
  status: 'present' as const,
  student: realStudentWhere,
};
