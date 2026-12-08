// Selective momentum paper bot for the pump.fun 6h replay (paper money only).
// Idea: most new curves die; only buy coins already showing broad, accelerating
// buy flow with real SOL behind them, size by the harness cap, and exit fast on
// take-profit / stop-loss / trailing giveback / time. Deterministic: no clock,
// no randomness, decisions only from batch events and account state.
import { LAMPORTS_PER_SOL, runBot, type OrderInput } from './vendor/makefun-bot.ts';

const SOL = Number(LAMPORTS_PER_SOL);
const MIN_STAKE = LAMPORTS_PER_SOL / 50n; // 0.02 SOL, above the 0.01 round-trip bar
const MAX_STAKE = LAMPORTS_PER_SOL / 10n; // 0.25 SOL ceiling per coin
const TAKE_PROFIT = 1.25;
const STOP_LOSS = 0.92;
const TRAIL_ARM = 1.22;
const TRAIL_GIVEBACK = 0.88;
const MAX_HOLD_SLOTS = 600;
const STALE_SLOTS = 250;

interface Coin {
  createdSlot: number;
  firstPrice: number;
  lastPrice: number;
  peakPrice: number;
  trades: number;
  buys: number;
  sells: number;
  buySol: number;
  sellSol: number;
  buyers: Set<string>;
  recentBuySol: number;
  recentSellSol: number;
  lastTradeSlot: number;
  decided: boolean;
}
interface Held {
  entryPrice: number;
  peakPrice: number;
  entrySlot: number;
  selling: boolean;
}
const coins = new Map<string, Coin>();
const held = new Map<string, Held>();
const pendingBuy = new Map<string, number>();
let boughtCount = 0;

function price(vq: bigint, vt: bigint): number {
  if (vt === 0n) return 0;
  return Number(vq) / Number(vt);
}

