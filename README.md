# Murder Mystery

A single-player social deduction game in the style of Town of Salem. You play
against rule-based bots: no language model and no server.

**Status:** you can play full games in the browser, with 7 to 15 players and a
cast drawn from 38 roles. The town works out who is lying. The Mafia and
everyone else bluff, cover for each other and stick to their stories.

## Play it

Needs Node 22.18 or newer.

```bash
npm install
npm run dev
```

Games save themselves in the browser, so you can leave and come back.

## Put it on GitHub Pages

1. In the repository's **Settings → Pages**, set **Source** to **GitHub Actions**.
2. Push to `main`. The workflow in `.github/workflows/pages.yml` tests, builds
   and publishes the site.

## Watch the bots in a terminal

This needs no install.

```bash
npm run watch
```

| Command | What it does |
|---|---|
| `npm run watch -- --seed 7` | Replay a particular game |
| `npm run watch -- --public` | Show only what the whole town sees |
| `npm run watch -- --as Rose` | Show only what one player sees |
| `npm run watch -- --players 15` | Deal a mixed cast to 7–15 players, instead of the classic ten |
| `npm run watch -- --thoughts` | Show what the bots are thinking |
| `npm run watch -- --delay 300` | Pause between lines |
| `npm run simulate -- --games 1000` | Play many games; report win rates and how accurate the bots' suspicions are |
| `npm run simulate -- --players 12 --roles` | The same for a mixed cast, with how often each role gets what it wanted |
| `npm run simulate -- --town random` | Use the random baseline for the town (or `--evil random`) |
| `npm test` | Run the tests |
| `npm install && npm run typecheck` | Check types |

## Rules

Each round runs night, dawn, discussion, vote, defense, verdict. When a player
dies, their role and will are revealed.

No two players share a role. In a mixed game the public list of roles also has
two or three town roles that are only rumors: nobody holds them, and only the
Mafia know which they are. That gives liars somewhere to hide.

### The town

| Role | What it does |
|---|---|
| Sheriff | Each night, check whether one player looks suspicious. Most killers and Mafia do, but the Godfather never does, and a framed innocent will. |
| Investigator | Each night, find a clue about one player that narrows them down to a few roles. A framed player looks like a Framer. |
| Lookout | Each night, watch one player's house and see everyone who visits. |
| Tracker | Each night, follow one player and see whose house they visit. |
| Detective | Each night, learn whether one player left their house. |
| Gunsmith | Each night, learn whether one player carries a weapon. Killers do, but so do the Sheriff, Vigilante, Veteran and Bodyguard. |
| Psychic | Each night, a vision tells you whether a random player is with the town. One vision in four is wrong. |
| Spy | Each morning, learn which houses the Mafia visited in the night. |
| Doctor | Each night, protect one player from attack, or cure them of poison. You can protect yourself once. |
| Bodyguard | Each night, guard one player. If they are attacked, you and the attacker die in their place. |
| Jailer | Each night, lock one player up. They can't act, and they can't be attacked. |
| Locksmith | Each night, lock one house. Nobody can get in, killers and friends alike. |
| Escort | Each night, keep one player busy so they can't act. You can't be blocked yourself. |
| Vigilante | Shoot a player at night. You have two bullets, for use from night 2. |
| Veteran | Go on alert three times. On those nights nothing can hurt you, and everyone who visits you dies. |
| Alchemist | You have no night action, but whoever murders you in your house dies in the explosion. |
| Mayor | Reveal yourself by day to prove who you are. From then on, your vote counts three times. |
| Blacksmith | You have no night action, but your armor stops the first attack on you. |
| Villager | You have no special power. Listen, think and vote well. |

### The Mafia

| Role | What it does |
|---|---|
| Godfather | Each night, choose who dies. The Mafioso does the work, so nobody sees you. You never look suspicious to the Sheriff. |
| Mafioso | Each night, carry out the Godfather's order. If there is none, you choose who dies. |
| Framer | Each night, frame one player, so that they look guilty until morning. |
| Consigliere | Each night, learn one player's exact role. |
| Consort | Each night, keep one player busy so they can't act. You can't be blocked yourself. |
| Janitor | Three times, choose a player. If they die that night, their will is destroyed. |
| Lawyer | Each night, make one Mafia member look innocent to the Sheriff, Investigator and Gunsmith. |
| Poisoner | Twice, poison a player. They die the following night unless a Doctor cures them. |
| Scout | Each night, watch one player's house and see everyone who visits. |
| Silencer | Each night, silence one player. They can't join the next day's discussion. |
| Goon | You have no special power until the killers above you die. Then the killing falls to you. |

