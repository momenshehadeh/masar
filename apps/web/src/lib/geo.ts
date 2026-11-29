export interface Pos { lat: number; lng: number; accuracy?: number }

/** موقع المندوب الحالي؛ يعيد null إن رُفض الإذن أو تعذّر التحديد (يُرسل الطلب بدون موقع) */
export function getPosition(timeoutMs = 10000): Promise<Pos | null> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return resolve(null);
    let done = false;
    const t = setTimeout(() => { if (!done) { done = true; resolve(null); } }, timeoutMs + 500);
    navigator.geolocation.getCurrentPosition(
      (p) => { if (!done) { done = true; clearTimeout(t); resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }); } },
      () => { if (!done) { done = true; clearTimeout(t); resolve(null); } },
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 30000 },
    );
  });
}

export function mapsUrl(lat: string | number, lng: string | number) {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
}

export function uuid(): string {
  const c: Crypto = globalThis.crypto;
  if (typeof c.randomUUID === 'function') return c.randomUUID();
  // احتياطي لمتصفحات قديمة أو سياقات غير آمنة
  const b = new Uint8Array(16);
  c.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
