import { useState } from 'react';
import { KINDS, TONES, getSound, saveSound, playTone } from '../lib/sound.js';

// (2026-12-22) Ovoz balandligi va har bir bildirishnomaning ovozi (shu kompyuterda).
export default function SoundSettings() {
  const [s, setS] = useState(getSound);
  function set(next) {
    setS(next);
    saveSound(next);
  }
  // Balandlik eng ko'p eshitiladigan ovozda sinaladi.
  const sample = s.tones.order === 'off' ? 'qongiroq' : s.tones.order;
  const setVolume = (v, play) => {
    const volume = Math.min(100, Math.max(0, v));
    set({ ...s, volume });
    if (play) playTone(sample, volume);
  };
  return (
    <div className="card" style={{ maxWidth: 720 }}>
      <p style={{ marginTop: 0 }}>Faqat shu kompyuter yoki telefonda ishlaydi. Boshqa qurilmada alohida sozlanadi.</p>
      <h3 id="ovoz-b">Balandligi: {s.volume === 0 ? "o'chiq" : `${s.volume}%`}</h3>
      <div className="snd-vol">
        <button type="button" className="btn secondary" aria-label="Pasaytirish" onClick={() => setVolume(s.volume - 10, true)}>−</button>
        <input type="range" min="0" max="100" step="5" value={s.volume} aria-labelledby="ovoz-b"
          onChange={(e) => setVolume(Number(e.target.value), false)}
          onPointerUp={(e) => playTone(sample, Number(e.target.value))}
          onKeyUp={(e) => playTone(sample, Number(e.target.value))} />
        <button type="button" className="btn secondary" aria-label="Balandlatish" onClick={() => setVolume(s.volume + 10, true)}>+</button>
        <button type="button" className="btn secondary" onClick={() => setVolume(s.volume ? 0 : 40, true)}>{s.volume ? "🔇 Hammasini o'chirish" : '🔊 Yoqish'}</button>
      </div>
      <h3>Qaysi xabarga qaysi ovoz</h3>
      {KINDS.map((k) => (
        <div key={k.key} className="snd-row">
          <label htmlFor={`ovoz-${k.key}`}>{k.name}</label>
          <select id={`ovoz-${k.key}`} value={s.tones[k.key]} onChange={(e) => {
            set({ ...s, tones: { ...s.tones, [k.key]: e.target.value } });
            playTone(e.target.value, s.volume);
          }}>
            {TONES.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}
            <option value="off">Ovozsiz</option>
          </select>
          <button type="button" className="btn secondary" disabled={s.tones[k.key] === 'off' || !s.volume} aria-label={`${k.name}: eshitib ko'rish`} onClick={() => playTone(s.tones[k.key], s.volume)}>▶ Eshitish</button>
        </div>
      ))}
    </div>
  );
}