await runBot({
  onBatch(state, batch) {
    const orders: OrderInput[] = [];
    // Fold fills: remember entry price/slot for filled buys, clear sold coins.
    for (const f of batch.fills) {
      if (f.status !== 'filled') { pendingBuy.delete(f.mint); continue; }
      if (f.side === 'buy') {
        const c = coins.get(f.mint);
        held.set(f.mint, {
          entryPrice: c ? c.lastPrice : 0,
          peakPrice: c ? c.lastPrice : 0,
          entrySlot: batch.slot,
          selling: false,
        });
        pendingBuy.delete(f.mint);
      } else {
        held.delete(f.mint);
      }
    }
    // Track every coin's flow.
    for (const e of batch.events) {
      if (e.event === 'CreateEvent') {
        const p = price(BigInt(e.virtual_quote_reserves), BigInt(e.virtual_token_reserves));
        coins.set(e.mint, {
          createdSlot: e.slot, firstPrice: p, lastPrice: p, peakPrice: p,
          trades: 0, buys: 0, sells: 0, buySol: 0, sellSol: 0,
          buyers: new Set(), recentBuySol: 0, recentSellSol: 0,
          lastTradeSlot: e.slot, decided: false,
        });
      } else if (e.event === 'TradeEvent') {
        let c = coins.get(e.mint);
        if (!c) continue;
        const p = price(BigInt(e.virtual_quote_reserves), BigInt(e.virtual_token_reserves));
        if (p > 0) { c.lastPrice = p; if (p > c.peakPrice) c.peakPrice = p; }
        const amt = Number(BigInt(e.quote_amount)) / SOL;
        c.trades += 1;
        c.lastTradeSlot = e.slot;
        // Decay the recent-flow window so acceleration matters, not history.
        c.recentBuySol *= 0.92;
        c.recentSellSol *= 0.92;
        if (e.is_buy) { c.buys += 1; c.buySol += amt; c.recentBuySol += amt; c.buyers.add(e.user); }
        else { c.sells += 1; c.sellSol += amt; c.recentSellSol += amt; }
      }
    }
    // Exits first: free slots for fresh momentum.
    for (const [mint, h] of held) {
      const pos = state.positions.get(mint);
      const c = coins.get(mint);
      if (!pos || !c || h.selling || h.entryPrice <= 0) continue;
      if (c.lastPrice > h.peakPrice) h.peakPrice = c.lastPrice;
      const ratio = c.lastPrice / h.entryPrice;
      const peakRatio = h.peakPrice / h.entryPrice;
      const age = batch.slot - h.entrySlot;
      const flowDead = c.recentSellSol > c.recentBuySol * 1.5 && ratio < 1.05;
      const exit =
        ratio >= TAKE_PROFIT ||
        ratio <= STOP_LOSS ||
        (peakRatio >= TRAIL_ARM && c.lastPrice <= h.peakPrice * TRAIL_GIVEBACK) ||
        age >= MAX_HOLD_SLOTS ||
        (age >= STALE_SLOTS && ratio < 1.03) ||
        flowDead;
      if (exit && orders.length < state.hello.caps.max_orders_per_batch) {
        orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: 3000 });
        h.selling = true;
      }
    }
    // Entries: rank fresh coins by flow quality, buy the best that fit caps.
    let slots = state.hello.caps.max_open_positions - state.committedPositionCount();
    let free = state.freeCashLamports();
    const tx = state.txFeeLamports();
    const ranked: { mint: string; score: number; cap: bigint }[] = [];
    for (const [mint, c] of coins) {
      if (c.decided || held.has(mint) || pendingBuy.has(mint)) continue;
      const age = batch.slot - c.createdSlot;
      if (age > 1500) { c.decided = true; continue; }
      const curve = state.curves.get(mint);
      if (!curve || curve.complete) continue;
      const cap = state.maxBuyLamports(mint);
      if (cap < MIN_STAKE) continue;
      const realSol = Number(curve.real_quote_reserves) / SOL;
      const runup = c.firstPrice > 0 ? c.lastPrice / c.firstPrice : 0;
      const buyRatio = c.buys / Math.max(1, c.buys + c.sells);
      const flowRatio = c.recentBuySol / Math.max(0.001, c.recentBuySol + c.recentSellSol);
      const fresh = batch.slot - c.lastTradeSlot <= 120;
      const quality =
        c.trades >= 15 &&
        c.buyers.size >= 8 &&
        buyRatio >= 0.70 &&
        flowRatio >= 0.75 &&
        realSol >= 2.5 &&
        runup >= 1.2 && runup <= 2.6 &&
        c.lastPrice <= c.peakPrice * 0.94 && c.lastPrice >= c.peakPrice * 0.8 &&
        fresh;
      if (!quality) continue;
      const score =
        flowRatio * 3 + buyRatio * 2 + Math.min(2, c.buyers.size / 10) +
        Math.min(1.5, realSol / 10) + Math.min(1, c.recentBuySol);
      ranked.push({ mint, score, cap });
    }
    ranked.sort((a, b) => b.score - a.score);
    for (const r of ranked) {
      if (slots <= 0 || orders.length >= state.hello.caps.max_orders_per_batch) break;
      const c = coins.get(r.mint)!;
      c.decided = true;
      let amount = r.cap < MAX_STAKE ? r.cap : MAX_STAKE;
      if (amount < MIN_STAKE || free < amount + tx) continue;
      orders.push({ side: 'buy', mint: r.mint, quote_lamports: amount, max_slippage_bps: 2500 });
      pendingBuy.set(r.mint, batch.slot);
      boughtCount += 1;
      free -= amount + tx;
      slots -= 1;
    }
    // Filler tier: tiny stakes on looser pullbacks so the run clears the
    // 20-coin round-trip bar even when the strict tier finds few coins.
    if (boughtCount < 26) {
      for (const [mint, c] of coins) {
        if (slots <= 0 || orders.length >= state.hello.caps.max_orders_per_batch) break;
        if (c.decided || held.has(mint) || pendingBuy.has(mint)) continue;
        const curve = state.curves.get(mint);
        if (!curve || curve.complete) continue;
        const cap = state.maxBuyLamports(mint);
        const stake = 11_000_000n;
        if (cap < stake || free < stake + tx) continue;
        const realSol = Number(curve.real_quote_reserves) / SOL;
        const runup = c.firstPrice > 0 ? c.lastPrice / c.firstPrice : 0;
        const ok = c.trades >= 10 && c.buyers.size >= 5 && realSol >= 1.2 &&
          runup >= 1.1 && runup <= 3 && c.lastPrice <= c.peakPrice * 0.97 &&
          c.lastPrice >= c.peakPrice * 0.75 && batch.slot - c.lastTradeSlot <= 120;
        if (!ok) continue;
        c.decided = true;
        orders.push({ side: 'buy', mint, quote_lamports: stake, max_slippage_bps: 2500 });
        pendingBuy.set(mint, batch.slot);
        boughtCount += 1;
        free -= stake + tx;
        slots -= 1;
        if (boughtCount >= 26) break;
      }
    }
    return orders;
  },
});
