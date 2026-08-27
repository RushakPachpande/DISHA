import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import path from 'path';
import { env } from './config/env.js';
import { corsOriginCallback } from './lib/cors-origin.js';
import { errorHandler } from './lib/errors.js';
import { requireMediaAuth } from './middleware/auth.js';
import { authRouter } from './modules/auth/routes.js';
import { studentsRouter } from './modules/students/routes.js';
import { specializationsRouter } from './modules/specializations/routes.js';
import { collegesRouter } from './modules/colleges/routes.js';
import { groupsRouter } from './modules/groups/routes.js';
import { chairmanRouter, streamChairmanMediaFile } from './modules/chairman/routes.js';
import { attendanceRouter } from './modules/attendance/routes.js';
import { quizzesRouter } from './modules/quizzes/routes.js';
import { attemptsRouter } from './modules/attempts/routes.js';
import { leaderboardsRouter } from './modules/leaderboards/routes.js';
import { reportsRouter } from './modules/reports/routes.js';
import { activitiesRouter } from './modules/activities/routes.js';
import { adminRouter } from './modules/admin/routes.js';
import { reflectionsRouter } from './modules/reflections/routes.js';
import { assessmentsRouter } from './modules/assessments/routes.js';
import { mentorRouter } from './modules/mentor/routes.js';
import { mountCloudBeaverProxy } from './modules/cloudbeaver/proxy.js';
import { publicRouter } from './modules/public/routes.js';
import { devRouter } from './modules/dev/routes.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  // Before Helmet CSP / express.json so CloudBeaver assets and POSTs work.
  mountCloudBeaverProxy(app);

  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(
    cors({
      origin: corsOriginCallback,
      credentials: true,
      exposedHeaders: ['Content-Disposition'],
    }),
  );
  app.use(cookieParser());
  app.use(express.json({ limit: '4mb' }));

  const limiter = rateLimit({
    windowMs: 60_000,
    max: 600,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => {
      const pathname = req.originalUrl.split('?')[0];
      return (
        req.method === 'GET' &&
        (pathname.includes('/chairman/media/') || pathname.startsWith('/media/chairman/'))
      );
    },
  });
  const authLimiter = rateLimit({
    windowMs: 60_000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => req.method === 'POST' && req.path === '/refresh',
  });

  app.use(
    '/media/questions',
    express.static(path.resolve(env.MEDIA_DIR, 'questions')),
  );
  app.get('/media/chairman/:filename', requireMediaAuth, streamChairmanMediaFile);

  app.get('/health', (_req, res) => {
    res.json({ ok: true, service: 'induction-api', time: new Date().toISOString() });
  });

  app.use('/api', limiter);
  app.use('/api/public', publicRouter);
  app.use('/api/auth', authLimiter, authRouter);
  app.use('/api/students', studentsRouter);
  app.use('/api/specializations', specializationsRouter);
  app.use('/api/colleges', collegesRouter);
  app.use('/api/groups', groupsRouter);
  app.use('/api/chairman', chairmanRouter);
  app.use('/api/attendance', attendanceRouter);
  app.use('/api/quizzes', quizzesRouter);
  app.use('/api/attempts', attemptsRouter);
  app.use('/api/activities', activitiesRouter);
  app.use('/api/leaderboards', leaderboardsRouter);
  app.use('/api/reports', reportsRouter);
  app.use('/api/reflections', reflectionsRouter);
  app.use('/api/assessments', assessmentsRouter);
  app.use('/api/mentor', mentorRouter);
  app.use('/api/admin', adminRouter);
  if (process.env.NODE_ENV !== 'production') {
    app.use('/api/dev', devRouter);
  }

  app.use(errorHandler);
  return app;
}
