// (2026-12-25) Bot ichida magazinni kim tahrirlay oladi: egasi va Telegram'i
// ulangan, «mahsulot tahrirlash» ruxsati bor xodim (shu filialda).
// Har so'rovda SERVERDA tekshiriladi.
import { readData, currentBranchId } from '../db/store.js';
import { isOwner, readShopKey } from './telegram.js';
import { verifyInitData } from './tgLink.js';
import { userPermissions } from './permissions.js';
import { userBranchIds } from './branches.js';

export const shopVisitor = (req) => verifyInitData(req.headers['x-tg-init']) || readShopKey(req.headers['x-shop-key']);
export function editorOf(tgUser) {
  if (!tgUser?.id) return null;
  const staff = (readData().users || []).find((u) => String(u.telegram_id || '') === String(tgUser.id) && u.active !== false && !u.must_change_password);
  if (staff && userBranchIds(staff).includes(currentBranchId()) && userPermissions(staff).includes('mahsulot_tahrir')) return { name: staff.full_name, owner: staff.role === 'admin' };
  return isOwner(tgUser.id) ? { name: 'Egasi', owner: true } : null;
}
