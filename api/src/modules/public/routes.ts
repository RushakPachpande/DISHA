import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import { AppError } from '../../lib/errors.js';
import { getSettings } from '../../lib/settings.js';
import { ensurePoliciesDir, policyFilePath, publicRegistrationPolicy } from '../../lib/policy.js';

ensurePoliciesDir();

export const publicRouter = Router();

publicRouter.get('/registration-policy', async (_req, res, next) => {
  try {
    res.json(await publicRegistrationPolicy());
  } catch (err) {
    next(err);
  }
});

publicRouter.get('/policies/:filename', async (req, res, next) => {
  try {
    const filename = path.basename(req.params.filename);
    const settings = await getSettings();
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
