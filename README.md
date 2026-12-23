# Murder Mystery

A single-player social deduction game in the style of Town of Salem. You play
against rule-based bots: no language model and no server.

**Status:** you can play full games in the browser. Town bots reason about who
is lying. Evil bots still act at random, so the town side is easy for now.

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
| `npm run watch -- --thoughts` | Show what the town bots are thinking |
| `npm run watch -- --delay 300` | Pause between lines |
| `npm run simulate -- --games 1000` | Play many games; report win rates and how accurate the bots' suspicions are |
| `npm run simulate -- --town random` | The same, with the random baseline |
| `npm test` | Run the tests |
| `npm install && npm run typecheck` | Check types |

## Rules

Each round runs night, dawn, discussion, vote, defense, verdict. The list of
roles in play is public. When a player dies, their role and will are revealed.

| Role | Side | Night action |
|---|---|---|
| Sheriff | Town | Checks whether a player is suspicious |
| Investigator | Town | Narrows a player down to 3 or 4 roles |
| Lookout | Town | Sees who visits a player |
| Doctor | Town | Saves a player from attacks; themselves only once |
| Escort | Town | Stops a player's action; cannot be blocked |
| Vigilante | Town | Shoots a player; 2 bullets, none on night 1 |
| Godfather | Mafia | Orders the kill; never looks suspicious to the Sheriff |
| Mafioso | Mafia | Carries out the kill |
| Framer | Mafia | Makes a player look like a Framer for one night |
| Jester | Neutral | None |

**Winning**
- **Town:** every Mafia member is dead.
- **Mafia:** they equal or outnumber everyone else alive.
- **Jester:** the town executes them. This ends the game.
- **Draw:** nobody has won by the end of day 15, or no Mafia or Town is left.

**Night**
- The browser version skips the Mafia's kill on night 1, unless you turn that off.
- Actions resolve in this order: block, frame, protect, kill, investigate, watch.
- The Godfather's target beats the Mafioso's. Blocking the Mafioso stops the
  kill; blocking the Godfather only stops the order.
- If the Mafioso dies, the Godfather kills in person. If both die, the Framer does.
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
  - `random.ts` is the baseline. `town.ts` holds the town's decision trees.
  - `mind/evidence.ts` turns claims, reports, votes and deaths into weights;
    `mind/beliefs.ts` combines them into exact chances for every player's role;
    `mind/odds.ts` estimates whether an execution helps the town.
- `src/ui/`: the browser version. `session.ts` runs a game with a person in it;
  `usePlayback.ts` reveals events at a readable pace; the rest is React.
- `src/text/`: turns events and statements into English.
- `src/cli/`: the terminal commands.

## Roadmap

1. ~~Rules engine and an all-bot text game~~
2. ~~Smart town bots: beliefs, claims, accusations and voting~~
3. Smart evil bots: fake claims, bluffing and Jester play
4. ~~Playable browser interface~~
5. Balance, personalities and difficulty
6. Polish and extra roles
