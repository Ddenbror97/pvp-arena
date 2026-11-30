import type { Guide } from "./types";

export const guide: Guide = {
  slug: "omaha-poker-rules",
  cluster: "Poker",
  keyword: "omaha poker rules",
  secondary: ["pot limit omaha", "must use two hole cards", "Omaha Hi-Lo", "PLO versus Hold'em"],
  title: "Omaha Poker Rules: How to Play PLO Step by Step",
  description:
    "Omaha poker rules made simple: dealing four hole cards, the must-use-two rule, pot limit betting, Omaha Hi-Lo and key differences from Hold'em.",
  h1: "Omaha poker rules: four cards, two of them, pot limit",
  answer:
    "Omaha poker rules give each player four hole cards, then deal five community cards in the same flop, turn, and river pattern as Texas Hold’em. At showdown you must use exactly two of your hole cards and exactly three community cards. You cannot play the board, and you cannot use three cards from your hand. The common betting form is pot limit, called PLO, where the maximum bet is the size of the pot. Omaha Hi-Lo splits the pot between the best high hand and a qualifying low. Hand rankings for the high are the familiar poker rankings. The four-card starting hand is what makes the game look richer and miss more often than Hold’em.",
  facts: [
    "Each player receives four private cards in standard Omaha.",
    "You must use exactly two hole cards and three board cards.",
    "Pot-limit Omaha caps a bet at the current pot size.",
    "Aces, pairs, and suited cards matter, but all four cards must work together.",
    "Omaha Hi-Lo awards the low only to a qualifying five-card hand of 8 or better.",
    "Seeing four cards is not the same as having a made hand.",
  ],
  sections: [
    {
      id: "deal",
      title: "How a pot-limit Omaha hand is dealt",
      body: `Omaha poker rules start with the same blinds you already know if you have played Hold’em. The dealer gives each player four hole cards, one at a time, face down. There is a betting round. Then the flop brings three community cards, another betting round, a single turn card, another round, and a river card with a final round. [Texas Hold’em rules](/guides/texas-holdem-rules) are the right comparison for that street order. If the streets themselves are new, [poker for beginners](/guides/poker-for-beginners) is the shorter start. The difference is the private hand: four cards, not two.

At showdown you choose exactly two hole cards. The other two play no part in that hand, however good they look, and the board supplies the other three cards. Take a board of A-K-Q-J-9 and a hand of 10-7-2-2. A Hold'em player sees the ten and calls it Broadway, but that straight needs the ten plus four board cards, and Omaha only lets you take three. No pair of your hole cards makes a straight with three of those board cards, so your best hand is the pair of twos with A-K-Q beside it.

[Poker hand rankings](/guides/poker-hand-rankings) are the same in Omaha high as in Hold'em, so a flush still beats a straight. What changes is how often someone at the table has one: with four cards each, there are six two-card combinations in every hand, and the strong hands come up far more often. The other poker pages are collected in the [Poker guides](/guides/topics/poker).

### An example with a flush

You hold A♠ K♠ 9♦ 8♦ and the board is Q♠ J♠ 2♣ 4♥ 7♠. Playing A♠ K♠ with Q♠ J♠ 7♠ gives an ace-high flush: two cards from your hand, three from the board, which is exactly what the rule asks for. Had you held only the A♠ with three cards of other suits, you would have no flush at all, even with three spades on the board.`,
    },
    {
      id: "two-card",
      title: "The must-use-two rule",
      body: `Most showdown arguments in a home game come back to this rule: two cards from your hand and three from the board, every time. A set means a pair in your hand plus one matching card on the board. Three of a kind on the board does not hand everyone a full house.

Say the board is A-A-A-K-7 and you hold Q-J-5-4. You may use Q-J plus the three aces. That is exactly two hole cards and three community cards, so the hand is trip aces with queen-jack kickers. You may not add the king as a fourth board card. If you held 7-7-5-4 instead, the pair of sevens with the three aces makes aces full of sevens, the best five-card hand the rule allows you. Read only those five cards, not all nine you can see. Full houses and even four of a kind turn up often in Omaha, which is why a hand like top pair that wins in Hold'em is usually not good enough here.

| Idea | Hold’em | Omaha |
| --- | --- | --- |
| Hole cards | 2 | 4 |
| Cards used from hand | Any 0, 1, or 2 | Exactly 2 |
| Cards used from board | The rest, up to 5 | Exactly 3 |
| Nut flush | Best suit in hand | Best two-card suit, including the ace often in hand |
| Playing the board | Allowed | Impossible |`,
    },
    {
      id: "pot-limit",
      title: "Pot-limit betting, with the size worked out",
      body: `Pot limit means the most you may bet is the size of the pot, and the most you may raise is a pot-sized raise. A pot-sized raise is not “whatever feels like the pot.” When someone has bet, you first imagine calling. The pot then includes the original pot, their bet, and your call. You may raise by that amount. Your total chips into the pot are the call plus that raise.

The shortcut: a pot-sized raise facing a bet of B into a pot of P (P does not yet include B) is a raise to P + 3B. You put in P + 3B total if you were not the bettor.

The minimum raise and the number of raises allowed follow the house rules, but pot limit caps every one of them. You can always go all-in for less than the pot. You cannot announce "pot" and then add chips beyond it.

Because every pot-sized bet makes the next one bigger, stacks go in quickly. In a re-raised pot with 100-big-blind stacks, a pot-sized bet on the flop and another on the turn are enough to put a full stack in.

### An example with numbers

The pot is $30 and an opponent bets $20. A pot-sized raise is 30 + 3×20 = $90 in total from you: the $20 call, which would make the pot $70, plus a $70 raise. If you only want to call, you put in $20. Say the action out loud; "pot" and "call" are easy to mix up in a fast hand, and the dealer will hold you to the word.`,
    },
    {
      id: "starting-hands",
      title: "What a playable four-card hand looks like",
      body: `Four cards create six possible two-card combinations. A hand is strong when several of those pairs are strong together, not when one pretty pair is glued to rags. Double-suited aces, connected cards that can make the nut straight, and pairs that can make the top set are the families teachers start with. A hand like A-A-K-K double suited is a premium. A hand like A-2-7-9 with three suits and no connection is a trap, because the ace will make second-best flushes and second-best straights.

You want the nut, or a draw to it, more than in Hold’em. Second-nut flushes get paid off and lose. If the suited ace is not in your hand, your flush is often dominated.

| Shape | Why it can play | The trap |
| --- | --- | --- |
| Double-suited aces | Several strong pairs | Still outdrawn often |
| Connected rundown | Wrap straights | The bottom end loses |
| Ace with rags | Looks like a hand | Second-best flushes |
| One pair, three danglers | A single combination | The other cards do nothing |

Position matters at least as much as in Hold'em, explained in [poker positions](/guides/poker-positions), because hands run close in equity and the pots get big. A useful test before the flop: if only one or two of your four cards would ever help you make the best hand, fold it.`,
    },
    {
      id: "hilo",
      title: "Omaha Hi-Lo, or eight or better",
      body: `Omaha Hi-Lo plays the same four cards and the same must-use-two rule, then splits a qualifying pot in half. The high half uses normal rankings. The low half goes to the best five-card low, and the low must be 8-high or better. Aces count as low. Pairs and cards above 8 spoil a low. The same two hole cards do not have to be used for both halves. You may use one pair of hole cards for the high and a different pair for the low.

A scoop is when you win both halves. Quartering is when you split one half and lose the other, so you invested in a whole pot and collected a quarter. That is the classic Hi-Lo disappointment. Chasing a low that is not nut-low, or a high that is not nut-high, is how you get quartered by a hand that has both.

A low is only possible when the board has at least three different cards of 8 or lower. If no low qualifies, the high hand takes the whole pot, and a 9-low does not count. Most rooms read both halves from the cards you table, so show your hand rather than throwing it away because you thought only the high mattered. Omaha Hi-Lo is often dealt as a fixed-limit game rather than pot limit, so check the table before you sit.

Good starting hands are different too. A-2-3-4 with a suited ace is a classic, because it can make the best low and sometimes a straight or flush for the high. A hand that can only win the high is playing for half the pot whenever a low comes. Know which half you are drawing to before you call a big bet.`,
    },
    {
      id: "checklist",
      title: "A checklist for your first Omaha sessions",
      body: `Use this until reading the two-card rule is automatic.

- Count four hole cards before the flop action starts.
- Before you call a big bet, name the exact two hole cards you will use.
- Check that your flush or straight uses two from your hand, not one.
- Prefer nut draws over second-best draws.
- Announce “call” or “raise” clearly under pot limit.
- In Hi-Lo, ask whether a low is possible before you celebrate a high.

When you can see a straight or flush that uses only one of your cards, assume you do not have it, and remember that someone else at the table might.`,
    },
    {
      id: "compare",
      title: "Differences you will feel at the table",
      body: `Hold’em lets you play one hole card with four board cards, or even the board alone. Omaha never does. Hold’em no-limit lets you bet your stack whenever you like. Pot-limit Omaha lets you bet the pot, which is often enough to commit a deep stack by the turn anyway. Hold’em top pair is frequently the best hand. Omaha top pair is frequently a bluff-catcher or a fold, because someone has a wrap, a flush draw, or a made straight.

You will split pots more often, and lose more often with a strong hand to a stronger one. The swings are bigger than in Hold'em, so a bankroll that is comfortable for a Hold'em game is too small for the same stakes in PLO; see [poker bankroll management](/guides/poker-bankroll-management).

There is also a five-card version, [Big O](/guides/big-o-poker), with the same two-card rule. PVPspinArena's [poker tables](/poker) deal six-max No-Limit Texas Hold'em only, not Omaha.`,
    },
  ],
  faqs: [
    {
      q: "How many cards do you use in Omaha?",
      a: "You are dealt four hole cards and must use exactly two of them with exactly three community cards. You cannot play one hole card, and you cannot play the board by itself the way Hold’em allows. The other two hole cards are ignored at showdown. This is the rule that changes flush and straight reading. If the straight needs one card from your hand and four from the board, you do not have it.",
    },
    {
      q: "What does pot limit mean in PLO?",
      a: "The maximum bet is the size of the pot, and the maximum raise is a pot-sized raise. If the pot is P and an opponent bets B, a pot-sized raise costs you P plus three times B in total chips. You figure this by pretending to call first, then raising by the new pot. You may call, make a smaller raise if the house allows, or go all-in if your stack is shorter than the pot. Say the action clearly.",
    },
    {
      q: "What is the difference between Omaha and Texas Hold’em?",
      a: "Hold’em deals two hole cards and lets you use any combination, including the board alone. Omaha deals four and forces exactly two from the hand. Betting in the game people mean by PLO is pot limit, while many Hold’em games are no-limit. Hand rankings for the high hand are the same. Equities run closer, nut hands matter more, and top pair is much weaker. Use the Hold’em rules page for the street order and this page for the four-card constraint.",
    },
    {
      q: "How does Omaha Hi-Lo split the pot?",
      a: "The high hand takes half, and the best qualifying low takes half. A low must be five unpaired cards of 8 or lower, with aces counting low. You may use different sets of two hole cards for the high and the low. If nobody qualifies for low, the high wins the whole pot. Winning a quarter of the pot after calling big bets is a common and expensive result. Draw to the nuts on the side you are playing.",
    },
    {
      q: "Does a pair on the board give everyone three of a kind?",
      a: "No. You still have to build a legal five-card hand with exactly two of your own cards. A pair on the board helps players who can use it inside that constraint, and it does not award trips to the table. Three of a kind on the board is also easy to misread. Work out the two hole cards and the three board cards before you turn a hand up in anger.",
    },
  ],
  sources: [
    {
      label: "Pagat: Omaha Poker, card game rules (Omaha High, Omaha/8 and the low qualifier)",
      url: "https://www.pagat.com/poker/variants/omaha.html",
    },
  ],
  related: [
    "texas-holdem-rules",
    "poker-hand-rankings",
    "poker-for-beginners",
    "poker-positions",
    "big-o-poker",
  ],
  updated: "2026-11-29",
};
