import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { validateBody } from '../../middleware/validate.js';
import { AuthedRequest, requireAdmin, requireAuth, requireMediaAuth } from '../../middleware/auth.js';
import {
  assertChairmanFilename,
  assertChairmanVideoUrl,
  autoMapChairmanVideos,
  chairmanDir,
  chairmanFileExists,
  chairmanFilePath,
  listChairmanVideoFiles,
  normalizeFirstNameKey,
} from '../../lib/chairman.js';
import { getSettings } from '../../lib/settings.js';
import type { ChairmanVideo, ChairmanVideoSource } from '@prisma/client';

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

const sourceTypeSchema = z.enum(['FILE', 'URL']);

const mapSchema = z
  .object({
    firstNameKey: z.string().trim().min(1).max(40),
    sourceType: sourceTypeSchema.default('FILE'),
    filename: z.string().trim().min(1).optional(),
    sourceUrl: z.string().trim().min(1).max(2000).optional(),
    active: z.boolean().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.sourceType === 'FILE' && !v.filename) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Select a video file', path: ['filename'] });
    }
    if (v.sourceType === 'URL' && !v.sourceUrl) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Enter a video URL', path: ['sourceUrl'] });
    }
  });

const patchSchema = z
  .object({
    firstNameKey: z.string().trim().min(1).max(40).optional(),
    sourceType: sourceTypeSchema.optional(),
    filename: z.string().trim().min(1).nullable().optional(),
    sourceUrl: z.string().trim().min(1).max(2000).nullable().optional(),
    active: z.boolean().optional(),
  })
  .refine(
    (v) =>
      v.firstNameKey !== undefined ||
      v.sourceType !== undefined ||
      v.filename !== undefined ||
      v.sourceUrl !== undefined ||
      v.active !== undefined,
    { message: 'No fields to update' },
  );

const applySchema = z.object({
  resetViewed: z.boolean().optional(),
});

const autoMapSchema = z.object({
  mode: z.enum(['overwrite', 'unassigned']),
});

function normalizeMappingKey(raw: string) {
  const key = normalizeFirstNameKey(raw);
  if (!key) throw new AppError(400, 'Enter a valid first name key');
  return key;
}

function mappingSource(video: Pick<ChairmanVideo, 'sourceType' | 'filename' | 'sourceUrl'>) {
  const fileExists = Boolean(video.filename && chairmanFileExists(video.filename));
  const sourceReady =
    video.sourceType === 'URL' ? Boolean(video.sourceUrl) : fileExists;
  return { fileExists, sourceReady };
}

function publicVideo(video: ChairmanVideo) {
  return { ...video, ...mappingSource(video) };
}

function sourceFields(sourceType: ChairmanVideoSource, filename?: string | null, sourceUrl?: string | null) {
  if (sourceType === 'URL') {
    if (!sourceUrl) throw new AppError(400, 'Enter a video URL');
    return {
      sourceType,
      filename: null as string | null,
      sourceUrl: assertChairmanVideoUrl(sourceUrl),
    };
  }
  if (!filename) throw new AppError(400, 'Select a video file');
  return {
    sourceType,
    filename: assertChairmanFilename(filename),
    sourceUrl: null as string | null,
  };
}

export const chairmanRouter = Router();

chairmanRouter.get('/videos', requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const videos = await prisma.chairmanVideo.findMany({ orderBy: { firstNameKey: 'asc' } });
    res.json({ videos: videos.map(publicVideo) });
  } catch (err) {
    next(err);
  }
});

chairmanRouter.get('/files', requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    res.json({ files: listChairmanVideoFiles() });
  } catch (err) {
    next(err);
  }
});

