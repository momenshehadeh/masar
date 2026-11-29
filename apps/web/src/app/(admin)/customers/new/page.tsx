'use client';
import { PageHeader } from '@/components/ui';
import { CustomerForm } from '../form';

export default function NewCustomerPage() {
  return (
    <>
      <PageHeader title="عميل جديد" back="/customers" />
      <CustomerForm />
    </>
  );
}
