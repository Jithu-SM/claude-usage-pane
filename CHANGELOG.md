# Changelog

All notable changes to the `usage-pane` mod (called `usage-band` before 1.0.0). Versions follow [semantic versioning](https://semver.org).

## [2.0.0] - 2026-12-22

A redesign of the pane, to be quicker to read. Every figure, alert, reminder, budget, report and export is still there; some have moved.

### Added

- **A status line under the tabs**, on every tab and at the top of the minimized pane. It names the one thing that most needs you: a plan limit set to run out before it resets, the context near auto-compact (with a **Compact now** button), a budget past 80%, a limit past your warning level, or the prompt cache about to expire while you're idle. Otherwise it says "All clear", with where your pace takes the 5-hour limit.
- **Cards** around each block on the desktop app, VS Code and mobile. The terminal keeps plain sections, where a border would cost columns.

### Changed

- **Now tab, shorter.** The budget is one line under the plan limits until a budget is half used. Last prompt and Session are merged into one **This session** card, in plain words ("read 314k (99% cached) · wrote 1.3k"), with the model name. The session's totals and cost by model are behind **Details**. A weekly limit more than a day from its reset says the day and time ("resets Mon 09:00").
- **Context tab.** **In context now** and **Whole session** are buttons. Auto-compact on or off, the compaction window and **Compact now** moved here from Settings, beside what compacting would clear.
- **History tab.** **Tokens** and **Cost**, and **Projects** and **Models**, are one row of buttons above the chart, in place of two dropdowns below it.
- **Settings tab, one section at a time**: **Alerts**, **Reminders**, **Budgets** or **Display**, and the pane remembers which. Settings that are on or off are switches that flip with one press. Help text is down to a line each.
- **Wording.** Headings are in sentence case. "What's filling it" is **What's in it**, and **Save usage report** is **Save report**.
- **Screen readers** hear which button in a row is selected, and switches as "Sound: on" or "Sound: off".

## [1.7.38] - 2026-12-21

### Fixed

- **"Infinity%" with a window not yet known.** Where auto-compact runs was worked out in six places, and four of them didn't check for a zero-sized window. A host that reported one before its first reply could show "compacts at Infinity%" and leave the bar's colour unset. It's now worked out in one place that checks.

## [1.7.37] - 2026-12-21

### Fixed

- **Sessions replaced each other's cache reminders.** In the desktop app, every session booked its cache reminder under the same name. A second session's reminder replaced the first's, and a reply in one session took back the other's, so one session's cache could expire unannounced. Each session's reminder now has its own name, as its cache is its own.

## [1.7.36] - 2026-12-21

### Fixed

- **A broken file link when a folder name had `#` or `?`.** The link to a saved report or CSV export left `#` and `?` as they were, so a folder such as "C# notes" cut the link short at the `#`. Each folder name in the link is now encoded whole.

## [1.7.35] - 2026-12-21

### Fixed

- **The usage-band import could run twice at once.** Bringing over what the mod saved as usage-band checked a mark, then added the old history to the new. Two sessions starting together could both find the mark unset and both add it, doubling those days. This couldn't happen with today's marks; it only mattered if the import ever ran again. A session now claims the import before running it. A claim that never finishes is taken back, or expires after ten minutes, so a later start looks again.

## [1.7.34] - 2026-12-21

### Fixed

- **A reply's end without its lists could clear the Background section.** At the end of each reply, the pane checks its background tasks and wake-ups against the lists the engine sends. If the event left either list out, as an older or different host might, the pane took that as empty. It then marked every running task finished and dropped every wake-up. A list the event leaves out now changes nothing.

## [1.7.33] - 2026-12-21

### Fixed

- **The pane came back after a reload.** The pane opens as a session starts, and a mod reload starts the session's hooks again. So a pane you had closed reopened whenever the mod reloaded, for example after an update. A pane you close now stays closed until you open it again.

## [1.7.32] - 2026-12-21

### Fixed

- **A workflow's token count took in compactions.** A workflow's agents run in loops no agent list names, and so does the engine's compaction summarizer. A compaction while a workflow ran added the summarizer's tokens to the workflow's "agents used" figure. A loop first seen during a compaction is now left out, unless it keeps working after the compaction ends.

## [1.7.31] - 2026-12-21

### Fixed

- **A reply's end could wipe the next prompt's live figures.** If the next prompt started before the previous reply's end was handled, that end cleared the running prompt. This Prompt then showed nothing while the new prompt ran, and its tokens weren't counted until it ended. A reply's end now clears only its own prompt.

## [1.7.30] - 2026-12-21

### Fixed

- **Windows paths weren't shortened.** On Windows, the Context tab, Whole session and reports showed every file with its full path, such as `C:\Users\me\code\shop\src\cart.ts`, and never shortened the home folder to `~`. The History tab and budgets named a project by its whole path, not its folder. Paths now shorten against the project and home folder with either slash and in any case, and a project's name is its last folder.

## [1.7.29] - 2026-12-21

### Fixed

- **A grown `@` file wasn't measured again in the desktop app.** The big-prompt check remembers the size of each file a prompt names after an `@`. In the terminal, that memory clears when the prompt box empties. The desktop app's box is its own, so there the sizes stayed until the mod reloaded. A file that had grown since was still measured at its old size. The sizes now clear each time a prompt is sent.

## [1.7.28] - 2026-12-21

### Fixed

- **Whole session counted calls that weren't in the conversation.** The big-prompt "Ask first" question, and tool calls other mods make, were counted as tool use in the conversation, although none of them is in the context. Whole session, its report section and the session's tool totals now count only the model's own calls.

## [1.7.27] - 2026-12-21

### Fixed

- **The status line could cut your command's last rows.** In fullscreen, the status line gets fewer rows while a task list or a notice needs them. Your status line command's output is shown whole while it's passed on unchanged. Once the mod added its figures, the output was cut to the rows left, so its last rows disappeared. When the output is taller than the rows it has, the mod now leaves it as it is.

## [1.7.26] - 2026-12-21

### Fixed

- **A prompt's cost included other prompts' agents.** A prompt's cost was the whole rise in the session's estimate while it ran. That rise included what background agents from earlier prompts spent meanwhile. The Last prompt figure, the transcript line, the report and the costly-prompt alert could all blame a short prompt for an agent's work. A prompt's cost now leaves out agents that were already at work when it started. It keeps the subagents it started itself.

## [1.7.25] - 2026-12-21

### Fixed

- **The forecast alert could fire twice in one window.** It re-armed whenever the run-out time moved past the reset, for example after a quiet stretch. When the pace picked up again, it fired a second time in the same window. Since v1.7.24 the shared claim stopped the repeat. Now the alert simply fires once per window: a new window, or a change to its setting, re-arms it.

## [1.7.24] - 2026-12-21

### Fixed

- **Plan-limit and forecast alerts in every open session.** The plan limits are shared by all your sessions, but each open session raised its own alert when a limit passed the level or the forecast came due. With three sessions open, you got three alerts. Now the first session to see it claims the alert in the shared store, once per limit window, as budget alerts and reset reminders already were.

## [1.7.23] - 2026-12-21

### Fixed

- **An alert could fire twice.** When two checks ran at the same moment, such as a reply's end and a usage reading, each found the context, plan-limit or forecast alert not yet raised, and both raised it. Each check now decides inside the same write that marks the alert raised, so only one of them can.

## [1.7.22] - 2026-12-21

### Fixed

- **Windows notifications with curly quotes.** PowerShell also ends a single-quoted string at a curly quote (‘ ’ ‚ ‛). A notification whose text had one, such as a prompt pasted from a document, broke the script and was never shown. Each is now doubled, as straight quotes already were.

## [1.7.21] - 2026-12-21

### Fixed

- **A cache reminder that never came.** With the cache reminder on "When I've left" and "As notifications" off, the reminder did nothing at all when it was due. As the setting says, reminders are now pop-ups in the session when notifications are off, this one included.

## [1.7.20] - 2026-12-21

### Fixed

- **The reset reminder kept an old "As notifications" setting.** In a terminal, the plan-limit reset reminder used the setting it had when it was armed. Turning "As notifications" off afterwards still sent a system notification at the reset. The setting is now read when the reminder is due.

## [1.7.19] - 2026-12-21

### Fixed

- **"0 requests" after a reload, and "Context 0%" before a figure.** A prompt that was running when the mod reloaded is rebuilt from the turn's total at its end. It said "0 requests", although its requests weren't counted. It now leaves the count out, in the pane and in reports. The minimized widget said "Context 0%" before the first reply measured the context, where the pane says "—". It now says "—" too.

## [1.7.18] - 2026-12-21

### Fixed

- **The Context tab mixed two windows.** Its "88.2k of 400k" counts against the compaction window, but "compacts at N%" beside it was a share of the model's window. With a 1M model and a 400k compaction window, it said "compacts at 37%" where auto-compact sits at 92% of what's shown. It now gives the share of the same window. The Now tab still measures against the model's window, as its bar does.

## [1.7.17] - 2026-12-21

### Fixed

- **Counts stopped at what the lists keep.** The alerts heading stopped at "5 this session", however many alerts were raised. The agents line stopped at "50 agents this session". Past 50, the oldest agents dropped out of the session's agent cost, the By model split and the report. Each prompt's cost could also come out too high when one dropped while the prompt ran. Agents past the list's length now fold into one entry. It keeps their count, tokens, cost and models, so every total still includes them. The alerts heading counts every alert raised.

## [1.7.16] - 2026-12-21

### Fixed

- **History bars out of line.** With the History tab on cost, a day of $10 or more ("~$12.34") was wider than its column. That day's bar started one cell further right and ran one cell past the pane's edge. The column now fits the widest figure.

## [1.7.15] - 2026-12-21

### Fixed

- **`/loop` wake-ups were garbled after a reply.** At the end of each reply, the pane checks its wake-ups against the list the engine keeps. That list names a ScheduleWakeup (`/loop`) under an id and prompt of its own, so the wake-up lost its reason and time. It showed the raw loop prompt with a date in place of "in 4m". Stopping the loop then left it on the list until the next reply. The pane now recognises the loop's entry and keeps its reason and time.

## [1.7.14] - 2026-12-21

### Fixed

- **Screen readers heard symbols for background tasks.** In screen reader mode, agents spelled out their status, but shells, monitors and workflows still read "▸" or "✓", wake-ups read "◷", and a finished task had no status word at all. Each now starts with its status in words, for example "completed: Shell Run tests" or "scheduled: in 4m".

## [1.7.13] - 2026-12-21

### Fixed

- **"Cache warm" after the cache expired.** The Session block kept saying "Cache warm" after the cache's expiry time passed, until the next reply measured it again. It now reads "Cache cold" once the expiry passes with no reply since.

## [1.7.12] - 2026-12-21

### Fixed

- **Figures rounded up past their unit.** Token counts from 999,500 to 999,999 showed as "1000k", not "1M", and costs just under $100 as "$100.00". Forecast times of 23h 58m read "24h", not "1d". The figures are now rounded before the unit is chosen.

## [1.7.11] - 2026-12-21

### Fixed

- **Older model names were misread.** A dated id with a single version number, such as `claude-opus-4-20250514`, showed as "Opus 4.20250514", and as a separate row from `claude-opus-4`. This affected By model, the History split by model, the recap, the CSV export and reports. It now reads "Opus 4".

## [1.7.10] - 2026-12-21

### Fixed

- **The pane could think it was closed while on screen.** When the pane was drawn after it opened, because the desktop app attached after the session started or a narrow terminal was widened, its "open" flag stayed off. The Context tab then stopped refreshing, the History tab stopped reading other sessions' usage, and the chip and right-click menu showed it closed: "Open Usage pane" closed it. The flag now follows whether the pane is on screen, checked every 5 seconds.

## [1.7.9] - 2026-12-21

### Fixed

- **A day's cost could be counted twice.** The history counts the session's cost estimate as it rises, and took any lower figure to mean the conversation had started over, so it added the whole figure again. A cost reading that landed late did that. So did `/resume` inside a running session, which also counted the resumed conversation's earlier cost. Either one inflated the History tab, the CSV export and budgets, and could fire a budget alert. A slightly lower reading now adds nothing. After `/clear` or a resume, the cost counts on from the new conversation's first reading.

## [1.7.8] - 2026-12-21

### Fixed

- **Session figures after a resume or `/clear`.** The prompt count, tokens, last prompt and cost by model were held only while the session ran. After a resume or an app restart, the Session line said "0 prompts · 0 in · 0 out" beside the whole session's cost, and the report said "No prompts yet". After `/clear`, the old prompts and tokens stayed while the cost started over. These figures now stay with the conversation: a resume or a fork brings them back, and `/clear` starts them over. A resumed session's report says its earlier prompts aren't listed.

## [1.7.7] - 2026-12-21

### Fixed

- **A setting saved in one session erased what another had saved.** Each session read the settings once, when it started, and every change wrote its whole copy back. A daily budget set in one session disappeared when another set a weekly one, and the same went for alert and display settings. Other sessions also kept alerting and reminding by their old copy. A change is now applied to what's saved at that moment, and each session takes up other sessions' changes at its next prompt or when its Settings tab opens.

## [1.7.6] - 2026-12-21

### Fixed

- **The model name didn't follow `/model`.** The name under the context bar, and in usage reports, was read only when the session started, so after `/model` it still showed the old model. It's now read again after each reply and when the model setting changes.

## [1.7.5] - 2026-12-21

### Fixed

- **Teammates could show as running forever.** The engine drops a teammate from its agent list as it ends. If that happened between two of the pane's 5-second checks, it stayed "running" for the rest of the session: in the Background section, the minimized pane and the chip's ⟳ count. An agent dropped before it was seen to finish is now marked done then. Idle teammates, which wait for a message, no longer count as running.

## [1.7.4] - 2026-12-21

### Fixed

- **A failed CronCreate blanked the pane.** When CronCreate failed, for example on an invalid schedule, its error text was read as a wake-up with no schedule. Drawing that threw, so the whole pane went blank until the reply ended. A failed ScheduleWakeup also added a wake-up that didn't exist, and a failed TaskStop marked its task killed. Failed and refused calls of these tools, and of Bash, Monitor, Workflow and CronDelete, now change nothing.

## [1.7.3] - 2026-12-21

### Fixed

- **Forecast after a reset.** Once a limit's reset time had passed, the pane, the minimized pane and the report kept forecasting from the old window, for example "runs out in about 1h 50m" for a window that was already over. Until the next reply brings a new reading, the row now says when it reset, with no forecast and no warning colour. The minimized pane says "5-hour reset", the status line `5h reset`, and the report "then it reset".

## [1.7.2] - 2026-12-21

### Fixed

- **Forecast after a gap ran out too soon.** A session reads the limits only when it gets a reply. When it had none for a while, for example while another session used the limit, the whole rise since its last reading was taken as the last hour's (or day's). 40% at 13:00 and 75% at 15:00 said "runs out in 43m" when the real pace gives about 86m, and could fire a false alert. The pace now runs from the last reading in that case. Each reading also keeps when the figure was last seen, so a rise that really came within the hour still counts as the last hour's.

