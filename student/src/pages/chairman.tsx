import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { BrandMark } from '@/components/brand';
import { ThemeToggle } from '@/components/theme-toggle';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

export function ChairmanPage() {
  const { refreshMe } = useAuth();
  const navigate = useNavigate();
  const [src, setSrc] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ['chairman'],
    queryFn: () =>
      api<{ enabled: boolean; viewed: boolean; filename: string | null; url: string | null }>(
        '/api/students/me/chairman-video',
      ),
  });

  useEffect(() => {
    if (!q.data?.url) return;
    let objectUrl: string | null = null;
    void (async () => {
      try {
        const blob = await api<Blob>(q.data.url!);
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
      } catch {
        setSrc(null);
      }
    })();
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [q.data?.url]);

  async function complete() {
    await api('/api/students/me/chairman-video/complete', { method: 'POST' });
    await refreshMe();
    navigate('/');
  }

  return (
    <div className="relative mx-auto flex min-h-svh max-w-md flex-col justify-center p-4 md:max-w-2xl">
      <ThemeToggle className="absolute top-3 right-3" />
      <BrandMark variant="hero" subtitle="A welcome from the Chairman" />
      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Welcome to ASM</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {src ? (
            <video className="w-full rounded-lg bg-black" controls autoPlay src={src} />
          ) : (
            <p className="text-sm text-muted-foreground">
              A personalized video is not available. You can continue.
            </p>
          )}
          <Button variant="success" onClick={() => void complete()}>Continue</Button>
        </CardContent>
      </Card>
    </div>
  );
}
