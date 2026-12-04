import { openWallet, saveWallet } from './preview-wallet.mjs';
import { unshieldedToken } from '@midnightntwrk/ledger-v9';
const timeout = setTimeout(() => { console.error('Preview synchronization timed out; no transaction submitted.'); process.exit(2); }, 1800000);
try {
  const { wallet } = await openWallet();
  try {
    console.log('Existing Preview wallet opened; synchronizing.');
    let last = 0;
    const subscription = wallet.state().subscribe(state => {
      if (Date.now() - last > 15000) {
        last = Date.now();
        console.log(JSON.stringify({ synced: state.isSynced, nightStar: String(state.unshielded.balances[unshieldedToken().raw] ?? 0n),
          unshieldedProgress: state.unshielded.progress, shieldedProgress: state.shielded.progress, dustProgress: state.dust.progress }, (_, v) => typeof v === 'bigint' ? String(v) : v));
      }
    });
    const checkpoint = setInterval(() => { saveWallet(wallet).catch(() => console.error('Wallet checkpoint failed')); }, 30000);
    const state = await wallet.waitForSyncedState();
    clearInterval(checkpoint);
    subscription.unsubscribe();
    console.log(JSON.stringify({ nightStar: String(state.unshielded.balances[unshieldedToken().raw] ?? 0n), dustSpeck: String(state.dust.balance(new Date())) }));
    await saveWallet(wallet);
  } finally { await wallet.stop(); }
} catch (error) {
  console.error('Wallet synchronization failed:', error.name); process.exitCode = 1;
} finally { clearTimeout(timeout); }
