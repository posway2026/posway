const I = ({ children, fill = 'none' }) => <svg viewBox="0 0 24 24" width="24" height="24" fill={fill} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;
export const HomeIcon = () => <I><path d="M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z" /></I>;
export const GridIcon = () => <I><path d="M4 6h9M4 12h6M4 18h9" /><circle cx="16.5" cy="12" r="3.5" /><path d="m19 14.6 2.4 2.4" /></I>;
export const CartIcon = () => <I><path d="M3 4h2.2l2.3 11h10l2.2-8H6.2" /><circle cx="9" cy="19" r="1.4" /><circle cx="16.5" cy="19" r="1.4" /></I>;
export const UserIcon = () => <I><circle cx="12" cy="8" r="3.8" /><path d="M4.5 20c.8-4 3.700-5.600 7.500-5.600s6.700 1.600 7.500 5.600" /></I>;
export const HeartIcon = ({ on }) => <I fill={on ? 'currentColor' : 'none'}><path d="M12 20S4 15.300 4 9.300A4.300 4.300 0 0 1 12 7.100a4.300 4.300 0 0 1 8 2.200C20 15.300 12 20 12 20z" /></I>;
export const SearchIcon = () => <I><circle cx="11" cy="11" r="6.500" /><path d="m16 16 4.500 4.500" /></I>;
export const Arrow = () => <I><path d="m9 5 7 7-7 7" /></I>;
export const PartIcon = () => <I><circle cx="12" cy="12" r="3.200" /><path d="M12 3v3m0 12v3M3 12h3m12 0h3M5.600 5.600l2.200 2.200m8.400 8.400 2.200 2.200m0-12.800-2.200 2.200m-8.400 8.400-2.200 2.200" /></I>;
