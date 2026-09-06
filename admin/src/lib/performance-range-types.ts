export type PerformanceRangePreset = 'last7' | 'custom';

export type PerformanceRange = {
  preset: PerformanceRangePreset;
  from: string;
  to: string;
};
