// (2026-12-21) Jadval, ro'yxat va kassada summa «so'm» yozuvisiz chiqadi —
// joy tejaladi, raqam tez o'qiladi. Dollar har doim $ bilan yoziladi.
// Chek, bot xabarlari va katta jami summalarda «so'm» qoladi (money()).
export function som(n) {
  return Math.round(Number(n || 0)).toLocaleString('uz-UZ');
}
