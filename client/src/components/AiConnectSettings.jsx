import React, { useEffect, useState } from 'react';
import { api } from '../api.js';

// ---------------------------------------------------------------------
// (2026-12-12) Sozlamalar → "🤖 Claude va ChatGPT".
// Posway manzilini o'zingizning Claude yoki ChatGPT'ingizga qo'shasiz —
// ular do'kon ma'lumotlarini FAQAT O'QIYDI (savdo, foyda, qarzdorlar,
// mahsulotlar, cheklar...). Kim ulangan, qachon nima so'ragani shu yerda
// ko'rinadi; ulanishni istalgan payt uzish mumkin.
// ---------------------------------------------------------------------

function when(iso) {
  return iso ? new Date(iso).toLocaleString('uz-UZ', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
}

function argsText(s) {
  try {
    const o = JSON.parse(s || '{}');
    const parts = Object.entries(o).map(([k, v]) => `${k}: ${v}`);
    return parts.length ? parts.join(', ') : '';
  } catch {
    return '';
  }
}

export default function AiConnectSettings() {
  const [info, setInfo] = useState(null);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState(false);

  function load() {
    api.mcpAdmin().then(setInfo).catch((e) => setErr(e.message));
  }
  useEffect(load, []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(info.url);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = info.url;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function revoke(c) {
    if (!window.confirm(`"${c.client}" ulanishini uzasizmi? Keyin u Posway ma'lumotlarini ko'ra olmaydi (qayta ulash mumkin).`)) return;
    try {
      await api.mcpRevoke(c.id);
      load();
    } catch (e) {
      alert(e.message);
    }
  }

  if (err) return <div className="card" style={{ maxWidth: 900, color: 'var(--red)' }}>{err}</div>;
  if (!info) return <div className="card" style={{ maxWidth: 900 }}>Yuklanmoqda...</div>;

  const step = { margin: '4px 0', lineHeight: 1.5 };
  return (
    <div style={{ maxWidth: 900, display: 'grid', gap: 14 }}>
      <div className="card">
        <h3 style={{ marginTop: 0 }}>🔗 Manzil</h3>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input readOnly value={info.url} onFocus={(e) => e.target.select()} style={{ flex: '1 1 320px', fontWeight: 700 }} />
          <button type="button" className="btn" onClick={copy}>{copied ? '✅ Nusxalandi' : '📋 Nusxalash'}</button>
        </div>
        <div style={{ fontSize: 14, color: 'var(--text-dim)', marginTop: 8 }}>
          Shu manzilni Claude yoki ChatGPT'ga qo'shing. Ulanayotganda Posway oynasi ochiladi — do'kon egasining login va parolini yozib «Ruxsat berish» ni bosasiz.
          Ular ma'lumotni <b>faqat o'qiydi</b>: hech narsani o'zgartira, o'chira yoki sota olmaydi. Faqat ikki narsa yoza oladi: eslatma va siz tasdiqlaydigan kutilayotgan kirim.
        </div>
      </div>

      <div className="card" style={{ borderLeft: '5px solid var(--accent)' }}>
        <h3 style={{ marginTop: 0 }}>📌 Ovozli eslatma</h3>
        <ol style={{ paddingLeft: 20, margin: 0 }}>
          <li style={step}>Telefonda Claude yoki ChatGPT'ga gapiring: <i>«Posway'ga eslatma yoz: Damas oyna narxini 380 mingga o'zgartirish kerak, ertaga soat 10 da eslat»</i>.</li>
          <li style={step}>Eslatma <b>Bildirishnomalar</b> bo'limida bajarilguncha turadi va Telegram botingizga ham boradi.</li>
          <li style={step}>Narx o'zi o'zgarmaydi. O'zgartirgach, <b>✅ Bajarildi</b> ni bosing.</li>
        </ol>
      </div>

      <div className="card" style={{ borderLeft: '5px solid var(--accent)' }}>
        <h3 style={{ marginTop: 0 }}>🎤 Ovozli mahsulot kirim</h3>
        <ol style={{ paddingLeft: 20, margin: 0 }}>
          <li style={step}>Telefonda Claude yoki ChatGPT'ga gapiring: <i>«Aziz akadan mahsulot kirimi: 10 ta damas chexol qora 6 talik, tan narxi 100 ming, sotilishi 150 ming, kafolat 1 kun, do'konda bor edi… to'lov nasiya»</i>.</li>
          <li style={step}><b>«Ro'yxat»</b> deng — jadval chiqadi (bor / yangi mahsulot, soni, narxlar, jami, to'lov). Noaniq joyni AI so'raydi.</li>
          <li style={step}>To'g'ri bo'lsa <b>«tasdiqlayman»</b> deng — ro'yxat Posway'ga <b>📥 Kutilayotgan kirimlar</b> bo'limiga tushadi (ovozli xabar + botga xabar). Bu hali kirim emas.</li>
          <li style={step}>Posway'da oching → forma to'lgan holda chiqadi → tekshirib, kerak bo'lsa tuzatib <b>Saqlash</b>. Shundagina kirim bo'ladi (naqd/karta — kassadan, nasiya — ta'minotchiga qarz).</li>
        </ol>
        <div style={{ fontSize: 13, color: 'var(--text-dim)', marginTop: 8 }}>Ulanish oldinroq qilingan bo'lsa va AI yangi buyruqlarni ko'rmasa — Claude/ChatGPT'da Posway ulanishini bir marta yangilang (o'chirib-yoqing).</div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 14 }}>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>✳️ Claude'da ulash</h3>
          <ol style={{ paddingLeft: 20, margin: 0 }}>
            <li style={step}>claude.ai → <b>Settings → Connectors</b></li>
            <li style={step}><b>Add custom connector</b> → nomi: Posway, URL ga yuqoridagi manzilni qo'ying → <b>Add</b></li>
            <li style={step}><b>Connect</b> ni bosing — ochilgan Posway oynasida login va parol → <b>Ruxsat berish</b></li>
            <li style={step}>Telefondagi Claude ilovasida ham o'zi ishlaydi.</li>
          </ol>
        </div>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>💬 ChatGPT'da ulash</h3>
          <ol style={{ paddingLeft: 20, margin: 0 }}>
            <li style={step}>Kompyuterda <a href="https://chatgpt.com/plugins" target="_blank" rel="noreferrer"><b>chatgpt.com/plugins</b></a> ni oching (telefon ilovasida ulab bo'lmaydi)</li>
            <li style={step}><b>+</b> (yoki <b>Add</b>) → <b>Add custom MCP server</b></li>
            <li style={step}>Name: <b>Posway</b>. Connection → <b>Server URL</b> ga yuqoridagi manzilni qo'ying. Authentication: <b>OAuth</b>, qolgan joylarini bo'sh qoldiring</li>
            <li style={step}><b>I understand and want to continue</b> ni belgilang → <b>Create as a plugin</b></li>
            <li style={step}>Posway oynasi ochiladi: do'kon egasining login va paroli → <b>Ruxsat berish</b></li>
            <li style={step}>Plaginlar ro'yxatida Posway'ni <b>Install</b> qiling. Keyin suhbatda <b>@</b> yozib, <b>Posway</b> ni tanlab so'rang</li>
          </ol>
          <div style={{ fontSize: 14, color: 'var(--text-dim)', marginTop: 8 }}>
            «Add custom MCP server» ko'rinmasa: <b>Settings → Security and login → Developer mode</b> ni yoqing. U ham bo'lmasa, akkauntingizda bu imkon yo'q: bepul tarifda odatda berilmaydi, Plus yoki undan yuqorisi kerak. ChatGPT tugma nomlarini tez-tez o'zgartiradi (2026-yil dekabr holati).
          </div>
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>💡 Nima deb so'rash mumkin</h3>
        <div style={{ lineHeight: 1.7 }}>
          «Bugun qancha savdo va foyda bo'ldi?» · «Shu oyning foydasi qancha, xarajatlar bilan?» · «Kimda qancha qarz bor?» · «Alining qarzi batafsil» ·
          «Damas sharavoydan nechta qoldi, tannarxi qancha?» · «Qaysi mahsulotlar kam qoldi?» · «Eng ko'p foyda keltirgan 10 ta mijoz» · «Kecha qanday cheklar bo'ldi?» ·
          «Ta'minotchilarga qancha qarzimiz bor?»
        </div>
        <div style={{ fontSize: 14, color: 'var(--text-dim)', marginTop: 8 }}>
          Buyruqlar: {info.tools.map((t) => t.title).join(' · ')}
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>🔌 Ulanishlar ({info.connections.length})</h3>
        {info.connections.length === 0 ? (
          <div>Hali hech narsa ulanmagan.</div>
        ) : (
          <div className="cp-stack">
            <table className="stack-table xl-table xl-flat">
              <thead><tr><th>Dastur</th><th>Kim ruxsat bergan</th><th>Ulangan</th><th>Oxirgi so'rov</th><th style={{ textAlign: 'right' }}>So'rovlar</th><th /></tr></thead>
              <tbody>
                {info.connections.map((c) => (
                  <tr key={c.id}>
                    <td data-label="Dastur" className="stack-title" style={{ fontWeight: 800 }}>{/chatgpt|openai/i.test(c.client) ? '💬' : '✳️'} {c.client}</td>
                    <td data-label="Kim ruxsat bergan">{c.user}</td>
                    <td data-label="Ulangan">{when(c.created_at)}</td>
                    <td data-label="Oxirgi so'rov">{when(c.last_used_at)}</td>
                    <td data-label="So'rovlar" style={{ textAlign: 'right' }}>{c.calls}</td>
                    <td className="actions-cell"><button type="button" className="btn danger" onClick={() => revoke(c)}>Uzish</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <h3 style={{ margin: 0 }}>🕘 So'nggi so'rovlar</h3>
          <button type="button" className="btn secondary" onClick={load}>🔄 Yangilash</button>
        </div>
        <div style={{ fontSize: 14, color: 'var(--text-dim)', margin: '6px 0 10px' }}>Claude va ChatGPT nimani so'ragani.</div>
        {info.log.length === 0 ? (
          <div>Hali so'rov bo'lmagan.</div>
        ) : (
          <div className="cp-stack">
            <table className="stack-table xl-table xl-flat">
              <thead><tr><th>Vaqt</th><th>Nima so'raldi</th><th>Dastur</th></tr></thead>
              <tbody>
                {info.log.map((l, i) => (
                  <tr key={i}>
                    <td data-label="Vaqt">{when(l.at)}</td>
                    <td data-label="Nima so'raldi" style={{ fontWeight: 700 }}>
                      {l.ok ? '' : '⚠️ '}{l.tool_title}
                      {argsText(l.args) && <span style={{ fontWeight: 500, color: 'var(--text-dim)' }}> — {argsText(l.args)}</span>}
                    </td>
                    <td data-label="Dastur">{l.client}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
