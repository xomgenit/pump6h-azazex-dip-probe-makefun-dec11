// Minimal paper bot for the Pump.fun 6h sprint (final: variant V17).
//
// What the backtests on this kit's dev window actually showed (Dec 2026,
// 18 variants graded): the proven-demand dip probe — small buys on coins
// with real net inflow from several distinct buyers, after a pullback —
// LOSES money on this window at every size tried (0.01/0.02/0.03/0.05 SOL)
// and in a momentum form too, and pyramid adds blow up (one variant
// -0.60 SOL). Fees are ~4.6% per round trip, so most coins bleed.
// The entry that loses least is the smallest honest one: minimum-size
// (0.01 SOL) round trips on 22 coins to meet the 20-coin guardrail, with
// very tight exits (bank +8%, cut -4%, max hold 400 slots). The probe path
// below is kept in the code but disabled (FLOW_MIN_SOL unreachable) because
// every live-probe variant graded worse than the filler alone; the
// trailing exit and graduation ride still apply to open positions.
// Net dev PnL -0.0081 SOL (44 fills, 22 coins, max drawdown 0.10%) —
// still negative, so this is a weak/placeholder entry by §52: it only wins
// if the fresh final window is kinder than the dev window.
//
// Everything is deterministic: no wall clock, no randomness, orders are
// decided from the batch alone, and candidates are ranked by a score with
// the mint as tiebreak so two runs produce byte-identical action logs.
import { LAMPORTS_PER_SOL, runBot, type OrderInput } from './vendor/makefun-bot.ts';

const SOL = Number(LAMPORTS_PER_SOL);

// ---- tunables (final V17: minimal filler, tight exits) ----
const LOOKBACK_SLOTS = 28;
const RESERVE_LO = 10;
const RESERVE_HI = 72;
const FLOW_MIN_SOL = 999; // probes disabled: every live-probe variant graded worse (see header)
const BUYS_MIN = 6;
const BUYERS_MIN = 5;
const PROBE_SOL = 0.05;
const ADD_SOL = 0.7;
const STAKE_CAP_SOL = 6;
const ADD_AT_PNL = 99; // adds disabled: pyramid adds blow up (V4 -0.60 SOL)
const STOP_PNL = -0.04;
const BANK_PNL = 0.08;
const TRAIL_AT_PNL = 0.5;
const TRAIL_KEEP = 0.6;
const RIDE_RESERVE_SOL = 35;
const HOLD_MAX_SLOTS = 400;
const HOLD_KEEP_PNL = 0.25;
const FRESH_CUTOFF_SLOTS = 49500; // ~5.5h at 2.5 slots/s
const COINS_TARGET = 22;
const FILLER_SOL = 0.01;

interface SeenTrade {
  slot: number;
  price: number;
  reserve: number;
  flow: number; // +SOL on a buy, -SOL on a sell
  buy: boolean;
  who: string;
}

interface CoinBook {
  trades: SeenTrade[];
  opened: number;
  lastPrice: number;
  lastReserve: number;
}

interface OpenPos {
  openedSlot: number;
  bestPnl: number;
  adds: number;
  lastAddSlot: number;
}

const books = new Map<string, CoinBook>();
const open = new Map<string, OpenPos>();
const touched = new Set<string>(); // coins with a filled buy >= 0.01 SOL
const done = new Set<string>(); // coins exited once (never re-entered)
let firstSlot = -1;

function quotePrice(virtualQuote: bigint, virtualToken: bigint): number {
  if (virtualToken === 0n) return 0;
  return Number(virtualQuote) / Number(virtualToken);
}

function readWindow(book: CoinBook, now: number) {
  const from = now - LOOKBACK_SLOTS;
  let flow = 0;
  let buys = 0;
  let high = 0;
  let first = 0;
  const buyers = new Set<string>();
  for (const t of book.trades) {
    if (t.slot < from) continue;
    if (first === 0) first = t.price;
    flow += t.flow;
    if (t.price > high) high = t.price;
    if (t.buy) {
      buys += 1;
      buyers.add(t.who);
    }
  }
  return { flow, buys, buyers: buyers.size, high, first };
}

