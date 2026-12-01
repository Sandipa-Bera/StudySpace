export type BackgroundCategory =
  | 'Paper & Cream'
  | 'Soft Pastels'
  | 'Floral'
  | 'Stars, Clouds & Doodles'
  | 'Scrapbook'
  | 'Cozy Seasonal'
  | 'Minimalist';

export type AppSectionKey = 'global' | 'home' | 'journal' | 'letters' | 'bucket';

export interface BackgroundPreset {
  id: string;
  name: string;
  category: BackgroundCategory;
  description: string;
  previewColor: string;
  accentColor: string;
  backgroundStyle: string;
  backgroundSize?: string;
  isDark?: boolean;
}

function svgPattern(svg: string): string {
  return `url("data:image/svg+xml,${encodeURIComponent(svg.trim())}")`;
}

const BLOSSOM_PATTERN = svgPattern(`
  <svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">
    <g fill="#F4A7BE" opacity="0.26">
      <circle cx="24" cy="20" r="4.5"/><circle cx="31" cy="24" r="4.5"/><circle cx="28" cy="31" r="4.5"/><circle cx="20" cy="31" r="4.5"/><circle cx="17" cy="24" r="4.5"/>
      <circle cx="72" cy="64" r="4"/><circle cx="78" cy="68" r="4"/><circle cx="75" cy="74" r="4"/><circle cx="69" cy="74" r="4"/><circle cx="66" cy="68" r="4"/>
    </g>
    <circle cx="24" cy="25.5" r="2.6" fill="#FCD34D" opacity="0.45"/>
    <circle cx="72" cy="69" r="2.2" fill="#FCD34D" opacity="0.45"/>
    <circle cx="64" cy="22" r="2" fill="#F9A8D4" opacity="0.35"/>
    <circle cx="18" cy="72" r="2.2" fill="#F9A8D4" opacity="0.32"/>
  </svg>
`);

const DAISY_PATTERN = svgPattern(`
  <svg xmlns="http://www.w3.org/2000/svg" width="104" height="104" viewBox="0 0 104 104">
    <g opacity="0.32">
      <ellipse cx="28" cy="22" rx="3" ry="6" fill="#FFFFFF" stroke="#E2D9C5" stroke-width="0.8"/>
      <ellipse cx="28" cy="34" rx="3" ry="6" fill="#FFFFFF" stroke="#E2D9C5" stroke-width="0.8"/>
      <ellipse cx="22" cy="28" rx="6" ry="3" fill="#FFFFFF" stroke="#E2D9C5" stroke-width="0.8"/>
      <ellipse cx="34" cy="28" rx="6" ry="3" fill="#FFFFFF" stroke="#E2D9C5" stroke-width="0.8"/>
      <circle cx="28" cy="28" r="3.4" fill="#FBBF24"/>
      <ellipse cx="78" cy="72" rx="2.5" ry="5" fill="#FFFFFF" stroke="#E2D9C5" stroke-width="0.8"/>
      <ellipse cx="78" cy="82" rx="2.5" ry="5" fill="#FFFFFF" stroke="#E2D9C5" stroke-width="0.8"/>
      <ellipse cx="73" cy="77" rx="5" ry="2.5" fill="#FFFFFF" stroke="#E2D9C5" stroke-width="0.8"/>
      <ellipse cx="83" cy="77" rx="5" ry="2.5" fill="#FFFFFF" stroke="#E2D9C5" stroke-width="0.8"/>
      <circle cx="78" cy="77" r="3" fill="#FBBF24"/>
    </g>
  </svg>
`);

const CLOUDS_STARS_PATTERN = svgPattern(`
  <svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120">
    <path d="M24 38h22c4 0 7-3 7-7s-3-6.5-6.5-6.8C45.3 19 40.5 15 35 15c-6 0-11 4.4-11.8 10.2C19.5 26 17 29 17 32.5 17 35.8 20.2 38 24 38z" fill="#FFFFFF" opacity="0.55"/>
    <path d="M84 86h20c3.5 0 6-2.6 6-6s-2.5-5.6-5.6-5.9C103.3 69.5 99.2 66 94.5 66c-5.2 0-9.6 3.8-10.3 8.8-3.2.7-5.2 3.3-5.2 6.2 0 3 2.5 5 5 5z" fill="#FFFFFF" opacity="0.48"/>
    <path d="M90 22l2 4.5 4.8.7-3.5 3.3.8 4.8L90 33l-4.1 2.3.8-4.8-3.5-3.3 4.8-.7z" fill="#FCD34D" opacity="0.45"/>
    <circle cx="32" cy="84" r="2.2" fill="#C4B5FD" opacity="0.45"/>
    <circle cx="62" cy="52" r="1.8" fill="#FCD34D" opacity="0.5"/>
  </svg>
`);

