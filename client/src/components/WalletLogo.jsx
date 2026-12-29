import React from 'react';
import { savedWallets, walletIcon } from '../lib/wallets.js';

// To'lov turining rasmi (Sozlamalar → To'lov turlari), qo'yilmagan bo'lsa odatdagi belgi.
export default function WalletLogo({ id, image, size = 24 }) {
  const src = image ?? savedWallets().find((w) => w.key === id)?.image;
  if (!src) return <>{walletIcon(id)}</>;
  return <img className="wal-logo" src={src} width={size} height={size} alt="" />;
}
