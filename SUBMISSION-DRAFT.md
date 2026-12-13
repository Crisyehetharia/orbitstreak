# DoraHacks submission draft — Stellar Hacks: Full Orbit

Status: DRAFT, not submitted. Submission window 14 Dec 2026 23:00 WIB –
30 Dec 2026 03:00 WIB. Fill the form field by field from this file.

## Project name

```
OrbitStreak
```

## Tagline / one-liner

```
A daily quest & streak game on Stellar: check in on-chain, complete missions, earn badges, climb the leaderboard.
```

## Description

```
OrbitStreak turns a daily Stellar habit into a game. Players check in
once a day through a Soroban smart contract on Stellar testnet, grow an
on-chain streak, complete six Stellar missions (fund a wallet, send a
memo payment, add a trustline, swap on the DEX, invoke a contract, share
your streak), earn eight badges, and climb a public leaderboard.

Every rule is enforced by the contract: one check-in per UTC day,
consecutive days grow the streak and a missed day resets it, missions
are one-time, and badge thresholds are computed on-chain. Mission proofs
(usually testnet transaction hashes) are stored on-chain so anyone can
audit them. The web app connects with Freighter for real testnet play,
and a no-wallet demo mode mirrors the exact contract rules so anyone can
try the game loop in 30 seconds.

Why it matters for Stellar: daily streaks are the strongest retention
loop in consumer apps, and OrbitStreak gives Stellar a lightweight,
fun reason for users to transact every day while learning the ecosystem
through missions. Next steps are automatic proof verification against
Horizon, seasons with reward pools, and crew leaderboards.
```

## Links

- GitHub repo: `REPLACE_AFTER_PUSH` (public repo, README included)
- Live demo: `REPLACE_AFTER_PAGES` (GitHub Pages from `docs/`)
- Contract ID (testnet):
  `CD3QRBYNDE47DKAJEK5OYK327AVGWLTZ4AVWQ66X5ODZPBRXJN2YR57U`
- Explorer:
  https://stellar.expert/explorer/testnet/contract/CD3QRBYNDE47DKAJEK5OYK327AVGWLTZ4AVWQ66X5ODZPBRXJN2YR57U
- Deploy tx:
  `f75a4d1db8ad9fde3f8f99fc4cc0dc601788ed3d5c26f3f400dfe00cb38d1bf9`
- Check-in tx:
  `6872968fac732887d0d1be476c7e0001377fca0f3f0da0e86d2cf1b4363aa66b`
- Mission tx:
  `64065ec577dc26ad91fe892fd25c3f781f67c28df320884e45bd1f13da184343`
- Video: optional — add a <2 minute screen recording if time allows.

## Tech stack

```
Soroban smart contract in Rust (soroban-sdk 30, 9 unit tests), Stellar
testnet RPC, Freighter wallet, vanilla JS/CSS static frontend (GitHub
Pages), canvas orbit animation.
```

## Disclosure (prior work)

```
OrbitStreak is a new project built for Stellar Hacks: Full Orbit and is
not entered in any other contest. The quest/streak design is informed by
my earlier quest-game work; the Soroban contract, frontend, and artwork
were written from scratch for this hackathon. Mission completion is
self-attested in v1 with on-chain public proofs; automatic Horizon
verification is on the roadmap. The leaderboard is seeded with three
demo players.
```

## Checklist for Crisye

1. [ ] Create public GitHub repo `orbitstreak`, push this folder
       (exclude `target/` — already in `.gitignore`).
2. [ ] Enable GitHub Pages from `docs/` on the main branch; open the
       live URL once and press Play Demo + check the leaderboard loads.
3. [ ] Optional: record a <2 minute demo video (demo check-in, mission,
       leaderboard, Freighter connect) and upload.
4. [ ] Submit on DoraHacks before 30 Dec 2026 03:00 WIB using the fields
       above; replace the two REPLACE placeholders with real links.
5. [ ] Keep playing daily check-ins during judging so the streak and
       leaderboard stay alive.
