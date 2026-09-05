import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, AppWindow, Check, Copy, Globe, Smartphone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { classifyDevice, classifyDevicePlatform } from '@/lib/attendance-permissions';

export function WebViewGate({ children }: { children: React.ReactNode }) {
  const [device] = useState(() => classifyDevice());
  if (device === 'in-app') return <WebViewRoadblock />;
  return <>{children}</>;
}

export function WebViewRoadblock() {
  const [copied, setCopied] = useState(false);
  const timeoutRef = useRef<number | null>(null);
  const platform = classifyDevicePlatform();
  const url = typeof window !== 'undefined' ? window.location.href : '';

  useEffect(() => {
    return () => {
      if (timeoutRef.current) window.clearTimeout(timeoutRef.current);
    };
  }, []);

  const copyUrl = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      if (copyWithTextarea(url)) setCopied(true);
    }
    if (timeoutRef.current) window.clearTimeout(timeoutRef.current);
    timeoutRef.current = window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="flex min-h-svh items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-full bg-amber-100 dark:bg-amber-950">
            <AlertTriangle className="size-7 text-amber-600 dark:text-amber-400" />
          </div>
          <CardTitle className="font-display text-xl">Open this in your browser</CardTitle>
          <CardDescription>
            The in-app browser you are using cannot access your camera or location.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {platform === 'android' ? <AndroidInstructions url={url} /> : null}
          {platform === 'ios' ? <IosInstructions copied={copied} onCopy={copyUrl} /> : null}
          {platform === 'other' ? <OtherInstructions /> : null}
        </CardContent>
      </Card>
    </div>
  );
}

function AndroidInstructions({ url }: { url: string }) {
  const intentUrl = buildAndroidIntentUrl(url);
  return (
    <div className="space-y-4">
      <ol className="list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
        <li>Tap the button below to open this page in Chrome.</li>
        <li>If Chrome is not installed, your phone will open the link in your default browser.</li>
        <li>Sign in again and return to Mark attendance.</li>
      </ol>
      <Button asChild className="w-full" size="lg">
        <a href={intentUrl}>
          <Smartphone className="size-4" />
          Open in Chrome
        </a>
      </Button>
    </div>
  );
}

function IosInstructions({ copied, onCopy }: { copied: boolean; onCopy: () => void }) {
  return (
    <div className="space-y-4">
      <ol className="list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
        <li>Tap the share icon in the toolbar at the bottom.</li>
        <li>
          Scroll and tap <strong>Open in Safari</strong>.
        </li>
        <li>Sign in again and return to Mark attendance.</li>
      </ol>
      <p className="text-sm text-muted-foreground">
        If you do not see Open in Safari, copy the link and paste it into Safari.
      </p>
      <Button className="w-full" size="lg" variant="secondary" onClick={onCopy}>
        {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
        {copied ? 'Link copied' : 'Copy link'}
      </Button>
    </div>
  );
}

function OtherInstructions() {
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Open this link in a full browser such as Chrome, Safari, or Edge. In-app browsers and
        preview windows cannot use the camera or location.
      </p>
      <div className="flex items-center justify-center gap-4 text-muted-foreground">
        <Smartphone className="size-6" />
        <AppWindow className="size-6" />
        <Globe className="size-6" />
      </div>
    </div>
  );
}

function buildAndroidIntentUrl(url: string): string {
  if (!url) return 'https://';
  try {
    const parsed = new URL(url);
    const path = `${parsed.pathname}${parsed.search}`;
    return `intent://${parsed.host}${path}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(url)};end`;
  } catch {
    return `intent://open#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(url)};end`;
  }
}

function copyWithTextarea(text: string): boolean {
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', 'true');
  textarea.style.position = 'fixed';
  textarea.style.left = '-9999px';
  document.body.appendChild(textarea);
  textarea.select();
  try {
    return document.execCommand('copy');
  } finally {
    document.body.removeChild(textarea);
  }
}
