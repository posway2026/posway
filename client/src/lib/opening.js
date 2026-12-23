// Izohda «oldindan bor» deyilganmi (server: lib/kirimCancel.js bilan bir xil).
export const saysOpening = (text) => /(oldindan|avvaldan|do'?konda|omborda)[^.,;]{0,20}\bbor\b/i.test(String(text || '').replace(/[‘’ʻʼ`]/g, "'"));
export const OPENING_ASK = "Izohda «oldindan bor» deyilgan, lekin to'lov tanlangan.\n\nOldindan bor mahsulotga to'lov yozilmaydi: «Bekor qilish»ni bosib, to'lov turida «📦 Oldindan bor edi»ni tanlang.\n\nPul rostdan berilgan bo'lsa, «OK»ni bosing.";