## [1.7.1] - 2026-12-21

### Fixed

- **Weekly forecast ran out far too soon.** It took a busy stretch, such as 2 points in 10 minutes, as the pace for the rest of the week, as if you worked around the clock. A weekly limit's pace is now the average since the week opened, or the rise over the last full day once a session has watched one. There's no forecast in the week's first day. The 5-hour limit is unchanged.

## [1.7.0] - 2026-12-21

### Added

- **Whole session view** in the Context tab. Switch **Show** to **Whole session** to see which tools and files cost the most over the whole session, including what compaction has since cleared.
  - Each tool call is counted as it finishes, since Claude Code lets mods read only the conversation since the last compaction.
  - Entries a compaction cleared are dimmed. Subagents' own tool use gets one line of its own.
  - The count is kept with the conversation, so it survives a reload, a resume and a fork.
- The usage report has a **Tool use over the whole session** section.

## [1.6.0] - 2026-12-21

### Added

- **Big prompt warning.** When a prompt carries a large paste or file, a heads-up says what it adds: `This prompt adds ~45k tokens, 11% of the context: 73% → 84%. Auto-compact is close (92%).`
  - In the terminal it's a row above the prompt box while you type, counting typed text, short pastes and files named with `@` (by their size on disk). It turns red when the prompt would pass auto-compact.
  - Long pastes, which the terminal shows as `[Pasted text #1 +245 lines]`, are hidden from mods until Enter. They get a pop-up as the prompt is sent, at their real size. So does every big prompt in the desktop app, which shows mods no draft.
  - Tokens are estimated at about 3.5 characters each.
