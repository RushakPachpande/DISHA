import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const AUTH_DIR = path.resolve(__dirname, '.auth');

const studentBaseUrl = 'https://localhost:5173';
const adminBaseUrl = 'http://localhost:5174';

const studentViewport = { width: 390, height: 844 };
const studentScaleFactor = 2;
const adminViewport = { width: 1440, height: 900 };
const adminScaleFactor = 1;

export const APPS = {
  student: {
    name: 'student',
    baseUrl: studentBaseUrl,
    loginPath: '/login',
    viewport: studentViewport,
    deviceScaleFactor: studentScaleFactor,
    authFileName: 'student',
    storageKey: 'induction.auth.student',
    routes: [
      { stem: '01-login', path: '/login', auth: false },
      { stem: '02-register', path: '/register', auth: false },
      { stem: '03-home', path: '/', auth: true },
      { stem: '04-attendance', path: '/attendance', auth: true },
      { stem: '05-attendance-history', path: '/attendance/history', auth: true },
      { stem: '06-score-history', path: '/scores/history', auth: true },
      { stem: '07-quiz-list', path: '/quiz', auth: true },
      { stem: '08-reflection-list', path: '/reflection', auth: true },
      { stem: '09-leaderboard', path: '/leaderboard', auth: true },
      { stem: '10-profile', path: '/profile', auth: true },
    ],
  },
  mentor: {
    name: 'mentor',
    baseUrl: studentBaseUrl,
    loginPath: '/login',
    viewport: studentViewport,
    deviceScaleFactor: studentScaleFactor,
    authFileName: 'mentor',
    storageKey: 'induction.auth.student',
    routes: [
      { stem: '01-login', path: '/login', auth: false },
      { stem: '02-home', path: '/mentor', auth: true },
      { stem: '03-mentor-students', path: '/mentor/students', auth: true },
      { stem: '04-mentor-progress', path: '/mentor/progress', auth: true },
      { stem: '05-mentor-leaderboard', path: '/mentor/leaderboard', auth: true },
      { stem: '06-mentor-profile', path: '/mentor/profile', auth: true },
    ],
  },
  admin: {
    name: 'admin',
    baseUrl: adminBaseUrl,
    loginPath: '/admin/login',
    viewport: adminViewport,
    deviceScaleFactor: adminScaleFactor,
    authFileName: 'admin',
    storageKey: 'induction.auth.admin',
    routes: [
      { stem: '01-login', path: '/admin/login', auth: false },
      { stem: '02-dashboard', path: '/admin', auth: true, dateFilter: true },
      { stem: '03-students', path: '/admin/students', auth: true },
      { stem: '04-groups', path: '/admin/groups', auth: true },
      { stem: '05-attendance', path: '/admin/attendance', auth: true },
      { stem: '06-quizzes', path: '/admin/quizzes', auth: true },
      { stem: '07-reflections', path: '/admin/reflections', auth: true },
      { stem: '08-activities', path: '/admin/activities', auth: true },
      { stem: '09-leaderboards', path: '/admin/leaderboards', auth: true },
      { stem: '10-specializations', path: '/admin/specializations', auth: true },
      { stem: '11-colleges', path: '/admin/colleges', auth: true },
      { stem: '12-chairman', path: '/admin/chairman', auth: true },
      { stem: '13-reports-overview', path: '/admin/reports?tab=overview', auth: true, dateFilter: true },
      { stem: '14-reports-students', path: '/admin/reports?tab=students', auth: true, dateFilter: true },
      { stem: '15-reports-groups', path: '/admin/reports?tab=groups', auth: true, dateFilter: true },
      { stem: '16-reports-attendance', path: '/admin/reports?tab=attendance', auth: true, dateFilter: true },
      { stem: '17-reports-quizzes', path: '/admin/reports?tab=quizzes', auth: true, dateFilter: true },
      { stem: '18-reports-group-matrix', path: '/admin/reports/group-matrix', auth: true },
      {
        stem: '19-reports-group-detail',
        path: '/admin/reports/group-matrix',
        auth: true,
        interactions: ['openFirstGroupDetail'],
      },
      { stem: '20-reattempt', path: '/admin/reattempt', auth: true },
      { stem: '21-settings', path: '/admin/settings', auth: true },
      { stem: '22-admins', path: '/admin/admins', auth: true },
      { stem: '23-mentors', path: '/admin/mentors', auth: true },
      { stem: '24-chairmen', path: '/admin/chairmen', auth: true },
      { stem: '25-profile', path: '/admin/profile', auth: true },
    ],
  },
  chairman: {
    name: 'chairman',
    baseUrl: adminBaseUrl,
    loginPath: '/admin/login',
    viewport: adminViewport,
    deviceScaleFactor: adminScaleFactor,
    authFileName: 'chairman',
    storageKey: 'induction.auth.admin',
    routes: [
      { stem: '01-login', path: '/admin/login', auth: false },
      { stem: '02-dashboard', path: '/admin', auth: true, dateFilter: true },
      { stem: '03-leaderboards', path: '/admin/leaderboards', auth: true },
      { stem: '04-reports-overview', path: '/admin/reports?tab=overview', auth: true, dateFilter: true },
      { stem: '05-reports-students', path: '/admin/reports?tab=students', auth: true, dateFilter: true },
      { stem: '06-reports-groups', path: '/admin/reports?tab=groups', auth: true, dateFilter: true },
      { stem: '07-reports-attendance', path: '/admin/reports?tab=attendance', auth: true, dateFilter: true },
      { stem: '08-reports-quizzes', path: '/admin/reports?tab=quizzes', auth: true, dateFilter: true },
      { stem: '09-reports-group-matrix', path: '/admin/reports/group-matrix', auth: true },
      {
        stem: '10-reports-group-detail',
        path: '/admin/reports/group-matrix',
        auth: true,
        interactions: ['openFirstGroupDetail'],
      },
      { stem: '11-profile', path: '/admin/profile', auth: true },
    ],
  },
};
