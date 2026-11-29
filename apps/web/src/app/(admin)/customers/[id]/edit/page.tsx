'use client';
import { useParams } from 'next/navigation';
import { ErrorBox, Loading, PageHeader } from '@/components/ui';
import { useApi } from '@/lib/hooks';
import { CustomerForm } from '../../form';

export default function EditCustomerPage() {
  const { id } = useParams<{ id: string }>();
  const { data, error, loading } = useApi<any>(`/customers/${id}`);
  return (
    <>
      <PageHeader title={data ? `تعديل: ${data.name}` : 'تعديل عميل'} back={`/customers/${id}`} />
      {error && <ErrorBox message={error} />}
      {loading ? <Loading /> : data && <CustomerForm initial={data} />}
    </>
  );
}
