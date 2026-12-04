# Usage pane (Claude Code mod)

A Claude Code mod, `usage-band`, that adds a **Usage** pane beside the chat:

- **Context:** fill bar with a tick where auto-compact fires, the model, and a breakdown by category (messages, tools, MCP, system prompt…).
- **This prompt / Last prompt:** live input, cached and output tokens, request count and context growth while a prompt runs; the last prompt's figures once it ends.
- **Background:** each subagent, live every 5 seconds. You see its status, time running, tokens, share of its context window, cost, a sparkline of its token growth, and what it is doing now. Background shells, monitors and workflows are listed too, from the moment Claude starts one until it finishes or is stopped. So are scheduled wake-ups (with when they fire next) and a total for the session's agents.

  Shells and monitors don't call the model themselves, so their token usage is what they cost the conversation. Under each task the pane shows:
  - its output size in tokens (estimated at 4 characters per token)
  - how many notices it sent
  - the tokens and cost of the replies Claude wrote to handle its notices (split evenly when one reply handles several tasks)

  A workflow also shows the tokens its own agents used. Those are counted from agent steps that no subagent list names while the workflow runs, so they're a close estimate.
- **Session:** total tokens, an API-price cost estimate, and prompt-cache status.
- **Plan limits:** 5-hour and weekly usage with reset times.
- **Auto-compact:** turn it on or off, choose the compaction window, or compact now.
- **Alerts:** a pop-up and a short chime when something passes a level you choose:
  - context fills past 70, 80 or 90% (default 80%), with where auto-compact will kick in
  - a 5-hour or weekly plan limit passes 75, 90 or 95% (default 90%), with when it resets
  - a single prompt costs more than $0.50, $1, $2 or $5 (default $1)

  Each alert fires once and re-arms when the figure drops back, for example after compacting or when a limit resets. You can turn the sound off, add a system notification, or set any alert to Off. Your choices are saved for every session. **Test alert** shows you how one looks and sounds.
- **History:** a bar chart of the last 7 days, one bar per day, split into a colour for each project. It shows tokens or cost, and lists each project's share of the week with its tokens and cost. Every session adds what it uses, including its subagents and background work, so the chart covers all your sessions, not just the open one. A worktree counts as its repository.

  The history is saved on your computer and kept for 60 days. It starts when you install this version, so earlier days stay empty.

Each prompt also gets a dim line under its reply in the transcript, for example:

```text
↳ 628k in · 99% cached · 2.6k out · 2 requests · context +8.2k → 88.2k (22%) · 42s · ~$0.08
```

The line shows input tokens, the share served from the prompt cache, output tokens, model requests, how much the context grew, the time taken and the prompt's share of the cost estimate. It counts the main conversation only; subagent tokens appear on their task rows. The line is drawn only and never sent to the model. It isn't saved in the transcript file, so a resumed session doesn't show it for earlier prompts.

Each task in the app's task list also shows its tokens and estimated cost. When a subagent or background task finishes, its notification in the transcript gets a line with the tokens and cost it used.

## Opening the pane

It opens when a session starts. To open it again (or close it):

- Click the **Usage** chip beside the message box. It also shows your context %, and `⟳2` when two things are running in the background.
- Right-click in the conversation and choose **Open Usage pane**.
- Send `/usage-pane`.

Mods can't add buttons to the app's top bar, so the chip is the closest one-click spot.

## Install

You need a Claude Code version that supports mods (hooks modules). The chip beside the message box, the right-click row and the task-list token counts appear only in the Claude desktop app's Code tab. The pane and the transcript lines appear in the terminal too.

At the prompt of a Claude Code terminal session:

```text
/plugin install usage-band --marketplace Jithu-SM/claude-usage-pane
```

Or from a shell:

```bash
claude plugin install usage-band --marketplace Jithu-SM/claude-usage-pane
```

In the desktop app, `/plugin` doesn't run. Instead:

1. Click **+** next to the prompt box, then **Plugins**.
2. Choose **Add marketplace** and enter `Jithu-SM/claude-usage-pane`.
3. Choose **Add plugin**.

Installed at user scope, it loads in every new session.

To turn it off, or remove it:

```bash
claude plugin disable usage-band@local-mods
```

```bash
claude plugin uninstall usage-band@local-mods
```

## Develop

Install it from a local clone instead, and Claude Code reads it straight from `usage-band/`. After an edit, run `/reload-plugins` in a session or start a new one.

```bash
claude plugin validate usage-band
```

```bash
claude plugin test usage-band
```

If `claude` on your PATH is older than the desktop app's engine, tests for the chip beside the message box fail there. Run them with the app's bundled `claude` instead (under `~/Library/Application Support/Claude/claude-code/<version>/`).
