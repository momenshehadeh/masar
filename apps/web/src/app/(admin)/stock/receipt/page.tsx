'use client';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { Loading } from '@/components/ui';

/** استلام البضاعة صار «فاتورة شراء» مربوطة بمورد مسجّل */
export default function ReceiptPage() {
  const router = useRouter();
  useEffect(() => { router.replace('/purchases/new'); }, [router]);
  return <Loading />;
}
