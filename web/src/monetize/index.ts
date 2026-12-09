import type { Map as MapLibreMap } from 'maplibre-gl';
import { ADS_ENABLED, AFFILIATE_ENABLED } from '../config';

export type AdPlacement = 'list' | 'footer';

export interface AdProvider {
  render(el: HTMLElement, placement: AdPlacement): void;
}

export interface AffiliateProvider {
  mount(map: MapLibreMap, host: HTMLElement): void;
  unmount(): void;
}

let adProvider: AdProvider | null = null;
let affiliateProvider: AffiliateProvider | null = null;

export const setAdProvider = (p: AdProvider) => (adProvider = p);
export const setAffiliateProvider = (p: AffiliateProvider) => (affiliateProvider = p);

export function AdSlot(placement: AdPlacement): HTMLElement | null {
  if (!ADS_ENABLED || !adProvider) return null;
  const el = document.createElement('aside');
  el.className = 'ad-slot';
  el.dataset.label = '광고';
  adProvider.render(el, placement);
  return el;
}

export function AffiliateLayer(map: MapLibreMap, host: HTMLElement): void {
  if (!AFFILIATE_ENABLED || !affiliateProvider) return;
  const layer = document.createElement('div');
  layer.className = 'affiliate-layer';
  layer.dataset.label = '광고';
  host.appendChild(layer);
  affiliateProvider.mount(map, layer);
}