- **Big prompts** setting in Settings → Alerts: **Warn** (default), **Ask first** or **Off**. **Ask first** holds a big prompt at Enter for **Send** or **Don't send**, with long pastes counted. **Don't send** (or closing the question) copies the prompt to the clipboard. **Warn from** sets the size: 5%, 10% or 20% of the context window.

## [1.5.0] - 2026-12-18

### Added

- **Export the history as CSV.** Send `/usage-export`, or press **Export as CSV** on the History tab, to save all 60 days of usage to `~/.claude/usage-reports/usage-history-<date>.csv`, for a spreadsheet or expense tracking.
  - One row per day, project and model, with input, cached, output and total tokens and the cost estimate.
  - A **Not split** row per day and project covers what wasn't counted by model, so the columns add up to the History tab's totals.
  - The file includes every session's usage, this session's latest included. It's UTF-8 with a byte-order mark so spreadsheets read names correctly.
  - Each export is a new file. A link on the History tab opens the last one.

## [1.4.0] - 2026-12-16

### Added

- **Status line entry.** The terminal's status line shows the context and the 5-hour limit, with the time until it resets: `Context 42% · 5h limit 31% · resets in 2h 10m`. It's meant for people who never open the pane.
  - Figures turn amber and red at the warning levels set under Display.
  - The weekly limit joins once it reaches its amber level.
  - The line shortens in a narrow terminal.
  - With a `statusLine` command in your settings, the figures go at the end of its output instead of replacing it. A status line set by your organization keeps its place, with the figures underneath.
