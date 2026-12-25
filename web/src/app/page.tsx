'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { AuthGate } from '@/components/AuthGate';
import { GenieWorkspace } from '@/components/GenieWorkspace';

export default function HomePage() {
  const supabase = createClient();
  const [loading, setLoading] = useState(true);
  const [sessionInfo, setSessionInfo] = useState<{
    accessToken: string;
    email: string;
  } | null>(null);

  const loadSession = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    if (data.session?.access_token && data.session.user?.email) {
      setSessionInfo({
        accessToken: data.session.access_token,
        email: data.session.user.email,
      });
    } else {
      setSessionInfo(null);
    }
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    loadSession();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.access_token && session.user?.email) {
        setSessionInfo({
          accessToken: session.access_token,
          email: session.user.email,
        });
      } else {
        setSessionInfo(null);
      }
      setLoading(false);
    });
    return () => subscription.unsubscribe();
  }, [loadSession, supabase]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-stone-50 text-stone-500 gap-2 text-sm">
        <Loader2 className="w-5 h-5 animate-spin text-orange-500" />
        Loading Twiggy Genie...
      </div>
    );
  }

  if (!sessionInfo) {
    return <AuthGate onAuthenticated={loadSession} />;
  }

  return (
    <GenieWorkspace
      accessToken={sessionInfo.accessToken}
      userEmail={sessionInfo.email}
      onSignedOut={() => setSessionInfo(null)}
    />
  );
}
