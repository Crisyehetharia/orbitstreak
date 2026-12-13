# OrbitStreak — a daily quest & streak game on Stellar

**Turn a daily Stellar habit into an orbit.** Check in once a day on-chain,
grow your streak, complete six Stellar missions, earn badges, and climb a
public leaderboard — all game state lives in a Soroban smart contract on
Stellar testnet.

Built solo for **Stellar Hacks: Full Orbit** (DoraHacks, December 2026).

## Live deployment (Stellar testnet)

| Item | Value |
|---|---|
| Contract ID | `CD3QRBYNDE47DKAJEK5OYK327AVGWLTZ4AVWQ66X5ODZPBRXJN2YR57U` |
| Network | Stellar testnet (Soroban protocol 30) |
| Deploy tx | `f75a4d1db8ad9fde3f8f99fc4cc0dc601788ed3d5c26f3f400dfe00cb38d1bf9` |
| First check-in tx | `6872968fac732887d0d1be476c7e0001377fca0f3f0da0e86d2cf1b4363aa66b` |
| First mission tx | `64065ec577dc26ad91fe892fd25c3f781f67c28df320884e45bd1f13da184343` |
| Explorer | https://stellar.expert/explorer/testnet/contract/CD3QRBYNDE47DKAJEK5OYK327AVGWLTZ4AVWQ66X5ODZPBRXJN2YR57U |

The leaderboard is seeded with three demo players (62 / 37 / 12 points) so
judges see a live board before playing.

## What was built

- **Soroban contract** (`contracts/orbit-streak/src/lib.rs`, Rust,
  soroban-sdk 30, 9 unit tests):
  - `check_in(player)` — once per UTC day; consecutive days grow the
    streak, a missed day resets it to 1. Points: `10 + min(streak,10)*2`.
  - `complete_mission(player, mission_id, proof)` — six one-time missions
    worth 25/25/50/50/75/100 points. The proof string (usually a testnet
    tx hash) is stored on-chain and publicly auditable.
  - Eight badges as a bitmap: First Orbit, streak 3/7/14/30, 250 points,
    500 points, all missions.
  - `get_player`, `get_players(start, limit)`, `player_count`, `get_proof`
    reads for the leaderboard; admin-only `set_paused` emergency stop.
  - Player state in persistent storage with TTL refresh on every write;
    events on check-in, mission, and pause.
- **Web frontend** (`docs/`, static, GitHub Pages ready, no build step):
  animated orbit hero whose satellite speeds up with your streak, player
  panel, six mission cards, badge grid, and a live on-chain leaderboard
  read over Soroban RPC. Connect **Freighter** to play for real on
  testnet, or press **Play Demo** to try the exact same rules locally in
  30 seconds with no wallet.

## The six missions

1. **First Flight** (25) — fund a testnet wallet with Friendbot.
2. **Memo Pilot** (25) — send a testnet payment with a memo.
3. **Trustline Explorer** (50) — add a trustline on testnet.
4. **Swap Cadet** (50) — make a testnet swap on the Stellar DEX.
5. **Contract Caller** (75) — invoke any Soroban contract on testnet.
6. **Orbit Ambassador** (100) — share your streak publicly.

Mission completion is **self-attested in v1**: the player submits a proof
string that is stored on-chain for anyone to audit. Roadmap: verify proofs
automatically against Horizon (memo payments, trustlines, swaps) before
awarding points, then seasons with reward pools.

## Run it

Frontend only (demo + live testnet reads):

```bash
cd docs && python3 -m http.server 8000
# open http://localhost:8000
```

Contract tests and build (Rust 1.84+, `wasm32v1-none` target,
stellar-cli 30):

```bash
cargo test
stellar contract build
```

Deploy your own instance to testnet:

```bash
stellar keys generate alice --network testnet --fund
stellar contract deploy \
  --wasm target/wasm32v1-none/release/orbit_streak.wasm \
  --source-account alice --network testnet \
  -- --admin alice
# then put the returned contract ID into docs/config.js
```

Play from the CLI:

```bash
stellar contract invoke --id CD3QRBYNDE47DKAJEK5OYK327AVGWLTZ4AVWQ66X5ODZPBRXJN2YR57U \
  --source-account alice --network testnet -- check_in --player alice
```

## Architecture

```
Browser (docs/) ── Freighter sign ──┐
                                    ├── Soroban RPC (testnet)
Leaderboard reads ── simulate ──────┘        │
                                     OrbitStreak contract
                                     ├─ instance: admin, paused, player list
                                     └─ persistent: Player{points, streak,
                                        best_streak, checkins, last_day,
                                        missions bitmap, badges bitmap}
                                        + mission proof strings
```

The frontend is a thin client: every rule (one check-in per UTC day,
streak reset, one-time missions, badge thresholds) is enforced by the
contract, and demo mode mirrors those rules locally so judges without a
wallet still experience the real game loop.

## Disclosure

OrbitStreak is a new project built for Stellar Hacks: Full Orbit. It is
not a resubmission of any other contest entry. The streak/quest game
design is informed by the author's earlier quest-game work, but the
Soroban contract, frontend, and artwork here were written from scratch
for this hackathon. Testnet only; points have no monetary value. Not
financial advice.
