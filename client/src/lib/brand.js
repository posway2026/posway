import photo from '../assets/posway-rasm.webp';
import banner from '../assets/posway-banner.webp';

// ---------------------------------------------------------------------
// (2026-12-22) POSWAY BELGISI — hamma do'konda bir xil, Sozlamalarda
// o'zgartirish joyi ATAYLAB yo'q. Kimgadir yoqmasa, FAQAT shu yerdan:
//   NO_PHOTO      — rasmi yo'q mahsulotda chiqadigan rasm;
//   POSWAY_BANNER — magazin bannerlarida doim birinchi turadigan banner
//                   (kerak bo'lmasa: null).
// ---------------------------------------------------------------------
export const NO_PHOTO = photo;
export const POSWAY_BANNER = { id: 'posway', src: banner, alt: 'Posway — biznes boshqaruvi', kind: 'none' };
