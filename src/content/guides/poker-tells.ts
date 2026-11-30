import type { Guide } from "./types";

export const guide: Guide = {
  slug: "poker-tells",
  cluster: "Poker",
  keyword: "poker tells",
  secondary: ["live poker tells", "online poker tells", "betting tells", "hiding your tells"],
  title: "Poker Tells: 15 Live and Online Tells and Their Limits",
  description:
    "The most reliable poker tells for live and online games, from timing and bet sizing to physical cues, plus how to hide your own tells at the table.",
  h1: "Poker tells: weak evidence you can test, not a mind-reading trick",
  answer:
    "Poker tells are patterns in timing, bet size, speech, and body that sometimes correlate with a strong or weak hand. They are weak evidence. A single sigh or a single snap-call is not proof, and the classic physical tells are the first ones decent players fake. The tells that survive are repeated patterns from the same opponent: how long they take, how their bet size changes, and what they do after a showdown teaches you the pattern. Online, the body disappears and timing plus sizing do almost all the work. Use a tell to break a tie between two reasonable actions. Do not use it to call off a stack you would otherwise fold. Bluffing theory is a different page.",
  facts: [
    "A tell is a hypothesis about one player, not a law of poker.",
    "Timing and bet size travel better than facial expressions.",
    "Players who know the classic tells will perform the opposite.",
    "Online tells are mostly the clock and the bet slider.",
    "One showdown that confirms a pattern is more useful than ten guesses.",
    "Hiding your own timing matters more than spotting theirs.",
  ],
  sections: [
    {
      id: "weak",
      title: "Why most tells are weak evidence",
      body: `Poker tells became a genre because the pictures are fun: sunglasses, shaking hands, a stare. The trouble is that strong hands and weak hands produce the same behaviour. Players tank with both, look nervous with both and try to look strong with both, so acting on the first unusual gesture means fitting a story to noise. Strategy, covered in the [Poker guides](/guides/topics/poker), will earn you more than a catalogue of faces, and [poker tips](/guides/poker-tips) has the wider list of habits.

### What the research found

The best-known study of live tells, by Michael Slepian and colleagues (Psychological Science, 2013), showed 78 students two-second clips of professionals betting at the World Series of Poker. Students who saw only the players' faces judged hand strength worse than chance: the professionals were not just hiding, they were misleading. Students who saw only the players' arms pushing chips in did better than chance, apparently because confident players move more smoothly. The lesson for the table is the same as this page's: the face is the part players control best, so it is the part to trust least.

Treat a tell like a small piece of evidence that updates a decision you could already justify with the cards and the position. If the cards say fold and the tell says call, fold. If the cards say the call is close and this opponent has shown the same timing three times with a bluff, the tell can tip it. That is the whole legitimate use.

[Bluffing in poker](/guides/bluffing-in-poker) explains when a bet should work as a bluff. A tell does not replace that math. It sometimes tells you whether this opponent is capable of the bluff the math describes.

### An example on the river

You hold a medium pair on the river and face a pot-sized shove. A pot-sized bet offers 2 to 1, so calling needs to win at least a third of the time. This opponent has snap-shoved twice tonight and shown the nuts both times, and this shove was also instant. The timing matches their value hands, so you fold. You did not read their mind; you used two showdowns.`,
    },
    {
      id: "live-list",
      title: "Live tells that sometimes repeat",
      body: `These are patterns to write down, not reflexes. Any of them can be reversed by a player who has read the same list.

1. Betting faster with strong hands and stalling with bluffs, or the reverse, but stable for that person.
2. A bet size they use only when value-betting, and a different size when they give up or bluff.
3. Glancing at their chip stack before a value bet, as if pricing the raise.
4. Covering hole cards with a hand, the old “protecting a monster” cue, which many players now fake.
5. Speech: a sudden story, or a sudden silence, that differs from their baseline chat.
6. Breathing that changes when the river card hits their draw, then a bet.
7. Looking back at hole cards when a straight or flush completes, because they forgot what they held.
8. Hands that shake while betting a big value hand, which is adrenaline, not always fear. Shaking while bluffing happens too. Do not quote the proverb as science.

None of these works on a stranger you have watched for one orbit. They work a little on a regular whose showdowns you have seen. If you cannot name the last hand that player showed, you do not have a tell, only an impression.

| Cue | Sometimes means | Why it fails |
| --- | --- | --- |
| Long tank, then a big bet | A real decision, polarized | Actors tank too |
| Instant call | Strength or a drawing plan | Draws snap-call |
| Staring at you | An attempt to sell | Easy to fake |
| Shaking hands | Adrenaline | Both nuts and bluffs shake |
| Chip glance | Sizing a value bet | Can be habit |`,
    },
    {
      id: "online-list",
      title: "Online tells, where the face is gone",
      body: `9. Snap-checks on a missed flop and longer checks when they are trapping, if the pattern survives showdown.
10. Bet sizing that jumps only on the river, a common bluff or a common thin value, and you will not know which until they show.
11. The same size for every bluff and a rounder size for value, or the opposite. The sameness is the tell.
12. Timing that collapses when they are playing several tables and only slows down in the big pot.
13. Chat that appears only when they are comfortable, which often means a made hand, and chat that vanishes when they are bluffing. Again, reversible.
14. A tank that happens only when they are facing a bet, never when they are the bettor. That player is deciding a call, not designing a movie.
15. Changing the timing after they have been caught. A player who was snapped off may start tanking with the nuts to look weak. Update the file. The old tell died.

Online you also get the absence of a tell. A player who uses one size on a timer is giving you sizing data, not a mood. [Poker for beginners](/guides/poker-for-beginners) covers the streets if those are still fuzzy. Tells sit on top of that structure.

| Online pattern | Keep the note if | Throw it out if |
| --- | --- | --- |
| Repeated river size | Showdowns split by hand strength | It is their only size |
| Snap-bet | The nuts keep coming back fast | They snap every click |
| Silence in chat | They normally talk | They never talk |

### An example online

An online regular bets a third of the pot on every dry flop and three quarters on every river, always within three seconds. You have seen the river bet twice with a missed draw and once with a strong hand. Neither the size nor the speed is a tell yet, because both are the same whatever they hold. Until more hands are shown, play the cards and the price.`,
    },
    {
      id: "baseline",
      title: "Build a baseline before you believe anything",
      body: `A tell is a change from a baseline. If you do not know how long this player normally takes to call a flop bet, a ten-second tank means nothing. Watch a full orbit with the intention of doing nothing clever. Note their average snap, their average tank, and the bet sizes they like. Then wait for a showdown. Write one sentence: “Snap river bet was the nuts,” or “Tank-shove was a missed flush.” One sentence is a hypothesis. Three sentences in the same direction are a pattern. One sentence in the opposite direction deletes it.

Do this for opponents you play often. A tourist you will never see again is entertainment, not an edge. The same method catches your own leaks. If your bluffs take longer than your value bets, the table will notice. Time yourself for an hour.

In a noisy card room most physical tells are worthless anyway. Hoodies, headphones and a card protector are simply ways to give away less. What remains is your bet size, so make that something you choose on purpose.`,
    },
    {
      id: "hide",
      title: "How to hide your own tells",
      body: `Pick a routine and keep it when you are strong, weak, and indifferent. Look at your cards once. Put a chip on them. Look at the board. Decide. Act in the same motion. Use a similar amount of time for a value bet and a bluff, which usually means slowing the value bet down rather than speeding the bluff up. Speeding up is what makes the bluff obvious.

Do not narrate. “I guess I have to call” is a sentence weak hands love. Silence is not a tell if you are always silent. It is a tell if you are chatty except when you bluff.

Keep bet sizes tied to the plan, not the pulse. If your bluff is always a weird number and your value bet is always a round one, you have published a legend. Choose sizes before the session, the way you choose opening ranges, and let the hand pick from the list.

Online, the routine is the clock. Use a two-to-four-second floor even when the fold is obvious, if you can do it without ruining the game, or accept that your snap-fold gives away nothing of value because the hand is over. Do not snap the nuts and tank the bluff. That one is free money for anyone paying attention.

The goal is not to become unreadable in some mystical way. The goal is to remove the extra information so the opponent has to play the cards.`,
    },
    {
      id: "checklist",
      title: "A checklist before you act on a tell",
      body: `If you cannot check these off, ignore the gesture.

- You have a baseline for this player from earlier hands, not from a movie.
- At least one showdown lines up with the pattern you think you see.
- The card decision is already close. The tell is a tie-break.
- You are not ignoring a bet size that clearly means value.
- You could explain the tell in one sentence without the word “energy.”
- You have a plan for your own timing on the next bluff so you are not the easier mark.

Then act. If a later showdown contradicts the pattern, delete it from your notes; holding on to a read that failed costs more than the read was ever worth. The cards, the position and the price still decide most hands.`,
    },
    {
      id: "ignore",
      title: "When to ignore tells completely",
      body: `Ignore them against someone you just met, and ignore them when you are tilted. Ignore them when the board already says the range is strong. A feeling you will not write down is not a tell.

Online, the clock and the bet slider are all there is. At PVPspinArena's [six-max tables](/poker) there is no camera, so the only tells are how long a player takes and how much they bet. Fifteen tells on a list are fifteen hypotheses. The ones that hold up are those the same opponent repeats after the cards are turned over, and they are usually the timing and the size.`,
    },
  ],
  faqs: [
    {
      q: "Do poker tells really work?",
      a: "Sometimes, as a small edge against a specific player who repeats a timing or sizing pattern you have confirmed at showdown. They do not work as a universal face code. Strong hands and bluffs can both tank, stare, or shake. Classic body tells are easy to fake once a player knows you are looking. Use a tell only to break a tie the cards already make close. If the pattern misses, throw it out.",
    },
    {
      q: "What are the most reliable online poker tells?",
      a: "Bet sizing and decision time, in that order, and only against someone you have seen show hands. A size they use for value and a different size they use when they bluff is useful if it repeats. A snap action means little until you know their baseline, because many players play several tables and click everything quickly. Chat is a tell only for someone who usually talks. Trust a repeated bet size more than a story.",
    },
    {
      q: "Should I trust shaking hands or a long stare?",
      a: "Not by themselves. Shaking can be adrenaline from a big hand or anxiety from a bluff. A stare is often a performance. Both are on every list a recreational player has read, so both get acted. If the same player shakes only when they table the nuts, write that down after you see it more than once. Until then, believe the line of betting. Physical cues are the weakest column in live poker and they do not exist online.",
    },
    {
      q: "How do I hide my own tells?",
      a: "Use the same routine every hand. Look at your cards once, check the board, and act with a similar motion and a similar amount of time whether you are betting for value or bluffing. Keep chat steady or stay quiet. Choose bet sizes on purpose so a bluff and a value bet are not different currencies. Online, avoid snapping the nuts and tanking only with air. Your sizes may still be readable. Your clock does not have to be.",
    },
    {
      q: "Can tells replace bluffing strategy?",
      a: "No. Bluffing frequency, board texture, and who can fold are the subject of the bluffing guide. A tell might suggest that this particular opponent is or is not folding today. It does not change the price the pot is offering, and it does not make a bluff profitable against someone who calls everything. Learn the bluff math first. Add a confirmed tell afterward, as a tie-break, not as the reason you moved your chips.",
    },
  ],
  sources: [
    {
      label:
        "Slepian, Young, Rutchick and Ambady: Quality of Professional Players' Poker Hands Is Perceived Accurately From Arm Motions, Psychological Science 24 (2013)",
      url: "https://www.psychologicalscience.org/journals/psychological-science/0956797613487384/",
    },
    {
      label: "APS Observer: To Call a Player's Poker Hand, Look to the Arms (summary of the study)",
      url: "https://www.psychologicalscience.org/publications/observer/obsonline/to-call-a-players-poker-hand-look-to-the-arms-not-the-face.html",
    },
  ],
  related: ["poker-tips", "bluffing-in-poker", "poker-for-beginners", "poker-positions"],
  updated: "2026-11-29",
};
