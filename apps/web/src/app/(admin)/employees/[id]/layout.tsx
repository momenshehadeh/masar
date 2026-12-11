import { demoParams } from '@/lib/demo-params';

// تُستخدم فقط في نسخة العرض الثابتة لتوليد الصفحات المسجّلة مسبقاً
export function generateStaticParams() {
  return demoParams('/employees');
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
