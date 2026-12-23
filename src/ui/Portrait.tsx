import type { ReactNode } from 'react';

const INK = '#1b2229';

interface Look {
  skin: string;
  hair: string;
  coat: string;
  /** Drawn behind the head. */
  back?: ReactNode;
  /** Drawn over the head. */
  front: ReactNode;
}

/** The player, unless they share a neighbor's name: a detective's hat and collar. */
const DETECTIVE: Look = {
  skin: '#e2b48c', hair: '#3b2a22', coat: '#b98a3a',
  front: <><path d="M17 23c0-13 30-13 30 0z" fill="#8a6428" /><path d="M10 24c7-5 37-5 44 0-6 4-38 4-44 0z" fill="#a67a31" /><path d="M17 21h30v3H17z" fill={INK} /></>,
};

const LOOKS: Record<string, Look> = {
  Finn: {
    skin: '#c98d62', hair: '#7a2f1c', coat: '#4f6b6a',
    front: <path d="M19 27c-3-16 27-18 26-1-3-5-7-7-12-7-4 4-9 6-14 8z" fill="#8f3b20" />,
  },
  Cole: {
    skin: '#8d5a3c', hair: '#16181b', coat: '#5a5f7d',
    front: <><path d="M20 25c-1-12 25-12 24 0-4-4-20-4-24 0z" fill="#16181b" /><path d="M21 34c1 13 21 13 22 0-3 3-7 3-11 3s-8 0-11-3z" fill="#16181b" /><path d="M28 39h8" stroke="#8d5a3c" strokeWidth="1.6" /></>,
  },
  Ada: {
    skin: '#f0cfae', hair: '#d9a441', coat: '#7d4a55',
    back: <path d="M17 24c0-16 30-16 30 0v22H17z" fill="#d9a441" />,
    front: <><path d="M19 26c2-10 24-12 26 0-8-1-12-3-15-6-2 3-6 5-11 6z" fill="#e5b658" /><g fill="none" stroke={INK} strokeWidth="1.3"><circle cx="27" cy="31" r="3.8" /><circle cx="37" cy="31" r="3.8" /><path d="M30.800 31h2.400" /></g></>,
  },
  Hugo: {
    skin: '#e6b898', hair: '#8c8f92', coat: '#37474f',
    front: <><path d="M19 22c0-14 26-14 26 0z" fill={INK} /><path d="M14 22h36v3H14z" fill={INK} /><path d="M23 37c3-4 6-3 9-1 3-2 6-3 9 1-4 2-7 2-9 0-2 2-5 2-9 0z" fill="#8c8f92" /></>,
  },
  Ivy: {
    skin: '#a86f4b', hair: '#231a1c', coat: '#9c4a34',
    back: <g fill="#231a1c"><circle cx="20" cy="22" r="8" /><circle cx="44" cy="22" r="8" /><circle cx="32" cy="15" r="10" /><circle cx="17" cy="31" r="6" /><circle cx="47" cy="31" r="6" /></g>,
    front: <><path d="M20 26c3-9 21-9 24 0-6-3-18-3-24 0z" fill="#231a1c" /><g fill="#e5b658"><circle cx="20" cy="38" r="1.800" /><circle cx="44" cy="38" r="1.800" /></g></>,
  },
  Milo: {
    skin: '#f0c9a8', hair: '#5a3d28', coat: '#6d7b46',
    front: <><path d="M17 23c0-12 31-13 31 0l-4 2H20z" fill="#59653a" /><path d="M18 23c8-3 20-3 32 2-10 2-24 2-32-2z" fill="#48522e" /><path d="M20 25v6M44 25v6" stroke="#5a3d28" strokeWidth="2.500" /></>,
  },
  Rose: {
    skin: '#d9a27c', hair: '#5c2b3a', coat: '#46617a',
    back: <><circle cx="32" cy="11" r="7" fill="#5c2b3a" /><path d="M18 27c0-15 28-15 28 0v7H18z" fill="#5c2b3a" /></>,
    front: <path d="M20 27c1-10 9-12 12-9 3-3 11-1 12 9-3-5-7-7-12-7s-9 2-12 7z" fill="#6f3547" />,
  },
  Otis: {
    skin: '#74482f', hair: '#d8d4cb', coat: '#8a5a44',
    front: <><path d="M19 27c-2-5 0-9 2-10M45 27c2-5 0-9-2-10" stroke="#d8d4cb" strokeWidth="4" fill="none" strokeLinecap="round" /><path d="M23 38c0 10 18 10 18 0-3 2-6 1-9 1s-6 1-9-1z" fill="#d8d4cb" /><path d="M29 40h6" stroke="#74482f" strokeWidth="1.600" /></>,
  },
  Nora: {
    skin: '#ecd3bd', hair: '#1f2b33', coat: '#a98a55',
    back: <path d="M18 24c0-15 28-15 28 0v14c-3 3-25 3-28 0z" fill="#1f2b33" />,
    front: <path d="M20 28c-1-12 25-13 24 0-3-3-5-3-7-3H27c-3 0-5 0-7 3z" fill="#1f2b33" />,
  },
  Wren: {
    skin: '#b57f58', hair: '#c9b28f', coat: '#4d6b5c',
    front: <path d="M19 28c-2-17 28-17 26 0-2-5-5-6-8-6-5 1-13 1-18 6z" fill="#c9b28f" />,
  },
  Theo: {
    skin: '#d8a47f', hair: '#2a2320', coat: '#3f4a5c',
    front: <><path d="M20 24c0-11 24-11 24 0-7-2-17-2-24 0z" fill="#2a2320" /><path d="M23 36c5-2 13-2 18 0-3 1-6 1-9 .5-3 .5-6 .5-9-.5z" fill="#2a2320" /></>,
  },
  Juno: {
    skin: '#7d4e35', hair: '#2b1a16', coat: '#c0803a',
    back: <><path d="M17 26c0-16 30-16 30 0v4H17z" fill="#2b1a16" /><path d="M18 28l-4 20 7-3zM46 28l4 20-7-3z" fill="#2b1a16" /></>,
    front: <><path d="M20 26c2-10 22-10 24 0-7-4-17-4-24 0z" fill="#2b1a16" /><path d="M18 20c8-6 20-6 28 0l-1 4c-8-5-18-5-26 0z" fill="#b5483a" /></>,
  },
  Silas: {
    skin: '#eccbb0', hair: '#b9b4a8', coat: '#51405c',
    front: <><path d="M20 23c1-10 23-10 24 0-3-3-6-4-12-4s-9 1-12 4z" fill="#b9b4a8" /><path d="M28 41c0 12 8 12 8 0-2 1-6 1-8 0z" fill="#b9b4a8" /><circle cx="37" cy="31" r="4.200" fill="none" stroke="#c9a14a" strokeWidth="1.500" /><path d="M40 34l3 12" stroke="#c9a14a" strokeWidth=".9" /></>,
  },
  Edith: {
    skin: '#e9c4ab', hair: '#cfcac0', coat: '#5f7f86',
    back: <><circle cx="32" cy="10" r="6" fill="#cfcac0" /><path d="M18 27c0-16 28-16 28 0v4H18z" fill="#cfcac0" /></>,
    front: <><path d="M20 26c1-9 23-9 24 0-7-5-17-5-24 0z" fill="#dedad1" /><path d="M24 48c5 4 11 4 16 0" stroke="#f1ead9" strokeWidth="2.500" fill="none" strokeDasharray="1.500 2" strokeLinecap="round" /></>,
  },
  Basil: {
    skin: '#c58f6a', hair: '#8a4b22', coat: '#7c8a4a',
    back: <g fill="#8a4b22"><circle cx="21" cy="19" r="6" /><circle cx="29" cy="14" r="6.500" /><circle cx="38" cy="15" r="6.500" /><circle cx="44" cy="21" r="5.500" /></g>,
    front: <><path d="M21 24c4-5 18-5 22 0-7-2-15-2-22 0z" fill="#8a4b22" /><g fill="none" stroke={INK} strokeWidth="1.300"><rect x="23" y="28" width="7.500" height="6" rx="1" /><rect x="33.500" y="28" width="7.500" height="6" rx="1" /><path d="M30.500 31h3" /></g></>,
  },
};

/** A flat, cut-paper bust. Decorative: the name always appears next to it. */
export function Portrait({ name, x, y, size }: { name: string; x?: number; y?: number; size: number }) {
  const look = LOOKS[name] ?? DETECTIVE;
  return (
    <svg x={x} y={y} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="portrait">
      {look.back}
      <path d="M8 64c1-12 9-16 24-16s23 4 24 16z" fill={look.coat} />
      <path d="M27 40h10v9c-2 4-8 4-10 0z" fill={look.skin} />
      <path d="M27 44c3 3 7 3 10 0v2c-3 3-7 3-10 0z" fill={INK} opacity=".25" />
      <path d="M20 27c0-17 24-17 24 0 0 10-5 17-12 17s-12-7-12-17z" fill={look.skin} />
      <g fill={INK}><circle cx="27" cy="31" r="1.500" /><circle cx="37" cy="31" r="1.500" /></g>
      <path d="M32 32l-1.500 4h2" stroke={INK} strokeWidth="1.100" fill="none" opacity=".6" />
      <path d="M29 39.500q3 1.500 6 0" stroke={INK} strokeWidth="1.300" fill="none" strokeLinecap="round" />
      {look.front}
    </svg>
  );
}
