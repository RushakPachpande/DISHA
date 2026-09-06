import { ArrowLeft } from 'lucide-react';
import { useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';

export function PageBack({
  fallbackTo,
  label = 'Back',
}: {
  fallbackTo: string;
  label?: string;
}) {
  const navigate = useNavigate();

  function goBack() {
    const idx = window.history.state?.idx;
    if (typeof idx === 'number' && idx > 0) {
      navigate(-1);
      return;
    }
    navigate(fallbackTo);
  }

  return (
    <Button type="button" variant="ghost" size="sm" className="-ml-2 w-fit" onClick={goBack}>
      <ArrowLeft className="size-4" />
      {label}
    </Button>
  );
}
