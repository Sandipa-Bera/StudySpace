import { createContext, useContext, useEffect, useState } from 'react';
import { themes, defaultTheme, type Theme } from '../themes';
import {
  BACKGROUND_PRESETS,
  DEFAULT_BACKGROUND_ID,
  getBackgroundPreset,
  type AppSectionKey,
  type BackgroundPreset,
  type SectionBackgroundMap,
} from '../themes/backgrounds';
import { getUserTheme, updateUserTheme } from '../services/theme.service';
import { useAuth } from './useAuth';

const BG_STORAGE_KEY = 'studyspace-background-v1';
const SECTION_BG_STORAGE_KEY = 'studyspace-section-backgrounds-v1';

interface ThemeContextValue {
  theme: string;
  setTheme: (theme: string) => void;
  currentTheme: Theme;
  backgroundId: string;
  setBackgroundId: (id: string) => void;
  sectionBackgrounds: SectionBackgroundMap;
  setSectionBackground: (section: AppSectionKey, backgroundId: string | null) => void;
  getBackgroundForSection: (section: AppSectionKey) => BackgroundPreset;
  loading: boolean;
}

const ThemeContext = createContext<ThemeContextValue>({
  theme: defaultTheme,
  setTheme: () => {},
  currentTheme: themes[defaultTheme],
  backgroundId: DEFAULT_BACKGROUND_ID,
  setBackgroundId: () => {},
  sectionBackgrounds: {},
  setSectionBackground: () => {},
  getBackgroundForSection: () => BACKGROUND_PRESETS[0],
  loading: true,
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [theme, setThemeState] = useState(() => {
    return localStorage.getItem('studyspace-theme') || defaultTheme;
  });
  const [backgroundId, setBackgroundIdState] = useState(() => {
    return localStorage.getItem(BG_STORAGE_KEY) || DEFAULT_BACKGROUND_ID;
  });
  const [sectionBackgrounds, setSectionBackgroundsState] = useState<SectionBackgroundMap>(() => {
    try {
      const raw = localStorage.getItem(SECTION_BG_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as SectionBackgroundMap) : {};
    } catch {
      return {};
    }
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadTheme = async () => {
      if (user) {
        try {
          const dbTheme = await getUserTheme(user.id);
          setThemeState(dbTheme);
          localStorage.setItem('studyspace-theme', dbTheme);
        } catch (error) {
          console.error('Error loading theme from database:', error);
        }
      }
      setLoading(false);
    };

    loadTheme();
  }, [user]);

  const setTheme = async (newTheme: string) => {
    setThemeState(newTheme);
    localStorage.setItem('studyspace-theme', newTheme);

    if (user) {
      try {
        await updateUserTheme(user.id, newTheme);
      } catch (error) {
        console.error('Error saving theme to database:', error);
      }
    }
  };

  const setBackgroundId = (id: string) => {
    setBackgroundIdState(id);
    localStorage.setItem(BG_STORAGE_KEY, id);
  };

  const setSectionBackground = (section: AppSectionKey, bgId: string | null) => {
    if (section === 'global') {
      if (bgId) setBackgroundId(bgId);
      return;
    }
    setSectionBackgroundsState((prev) => {
      const next = { ...prev };
      if (!bgId) {
        delete next[section];
      } else {
        next[section] = bgId;
      }
      localStorage.setItem(SECTION_BG_STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  };

  const getBackgroundForSection = (section: AppSectionKey): BackgroundPreset => {
    const overrideId = section !== 'global' ? sectionBackgrounds[section] : undefined;
    return getBackgroundPreset(overrideId || backgroundId);
  };

  const currentTheme = themes[theme] || themes[defaultTheme];

  useEffect(() => {
    const root = document.documentElement;
    const colors = currentTheme.colors;

    root.style.setProperty('--primary', colors.primary);
    root.style.setProperty('--secondary', colors.secondary);
    root.style.setProperty('--background', colors.background);
    root.style.setProperty('--accent', colors.accent);
    root.style.setProperty('--text', colors.text);
    root.style.setProperty('--text-muted', colors.textMuted);
    root.style.setProperty('--text-light', colors.textLight);
    root.style.setProperty('--border', colors.border);
    root.style.setProperty('--card-bg', colors.cardBg);
    root.style.setProperty('--success', colors.success);
    root.style.setProperty('--warning', colors.warning);
    root.style.setProperty('--error', colors.error);
  }, [currentTheme]);

  return (
    <ThemeContext.Provider
      value={{
        theme,
        setTheme,
        currentTheme,
        backgroundId,
        setBackgroundId,
        sectionBackgrounds,
        setSectionBackground,
        getBackgroundForSection,
        loading,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
