import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LogOut, Palette, User, Sparkles, Check, RotateCcw } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { useTheme } from '../hooks/useTheme';
import { themes } from '../themes';
import {
  BACKGROUND_PRESETS,
  getBackgroundPreset,
  type AppSectionKey,
  type BackgroundCategory,
} from '../themes/backgrounds';

const SECTION_TARGETS: { key: AppSectionKey; label: string }[] = [
  { key: 'global', label: 'Whole Website' },
  { key: 'home', label: 'Home' },
  { key: 'journal', label: 'Journal' },
  { key: 'letters', label: 'Letters' },
  { key: 'bucket', label: 'Bucket List' },
];

const CATEGORIES: ('All' | BackgroundCategory)[] = [
  'All',
  'Paper & Cream',
  'Soft Pastels',
  'Floral',
  'Stars, Clouds & Doodles',
  'Scrapbook',
  'Cozy Seasonal',
  'Minimalist',
];

export function SettingsPage() {
  const { user, signOut } = useAuth();
  const { showToast } = useToast();
  const {
    theme,
    setTheme,
    backgroundId,
    setBackgroundId,
    sectionBackgrounds,
    setSectionBackground,
  } = useTheme();
  const navigate = useNavigate();

  const [signingOut, setSigningOut] = useState(false);
  const [targetSection, setTargetSection] = useState<AppSectionKey>('global');
  const [bgCategory, setBgCategory] = useState<'All' | BackgroundCategory>('All');
  const [previewBgId, setPreviewBgId] = useState<string>(backgroundId);

  const displayName =
    (user as { user_metadata?: { display_name?: string } } | null)?.user_metadata?.display_name ||
    user?.email?.split('@')[0] ||
    'User';

  const activeForTarget =
    targetSection === 'global'
      ? backgroundId
      : sectionBackgrounds[targetSection] || backgroundId;

  const hasSectionOverride =
    targetSection !== 'global' && Boolean(sectionBackgrounds[targetSection]);

  const previewPreset = getBackgroundPreset(previewBgId);

  const filteredBackgrounds =
    bgCategory === 'All'
      ? BACKGROUND_PRESETS
      : BACKGROUND_PRESETS.filter((b) => b.category === bgCategory);

  const handleSelectSection = (sec: AppSectionKey) => {
    setTargetSection(sec);
    const currentId = sec === 'global' ? backgroundId : sectionBackgrounds[sec] || backgroundId;
    setPreviewBgId(currentId);
  };

  const handleApplyBackground = () => {
    if (targetSection === 'global') {
      setBackgroundId(previewPreset.id);
      showToast(`Applied "${previewPreset.name}" across your diary ✨`);
    } else {
      setSectionBackground(targetSection, previewPreset.id);
      const secName = SECTION_TARGETS.find((s) => s.key === targetSection)?.label;
      showToast(`Applied "${previewPreset.name}" to ${secName} ✨`);
    }
  };

  const handleResetSection = () => {
    if (targetSection === 'global') return;
    setSectionBackground(targetSection, null);
    setPreviewBgId(backgroundId);
    showToast('Using global background for this section.');
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await signOut();
      navigate('/auth');
    } catch {
      showToast('Failed to sign out', 'error');
      setSigningOut(false);
    }
  };

  return (
    <div className="ed-page-wrap ed-settings-page">
      <header className="ed-page-intro">
        <span className="ed-eyebrow">Preferences &amp; Stationery</span>
        <h1 className="ed-page-title">Settings</h1>
        <p className="ed-page-lead">
          Choose paper textures, soft backgrounds, and color tones that feel calm to open every day.
        </p>
      </header>

      {/* ── A. Background & Appearance Customization ───────────── */}
      <section className="ed-settings-block">
        <div className="ed-settings-heading">
          <Sparkles size={16} />
          <h2>Backgrounds &amp; Paper Atmosphere</h2>
        </div>

        {/* Target Scope: Global or Per-Section */}
        <div className="ed-scope-bar">
          <span className="ed-scope-label">Customize:</span>
          <div className="ed-scope-pills">
            {SECTION_TARGETS.map((sec) => {
              const isOverridden = sec.key !== 'global' && Boolean(sectionBackgrounds[sec.key]);
              return (
                <button
                  key={sec.key}
                  type="button"
                  className={`ed-scope-pill${targetSection === sec.key ? ' active' : ''}`}
                  onClick={() => handleSelectSection(sec.key)}
                >
                  <span>{sec.label}</span>
                  {isOverridden && <span className="ed-override-dot" title="Custom background set" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Live Interactive Preview Before Applying */}
        <div
          className={`ed-bg-preview-stage${previewPreset.isDark ? ' is-dark' : ''}`}
          style={{
            background: previewPreset.backgroundStyle,
            backgroundSize: previewPreset.backgroundSize || 'auto',
          }}
        >
          <div className="ed-preview-paper-card">
            <div className="ed-preview-kicker">Preview • {previewPreset.category}</div>
            <h3 className="ed-preview-title">{previewPreset.name}</h3>
            <p className="ed-preview-sample">
              “The afternoons feel gentler when there is a quiet place to write things down and remember them.”
            </p>
            <div className="ed-preview-actions">
              <button
                type="button"
                className="ed-seal-btn"
                onClick={handleApplyBackground}
                disabled={activeForTarget === previewPreset.id && (targetSection === 'global' || hasSectionOverride)}
              >
                <Check size={14} />
                <span>
                  {activeForTarget === previewPreset.id && (targetSection === 'global' || hasSectionOverride)
                    ? 'Currently Applied'
                    : `Apply to ${SECTION_TARGETS.find((s) => s.key === targetSection)?.label}`}
                </span>
              </button>

              {hasSectionOverride && (
                <button
                  type="button"
                  className="ed-subtle-link-btn"
                  onClick={handleResetSection}
                >
                  <RotateCcw size={13} /> Use Global
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Category Filter */}
        <div className="ed-bg-cat-tabs" role="tablist" aria-label="Background categories">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              className={`ed-bg-cat-tab${bgCategory === cat ? ' active' : ''}`}
              onClick={() => setBgCategory(cat)}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Curated Swatch Gallery */}
        <div className="ed-bg-gallery">
          {filteredBackgrounds.map((bg) => {
            const isPreviewing = previewBgId === bg.id;
            const isApplied = activeForTarget === bg.id;

            return (
              <button
                key={bg.id}
                type="button"
                className={`ed-bg-swatch-tile${isPreviewing ? ' previewing' : ''}${isApplied ? ' applied' : ''}`}
                onClick={() => setPreviewBgId(bg.id)}
              >
                <div
                  className="ed-bg-swatch-window"
                  style={{
                    background: bg.backgroundStyle,
                    backgroundSize: bg.backgroundSize || 'auto',
                  }}
                >
                  {isApplied && (
                    <span className="ed-bg-active-badge" title="Applied">
                      <Check size={11} strokeWidth={3} />
                    </span>
                  )}
                </div>
                <div className="ed-bg-swatch-info">
                  <div className="ed-bg-swatch-name">{bg.name}</div>
                  <div className="ed-bg-swatch-cat">{bg.category}</div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* ── Accent & Ink Palette ─────────────────────────────── */}
      <section className="ed-settings-block">
        <div className="ed-settings-heading">
          <Palette size={16} />
          <h2>Ink &amp; Accent Palette</h2>
        </div>

        <div className="ed-palette-grid">
          {Object.values(themes).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTheme(t.id)}
              className={`ed-palette-tile${theme === t.id ? ' active' : ''}`}
              style={{ background: theme === t.id ? t.colors.background : '#FFFFFF' }}
            >
              <div className="ed-palette-dots">
                <span style={{ background: t.colors.primary }} />
                <span style={{ background: t.colors.secondary }} />
                <span style={{ background: t.colors.accent }} />
              </div>
              <div className="ed-palette-name">{t.name}</div>
              {theme === t.id && <span className="ed-palette-check">Active</span>}
            </button>
          ))}
        </div>
      </section>

      {/* ── Account & Session ────────────────────────────────── */}
      <section className="ed-settings-block ed-account-grid">
        <div className="ed-paper-panel">
          <div className="ed-settings-heading" style={{ marginBottom: '0.85rem' }}>
            <User size={16} />
            <h2>Account</h2>
          </div>
          <div className="ed-account-row">
            <span>Name</span>
            <strong>{displayName}</strong>
          </div>
          <div className="ed-account-row">
            <span>Email</span>
            <span>{user?.email}</span>
          </div>
        </div>

        <div className="ed-paper-panel">
          <h3 style={{ margin: '0 0 0.4rem', fontSize: '1rem' }}>About This Space</h3>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: '0 0 1rem', lineHeight: 1.6 }}>
            A quiet personal diary for daily memories, letters to your future self and friends,
            important dates, and dreams you hope to live.
          </p>
          <button
            type="button"
            className="btn btn-danger btn-sm"
            onClick={handleSignOut}
            disabled={signingOut}
          >
            <LogOut size={14} />
            {signingOut ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      </section>
    </div>
  );
}
