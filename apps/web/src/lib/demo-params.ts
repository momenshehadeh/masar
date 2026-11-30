import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * معرّفات الصفحات الديناميكية التي تُبنى مسبقاً في نسخة العرض الثابتة فقط.
 * في التشغيل العادي تُرجع قائمة فارغة فتبقى الصفحات ديناميكية كما هي.
 */
export function demoParams(prefix: string): { id: string }[] {
  if (process.env.NEXT_OUTPUT !== 'export') return [];
  const pages: string[] = JSON.parse(readFileSync(join(process.cwd(), 'public/demo/pages.json'), 'utf8'));
  const ids = new Set<string>();
  for (const p of pages) {
    if (!p.startsWith(prefix + '/')) continue;
    const id = p.slice(prefix.length + 1).split('/')[0];
    if (id && id !== 'new') ids.add(id);
  }
  return [...ids].map((id) => ({ id }));
}
