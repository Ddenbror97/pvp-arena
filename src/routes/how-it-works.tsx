import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowRight,
  Coins,
  CircleDot,
  Dices,
  Swords,
  UserRound,
  Wallet,
  ListChecks,
  Server,
  Lock,
  Repeat,
  ScrollText,
  ShieldCheck,
  MonitorX,
  Spade,
  Target,
} from "lucide-react";
import {
  SeoPage,
  SeoHero,
  SeoSection,
  SeoCard,
  SeoGrid,
  SeoFlow,
  SeoCallout,
  SeoLink,
  SeoFaq,
  SeoCta,
} from "@/components/seo/SeoPage";
import { seoHead, type Faq } from "@/components/seo/seo-head";
import { LINE_MULT, PAYLINES, REELS, SYMBOLS, type Rarity } from "@/lib/slott/paytable";

const FAQS: Faq[] = [
  {
    q: "How does a PVP casino work?",
    a: "Player-vs-player games use player-funded pots. On PVPspinArena this includes Jackpot, Coinflip, P2P Slott, poker, 8-ball and PvPStrike cash matches. Roulette uses fixed multipliers instead. Draws use committed seeds, poker mixes player secrets into the shuffle, pool follows the shots and rules, and PvPStrike uses an authoritative match server.",
  },
  {
    q: "How does PVPspinArena Coinflip work?",
    a: "One player creates a game, chooses heads or tails and sets a wager. A second player joins by matching that exact wager and takes the other side. The result is decided from one bit of an HMAC-SHA256 output over the game's committed seed, so each side has exactly a 50% chance. The winner receives both wagers minus a 5% fee, and the seed is revealed after settlement.",
  },
  {
    q: "How does the Jackpot game work?",
    a: "Players add money to a shared pot while the round timer runs. Every cent is one ticket, so your chance of winning equals your share of the pot. When the timer ends, entries lock, a short countdown plays and the wheel spins. The winning ticket is computed from the round's committed seed using rejection sampling, and its owner receives the pot minus a 5% fee.",
  },
  {
    q: "How does PVPspinArena Roulette work?",
    a: "Roulette runs continuously in shared rounds. During the betting phase you place bets on Purple, Silver or Green. Betting then locks and the wheel spins. The wheel has 33 slots: 16 Purple and 16 Silver pay 2x, and 1 Green pays 14x. When the round settles, a 5% fee is taken from each winning payout.",
  },
  {
    q: "How does poker work on PVPspinArena?",
    a: "Poker is six-max No-Limit Texas Hold'em against other players, with blinds from $0.02/$0.05 to $5/$10. You take a seat with a buy-in of 40 to 125 big blinds, depending on the stakes, and each player has 20 seconds to act. The fee is 5% of each pot, and only when a flop is dealt: a hand that ends before the flop pays nothing. Every player dealt in adds a secret to the shuffle, and each finished hand can be verified from the table's Hands tab.",
  },
  {
    q: "What does provably fair mean?",
    a: "Provably fair means you can check a result yourself instead of trusting the operator. Before a round, the server publishes the SHA-256 hash of a secret seed. After the round, it reveals the seed. For a draw, you hash the seed and recompute the published formula. For 8-ball, that seed only racks the balls. You then replay every shot, timeout and forfeit. If the replay names the paid winner, the result was not swapped.",
  },
  {
    q: "How does PvPStrike FPS work?",
    a: "PvPStrike is a desktop browser shooter with several modes. Free-to-play FPS modes include real players and bots, depending on the mode. Players can choose cash 1v1 duels. Cash 5v5 and Browser Royale are coming soon. Cash matches are human-only: best of thirteen is first to seven wins. Anti-Terrorist and Terrorist sides switch after round six in 1v1. Free bot Practice is first to seven, with a side switch after round six. Halftime lasts five seconds. A cash winner receives the combined pot after a 5% fee; Practice has no stake or payout.",
  },
  {
    q: "How are game outcomes determined?",
    a: "Jackpot, Coinflip, Roulette and P2P Slott use the committed seed for their random outcomes. Poker follows the shuffled cards and players' decisions. Pool follows its shots, timeouts and forfeits. PvPStrike validates movement, ammunition, hits and damage on the match server and settles the series winner. Neither pool nor FPS selects a winner from a random seed.",
  },
  {
    q: "Can I verify a completed game?",
    a: "The Fairness page verifies Jackpot, Coinflip, Roulette and P2P Slott seeds and replays 8-ball shots. Poker hands are checked from the table's Hands tab. PvPStrike has server-validated match results, not a seed-based replay verifier. Review its recorded score and settlement separately; they do not prove that every input was unaided.",
  },
  {
    q: "Can you play slots against other players?",
    a: "Yes. P2P Slott is a 1 vs 1 slot duel. You and one other player put in the same stake, then take turns on a 5 by 4 grid, six spins each. The higher score wins the pot. A bomb on either side ends the match and the house keeps both stakes.",
  },
  {
    q: "Is the slot duel fair?",
    a: "The result is fixed before the first spin. At creation the server publishes the SHA-256 hash of a secret seed. Every cell of every spin is computed from that seed with HMAC-SHA256. When the match ends the seed is revealed, and the Fairness page recomputes every spin in your browser.",
  },
  {
    q: "What is the house fee?",
    a: "Jackpot and Coinflip take 5% of the settled pot; Roulette takes 5% of each winning payout. P2P Slott takes 10% of the players' pot on a win; a draw refunds stakes, while a bomb ends the match with both stakes kept by the house. Poker takes 5% only when a flop is dealt. Pool and PvPStrike take 5% of a winning cash-match pot. FPS Practice, Bomb Defusal training and Browser Royale have no cash entry or cash prize. Refund and waiting-room rules differ by game; check Terms before entering.",
  },
];

