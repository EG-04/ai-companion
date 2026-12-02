# ai-companion

Meet **Wren**: a small kid in a mustard raincoat with a leaf on her hood, living in a pencil-sketch park.
You play tic-tac-toe with her on the ground and chat while you play. She's picky about rules,
sulks when you tell her no (then says "...fine"), and is completely charmed by gifts.

Wren's words come from an AI running **on your own computer** with [Ollama](https://ollama.com),
so it's free and nothing leaves your PC. The game rules are plain code, so the AI can't cheat.

This is the 2D starter. The plan is to move to 3D later (Godot / Blender / Mixamo), so Wren's
"brain" is kept separate from the drawing code. See [How the code is laid out](#how-the-code-is-laid-out).

---

## Run it on Windows, step by step

You need three things installed: **Git**, **Node.js** and **Ollama** with the `gemma3:4b` model.
If you've already got them, skip to step 4.

### 1. Check Node.js and Git

Open **PowerShell** (press the Windows key, type `powershell`, press Enter) and run:

```powershell
node -v
git --version
```

You should see something like `v22.x.x` and `git version 2.x`. Node needs to be **18 or newer**.
If either command says "not recognized", install it ([Node.js LTS](https://nodejs.org), [Git](https://git-scm.com/download/win)),
then close and reopen PowerShell.

### 2. Check Ollama and the model

```powershell
ollama list
```

You should see `gemma3:4b` in the list. If not, download it (about 3 GB):

```powershell
ollama pull gemma3:4b
```

Ollama runs in the background after you install it (look for the llama icon near the clock).
If it isn't running, open the **Ollama** app from the Start menu.

### 3. Get the code

Pick a folder for your projects, then clone this repository:

```powershell
cd $HOME\Documents
git clone https://github.com/EG-04/ai-companion.git
cd ai-companion
```

> If the starter is still in a pull request and not merged yet, also run
> `git checkout claude/project-thread-h0r9p8` to get it.

### 4. Install the project's packages

Inside the `ai-companion` folder:

```powershell
npm install
```

This downloads Express (the small web server) into a `node_modules` folder. You only need to do it once
(and again if `package.json` changes).

### 5. Start Wren

```powershell
npm start
```

You should see:

```
  Wren is awake at  http://localhost:3000
  AI: ollama (gemma3:4b)

  AI is ready.
```

Leave this window open. It's the server, and it prints a line when something goes wrong.

### 6. Play

Open **http://localhost:3000** in your browser.

- Click a square on the ground to put down your X. Wren answers with her O.
- Type in the box to talk to her. Try telling her your name ("my name is ...").
- After a game ends, press **Give Wren a prize**. She won't know what it is. Tell her how to use it.
- Try telling her she's not allowed to do something.
- The hearts are the friendship meter. Being nice (and gifts) fills it.
- Move your mouse around: Wren's eyes follow it. Poke her (click her) a few times quickly and see what happens.

The very first reply can take 10 to 30 seconds while Ollama loads the model into memory. After that it's quicker.

To stop the server, click the PowerShell window and press **Ctrl + C**.

### Run it without the AI

```powershell
npm run offline
```

Wren uses a small set of backup lines and the code picks her moves. Useful for testing the game
when Ollama is off. (If Ollama stops while you're playing normally, the same thing happens automatically.)

### Run the tests

```powershell
npm test
```

These check the game rules and that bad AI replies get caught.

### Test Wren's personality (needs Ollama)

```powershell
npm run wren-test
```

This plays about 34 scripted moments with Wren through her real code and the real AI: greetings,
chit-chat, telling her no, winning, losing, a draw, a gift, off-topic questions and attempts to make
her break character. Every reply is checked with simple rules (short, lowercase, in character, a real
emotion, no cell numbers, talks about the move she actually made, the right action) and the results go
into `reports\wren-test-latest.md`, with the pass rate and the worst examples at the top.

- It takes a few minutes on a laptop CPU. The server doesn't need to be running, only Ollama.
- It doesn't touch your real Wren memory.
- Run just one part with `npm run wren-test -- --only gift` (any part of a scenario name).
- The scenarios are in `tools/wren-test/scenarios.js` and the rules in `tools/wren-test/checks.js`.
  A failed check means "look at this line", not always "this line is wrong".

---

## If something goes wrong

| What you see | What to do |
|---|---|
| `'npm' is not recognized` | Install Node.js, then close and reopen PowerShell. |
| `Could not reach the AI. Is Ollama running?` | Open the Ollama app from the Start menu, then restart with `npm start`. |
| `the model "gemma3:4b" isn't downloaded` | Run `ollama pull gemma3:4b`. |
| `EADDRINUSE ... 3000` | Something else uses port 3000. Change `"port"` in `config.json` to `3001` and open http://localhost:3001 instead. |
| Wren's replies are slow | Normal for the first message. If every reply is slow, close other heavy apps; a 4B model wants about 4 GB of free memory. |
| Wren says odd things | Small models do sometimes. Edit the example lines in `server/personality.js` (see below). |
| You want Wren to forget you | Press **Forget me** at the bottom of the page, or delete the `data` folder. |

---

## Changing Wren

- **How she talks:** `server/personality.js`. The *example lines* matter most: small models copy examples
  far better than they follow descriptions. Keep lines short and in her voice. Restart the server after editing.
- **How good she is at the game:** `"wrenSkill"` in `config.json` (0 = clumsy, 1 = never loses).
  The code picks all of Wren's moves; she always takes a win and blocks yours, and this sets how often she plays perfectly.
- **Which AI model:** `"model"` under `"ollama"` in `config.json`. Any model from `ollama list` works.
- **Creativity:** `"temperature"` in `config.json` (lower = calmer and more predictable, higher = wilder).

---

## How the code is laid out

```
ai-companion/
├─ config.json            Settings: port, which AI, which model
├─ shared/                Used by BOTH the server and the browser
│  ├─ tictactoe.js        The game rules. The only place rules live.
│  └─ wren.js             Wren's emotion list, friendship max, line length, eye-follow and poke rules
├─ server/                Runs on your PC with Node.js
│  ├─ index.js            Web server + API (/api/move, /api/chat, ...)
│  ├─ companion.js        Wren's brain: builds the prompt, checks the AI's answer, keeps score
│  ├─ personality.js      System prompt, example lines, backup lines
│  ├─ memory.js           Saves name, recent chat, score, friendship to data/memory.json
│  └─ providers/          One file per AI service, all with the same shape
│     ├─ ollama.js        Local Ollama (default)
│     ├─ offline.js       No AI, backup lines only
│     └─ claude.js        Placeholder for the Claude API later
├─ public/                The 2D web page
│  ├─ index.html          The sketchbook scene (SVG) and the controls
│  ├─ style.css
│  └─ js/
│     ├─ main.js          Page flow: clicks and typing -> server -> renderer
│     └─ renderer2d.js    ALL the 2D drawing: faces, bubble, marks, hearts, pinwheel
├─ test/                  Automatic checks (npm test)
├─ tools/wren-test/       Personality test against the real AI (npm run wren-test)
└─ data/                  Wren's memory (created when you play, not uploaded to GitHub)
```

### Who decides what

The AI only **talks**. On Wren's turn, the code picks her move first and plays it, then tells the AI
what happened in words ("you put your O in the top-right corner. the game goes on.") and asks for her line.
That way what she says always matches the board. Every reply has to be JSON like this:

```json
{ "say": "the corner. mine now.", "emotion": "smug", "affection": 0, "action": "none" }
```

Then `server/companion.js` checks it:

- `emotion`: must be one of `neutral, happy, smug, pout, surprised, thinking, sad`. Otherwise `neutral`.
- `affection`: only -1, 0 or +1 per reply, and the meter stays between 0 and 5.
- `action`: `new_game` or `use_gift`, and only when it makes sense (you can't use a gift you don't have).
- `say`: emoji and stray JSON removed, long lines cut short. If nothing usable is left, a backup line is used.

The player's name is picked up by code too (from "my name is ..." or "call me ..."), not by the AI.

### Moving to 3D later

The server doesn't draw anything. It answers with what happened (`board`, `wren.say`, `wren.emotion`,
`wren.move`, `memory.friendship`, `memory.gift`), so a Godot game can call the same API at
`http://localhost:3000/api/...` and play the right animation for each emotion.

On the web side, `public/js/main.js` only talks to the renderer through a few functions
(`setEmotion`, `say`, `showThinking`, `drawBoard`, `setBoardClickable`, `setFriendship`, `hearts`, `showGift`, `setStatus`).
A 3D renderer (for example with three.js) would provide the same functions.

### Swapping the AI

`server/providers/` holds one file per AI service. Each has a `reply({ system, messages, schema })` that
returns the model's text, and a `check()` used at startup. Choose one with `"provider"` in `config.json`.
API keys (for example for the Claude API later) go in environment variables on the server, never in
`config.json` and never in the browser code.

### API (for the curious)

| Call | Body | What it does |
|---|---|---|
| `GET /api/hello` | | Greeting, current board, memory |
| `POST /api/move` | `{ "cell": 0-8 }` | You place an X; Wren reacts and (if the game goes on) moves |
| `POST /api/chat` | `{ "text": "..." }` | Say something to Wren |
| `POST /api/new-game` | | Start over (who goes first alternates) |
| `POST /api/gift` | | Give Wren the prize (once, after a game ends) |
| `POST /api/forget` | | Wipe Wren's memory of you |

Every call returns `{ wren, game, memory, friendshipChange, ... }`.

**Streaming (what the web page uses):** send the header `Accept: application/x-ndjson` and the
answer comes back one JSON object per line while Wren is still thinking: `{"board": [...]}` as soon
as she moves, `{"say": "the top cor"}` again and again as her line grows word by word, and at the
end `{"done": { ...the normal answer... }}` (or `{"error": "..."}`). Without that header you just get
the normal answer at the end, so a simple front end doesn't need to deal with streaming.