const DOODLE_PATTERN = svgPattern(`
  <svg xmlns="http://www.w3.org/2000/svg" width="110" height="110" viewBox="0 0 110 110">
    <path d="M24 30c-3.5-3.5-9-1-9 3.5 0 4 5 7 9 10 4-3 9-6 9-10 0-4.5-5.5-7-9-3.5z" fill="none" stroke="#E598B2" stroke-width="1.5" opacity="0.35"/>
    <path d="M80 22l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill="none" stroke="#A78BFA" stroke-width="1.4" opacity="0.35"/>
    <circle cx="76" cy="78" r="7" fill="none" stroke="#F59E0B" stroke-width="1.4" stroke-dasharray="3 2" opacity="0.32"/>
    <path d="M22 82c4-3 8 3 12 0" fill="none" stroke="#6EE7B7" stroke-width="1.8" stroke-linecap="round" opacity="0.42"/>
  </svg>
`);

export const BACKGROUND_PRESETS: BackgroundPreset[] = [
  // Paper & Cream
  {
    id: 'warm-parchment',
    name: 'Warm Parchment',
    category: 'Paper & Cream',
    description: 'Soft sunlit cream stationery paper — calm and easy on the eyes.',
    previewColor: '#FAF5EC',
    accentColor: '#C49A6C',
    backgroundStyle: 'linear-gradient(180deg, #FDF8F0 0%, #F7EFE3 100%)',
  },
  {
    id: 'linen-notebook',
    name: 'Linen Notebook',
    category: 'Paper & Cream',
    description: 'Delicate ruled notebook texture with subtle warm cotton fibers.',
    previewColor: '#FCF9F2',
    accentColor: '#B59B82',
    backgroundStyle:
      'repeating-linear-gradient(0deg, transparent, transparent 27px, rgba(188, 165, 140, 0.14) 27px, rgba(188, 165, 140, 0.14) 28px), #FCF9F2',
  },
  {
    id: 'dot-grid-paper',
    name: 'Dot Grid Journal',
    category: 'Paper & Cream',
    description: 'Minimalist bullet-journal dot grid on warm ivory paper.',
    previewColor: '#FFFDF8',
    accentColor: '#A68E7E',
    backgroundStyle:
      'radial-gradient(rgba(166, 142, 126, 0.24) 1.1px, transparent 1.1px), #FFFDF8',
    backgroundSize: '20px 20px',
  },

  // Soft Pastels
  {
    id: 'blush-morning',
    name: 'Blush Morning',
    category: 'Soft Pastels',
    description: 'Gentle rosewater and warm milk tones like a quiet morning.',
    previewColor: '#FDF2F5',
    accentColor: '#E598B2',
    backgroundStyle: 'linear-gradient(150deg, #FFF5F8 0%, #FDF2EE 55%, #FAF0F6 100%)',
  },
  {
    id: 'lavender-mist',
    name: 'Lavender Mist',
    category: 'Soft Pastels',
    description: 'Dreamy lilac and soft pearl hues for quiet evening reflection.',
    previewColor: '#F5F2FB',
    accentColor: '#9F8AC7',
    backgroundStyle: 'linear-gradient(150deg, #F8F5FD 0%, #F3EFFA 50%, #F9F5FA 100%)',
  },
  {
    id: 'baby-blue-sky',
    name: 'Baby Blue Sky',
    category: 'Soft Pastels',
    description: 'Airy morning sky wash with soft powder-blue calm.',
    previewColor: '#F0F6FC',
    accentColor: '#6D9DC5',
    backgroundStyle: 'linear-gradient(160deg, #F4F9FE 0%, #ECF4FB 100%)',
  },
  {
    id: 'soft-sage-meadow',
    name: 'Soft Sage Meadow',
    category: 'Soft Pastels',
    description: 'Fresh botanical sage and pale eucalyptus cream.',
    previewColor: '#F2F7F2',
    accentColor: '#6E9A75',
    backgroundStyle: 'linear-gradient(160deg, #F6FAF5 0%, #EDF4EE 100%)',
  },
  {
    id: 'peach-tea',
    name: 'Warm Peach Tea',
    category: 'Soft Pastels',
    description: 'Cozy apricot milk tea tones with sunlit warmth.',
    previewColor: '#FEF4EC',
    accentColor: '#DDA072',
    backgroundStyle: 'linear-gradient(150deg, #FFF8F2 0%, #FCEFE5 100%)',
  },

  // Floral
  {
    id: 'pressed-cherry-blossoms',
    name: 'Pressed Cherry Blossoms',
    category: 'Floral',
    description: 'Tiny scattered sakura petals on soft cream vellum.',
    previewColor: '#FDF5F7',
    accentColor: '#EC8FB0',
    backgroundStyle: `${BLOSSOM_PATTERN}, linear-gradient(180deg, #FFF9FA 0%, #FDF2F6 100%)`,
    backgroundSize: '96px 96px, 100% 100%',
  },
  {
    id: 'daisy-meadow',
    name: 'Tiny Daisy Meadow',
    category: 'Floral',
    description: 'Soft chamomile and sage green meadow pressed into paper.',
    previewColor: '#F3F7F0',
    accentColor: '#81A969',
    backgroundStyle: `${DAISY_PATTERN}, linear-gradient(180deg, #F7FAF4 0%, #EFF5EA 100%)`,
    backgroundSize: '104px 104px, 100% 100%',
  },

  // Stars, Clouds & Doodles
  {
    id: 'clouds-and-stars',
    name: 'Dreamy Clouds & Stars',
    category: 'Stars, Clouds & Doodles',
    description: 'Floating fluffy clouds and soft golden stars on sky pastel.',
    previewColor: '#EFF6FD',
    accentColor: '#7BA8D9',
    backgroundStyle: `${CLOUDS_STARS_PATTERN}, linear-gradient(180deg, #F2F8FE 0%, #EEF2FD 100%)`,
    backgroundSize: '120px 120px, 100% 100%',
  },
  {
    id: 'stationery-doodles',
    name: 'Stationery Doodles',
    category: 'Stars, Clouds & Doodles',
    description: 'Hand-drawn hearts, sparkles, and tiny pen doodles on cream.',
    previewColor: '#FFFDF7',
    accentColor: '#D982A6',
    backgroundStyle: `${DOODLE_PATTERN}, linear-gradient(180deg, #FFFDF8 0%, #FCF6FA 100%)`,
    backgroundSize: '110px 110px, 100% 100%',
  },

  // Scrapbook
  {
    id: 'gingham-picnic',
    name: 'Pastel Gingham',
    category: 'Scrapbook',
    description: 'Soft woven rose gingham check like a cozy picnic cloth.',
    previewColor: '#FCECF0',
    accentColor: '#E18DA8',
    backgroundStyle:
      'linear-gradient(90deg, rgba(244, 180, 200, 0.14) 50%, transparent 50%), linear-gradient(rgba(244, 180, 200, 0.14) 50%, transparent 50%), #FFF9FB',
    backgroundSize: '36px 36px, 36px 36px, 100% 100%',
  },
  {
    id: 'kraft-scrapbook',
    name: 'Warm Kraft Scrapbook',
    category: 'Scrapbook',
    description: 'Soft oat-kraft paper grain for vintage letters and snapshots.',
    previewColor: '#F3EAD9',
    accentColor: '#9C7A54',
    backgroundStyle:
      'radial-gradient(rgba(130, 96, 62, 0.08) 1px, transparent 0), linear-gradient(180deg, #F6EFE2 0%, #EFE4D1 100%)',
    backgroundSize: '16px 16px, 100% 100%',
  },

  // Cozy Seasonal
  {
    id: 'autumn-latte',
    name: 'Autumn Cinnamon Latte',
    category: 'Cozy Seasonal',
    description: 'Toasted oat, chai spice, and warm afternoon light.',
    previewColor: '#F8EFE6',
    accentColor: '#B8724B',
    backgroundStyle: 'linear-gradient(145deg, #FBF4ED 0%, #F4E6D8 100%)',
  },
  {
    id: 'winter-frost',
    name: 'Winter Frost Cream',
    category: 'Cozy Seasonal',
    description: 'Crisp snow-milk and pale periwinkle mist.',
    previewColor: '#F4F7FB',
    accentColor: '#8CA3C7',
    backgroundStyle: 'linear-gradient(155deg, #FAFBFD 0%, #EEF3FA 100%)',
  },

  // Minimalist
  {
    id: 'pure-ivory',
    name: 'Pure Ivory Minimal',
    category: 'Minimalist',
    description: 'Clean, distraction-free off-white gallery space.',
    previewColor: '#FAFAF8',
    accentColor: '#78716C',
    backgroundStyle: '#FAFAF8',
  },
  {
    id: 'quiet-night',
    name: 'Quiet Midnight Ink',
    category: 'Minimalist',
    description: 'Soft warm charcoal-plum for late-night diary writing.',
    previewColor: '#1E1B24',
    accentColor: '#C4B5FD',
    backgroundStyle: 'linear-gradient(180deg, #1E1B24 0%, #17151C 100%)',
    isDark: true,
  },
];

export const DEFAULT_BACKGROUND_ID = 'warm-parchment';

export function getBackgroundPreset(id?: string | null): BackgroundPreset {
  return (
    BACKGROUND_PRESETS.find((b) => b.id === id) ||
    BACKGROUND_PRESETS[0]
  );
}

export type SectionBackgroundMap = Partial<Record<AppSectionKey, string>>;
