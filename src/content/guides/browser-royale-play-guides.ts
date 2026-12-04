import type { Guide } from "./types";

/** First-party play guides. Each answers a different task, rather than a keyword variant. */
export const BROWSER_ROYALE_PLAY_GUIDES: Guide[] = [
  {
    slug: "battle-royale-for-beginners",
    cluster: "FPS & aim",
    keyword: "battle royale for beginners",
    secondary: ["how to play Browser Royale", "first battle royale match"],
    title: "Battle Royale for Beginners: Your First Island Match",
    description:
      "Learn your first Browser Royale match on Project Island: leave the plane, land, collect equipment, read the map and move before the zone closes.",
    h1: "Battle royale for beginners: play your first Project Island match",
    answer:
      "In Browser Royale, leave the plane, steer your parachute toward a place you can land, collect equipment and keep moving into the safe area shown on the map. You survive by making several good decisions in a row, not by winning every fight. The current mode is free; cash Battle Royale has not launched.",
    facts: [
      "Browser Royale is a first-person 3D game for desktop mouse and keyboard.",
      "A room has up to 100 total seats; bots fill places not taken by people.",
      "The zone clock starts at take-off, and the first gas movement begins eight minutes later in the current full-room rules.",
    ],
    sections: [
      {
        id: "before-drop",
        title: "Decide where to land while you are still in the plane",
        body: `The plane gives you a view of Project Island before you commit to a route. Open the map with **M** and look for a landing area that gives you both buildings to search and a way out. A busy roof may offer a quick fight, but it gives you little time to learn the controls. A quieter street or the edge of a town gives you space to find equipment first.

**Space** leaves the plane when the jump window opens. You steer under the canopy with the mouse; **Q** dives if you need to descend faster. Look down before landing so you do not aim at a roof or wall you cannot easily leave. The map is called **Project Island**; Browser Royale is the game mode, not the map name.`,
      },
      {
        id: "first-minute",
        title: "Do three things after your feet touch down",
        body: `First, find a weapon and ammunition. Second, check protection and healing supplies. Third, look at the map again before searching another building. **E** interacts with nearby loot and doors, and **B** opens your inventory. The exact items at a building can change between matches, so do not follow a fixed pickup list.

If you land near another player, avoid sorting your bag in an open doorway. Get behind cover, check which item is actually in your hands, and move only when you know your next piece of cover. The [browser access and controls guide](/guides/browser-battle-royale) covers loading, graphics and mouse capture if the game does not respond as expected.`,
      },
      {
        id: "circle",
        title: "Use the map before the zone makes the decision for you",
        body: `The safe area shrinks in phases. Open **M** when the next circle appears and compare your position with the edge you need to cross. Decide whether you can move on foot or should look for a vehicle. A car or dirt bike can shorten a long crossing, but you still need a safe place to stop and enter the final area on foot.

The current full-room plan waits eight minutes from take-off before the first gas movement; that includes the flight and your early looting time. It is not eight minutes after landing. Later phases leave less room for a detour. The schedule below is read from the same configuration used by the match server; a match can end before its final phase.`,
      },
      {
        id: "first-fight",
        title: "Choose one fight you can explain afterwards",
        body: `Before shooting, ask where the other player can move and where you will go if your opening shots miss. Use a wall, rock or slope to limit the angles you expose. If you are outside the next safe area, leaving the fight can be the stronger choice. A kill is no help if the gas catches you on the wrong side of the island.

After elimination, remember one decision: the landing, the first item you skipped, a route you delayed, or a fight taken without cover. Change that one decision in the next match. For location-based examples, continue with [Project Island rotation tips](/guides/battle-royale-tips).`,
      },
    ],
    faqs: [
      {
        q: "Do I need to download Browser Royale?",
        a: "No separate game client is needed, but your desktop browser still downloads game assets and needs suitable graphics support. A first visit can load longer than a return visit.",
      },
      {
        q: "Are all 100 opponents real players?",
        a: "No. The room fills empty seats with bots. The participant count does not tell you how many humans joined.",
      },
      {
        q: "When should I start moving toward the safe zone?",
        a: "Check M when the next circle is shown, then plan the crossing before the gas moves. Distance, route and available transport matter more than a fixed number of seconds after landing.",
      },
      {
        q: "Can I win cash in Browser Royale today?",
        a: "No. Browser Royale is currently free to play with no cash entry or BR prize. Cash Battle Royale is coming soon; the existing cash 1v1 mode has separate rules.",
      },
    ],
    sources: [
      {
        label: "Browser Royale game entry and current mode",
        url: "https://pvpspinarena.com/fps-br",
      },
      {
        label: "PvPStrike: how Browser Royale works",
        url: "https://pvpspinarena.com/how-it-works",
      },
    ],
    related: ["browser-battle-royale", "battle-royale-tips", "battle-royale-anti-cheat"],
    updated: "2026-12-04",
    cta: {
      title: "Ready for your first drop?",
      text: "Browser Royale is free to play on desktop. Cash BR is coming soon.",
      primary: { to: "/fps-br", label: "Play Browser Royale" },
      secondary: { to: "/guides/battle-royale-tips", label: "Plan your route" },
    },
  },
  {
    slug: "battle-royale-tips",
    cluster: "FPS & aim",
    keyword: "battle royale tips",
    secondary: ["Project Island routes", "Browser Royale zone strategy"],
    title: "Battle Royale Tips: Loot and Rotate on Project Island",
    description:
      "Use Project Island's real locations to plan a landing, leave a looted town, cross a bridge and reach the next safe zone in Browser Royale.",
    h1: "Battle royale tips for Project Island: loot, then rotate",
    answer:
      "The most useful battle royale tip on Project Island is to choose your next route before your current area is exhausted. Land where you can collect a basic kit, check the next safe circle, and keep a second route in mind if a bridge, street or building is occupied. These examples are decisions to practise, not guaranteed safe landing spots.",
    facts: [
      "Project Island is a 10 km square with towns, smaller sites, bridges and drivable vehicles.",
      "Loot is rolled per match; a named building is not a promise of a particular weapon.",
      "The first gas movement starts eight minutes after take-off in the current 100-seat schedule.",
    ],
    sections: [
      {
        id: "landing",
        title: "Pick a landing with a second move",
        body: `Northstar Town, Millhaven, Crossroads and Riverwood have many buildings to search. Their size also gives another player many doorways and windows to watch. Instead of naming one town the “best drop,” decide which side you will leave from if the first circle pulls away. At Millhaven, for example, compare a route toward Crossroads with a route back toward Northstar before you enter a long interior search.

At Island Airfield, note that the south island connects to the main island at limited crossings. If the next circle favours the mainland, the bridge matters as much as the items you find near the runway. A good drop plan includes an exit, not only a landing marker. New players can use the [first-match walkthrough](/guides/battle-royale-for-beginners) for the plane and canopy controls.`,
      },
      {
        id: "loot",
        title: "Stop looting when the next item is less valuable than time",
        body: `Build a workable kit: something you can fight with, ammunition, protection and healing. Once you have those, decide whether another room is worth delaying your move. A second sight or attachment is useful only if you can reach the next circle with it.

Multi-floor buildings and accessible roofs can hold items, so checking above the ground floor can pay off. That is a reason to look, not a fixed spawn route. If another player is nearby, avoid repeatedly opening your inventory on the same staircase; move to cover and listen before choosing the next room.`,
      },
      {
        id: "route",
        title: "Treat bridges and vehicles as route choices",
        body: `The south island's crossings can make a short straight line on **M** into a narrow approach in the world. Check the far bank before driving across. If it is occupied, delaying at cover or choosing the other crossing may be better than accelerating into an exposed exit.

Cars and dirt bikes are useful for distance. They are not portable cover once you leave them, and a fast arrival does not tell you whether the next building is clear. Park where you can inspect the destination on foot. The same principle applies to East Works and Riverwood: reaching the town is only the first part of the rotation; you still need a defensible way in.`,
      },
      {
        id: "zone",
        title: "Use the circle as a clock, not just a boundary",
        body: `Open **M** as soon as the next safe area is known. Estimate the route around water, walls and steep ground, not a straight-line distance. Move earlier when the line crosses a choke point or a long open stretch. The first phase gives time to gather equipment, but its eight-minute wait starts at take-off, not at your landing.

Near the final circles, reduce the number of angles you can be seen from. A nearby wall, slope or solid building can be more valuable than a distant loot pile. Do not assume the same location will be inside the next circle in another match. The zone table below uses the current server configuration and may change with a later game update.`,
      },
    ],
    faqs: [
      {
        q: "What is the best Project Island landing spot?",
        a: "There is no guaranteed best spot. Choose one with equipment to search, cover, and an exit toward the first safe area. The plane route, other players and loot change between matches.",
      },
      {
        q: "Should I search every floor before moving?",
        a: "Only while the likely value outweighs the time and exposure. Once you have a usable kit, check the map and your route before continuing to loot.",
      },
      {
        q: "Are cars or bikes always safer than walking?",
        a: "No. They help cross long distances, but a vehicle can bring you quickly to an occupied bridge or building. Plan where to stop and enter cover on foot.",
      },
      {
        q: "Does the first circle close eight minutes after I land?",
        a: "No. In the current full-room schedule its first gas movement starts eight minutes after plane take-off, including flight and early looting time.",
      },
    ],
    sources: [
      {
        label: "Browser Royale game entry and current map",
        url: "https://pvpspinarena.com/fps-br",
      },
      {
        label: "PvPStrike: Browser Royale mode and controls",
        url: "https://pvpspinarena.com/how-it-works",
      },
    ],
    related: ["battle-royale-for-beginners", "browser-battle-royale", "battle-royale-anti-cheat"],
    updated: "2026-12-04",
    cta: {
      title: "Try a different landing",
      text: "Use the map in a free match and practise one planned rotation.",
      primary: { to: "/fps-br", label: "Play Browser Royale" },
      secondary: { to: "/guides/battle-royale-for-beginners", label: "Start with the basics" },
    },
  },
  {
    slug: "battle-royale-anti-cheat",
    cluster: "FPS & aim",
    keyword: "battle royale anti cheat",
    secondary: ["Browser Royale fair play", "report suspicious BR play"],
    title: "Battle Royale Anti-Cheat: Fair Play and Reports",
    description:
      "Learn what the Browser Royale server validates, what a suspicious match can prove, and how to send a useful fair-play report without exposing private data.",
    h1: "Battle royale anti-cheat: what the server checks and how to report",
    answer:
      "Browser Royale runs match state on the server, including movement, hits and survival results. That limits what a modified browser can simply declare as true, but it does not guarantee that every unfair action is prevented. If a match looks suspicious, record what happened and send a factual report with the match time and player name.",
    facts: [
      "An authoritative match server decides accepted game state; the browser renders the result.",
      "Unusual movement on screen can also come from a poor connection or an occluded view.",
      "A player report is evidence for review, not proof of cheating or a promised penalty.",
    ],
    sections: [
      {
        id: "server",
        title: "What server authority means in this game",
        body: `The server owns the live match and checks actions against its game state. A browser cannot make a shot count merely by drawing a hit effect, or award itself a victory by showing a local winner screen. Movement and collision are also checked beyond what one player's screen displays. This is one layer of fair play, not a claim of cheat-proof competition.

Random-draw verification on the [fairness page](/fairness) answers a different question. A seed commitment can help verify a coin flip; it does not certify that every shot in a live FPS match was fair. Do not use casino-style “provably fair” language as a substitute for match-server and review evidence.`,
      },
      {
        id: "signals",
        title: "Separate a suspicious moment from an explanation",
        body: `A player appearing suddenly may have crossed cover, arrived from a blind angle, or been shown late after a connection interruption. A single quick headshot is also not a reliable test of an aimbot. Repeated events, their timing and the positions involved are more useful than a label attached to one clip.

When possible, note the player name, approximate time, location on Project Island and what you saw before and after the event. A short unedited recording can help. Avoid publishing another person's private account details or presenting a suspicion as a proven finding.`,
      },
      {
        id: "report",
        title: "Send a report that can actually be checked",
        body: `Email **contact@pvpspinarena.com** with the match date and time, your account name, the other player's displayed name, the location and a concise sequence of events. Include a clip if you have one, and say whether you were playing or spectating. If you noticed connection loss or a game update prompt, include that too; it may change how the incident is interpreted.

Do not send passwords, wallet recovery phrases or personal documents. A report does not itself establish a rule violation, and this page does not promise a particular review time or sanction. For the game's general approach, read [how PvPStrike works](/how-it-works); match reports should use the public contact address with match details.`,
      },
      {
        id: "cash",
        title: "Keep free BR and cash-match claims separate",
        body: `Browser Royale is currently free to play. Cash Battle Royale has not launched, so an ordinary island match does not create a paid result or a prize dispute. PvPStrike's cash 1v1 duels have different rules and eligibility. Read the [Battle Royale money-format guide](/guides/battle-royale-for-money-hub) if you are comparing external tournaments or wagers; do not transfer those terms to a free island room.`,
      },
    ],
    faqs: [
      {
        q: "Is Browser Royale cheat-proof because it uses a server?",
        a: "No. Server authority limits what the browser can declare as match state, but it cannot prove that every unfair action is prevented or instantly detected.",
      },
      {
        q: "Does a fast headshot prove someone has an aimbot?",
        a: "No. A single clip can omit cover, prior information or a connection issue. Report a factual sequence and any recording rather than asserting a diagnosis.",
      },
      {
        q: "How do I report suspicious Battle Royale play?",
        a: "Email contact@pvpspinarena.com with the match time, displayed names, map location and an unedited clip if available. Do not send passwords or recovery phrases.",
      },
      {
        q: "Does a suspicious free BR result affect cash winnings?",
        a: "The current Browser Royale mode has no cash entry or prize. Cash 1v1 is a separate product with its own rules.",
      },
    ],
    sources: [
      {
        label: "PvPStrike fairness and game verification",
        url: "https://pvpspinarena.com/fairness",
      },
      {
        label: "PvPStrike game modes and current availability",
        url: "https://pvpspinarena.com/how-it-works",
      },
      { label: "PvPStrike contact information", url: "https://pvpspinarena.com/about" },
    ],
    related: ["battle-royale-for-beginners", "battle-royale-tips", "browser-battle-royale"],
    updated: "2026-12-04",
    cta: {
      title: "Understand the match first",
      text: "Read the controls and fair-play information before you report an incident.",
      primary: { to: "/fairness", label: "Read fairness" },
      secondary: { to: "/guides/browser-battle-royale", label: "Browser Royale controls" },
    },
  },
];