- A **Status line entry** switch under Settings → Display, on by default.

## [1.3.0] - 2026-12-14

### Added

- **Weekly recap.** The first session you open in a new week shows last week in one line: tokens and cost compared with the week before, the busiest project and the most-used model. It shows once a week, however many sessions are open, and there's no line after a week with no use.
- A **Last week** section on the History tab gives the full version: tokens, cost and prompts against the week before, plus the busiest project and top model with their shares. They're ranked by what **Bars show** is set to.
- A **Weekly recap line** switch under Settings → Display, on by default.

## [1.2.1] - 2026-12-14

### Fixed

- **Notifications now arrive on macOS, Windows and Linux.** The Claude desktop app doesn't take notifications from mods ("no-surface"), so 1.2.0's reminders never became notifications there. Now, when Claude Code can't show one (in the desktop app, or where a terminal only rings its bell), the mod uses the system's own notifier:
  - macOS: `osascript`
  - Windows (and WSL): a toast through Windows PowerShell
  - Linux: `notify-send`

  This covers the alerts' System notification switch as well as reminders.
- A cache reminder set to "When I've left" no longer goes missing in the desktop app. 1.2.0 treated it as booked with the app even when the app hadn't taken it. If nothing can send it, it shows as a pop-up.
- **Test notification** says how it went ("through macOS", "through the Claude app") or why it couldn't, for example notifications turned off in Claude Code or `notify-send` not installed.
- Notifications turned off in Claude Code's settings stay off, and a session on a hosted server sends no system notifications.

