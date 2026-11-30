import type { Guide } from "./types";

export const guide: Guide = {
  slug: "poker-positions",
  cluster: "Poker",
  keyword: "poker positions",
  secondary: ["UTG poker", "button poker", "hijack cutoff blinds", "opening ranges by seat"],
  title: "Poker Positions Explained: From UTG to the Button",
  description:
    "Poker positions explained with a table map: UTG, hijack, cutoff, button and blinds, why position wins money and opening ranges for each seat.",
  h1: "Poker positions explained from UTG to the button",
  answer:
    "Poker positions are the seats at the table, named by where they sit relative to the dealer button, and the seat decides when you act. Under the gun (UTG) acts first before the flop. The hijack and cutoff are the two seats to the right of the button. The button acts last on the flop, turn and river, which makes it the most profitable seat in a typical cash game. The small blind and big blind post forced bets, act last before the flop and first after it. The later you act, the more you know before you decide, so opening ranges get wider as you move from UTG toward the button.",
  facts: [
    "A six-max table has six positions: UTG, hijack, cutoff, button, small blind and big blind.",
    "A nine-handed table adds UTG+1, UTG+2 and the lojack between UTG and the hijack.",
    "The button acts last on the flop, turn and river.",
    "Published six-max charts open roughly 12 to 18 percent of hands under the gun and 40 percent or more on the button.",
    "The blinds post chips before they see cards and act first after the flop.",
    "PVPspinArena poker is six-max No-Limit Hold'em, and a pot that ends before the flop pays no fee.",
  ],
  sections: [
    {
      id: "map",
      title: "The seat map, clockwise from the blinds",
      body: `Every position is named from the dealer button, which moves one seat to the left after each hand. The two players to the left of the button post the small blind and the big blind. Cards are dealt starting with the small blind, and the first player to act before the flop is the one to the left of the big blind. That seat is called under the gun, or UTG.

From there the action runs clockwise through the hijack, the cutoff and the button, and finishes with the blinds, who already have chips in the pot.

After the flop the order changes, and this is the part that matters. The small blind now acts first, or whoever is nearest to the left of the button if the small blind has folded. The button acts last on the flop, the turn and the river. Nobody pays extra to sit there, yet for three streets that player sees what everyone else did before deciding.

| Seat | Before the flop | After the flop | How wide to open |
| --- | --- | --- | --- |
| UTG | First | Early, ahead of the later seats | Tightest |
| Hijack | Second | Middle | Wider than UTG |
| Cutoff | Third | Late | Wide |
| Button | Fourth, last before the blinds | Last | Widest |
| Small blind | Fifth | First | Wide when folded to, but you play the rest of the hand first |
| Big blind | Last, with a blind already posted | Second | You defend rather than open |

The table shows a six-handed game, which is what PVPspinArena's [poker tables](/poker) run. If flop and button are still new words, read [poker for beginners](/guides/poker-for-beginners) first; this guide assumes you know a hand has hole cards and community cards. The rest of the poker pages are collected in the [Poker guides](/guides/topics/poker).`,
    },
    {
      id: "ring-sizes",
      title: "Nine-handed and six-handed tables",
      body: `A full nine-handed table has three more seats between the big blind and the hijack. In order they are UTG, UTG+1, UTG+2 (often just called middle position), the lojack, the hijack, the cutoff and the button, followed by the two blinds.

Take three players away and you have six-max. The earliest seats disappear, so the first player to act is only three seats from the button. People still call that seat UTG, and some charts call it the lojack, which is why two guides can use different names for the same chair. When the names get confusing, count how many players act after you. That number is your position.

Shorter tables put you in late position more often and bring the blinds round faster. A range that is sensible under the gun at a full table is too tight for the first seat of a six-handed game, and stealing the blinds makes up a bigger share of what a winning player earns.

Tournament antes change how much is in the pot to steal. They do not change who acts when.

### An example with ace-jack

Nine players are dealt in and you are under the gun with ace-jack offsuit. Eight players act after you, and any of them can wake up with ace-king, ace-queen or a big pair. Most players fold the hand here. Put the same two cards on the button after everyone has folded and it is a routine raise, because only the two blinds are left. The cards are the same. The number of players who can still have you beaten has dropped from eight to two.`,
    },
    {
      id: "why-last",
      title: "Why acting last wins money",
      body: `Acting last means you decide with more information than anyone else. If three players check the flop to you, a bet has a good chance of winning the pot right there. If someone bets big before you, a medium-strength hand that would have been awkward to play is now an easy fold. You also get to choose the size of the pot more often: check behind on a dangerous board, bet when your hand is ahead.

Out of position it runs the other way. You bet and get raised, and you have to guess what the raise means. You check, your opponent bets, and you are calling without knowing what the turn will cost.

Drawing hands feel the difference most. A flush draw on the button sees the price before it calls, and sometimes gets a free card when everyone checks. The same draw in the small blind has to act before knowing whether a bet is coming.

None of this makes the button a licence to play anything. Late position widens the hands you can open and the hands you can call with. It does nothing about being dominated. Ace-six on the button is still in trouble against an under-the-gun raiser who usually holds a better ace.

How big to bet once you are in the hand is a separate subject, covered in [Texas Hold'em strategy](/guides/texas-holdem-strategy). The order of the betting rounds is in [Texas Hold'em rules](/guides/texas-holdem-rules).`,
    },
    {
      id: "ranges",
      title: "Opening ranges by seat",
      body: `The figures below are for a six-max No-Limit cash game with 100 big blinds, when everyone before you has folded. They are a starting sketch. Published charts differ by a few points depending on the rake and the solver used, and none of these numbers is a PVPspinArena statistic.

| Seat, first to enter the pot | Rough share of hands to raise | Who is left behind you |
| --- | --- | --- |
| UTG | About 15 percent (charts range from 12 to 18) | Five players |
| Hijack | About 20 percent | Four players |
| Cutoff | About 27 percent | The button and the blinds |
| Button | 40 percent or more | Only the blinds |
| Small blind | Wide, mostly as a raise | The big blind, who has position on you |
| Big blind | Nothing to open; you defend against raises | Nobody |

Fifteen percent is roughly pairs from sixes up, the suited aces, the suited broadway hands and ace-ten offsuit or better. As you move toward the button the range picks up smaller pairs, suited connectors such as eight-seven, and weaker offsuit aces and kings.

At a nine-handed table, tighten the first seats to around 10 percent and leave the cutoff and button about where they are.

You do not need to memorise a chart to use this. Remember the direction, tight early and wide late, and remember why: every extra player behind you is another chance that someone holds a better hand and will act after you for the rest of the pot.`,
    },
    {
      id: "blinds",
      title: "The blinds: a discount now, a bad seat later",
      body: `The big blind gets the best price at the table before the flop, because one big blind is already in the pot. That is why it defends with more hands than UTG would ever open. The cost comes afterwards. On the flop the big blind acts before everyone except the small blind, so many of those extra hands are played without knowing what the raiser will do.

The small blind has it worse. The discount is only half a big blind, the seat is first to act on every later street, and the big blind can still raise behind. Many strong players therefore raise or fold from the small blind and rarely just call.

### An example in the small blind

The button raises to 2.5 big blinds and you hold king-seven offsuit in the small blind. Calling costs two more big blinds into a pot of four. The price looks fine, but you will act first on the flop, the turn and the river against a player whose range, though wide, is stronger than yours, and when a king comes you will often be up against a better king. Folding is usually right. King-seven suited is closer, since it can make flushes and plays better after the flop.

Defending the big blind works the same way. Call or re-raise with hands that can continue when the button bets the flop. Fold the ones that cannot, however cheap the call looks.`,
    },
    {
      id: "checklist",
      title: "Before you raise: four questions",
      body: `Ask these before you put chips in. After a flop you dislike is too late.

1. How many players act after me, counting the blinds?
2. Has anyone raised already? If a tight player opened from early position, your button range no longer applies. You are now deciding whether to call or re-raise a strong range.
3. Will I act before or after the likely caller for the rest of the hand?
4. Can I say why this hand is a raise from this seat, in terms of who is left to act?

### At a PVPspinArena table

The [poker tables](/poker) are six-max No-Limit Hold'em with blinds from $0.02/$0.05 up to $5/$10, so the six-seat map above is the one you will sit at. The fee is 5% of a pot, and it is taken only when a flop is dealt. A raise that wins the blinds before the flop pays no fee at all, so a steal from the cutoff or button keeps everything it wins. Once there is a flop the fee applies, and it comes out of every pot you win with a marginal hand.`,
    },
    {
      id: "mistakes",
      title: "Common position mistakes",
      body: `**Playing the same hands from every seat.** Open the button's range under the gun and you will keep running into better hands held by players who act after you. Play UTG's range on the button and you give up blinds you should be collecting. New players lean toward the first mistake, because advice about raising more hands is easier to remember than advice about folding.

**Treating the hijack and cutoff as the same seat.** From the hijack, two players have position on you if they call. From the cutoff, only the button does. That one extra player is why the ranges in the table sit seven points apart.

**Limping in from early position.** Calling the big blind instead of raising tells the table you are not strong, invites several players into the pot and leaves you acting early against all of them. Raising a tight range or folding is simpler and does better.

**Calling from the blinds because it is cheap.** A discount on a hand you will play out of position for three streets is a small saving against a large cost.

**Forgetting that position and price are different things.** Position tells you how well a hand will play after the flop. [Pot odds](/guides/poker-pot-odds) tell you whether a particular call is priced correctly. A good decision usually needs both.`,
    },
  ],
  faqs: [
    {
      q: "What are the poker positions in order?",
      a: "At a six-handed table, the order before the flop is under the gun, hijack, cutoff, button, small blind, big blind. A nine-handed table adds UTG+1, UTG+2 and the lojack after UTG. After the flop the small blind acts first and the button acts last.",
    },
    {
      q: "Why is the button the best poker position?",
      a: "The button acts last on the flop, turn and river, so it sees every check and bet before deciding. It can take a free card, bet for value or give up with more information than any other seat. It also opens the widest range, because only the two blinds are left when everyone else has folded.",
    },
    {
      q: "How should opening ranges change by seat?",
      a: "Tightest under the gun and wider with each seat toward the button. A common six-max sketch at 100 big blinds is about 15 percent of hands under the gun, 20 percent in the hijack, 27 percent in the cutoff and 40 percent or more on the button. Rake, antes and stack depth move those numbers by a few points.",
    },
    {
      q: "Do the blinds count as late position?",
      a: "Only before the flop, when they act last and the big blind already has money in the pot. After the flop the blinds act first, which is the worst position for the rest of the hand. The small blind is the harder of the two: a smaller discount and first to act on every later street.",
    },
    {
      q: "What is the difference between the hijack and the cutoff?",
      a: "The cutoff is the seat directly to the right of the button, and the hijack is one seat further right. When the cutoff raises, only the button can call and have position. When the hijack raises, both the cutoff and the button can.",
    },
  ],
  sources: [
    {
      label: "PokerNews: Poker Positions Explained, the importance of position",
      url: "https://www.pokernews.com/strategy/10-hold-em-tips-08-25417.htm",
    },
    {
      label: "PokerListings: Poker Positions Explained (six-handed and nine-handed seats)",
      url: "https://www.pokerlistings.com/poker-positions",
    },
    {
      label: "Wikipedia: Position (poker)",
      url: "https://en.wikipedia.org/wiki/Position_(poker)",
    },
  ],
  related: ["poker-for-beginners", "texas-holdem-strategy", "texas-holdem-rules", "poker-pot-odds"],
  updated: "2026-11-29",
};
