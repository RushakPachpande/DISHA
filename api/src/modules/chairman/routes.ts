import { Router, type NextFunction, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import ExcelJS from 'exceljs';
import multer from 'multer';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import {
  excelOrCsvRejectedMessage,
  videoUploadRejectedMessage,
} from '../../lib/user-facing-error.js';
import { requireProgramScope, scopeQuery, type ScopedRequest } from '../../lib/program-scope.js';
import { validateBody } from '../../middleware/validate.js';
import {
  AuthedRequest,
  requireAdmin,
  requireAuth,
  requireMediaAuth,
} from '../../middleware/auth.js';
import {
  assertChairmanFilename,
  assertChairmanVideoUrl,
  autoMapChairmanVideos,
  chairmanDir,
  chairmanFileExists,
  chairmanFilePath,
  findChairmanFileIgnoreCase,
  importChairmanMappings,
  listChairmanVideoFiles,
  mappingKeyFromStudent,
  normalizeGivenNameKey,
  type ChairmanImportRow,
} from '../../lib/chairman.js';
import { getSettings } from '../../lib/settings.js';
import type { ChairmanVideo, ChairmanVideoSource } from '../../generated/prisma/client.js';

fs.mkdirSync(chairmanDir(), { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, chairmanDir()),
    filename: (_req, file, cb) => cb(null, file.originalname.replace(/[^\w.-]/g, '_')),
  }),
  limits: { fileSize: 250 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype.startsWith('video/')) {
      cb(new AppError(400, videoUploadRejectedMessage(file.originalname)));
      return;
    }
    cb(null, true);
  },
});

const importUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const name = file.originalname.toLowerCase();
    const ok =
      name.endsWith('.xlsx') ||
      name.endsWith('.csv') ||
      file.mimetype.includes('spreadsheet') ||
      file.mimetype === 'text/csv' ||
      file.mimetype === 'application/vnd.ms-excel';
    if (!ok) {
      cb(new AppError(400, excelOrCsvRejectedMessage(file.originalname)));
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
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Select a video file',
        path: ['filename'],
      });
    }
    if (v.sourceType === 'URL' && !v.sourceUrl) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Enter a video URL',
        path: ['sourceUrl'],
      });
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

function cellText(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value).trim();
  }
  if (
    typeof value === 'object' &&
    'text' in value &&
    typeof (value as { text: unknown }).text === 'string'
  ) {
    return (value as { text: string }).text.trim();
  }
  return String(value).trim();
}

function videoCellText(value: unknown): string {
  if (value && typeof value === 'object') {
    const cell = value as { hyperlink?: unknown; text?: unknown };
    if (typeof cell.hyperlink === 'string' && cell.hyperlink.trim()) {
      return cell.hyperlink.trim();
    }
  }
  return cellText(value);
}

function headerKey(raw: string) {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '');
}

async function parseMappingImportFile(file: Express.Multer.File): Promise<ChairmanImportRow[]> {
  const workbook = new ExcelJS.Workbook();
  const name = file.originalname.toLowerCase();
  const buffer = Buffer.from(file.buffer);
  if (name.endsWith('.csv') || file.mimetype === 'text/csv') {
    await workbook.csv.read(Readable.from(buffer));
  } else {
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  }
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new AppError(400, 'The file has no worksheet');

  const headers: string[] = [];
  sheet.getRow(1).eachCell((cell, col) => {
    headers[col] = headerKey(cellText(cell.value));
  });
  const alias: Record<string, 'firstName' | 'video'> = {
    firstname: 'firstName',
    first: 'firstName',
    name: 'firstName',
    video: 'video',
    url: 'video',
    filename: 'video',
    file: 'video',
    path: 'video',
    link: 'video',
  };

  const rows: ChairmanImportRow[] = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    let firstName = '';
    let video = '';
    row.eachCell((cell, col) => {
      const key = alias[headers[col] ?? ''];
      if (key === 'firstName') firstName = cellText(cell.value);
      if (key === 'video') video = videoCellText(cell.value);
    });
    if (!firstName && !video) return;
    rows.push({ firstName, video, rowNumber });
  });
  return rows;
}

function normalizeMappingKey(raw: string) {
  const key = normalizeGivenNameKey(raw);
  if (!key) throw new AppError(400, 'Enter a valid first name key');
  return key;
}

function mappingSource(video: Pick<ChairmanVideo, 'sourceType' | 'filename' | 'sourceUrl'>) {
  const fileExists = Boolean(video.filename && chairmanFileExists(video.filename));
  const sourceReady = video.sourceType === 'URL' ? Boolean(video.sourceUrl) : fileExists;
  return { fileExists, sourceReady };
}

function publicVideo(video: ChairmanVideo) {
  return { ...video, ...mappingSource(video) };
}

