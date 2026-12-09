import type { County } from './types';

function distKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const r = Math.PI / 180;
  const dLat = (bLat - aLat) * r;
  const dLon = (bLon - aLon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

export function nearestCounty(counties: County[]): Promise<County | null> {
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        let best: County | null = null;
        let bd = Infinity;
        for (const c of counties) {
          const d = distKm(latitude, longitude, c.lat, c.lon);
          if (d < bd) [best, bd] = [c, d];
        }
        resolve(best);
      },
      () => resolve(null),
      { maximumAge: 0, timeout: 10000 },
    );
  });
}
