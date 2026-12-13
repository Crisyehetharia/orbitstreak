#![no_std]

//! OrbitStreak — a daily quest & streak game on Stellar (Soroban).
//!
//! Players check in once per UTC day to grow an on-chain streak, complete
//! six Stellar missions for points, earn badges, and climb a public
//! leaderboard. All game state lives in this contract; the web frontend is
//! a thin client over Soroban RPC + Freighter.
//!
//! Mission completion is self-attested in v1: the player stores a proof
//! string (usually a testnet transaction hash) on-chain. The proof is
//! public, so anyone can audit it. See README for the verification roadmap.

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, symbol_short, Address, Env, String, Vec,
};

const SECONDS_PER_DAY: u64 = 86_400;
/// Mission point table, index 0 = mission 1.
const MISSION_POINTS: [u32; 6] = [25, 25, 50, 50, 75, 100];
const ALL_MISSIONS: u32 = 0b11_1111;
const MAX_PROOF_LEN: u32 = 128;
const MAX_PAGE: u32 = 50;

// Badge bits.
const BADGE_FIRST_ORBIT: u32 = 1 << 0;
const BADGE_STREAK_3: u32 = 1 << 1;
const BADGE_STREAK_7: u32 = 1 << 2;
const BADGE_STREAK_14: u32 = 1 << 3;
const BADGE_POINTS_250: u32 = 1 << 4;
const BADGE_POINTS_500: u32 = 1 << 5;
const BADGE_ALL_MISSIONS: u32 = 1 << 6;
const BADGE_STREAK_30: u32 = 1 << 7;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    Paused = 1,
    AlreadyCheckedInToday = 2,
    InvalidMission = 3,
    MissionAlreadyCompleted = 4,
    ProofTooLong = 5,
    EmptyProof = 6,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Player {
    pub points: u32,
    pub streak: u32,
    pub best_streak: u32,
    pub checkins: u32,
    /// UTC day number (timestamp / 86400) of the last check-in, 0 = never.
    pub last_day: u64,
    /// Bitmap of completed missions, bit (mission_id - 1).
    pub missions: u32,
    /// Bitmap of earned badges, see BADGE_* constants.
    pub badges: u32,
    /// Ledger timestamp of the first interaction.
    pub joined: u64,
}

impl Player {
    fn new(now: u64) -> Self {
        Player {
            points: 0,
            streak: 0,
            best_streak: 0,
            checkins: 0,
            last_day: 0,
            missions: 0,
            badges: 0,
            joined: now,
        }
    }
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Admin,
    Paused,
    Players,
    Player(Address),
    Proof(Address, u32),
}

#[contract]
pub struct OrbitStreak;