## [1.2.0] - 2026-12-11

### Added

- **Reminders**, sent as system notifications, in a new Reminders section on the Settings tab:
  - **Plan limit resets:** a notification when a 5-hour or weekly limit that passed 75%, 90% (the default) or 100% resets. In the desktop app it's booked for the reset time, so it arrives on time even if the session has closed, while the app is open. One per reset, however many sessions are open.
  - **Cache about to expire:** a notification 1 minute before a 5-minute prompt cache expires, or 5 minutes before a 1-hour one, while nothing is running and the context holds at least 20k tokens. **When I've left** (the default) is dropped if you're back in the session first; **Always** also pops up in the session.
  - **As notifications** (on by default) and a **Test notification** button.
- Reminders use the alert sound and show in the recent alerts list, and in the usage report, with a ⏰ mark.

## [1.1.0] - 2026-12-11

### Added

- **Daily and weekly budgets**, in cost or in tokens, set on the Settings tab:
  - one budget across all projects, one for the project the session is in, or both
  - amounts from $1 to $50 a day and $5 to $250 a week, or 1M to 100M tokens a day and 5M to 500M a week
  - switching between cost and tokens keeps each measure's amounts
- A **Budget** block on the Now tab: a bar for each budget, with how much is used and left. Bars turn amber at 80% and red at 100%. The figures count every session and project, from the usage history.
- Budget alerts at 80% and 100%, once per budget each day or week, even with several sessions open. They use your alert sound and notification settings.
- The usage report's Summary lists each budget and how much of it is used.