function sourceFields(
  sourceType: ChairmanVideoSource,
  filename?: string | null,
  sourceUrl?: string | null,
) {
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

chairmanRouter.get('/mappings/sample.xlsx', requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Mappings');
    sheet.columns = [
      { header: 'firstName', key: 'firstName', width: 20 },
      { header: 'video', key: 'video', width: 72 },
    ];
    sheet.addRow({ firstName: 'Rahul', video: 'Rahul.mp4' });
    sheet.addRow({
      firstName: 'Venkatesh',
      video: 'https://drive.google.com/file/d/FILE_ID/view',
    });
    sheet.getRow(1).font = { bold: true };
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', 'attachment; filename="chairman-mappings-sample.xlsx"');
    await workbook.xlsx.write(res);
    res.end();
  } catch (err) {
    next(err);
  }
});

chairmanRouter.post(
  '/mappings/import',
  requireAuth,
  requireAdmin,
  importUpload.single('file'),
  async (req, res, next) => {
    try {
      if (!req.file) throw new AppError(400, 'Excel or CSV file is required');
      const parsedMode = z.enum(['overwrite', 'unassigned']).safeParse(req.body?.mode);
      if (!parsedMode.success) throw new AppError(400, 'Choose Overwrite or Pass');
      const rows = await parseMappingImportFile(req.file);
      if (rows.length === 0) throw new AppError(400, 'No mappings found in the import');
      const result = await importChairmanMappings({ mode: parsedMode.data, rows });
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

chairmanRouter.post(
  '/auto-map',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(autoMapSchema),
  async (req: ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const { mode } = req.body as z.infer<typeof autoMapSchema>;
      const result = await autoMapChairmanVideos({ mode, courseId: scope.courseId });
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

chairmanRouter.post(
  '/videos',
  requireAuth,
  requireAdmin,
  validateBody(mapSchema),
  async (req, res, next) => {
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
  },
);

chairmanRouter.patch(
  '/videos/:id',
  requireAuth,
  requireAdmin,
  validateBody(patchSchema),
  async (req, res, next) => {
    try {
      const body = req.body as z.infer<typeof patchSchema>;
      const existing = await prisma.chairmanVideo.findUnique({ where: { id: req.params.id } });
      if (!existing) throw new AppError(404, 'Mapping not found');

      const firstNameKey =
        body.firstNameKey !== undefined ? normalizeMappingKey(body.firstNameKey) : undefined;
      const sourceTouched =
        body.sourceType !== undefined ||
        body.filename !== undefined ||
        body.sourceUrl !== undefined;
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
  },
);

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
        throw new AppError(
          400,
          video.sourceType === 'URL' ? 'Video URL is missing' : 'Video file not found',
        );
      }

      const { resetViewed } = req.body as z.infer<typeof applySchema>;
      const students = await prisma.student.findMany({
        where: { isGhost: false, OR: [{ firstName: { not: null } }, { fullName: { not: null } }] },
        select: { id: true, firstName: true, fullName: true },
      });
      const ids = students
        .filter((s) => mappingKeyFromStudent(s) === video.firstNameKey)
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

chairmanRouter.post(
  '/upload',
  requireAuth,
  requireAdmin,
  upload.single('file'),
  async (req, res, next) => {
    try {
      if (!req.file) throw new AppError(400, 'Video file is required');
      res.json({ filename: req.file.filename });
    } catch (err) {
      next(err);
    }
  },
);

export async function streamChairmanMediaFile(
  req: AuthedRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    const filename = path.basename(req.params.filename);
    const diskName = findChairmanFileIgnoreCase(filename);
    if (!diskName) {
      throw new AppError(404, 'Video not found');
    }
    const filePath = chairmanFilePath(diskName);
    if (req.mediaAuth) {
      if (req.mediaAuth.filename.toLowerCase() !== diskName.toLowerCase())
        throw new AppError(403, 'Forbidden');
    } else if (req.auth?.typ === 'student') {
      const student = await prisma.student.findUnique({ where: { id: req.auth.sub } });
      if (!student?.courseId) throw new AppError(400, 'Student program is not configured');
      const settings = await getSettings(student.courseId);
      const assigned = student?.chairmanVideoFilename?.toLowerCase();
      const generic = settings.genericVideoFilename.toLowerCase();
      const allowed =
        assigned === diskName.toLowerCase() ||
        generic === diskName.toLowerCase() ||
        generic === filename.toLowerCase();
      if (!allowed) throw new AppError(403, 'Forbidden');
    }
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, no-store');
    res.sendFile(filePath, { acceptRanges: true, headers: { 'Content-Type': 'video/mp4' } });
  } catch (err) {
    next(err);
  }
}

chairmanRouter.get('/media/:filename', requireMediaAuth, streamChairmanMediaFile);
