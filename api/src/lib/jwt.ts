import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export type JwtRole = 'student' | 'admin' | 'mentor' | 'chairman' | 'super_admin' | 'hod';

export function isAdminPortalRole(role: string | undefined) {
  return role === 'admin' || role === 'chairman' || role === 'super_admin' || role === 'hod';
}

export function isMutatingAdminRole(role: string | undefined) {
  return role === 'admin' || role === 'super_admin';
}

export type JwtPayload = {
  sub: string;
  role: JwtRole;
  sid: string;
  sessionVersion?: number;
  typ: 'student' | 'admin';
};

export type MediaJwtPayload = {
  sub: string;
  typ: 'media';
  filename: string;
};

const MEDIA_TOKEN_EXPIRES_IN = '4h';

export function signToken(payload: JwtPayload): string {
  return jwt.sign(payload, env.JWT_SECRET, { expiresIn: env.JWT_EXPIRES_IN } as jwt.SignOptions);
}

export function verifyToken(token: string): JwtPayload {
  return jwt.verify(token, env.JWT_SECRET) as JwtPayload;
}

export function signMediaToken(payload: { sub: string; filename: string }): string {
  return jwt.sign(
    { sub: payload.sub, typ: 'media', filename: payload.filename } satisfies MediaJwtPayload,
    env.JWT_SECRET,
    { expiresIn: MEDIA_TOKEN_EXPIRES_IN } as jwt.SignOptions,
  );
}

export function tryVerifyMediaToken(token: string): MediaJwtPayload | null {
  try {
    const payload = jwt.verify(token, env.JWT_SECRET) as MediaJwtPayload;
    if (payload.typ !== 'media' || !payload.sub || !payload.filename) return null;
    return payload;
  } catch {
    return null;
  }
}
