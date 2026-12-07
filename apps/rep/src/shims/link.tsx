import type { AnchorHTMLAttributes } from 'react';

/** بديل next/link داخل التطبيق: التنقل بالـ hash حتى يعمل من ملفات محلية بدون خادم */
export default function Link({ href, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; prefetch?: boolean }) {
  const { prefetch: _p, ...a } = rest as typeof rest & { prefetch?: boolean };
  return <a href={`#${href}`} {...a} />;
}
