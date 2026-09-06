import type { MetricCell } from '@/components/group-matrix-calc-info';

export function formatMetric(cell: MetricCell) {
  if (cell.kind === 'na') return 'N/A';
  if (cell.kind === 'pending') return 'Pending';
  if (cell.value == null) return '—';
  return `${Math.round(cell.value)}%`;
}
