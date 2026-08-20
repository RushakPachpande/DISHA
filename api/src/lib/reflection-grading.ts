import { env } from '../config/env.js';

export const MATCH_THRESHOLD = env.REFLECTION_MATCH_THRESHOLD;

export type ReflectionReviewStatusValue = 'auto_passed' | 'pending_review' | 'approved' | 'rejected';

export type GradeResult = {
  matchScore: number | null;
  reviewStatus: 'auto_passed' | 'pending_review';
  gradedAt: Date | null;
};

const GRADE_TIMEOUT_MS = 15_000;
const OPENROUTER_CHAT_COMPLETIONS_URL = 'https://openrouter.ai/api/v1/chat/completions';
const OPENROUTER_APP_TITLE = 'ASM PGDM Induction';

function clampScore(value: number) {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, Math.round(value * 10) / 10));
}

function parseMatchScore(payload: unknown) {
  if (!payload || typeof payload !== 'object') return null;
  const raw = (payload as { matchScore?: unknown }).matchScore;
  const score = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN;
  if (!Number.isFinite(score)) return null;
  return clampScore(score);
}

async function requestMatchScore(input: {
  question: string;
  expectedAnswer: string;
  studentAnswer: string;
}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GRADE_TIMEOUT_MS);
  try {
    const response = await fetch(OPENROUTER_CHAT_COMPLETIONS_URL, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${env.OPENROUTER_API_KEY}`,
        'HTTP-Referer': env.STUDENT_APP_URL,
        'X-OpenRouter-Title': OPENROUTER_APP_TITLE,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: env.OPENROUTER_MODEL,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              'You compare a student reflection to an expected answer. Score semantic meaning, not wording. Ignore spelling and grammar when the idea matches. Return JSON only: {"matchScore": number} from 0 to 100.',
          },
          {
            role: 'user',
            content: JSON.stringify({
              question: input.question,
              expectedAnswer: input.expectedAnswer,
              studentAnswer: input.studentAnswer,
            }),
          },
        ],
      }),
    });
    if (!response.ok) {
      throw new Error(`OpenRouter HTTP ${response.status}`);
    }
    const body = (await response.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const content = body.choices?.[0]?.message?.content;
    if (!content) throw new Error('OpenRouter returned empty content');
    return parseMatchScore(JSON.parse(content));
  } finally {
    clearTimeout(timer);
  }
}

export async function gradeReflectionAnswer(input: {
  question: string;
  expectedAnswer: string;
  studentAnswer: string;
}): Promise<GradeResult> {
  if (!env.OPENROUTER_API_KEY?.trim()) {
    console.warn('OPENROUTER_API_KEY missing; reflection sent for manual review');
    return { matchScore: null, reviewStatus: 'pending_review', gradedAt: null };
  }
  try {
    const matchScore = await requestMatchScore(input);
    if (matchScore == null) {
      throw new Error('OpenRouter matchScore missing');
    }
    return {
      matchScore,
      reviewStatus: matchScore >= MATCH_THRESHOLD ? 'auto_passed' : 'pending_review',
      gradedAt: new Date(),
    };
  } catch (err) {
    console.error('reflection grading failed', err);
    return { matchScore: null, reviewStatus: 'pending_review', gradedAt: null };
  }
}

export function reviewStatusLabel(status: ReflectionReviewStatusValue) {
  if (status === 'auto_passed') return 'Auto-pass';
  if (status === 'pending_review') return 'Pending review';
  if (status === 'approved') return 'Approved';
  return 'Rejected';
}
