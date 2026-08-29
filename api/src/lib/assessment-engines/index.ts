import { AppError } from '../errors.js';
import { computeEnneagramResult, type EnneagramResult } from './enneagram.js';

export type AssessmentEngineType = 'enneagram';

export interface AssessmentAnswerInput {
  dimensionKey: string;
  answeredYes: boolean | null;
}

export type AssessmentResult = EnneagramResult;

export function computeAssessmentResult(
  type: AssessmentEngineType,
  answers: AssessmentAnswerInput[],
): AssessmentResult {
  if (type === 'enneagram') return computeEnneagramResult(answers);
  throw new AppError(400, 'Unsupported assessment type');
}

export { computeEnneagramResult } from './enneagram.js';
export { ENNEAGRAM_TYPES } from './enneagram.js';
export type { EnneagramResult } from './enneagram.js';
