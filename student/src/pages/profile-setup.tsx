import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { BrandMark } from '@/components/brand';
import { ThemeToggle } from '@/components/theme-toggle';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';

export function ProfileSetupPage() {
  const { user, refreshMe } = useAuth();
  const navigate = useNavigate();
  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [specializationId, setSpecializationId] = useState(user?.specializationId ?? '');
  const [busy, setBusy] = useState(false);
  const specs = useQuery({
    queryKey: ['specializations'],
    queryFn: () => api<{ specializations: { id: string; name: string }[] }>('/api/specializations'),
  });

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/api/students/me', {
        method: 'PUT',
        body: JSON.stringify({ fullName, specializationId }),
      });
      await refreshMe();
      toast.success('Your profile has been completed successfully.');
      navigate('/');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not save profile');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="relative mx-auto flex min-h-svh max-w-md flex-col justify-center p-4">
      <ThemeToggle className="absolute top-3 right-3" />
      <BrandMark variant="hero" subtitle="Complete your profile" />
      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Profile</CardTitle>
        </CardHeader>
        <CardContent>
          <form className="flex flex-col gap-4" onSubmit={onSubmit}>
            <div className="flex flex-col gap-1.5">
              <Label>Email</Label>
              <Input value={user?.email ?? ''} disabled />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Phone</Label>
              <Input value={user?.phone ?? ''} disabled />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="name">Full name</Label>
              <Input
                id="name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="spec">PGDM specialization</Label>
              <Select value={specializationId || undefined} onValueChange={setSpecializationId}>
                <SelectTrigger id="spec">
                  <SelectValue placeholder="Select" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {(specs.data?.specializations ?? []).map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
            <Button variant="success" type="submit" disabled={busy || !specializationId}>
              {busy ? 'Saving…' : 'Save & continue'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
