import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { branchId } from '../lib/branch.js';
import { useAuth } from '../AuthContext.jsx';
import StaffActivity from '../components/StaffActivity.jsx';

// (2026-12-07, 35-band) Xodimlar va ularning ruxsatlari.
// Har bir xodimga alohida login, va u qaysi amallarni bajara olishi —
// belgilash katakchalari bilan. Rol (Kassir / Omborchi) faqat tayyor
// to'plamni tez belgilash uchun; keyin istalgan katakchani qo'shish yoki
// olib tashlash mumkin. Admin (do'kon egasi) har doim hamma narsaga ega.

const ROLE_LABEL = { admin: "Do'kon egasi (admin)", kassir: 'Kassir', omborchi: 'Omborchi' };
const emptyForm = { id: null, full_name: '', username: '', password: '', role: 'kassir', permissions: [], active: true, branches: [] };

// (2026-12-15) Endi Sozlamalar → 🧑‍💼 Xodimlar ichida ochiladi.
export default function Users() {
  const { user: me, saveSession } = useAuth();
  const [tab, setTab] = useState('list');
  const [users, setUsers] = useState([]);
  const [meta, setMeta] = useState({ groups: [], presets: {} });
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  // Ko'rsatilgan parollar: { [userId]: 'parol' } — faqat bosilganda olinadi.
  const [shown, setShown] = useState({});

  async function showPassword(u) {
    if (shown[u.id] !== undefined) {
      setShown(({ [u.id]: _, ...rest }) => rest);
      return;
    }
    try {
      const r = await api.getUserPassword(u.id);
      setShown((s) => ({ ...s, [u.id]: r.password }));
    } catch (err) {
      setNotice(err.message);
    }
  }

  function load() {
    api.listUsers().then(setUsers).catch((e) => setNotice(e.message));
  }
  useEffect(() => {
    load();
    api.permissionsMeta().then(setMeta).catch(() => {});
  }, []);

  // (2026-12-21) Filiallar — bittadan ko'p bo'lsagina ko'rinadi.
  const branches = (meta.branches || []).filter((b) => !b.is_archived);
  const multi = branches.length > 1;
  const branchText = (u) => (u.role === 'admin' ? 'Hammasi' : branches.filter((b) => u.branches.includes(b.id)).map((b) => b.name).join(', ') || '—');
  const totalPerms = meta.groups.reduce((n, g) => n + g.items.length, 0);

  function openNew() {
    setError('');
    setForm({ ...emptyForm, permissions: [...(meta.presets.kassir || [])], branches: [branchId()] });
  }
  function openEdit(u) {
    setError('');
    setForm({ ...u, password: '' });
  }

  function setRole(role) {
    setForm((f) => ({ ...f, role, permissions: role === 'admin' ? [] : [...(meta.presets[role] || [])] }));
  }
  function toggle(key) {
    setForm((f) => ({
      ...f,
      permissions: f.permissions.includes(key) ? f.permissions.filter((k) => k !== key) : [...f.permissions, key],
    }));
  }
  function toggleGroup(group, on) {
    const keys = group.items.map((i) => i.key);
    setForm((f) => ({
      ...f,
      permissions: on ? [...new Set([...f.permissions, ...keys])] : f.permissions.filter((k) => !keys.includes(k)),
    }));
  }

  async function handleSave(e) {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const payload = {
        full_name: form.full_name,
        username: form.username,
        role: form.role,
        permissions: form.role === 'admin' ? undefined : form.permissions,
        branches: form.role === 'admin' ? undefined : form.branches,
      };
      if (form.id) {
        payload.active = form.active;
        if (form.password) payload.password = form.password;
        const saved = await api.updateUser(form.id, payload);
        // O'z parolini shu yerda almashtirgan admin — yangi token bilan qoladi.
        if (saved.token) {
          const { token, ...u } = saved;
          saveSession(token, u);
        }
      } else {
        payload.password = form.password;
        await api.createUser(payload);
      }
      setForm(null);
      load();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(u) {
    const action = u.active ? 'bloklash' : 'blokdan chiqarish';
    if (!window.confirm(`${u.full_name} — ${action}?${u.active ? "\n\nBloklangan xodim tizimga kira olmaydi, ochiq turgan sessiyasi ham darhol yopiladi. Uning eski yozuvlari (sotuvlar, kirimlar) saqlanib qoladi." : ''}`)) return;
    try {
      await api.updateUser(u.id, { active: !u.active });
      load();
    } catch (err) {
      setNotice(err.message);
    }
  }

  const isSelf = form && form.id === me?.id;

  return (
    <div>
      <div className="big-tabs" role="tablist">
        {[['list', "🧑‍💼 Ro'yxat va ruxsatlar"], ['time', '🕘 Ish vaqti']].map(([k, t]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'is-on' : ''} onClick={() => setTab(k)}>{t}</button>
        ))}
      </div>
      {tab === 'time' ? <StaffActivity /> : (
      <>
      <button className="btn" style={{ minHeight: 54, marginBottom: 14 }} onClick={openNew}>+ Yangi xodim</button>

      {notice && (
        <div className="card" style={{ color: 'var(--red)', fontWeight: 700 }} onClick={() => setNotice('')}>{notice}</div>
      )}

      <div className="card" style={{ color: 'var(--text-dim)', fontSize: 14 }}>
        Har bir xodim o'z login-paroli bilan kiradi. Xodimlarning parolini "👁 Ko'rsatish" bilan ko'rasiz (o'zlari almashtirsa ham).
        O'zingiz parolni unutsangiz — Telegram botga /parol deb yozing.<br /> "Tahrirlash"da u nimalarni qila olishini belgilang —
        ruxsati yo'q tugmalar unga ko'rinmaydi, server ham bunday amalni bajarmaydi. Sotuv, kirim va
        boshqa yozuvlarda kim bajargani saqlanadi.
      </div>

      <div className="card table-wrap">
        <table className="xl-table xl-flat">
          <thead>
            <tr><th>Ism</th><th>Login</th><th>Parol</th><th>Rol</th>{multi && <th>Filiallar</th>}<th>Ruxsatlar</th><th>Holat</th><th></th></tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} style={{ opacity: u.active ? 1 : 0.55 }}>
                <td>{u.full_name}{u.id === me?.id && <span className="badge blue" style={{ marginLeft: 6 }}>Siz</span>}</td>
                <td>{u.username}</td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  {u.role === 'admin' ? (
                    <span style={{ color: 'var(--text-dim)' }}>—</span>
                  ) : u.password_known ? (
                    <>
                      {shown[u.id] !== undefined && <b style={{ fontFamily: 'monospace', fontSize: 17, marginRight: 8 }}>{shown[u.id] ?? '???'}</b>}
                      <button className="btn secondary" style={{ padding: '4px 10px' }} onClick={() => showPassword(u)}>
                        {shown[u.id] !== undefined ? '🙈 Yashirish' : "👁 Ko'rsatish"}
                      </button>
                    </>
                  ) : (
                    <span style={{ fontSize: 13, color: 'var(--text-dim)' }}>noma'lum — yangisini bering</span>
                  )}
                </td>
                <td><span className={`badge ${u.role === 'admin' ? 'blue' : 'orange'}`}>{ROLE_LABEL[u.role] || u.role}</span></td>
                {multi && <td>{branchText(u)}</td>}
                <td>{u.role === 'admin' ? 'Hammasi' : `${u.permissions.length} / ${totalPerms || '…'}`}</td>
                <td>
                  {u.active ? <span className="badge green">Faol</span> : <span className="badge red">Bloklangan</span>}
                  {u.must_change_password && <div style={{ fontSize: 12, color: 'var(--text-dim)', marginTop: 4 }}>vaqtinchalik parol</div>}
                </td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  <button className="btn secondary" onClick={() => openEdit(u)}>Tahrirlash</button>{' '}
                  {u.id !== me?.id && (
                    <button className={`btn ${u.active ? 'danger' : 'secondary'}`} onClick={() => toggleActive(u)}>
                      {u.active ? 'Bloklash' : 'Blokdan chiqarish'}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      </>
      )}

      {form && (
        <div className="modal-overlay" onClick={() => setForm(null)}>
          <form className="modal modal--wide" style={{ maxWidth: 820, overflowY: 'auto' }} onClick={(e) => e.stopPropagation()} onSubmit={handleSave}>
            <h3 style={{ marginTop: 0 }}>{form.id ? `Xodimni tahrirlash — ${form.full_name}` : "Yangi xodim qo'shish"}</h3>
            {error && <div style={{ background: 'rgba(239,68,68,0.15)', color: 'var(--red)', padding: 10, borderRadius: 8, marginBottom: 14, fontWeight: 700 }}>{error}</div>}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', columnGap: 18 }}>
              <div className="form-row"><label>To'liq ism *</label><input required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} /></div>
              <div className="form-row"><label>Login *</label><input required autoComplete="off" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} /></div>
              <div className="form-row">
                <label>{form.id ? "Yangi parol (o'zgartirmasangiz bo'sh qoldiring)" : 'Parol *'}</label>
                <input type="password" autoComplete="new-password" required={!form.id} minLength={6} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
                {!isSelf && (
                  <div style={{ fontSize: 12, color: 'var(--text-dim)', marginTop: 4 }}>
                    Kamida 6 belgi. Xodim parolini o'zi almashtirsa ham, yangisi shu sahifada sizga ko'rinib turadi.
                  </div>
                )}
              </div>
              <div className="form-row">
                <label>Rol</label>
                <select value={form.role} disabled={isSelf} onChange={(e) => setRole(e.target.value)}>
                  <option value="kassir">Kassir</option>
                  <option value="omborchi">Omborchi</option>
                  <option value="admin">Do'kon egasi (admin) — hamma narsa</option>
                </select>
              </div>
            </div>

            {form.role === 'admin' ? (
              <div className="card" style={{ background: 'var(--panel-light)' }}>
                Admin hamma amallarni bajara oladi: xodimlar, sozlamalar, hisobotlar, o'chirish va hokazo.
                Faqat o'zingizga yoki to'liq ishonadigan odamga bering.
              </div>
            ) : (
              <div>
                {multi && (
                  <div className="card" style={{ padding: 12, marginBottom: 10 }}>
                    <strong>🏢 Qaysi filiallarga kira oladi? *</strong>
                    <div className="branch-checks">
                      {branches.map((b) => (
                        <label key={b.id}>
                          <input
                            type="checkbox"
                            checked={form.branches.includes(b.id)}
                            onChange={() => setForm((f) => ({ ...f, branches: f.branches.includes(b.id) ? f.branches.filter((x) => x !== b.id) : [...f.branches, b.id] }))}
                          />
                          {b.name}
                        </label>
                      ))}
                    </div>
                  </div>
                )}
                <div style={{ fontWeight: 800, margin: '6px 0 4px' }}>
                  Nimalarni qila oladi? <span style={{ color: 'var(--text-dim)', fontWeight: 600 }}>({form.permissions.length} ta belgilandi)</span>
                </div>
                <div style={{ color: 'var(--text-dim)', fontSize: 13, marginBottom: 8 }}>
                  Ko'rish (mahsulotlar, mijozlar, qoldiq) hammaga ochiq. Xodimlar, Sozlamalar va bot — faqat adminga.
                </div>
                {meta.groups.map((g) => {
                  const keys = g.items.map((i) => i.key);
                  const allOn = keys.every((k) => form.permissions.includes(k));
                  return (
                    <div key={g.title} className="card" style={{ padding: 12, marginBottom: 10 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                        <strong>{g.title}</strong>
                        <button type="button" className="btn secondary" style={{ padding: '4px 10px' }} onClick={() => toggleGroup(g, !allOn)}>
                          {allOn ? 'Hammasini olib tashlash' : 'Hammasini belgilash'}
                        </button>
                      </div>
                      {g.items.map((it) => (
                        <label key={it.key} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '7px 2px', cursor: 'pointer', fontWeight: 600 }}>
                          <input type="checkbox" style={{ width: 22, height: 22, flex: '0 0 auto' }} checked={form.permissions.includes(it.key)} onChange={() => toggle(it.key)} />
                          {it.label}
                        </label>
                      ))}
                    </div>
                  );
                })}
              </div>
            )}

            {form.id && !isSelf && (
              <label style={{ display: 'flex', gap: 10, alignItems: 'center', margin: '8px 0', fontWeight: 700 }}>
                <input type="checkbox" style={{ width: 22, height: 22 }} checked={!form.active} onChange={(e) => setForm({ ...form, active: !e.target.checked })} />
                Bloklangan (tizimga kira olmaydi)
              </label>
            )}

            <div className="modal-actions" style={{ display: 'flex', gap: 10, marginTop: 12 }}>
              <button type="button" className="btn secondary" style={{ flex: 1 }} onClick={() => setForm(null)}>Bekor qilish</button>
              <button className="btn" style={{ flex: 1 }} disabled={saving}>{saving ? 'Saqlanmoqda…' : 'Saqlash'}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
