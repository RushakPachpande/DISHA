export function attendanceOverrideCopy(
  next: 'present' | 'absent',
  name: string,
  sessionName: string,
) {
  if (next === 'present') {
    return `${name} will be marked present for ${sessionName}. They can start today's quiz if attendance is required. They cannot scan this QR again — only an administrator can change this mark.`;
  }
  return `${name} will be marked absent for ${sessionName}. They cannot scan this QR again. Existing quiz attempts and scores stay. They cannot start a new quiz today unless they have another present session.`;
}