#[contractimpl]
impl OrbitStreak {
    pub fn __constructor(env: Env, admin: Address) {
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::Paused, &false);
        let players: Vec<Address> = Vec::new(&env);
        env.storage().instance().set(&DataKey::Players, &players);
    }

    /// Daily check-in. Once per UTC day; consecutive days grow the streak.
    /// Points: 10 + min(streak, 10) * 2.
    pub fn check_in(env: Env, player: Address) -> Result<Player, Error> {
        player.require_auth();
        Self::require_not_paused(&env)?;

        let now = env.ledger().timestamp();
        let today = now / SECONDS_PER_DAY;
        let mut p = Self::load_or_register(&env, &player, now);

        if p.last_day == today {
            return Err(Error::AlreadyCheckedInToday);
        }
        if p.last_day != 0 && today == p.last_day + 1 {
            p.streak += 1;
        } else {
            p.streak = 1;
        }
        if p.streak > p.best_streak {
            p.best_streak = p.streak;
        }
        p.last_day = today;
        p.checkins += 1;
        let bonus_streak = if p.streak > 10 { 10 } else { p.streak };
        p.points += 10 + bonus_streak * 2;
        p.badges |= BADGE_FIRST_ORBIT;
        Self::award_badges(&mut p);
        Self::save(&env, &player, &p);

        env.events()
            .publish((symbol_short!("checkin"), player), (p.streak, p.points));
        Ok(p)
    }

    /// Complete one of the six missions (ids 1..=6), once each.
    /// `proof` is a public self-attestation string, e.g. a tx hash.
    pub fn complete_mission(
        env: Env,
        player: Address,
        mission_id: u32,
        proof: String,
    ) -> Result<Player, Error> {
        player.require_auth();
        Self::require_not_paused(&env)?;

        if mission_id == 0 || mission_id > 6 {
            return Err(Error::InvalidMission);
        }
        if proof.len() == 0 {
            return Err(Error::EmptyProof);
        }
        if proof.len() > MAX_PROOF_LEN {
            return Err(Error::ProofTooLong);
        }

        let now = env.ledger().timestamp();
        let mut p = Self::load_or_register(&env, &player, now);
        let bit = 1u32 << (mission_id - 1);
        if p.missions & bit != 0 {
            return Err(Error::MissionAlreadyCompleted);
        }
        p.missions |= bit;
        p.points += MISSION_POINTS[(mission_id - 1) as usize];
        Self::award_badges(&mut p);
        Self::save(&env, &player, &p);
        env.storage()
            .persistent()
            .set(&DataKey::Proof(player.clone(), mission_id), &proof);

        env.events()
            .publish((symbol_short!("mission"), player), (mission_id, p.points));
        Ok(p)
    }

    pub fn get_player(env: Env, player: Address) -> Player {
        env.storage()
            .persistent()
            .get(&DataKey::Player(player))
            .unwrap_or_else(|| Player::new(0))
    }

    pub fn get_proof(env: Env, player: Address, mission_id: u32) -> Option<String> {
        env.storage()
            .persistent()
            .get(&DataKey::Proof(player, mission_id))
    }

    pub fn player_count(env: Env) -> u32 {
        Self::players(&env).len()
    }

    /// Page of registered player addresses, in join order. The frontend
    /// reads each player's points and sorts for the leaderboard.
    pub fn get_players(env: Env, start: u32, limit: u32) -> Vec<Address> {
        let all = Self::players(&env);
        let limit = if limit > MAX_PAGE { MAX_PAGE } else { limit };
        let mut page = Vec::new(&env);
        let mut i = start;
        while i < all.len() && page.len() < limit {
            page.push_back(all.get(i).unwrap());
            i += 1;
        }
        page
    }

    pub fn is_paused(env: Env) -> bool {
        env.storage()
            .instance()
            .get(&DataKey::Paused)
            .unwrap_or(false)
    }

    /// Admin-only emergency pause for check-ins and missions.
    pub fn set_paused(env: Env, paused: bool) {
        let admin: Address = env.storage().instance().get(&DataKey::Admin).unwrap();
        admin.require_auth();
        env.storage().instance().set(&DataKey::Paused, &paused);
        env.events()
            .publish((symbol_short!("paused"),), paused);
    }

    fn require_not_paused(env: &Env) -> Result<(), Error> {
        if Self::is_paused(env.clone()) {
            return Err(Error::Paused);
        }
        Ok(())
    }

    fn players(env: &Env) -> Vec<Address> {
        env.storage()
            .instance()
            .get(&DataKey::Players)
            .unwrap_or_else(|| Vec::new(env))
    }

    fn load_or_register(env: &Env, player: &Address, now: u64) -> Player {
        if let Some(p) = env
            .storage()
            .persistent()
            .get::<DataKey, Player>(&DataKey::Player(player.clone()))
        {
            return p;
        }
        let mut players = Self::players(env);
        players.push_back(player.clone());
        env.storage().instance().set(&DataKey::Players, &players);
        Player::new(now)
    }

    fn save(env: &Env, player: &Address, p: &Player) {
        let key = DataKey::Player(player.clone());
        env.storage().persistent().set(&key, p);
        // Keep player state alive ~30 days of ledgers, refreshed on write.
        env.storage().persistent().extend_ttl(&key, 100_000, 518_400);
        env.storage().instance().extend_ttl(100_000, 518_400);
    }

    fn award_badges(p: &mut Player) {
        if p.best_streak >= 3 {
            p.badges |= BADGE_STREAK_3;
        }
        if p.best_streak >= 7 {
            p.badges |= BADGE_STREAK_7;
        }
        if p.best_streak >= 14 {
            p.badges |= BADGE_STREAK_14;
        }
        if p.best_streak >= 30 {
            p.badges |= BADGE_STREAK_30;
        }
        if p.points >= 250 {
            p.badges |= BADGE_POINTS_250;
        }
        if p.points >= 500 {
            p.badges |= BADGE_POINTS_500;
        }
        if p.missions == ALL_MISSIONS {
            p.badges |= BADGE_ALL_MISSIONS;
        }
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::testutils::{Address as _, Ledger};

    fn setup() -> (Env, OrbitStreakClient<'static>, Address) {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().set_timestamp(1_700_000_000);
        let admin = Address::generate(&env);
        let id = env.register(OrbitStreak, (admin.clone(),));
        let client = OrbitStreakClient::new(&env, &id);
        (env, client, admin)
    }

    fn advance_days(env: &Env, days: u64) {
        let now = env.ledger().timestamp();
        env.ledger().set_timestamp(now + days * SECONDS_PER_DAY);
    }

    #[test]
    fn first_checkin_registers_and_scores() {
        let (env, client, _) = setup();
        let player = Address::generate(&env);
        let p = client.check_in(&player);
        assert_eq!(p.streak, 1);
        assert_eq!(p.best_streak, 1);
        assert_eq!(p.checkins, 1);
        assert_eq!(p.points, 12);
        assert_eq!(p.badges & BADGE_FIRST_ORBIT, BADGE_FIRST_ORBIT);
        assert_eq!(client.player_count(), 1);
        assert_eq!(client.get_player(&player), p);
    }

    #[test]
    fn same_day_checkin_rejected() {
        let (env, client, _) = setup();
        let player = Address::generate(&env);
        client.check_in(&player);
        let err = client.try_check_in(&player);
        assert_eq!(err, Err(Ok(Error::AlreadyCheckedInToday)));
    }

    #[test]
    fn streak_grows_then_resets_after_gap() {
        let (env, client, _) = setup();
        let player = Address::generate(&env);
        client.check_in(&player);
        advance_days(&env, 1);
        let p = client.check_in(&player);
        assert_eq!(p.streak, 2);
        advance_days(&env, 1);
        let p = client.check_in(&player);
        assert_eq!(p.streak, 3);
        assert_eq!(p.badges & BADGE_STREAK_3, BADGE_STREAK_3);
        assert_eq!(p.points, 12 + 14 + 16);
        advance_days(&env, 3);
        let p = client.check_in(&player);
        assert_eq!(p.streak, 1);
        assert_eq!(p.best_streak, 3);
    }

    #[test]
    fn missions_score_once_and_store_proof() {
        let (env, client, _) = setup();
        let player = Address::generate(&env);
        let proof = String::from_str(&env, "abc123txhash");
        let p = client.complete_mission(&player, &1, &proof);
        assert_eq!(p.points, 25);
        assert_eq!(p.missions, 0b000001);
        assert_eq!(client.get_proof(&player, &1), Some(proof.clone()));
        let err = client.try_complete_mission(&player, &1, &proof);
        assert_eq!(err, Err(Ok(Error::MissionAlreadyCompleted)));
    }

    #[test]
    fn invalid_mission_and_empty_proof_rejected() {
        let (env, client, _) = setup();
        let player = Address::generate(&env);
        let proof = String::from_str(&env, "x");
        assert_eq!(
            client.try_complete_mission(&player, &0, &proof),
            Err(Ok(Error::InvalidMission))
        );
        assert_eq!(
            client.try_complete_mission(&player, &7, &proof),
            Err(Ok(Error::InvalidMission))
        );
        let empty = String::from_str(&env, "");
        assert_eq!(
            client.try_complete_mission(&player, &2, &empty),
            Err(Ok(Error::EmptyProof))
        );
    }

    #[test]
    fn all_missions_award_badges() {
        let (env, client, _) = setup();
        let player = Address::generate(&env);
        let proof = String::from_str(&env, "proof");
        let mut p = client.complete_mission(&player, &1, &proof);
        for id in 2..=6u32 {
            p = client.complete_mission(&player, &id, &proof);
        }
        assert_eq!(p.points, 325);
        assert_eq!(p.missions, ALL_MISSIONS);
        assert_eq!(p.badges & BADGE_ALL_MISSIONS, BADGE_ALL_MISSIONS);
        assert_eq!(p.badges & BADGE_POINTS_250, BADGE_POINTS_250);
    }

    #[test]
    fn players_pagination() {
        let (env, client, _) = setup();
        for _ in 0..3 {
            let player = Address::generate(&env);
            client.check_in(&player);
        }
        assert_eq!(client.player_count(), 3);
        assert_eq!(client.get_players(&0, &2).len(), 2);
        assert_eq!(client.get_players(&2, &2).len(), 1);
        assert_eq!(client.get_players(&3, &2).len(), 0);
    }

    #[test]
    fn unknown_player_is_zeroed() {
        let (env, client, _) = setup();
        let player = Address::generate(&env);
        let p = client.get_player(&player);
        assert_eq!(p.points, 0);
        assert_eq!(p.joined, 0);
    }

    #[test]
    fn pause_blocks_play() {
        let (env, client, _) = setup();
        let player = Address::generate(&env);
        client.set_paused(&true);
        assert!(client.is_paused());
        assert_eq!(
            client.try_check_in(&player),
            Err(Ok(Error::Paused))
        );
        client.set_paused(&false);
        client.check_in(&player);
    }
}
