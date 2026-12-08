# pump-paper-bot

[![make.fun](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8)
[![rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8/chenweibo751-blip/pump-paper-bot/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8)
[![reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8/chenweibo751-blip/pump-paper-bot/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8)

Deterministic paper-trading bot for the pump.fun 6h replay. Paper money only;
no real funds are traded.

Strategy: selective momentum. It only buys fresh coins showing broad,
accelerating buy flow (many distinct buyers, buy-heavy recent flow, real SOL
reserves, price already rising but not vertical), sizes each buy by the
harness size cap, and exits on take-profit, stop-loss, trailing giveback,
dead flow, or a time stop — freeing its five position slots for the next
coin. No clock, no randomness: decisions come only from batch events.

## Run it

```bash
node main.ts
```

The bot speaks the make.fun replay protocol on stdin/stdout via the vendored
SDK shim in `vendor/makefun-bot.ts`.

---

Entered on [make.fun](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-bot-sprint-free-ac241ad8).
