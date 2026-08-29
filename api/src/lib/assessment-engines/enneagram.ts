export const ENNEAGRAM_TYPES = [
  { number: 1, label: 'Perfectionist' },
  { number: 2, label: 'Helper' },
  { number: 3, label: 'Achiever' },
  { number: 4, label: 'Creative' },
  { number: 5, label: 'Observer' },
  { number: 6, label: 'Trouble Shooter' },
  { number: 7, label: 'Optimist' },
  { number: 8, label: 'Boss' },
  { number: 9, label: 'Mediator' },
] as const;

export type EnneagramTypeNumber = (typeof ENNEAGRAM_TYPES)[number]['number'];

export interface EnneagramTypeRef {
  number: EnneagramTypeNumber;
  label: string;
}

export interface EnneagramReading extends EnneagramTypeRef {
  yesCount: number;
}

export interface EnneagramBand {
  code: string;
  calculation: string;
  value: number;
  types: EnneagramTypeRef[] | null;
}

export interface EnneagramResult {
  type: 'enneagram';
  analyzedAt: string;
  readings: EnneagramReading[];
  totalYes: number;
  prominent: EnneagramBand[];
  dominant: EnneagramBand[];
  neutral: EnneagramTypeRef[];
}

export interface EnneagramAnswerInput {
  dimensionKey: string;
  answeredYes: boolean | null;
}

function typeByNumber(number: number): EnneagramTypeRef {
  const found = ENNEAGRAM_TYPES.find((row) => row.number === number);
  if (!found) {
    throw new Error(`Unknown Enneagram type ${number}`);
  }
  return { number: found.number, label: found.label };
}

function parseDimensionKey(key: string): EnneagramTypeNumber | null {
  const n = Number.parseInt(key.trim(), 10);
  if (n < 1 || n > 9) return null;
  return n as EnneagramTypeNumber;
}

function typesAtCount(
  counts: Map<EnneagramTypeNumber, number>,
  target: number,
  allowed: Set<EnneagramTypeNumber>,
): EnneagramTypeRef[] | null {
  const types = ENNEAGRAM_TYPES.filter(
    (row) => allowed.has(row.number) && (counts.get(row.number) ?? 0) === target,
  ).map((row) => ({ number: row.number, label: row.label }));
  return types.length > 0 ? types : null;
}

function band(
  code: string,
  calculation: string,
  value: number,
  counts: Map<EnneagramTypeNumber, number>,
  allowed: Set<EnneagramTypeNumber>,
): EnneagramBand {
  return { code, calculation, value, types: typesAtCount(counts, value, allowed) };
}

export function computeEnneagramResult(answers: EnneagramAnswerInput[]): EnneagramResult {
  const counts = new Map<EnneagramTypeNumber, number>();
  for (const row of ENNEAGRAM_TYPES) counts.set(row.number, 0);

  for (const answer of answers) {
    if (answer.answeredYes !== true) continue;
    const typeNumber = parseDimensionKey(answer.dimensionKey);
    if (typeNumber == null) continue;
    counts.set(typeNumber, (counts.get(typeNumber) ?? 0) + 1);
  }

  const values = ENNEAGRAM_TYPES.map((row) => counts.get(row.number) ?? 0);
  const max = Math.max(...values);
  const min = Math.min(...values);

  const prominentAllowed = new Set<EnneagramTypeNumber>();
  const dominantAllowed = new Set<EnneagramTypeNumber>();
  for (const row of ENNEAGRAM_TYPES) {
    const count = counts.get(row.number) ?? 0;
    if (count >= max - 3 && count <= max) prominentAllowed.add(row.number);
    else if (count >= min && count <= min + 3) dominantAllowed.add(row.number);
  }

  const readings: EnneagramReading[] = ENNEAGRAM_TYPES.map((row) => ({
    number: row.number,
    label: row.label,
    yesCount: counts.get(row.number) ?? 0,
  }));

  const totalYes = readings.reduce((sum, row) => sum + row.yesCount, 0);
  const prominent: EnneagramBand[] = [
    band('P0', 'Highest', max, counts, prominentAllowed),
    band('P1', 'P0 - 1', max - 1, counts, prominentAllowed),
    band('P2', 'P0 - 2', max - 2, counts, prominentAllowed),
    band('P3', 'P0 - 3', max - 3, counts, prominentAllowed),
  ];
  const dominant: EnneagramBand[] = [
    band('D0', 'Lowest', min, counts, dominantAllowed),
    band('D1', 'D0 + 1', min + 1, counts, dominantAllowed),
    band('D2', 'D0 + 2', min + 2, counts, dominantAllowed),
    band('D3', 'D0 + 3', min + 3, counts, dominantAllowed),
  ];
  const assigned = new Set<EnneagramTypeNumber>([...prominentAllowed, ...dominantAllowed]);
  const neutral = ENNEAGRAM_TYPES.filter((row) => !assigned.has(row.number)).map((row) =>
    typeByNumber(row.number),
  );

  return {
    type: 'enneagram',
    analyzedAt: new Date().toISOString(),
    readings,
    totalYes,
    prominent,
    dominant,
    neutral,
  };
}
