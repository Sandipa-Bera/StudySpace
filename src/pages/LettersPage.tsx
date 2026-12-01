import { LettersSection } from '../components/letters/LettersSection';

export function LettersPage() {
  return (
    <div className="ed-page-wrap">
      <header className="ed-page-intro">
        <span className="ed-eyebrow">Correspondence</span>
        <h1 className="ed-page-title">Letters & Paper Notes</h1>
        <p className="ed-page-lead">
          Keep promises to your future self or pen warm notes on stationery for friends.
        </p>
      </header>
      <LettersSection />
    </div>
  );
}
