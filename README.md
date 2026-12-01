<div align="center">

# 🎮 Dougie's Game Hub

### Vibe Coded — 100% AI Chat-Prompted — Game Experiments!

**Twelve browser games. Zero lines typed by hand. All yours to remix.**

Every game here was built by chatting with [Claude Code](https://code.claude.com/docs/en/quickstart).
Clone it, run it, then ask Claude to change _anything_ — new power-ups, new maps, whole new games.

![SvelteKit](https://img.shields.io/badge/SvelteKit-FF3E00?logo=svelte&logoColor=white)
![Three.js](https://img.shields.io/badge/Three.js-000000?logo=threedotjs&logoColor=white)
![Tailwind](https://img.shields.io/badge/Tailwind_+_DaisyUI-38BDF8?logo=tailwindcss&logoColor=white)
![Built with Claude Code](https://img.shields.io/badge/Built_with-Claude_Code-D97757)
![Beginner friendly](https://img.shields.io/badge/Beginner-friendly-22C55E)

![Dougie's Game Hub homepage](docs/screenshots/game-hub.jpg)

</div>

---

## 🕹️ What's in the box

### Mobile games — new experimental games designed for phones

They work with a mouse or trackpad too. The rest of the games need a keyboard, so phones see previews of them instead.

| Game                | What it is                                                                      |
| ------------------- | ------------------------------------------------------------------------------- |
| 🎅 **Chimney Drop** | Tap to drop presents from Santa's sleigh into chimneys and chain perfect combos |
| 🪐 **Orbit Hop**    | Tap to slingshot your ship from planet to planet without drifting into the void |
| 🎨 **Marble Paint** | Draw fading lines to roll each marble into its matching cup                     |

### 3D games — build a world, then play in it

| Game                  | What it is                                                                           |
| --------------------- | ------------------------------------------------------------------------------------ |
| 🏗️ **World Builder**  | Design 3D worlds with hundreds of models, then explore them in first-person POV mode |
| 👽 **Alien Attack**   | Defend the base from waves of alien invaders in a ground-level shooter               |
| 🚀 **Starship Flyer** | Physics-based 3D dogfighting with barrel rolls, weapon pickups and boss battles      |

![Starship Flyer in action](docs/screenshots/starship-flyer-gameplay.jpg)

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/world-builder-space-station.jpg" alt="Editing a space station map in World Builder"></td>
    <td width="50%"><img src="docs/screenshots/world-builder-duplicate-map.jpg" alt="Duplicating a preloaded map in World Builder"></td>
  </tr>
  <tr>
    <td align="center"><em>Build your own worlds in World Builder…</em></td>
    <td align="center"><em>…or start from one of 23 preloaded maps with <strong>Duplicate Existing</strong></em></td>
  </tr>
</table>

![Starship Flyer mission setup](docs/screenshots/starship-flyer-menu.jpg)

### 2D games — power-packed upgrades to old classics

| Game                   | What it is                                                             |
| ---------------------- | ---------------------------------------------------------------------- |
| 👾 **Space Invaders**  | Classic arcade defense with shield bunkers, boss waves and 6 power-ups |
| 💡 **Light Particles** | TRON-style trail combat — dodge walls while boxing in your AI opponent |
| 🏓 **Cosmic Pong**     | Spaceship paddles with freeze, lightning and shrink power-ups          |
| 🗼 **Tower Assault**   | Tower defense with 6 tower types across 5 escalating waves             |
| 💣 **Mine Buster**     | Minesweeper with X-Ray vision, lasers and bombs — plus traps!          |
| 🐍 **Snake-adelic**    | Trippy snake with bizarre power-ups on pulsing psychedelic backgrounds |

---

## 🚀 Get it running on your own computer

No coding experience needed. You'll type a few commands into a terminal, then let Claude Code do the rest — including fixing anything that goes wrong.

### What you'll need

- A **Mac, Windows or Linux** computer (macOS 13+, Windows 10+, Ubuntu 20.04+)
- A **Claude Pro, Max, Team or Enterprise plan**, or a Claude Console account. The free Claude plan doesn't include Claude Code.
- About **20 minutes**

Don't worry about Git or Node.js yet — Claude will check for them and help you install whatever's missing.

### Step 1 — Open a terminal

- **Mac:** press <kbd>⌘ Cmd</kbd> + <kbd>Space</kbd>, type **Terminal**, press <kbd>Return</kbd>
- **Windows:** press the <kbd>⊞ Win</kbd> key, type **PowerShell**, press <kbd>Enter</kbd>
- **Linux:** you already know 😉

New to terminals? Anthropic has a friendly [terminal guide for beginners](https://code.claude.com/docs/en/terminal-guide).

### Step 2 — Install Claude Code

Copy the line for your computer, paste it into the terminal and press Enter.

**Mac or Linux:**

```bash
curl -fsSL https://claude.ai/install.sh | bash
```

**Windows (PowerShell):**

```powershell
irm https://claude.ai/install.ps1 | iex
```

When it finishes, **close the terminal and open a new one**, then check it worked:

```bash
claude --version
```

You should see a version number. If you see `command not found`, check the [install troubleshooting guide](https://code.claude.com/docs/en/troubleshoot-install), or run `claude doctor` once it works.

> Prefer Homebrew or WinGet? `brew install --cask claude-code` or `winget install Anthropic.ClaudeCode` work too. They don't auto-update, so upgrade them yourself now and then.

### Step 3 — Make a new folder for your games

**Mac or Linux:**

```bash
mkdir -p ~/Vibe-Coding/my-game-hub && cd ~/Vibe-Coding/my-game-hub
```

**Windows (PowerShell):**

```powershell
mkdir ~\Vibe-Coding\my-game-hub; cd ~\Vibe-Coding\my-game-hub
```

### Step 4 — Start Claude Code

```bash
claude
```

The first time, it asks you to log in. Follow the prompts — it opens your browser to finish signing in.

### Step 5 — Ask Claude to set everything up

You're now chatting with Claude inside your terminal. Paste this in:

> Clone https://github.com/wdcampbell3/projectfresh-hub into this folder, install the dependencies, and start the local development server. Before you start, check that I have Git and Node.js 20 or newer. If anything is missing, walk me through installing it step by step. If anything fails along the way, explain what went wrong in plain English and fix it.

Claude will ask permission before running commands. Read what it wants to do, then approve it. When it's done you'll see something like `Local: http://localhost:5173/`.

### Step 6 — Play! 🎉

Open **http://localhost:5173** in your browser. Keep the terminal open — that's your game server. Every change Claude makes shows up in the browser automatically.

<details>
<summary><strong>🧰 Rather run the commands yourself?</strong></summary>

You'll need [Git](https://git-scm.com/downloads) and [Node.js](https://nodejs.org/) (LTS version, 20 or newer). Then, inside your new folder:

```bash
git clone https://github.com/wdcampbell3/projectfresh-hub.git .
```

```bash
npm install
```

```bash
npm run dev
```

</details>

---

## 🆘 Something not working? Ask Claude.

The golden rule: **copy the error, paste it to Claude, and ask "what went wrong and how do I fix it?"** Claude can read your files, run commands and check the browser output, so it can usually fix things on its own.

| What you see                                    | What to do                                                                                                                                             |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `claude: command not found`                     | Close the terminal and open a fresh one. Still missing? See the [install troubleshooting guide](https://code.claude.com/docs/en/troubleshoot-install). |
| `git: command not found`                        | Ask Claude: _"Help me install Git."_ On a Mac, `xcode-select --install` does it.                                                                       |
| `npm: command not found` or Node version errors | Ask Claude: _"Help me install the current LTS version of Node.js."_                                                                                    |
| Errors during `npm install`                     | Paste the error to Claude: _"npm install failed with this error — can you fix it?"_                                                                    |
| Port 5173 already in use                        | The server picks another port (like 5174). Use the address the terminal shows you.                                                                     |
| Blank page or a game won't load                 | Ask Claude: _"The [game] page is blank. Check the dev server output and the browser console and fix it."_                                              |
| You broke something and want a do-over          | Ask Claude: _"Undo the changes you just made"_ — or _"Reset everything back to the original code from GitHub."_                                        |

To stop the server, press <kbd>Ctrl</kbd> + <kbd>C</kbd> in the terminal. To start again later, open a terminal, `cd` into your folder, run `claude` and say _"start the dev server."_

---

## 🎨 Make it yours

This is where the fun starts. Ask Claude for anything — here are some ideas to steal:

**Tweak a game**

> In Cosmic Pong, make the ball speed up by 10% every time it hits a paddle.

> In Starship Flyer, add a new weapon that fires a spread of three homing missiles.

> In Snake-adelic, add a power-up that makes the snake invisible for 5 seconds.

**Build a world**

> In World Builder, duplicate the Space Station map, then add a ring of asteroids around it.

**Make something brand new**

> Make me a Tic-Tac-Toe game, but add a hidden monster that sometimes eats the piece you just placed. Add it to the sidebar and the homepage.

**Make it look like you**

> Change the homepage title to "Alex's Awesome Arcade" and make the header bright teal.

### Tips for vibe coding

- **Be specific.** _"Make enemies 50% faster in Space Invaders"_ beats _"make it harder."_
- **Go one step at a time.** Build a new game piece by piece: canvas → movement → scoring → power-ups.
- **Test after every change.** Play it, and tell Claude exactly what you see.
- **Don't fear mistakes.** Everything can be undone.

---

## 🎯 3D controls cheat sheet

Works with a **Mac trackpad** or an **external mouse**.

|                     | Starship Flyer & Alien Attack                                        | World Builder                                |
| ------------------- | -------------------------------------------------------------------- | -------------------------------------------- |
| **Aim / look**      | Move the mouse                                                       | Drag to orbit · POV mode: move the mouse     |
| **Move**            | <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd>                  | Right-drag or <kbd>Space</kbd> + drag to pan |
| **Fire**            | Left click or <kbd>Shift</kbd>                                       | Click to place or select objects             |
| **Boost / jetpack** | Right click or <kbd>Space</kbd>                                      | —                                            |
| **Switch weapons**  | Scroll wheel, <kbd>↑</kbd> <kbd>↓</kbd> or <kbd>1</kbd>–<kbd>5</kbd> | —                                            |
| **Zoom**            | —                                                                    | Scroll or middle-drag                        |
| **Pause / exit**    | <kbd>Esc</kbd>                                                       | <kbd>Esc</kbd>                               |

On an external mouse, open the game settings and set **Pointing Device → Mouse** for direct 1:1 aiming. Mouse sensitivity is saved between games.

---

## 🗺️ Where things live

| Folder                                   | What's inside                                            |
| ---------------------------------------- | -------------------------------------------------------- |
| `src/routes/(marketing)/`                | The homepage                                             |
| `src/routes/(experiments)/`              | One folder per game                                      |
| `src/routes/(mobile-games)/`             | One folder per mobile game                               |
| `src/lib/components/StarshipGame.svelte` | The shared engine behind Starship Flyer and Alien Attack |
| `static/3d-maps/`                        | The preloaded maps                                       |
| `static/3d-models/`                      | All the 3D models used by World Builder and the games    |

Not sure where something is? Ask Claude: _"Where is the code for the Pong paddles?"_

---

## 📚 More guides

- **[Vibe Coder's Guide](_START_HERE_VIBE_CODERS.md)** — more prompt ideas, plus how to publish your own copy on Netlify
- **[Advanced Guide](_START_HERE_ADVANCED.md)** — for when you want to dig into the code yourself
- **[Claude Code docs](https://code.claude.com/docs/en/quickstart)** — everything Claude Code can do

---

<div align="center">

Built with ❤️ (and a lot of prompting) by **Dougie** · [projectfresh.com](http://www.projectfresh.com)

Open source under the [MIT License](LICENSE). Started from Steve Cosman's [SvelteKit starter](https://github.com/CriticalMoments/CMSaasStarter).

**Have fun. Break things. Make something weird.** 🚀

</div>
