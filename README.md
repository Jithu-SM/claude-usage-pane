# Usage pane (Claude Code mod)

A Claude Code mod, `usage-pane`, that shows where your context and tokens go. It adds a **Usage** pane beside the chat, a usage line under each prompt, token counts on each task, and the context and 5-hour limit in the terminal's status line.

Version 2.0.0. See the [changelog](CHANGELOG.md) for what changed in each release.

Until version 1.0.0 the mod was called `usage-band`. If you have it installed under that name, see [Coming from usage-band](#coming-from-usage-band).

## The Usage pane

The pane has four tabs: **Now**, **Context**, **History** and **Settings**. Click one, or press **1** to **4** while the pane has the focus. On the desktop app, VS Code and mobile, each block sits in a card; the terminal keeps plain sections, where a border would cost columns.

```text
[ Now ]  Context  History  Settings

✓ All clear · 5-hour limit on pace for about 58% by its reset

Context                                62%
━━━━━━━━━━━━━━━━━━━━━━━━────────────┃──
248k of 400k · compacts at 92%   What's in it

Plan limits
5-hour  ━━━━━━━━━━━───────────── 46%
        resets in 1h 0m · on pace for about 58%
Weekly  ━━━━━━━───────────────── 31%
        resets Mon 09:00 · on pace for about 70%
Budget · $1.20 of $5 today · $8 of $25 this week

This session                        ~$3.20
Last prompt                  ~$0.08 · 42s
read 314k (99% cached) · wrote 1.3k · context +8.2k
4 prompts · Opus 5.5 · cache warm for 4m
[ Details ]  [ Save report ]
```

**The status line** under the tabs, on every tab, says the one thing that most needs you, or that all is clear. In order:

- a plan limit that at this pace runs out before it resets (amber, or red within half an hour)
- the context near auto-compact, with a **Compact now** button
- a budget past 80% (red once it's over)
- a plan limit past your warning level
- the prompt cache expiring within 2 minutes while you're idle
- otherwise "All clear", with where your pace takes the 5-hour limit

### Now

What's happening in this session, on one screen:

- **Context:** fill bar with a tick where auto-compact fires. **What's in it** opens the Context tab. When the context is getting full, the status line above offers **Compact now**.
- **Plan limits:** 5-hour and weekly usage, with when each resets and where your pace takes it.
  - When a limit would run out first, an amber or red line says when: "⚠ At this pace it runs out in about 1h 20m".
  - Otherwise the reset line ends with roughly where you'll be, for example "on pace for about 64%".
  - For the 5-hour limit, "this pace" is how fast it rose over the last hour. Until a session has watched long enough, it's the average since the window opened.
  - For a weekly limit, it's the average since the week opened, which takes in nights and days off. Once a session has watched a full day, it's the rise over that day. A busy hour doesn't count as the week's pace, and there's no forecast in the week's first day.
  - A session only reads the limits when it gets a reply. When it hasn't for a while, for example while you worked in another session, the pace runs from its last reading, so the rise it missed is spread over the whole gap.
  - Once a limit's reset time passes, the row says when it reset and that the new figure comes with your next reply, with no forecast. The status line shows `5h reset` until then.
  - A reset within the day is a countdown ("resets in 2h 10m"); one further off is a day and time ("resets Mon 09:00").
- **Budget:** appears once you set a budget on the Settings tab. While every budget is under half used, it's one line under the plan limits, for example "Budget · $1.20 of $5 today". From half used, each budget gets a bar and how much is used and left, for example "$6.20 of $10 · $3.80 left". A weekly budget also says when it resets.
  - The figures count every session and project, from the usage history. Other open sessions add theirs within a minute.
  - Bars turn amber at 80% and red at 100%.
- **Background:** appears only while there's background work. Each subagent is updated every 5 seconds, with:
  - its status, time running and what it's doing now
  - its type and model, tokens, share of its context window and cost
  - a sparkline of its token growth

  Background shells, monitors and workflows are listed too, from the moment Claude starts one until it finishes or is stopped. So are scheduled wake-ups, with when they fire next.

  Shells and monitors don't call the model themselves, so their token usage is what they cost the conversation. Under each task the pane shows:
  - its output size in tokens (estimated at 4 characters per token)
  - how many notices it sent
  - the tokens and cost of the replies Claude wrote to handle its notices (split evenly when one reply handles several tasks)

  A workflow also shows the tokens its own agents used. Those are counted from agent steps that no subagent list names while the workflow runs, so they're a close estimate.
- **This session:** the session's cost estimate at API prices, then:
  - **This prompt / Last prompt:** its cost and time, the tokens it read (and how much came from the cache), wrote, and how much the context grew. Live while a prompt runs, then the last prompt. A prompt's cost includes the subagents it started, but not what agents from earlier prompts spent while it ran.
  - The prompt count, the model, and whether the prompt cache is warm and for how long.
  - **Details** shows the session's read and written tokens in all, the requests in the last prompt, and the cost by model.
  - These figures stay with the conversation: a resume brings them back, and `/clear` starts them over. **Save report** saves a report of the session (see [Usage report](#usage-report)), and a link under it opens the last one.
- **By model** (under **Details**): the session's cost split by the model that answered, most expensive first, with each model's share, tokens and whether it ran the main conversation, agents or both. When one model did everything, it's a single line, for example "All on Opus 5.5".
  - The dollars are Claude Code's own estimate, the same one `/cost` totals. The mod has no price list of its own.
  - Each subagent's cost is Claude Code's figure for that agent.
  - Each prompt's cost is how far the estimate rose while it ran, less what agents added in that time. It goes to the model that answered. If a prompt changed models partway, its cost is split by each model's tokens.
  - Spend that's neither a prompt nor an agent, such as compaction, other mods' model calls or spend from before the pane loaded, shows as **Not split**, so the rows always add up to the session total.

### Context

What fills the context window, so you can tell whether compacting is worth it:

```text
 Now  [ Context ]  History  Settings

[ In context now ]  Whole session

What fills the context          88.2k of 400k
System tools      21.2k ━━━━─────────────
Tool use          17.1k ━━━──────────────
Claude's replies     6k ━────────────────
Attachments          3k ━────────────────
Your messages      1.2k ━────────────────
280k free · compacts at 92%

Largest tool results        17.1k · 5 calls
Read 12.6k · Bash 4k · read 504

  11k Read src/checkout/cart.ts ×2
   4k Bash npm test …
 1.6k Read ~/Desktop/shot.png
  504 read doc-7

Tool use is 19% of the context. Compacting
swaps the conversation for a short summary,
which clears these.

Compaction
Auto-compact  [ ● On ]  Off
Compact window  Auto
[ Compact now ]
```

- **What fills the context:** the categories /context lists (system prompt, tools, MCP tools, memory files and so on), with messages split into tool use, Claude's replies, your messages and attachments. Each bar is the row's share of what's in use.
- **Largest tool results:** every tool call and its result still in the conversation, heaviest first: file reads, command output, searches, web pages, subagent reports and MCP results.
  - Calls on the same target are grouped, so a file read three times shows once, as "×3".
  - A file shows relative to the project folder, and a command by its first line.
  - The line under the heading totals each tool.
  - The sizes are estimates. Text counts at about 4 characters per token, and an image or document at about 1,600 tokens. Where /context itemizes a tool, its calls are scaled to match.
- **Compaction:** turn auto-compact on or off, choose the compaction window, or **Compact now**, beside what compacting would clear. The line above it says how much of the context is tool use.

The tab reads the conversation as the model sees it. After a compaction, a rewind or a `/clear`, it lists only what's still there. While the tab is open, it measures again every 10 seconds and after each reply.

#### Whole session

Press **Whole session** at the top of the tab to see which tools and files cost the most over the whole session, including what compaction has since cleared:

```text
Whole session    312k · 148 calls · since 09:42
Read 120k · Bash 80k · WebFetch 30k · 4 more 12k

  42k Read src/checkout/cart.ts ×6
  31k Bash npm test ×9
  18k Read docs/api.md
  …

3 compactions cleared 210k of this. Dimmed
entries are no longer in the context.
Subagents' own tools read another 95k in 31
calls, outside this conversation.
```

- **How it counts:** Claude Code only lets mods read the conversation since the last compaction, so the mod counts each tool call as it finishes: its input plus its result as the model read it. Sizes use the same estimate as the Now view, without the scaling to /context.
- **Compactions:** each one marks what it cleared. Those entries are dimmed (and read as "cleared" for a screen reader).
- **Subagents:** their own tool calls ran in their own contexts, so they get one line, not entries in the list.
- **Kept with the conversation:** the count survives a reload, a resume and a fork, and a rewind puts back the count from that point. `/clear` starts it over. The 200 heaviest targets are kept; smaller ones still count in their tool's total.
- **Sessions already running** when you update start counting from what's in the context then, and say so.

### History

A bar chart of the last 7 days, one bar per day, split into a colour for each project or model. The heading gives the week's tokens, cost and prompts.

- **Tokens** and **Cost** switch what the bars measure.
- **Projects** and **Models** switch what the colours split by.
- A list gives each project's or model's share of the week, with its tokens and cost. The four biggest get a colour of their own, and the rest share one.
- By model, each day's grey **Not split** part is whatever its total has beyond what was counted by model: days before version 0.16.0, compaction, and other spend not tied to one model. Model costs are split the same way as in the This session card's **By model** list.
- Every session adds what it uses, including its subagents and background work, so the chart covers all your sessions, not just the open one.
- A worktree counts as its repository.

Under the chart, **Last week** recaps the past Monday-to-Sunday week next to the week before it:

```
LAST WEEK                7–13 Dec
Tokens    3.5M up 75% on 2M
Cost      ~$34.00 up 36% on ~$25.00
Prompts   18 up 50% on 12
Busiest   shop 86% of the tokens
Top model Opus 5.5 57% of the tokens
```

- The busiest project and the top model are ranked by what the bars measure: tokens or cost.
- The top model's share counts only what was split by model, so it leaves out the **Not split** part.
- Weeks follow your local date, the same as weekly budgets.
- The first session you open in a new week also shows a summary line, for example "Last week (7–13 Dec): 3.5M tokens, up 75% · ~$34.00, up 36% · busiest: shop · mostly Opus 5.5". It shows once a week, however many sessions you open. There's no line after a week with no use.

**Export as CSV**, at the bottom of the tab, saves the whole history to a file for a spreadsheet. See [Export the history as CSV](#export-the-history-as-csv).

The history is kept for 60 days. It starts when you install version 0.9.0, so earlier days stay empty. Usage by model starts with version 0.16.0 and is saved separately, so a session still running an older version can't erase it.

### Settings

One section at a time: press **Alerts**, **Reminders**, **Budgets** or **Display** at the top. The pane remembers which you last had open. Settings that are on or off are switches, "● On" or "○ Off", that flip with one press. Auto-compact is on the Context tab, beside what compacting clears.

- **Alerts:** a pop-up and a short chime when something passes a level you choose:
  - context fills past 70, 80 or 90% (default 80%), with where auto-compact will kick in
  - a 5-hour or weekly plan limit passes 75, 90 or 95% (default 90%), with when it resets
  - a single prompt costs more than $0.50, $1, $2 or $5 (default $1)
  - at this pace a plan limit will run out within 30 minutes, 1 hour or 2 hours (default 1 hour)

  Each alert fires once and re-arms when the figure drops back, for example after compacting or when a limit resets. The plan limit and forecast alerts fire once per limit window, in whichever session sees it first, however many sessions are open. You can turn the sound off, add a system notification, or set any alert to Off. Your choices are saved for every session. The last few alerts are listed here, and **Test alert** shows you how one looks and sounds.
- **Big prompts:** a heads-up when a prompt carries a large paste or file. See [Before a big prompt](#before-a-big-prompt).
- **Reminders:** sent as system notifications, so they reach you when you're not looking.
  - **Plan limit resets:** when a 5-hour or weekly limit that passed 75%, 90% (the default) or 100% resets, for example "Your 5-hour limit has reset. It had reached 96%." You get one per reset, however many sessions are open. A session needs to be open at the reset time. Where Claude Code can book a notification ahead, it arrives even if the session has closed, but the desktop app doesn't take bookings from mods yet.
  - **Cache about to expire:** 1 minute before a 5-minute prompt cache expires, or 5 minutes before a 1-hour one, for example "The prompt cache expires in 1 minute. Reply before then to keep 88k tokens cached." Replying in time saves paying to write the cache again. It only comes while nothing is running and the context holds at least 20k tokens.
    - **When I've left** (the default): no pop-up in the session, only the notification. Where Claude Code can book it with an app that knows you're back, it's dropped if you return first.
    - **Always:** a pop-up in the session too.
    - **Off.**
  - **As notifications:** on by default, separately from the alerts' System notification switch. Turned off, reminders are pop-ups in the session only, a "When I've left" cache reminder included.
  - **Test notification** sends one straight away and says how it went, or why it couldn't. Notifications follow Claude Code's own notification setting: if that's off, none are sent.
- **How notifications reach you**, for reminders and for the alerts' **System notification** switch: through Claude Code's own channel first. The desktop app doesn't take notifications from mods yet, and a terminal bell shows no text, so in those cases the mod uses your system's own notifier:
  - **macOS:** `osascript`. Notifications show as coming from Script Editor; allow them in System Settings → Notifications if none appear.
  - **Windows:** a toast through Windows PowerShell, also from WSL.
  - **Linux:** `notify-send`, which comes with libnotify on most desktops.
  - If nothing can send a "When I've left" cache reminder, it shows as a pop-up in the session instead. A session on a hosted server sends no system notifications, since that machine isn't yours.
  - Reminders use the alert sound and show in the recent alerts list with a ⏰ mark. Your choices are saved for every session.
- **Budget:** set a daily and a weekly budget, in cost or in tokens.
  - **Budget in** switches between cost and tokens. Each keeps its own amounts, so switching back restores yours.
  - **All projects** counts every project. The project the session is in can have its own budget too. You can set either or both.
  - Amounts are picked from a list: $1 to $50 a day and $5 to $250 a week, or 1M to 100M tokens a day and 5M to 500M a week. Tokens count input, cached and output, as the History tab does.
  - An alert fires at 80% and again at 100%, once per budget each day or week, however many sessions are open. A day follows your local date; a week runs Monday to Sunday.
  - Budgets only warn: they never stop a prompt. Costs are estimates at API prices, so on a subscription a budget works as a usage cap rather than a spending limit.
  - Your budgets are saved for every session.
- **Display:**
  - **Usage lines in the transcript:** turns off the line under each prompt and the line on finished task notices. Turn it back on and the earlier lines come back too.
  - **Usage chip by the message box:** turns off the chip. You can still open the pane with `/usage-pane`, or by right-clicking in the conversation.
  - **Terminal's status line:** turns off the context and 5-hour limit in the terminal's status line. See [In the status line](#in-the-status-line).
  - **Weekly recap line:** turns off the line in the first session of each week. The History tab still has last week in full.
  - **Context bar warns:** where the context bar turns amber, then red. The default, **Near auto-compact**, is 15 and 5 points before auto-compact fires (75% and 90% when it's off). You can also pick fixed levels: 50 and 70%, 60 and 80%, 70 and 85%, 80 and 90%, or 85 and 95%.
  - **Plan limit bars warn:** where the 5-hour and weekly bars turn amber, then red. Pick 50 and 75%, 60 and 80%, 75 and 90% (the default), 80 and 95%, or 90 and 98%.

  The warning levels set the colours of the bars, the figures beside them and the chip, and when the status line offers **Compact now**. Alerts keep their own levels. These choices are saved for every session too.

  A change you make in one session leaves the others' changes in place, and reaches other open sessions at their next prompt or when their Settings tab opens.

### Accessibility

- **Keyboard:** every control can be reached with Tab, and **1** to **4** switch tabs.
- **Screen readers:** in Claude Code's screen reader mode, the pane leaves out its bars, sparklines and chart blocks. The figures beside them already give the same information in words. Statuses of agents, tasks and wake-ups are spelled out, for example "running: Explore the codebase" or "completed: Shell Run tests", repeat calls are counted as "3 times" rather than "×3", the current tab and each chosen button are announced as selected, and switches read as "Sound: on" or "Sound: off".
- **Not colour alone:** warnings carry a ⚠ mark as well as their amber or red colour.

The minimized pane starts with the status line, then shows the context %, anything running in the background, and each plan limit with the time left when it would run out.

## Before a big prompt

When a prompt carries a large paste or file, the mod says what it adds to the context before it costs you:

```
⚠ This prompt adds ~45k tokens, 11% of the context: 73% → 84%. Auto-compact is close (92%).
```

- **In the terminal**, this row sits above the prompt box while you type, and goes once you send or clear the prompt. It counts typed text, short pastes, and files named with `@` (by their size on disk). It turns red when the prompt would pass auto-compact or more than fill the context window.
- **Long pastes** that the terminal shows as `[Pasted text #1 +245 lines]` are hidden from mods until you press Enter. Their heads-up comes as a pop-up when you send the prompt, at their real size, for example "That prompt added ~45k tokens, 11% of the context (about 84% now)". It also goes in the alerts list.
- **In the desktop app**, the message box belongs to the app, so mods can't see a prompt until you press Enter. Every heads-up there is the pop-up.
- **Tokens are estimated** at about 3.5 characters each, as Claude Code gives mods no token counter, so every figure is marked `~`. Images and PDFs aren't counted. The "before" figure is the context as of the last reply.

Under **Big prompts** in the Alerts settings, choose:
- **Warn** (the default) for the row or pop-up above.
- **Ask first**: at Enter, a big prompt waits for **Send** or **Don't send**, in the terminal and the desktop app, with long pastes counted. **Don't send**, or closing the question, keeps it out of the conversation and copies it to your clipboard, so a long paste isn't lost.
- **Off.**

**Warn from** sets when a prompt counts as big: 5%, 10% (the default) or 20% of the context window. Only your own prompts count, not task notices or messages from other sessions.

## In the status line

In the terminal, the status line under the prompt shows the context and the 5-hour limit, so you can keep an eye on them without opening the pane:

```
Context 42% · 5h limit 31% · resets in 2h 10m
```

- It updates as the context fills, and the countdown keeps time.
- Each figure turns amber, then red, at the warning levels set under **Display**, the same as the pane's bars.
- The weekly limit joins once it reaches its amber level, for example `· week 82%`.
- In a narrow terminal it shortens to `ctx 42% · 5h 31% · 2h 10m`, then `42% · 5h 31%`.
- Sessions without plan limits, such as those using an API key, show the context alone. Nothing shows until the first reply gives the context a figure.
- If your settings name a `statusLine` command, the figures go at the end of its output, for example `~/code/shop main · ctx 42% · 5h 31% · 2h 10m`. Your line keeps its styling, and the figures turn yellow or red past the warning levels. When there's no room at the end, they go on a row of their own under it.
- A status line set by your organization keeps its place, and the figures go on a row under it.
- The mod never changes your settings. The desktop app and VS Code have no such status line, so nothing changes there. The desktop app has the Usage chip instead.

## In the transcript and task list

Each prompt gets a dim line under its reply in the transcript, for example:

```text
↳ 628k in · 99% cached · 2.6k out · 2 requests · context +8.2k → 88.2k (22%) · 42s · ~$0.08
```

The line shows:
- input tokens and the share served from the prompt cache
- output tokens and model requests
- how much the context grew
- the time taken and the prompt's share of the cost estimate

It counts the main conversation only; subagent tokens appear on their task rows. The line is drawn only and never sent to the model. It isn't saved in the transcript file, so a resumed session doesn't show it for earlier prompts.

Each task in the app's task list also shows its tokens and estimated cost. When a subagent or background task finishes, its notification in the transcript gets a line with the tokens and cost it used.

To hide these lines, turn off **Usage lines in the transcript** on the Settings tab.

## Usage report

Send `/usage-report`, or press **Save report** in the pane's This session card, to save a summary of the session to a Markdown file. It goes in `~/.claude/usage-reports/`, named by date, time and project, for example `2026-12-09-1432-shop.md`. Each save is a new file, so earlier reports are kept.

The report has:
- **Summary:** the cost estimate, each budget you've set and how much of it is used, prompts, input and output tokens, context fill and each plan limit with where your pace takes it.
- **Cost by model:** each model's cost, share, requests and tokens, and whether it ran the main conversation or agents.
- **Costliest prompts:** the five that cost the most.
- **Prompts:** a table with each prompt's first line, start time, tokens, cache share, requests, context growth, time taken and cost.
- **Agents** and **Background work:** each subagent's type, model, tokens, cost and run time, and what each shell, monitor and workflow cost.
- **What fills the context:** the Context tab's categories and largest tool results, measured as you save.
- **Tool use over the whole session:** each tool's tokens, calls and how much compaction cleared, and the largest targets.
- **Recent alerts.**

It covers the prompts since the mod loaded in this session, up to the last 300. Prompts sent before version 0.14.0 show without their text. If Claude Code's folder can't be found, reports go in `.claude/usage-reports/` inside the project.

## Export the history as CSV

Send `/usage-export`, or press **Export as CSV** on the History tab, to save your usage history to a CSV file, for a spreadsheet or for expense tracking. It goes in `~/.claude/usage-reports/`, named by date, for example `usage-history-2026-12-18.csv`. Another export on the same day gets `-2`, so nothing is overwritten. A link on the History tab opens the last one.

The file has one row per day, project and model, for all 60 days kept, oldest first:

```
date,project,project_path,model,input_tokens,cached_tokens,output_tokens,total_tokens,cost_usd_estimate
2026-12-07,shop,/Users/you/code/shop,Haiku 5.5,40000,300000,2000,342000,0.8120
2026-12-07,shop,/Users/you/code/shop,Opus 5.5,120000,1080000,9000,1209000,12.4031
2026-12-07,shop,/Users/you/code/shop,Not split,5000,20000,500,25500,0.3100
```

- **Every session counts:** the file covers every session and project, including what other open sessions have saved, and this session's latest use.
- **Not split rows:** each day and project gets one for whatever its total has beyond what was counted by model: days before version 0.16.0, compaction, and other spend not tied to one model. Adding up any column gives the History tab's totals.
- **Models:** the same model with and without a date in its id is one row.
- **Skipped days:** days with no use have no rows.
- **Today:** its rows count what has been used so far.
- **No prompts column:** prompts are only counted per project and day, not per model, so a prompt count on each row would add up wrong.
- **Cost:** the figures are estimates at API prices, so the column is `cost_usd_estimate`.
- **Spreadsheets:** the file is UTF-8 with a byte-order mark, so Excel, Numbers and Google Sheets read non-English characters in project names correctly. Commas and quotes in folder names are quoted.

## Opening the pane

It opens when a session starts. Once you close it, it stays closed when the mod reloads, until you open it again. To open it again (or close it):

- Click the **Usage** chip beside the message box. It also shows your context %, and `⟳2` when two things are running in the background. You can turn the chip off on the Settings tab.
- Right-click in the conversation and choose **Open Usage pane**.
- Send `/usage-pane`.

Mods can't add buttons to the app's top bar or rows to its **+** pane menu, which lists only the app's own panes, so the chip is the closest one-click spot.

## Install

You need a Claude Code version that supports mods (hooks modules). Some parts appear only in the Claude desktop app's Code tab:
- the chip beside the message box
- the right-click row
- the task-list token counts

The pane and the transcript lines appear in the terminal too.

At the prompt of a Claude Code terminal session:

```text
/plugin install usage-pane --marketplace Jithu-SM/claude-usage-pane
```

Or from a shell:

```bash
claude plugin install usage-pane --marketplace Jithu-SM/claude-usage-pane
```

In the desktop app, `/plugin` doesn't run. Instead:

1. Click **+** next to the prompt box, then **Plugins**.
2. Choose **Add marketplace** and enter `Jithu-SM/claude-usage-pane`.
3. Choose **Add plugin**.

Installed at user scope, it loads in every new session.

### Update

To get the latest version, first refresh the marketplace so Claude Code sees the new release:

```bash
claude plugin marketplace update local-mods
```

Then update the mod, and start a new session:

```bash
claude plugin update usage-pane@local-mods
```

### Turn it off or remove it

```bash
claude plugin disable usage-pane@local-mods
```

```bash
claude plugin uninstall usage-pane@local-mods
```

### Coming from usage-band

Claude Code can't rename a mod you've installed, so moving to the new name takes one install and one uninstall. Your usage history and settings come with you.

First refresh the marketplace, so Claude Code sees the new name:

```bash
claude plugin marketplace update local-mods
```

Install the mod under its new name:

```bash
claude plugin install usage-pane@local-mods
```

Then remove the old one:

```bash
claude plugin uninstall usage-band@local-mods
```

In the desktop app, use **+** next to the prompt box, then **Plugins**: add **usage-pane** and remove **usage-band**.

Start a new session. The first time `usage-pane` starts, it reads what `usage-band` saved and brings over:
- your 7-day history, by project and by model
- your alert and display settings
- your History tab's Tokens or Cost and Projects or Models choices

A toast says when it has done so. The history is added to whatever `usage-pane` has counted since it started. A setting comes over only if you haven't changed it in `usage-pane` yet. Once it has found usage-band's data, it doesn't look again.

If you update `usage-band` instead, you get its last version, 1.0.0. It doesn't show the pane. It shows a toast each session pointing to the new name, and `/usage-band` prints the two commands above.

## Your data

- The mod sends nothing anywhere. It reads the figures Claude Code already has and makes no network requests of its own.
- Your usage history and settings are saved on your computer, in Claude Code's plugin store under `~/.claude/plugins/store/`.
- On its first start, the mod reads the file `usage-band` saved in that folder, if there is one, to bring your history and settings over. It reads nothing else there.
- Usage reports are saved only when you ask, in `~/.claude/usage-reports/`. They include the first line of each prompt, so check one before you share it.
- CSV exports are saved there too, only when you ask. They include each project's folder path.
- Costs are estimates at API list prices, not your bill. On a subscription, usage inside your plan isn't charged in dollars.

## Develop

Install it from a local clone instead, and Claude Code reads it straight from `usage-pane/`. After an edit, run `/reload-plugins` in a session or start a new one.

```bash
claude plugin validate usage-pane
```

```bash
claude plugin test usage-pane
```

If `claude` on your PATH is older than the desktop app's engine, tests for the chip beside the message box fail there. Run them with the app's bundled `claude` instead (under `~/Library/Application Support/Claude/claude-code/<version>/`).

To type-check, you first need the types Claude Code writes into `usage-pane/.claude-plugin/types/`. It writes them when it loads the mod from a development folder, so start one session like this:

```bash
claude --plugin-dir usage-pane
```

Then type-check with:

```bash
npx -p typescript tsc -p usage-pane
```

For a release, raise `version` in `usage-pane/.claude-plugin/plugin.json` and the version line at the top of this README. Then add an entry to [CHANGELOG.md](CHANGELOG.md).

`usage-band/` holds the old name's last version, which only points to `usage-pane`. It stays in the marketplace so existing installs can update and be told about the new name.
