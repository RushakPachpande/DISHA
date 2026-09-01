import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';
import { getSettings } from '../../lib/settings.js';
import { ensurePoliciesDir, policyFilePath, publicRegistrationPolicy } from '../../lib/policy.js';

ensurePoliciesDir();

export const publicRouter = Router();

publicRouter.get('/colleges', async (_req, res, next) => {
  try {
    const colleges = await prisma.college.findMany({
      where: { active: true },
      include: {
        courses: {
          where: { active: true },
          orderBy: { name: 'asc' },
          select: { id: true, name: true, code: true },
        },
      },
      orderBy: { name: 'asc' },
    });
    res.json({ colleges });
  } catch (err) {
    next(err);
  }
});

publicRouter.get('/registration-policy', async (req, res, next) => {
  try {
    const courseId = typeof req.query.courseId === 'string' ? req.query.courseId.trim() : '';
    if (!courseId) throw new AppError(400, 'courseId is required');
    res.json(await publicRegistrationPolicy(courseId));
  } catch (err) {
    next(err);
  }
});

publicRouter.get('/policies/:filename', async (req, res, next) => {
  try {
    const courseId = typeof req.query.courseId === 'string' ? req.query.courseId.trim() : '';
    if (!courseId) throw new AppError(400, 'courseId is required');
    const filename = path.basename(req.params.filename);
    const settings = await getSettings(courseId);
    if (!settings.registrationPolicyFilename || settings.registrationPolicyFilename !== filename) {
      throw new AppError(404, 'Policy document not found');
    }
    const filePath = policyFilePath(filename);
    if (!fs.existsSync(filePath)) {
      throw new AppError(404, 'Policy document not found');
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.sendFile(filePath);
  } catch (err) {
    next(err);
  }
});
