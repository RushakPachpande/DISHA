import { Progress } from '@/components/ui/progress';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export function OccupancyList({
  groups,
}: {
  groups: { id: string; name: string; members: number; capacity: number }[];
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Group occupancy</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {groups.length === 0 ? (
          <p className="text-sm text-muted-foreground">No groups yet.</p>
        ) : (
          groups.map((g) => {
            const pct = g.capacity > 0 ? Math.round((g.members / g.capacity) * 100) : 0;
            return (
              <div key={g.id} className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium">{g.name}</span>
                  <span className="text-muted-foreground">
                    {g.members}/{g.capacity}
                  </span>
                </div>
                <Progress value={pct} />
              </div>
            );
          })
        )}
      </CardContent>
    </Card>
  );
}
