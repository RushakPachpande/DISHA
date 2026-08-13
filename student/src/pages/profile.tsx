import { useQuery } from '@tanstack/react-query';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

export function ProfilePage() {
  const { user } = useAuth();
  const hist = useQuery({
    queryKey: ['history'],
    queryFn: () =>
      api<{
        attempts: { id: string; quizName: string; status: string; score: number | null; maxScore: number }[];
      }>('/api/students/me/history'),
  });

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>{user?.fullName}</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          <p>{user?.email}</p>
          <p>{user?.phone}</p>
          <p>{user?.specialization?.name}</p>
          <p>{user?.group?.name ? `Group: ${user.group.name}` : 'No group'}</p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Quiz history</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {(hist.data?.attempts ?? []).map((a) => (
            <div key={a.id} className="flex justify-between text-sm">
              <span>{a.quizName}</span>
              <span>{a.score != null ? `${a.score}/${a.maxScore}` : a.status}</span>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
