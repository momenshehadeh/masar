'use client';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { Spinner } from '@/components/ui';
import { homeFor, useAuth } from '@/lib/auth';

export default function Home() {
  const { user, ready } = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (!ready) return;
    router.replace(user ? homeFor(user.role) : '/login');
  }, [ready, user, router]);
  return <div className="flex min-h-dvh items-center justify-center text-muted"><Spinner size={28} /></div>;
}
