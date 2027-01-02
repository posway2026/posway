import KorikSettings from '../components/KorikSettings.jsx';
import React, { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import TelegramLinkCard from '../components/TelegramLinkCard.jsx';
import { api } from '../api.js';
import { setPartTypesCache } from '../lib/partTypes.jsx';
import BranchSettings from '../components/BranchSettings.jsx';
import { useAuth } from '../AuthContext.jsx';
import ChangePasswordModal from '../components/ChangePasswordModal.jsx';
import PrintDesignSettings from '../components/PrintDesignSettings.jsx';
import PrinterHelperSettings from '../components/PrinterHelperSettings.jsx';
import BotConnect from '../components/BotConnect.jsx';
import BotSettingsPanel from '../components/BotSettingsPanel.jsx';
import AiConnectSettings from '../components/AiConnectSettings.jsx';
import BackupSettings from '../components/BackupSettings.jsx';
import YearArchiveSettings from '../components/YearArchiveSettings.jsx';
import WorkStartSettings from '../components/WorkStartSettings.jsx';
import StartCleanSettings from '../components/StartCleanSettings.jsx';
import ShopInfoSettings from '../components/ShopInfoSettings.jsx';
import WalletSettings from '../components/WalletSettings.jsx';
import MarkupSettings from '../components/MarkupSettings.jsx';
import OemSettings from '../components/OemSettings.jsx';
import RateSettings from '../components/RateSettings.jsx';
import ServerPaymentSettings from '../components/ServerPaymentSettings.jsx';
import DevicesSettings from '../components/DevicesSettings.jsx';
import WeatherSettings from '../components/WeatherSettings.jsx';
import SoundSettings from '../components/SoundSettings.jsx';
import ThemeSettings from '../components/ThemeSettings.jsx';
import Users from './Users.jsx';
import { confirmLeave, setGuard, clearGuard } from '../lib/unsavedGuard.js';

// ---------------------------------------------------------------------
// SOZLAMALAR (faqat admin).
// Hozircha: mahsulot turlari (GM / OEM XITOY / B/U ...). Turning nomini
// o'zgartirsangiz — shu turdagi barcha mahsulotlarda ham yangi nom chiqadi.
// ---------------------------------------------------------------------

const COLOR_OPTIONS = [
  { value: 'green', label: 'Yashil' },
  { value: 'blue', label: "Ko'k" },
  { value: 'orange', label: "To'q sariq" },
  { value: 'red', label: 'Qizil' },
  { value: 'gray', label: 'Kulrang' },
];

// Ustaga («Posway ko'rik») yopiq bo'limlar — serverda ham yopiq (server/lib/korik.js).
const CLOSED = ['users', 'password', 'devices', 'bot', 'ai', 'server', 'backup', 'clean', 'boshlash', 'arxiv', 'qr', 'mavzu'];

export default function Settings() {
  const { user, can } = useAuth();
  const canRate = can('mahsulot_tahrir');
  const isAdmin = user?.role === 'admin';
  const [pwOpen, setPwOpen] = useState(false);
  // (2026-12-15) Ochiq bo'lim manzilda turadi (?bolim=...) — telefonning
  // "orqaga" tugmasi ham sozlamalar ro'yxatiga qaytaradi.
  const [params, setParams] = useSearchParams();
  async function openSection(key) {
    // Saqlanmagan o'zgarish bo'lsa — avval so'raymiz.
    if (!(await confirmLeave())) return;
    setMessage('');
    setParams(key ? { bolim: key } : {});
    setTimeout(() => {
      window.scrollTo(0, 0);
      document.querySelector('.main-content')?.scrollTo?.(0, 0);
    }, 0);
  }
  const [types, setTypes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');

  async function load() {
    setLoading(true);
    try {
      const list = await api.getPartTypes();
      setTypes(list.map((t) => ({ ...t, uid: t.key })));
      typesSnap.current = JSON.stringify(list.map((t) => [t.key, t.label, t.color]));
    } catch (e) {
      setMessage('❌ ' + e.message);
    }
    setLoading(false);
  }

  useEffect(() => {
    if (isAdmin) load();
    else setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function update(uid, patch) {
    setTypes((list) => list.map((t) => (t.uid === uid ? { ...t, ...patch } : t)));
  }

  function addRow() {
    setTypes((list) => [...list, { uid: Math.random().toString(36).slice(2), key: '', label: '', color: 'gray', product_count: 0 }]);
  }

  function removeRow(uid) {
    setTypes((list) => list.filter((t) => t.uid !== uid));
  }

  function move(uid, dir) {
    setTypes((list) => {
      const i = list.findIndex((t) => t.uid === uid);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= list.length) return list;
      const next = list.slice();
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  }

  async function save() {
    setSaving(true);
    setMessage('');
    let ok = true;
    try {
      const saved = await api.savePartTypes(typesRef.current.map((t) => ({ key: t.key, label: t.label, color: t.color })));
      setPartTypesCache(saved);
      setMessage('✅ Saqlandi');
      await load();
    } catch (e) {
      setMessage('❌ ' + e.message);
      ok = false;
    }
    setSaving(false);
    return ok;
  }

  // (2026-12-15) Telefondagi ilovalardek: katta logolar, guruhlarga bo'lingan.
  // Bo'lim ichida chap tepada "‹ Orqaga" — shu logolarga qaytaradi.
  const GROUPS = [
    { title: "Do'konim", items: [
      { key: 'shop', icon: '🏪', title: "Do'kon nomi", hint: "Nomi, logotipi, telefoni — hamma joyda shu chiqadi", admin: true },
      { key: 'branches', icon: '🏢', title: 'Filiallar', hint: "Yangi filial ochish, nomini o'zgartirish, yopish", admin: true },
      { key: 'boshlash', icon: '🚀', title: 'Ish boshlash kuni', hint: "Hamma mahsulot kiritilgach: foyda 0 dan, mahsulot, pul va qarzlar joyida", admin: true },
      { key: 'arxiv', icon: '📚', title: 'Yillik hisobot va arxiv', hint: "Yil yakuni PDF'da, eski yozuvlar arxivga: Posway tez ishlaydi, hech narsa o'chmaydi", admin: true },
      { key: 'markup', icon: '💰', title: 'Foyda foizi', hint: "Sotish narxi jadvali va «narx past» ogohlantirishi", admin: true },
      { key: 'kurs', icon: '💵', title: 'Dollar kursi', hint: "1 dollar necha so'm — tannarxi dollarda yozilgan mahsulotlar uchun", show: canRate },
      { key: 'types', icon: '🗂️', title: 'Mahsulot turlari va kodi', hint: 'GM / OEM XITOY / B/U, OEM kodi', admin: true },
      { key: 'tolov', icon: '📱', title: "To'lov turlari", hint: "Paynet Xolis, Uzum Bank va boshqa QR to'lovlar: nomi va foizi", admin: true },
      { key: 'qr', icon: '💳', title: "To'lov QR kodi", hint: 'Dastavkada mijozga yuboriladigan QR', admin: true },
    ] },
    { title: 'Chek va etiketka', items: [
      { key: 'printer', icon: '🖨️', title: 'Posway printer', hint: "Printerni shu kompyuterga o'rnatish va tanlash" },
      { key: 'receipt', icon: '🧾', title: 'Chek dizayni', hint: "Chekdagi nom, logo, telefonlar va yozuvlar", admin: true },
      { key: 'label', icon: '🏷️', title: 'Etiketka dizayni', hint: "Nom, narx, shtrix-kod — tartibi, kattaligi, joyi", admin: true },
      { key: 'promos', icon: '🎁', title: 'Aksiyalar', hint: "Chekka chiqadigan 10 tagacha aksiya", admin: true },
      { key: 'ads', icon: '📢', title: 'Reklamalar', hint: 'Chek pastidagi 10 tagacha reklama', admin: true },
    ] },
    { title: isAdmin ? 'Xodimlar va ulanishlar' : 'Kirish', items: [
      { key: 'users', icon: '👨‍💼', title: 'Xodimlar', hint: "Xodim qo'shish, ruxsatlari, kelgan-ketgan vaqti va qilgan ishlari", admin: true },
      { key: 'password', icon: '🔑', title: 'Parolim va Telegram', hint: "Parolni o'zgartirish, Telegram'ni ulash" },
      { key: 'devices', icon: '📱', title: 'Qurilmalar', hint: "Posway'ga qayerdan kirilgan, begonasini chiqarib yuborish" },
      { key: 'bot', icon: '🤖', title: 'Telegram bot', hint: "Botni, egani va zakas guruhini ulash, mijozlarga xabar", admin: true },
      { key: 'ai', icon: '✳️', title: 'Claude va ChatGPT', hint: "Do'kon ma'lumotini so'rash, ovoz yoki rasm bilan kirim", admin: true },
    ] },
    { title: "Ko'rinish va ovoz", items: [
      { key: 'mavzu', icon: '🎨', title: 'Mavzular va til', hint: "Kirill, lotin yoki yangi alifbo, rang, shrift va yozuv kattaligi" },
      { key: 'ovoz', icon: '🔔', title: 'Ovozlar', hint: "Bildirishnoma ovozi: balandligi va turi" },
      { key: 'obhavo', icon: '❄️', title: 'Ob-havo', hint: "Kassa tepasidagi qor, yomg'ir, quyosh va do'kon shahri" },
    ] },
    { title: 'Posway xizmati', items: [
      { key: 'korik', icon: '🛠', title: "Posway ko'rik", hint: "Posway ustasini vaqtincha kiritish, hisob va xatolarni tekshirish", admin: true },
      { key: 'server', icon: '🌐', title: "Server to'lovi", hint: "Posway ishlab turishi uchun to'lov: sana, karta muddati va eslatma", admin: true },
    ] },
    { title: "Ehtiyot bo'ling", danger: true, items: [
      { key: 'backup', icon: '💾', title: 'Zaxira nusxa', hint: "Har kecha botga keladi — kerak bo'lsa Posway shundan tiklanadi", admin: true },
      { key: 'clean', icon: '🧹', title: 'Noldan boshlash', hint: "Sinov yozuvlarini o'chirib, haqiqiy savdoni boshlash", admin: true },
    ] },
  ].map((g) => ({ ...g, items: g.items.filter((x) => !(user?.master && CLOSED.includes(x.key)) && (x.show === undefined ? !x.admin || isAdmin : x.show)) })).filter((g) => g.items.length > 0);
  const current = GROUPS.flatMap((g) => g.items).find((x) => x.key === params.get('bolim')) || null;
  const section = current ? current.key : null;

  // (2026-12-09) Mahsulot turlari ochiq va saqlanmagan o'zgarish bo'lsa —
  // chiqishda "Saqlansinmi?" so'raladi.
  const typesSnap = useRef('');
  const typesRef = useRef(types);
  typesRef.current = types;
  const saveTypesRef = useRef(save);
  saveTypesRef.current = save;
  useEffect(() => {
    if (section !== 'types') return undefined;
    const g = {
      isDirty: () => !!typesSnap.current && JSON.stringify(typesRef.current.map((t) => [t.key, t.label, t.color])) !== typesSnap.current,
      save: () => saveTypesRef.current(),
    };
    setGuard(g);
    return () => clearGuard(g);
  }, [section]);

  return (
    <div>
      {/* Sarlavha va "Orqaga" tepada qotib turadi — pastga tushganda ham ko'rinadi. */}
      <div className={`topbar${current ? ' settings-sticky-head' : ''}`}>
        {current ? (
          <div className="settings-head">
            <button type="button" className="btn settings-back" onClick={() => openSection(null)}>‹ Orqaga</button>
            <h2>{current.icon} {current.title}</h2>
          </div>
        ) : <h2 style={{ margin: 0 }}>⚙️ Sozlamalar</h2>}
      </div>
      {current && <div className="settings-lead">{current.hint}</div>}

      {message && (
        <div className="card" style={{ marginBottom: 12, borderColor: message.startsWith('✅') ? 'var(--green)' : 'var(--red)' }}>{message}</div>
      )}

      {!current && GROUPS.map((g) => (
        <section key={g.title} className={`app-group${g.danger ? ' is-danger' : ''}`}>
          <h3>{g.title}</h3>
          <div className="app-grid">
            {g.items.map((x) => (
              <button key={x.key} type="button" className="app-tile" onClick={() => openSection(x.key)}>
                <span className="app-icon">{x.icon}</span>
                <span className="app-name">{x.title}</span>
              </button>
            ))}
          </div>
        </section>
      ))}

      {isAdmin && section === 'shop' && <ShopInfoSettings />}
      {isAdmin && section === 'branches' && <BranchSettings />}
      {isAdmin && section === 'tolov' && <WalletSettings />}
      {isAdmin && section === 'markup' && <MarkupSettings />}
      {section === 'kurs' && <RateSettings />}
      {isAdmin && section === 'users' && <Users />}
      {isAdmin && section === 'server' && <ServerPaymentSettings />}
      {isAdmin && section === 'korik' && <KorikSettings />}
      {section === 'mavzu' && <ThemeSettings />}
      {section === 'ovoz' && <SoundSettings />}
      {section === 'obhavo' && <WeatherSettings />}
      {section === 'devices' && <DevicesSettings />}

      {section === 'password' && (
        <div className="card" style={{ maxWidth: 720, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <h3 style={{ margin: 0 }}>🔑 Parolim</h3>
            <div style={{ fontSize: 14, color: 'var(--text-dim)', marginTop: 4 }}>{user?.full_name} — login: <b>{user?.username}</b></div>
          </div>
          <button type="button" className="btn" onClick={() => setPwOpen(true)}>Parolni o'zgartirish</button>
        </div>
      )}
      {section === 'password' && <div style={{ height: 12 }} />}
      {section === 'password' && <TelegramLinkCard />}
      {pwOpen && <ChangePasswordModal onClose={() => setPwOpen(false)} />}

      {section === 'printer' && <PrinterHelperSettings />}

      {isAdmin && section === 'types' && (
      <div className="card" style={{ maxWidth: 720 }}>
        <h3 style={{ marginTop: 0 }}>Mahsulot turlari</h3>
        <div style={{ fontSize: 14, color: 'var(--text-dim)', marginBottom: 12 }}>
          Mahsulot va kirim qo'shishda tanlanadigan turlar. Mahsulotlar va Sotuv sahifasida shu turlar bo'yicha saralanadi.
          Birinchi tur — yangi mahsulot uchun standart tanlov. Mahsuloti bor turni o'chirib bo'lmaydi.
        </div>
        {loading ? (
          <div>Yuklanmoqda...</div>
        ) : (
          <>
            {types.map((t, i) => (
              <div key={t.uid} style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <button type="button" className="btn secondary" style={{ minHeight: 0, padding: '0 8px' }} disabled={i === 0} onClick={() => move(t.uid, -1)}>▲</button>
                  <button type="button" className="btn secondary" style={{ minHeight: 0, padding: '0 8px' }} disabled={i === types.length - 1} onClick={() => move(t.uid, 1)}>▼</button>
                </div>
                <input
                  style={{ flex: '1 1 180px' }}
                  placeholder="Tur nomi, masalan: GM"
                  value={t.label}
                  onChange={(e) => update(t.uid, { label: e.target.value })}
                />
                <select value={t.color || 'gray'} onChange={(e) => update(t.uid, { color: e.target.value })} style={{ width: 140 }}>
                  {COLOR_OPTIONS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select>
                <span className={`badge ${t.color === 'gray' ? '' : t.color}`} style={{ minWidth: 70, textAlign: 'center' }}>{t.label || '—'}</span>
                <span style={{ fontSize: 13, color: 'var(--text-dim)', minWidth: 90 }}>{t.product_count || 0} ta mahsulot</span>
                <button
                  type="button"
                  className="btn secondary"
                  disabled={(t.product_count || 0) > 0 || types.length <= 1}
                  title={(t.product_count || 0) > 0 ? "Bu turda mahsulot bor — o'chirib bo'lmaydi" : "O'chirish"}
                  onClick={() => removeRow(t.uid)}
                >
                  ✕
                </button>
              </div>
            ))}
            <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
              <button type="button" className="btn secondary" onClick={addRow}>+ Yangi tur</button>
              <button type="button" className="btn" disabled={saving} onClick={save}>{saving ? 'Saqlanmoqda...' : 'Saqlash'}</button>
            </div>
          </>
        )}
      </div>
      )}
      {isAdmin && section === 'types' && <OemSettings />}
      {isAdmin && section === 'qr' && <PaymentQrCard />}
      {isAdmin && section === 'bot' && <><BotConnect /><BotSettingsPanel /></>}
      {isAdmin && section === 'ai' && <AiConnectSettings />}
      {isAdmin && section === 'backup' && <BackupSettings />}
      {isAdmin && section === 'boshlash' && <WorkStartSettings />}
      {isAdmin && section === 'arxiv' && <YearArchiveSettings />}
      {isAdmin && section === 'clean' && <StartCleanSettings />}
      {isAdmin && ['label', 'receipt', 'promos', 'ads'].includes(section) && <PrintDesignSettings key={section} section={section} />}
    </div>
  );
}

function shrinkImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Rasmni o'qib bo'lmadi"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Bu fayl rasm emas'));
      img.onload = () => {
        const max = 900;
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        // QR uchun PNG aniqroq; juda katta chiqsa — JPEG.
        let url = canvas.toDataURL('image/png');
        if (url.length > 800 * 1024) url = canvas.toDataURL('image/jpeg', 0.9);
        resolve(url);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function PaymentQrCard() {
  const [qr, setQr] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  async function load() {
    setLoading(true);
    try {
      setQr(await api.getPaymentQr());
    } catch (e) {
      setMsg('❌ ' + e.message);
    }
    setLoading(false);
  }
  useEffect(() => { load(); }, []);

  async function onFile(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setMsg('');
    try {
      const dataUrl = await shrinkImage(file);
      await api.savePaymentQr({ data_url: dataUrl });
      setMsg('✅ QR kod saqlandi');
      await load();
    } catch (err) {
      setMsg('❌ ' + err.message);
    }
    setBusy(false);
  }

  async function remove() {
    if (!confirm("QR kodni o'chirasizmi? Shundan keyin karta tanlagan mijozga QR bormaydi.")) return;
    setBusy(true);
    try {
      await api.deletePaymentQr();
      setMsg("✅ O'chirildi");
      await load();
    } catch (err) {
      setMsg('❌ ' + err.message);
    }
    setBusy(false);
  }

  return (
    <div className="card" style={{ maxWidth: 720, marginTop: 16 }}>
      <h3 style={{ marginTop: 0 }}>💳 Karta orqali to'lov QR kodi</h3>
      <div style={{ fontSize: 14, color: 'var(--text-dim)', marginBottom: 12 }}>
        Dastavka yo'lga chiqqanda mijoz Telegram botda to'lov usulini tanlaydi. «💳 Karta (QR)» ni tanlasa — shu QR rasm summa bilan birga unga yuboriladi,
        u to'lab chek rasmini botga yuboradi, chek esa faqat sizning botingizga «✅ Pul tushdi / ❌ Pul kelmadi» tugmalari bilan keladi.
      </div>
      {msg && <div style={{ marginBottom: 10, fontWeight: 700, color: msg.startsWith('✅') ? 'var(--green)' : 'var(--red)' }}>{msg}</div>}
      {loading ? (
        <div>Yuklanmoqda...</div>
      ) : (
        <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <div style={{ width: 220, height: 220, border: '2px dashed var(--border)', borderRadius: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#fff', overflow: 'hidden' }}>
            {qr ? <img src={qr.data_url} alt="To'lov QR" style={{ maxWidth: '100%', maxHeight: '100%' }} /> : <span style={{ color: 'var(--text-dim)', textAlign: 'center', padding: 10 }}>QR yuklanmagan</span>}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <label className="btn" style={{ cursor: busy ? 'wait' : 'pointer', opacity: busy ? 0.6 : 1 }}>
              {busy ? 'Yuklanmoqda...' : qr ? '🔄 Boshqa QR yuklash' : '📤 QR rasmini yuklash'}
              <input type="file" accept="image/png,image/jpeg,image/webp" style={{ display: 'none' }} disabled={busy} onChange={onFile} />
            </label>
            {qr && <button type="button" className="btn secondary" disabled={busy} onClick={remove}>🗑 O'chirish</button>}
            {qr && qr.uploaded_at && (
              <div style={{ fontSize: 13, color: 'var(--text-dim)' }}>
                Yuklangan: {new Date(qr.uploaded_at).toLocaleString('uz-UZ')}{qr.uploaded_by ? ` · ${qr.uploaded_by}` : ''}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
