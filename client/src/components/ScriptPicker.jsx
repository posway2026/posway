import { SCRIPTS } from '../lib/alifbo.js';

// (2026-12-25) Til tanlash: O'zbekcha / Ўзбекча / Özbekça / Русский.
export default function ScriptPicker({ value, onChange }) {
  return (
    <div className="korik-pick" translate="no">
      {SCRIPTS.map((s) => <button key={s.key} type="button" className={`btn ${(value || 'lotin') === s.key ? '' : 'secondary'}`} aria-pressed={(value || 'lotin') === s.key} onClick={() => onChange(s.key)}>{s.name}</button>)}
    </div>
  );
}