## [1.0.1] - 2026-12-11

### Fixed

- **Bringing over what usage-band saved now finds the right file.** 1.0.0 worked out which marketplace the mod came from by its folder. A marketplace in a local folder loads its mods from that folder, so the folder named no marketplace, and the import found nothing or the wrong copy. The mod now learns its marketplace from its own store file.
- The history and history by model are added to what `usage-pane` has counted since it started, day by day, instead of being skipped once it has its own.
- A 1.0.0 start that found nothing looks again.

## [1.0.0] - 2026-12-10

### Changed

- **Renamed `usage-pane`**, to match the repository, the `/usage-pane` command and the pane it adds. The old name came from version 0.1.0, when the mod was a band above the message box.
  - Install it as `usage-pane@local-mods`, and update, disable or remove it under that name.
  - The mod's folder in the repository is now `usage-pane/`.

### Added

- **Brings over what usage-band saved.** Claude Code keeps each mod's saved data under the mod's name, so on its first start `usage-pane` reads usage-band's store file and copies over:
  - the history, by project and by model
  - the alert and display settings
  - the Bars show and Split by choices

  It fills in only what's missing, looks only once, and shows a toast when it has brought something over.
- **A last `usage-band` 1.0.0** stays in the marketplace, so updating under the old name still works. It doesn't show the pane. It shows a toast each session pointing to `usage-pane`, and `/usage-band` prints the commands that move you over. See [Coming from usage-band](README.md#coming-from-usage-band).

## [0.16.0] - 2026-12-10

### Added

- **Split by** on the History tab switches each day's bar between projects and models. The list under the chart then gives each model's share of the week, with its tokens and cost.
  - Model costs follow the same rules as the Session section's **By model** list.
  - A grey **Not split** part covers days before this version, compaction, and other spend not tied to one model, so each day adds up to the same total as by project.
- Usage by model is saved under its own key (`historyModels`), by day, project and model. It's merged across sessions and kept for 60 days. A session still running an older version can't erase it.
- The **Split by** choice is saved for every session.

## [0.15.0] - 2026-12-09

### Added

- **Cost by model** in the pane's Session section: the session's cost split by the model that answered, with each model's share, tokens, and whether it ran the main conversation or agents.
  - The dollars are Claude Code's own estimate, the one `/cost` totals, split by where they went. Agents count at their own cost. Prompts count at their rise in the estimate, less what agents added meanwhile.
  - Anything else, such as compaction or other mods' model calls, shows as **Not split**, so the rows add up to the session total.
  - A note appears when the estimate includes a model with no known price.
- The usage report has a **Cost by model** table.
- Each subagent in the Background list, and in the report, shows the model that answered it.

## [0.14.0] - 2026-12-09

### Added

- **Usage report:** `/usage-report`, or **Save usage report** in the pane's Session section, saves a Markdown summary of the session to `~/.claude/usage-reports/`. It includes:
  - the cost estimate, tokens, context and plan limits
  - the costliest prompts, and a table of every prompt
  - subagents and background work
  - what fills the context, and recent alerts
- After saving, a link in the pane opens the report.
- Each prompt's first line is now kept, so the report can show it.

## [0.13.0] - 2026-12-09

### Added

- A **Display** section on the Settings tab:
  - **Usage lines in the transcript** turns off the line under each prompt and on finished task notices.
  - **Usage chip by the message box** turns off the chip.
  - **Context bar warns** and **Plan limit bars warn** set where each bar turns amber, then red. They also set the chip's colour and when **Compact now** shows on the Now tab.
- These choices are saved for every session, like the alert settings.

## [0.12.0] - 2026-12-07

### Added

- A **Context** tab that shows what fills the context:
  - The /context categories, with messages split into tool use, Claude's replies, your messages and attachments.
  - Every tool call and result still in the conversation, heaviest first: file reads, command output, searches, web pages, subagent reports and MCP results. Calls on the same file or command are grouped, for example "Read src/cart.ts ×3".
  - A **Compact now** button, with how much of the context is tool use.
- The tab reads the live conversation, so after a compaction or a rewind it lists only what's still there. While it's open, it measures again every 10 seconds and after each reply.