chairmanRouter.post(
  '/auto-map',
  requireAuth,
  requireAdmin,
  validateBody(autoMapSchema),
  async (req, res, next) => {
    try {
      const { mode } = req.body as z.infer<typeof autoMapSchema>;
      const result = await autoMapChairmanVideos({ mode });
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

chairmanRouter.post('/videos', requireAuth, requireAdmin, validateBody(mapSchema), async (req, res, next) => {
  try {
    const body = req.body as z.infer<typeof mapSchema>;
    const firstNameKey = normalizeMappingKey(body.firstNameKey);
    const source = sourceFields(body.sourceType, body.filename, body.sourceUrl);
    const created = await prisma.chairmanVideo.upsert({
      where: { firstNameKey },
      create: {
        firstNameKey,
        ...source,
        active: body.active ?? true,
      },
      update: { ...source, active: body.active ?? true },
    });
    res.status(201).json({ video: publicVideo(created) });
  } catch (err) {
    next(err);
  }
});

chairmanRouter.patch('/videos/:id', requireAuth, requireAdmin, validateBody(patchSchema), async (req, res, next) => {
  try {
    const body = req.body as z.infer<typeof patchSchema>;
    const existing = await prisma.chairmanVideo.findUnique({ where: { id: req.params.id } });
    if (!existing) throw new AppError(404, 'Mapping not found');

    const firstNameKey = body.firstNameKey !== undefined ? normalizeMappingKey(body.firstNameKey) : undefined;
    const sourceTouched =
      body.sourceType !== undefined || body.filename !== undefined || body.sourceUrl !== undefined;
    const sourceType = body.sourceType ?? existing.sourceType;
    const filename = body.filename !== undefined ? body.filename : existing.filename;
    const sourceUrl = body.sourceUrl !== undefined ? body.sourceUrl : existing.sourceUrl;

    const updated = await prisma.chairmanVideo.update({
      where: { id: existing.id },
      data: {
        ...(firstNameKey !== undefined ? { firstNameKey } : {}),
        ...(sourceTouched ? sourceFields(sourceType, filename, sourceUrl) : {}),
        ...(body.active !== undefined ? { active: body.active } : {}),
      },
    });
    res.json({ video: publicVideo(updated) });
  } catch (err) {
    next(err);
  }
});

chairmanRouter.delete('/videos/:id', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const existing = await prisma.chairmanVideo.findUnique({ where: { id: req.params.id } });
    if (!existing) throw new AppError(404, 'Mapping not found');
    await prisma.chairmanVideo.delete({ where: { id: existing.id } });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

chairmanRouter.post(
  '/videos/:id/apply',
  requireAuth,
  requireAdmin,
  validateBody(applySchema),
  async (req, res, next) => {
    try {
      const video = await prisma.chairmanVideo.findUnique({ where: { id: req.params.id } });
      if (!video) throw new AppError(404, 'Mapping not found');
      if (!mappingSource(video).sourceReady) {
        throw new AppError(400, video.sourceType === 'URL' ? 'Video URL is missing' : 'Video file not found');
      }

      const { resetViewed } = req.body as z.infer<typeof applySchema>;
      const students = await prisma.student.findMany({
        where: { fullName: { not: null } },
        select: { id: true, fullName: true },
      });
      const ids = students
        .filter((s) => s.fullName && normalizeFirstNameKey(s.fullName) === video.firstNameKey)
        .map((s) => s.id);

      if (ids.length === 0) {
        res.json({ updated: 0 });
        return;
      }

      const result = await prisma.student.updateMany({
        where: { id: { in: ids } },
        data: {
          chairmanVideoFilename: video.sourceType === 'FILE' ? video.filename : null,
          chairmanVideoUrl: video.sourceType === 'URL' ? video.sourceUrl : null,
          ...(resetViewed ? { chairmanVideoViewed: false, chairmanVideoPlaybackEnded: false } : {}),
        },
      });
      res.json({ updated: result.count });
    } catch (err) {
      next(err);
    }
  },
);

chairmanRouter.post('/upload', requireAuth, requireAdmin, upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) throw new AppError(400, 'Video file is required');
    res.json({ filename: req.file.filename });
  } catch (err) {
    next(err);
  }
});

chairmanRouter.get('/media/:filename', requireMediaAuth, async (req: AuthedRequest, res, next) => {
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
    res.sendFile(filePath, { acceptRanges: true });
  } catch (err) {
    next(err);
  }
});