### Everyone else

| Role | What it does |
|---|---|
| Jester | Get the town to execute you. If they do, you win and the game ends. |
| Executioner | You have a target. Get the town to execute them while you live. If they die another way, survive to the end instead. |
| Serial Killer | Each night, kill a player. The Mafia can't kill you at night. You win if nobody is left who can stop you. |
| Arsonist | Each night, douse a house in oil, or set fire to every house you have doused. The Mafia can't kill you at night. You win if nobody is left who can stop you. |
| Survivor | Stay alive to the end, whoever wins. Three times, you can wear a vest that stops attacks for a night. |
| Guardian | You have someone to look after. Keep them alive to the end. Twice, you can shield them for a night. |
| Hermit | Stay alive to the end without ever being put on trial. |
| Sympathizer | You win if the Mafia win. They don't know you, and you don't know them. |

### Winning

- **Town:** the Mafia and any lone killer are dead.
- **Mafia:** they equal or outnumber everyone else alive, and no lone killer is left.
- **Lone killer:** the Mafia are dead, and at most one other player is alive.
- **Jester:** the town executes them. This ends the game.
- **The others** win or lose by their own goal, whoever the game goes to.
- **Draw:** nobody has won by the end of day 20, or nobody is left who could.

### Details

**Night**
- The browser version skips the Mafia's kill on night 1, unless you turn that off.
- Actions resolve in this order: block and jail, lock, frame and cover, protect,
  attack, find things out.
- Protection does not stop fire. Only a Doctor stops poison.
- The Godfather's target beats the Mafioso's. Blocking the Mafioso stops the
  kill; blocking the Godfather only stops the order.
- If the Mafioso dies, the Godfather kills in person. If both die, another member
  of the Mafia takes over.
- A player killed at night still completes their action but learns nothing.

**Day**
- Each living player gets the floor twice, then the town votes openly.
- A trial needs votes from more than half of the living. If nobody gets there,
  the vote goes around once more, and votes can change.
- Guilty votes must outnumber innocent ones. There are at most 2 trials a day,
  and nobody is tried twice in one day.

## How the code fits together

- `src/engine/`: the rules. No interface code, and all randomness is seeded.
  - `pending(state)` lists the decisions the game is waiting for, and
    `submit(state, player, response)` answers one.
  - `viewFor(state, player)` is what one player may know. Bots are given this
    and nothing else, so they cannot cheat.
  - The state is plain JSON, so it can be saved and resumed.
- `src/bots/`: things that can play a seat.
  - `random.ts` is the baseline. `town.ts` holds the town's decision trees, and
    `evil.ts` everyone else's. `talk.ts` holds the conversation they share.
  - `temperament.ts` makes each bot more or less careful, talkative and stubborn.
  - `mind/evidence.ts` turns claims, reports, votes and deaths into weights;
    `mind/beliefs.ts` combines them into chances for every player's role, exactly
    for small tables and by sampling for big ones;
    `mind/odds.ts` estimates whether an execution helps the town.
  - `mind/image.ts` is how the town sees things, which lets a liar try out a story
    before telling it; `mind/story.ts` makes the stories up.
- `src/ui/`: the browser version. `session.ts` runs a game with a person in it;
  `usePlayback.ts` reveals events at a readable pace; the rest is React.
- `src/text/`: turns events and statements into English. `voice.ts` gives each
  neighbor their own way of talking.
- `src/cli/`: the terminal commands.

## Roadmap

1. ~~Rules engine and an all-bot text game~~
2. ~~Smart town bots: beliefs, claims, accusations and voting~~
3. ~~Smart evil bots: fake claims, bluffing and Jester play~~
4. ~~Playable browser interface~~
5. ~~Personalities, voices and bigger tables~~; difficulty levels
6. ~~Extra roles~~; custom role lists and polish