### Changed

- **What's filling it** on the Now tab opens the Context tab. It replaces **Show breakdown**.
- History and Settings move to keys 3 and 4.

## [0.11.0] - 2026-12-07

### Changed

- The Usage pane is now split into three tabs: **Now** for live figures, **History** for the 7-day chart, and **Settings** for auto-compact and alerts. Press 1, 2 or 3 to switch.
- The Now tab fits on one screen:
  - The context breakdown is folded behind **Show breakdown**.
  - The prompt and session figures take two lines each.
  - The Background section appears only while there's background work.
- Plan limit forecasts are shorter: "⚠ At this pace it runs out in about 1h 20m", or "on pace for about 64%" after the reset time.
- The model shows as a name, for example "Opus 5.5".

### Added

- A **Compact now** button under the context bar when the context is getting full.
- Screen reader mode support: bars, sparklines and chart blocks are left out because the figures beside them say the same, statuses are spelled out, and the selected tab is announced.

## [0.10.0] - 2026-12-07

### Added

- **Limit forecast** under each plan limit in the pane, for example "At this pace you'll hit the 5-hour limit in about 1h 20m". When you'd stay under, it says roughly where you'll be at the reset.
  - The pace is how fast the limit rose over the last hour, or the last day for the weekly limit.
  - Until a session has watched long enough, the pace is the average since the window opened.
- The minimized pane shows how long until a limit runs out.
- A forecast alert, set in the Alerts section: it warns once per window when, at this pace, a limit will run out within 30 minutes, 1 hour or 2 hours (default 1 hour).
- The plan limit alert now says when the limit will run out at this pace.

## [0.9.0] - 2026-12-04

### Added

- **History** section in the Usage pane: a bar chart of the last 7 days, one bar per day, split into a colour for each project.
  - A **Bars show** switch picks tokens or cost, and your choice is remembered.
  - A list under the chart gives each project's share of the week, with its tokens and cost. The project you're in is shown in bold.
  - Today's bar updates live while you work.
- Every session adds what it uses to a shared history, including its subagents and background work. The history is saved on your computer and kept for 60 days.
- Sessions that save at the same moment are merged, so no session's usage is lost.
- A worktree counts as its repository.

The history starts when you install this version. Earlier days stay empty.

## [0.8.0] - 2026-12-04

### Added

- **Alerts**: a pop-up and a short chime when usage passes a level you choose.
  - Context fills past 70, 80 or 90% (default 80%). The alert says where auto-compact will kick in.
  - A 5-hour or weekly plan limit passes 75, 90 or 95% (default 90%). The alert says when it resets.
  - A single prompt costs more than $0.50, $1, $2 or $5 (default $1).
- Each alert fires once and re-arms when the figure drops back, for example after compacting or when a limit resets.
- The **Alerts** section in the pane holds the settings, an optional system notification, the last few alerts and a **Test alert** button. Settings are saved for every session.

## [0.7.0] - 2026-12-04

### Added

- Token usage for each background shell, monitor and workflow in the pane:
  - a shell's output size in tokens, estimated at 4 characters per token
  - how many notices a task sent
  - the tokens and cost of the replies Claude wrote to handle its notices, split evenly when one reply handles several tasks
  - for a workflow, the tokens its own agents used
- A finished background task's notification in the transcript shows the same usage line.

## [0.6.1] - 2026-12-04

### Fixed

- Background shells, monitors, workflows and wake-ups no longer go missing when another plugin skips the mod's end-of-reply hook. They're now tracked from the tool calls that start and stop them, and from their finished notices.

### Added

- Finished tasks show how long they took.
- Wake-ups show when they fire next.

## [0.6.0] - 2026-12-04

### Added

- **Background** section in the pane.
  - Each subagent is listed live, with its status, time running, tokens, share of its context window, cost, a sparkline of its token growth and what it's doing now.
  - Background shells, monitors, workflows and scheduled wake-ups are listed too, with a total for the session's agents.
- The Usage chip shows how many things are running in the background, for example `⟳2`.
- A finished subagent's notification in the transcript shows the tokens and cost it used.

## [0.5.0] - 2026-12-03

First public release.

### Added

- A dim usage line under each prompt's reply in the transcript, with input and cached tokens, output, requests, context growth, time and cost.

The release also includes everything built before it:

- A docked **Usage** pane with:
  - the context fill and its breakdown
  - live tokens for the running prompt, then the last prompt
  - session totals with a cost estimate
  - plan limits with reset times
  - auto-compact controls
- Tokens and cost on each task in the app's task list.
- Three ways to open the pane: the **Usage** chip beside the message box, a right-click menu row, and `/usage-pane`.

### Earlier versions (not published)

- **0.4.0:** the Usage chip and the right-click menu row.
- **0.3.0:** the side pane replaced the row above the message box. It added live prompt tokens, auto-compact controls and task token counts.
- **0.2.0:** a restyled row.
- **0.1.0:** a row above the message box with context fill, the last prompt's tokens and plan limits.

[2.0.0]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.7.38...v2.0.0
[1.7.38]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.7.37...v1.7.38
[1.7.37]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.7.36...v1.7.37
[1.7.36]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.7.35...v1.7.36
[1.7.35]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.7.34...v1.7.35
[1.7.34]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.7.33...v1.7.34
[1.7.33]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.7.32...v1.7.33
[1.7.32]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.7.31...v1.7.32
[1.7.31]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.7.30...v1.7.31
[1.7.30]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.7.29...v1.7.30
[1.7.29]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.7.28...v1.7.29
[1.7.28]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.7.27...v1.7.28
[1.7.27]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.7.26...v1.7.27
[1.7.26]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.7.25...v1.7.26
[1.7.25]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.7.24...v1.7.25
[1.7.24]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.7.23...v1.7.24
[1.7.23]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.7.22...v1.7.23
[1.7.22]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.7.21...v1.7.22
[1.7.21]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.7.20...v1.7.21
[1.7.20]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.7.19...v1.7.20
[1.7.19]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.7.18...v1.7.19
[1.7.18]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.7.17...v1.7.18
[1.7.17]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.7.16...v1.7.17
[1.7.16]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.7.15...v1.7.16
[1.7.15]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.7.14...v1.7.15
[1.7.14]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.7.13...v1.7.14
[1.7.13]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.7.12...v1.7.13
[1.7.12]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.7.11...v1.7.12
[1.7.11]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.7.10...v1.7.11
[1.7.10]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.7.9...v1.7.10
[1.7.9]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.7.8...v1.7.9
[1.7.8]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.7.7...v1.7.8
[1.7.7]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.7.6...v1.7.7
[1.7.6]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.7.5...v1.7.6
[1.7.5]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.7.4...v1.7.5
[1.7.4]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.7.3...v1.7.4
[1.7.3]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.7.2...v1.7.3
[1.7.2]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.7.1...v1.7.2
[1.7.1]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.7.0...v1.7.1
[1.7.0]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.6.0...v1.7.0
[1.6.0]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.5.0...v1.6.0
[1.5.0]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.4.0...v1.5.0
[1.4.0]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.3.0...v1.4.0
[1.3.0]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.2.1...v1.3.0
[1.2.1]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.2.0...v1.2.1
[1.2.0]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.0.1...v1.1.0
[1.0.1]: https://github.com/Jithu-SM/claude-usage-pane/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/Jithu-SM/claude-usage-pane/compare/v0.16.0...v1.0.0
[0.16.0]: https://github.com/Jithu-SM/claude-usage-pane/compare/v0.15.0...v0.16.0
[0.15.0]: https://github.com/Jithu-SM/claude-usage-pane/compare/v0.14.0...v0.15.0
[0.14.0]: https://github.com/Jithu-SM/claude-usage-pane/compare/v0.13.0...v0.14.0
[0.13.0]: https://github.com/Jithu-SM/claude-usage-pane/compare/v0.12.0...v0.13.0
[0.12.0]: https://github.com/Jithu-SM/claude-usage-pane/compare/v0.11.0...v0.12.0
[0.11.0]: https://github.com/Jithu-SM/claude-usage-pane/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/Jithu-SM/claude-usage-pane/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/Jithu-SM/claude-usage-pane/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/Jithu-SM/claude-usage-pane/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/Jithu-SM/claude-usage-pane/compare/v0.6.1...v0.7.0
[0.6.1]: https://github.com/Jithu-SM/claude-usage-pane/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/Jithu-SM/claude-usage-pane/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/Jithu-SM/claude-usage-pane/releases/tag/v0.5.0
