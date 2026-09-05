import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env.js';

const PLEASE_WAIT = 'Please wait while we process your request...';

let inFlight = 0;

export function concurrencyLimit(req: Request, res: Response, next: NextFunction) {
  const max = env.API_MAX_CONCURRENT;
  if (inFlight >= max) {
    res.setHeader('Retry-After', '1');
    return res.status(503).json({ error: PLEASE_WAIT });
  }

  inFlight += 1;
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    inFlight = Math.max(0, inFlight - 1);
  };

  res.on('finish', release);
  res.on('close', release);
  next();
}