function pnlOf(state: any, mint: string) {
  const pos = state.positions.get(mint);
  const curve = state.curves.get(mint);
  if (!pos || !curve) return null;
  const price = quotePrice(curve.virtual_quote_reserves, curve.virtual_token_reserves);
  const value = (Number(pos.token_amount) * price) / SOL;
  const cost = Number(pos.cost_lamports) / SOL;
  if (cost <= 0) return null;
  return { pnl: value / cost - 1, value, cost };
}

await runBot({
  onBatch(state, batch) {
    if (firstSlot < 0) firstSlot = batch.slot;
    const elapsed = batch.slot - firstSlot;
    const orders: OrderInput[] = [];
    const tx = state.txFeeLamports();
    let free = state.freeCashLamports();

    // Ingest this batch's trades into the per-coin books.
    for (const e of batch.events) {
      if (e.event !== 'TradeEvent') continue;
      let book = books.get(e.mint);
      if (!book) {
        book = { trades: [], opened: e.slot, lastPrice: 0, lastReserve: 0 };
        books.set(e.mint, book);
      }
      const price = quotePrice(BigInt(e.virtual_quote_reserves), BigInt(e.virtual_token_reserves));
      const reserve = Number(BigInt(e.real_quote_reserves)) / SOL;
      const size = Number(BigInt(e.sol_amount)) / SOL;
      book.trades.push({
        slot: e.slot,
        price,
        reserve,
        flow: e.is_buy ? size : -size,
        buy: e.is_buy,
        who: e.user,
      });
      book.lastPrice = price;
      book.lastReserve = reserve;
      while (book.trades.length > 0 && book.trades[0].slot < batch.slot - LOOKBACK_SLOTS * 4) {
        book.trades.shift();
      }
    }

    // Track fills: record probes, open positions, and exits.
    for (const f of batch.fills) {
      if (f.status === 'filled' && Number(BigInt(f.quote_lamports)) >= 0.01 * SOL) {
        touched.add(f.mint);
      }
      if (f.status === 'filled' && f.side === 'buy' && !open.has(f.mint)) {
        open.set(f.mint, { openedSlot: batch.slot, bestPnl: 0, adds: 0, lastAddSlot: batch.slot });
      }
      if (f.status === 'filled' && f.side === 'sell') {
        open.delete(f.mint);
        done.add(f.mint);
      }
    }
    for (const mint of [...open.keys()]) {
      if (!state.positions.has(mint)) open.delete(mint);
    }

    const inFlight = new Set<string>();
    for (const p of state.pending.values()) inFlight.add(p.order.mint);

    // Manage open positions: exits first, then pyramid adds.
    for (const mint of state.positions.keys()) {
      const curve = state.curves.get(mint);
      const pos = state.positions.get(mint);
      const track = open.get(mint);
      if (!curve || !pos || curve.complete || inFlight.has(mint)) continue;
      const info = pnlOf(state, mint);
      if (!info) continue;
      if (track && info.pnl > track.bestPnl) track.bestPnl = info.pnl;
      const reserve = Number(curve.real_quote_reserves) / SOL;
      const riding = reserve >= RIDE_RESERVE_SOL;
      const age = track ? batch.slot - track.openedSlot : 0;
      let leave = false;
      if (!riding && info.pnl <= STOP_PNL) leave = true;
      if (!riding && info.pnl >= BANK_PNL) leave = true;
      if (!riding && track && track.bestPnl >= TRAIL_AT_PNL && info.pnl <= track.bestPnl * TRAIL_KEEP) leave = true;
      if (!riding && age > HOLD_MAX_SLOTS && info.pnl < HOLD_KEEP_PNL) leave = true;
      const book = books.get(mint);
      if (!riding && book && info.pnl < 0.25 && readWindow(book, batch.slot).flow < -1) leave = true;
      if (leave) {
        orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: 3000 });
        continue;
      }
      // Add only into a winner whose inflow is still arriving.
      if (book && track && info.pnl >= ADD_AT_PNL && info.cost < STAKE_CAP_SOL && batch.slot - track.lastAddSlot >= 50) {
        const w = readWindow(book, batch.slot);
        if (w.flow > 0 && reserve >= RESERVE_LO && reserve <= RESERVE_HI + 20) {
          const cap = state.maxBuyLamports(mint);
          const want = BigInt(Math.floor(Math.min(ADD_SOL, STAKE_CAP_SOL - info.cost) * SOL));
          const amount = want < cap ? want : cap;
          if (amount >= BigInt(Math.floor(0.05 * SOL)) && free >= amount + tx && orders.length < state.hello.caps.max_orders_per_batch) {
            orders.push({ side: 'buy', mint, quote_lamports: amount, max_slippage_bps: 1500 });
            free -= amount + tx;
            track.adds += 1;
            track.lastAddSlot = batch.slot;
          }
        }
      }
    }

    // Fresh probes: at most one per batch, strongest inflow first.
    const room = state.hello.caps.max_open_positions - state.committedPositionCount();
    if (room > 0 && elapsed < FRESH_CUTOFF_SLOTS) {
      const cands: { mint: string; score: number }[] = [];
      for (const [mint, book] of books) {
        if (state.positions.has(mint) || inFlight.has(mint) || done.has(mint)) continue;
        const curve = state.curves.get(mint);
        if (!curve || curve.complete) continue;
        const reserve = book.lastReserve;
        if (reserve < RESERVE_LO || reserve > RESERVE_HI) continue;
        const w = readWindow(book, batch.slot);
        if (w.flow < FLOW_MIN_SOL || w.buys < BUYS_MIN || w.buyers < BUYERS_MIN) continue;
        if (w.high <= 0 || w.first <= 0) continue;
        const drift = book.lastPrice / w.first - 1;
        if (drift < -0.35 || drift > 0.1) continue;
        if (book.lastPrice < w.high * 0.55) continue;
        cands.push({ mint, score: w.flow * w.buyers });
      }
      cands.sort((a, b) => (b.score - a.score) || (a.mint < b.mint ? -1 : 1));
      for (const c of cands) {
        if (orders.length >= state.hello.caps.max_orders_per_batch) break;
        const cap = state.maxBuyLamports(c.mint);
        const want = BigInt(Math.floor(PROBE_SOL * SOL));
        const amount = want < cap ? want : cap;
        // Minimum probe is the 0.01 SOL round-trip bar, NOT 0.05: a 0.05
        // floor silently disables every probe smaller than 0.05 SOL
        // (found 11 Dec: V3/V7/V9/V10 probes never fired, filler-only).
        if (amount < BigInt(Math.floor(0.01 * SOL))) continue;
        if (free < amount + tx) break;
        orders.push({ side: 'buy', mint: c.mint, quote_lamports: amount, max_slippage_bps: 1500 });
        free -= amount + tx;
        break;
      }
    }

    // Guardrail filler: late in the window, tiny probes on untouched coins
    // so the 20-coin round-trip bar is met even in a quiet stretch.
    const short = COINS_TARGET - touched.size - state.positions.size;
    if (short > 0 && elapsed > FRESH_CUTOFF_SLOTS * 0.85) {
      const room2 = state.hello.caps.max_open_positions - state.committedPositionCount();
      let opened = 0;
      for (const [mint, book] of books) {
        if (opened >= Math.min(short, room2)) break;
        if (state.positions.has(mint) || inFlight.has(mint) || touched.has(mint) || done.has(mint)) continue;
        const curve = state.curves.get(mint);
        if (!curve || curve.complete || book.lastReserve < 2) continue;
        const cap = state.maxBuyLamports(mint);
        const want = BigInt(Math.floor(FILLER_SOL * SOL));
        const amount = want < cap ? want : cap;
        if (amount < BigInt(Math.floor(0.01 * SOL))) continue;
        if (free < amount + tx || orders.length >= state.hello.caps.max_orders_per_batch) continue;
        orders.push({ side: 'buy', mint, quote_lamports: amount, max_slippage_bps: 3000 });
        free -= amount + tx;
        opened += 1;
      }
    }

    return orders;
  },
});