const TITLE = "How PVPspinArena Works | FPS, Wallet and Game Rules";
const DESC =
  "Learn how Browser Royale, PvPStrike duels, pool, poker and casino games work: free modes, cash entries, fees, settlement and verification.";

export const Route = createFileRoute("/how-it-works")({
  head: () =>
    seoHead({
      path: "/how-it-works",
      title: TITLE,
      description: DESC,
      crumb: "How it works",
      faqs: FAQS,
    }),
  component: HowItWorksPage,
});

const JOURNEY = [
  ["Access your account", "Sign in with a 6-digit email code."],
  ["Cash games only", "Fund your wallet for cash entries. Free modes need no deposit."],
  ["Choose a game", "PvPStrike, Browser Royale, pool, poker or a casino game."],
  ["Review the rules", "Wager, chance, multipliers and any fee."],
  ["Create or join", "Enter a pot, match a flip, bet or take a seat."],
  ["Game resolves", "Follow the round result, match score or survival placement."],
  ["Review", "Check the game's verification or recorded match result."],
];

function HowItWorksPage() {
  return (
    <SeoPage>
      <SeoHero
        crumb="How it works"
        eyebrow="How it works"
        title="How PVPspinArena Works"
        primary={{ to: "/", label: "Explore games" }}
        secondary={{ to: "/about", label: "About PVPspinArena" }}
      >
        <p>
          Choose free-to-play FPS modes against real players and bots, or play a 1v1 duel for real
          cash. Free play needs no deposit or cash stake. Cash 5v5 and Browser Royale are coming
          soon. You can also play pool, poker, Jackpot, Coinflip, Roulette or P2P Slott. Cash games
          share a US-dollar balance funded with digital assets.
        </p>
        <p>
          Review the rules and fee before entering. Random games use seed verification; pool follows
          the shots and rules; PvPStrike uses server-validated gameplay. This page explains the
          journey from sign-in to settlement and the checks available for each game.
        </p>
      </SeoHero>

      <nav
        aria-label="On this page"
        className="flex flex-wrap gap-x-5 gap-y-3 text-sm text-primary"
      >
        <a href="#account">Account</a>
        <a href="#wallet">Wallet</a>
        <a href="#fps-duels">1v1 duels</a>
        <a href="#bomb-defusal">5v5 Bomb Defusal</a>
        <a href="#browser-royale">Browser Royale</a>
        <a href="#games">All game rules</a>
        <a href="#verify">Verification</a>
      </nav>
      <section aria-labelledby="journey-h">
        <h2 id="journey-h" className="sr-only">
          The player journey
        </h2>
        <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-7">
          {JOURNEY.map(([t, d], i) => (
            <li key={t} className="rounded-2xl border border-border bg-card p-4">
              <span className="tabular font-mono text-xs text-primary">
                {String(i + 1).padStart(2, "0")}
              </span>
              <h3 className="mt-1 font-display text-sm">{t}</h3>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{d}</p>
            </li>
          ))}
        </ol>
        <p className="mt-4 max-w-3xl text-sm text-muted-foreground">
          The steps are the same for every game, but the mechanics in step five differ: Jackpot,
          Coinflip, P2P Slott, poker, 8-ball and PvPStrike cash matches use player-funded pots,
          while Roulette pays fixed multipliers. FPS Practice needs no deposit and pays no prize.
        </p>
      </section>

      <Step n="01" id="account" title="Your account" icon={<UserRound className="h-5 w-5" />}>
        <p>
          You sign in with your email address. We send a 6-digit code — there are no passwords to
          remember and no magic links. After your first sign-in you choose a display name and
          avatar, which other players see in rounds and in chat.
        </p>
        <p>
          Your profile shows your game history and lets you link a personal wallet. Linking is done
          by signing a message in MetaMask or Coinbase Wallet, which proves you control the address
          without sharing any private key. You can also set limits or self-exclude from the
          Responsible gambling page at any time.
        </p>
      </Step>

      <Step n="02" id="wallet" title="Your wallet" icon={<Wallet className="h-5 w-5" />} flip>
        <p>
          Your balance is held in US dollars and tracked in whole cents. There are two figures:{" "}
          <strong>available</strong>, which you can wager or withdraw, and <strong>locked</strong>,
          which is held while a withdrawal is being processed.
        </p>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <strong>Bitcoin:</strong> on the wallet page, choose Bitcoin, enter a dollar amount and
            select Get Bitcoin address. Send the exact on-chain amount shown on the invoice. It is
            credited in US dollars after the confirmations shown there. Cash out to a Bitcoin
            address that starts with bc1. Lightning payments are not accepted.
          </li>
          <li>
            <strong>USDC and ETH:</strong> on the wallet page, connect MetaMask or Coinbase Wallet
            and sign a message to link it. Then send from that wallet on Base. After the required
            network confirmations and a check by two independent network providers, the deposit is
            added to your balance automatically. Cash outs in those assets go back to that linked
            wallet on Base.
          </li>
          <li>
            <strong>Withdrawals:</strong> request a payout in Bitcoin, USDC, or ETH. The minimum is
            $20. You can cash out after you have wagered at least half of what you deposited. The
            amount is held and only marked finished once the payment is confirmed. There is no daily
            limit; once your withdrawals pass $250 in a day, the payout is reviewed before it is
            sent.
          </li>
          <li>
            <strong>History:</strong> every deposit, wager, win and withdrawal is recorded as a
            balanced ledger entry, so your balance always matches its history.
          </li>
        </ul>
      </Step>

      <SeoSection
        id="choose"
        eyebrow="Step 03"
        title="Choose a game"
        intro={
          <p>Cash games share one USD balance. Their gameplay and verification methods differ.</p>
        }
      >
        <SeoGrid cols={3}>
          <GameTile
            icon={<Dices className="h-5 w-5" />}
            name="Jackpot"
            to="/jackpot"
            tag="PVP · shared pot"
          >
            Everyone adds to one pot. One cent is one ticket. One winner takes the pot.
          </GameTile>
          <GameTile
            icon={<Coins className="h-5 w-5" />}
            name="Coinflip"
            to="/coinflip"
            tag="PVP · 1v1"
          >
            Two players, matched wagers, one random bit. Exactly 50/50.
          </GameTile>
          <GameTile
            icon={<CircleDot className="h-5 w-5" />}
            name="Roulette"
            to="/roulette"
            tag="Shared round · fixed payouts"
          >
            Bet on Purple or Silver for 2x, or Green for 14x.
          </GameTile>
          <GameTile
            icon={<Swords className="h-5 w-5" />}
            name="P2P Slott"
            to="/slott"
            tag="PVP · 1v1 slot duel"
          >
            Same stake, six spins each. The higher score takes the pot.
          </GameTile>
          <GameTile
            icon={<Spade className="h-5 w-5" />}
            name="Poker"
            to="/poker"
            tag="PVP · six-max Hold'em"
          >
            No-Limit Texas Hold'em cash tables. Fee only when a flop is dealt.
          </GameTile>
          <GameTile
            icon={<Target className="h-5 w-5" />}
            name="8-ball pool"
            to="/8-ball-pool"
            tag="1v1 · shot-based rules"
          >
            Clear your group before legally pocketing the 8. Free bot Practice needs no stake.
          </GameTile>
          <GameTile
            icon={<Swords className="h-5 w-5" />}
            name="PvPStrike FPS"
            to="/"
            tag="1v1 duels · 5v5 Bomb Defusal"
          >
            Choose a cash 1v1 duel or free-to-play modes against real players and bots. Desktop
            mouse and keyboard are required. Cash 5v5 is coming soon.
          </GameTile>
          <GameTile
            icon={<Target className="h-5 w-5" />}
            name="Browser Royale"
            to="/guides/browser-battle-royale"
            tag="3D battle royale · Project Island"
          >
            Parachute in, find equipment and survive the closing zone. Free desktop play is
            available now, with bots filling empty seats up to 100 participants. Cash play is coming
            soon.
          </GameTile>
        </SeoGrid>
      </SeoSection>

      <Step n="04" id="review" title="Review your game" icon={<ListChecks className="h-5 w-5" />}>
        <p>Before you commit money, everything that affects the outcome is on screen:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <strong>Wager:</strong> the exact amount taken from your available balance.
          </li>
          <li>
            <strong>Rules:</strong> minimum and maximum wagers for that game.
          </li>
          <li>
            <strong>Current state:</strong> who has joined, the pot size and time remaining.
          </li>
          <li>
            <strong>Possible outcomes:</strong> your share of the Jackpot pot, the 50/50 Coinflip,
            Roulette multipliers, the P2P Slott score race, or the blinds and buy-in range at a
            poker table, the pool shot rules, or the FPS series format.
          </li>
          <li>
            <strong>Fees:</strong> the pot fee is taken when the round settles and shown on the
            result. Wagers already placed cannot be changed.
          </li>
        </ul>
        <p>
          Random games publish a seed commitment for later verification. Pool commits its rack;
          PvPStrike uses server-validated gameplay instead of a seeded winner.
        </p>
      </Step>

      <Step n="05" id="play" title="Play" icon={<Repeat className="h-5 w-5" />} flip>
        <p>
          <strong>Player vs player games.</strong> In Jackpot, Coinflip and P2P Slott your money
          goes into a pot with other players. There is no fixed payout table — you win what the
          other players staked, plus any promotional bonus added to a Slott pot. Your chance depends
          on your share of the pot (Jackpot), is exactly half (Coinflip), or follows the higher
          score after both players have spun (P2P Slott).
        </p>
        <p>
          <strong>Poker.</strong> At a poker table your chips stay yours between hands. Each hand
          you bet, call, raise or fold against the other seated players, and the best hand at
          showdown, or the last player left, wins the pot. Skill and decisions matter here, not only
          the deal.
        </p>
        <p>
          <strong>Pool and FPS.</strong> Pool follows alternating shots and foul rules. PvPStrike
          uses server-validated movement and shooting. In 1v1, rounds are won by elimination or
          higher health at timeout. Cash games require matching entries. Free FPS Practice uses a
          bot and does not change your wallet balance. Browser Royale uses a survival format instead
          of duel rounds, and has no cash entry or cash prize.
        </p>
        <p>
          <strong>Shared-round game.</strong> Roulette is not PVP in the same sense. Many players
          bet in the same round, but each bet is paid independently at a fixed multiplier. Other
          players' bets do not change your payout.
        </p>
        <p>
          Live clients follow the server's game state. Network and device performance can affect
          when an update reaches your screen; local animation does not settle money.
        </p>
      </Step>

      <SeoSection
        id="resolution"
        eyebrow="Step 06"
        title="Game resolution"
        intro={
          <p>Each game has its own result rules, followed by server-side settlement and history.</p>
        }
      >
        <SeoFlow
          steps={[
            {
              label: "Game state",
              text: "Entries lock. No more wagers are accepted for the round.",
            },
            {
              label: "Server logic",
              text: "The server applies the game's draw formula, card rules or validated gameplay.",
            },
            {
              label: "Outcome",
              text: "The draw, hand or match result is recorded.",
            },
            {
              label: "Settlement",
              text: "Balances move in one atomic, balanced ledger transaction.",
            },
            { label: "History", text: "Review the result and the game's available verification." },
          ]}
        />
      </SeoSection>

      <Step n="07" id="verify" title="Verify" icon={<ShieldCheck className="h-5 w-5" />}>
        <p>
          For random-draw games, take the revealed seed, hash it with SHA-256 and compare it to the
          hash that was published before the round. If they match, the seed was fixed in advance.
          Then run the published HMAC-SHA256 formula to recompute the winner, side or slot.
        </p>
        <p>
          The Fairness page includes the draw protocols and an 8-ball shot-replay verifier. Poker
          verification is in the table's Hands tab. PvPStrike has recorded server-validated results,
          not a seed-based winner calculator.
        </p>
        <div className="pt-2">
          <SeoLink to="/fairness">Learn about game fairness</SeoLink>
        </div>
      </Step>

      <SeoSection id="games" eyebrow="Game mechanics" title="How the games work">
        <SeoGrid cols={2}>
          <SeoCard icon={<Dices className="h-5 w-5" />} title="Jackpot">
            <ol className="list-decimal space-y-1 pl-5">
              <li>Players add to the pot while the timer runs; 1 cent = 1 ticket.</li>
              <li>The timer ends and entries lock.</li>
              <li>A 3-2-1 countdown plays, then the wheel spins.</li>
              <li>The winning ticket is computed from the committed seed.</li>
              <li>Its owner receives the pot minus a 5% fee; the seed is revealed.</li>
            </ol>
            <SeoLink to="/jackpot">Explore Jackpot</SeoLink>
          </SeoCard>
          <SeoCard icon={<Coins className="h-5 w-5" />} title="Coinflip" accent="gold">
            <ol className="list-decimal space-y-1 pl-5">
              <li>
                <strong>Create:</strong> set a wager and pick heads or tails.
              </li>
              <li>
                <strong>Join:</strong> another player matches the wager.
              </li>
              <li>
                <strong>Sides:</strong> the joiner takes the opposite side.
              </li>
              <li>
                <strong>Outcome:</strong> one bit of HMAC-SHA256 decides.
              </li>
              <li>
                <strong>Settlement:</strong> the winner receives both wagers minus a 5% fee.
              </li>
            </ol>
            <SeoLink to="/coinflip">Explore Coinflip</SeoLink>
          </SeoCard>
          <SeoCard icon={<CircleDot className="h-5 w-5" />} title="Roulette" accent="rival">
            <ol className="list-decimal space-y-1 pl-5">
              <li>
                <strong>Betting:</strong> choose Purple, Silver or Green.
              </li>
              <li>
                <strong>Locked:</strong> betting closes for the round.
              </li>
              <li>
                <strong>Spin:</strong> the wheel spins for a few seconds.
              </li>
              <li>
                <strong>Outcome:</strong> one of 33 slots — 16 Purple, 16 Silver, 1 Green.
              </li>
              <li>
                <strong>Payout:</strong> 2x for Purple or Silver, 14x for Green, then a 5% fee on
                that payout.
              </li>
            </ol>
            <SeoLink to="/roulette">Explore Roulette</SeoLink>
          </SeoCard>
          <SeoCard icon={<Swords className="h-5 w-5" />} title="P2P Slott">
            <ol className="list-decimal space-y-1 pl-5">
              <li>
                <strong>Create:</strong> pick a stake and open the match.
              </li>
              <li>
                <strong>Join:</strong> one challenger matches that exact stake.
              </li>
              <li>
                <strong>Spins:</strong> 12 turns, 6 each, alternating. A turn lasts 3.5 seconds,
                then the server spins.
              </li>
              <li>
                <strong>Score:</strong> symbol points plus payline multipliers. The higher total
                wins the pot. A bomb on either side ends the match and the house keeps both stakes.
              </li>
              <li>
                <strong>Tie:</strong> sudden death. A lasting tie refunds both stakes.
              </li>
            </ol>
            <SeoLink to="/how-it-works#slott">Scoring, bonuses and rules</SeoLink>
          </SeoCard>
          <SeoCard icon={<Spade className="h-5 w-5" />} title="Poker" accent="gold">
            <ol className="list-decimal space-y-1 pl-5">
              <li>
                <strong>Sit:</strong> buy in for 40 to 125 big blinds at a six-max table.
              </li>
              <li>
                <strong>Shuffle:</strong> every dealt player reveals a secret within 5 seconds; it
                is mixed with the server's committed seed.
              </li>
              <li>
                <strong>Bet:</strong> 20 seconds per decision. Fold, check, call, bet or raise.
              </li>
              <li>
                <strong>Showdown:</strong> the best five-card hand wins; side pots and split pots
                are handled automatically.
              </li>
              <li>
                <strong>Fee:</strong> 5% of each pot, only if a flop was dealt.
              </li>
            </ol>
            <SeoLink to="/how-it-works#poker">Tables, fees and fairness</SeoLink>
          </SeoCard>
          <SeoCard icon={<Target className="h-5 w-5" />} title="8-ball">
            <ol className="list-decimal space-y-1 pl-5">
              <li>
                <strong>Practice:</strong> play a dedicated bot for free, with no deposit, stake,
                fee or payout. The real-match layout, chat, shot rules, physics and presence-aware
                30-second clock apply.
              </li>
              <li>
                <strong>Stake:</strong> both players put in the same amount, from $1 to $50. Join an
                open table to play that opponent, or play to take the oldest open table at the stake
                you picked.
              </li>
              <li>
                <strong>Rack:</strong> a committed seed shuffles the balls. It does not pick a
                winner.
              </li>
              <li>
                <strong>Shots:</strong> 30 seconds each. Drag to aim, drag back for power, and
                release to shoot. On a phone, drag with your finger. The server runs the published
                rules.
              </li>
              <li>
                <strong>Win:</strong> a legal 8-ball. An early 8, the wrong pocket, or a scratch on
                the 8 loses.
              </li>
              <li>
                <strong>Fee:</strong> 5% of the pot when someone wins. An empty table refunds the
                stake after 24 hours. The creator can cancel before anyone joins for a full refund;
                a live table has no cash-out.
              </li>
              <li>
                Pool stakes use withdrawable cash. Promo and partner credit cannot fund a pool
                entry.
              </li>
            </ol>
            <SeoLink to="/8-ball-pool">Open the 8-ball lobby</SeoLink>
            <SeoLink to="/pool/practice">Practise pool against a bot</SeoLink>
          </SeoCard>
          <div id="fps-duels" className="scroll-mt-24">
            <SeoCard icon={<Swords className="h-5 w-5" />} title="PvPStrike 1v1 duels">
              <ol className="list-decimal space-y-1 pl-5">
                <li>
                  <strong>Practice:</strong> free bot match, first to seven round wins.
                </li>
                <li>
                  <strong>Cash:</strong> two humans match entries; best of thirteen.
                </li>
                <li>
                  <strong>Play:</strong> desktop mouse and keyboard, across the aim-map rotation.
                  Anti-Terrorists carry an M4A1-S; Terrorists carry an AK-47.
                </li>
                <li>
                  <strong>Rounds:</strong> eliminate the opponent or have more health when the
                  60-second clock ends. Three drawn rounds cancel the match.
                </li>
                <li>
                  <strong>Halftime:</strong> a five-second break, then sides and spawn positions
                  switch. Both modes swap after round six. Scores stay with each player.
                </li>
                <li>
                  <strong>Settlement:</strong> cash winner receives the pot after a 5% fee. Practice
                  has no stake, fee or payout.
                </li>
                <li>
                  <strong>Waiting:</strong> browse the site while waiting for a human and use the
                  Join now alert when matched. Offline waiting rooms are cancelled and refunded.
                </li>
              </ol>
              <SeoLink to="/">Open PvPStrike and Practice</SeoLink>
              <SeoLink to="/fps-1v1">1v1 rules, fees and public results</SeoLink>
            </SeoCard>
          </div>
          <div id="bomb-defusal" className="scroll-mt-24">
            <SeoCard icon={<Target className="h-5 w-5" />} title="5v5 Bomb Defusal">
              <p>
                Plant or defuse a bomb in five-player teams. Bots fill empty places, so you can
                practise without waiting for ten people. Win seven rounds to take the match; sides
                switch after round six.
              </p>
              <p>
                Practice has no entry fee or cash prize. It is our independent browser game, with
                its own maps and rules, rather than a CS2 server.
              </p>
              <SeoLink to="/fps-bomb">Practice 5v5 Bomb Defusal</SeoLink>
              <SeoLink to="/">Compare PvPStrike modes</SeoLink>
            </SeoCard>
          </div>
          <div id="browser-royale" className="scroll-mt-24">
            <SeoCard
              icon={<Target className="h-5 w-5" />}
              title="Browser Royale · 3D battle royale"
            >
              <ol className="list-decimal space-y-1 pl-5">
                <li>
                  Sign in and choose Browser Royale from the PvPStrike lobby. No deposit is needed.
                </li>
                <li>
                  Enter warm-up, then choose where to leave the plane and steer your parachute.
                </li>
                <li>
                  Find weapons, ammunition and protection in buildings. Move with the shrinking safe
                  zone.
                </li>
                <li>
                  Survive against a mix of players and bots filling up to 100 seats. This is not a
                  100-human guarantee.
                </li>
                <li>
                  Cash Battle Royale is coming soon. There is currently no cash BR entry or cash
                  prize, and no launch date, price or prize schedule has been announced.
                  Best-of-thirteen rounds and the 1v1 pot fee do not apply.
                </li>
              </ol>
              <SeoLink to="/fps-br">Open Browser Royale</SeoLink>
              <SeoLink to="/guides/browser-battle-royale">
                Browser battle royale: controls and access
              </SeoLink>
              <SeoLink to="/guides/battle-royale-for-money-hub">How cash BR formats differ</SeoLink>
            </SeoCard>
          </div>
        </SeoGrid>
      </SeoSection>

      <SeoSection
        id="slott"
        eyebrow="P2P Slott"
        title="A 1 vs 1 slot duel"
        intro={
          <p>
            Both of you stake the same amount. You take turns spinning the same 5×4 grid, and the
            higher score takes the pot. A bomb on either side ends the match and the house keeps
            both stakes.
          </p>
        }
      >
        <SeoGrid cols={4}>
          {[
            ["01", "Pick a bet", "Choose a stake and create the match."],
            ["02", "Challenger joins", "They put in the exact same stake. The pot is both stakes."],
            [
              "03",
              "Take turns",
              "12 spins, 6 each. Each turn is 3.5 seconds; if you don't press spin, the server does.",
            ],
            [
              "04",
              "Top score wins",
              "The higher total takes the pot. A bomb ends the match and the house keeps both stakes. A tie goes to sudden death, and a lasting tie refunds both stakes.",
            ],
          ].map(([n, t, d]) => (
            <div key={n} className="rounded-2xl border border-border bg-card p-5">
              <span className="tabular font-mono text-xs text-primary">{n}</span>
              <h3 className="mt-1 font-display text-base">{t}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{d}</p>
            </div>
          ))}
        </SeoGrid>
        <div className="mt-8 grid gap-4 lg:grid-cols-2">
          <SeoCard title="Scoring">
            <p>
              Every symbol on the grid adds its points. {PAYLINES.length} paylines run across the{" "}
              {REELS} reels. A matching run from the left multiplies that symbol: 3 in a row ×
              {LINE_MULT[3]}, 4 ×{LINE_MULT[4]}, 5 ×{LINE_MULT[5]}. WILD counts as any symbol.
            </p>
            <ul className="list-disc space-y-1 pl-5">
              {POINT_ROWS.map(([label, pts]) => (
                <li key={label}>
                  <strong>{label}:</strong> {pts} point{pts === 1 ? "" : "s"}
                </li>
              ))}
            </ul>
          </SeoCard>
          <SeoCard title="WILD pot bonuses" accent="gold">
            <p>
              Three or more WILDs on one spin make PVPspinArena add promotional money to the shared
              pot. It is not taken from either player, and whoever wins the match receives it in
              full.
            </p>
            <ul className="list-disc space-y-1 pl-5">
              <li>
                <strong>3 WILDs:</strong> 20% of the stake
              </li>
              <li>
                <strong>4 WILDs:</strong> 50% of the stake
              </li>
              <li>
                <strong>5 WILDs:</strong> 100% of the stake
              </li>
              <li>
                <strong>6 or more:</strong> 300% of the stake
              </li>
            </ul>
            <p>
              A per-match cap and a daily promo budget can reduce the award. The P2P Slott page
              shows the dollar amount for the stake you have selected.
            </p>
          </SeoCard>
        </div>
        <div className="mt-4">
          <SeoCallout title="Fee, draws and verification">
            <ul className="list-disc space-y-1 pl-5">
              <li>
                A 10% fee is taken from the players' pot when the match ends, and it is shown on the
                result. Bonuses are paid in full.
              </li>
              <li>A draw refunds both stakes. Bonus money returns to the promo budget.</li>
              <li>
                A bomb on either side ends the match immediately. The house keeps both stakes, and
                any promo bonus returns to the budget.
              </li>
              <li>
                The seed is committed when the match is created and revealed when it ends. Every
                cell can be recomputed on the Fairness page.
              </li>
            </ul>
            <div className="flex flex-wrap gap-x-6 gap-y-2 pt-2">
              <SeoLink to="/slott">Play P2P Slott</SeoLink>
              <SeoLink to="/fairness">Verify a match</SeoLink>
            </div>
          </SeoCallout>
        </div>
      </SeoSection>

      <SeoSection
        id="poker"
        eyebrow="Poker"
        title="Six-max No-Limit Hold'em"
        intro={
          <p>
            Cash tables where you play against the other seated players, never the house. Your chips
            stay in your seat between hands and return to your balance when you leave.
          </p>
        }
      >
        <div className="grid gap-4 lg:grid-cols-2">
          <SeoCard title="Stakes">
            <ul className="list-disc space-y-1 pl-5">
              {POKER_STAKES.map(([cat, blinds, buyIn]) => (
                <li key={blinds}>
                  <strong>{cat}:</strong> {blinds} blinds, buy-in {buyIn}
                </li>
              ))}
            </ul>
          </SeoCard>
          <SeoCard title="Fee and promo credit" accent="gold">
            <ul className="list-disc space-y-1 pl-5">
              <li>5% of each pot, and only if the flop was dealt. Preflop hands are free.</li>
              <li>Uncalled chips are returned before the fee and never charged.</li>
              <li>
                Promo and partner credit can be used for a buy-in, under the same rules as every
                other game: deposited or won money is used first, and bonus you lose to another
                player stays bonus.
              </li>
            </ul>
          </SeoCard>
        </div>
        <div className="mt-4">
          <SeoCallout title="A deck every player helps shuffle">
            <ul className="list-disc space-y-1 pl-5">
              <li>
                When you sit down your browser commits to a secret chain. Each hand it reveals the
                next link within 5 seconds, and the server mixes all reveals with its own committed
                seed.
              </li>
              <li>
                If someone does not reveal in time, the hand is voided before any card or blind. No
                money moves and a new hand starts.
              </li>
              <li>
                Your hole cards are visible only to you. After the hand the seed is published and
                the Hands tab rebuilds the whole deck in your browser.
              </li>
            </ul>
            <div className="flex flex-wrap gap-x-6 gap-y-2 pt-2">
              <SeoLink to="/poker">Find a poker table</SeoLink>
              <SeoLink to="/fairness">The poker shuffle protocol</SeoLink>
            </div>
          </SeoCallout>
        </div>
      </SeoSection>

      <section
        aria-labelledby="integrity-h"
        className="rounded-3xl border border-border bg-card p-6 sm:p-10"
      >
        <p className="text-[11px] font-semibold uppercase tracking-[0.3em] text-primary">
          Integrity
        </p>
        <h2 id="integrity-h" className="mt-2 font-display text-2xl sm:text-3xl">
          Built around game integrity
        </h2>
        <p className="mt-4 max-w-3xl leading-relaxed text-muted-foreground">
          The platform validates gameplay and cash settlement on the server. Your game history and
          available verification tools let you review completed results.
        </p>
        <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {[
            [
              <Server key="a" className="h-5 w-5" />,
              "Server-authoritative logic",
              "Results, balances and payouts are decided on the server. The client only displays them.",
            ],
            [
              <Lock key="b" className="h-5 w-5" />,
              "Controlled settlement",
              "Each round settles once, in a single transaction that either fully completes or does not happen.",
            ],
            [
              <Repeat key="c" className="h-5 w-5" />,
              "Race-condition protection",
              "Balances are locked while being changed, so two actions can't spend the same money.",
            ],
            [
              <ListChecks key="d" className="h-5 w-5" />,
              "Idempotent money operations",
              "Wagers, deposits and withdrawals carry unique keys, so a retry can never apply twice.",
            ],
            [
              <ScrollText key="e" className="h-5 w-5" />,
              "Audit and history",
              "Every money movement is a balanced double-entry record that can be reconciled.",
            ],
            [
              <MonitorX key="f" className="h-5 w-5" />,
              "No client-side trust",
              "Editing the page or its requests cannot change a wager, result or balance.",
            ],
          ].map(([icon, t, d]) => (
            <div key={t as string}>
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-primary/10 text-primary">
                {icon}
              </div>
              <h3 className="mt-3 font-display text-base">{t}</h3>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{d}</p>
            </div>
          ))}
        </div>
      </section>

      <SeoSection
        id="terms"
        eyebrow="Key terms"
        title="The words you'll see on PVPspinArena"
        intro={
          <p>
            A short glossary of the terms used across the games, the wallet and the Fairness page.
          </p>
        }
      >
        <SeoGrid cols={3}>
          <SeoCard title="Server seed">
            <p>
              A random secret committed before a seeded game. It determines a draw or shuffle, or
              the opening pool rack. It does not decide the winner of a pool or FPS match.
            </p>
          </SeoCard>
          <SeoCard title="Seed hash (commitment)" accent="gold">
            <p>
              The SHA-256 hash of the server seed, published at the start of the round. It locks the
              seed in place: if the seed were changed later, its hash would no longer match.
            </p>
          </SeoCard>
          <SeoCard title="HMAC-SHA256" accent="rival">
            <p>
              A standard cryptographic function. The seed is used as the key and a fixed message
              about the game as the input. The output is unpredictable without the seed, yet anyone
              with the seed gets the same answer.
            </p>
          </SeoCard>
          <SeoCard title="Rejection sampling">
            <p>
              A way of turning a random number into a ticket without favouring low numbers. Values
              that would create a bias are discarded and the next value is used, so every ticket has
              exactly the same chance.
            </p>
          </SeoCard>
          <SeoCard title="Escrow" accent="gold">
            <p>
              While a round is running, the wagers in it sit in a game escrow account. Nobody can
              spend them until the round settles, at which point the pot moves to the winner in one
              step.
            </p>
          </SeoCard>
          <SeoCard title="Confirmations" accent="rival">
            <p>
              The number of network blocks built on top of your deposit. Waiting for several
              confirmations, and checking with two independent providers, protects against a payment
              being reversed after it is credited.
            </p>
          </SeoCard>
        </SeoGrid>
        <div className="mt-8 grid gap-4 md:grid-cols-2">
          <SeoCallout title="PVP vs house-banked, in one line">
            <p>
              In a PVP game your winnings come from the other players in the round. Jackpot,
              Coinflip, P2P Slott, Poker and 8-ball work that way. In a house-banked game such as
              Roulette, bets are paid at fixed multipliers regardless of what anyone else bets.
            </p>
          </SeoCallout>
          <SeoCallout title="What your browser does — and doesn't do">
            <p>
              Your browser shows the table, the wheel and the cards, and sends the action you chose.
              It does not name a winner, set a balance or approve a payout. The server runs the
              published rule for that game and pays the seat that rule names.
            </p>
          </SeoCallout>
        </div>
      </SeoSection>

      <SeoSection id="responsible" eyebrow="Play responsibly" title="Responsible gaming">
        <SeoCallout title="Real money is at risk" tone="gold">
          <p>
            PVPspinArena games are played with real value. Every game can lose, and past results do
            not change the odds of the next round. Before you play:
          </p>
          <ul className="list-disc space-y-1 pl-5">
            <li>Make sure you understand the rules of the game you are joining.</li>
            <li>Only use money you can afford to lose.</li>
            <li>
              Check the laws and regulations that apply where you live. You must be 18 or older.
            </li>
            <li>Use deposit limits, cool-off periods or self-exclusion if you need a break.</li>
          </ul>
          <div className="pt-2">
            <SeoLink to="/responsible-gambling">Read the responsible gaming information</SeoLink>
          </div>
        </SeoCallout>
      </SeoSection>

      <SeoFaq faqs={FAQS} />

      <p className="text-center text-sm text-muted-foreground">
        New to crypto gaming? Start with{" "}
        <Link
          to="/guides/$slug"
          params={{ slug: "what-is-a-crypto-casino" }}
          className="text-primary hover:underline"
        >
          what is a crypto casino
        </Link>
        , or browse all{" "}
        <Link to="/guides" className="text-primary hover:underline">
          guides
        </Link>
        .
      </p>
      <SeoCta
        title="Ready to play a round?"
        text="Choose free practice or a cash game, review its rules and follow your result."
        primary={{ to: "/", label: "Explore games" }}
        secondary={{ to: "/about", label: "About PVPspinArena" }}
      />
    </SeoPage>
  );
}

