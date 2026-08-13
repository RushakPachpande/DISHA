import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { validateBody } from '../../middleware/validate.js';
import { AuthedRequest, requireAdmin, requireAuth } from '../../middleware/auth.js';
import { chairmanDir, chairmanFilePath } from '../../lib/chairman.js';
import { getSettings } from '../../lib/settings.js';

fs.mkdirSync(chairmanDir(), { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, chairmanDir()),
    filename: (_req, file, cb) => cb(null, file.originalname.replace(/[^\w.\-]/g, '_')),
  }),
  limits: { fileSize: 80 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype.startsWith('video/')) {
      cb(new Error('Only video uploads are allowed'));
      return;
    }
    cb(null, true);
  },
});

const mapSchema = z.object({
  firstNameKey: z.string().trim().min(1).max(40),
  filename: z.string().trim().min(1),
  active: z.boolean().optional(),
});

export const chairmanRouter = Router();

chairmanRouter.get('/videos', requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const videos = await prisma.chairmanVideo.findMany({ orderBy: { firstNameKey: 'asc' } });
    res.json({ videos });
  } catch (err) {
    next(err);
  }
});

chairmanRouter.post('/videos', requireAuth, requireAdmin, validateBody(mapSchema), async (req, res, next) => {
  try {
    const body = req.body as z.infer<typeof mapSchema>;
    const created = await prisma.chairmanVideo.upsert({
      where: { firstNameKey: body.firstNameKey.toLowerCase() },
      create: {
        firstNameKey: body.firstNameKey.toLowerCase(),
        filename: body.filename,
        active: body.active ?? true,
      },
      update: { filename: body.filename, active: body.active ?? true },
    });
    res.status(201).json({ video: created });
  } catch (err) {
    next(err);
  }
});

chairmanRouter.post('/upload', requireAuth, requireAdmin, upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) throw new AppError(400, 'Video file is required');
    res.json({ filename: req.file.filename });
  } catch (err) {
    next(err);
  }
});

chairmanRouter.get('/media/:filename', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const filename = path.basename(req.params.filename);
    const filePath = chairmanFilePath(filename);
    if (!fs.existsSync(filePath)) {
      throw new AppError(404, 'Video not found');
    }
    if (req.auth?.typ === 'student') {
      const student = await prisma.student.findUnique({ where: { id: req.auth.sub } });
      const settings = await getSettings();
      const allowed =
        student?.chairmanVideoFilename === filename || filename === settings.genericVideoFilename;
      if (!allowed) throw new AppError(403, 'Forbidden');
    }
    res.sendFile(filePath);
  } catch (err) {
    next(err);
  }
});
