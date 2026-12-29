import React from 'react';
import { savedLooks, savedWallets, walletIcon } from '../lib/wallets.js';

export const payImage = (id) => savedWallets().find((w) => w.key === id)?.image || savedLooks()[id]?.image || '';

// To'lov turining rasmi (Sozlamalar → To'lov turlari), qo'yilmagan bo'lsa odatdagi belgi.
export default function WalletLogo({ id, image, size = 32, icon }) {
  const src = image ?? payImage(id);
  if (!src) return <>{icon || walletIcon(id)}</>;
  return <img className="wal-logo" src={src} width={size} height={size} alt="" />;
}
