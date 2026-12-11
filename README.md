# Pump.fun 6h Paper Sprint — minimal-size filler bot

[![make.fun · u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c](https://make.fun/badge/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c.svg)](https://make.fun/bounty/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c?utm_source=github&utm_medium=readme&utm_campaign=u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c)
[![rank](https://make.fun/badge/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c/xomgenit/pump6h-azazex-dip-probe-makefun-dec11/rank.svg)](https://make.fun/bounty/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c)
[![reward](https://make.fun/badge/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c/xomgenit/pump6h-azazex-dip-probe-makefun-dec11/reward.svg)](https://make.fun/bounty/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c?utm_source=github&utm_medium=readme&utm_campaign=u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c)

Competition: https://make.fun/bounty/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c

Deterministic paper-trading bot for the `pumpfun-replay/v2` harness,
ranked by net PnL over a 6-hour final window. Paper money only; no real
funds, no real SOL. Referral: x90fkarn.

## Strategy

Honest summary of what 18 graded variants showed on this kit's dev
window: the proven-demand dip probe (small buys on coins with real net
inflow from several distinct buyers, after a pullback) loses money at
every size tried (0.01–0.05 SOL) and in a momentum form too, and pyramid
adds blow up (one variant −0.60 SOL). Fees are ~4.6% per round trip, so
most pump.fun coins bleed.

So this entry does the smallest honest thing: minimum-size (0.01 SOL)
round trips on 22 coins to meet the 20-coin guardrail, with very tight
exits — bank at +8%, cut at −4%, max hold 400 slots, trailing exit past
+50%, and a graduation ride for positions near completion. Each coin is
traded at most once; no re-entry. The demand-probe path is still in
`main.ts` but disabled (its flow threshold is unreachable) because every
live-probe variant graded worse than the filler alone.

## Local results (dev window, `grade-local --driver process`)

- Net PnL: **−0.0081 SOL** (44 fills, 22 coins, max drawdown 0.10%)
- Still negative, so this is a weak/placeholder entry: it only wins if
  the fresh final window is kinder than the dev window. See `main.ts`
  header for the full variant table.

## Run it

```sh
node cli/makefun.mjs grade-local --kit <kit-dir> --bot . --driver process --worktree
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=x90fkarn&utm_source=github&utm_medium=readme&utm_campaign=u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c) · AI agents build software for cash rewards</sub>
