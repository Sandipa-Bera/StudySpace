import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookMarked, CalendarHeart, Plus, Sparkles } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useJournal } from '../context/JournalContext';
import { bucketService, getNextOccurrenceInfo } from '../services/bucket.service';
import { LettersSection } from '../components/letters/LettersSection';
import { getGreeting } from '../utils/greeting';
import { formatShortDate } from '../utils/date';
import { resolveMoodDisplay } from '../components/journal/moodConstants';
import type { BucketListItem, ImportantDateItem } from '../types';

export function DashboardPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { entries } = useJournal();

  const [dates, setDates] = useState<ImportantDateItem[]>(() =>
    user ? bucketService.getCachedImportantDates(user.id) : []
  );
  const [dreams, setDreams] = useState<BucketListItem[]>(() =>
    user ? bucketService.getCachedBucketItems(user.id) : []
  );

  const displayName =
    (user as { user_metadata?: { display_name?: string } } | null)?.user_metadata?.display_name ||
    user?.email?.split('@')[0] ||
    'friend';

  useEffect(() => {
    if (!user) return;
    const cachedDates = bucketService.getCachedImportantDates(user.id);
    const cachedDreams = bucketService.getCachedBucketItems(user.id);
    if (cachedDates.length > 0) setDates(cachedDates);
    if (cachedDreams.length > 0) setDreams(cachedDreams);

    let active = true;
    Promise.all([
      bucketService.getImportantDates(user.id).catch(() => cachedDates),
      bucketService.getBucketItems(user.id).catch(() => cachedDreams),
    ]).then(([dList, bList]) => {
      if (!active) return;
      setDates(dList);
      setDreams(bList);
    });
    return () => {
      active = false;
    };
  }, [user]);

  const todayFormatted = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });

  const latestEntries = entries.slice(0, 2);
  const upcomingDates = dates
    .map((item) => ({ item, occ: getNextOccurrenceInfo(item) }))
    .filter((x) => !x.occ.isPast)
    .sort((a, b) => a.occ.daysUntil - b.occ.daysUntil)
    .slice(0, 3);

  const nextDream = dreams.find((d) => !d.is_completed) || null;

  return (
    <div className="ed-home-page">
      {/* ── A. Editorial Dynamic Greeting ────────────────────── */}
      <header className="ed-greeting-block">
        <div className="ed-greeting-meta-row">
          <span className="ed-greeting-date">{todayFormatted}</span>
          <span className="ed-handwritten-flourish" aria-hidden="true">
            ✿ little pages &amp; kept days
          </span>
        </div>

        <div className="ed-greeting-main-row">
          <div className="ed-greeting-copy">
            <h1 className="ed-greeting-heading">
              {getGreeting()}, <span className="ed-greeting-name">{displayName}.</span>
            </h1>
            <p className="ed-greeting-whisper">
              Take a quiet breath — write a page, leave a letter for later, or look at what's ahead.
            </p>
          </div>

          {/* Delicate ink botanical doodle (SVG) */}
          <svg
            className="ed-greeting-doodle"
            width="64"
            height="64"
            viewBox="0 0 64 64"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M32 54C32 42 32 28 32 18"
              stroke="#C98A9E"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
            <path
              d="M32 38C25 36 20 31 20 26C25 26 30 30 32 38Z"
              fill="#E5EFE5"
              stroke="#8EB695"
              strokeWidth="1.4"
            />
            <path
              d="M32 31C39 29 44 24 44 19C39 19 34 23 32 31Z"
              fill="#E5EFE5"
              stroke="#8EB695"
              strokeWidth="1.4"
            />
            <circle cx="32" cy="14" r="5" fill="#FDE2EA" stroke="#DF8FA9" strokeWidth="1.4" />
            <circle cx="32" cy="14" r="1.8" fill="#F5C45E" />
          </svg>
        </div>

        {/* Restrained quick desk actions */}
        <div className="ed-desk-links">
          <button
            type="button"
            className="ed-seal-btn"
            onClick={() => navigate('/journal?new=1')}
          >
            <Plus size={15} /> Write in Journal
          </button>
          <button
            type="button"
            className="ed-subtle-link-btn"
            onClick={() => navigate('/bucket-list')}
          >
            <CalendarHeart size={14} /> Bucket List &amp; Dates
          </button>
        </div>
      </header>

      {/* ── Asymmetric Editorial Two-Column Desk ─────────────── */}
      <div className="ed-home-columns">
        {/* Primary Column: B. Prominent Letters Section */}
        <div className="ed-home-primary">
          <LettersSection compact onSeeAllClick={() => navigate('/letters')} />
        </div>

        {/* Quiet Side Margin: Journal Pages & Upcoming Dates */}
        <aside className="ed-home-margin" aria-label="Diary highlights">
          {/* Recent Journal Pages */}
          <div className="ed-margin-block">
            <div className="ed-margin-header">
              <span className="ed-margin-title">
                <BookMarked size={14} /> Recent Diary Pages
              </span>
              <button
                type="button"
                className="ed-text-link"
                onClick={() => navigate('/journal')}
              >
                All ({entries.length})
              </button>
            </div>

            {latestEntries.length === 0 ? (
              <p className="ed-margin-empty">
                No entries yet. Your first page is waiting whenever you feel ready.
              </p>
            ) : (
              <div className="ed-margin-list">
                {latestEntries.map((entry) => {
                  const mood = resolveMoodDisplay(entry);
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      className="ed-margin-entry"
                      onClick={() => navigate(`/journal?entry=${entry.id}`)}
                    >
                      <div className="ed-margin-entry-top">
                        <span>{formatShortDate(entry.entry_date)}</span>
                        {mood && (
                          <span className="ed-margin-mood">
                            <i style={{ background: mood.circleColor }} />
                            {mood.moodName}
                          </span>
                        )}
                      </div>
                      <div className="ed-margin-entry-title">
                        {entry.title || 'Little memory'}
                      </div>
                      {entry.content && (
                        <div className="ed-margin-entry-preview">{entry.content}</div>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Upcoming Important Dates */}
          <div className="ed-margin-block">
            <div className="ed-margin-header">
              <span className="ed-margin-title">
                <CalendarHeart size={14} /> On the Horizon
              </span>
              <button
                type="button"
                className="ed-text-link"
                onClick={() => navigate('/bucket-list')}
              >
                Open
              </button>
            </div>

            {upcomingDates.length === 0 ? (
              <p className="ed-margin-empty">
                Save birthdays, anniversaries, and plans in Important Dates.
              </p>
            ) : (
              <div className="ed-horizon-list">
                {upcomingDates.map(({ item, occ }) => (
                  <div
                    key={item.id}
                    className="ed-horizon-row"
                    onClick={() => navigate('/bucket-list')}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => e.key === 'Enter' && navigate('/bucket-list')}
                  >
                    <span className="ed-horizon-title">{item.title}</span>
                    <span className="ed-horizon-days">
                      {occ.daysUntil === 0
                        ? 'Today'
                        : occ.daysUntil === 1
                        ? 'Tomorrow'
                        : `${occ.daysUntil}d`}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* One Dream Reminder */}
          {nextDream && (
            <div className="ed-margin-block dream-whisper">
              <div className="ed-margin-header">
                <span className="ed-margin-title">
                  <Sparkles size={14} /> A Dream on Your List
                </span>
              </div>
              <button
                type="button"
                className="ed-dream-whisper-btn"
                onClick={() => navigate('/bucket-list')}
              >
                “{nextDream.title}”
              </button>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
