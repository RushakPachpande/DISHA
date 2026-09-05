import {
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
} from 'recharts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

export type EnneagramTypeRef = { number: number; label: string };
export type EnneagramReading = EnneagramTypeRef & { yesCount: number };
export type EnneagramBand = {
  code: string;
  calculation: string;
  value: number;
  types: EnneagramTypeRef[] | null;
};
export type EnneagramResult = {
  type: 'enneagram';
  analyzedAt: string;
  readings: EnneagramReading[];
  totalYes: number;
  prominent: EnneagramBand[];
  dominant: EnneagramBand[];
  neutral: EnneagramTypeRef[];
};

const ENNEAGRAM_NUMBER_COLORS: Record<number, string> = {
  1: '#e53935',
  2: '#fb8c00',
  3: '#f9a825',
  4: '#43a047',
  5: '#26a69a',
  6: '#1e88e5',
  7: '#8e24aa',
  8: '#d81b60',
  9: '#6d4c41',
};

function formatTypes(types: EnneagramTypeRef[] | null) {
  if (!types || types.length === 0) return 'Nil';
  return types.map((row) => `${row.number} ${row.label}`).join(', ');
}

function EnneagramNumberBadge({ number }: { number: number }) {
  return (
    <span
      className="inline-flex size-7 items-center justify-center rounded-full text-xs font-bold text-white shadow-sm"
      style={{ backgroundColor: ENNEAGRAM_NUMBER_COLORS[number] ?? '#64748b' }}
    >
      {number}
    </span>
  );
}

function BandTable({ title, rows }: { title: string; rows: EnneagramBand[] }) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="overflow-hidden rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead align="start">Code</TableHead>
                <TableHead align="end">Value</TableHead>
                <TableHead align="start" wrap>
                  Personality type
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow
                  key={row.code}
                  className={
                    row.code === 'P0' || row.code === 'D0' ? 'bg-primary/5 font-medium' : undefined
                  }
                >
                  <TableCell align="start" className="font-medium">
                    {row.code}
                  </TableCell>
                  <TableCell align="end" className="tabular-nums">
                    {row.value}
                  </TableCell>
                  <TableCell align="start" wrap>
                    {formatTypes(row.types)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}

export function EnneagramReport({
  name,
  analyzedAt,
  result,
}: {
  name: string;
  analyzedAt?: string;
  result: EnneagramResult;
}) {
  const chartData = result.readings.map((row) => ({
    axis: `${row.number}. ${row.label}`,
    yesCount: row.yesCount,
  }));
  return (
    <div className="flex flex-col gap-4">
      <div className="overflow-hidden rounded-xl border border-primary/20 bg-linear-to-br from-primary/10 via-card to-tech-navy/5 px-5 py-4 shadow-card">
        <p className="text-xs font-semibold tracking-[0.16em] text-primary">
          ENNEAGRAM PERSONALITY REPORT
        </p>
        <h2 className="mt-1 font-display text-2xl font-bold text-foreground">{name}</h2>
        {analyzedAt ? <p className="mt-1 text-sm text-muted-foreground">{analyzedAt}</p> : null}
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Enneagram readings</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-hidden rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Enneagram Number</TableHead>
                  <TableHead align="end">Total 'Yes' Count</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.readings.map((row) => (
                  <TableRow
                    key={row.number}
                    style={{
                      backgroundColor: `${ENNEAGRAM_NUMBER_COLORS[row.number] ?? '#64748b'}14`,
                    }}
                  >
                    <TableCell>
                      <EnneagramNumberBadge number={row.number} />
                    </TableCell>
                    <TableCell align="end" className="tabular-nums">
                      {row.yesCount}
                    </TableCell>
                  </TableRow>
                ))}
                <TableRow className="bg-muted/40">
                  <TableCell align="start" wrap className="font-semibold">
                    Total 'Yes' Counts (1 to 9)
                  </TableCell>
                  <TableCell align="end" className="font-semibold tabular-nums">
                    {result.totalYes}
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Enneagram chart</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="h-96 w-full rounded-lg border bg-muted/20 p-2">
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart data={chartData} cx="50%" cy="50%" outerRadius="74%">
                <PolarGrid stroke="var(--border)" />
                <PolarAngleAxis
                  dataKey="axis"
                  tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
                />
                <PolarRadiusAxis
                  allowDecimals={false}
                  tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }}
                />
                <Radar
                  dataKey="yesCount"
                  stroke="var(--primary)"
                  fill="var(--primary)"
                  fillOpacity={0.28}
                />
              </RadarChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>

      <BandTable title="Prominent types (highest counts)" rows={result.prominent} />
      <BandTable title="Dominant types (lowest counts)" rows={result.dominant} />

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">
            Neutral Feature (Not covered by any of the above)
          </CardTitle>
        </CardHeader>
        <CardContent>
          {result.neutral.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              None — every type is prominent or dominant.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {result.neutral.map((row) => (
                <span
                  key={row.number}
                  className="inline-flex items-center gap-2 rounded-full border bg-muted/40 px-2.5 py-1 text-sm"
                >
                  <EnneagramNumberBadge number={row.number} />
                  {row.number} {row.label}
                </span>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
