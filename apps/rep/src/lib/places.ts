import type { Customer } from './types';

export function distanceM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000; const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad; const dLng = (lng2 - lng1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** ترتيب تقريبي لأقصر مسار من موقع المندوب: كل مرة أقرب عميل لم يُرتّب بعد (مثل الخادم) */
export function nearestRoute(items: Customer[], lat: number, lng: number): Customer[] {
  const left = items.filter((c) => c.lat != null && c.lng != null);
  const noLoc = items.filter((c) => c.lat == null || c.lng == null);
  const out: Customer[] = [];
  let cur = { lat, lng };
  while (left.length) {
    let bi = 0; let bd = Infinity;
    left.forEach((c, i) => { const d = distanceM(cur.lat, cur.lng, Number(c.lat), Number(c.lng)); if (d < bd) { bd = d; bi = i; } });
    const [n] = left.splice(bi, 1);
    out.push(n);
    cur = { lat: Number(n.lat), lng: Number(n.lng) };
  }
  return [...out, ...noLoc];
}
