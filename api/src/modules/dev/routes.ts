import { Router } from 'express';
import { AppError } from '../../lib/errors.js';
import { assertDevMode, isPruneTarget, runPrune } from '../../lib/dev-prune.js';
import { requireAdmin, requireAuth } from '../../middleware/auth.js';

export const devRouter = Router();

devRouter.use((_req, _res, next) => {
  try {
    assertDevMode();
    next();
  } catch (err) {
    next(err);
  }
});

devRouter.post('/prune/:target', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const target = req.params.target;
    if (!isPruneTarget(target)) {
      throw new AppError(400, 'Unknown prune target');
    }
    const result = await runPrune(target);
    res.json({ ok: true, result });
  } catch (err) {
    next(err);
  }
});
