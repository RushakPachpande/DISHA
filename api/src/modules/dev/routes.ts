import { Router } from 'express';
import { z } from 'zod';
import { AppError } from '../../lib/errors.js';
import {
  assertDevMode,
  assertPrunePassword,
  isPruneTarget,
  runPrune,
} from '../../lib/dev-prune.js';
import { requireAdmin, requireAuth } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { requireProgramScope, scopeQuery, type ScopedRequest } from '../../lib/program-scope.js';

export const devRouter = Router();

const pruneBodySchema = z.object({
  password: z.string().min(1, 'Prune password is required'),
});

devRouter.use((_req, _res, next) => {
  try {
    assertDevMode();
    next();
  } catch (err) {
    next(err);
  }
});

devRouter.post(
  '/prune/:target',
  requireAuth,
  requireAdmin,
  requireProgramScope(),
  validateBody(pruneBodySchema),
  async (req: ScopedRequest, res, next) => {
    try {
      const scope = scopeQuery(req);
      const target = req.params.target;
      if (!isPruneTarget(target)) {
        throw new AppError(400, 'Unknown prune target');
      }
      assertPrunePassword(req.body.password);
      const result = await runPrune(target, scope.courseId);
      res.json({ ok: true, result });
    } catch (err) {
      next(err);
    }
  },
);
