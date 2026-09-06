export type TimelinePreset = 'today' | 'yesterday' | 'custom';

export type TimelineValue = {
  preset: TimelinePreset;
  from: string;
  to: string;
};
