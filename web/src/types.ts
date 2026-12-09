export type Category = '재해' | '군사' | '사법' | '보건' | '경제' | '행정' | '천문' | '외교' | '생활' | '기타';

export const CATEGORIES: Category[] = ['재해', '군사', '사법', '보건', '경제', '행정', '천문', '외교', '생활', '기타'];

export const CAT_COLOR: Record<Category, string> = {
  재해: '#b5483a',
  군사: '#6b3f7a',
  사법: '#8a6a22',
  보건: '#3f7a5c',
  경제: '#a8742c',
  행정: '#4a6a8a',
  천문: '#2f4f8f',
  외교: '#2f7a7a',
  생활: '#7a8a3a',
  기타: '#7a756a',
};

export interface County {
  id: string;
  name: string;
  hanja: string;
  short: string;
  grade: string;
  province: string;
  lat: number;
  lon: number;
  radius_km: number;
  modern: string;
  aliases: string[];
  event_count: number;
  first_year: number | null;
  last_year: number | null;
}

export interface Province {
  id: string;
  name: string;
  hanja: string;
  lat: number;
  lon: number;
  event_count: number;
}

export interface SillokEvent {
  id: string;
  date: string;
  leap: boolean;
  solar: string;
  year: number;
  king: string;
  reign_year: number;
  title: string;
  summary: string;
  category: Category;
  tags?: string[];
  role: 'occurred' | 'reported' | 'mentioned';
  confidence: number;
  place_text: string;
  url: string;
  county_id?: string;
  province_id?: string;
}

export interface King {
  name: string;
  start: number;
  end: number;
}

export interface Stats {
  by_year: Record<string, number>;
  by_category: Record<string, number>;
  total_events: number;
  kings: King[];
}

export interface SearchItem {
  id: string;
  t: string[];
}

export type CountRow = [year: number, cat: number, occurred: 0 | 1, n: number];

export interface Counts {
  cats: Category[];
  c: Record<string, CountRow[]>;
  p: Record<string, CountRow[]>;
}