const POKER_STAKES = [
  ["Micro", "$0.02/$0.05 and $0.05/$0.10", "$2–$10"],
  ["Low", "$0.10/$0.25 and $0.25/$0.50", "$10–$50"],
  ["Mid", "$0.50/$1 and $1/$2", "$40–$250"],
  ["High", "$2/$5", "$200–$500"],
  ["VIP", "$5/$10", "$400–$1,000"],
] as const;

const POINT_ORDER: Rarity[] = ["wild", "legendary", "epic", "rare", "common"];
const POINT_LABEL: Record<Rarity, string> = {
  wild: "WILD",
  legendary: "Legendary",
  epic: "Epic",
  rare: "Rare",
  common: "Common",
};
const POINT_ROWS = POINT_ORDER.map((rarity) => {
  const symbol = SYMBOLS.find((s) => s.rarity === rarity);
  return [POINT_LABEL[rarity], symbol?.value ?? 0] as const;
});

function Step(props: {
  n: string;
  id: string;
  title: string;
  icon: React.ReactNode;
  flip?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section
      id={props.id}
      aria-labelledby={`${props.id}-h`}
      className={`grid scroll-mt-24 items-start gap-6 ${props.flip ? "md:grid-cols-[1fr_220px]" : "md:grid-cols-[220px_1fr]"}`}
    >
      <div className={props.flip ? "md:order-2" : undefined}>
        <div className="flex items-center gap-3 md:flex-col md:items-start">
          <span className="tabular font-mono text-4xl text-primary/40 sm:text-5xl">{props.n}</span>
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-primary/10 text-primary">
            {props.icon}
          </div>
        </div>
      </div>
      <div className="rounded-2xl border border-border bg-card p-6">
        <p className="text-[11px] font-semibold uppercase tracking-[0.3em] text-primary">
          Step {props.n}
        </p>
        <h2 id={`${props.id}-h`} className="mt-1 font-display text-xl sm:text-2xl">
          {props.title}
        </h2>
        <div className="mt-4 space-y-3 leading-relaxed text-muted-foreground [&_strong]:text-foreground">
          {props.children}
        </div>
      </div>
    </section>
  );
}

function GameTile(props: {
  icon: React.ReactNode;
  name: string;
  to: string;
  tag: string;
  children: React.ReactNode;
}) {
  return (
    <Link
      to={props.to}
      className="group flex flex-col rounded-2xl border border-border bg-card p-6 transition-colors hover:border-primary/50"
    >
      <div className="grid h-11 w-11 place-items-center rounded-xl bg-primary/10 text-primary">
        {props.icon}
      </div>
      <p className="mt-4 text-[10px] uppercase tracking-[0.25em] text-muted-foreground">
        {props.tag}
      </p>
      <h3 className="mt-1 font-display text-lg">{props.name}</h3>
      <p className="mt-2 flex-1 text-sm leading-relaxed text-muted-foreground">{props.children}</p>
      <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-primary">
        Explore {props.name}{" "}
        <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
      </span>
    </Link>
  );
}
