import { expect, mock, test } from 'claude-code/testing'
import type { Engine, MockClock } from 'claude-code/testing'
import type { AgentInfo, ConfigRow, On, SessionContextBreakdown, SessionUsage, TurnUsage } from 'claude-code'

import { fitLabel, shortPath, targetOf, toolName } from '../hooks/contents'
import { compact, compactPercentOf, dayKey, dayTime, modelLabel, projectName, snippet, usd } from '../hooks/format'
import { budgetsOf, periodDays, weekStartKey, withBudget } from '../hooks/budget'
import { base64Utf16le, systemNotifyCommand, toastScript } from '../hooks/notify'
import { changeText, hasUseBefore, recapLine, recapOf, weekKeys, weekLabel } from '../hooks/recap'
import { statusParts, visibleWidth, withCommandOutput } from '../hooks/statusline'
import { csvField, csvText, exportFileName, historyRows } from '../hooks/csv'
import { bigPromptOf, draftChars, draftWarning, mentionsIn, tokensOfChars } from '../hooks/bigprompt'
import { TARGETS_KEPT, callTokens, compacted, emptyTally, withAgentCall, withCall } from '../hooks/sessiontools'
import { aboutDuration, forecastOf, trackReading } from '../hooks/forecast'
import { fileUrl, reportFileName, reportText, reportsDir } from '../hooks/report'
import { marketplaceOf, marketplaceOfStoreFile, mergeSum, shouldCarryOver, storeFileOf } from '../hooks/handover'
import { addPrompt, agentCount, agentModelName, foldEarlier, mainCostOf, modelBreakdown, NO_MAIN_MODELS, splitCost, usedBy } from '../hooks/models'
import type { BgAgent, PromptUsage } from '../types'

const SURFACES = ['terminal', 'desktop'] as const

function paneProps(placement: 'dock' | 'widget' = 'dock') {
  return {
    title: 'Usage',
    isFocused: false,
    bodyColumns: 44,
    placement,
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  } as const
}

function usage(tokens: number, costUsd = 3.2, window = 400_000): SessionUsage {
  return {
    startedAt: Date.now() - 2 * 3_600_000,
    context: {
      tokens,
      window,
      percent: Math.round((tokens / window) * 100),
      breakdown: {
        isAutoCompactEnabled: true,
        autoCompactThreshold: 368_000,
        totalTokens: tokens,
        rawMaxTokens: 400_000,
        // The Messages row by kind; Bash's estimate is twice what its text alone suggests.
        messageBreakdown: {
          toolCallTokens: 1_000,
          toolResultTokens: 16_148,
          assistantMessageTokens: 6_000,
          userMessageTokens: 1_246,
          attachmentTokens: 3_000,
          redirectedContextTokens: 0,
          unattributedTokens: 0,
          toolCallsByType: [{ name: 'Bash', callTokens: 10, resultTokens: 3_990 }],
          attachmentsByType: [],
        },
        categories: [
          { id: 'messages', name: 'Messages', tokens: 27_394, isDeferred: false },
          { id: 'system_tools', name: 'System tools', tokens: 21_164, isDeferred: false },
          { id: 'free_space', name: 'Free space', tokens: 280_000, isDeferred: false },
          { id: 'autocompact_buffer', name: 'Autocompact buffer', tokens: 32_000, isDeferred: false },
          { id: 'mcp_tools_deferred', name: 'MCP tools (deferred)', tokens: 9_000, isDeferred: true },
        ],
      } as unknown as SessionContextBreakdown,
    },
    rateLimits: [
      { kind: 'five_hour', percentUsed: 5, resetsAt: new Date(Date.now() + 3 * 3_600_000).toISOString() },
      { kind: 'seven_day', percentUsed: 31 },
    ],
    cost: { usd: costUsd },
    promptCache: { isWarm: true, ttl: '1h', expiresAt: Date.now() + 240_000 },
  }
}

const CONFIG = [
  { key: 'autoCompact', label: 'Auto-compact', kind: 'boolean', value: true, isLocked: false },
  {
    key: 'autoCompactWindow',
    label: 'Auto-compact window',
    kind: 'enum',
    value: 'auto',
    options: ['auto', '200000', '400000'],
    isLocked: false,
  },
] as unknown as ConfigRow[]

const EXPLORER = {
  id: 'a1',
  description: 'Explore the codebase',
  type: 'Explore',
  status: 'running',
  kind: 'local_agent',
  taskStatus: 'running',
  label: 'Reading hooks/register.tsx',
  startTime: Date.now() - 130_000,
  cwd: '/tmp',
  model: 'claude-sonnet-5-5',
  contextWindowSize: 200_000,
  tokenCount: 45_200,
  tokenSamples: [10_000, 20_000, 30_000, 45_200],
  cost: { usd: 0.12 },
  hasRow: true,
} as unknown as AgentInfo

const STOP_WITH_WORK = {
  stop_hook_active: false,
  background_tasks: [
    { id: 'b1', type: 'shell', status: 'running', description: 'dev server', command: 'npm run dev' },
    { id: 'a1', type: 'subagent', status: 'running', description: 'Explore', agent_type: 'Explore' },
  ],
  session_crons: [{ id: 'c1', schedule: '30 14 4 12 *', recurring: false, prompt: 'check the build' }],
}

const CART = '/Users/me/code/shop/src/checkout/cart.ts'

/**
 * The live conversation as the model reads it: the cart read twice (10k and 1k of text), a test
 * run (2k, which the engine counts at 4k), a screenshot and a doc from an MCP server.
 */
function conversation(): { role: string; content: Record<string, unknown>[] }[] {
  return [
    { role: 'user', content: [{ type: 'text', text: 'fix the cart' }] },
    {
      role: 'assistant',
      content: [
        { type: 'tool_use', id: 'r1', name: 'Read', input: { file_path: CART } },
        { type: 'tool_use', id: 'b1', name: 'Bash', input: { command: 'npm test\n# then lint' } },
      ],
    },
    {
      role: 'user',
      content: [
        { type: 'tool_result', tool_use_id: 'r1', content: 'x'.repeat(40_000) },
        { type: 'tool_result', tool_use_id: 'b1', content: [{ type: 'text', text: 'y'.repeat(8_000) }] },
      ],
    },
    {
      role: 'assistant',
      content: [
        { type: 'tool_use', id: 'r2', name: 'Read', input: { file_path: CART, offset: 10, limit: 50 } },
        { type: 'tool_use', id: 's1', name: 'Read', input: { file_path: '/Users/me/Desktop/shot.png' } },
        { type: 'tool_use', id: 'm1', name: 'mcp__00000000-1111-4222-8333-444444444444__read', input: { id: 'doc-7' } },
      ],
    },
    {
      role: 'user',
      content: [
        { type: 'tool_result', tool_use_id: 'r2', content: 'x'.repeat(4_000) },
        {
          type: 'tool_result',
          tool_use_id: 's1',
          content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } }],
        },
        { type: 'tool_result', tool_use_id: 'm1', content: 'z'.repeat(2_000) },
      ],
    },
  ]
}

const STEP_USAGE: TurnUsage = {
  input_tokens: 1_200,
  cache_creation_input_tokens: 3_000,
  cache_read_input_tokens: 310_000,
  output_tokens: 1_300,
  model: 'claude-opus-5-5',
}

const HAIKU_USAGE: TurnUsage = {
  input_tokens: 2_000,
  cache_creation_input_tokens: 0,
  cache_read_input_tokens: 18_000,
  output_tokens: 900,
  model: 'claude-haiku-4-5-20251001',
}

/** Stand in for the engine beneath the plugin; returns what config.set was asked. */
function engine(
  on: On,
  tokens: () => number,
  cost: () => number = () => 3.2,
  start: number = Date.now(),
): {
  sets: [string, unknown][]
  /** `isPlaced`: whether a surface draws the pane once it's open (false: it waits undrawn). */
  panes: { opens: number; closes: number; isOpen: boolean; isPlaced: boolean }
  places: string[]
  agents: AgentInfo[]
  toasts: string[]
  sounds: string[]
  notices: string[]
  stored: Map<string, unknown>
  /** Writes another session makes just before this one's next conditional write. */
  interlopers: (() => void)[]
  where: { root: string; transcript: string; platform: string; isHosted: boolean }
  clock: MockClock
  /** What `$.session.info()` says about screen reader mode. */
  reader: { isOn: boolean }
  /** The live conversation `$.session.messages({ as: 'api' })` gives. */
  talk: { messages: { role: string; content: Record<string, unknown>[] }[] }
  /** What `$.fs.write` wrote, by path. */
  files: Map<string, string>
  /** Files on disk beyond the mod's own, by absolute path: what `$.fs.exists`, `list` and `read` find. */
  disk: Map<string, string>
  /** Where the mod's own store file is on disk, which always holds what it saved; null: not on disk. */
  own: { path: string | null }
  /** The surfaces the session draws on: an app books notifications ahead, a terminal can't. */
  surfaces: { list: string[] }
  /** Notifications booked ahead (`at`), and the keys taken back. */
  booked: { text: string; key?: string; at?: number; untilBack?: boolean }[]
  cancelled: string[]
  /** What `$.ui.notify` answers: an app that raises them, by default. */
  notifyAnswer: { value: Record<string, unknown> }
  /** Commands the mod ran, and how they end: an exit code, or not found. */
  runs: string[][]
  runAnswer: { value: { exitCode: number; stderr: string } | 'missing' }
  /** Tools whose calls fail, answering with an error text in place of their record. */
  failing: Set<string>
  /** What `$.session.model()` answers. */
  model: { value: string }
  /** The model's context window; the compaction window stays 400k. */
  window: { value: number }
  /** The size on disk of every file `fs.stat` is asked about. */
  fileSize: { value: number }
} {
  const sets: [string, unknown][] = []
  const panes = { opens: 0, closes: 0, isOpen: false, isPlaced: true }
  const places: string[] = []
  const agents: AgentInfo[] = []
  const toasts: string[] = []
  const sounds: string[] = []
  const notices: string[] = []
  const stored = new Map<string, unknown>()
  const versions = new Map<string, number>()
  const interlopers: (() => void)[] = []
  const where = {
    root: '/Users/me/code/shop',
    transcript: '/Users/me/.claude/projects/-Users-me-code-shop/abc123.jsonl',
    platform: 'macos',
    isHosted: false,
  }
  const files = new Map<string, string>()
  const disk = new Map<string, string>()
  const own: { path: string | null } = { path: null }
  const surfaces = { list: ['desktop'] }
  const notifyAnswer: { value: Record<string, unknown> } = { value: { isSent: true, channel: 'client' } }
  const runs: string[][] = []
  const runAnswer: { value: { exitCode: number; stderr: string } | 'missing' } = { value: { exitCode: 0, stderr: '' } }
  const booked: { text: string; key?: string; at?: number; untilBack?: boolean }[] = []
  const cancelled: string[] = []
  const reader = { isOn: false }
  const failing = new Set<string>()
  const model = { value: 'claude-opus-5-5' }
  const window = { value: 400_000 }
  const fileSize = { value: 12_400 }
  const failed = (tool: string) => ({ result: `${tool} failed: invalid input`, text: `${tool} failed: invalid input`, isError: true })
  const talk = { messages: conversation() }
  const clock = mock.clock(on, { now: start })
  on('ui.toast', (_, e) => {
    toasts.push(e.text)

    return { value: undefined }
  })
  on('audio.play', (_, e) => {
    sounds.push((e.clip as { asset: string }).asset)

    return { value: undefined }
  })
  on('ui.notify', (_, e) => {
    if (e.at !== undefined) booked.push({ text: e.text, key: e.key, at: e.at, untilBack: e.untilBack })
    else notices.push(e.text)

    return { value: notifyAnswer.value } as never
  })
  on('ui.cancelNotify', (_, e) => {
    cancelled.push((e as { key: string }).key)

    return { value: { isSent: true } } as never
  })
  on('session.surfaces', () => ({ value: [...surfaces.list] }) as never)
  // A value a test saved beforehand stands at version 1.
  const versionOf = (key: string) => versions.get(key) ?? (stored.has(key) ? 1 : 0)
  on('store.delete', (_, e) => {
    stored.delete(e.key)
    versions.delete(e.key)

    return { value: undefined } as never
  })
  on('store.get', (_, e) =>
    e.isVersioned ? { value: stored.get(e.key), version: versionOf(e.key) } : { value: stored.get(e.key) },
  )
  on('store.set', (_, e) => {
    if (e.ifVersion !== undefined) {
      const interloper = interlopers.shift()
      if (interloper !== undefined) {
        interloper()
        versions.set(e.key, versionOf(e.key) + 1)
      }
      const version = versionOf(e.key)
      if (e.ifVersion !== version) return { value: { isSet: false, version } } as never
    }
    stored.set(e.key, e.value)
    versions.set(e.key, versionOf(e.key) + 1)

    return { value: e.ifVersion !== undefined ? { isSet: true, version: versions.get(e.key) } : undefined } as never
  })
  on('session.root', () => ({ value: where.root }))
  on('session.info', () => ({
    value: { isScreenReader: reader.isOn, transcriptPath: where.transcript, platform: where.platform, isHosted: where.isHosted },
  }) as never)
  on('process.run', (_, e) => {
    runs.push([...e.argv])
    if (runAnswer.value === 'missing') throw new Error(`ENOENT: ${e.argv[0]}`)

    return { value: { ...runAnswer.value, stdout: '', isStdoutTruncated: false, isStderrTruncated: false } } as never
  })
  on('fs.write', (_, e) => {
    if (e.ifVersion === 0 && files.has(e.path)) return { value: { isSet: false, version: 1 } } as never
    files.set(e.path, e.text)

    return { value: e.ifVersion !== undefined ? { isSet: true, version: 1 } : undefined } as never
  })
  on('session.messages', () => ({ value: talk.messages }) as never)
  const onDisk = () => [...disk.keys(), ...(own.path !== null ? [own.path] : [])]
  on('fs.exists', (_, e) => ({ value: onDisk().some(path => path === e.path || path.startsWith(`${e.path}/`)) }) as never)
  on('fs.list', (_, e) => ({
    value: onDisk()
      .filter(path => path.startsWith(`${e.path}/`) && !path.slice(e.path.length + 1).includes('/'))
      .map(path => ({ name: path.slice(e.path.length + 1), kind: 'file', size: 0, mtimeMs: 0, isLink: false })),
  }) as never)
  on('fs.read', (_, e) => {
    const text = e.path === own.path ? JSON.stringify(Object.fromEntries(stored)) : disk.get(e.path)
    if (text === undefined) throw new Error(`ENOENT: ${e.path}`)

    return { value: text } as never
  })
  on('agent.list', () => ({ value: [...agents] }))
  on('classic.Stop', () => ({}) as never)
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('tool.call', { tool: 'Bash' }, () => ({
    result: {
      stdout: '',
      stderr: '',
      interrupted: false,
      backgroundTaskId: 'b2',
      backgroundOutputPath: '/tmp/b2.output',
    },
  }) as never)
  on('fs.stat', () => ({ value: { kind: 'file', size: fileSize.value, mtimeMs: 0, isLink: false } }) as never)
  on('tool.call', { tool: 'Workflow' }, () => ({
    result: { status: 'async_launched', taskId: 'w1', workflowName: 'review-changes' },
  }) as never)
  on('tool.call', { tool: 'Monitor' }, () => ({ result: { taskId: 'm1', timeoutMs: 600_000 } }) as never)
  on('tool.call', { tool: 'TaskStop' }, (_, e) => failing.has('TaskStop') ? (failed('TaskStop') as never) : ({
    result: { message: 'stopped', task_id: (e as unknown as { task_id: string }).task_id, task_type: 'monitor' },
  }) as never)
  on('tool.call', { tool: 'CronCreate' }, () => failing.has('CronCreate') ? (failed('CronCreate') as never) : ({
    result: {
      id: 'c9',
      humanSchedule: 'every weekday at 9:00',
      recurring: true,
      nextFireAt: Date.now() + 2 * 3_600_000 + 30_000,
    },
  }) as never)
  on('tool.call', { tool: 'ScheduleWakeup' }, () => failing.has('ScheduleWakeup') ? (failed('ScheduleWakeup') as never) : ({
    result: { scheduledFor: Date.now() + 240_000 + 30_000, clampedDelaySeconds: 240, wasClamped: false },
  }) as never)
  on('session.usage', () => ({ value: usage(tokens(), cost(), window.value) }))
  on('session.model', () => ({ value: model.value }))
  on('config.list', () => ({ value: CONFIG }))
  on('config.set', (_, e) => {
    sets.push([e.key, e.value])

    return { value: e.value }
  })
  on('command.register', () => ({ value: { isRegistered: true } }) as never)
  on('ui.open', () => {
    panes.opens += 1
    panes.isOpen = true

    return { value: { isPlaced: panes.isPlaced } } as never
  })
  on('ui.close', (_, e) => {
    panes.closes += 1
    panes.isOpen = false

    return { value: e.id } as never
  })
  on('ui.place', (_, e) => {
    places.push(e.id)

    return { value: { isPlaced: true, requestId: `placed:${e.id}` } } as never
  })
  on('ui.panes', () => ({
    value: panes.isOpen
      ? [{ id: 'usage', title: 'Usage', isShown: panes.isPlaced, isFocused: false, isPlaced: panes.isPlaced }]
      : [],
  }) as never)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.step', async function* (_, e) {
    return {
      turnId: e.turnId,
      index: e.index,
      answer: '',
      toolUses: [],
      stopReason: 'end_turn',
      usage: STEP_USAGE,
    } as never
  })
  on('turn.complete', (_, e) => ({ text: e.answer, usage: e.usage }))

  return {
    sets,
    panes,
    places,
    agents,
    toasts,
    sounds,
    notices,
    stored,
    interlopers,
    where,
    clock,
    reader,
    talk,
    files,
    disk,
    own,
    surfaces,
    booked,
    cancelled,
    notifyAnswer,
    runs,
    runAnswer,
    failing,
    model,
    window,
    fileSize,
  }
}

const MINUTE = 60_000

/** A measurement with only the 5-hour limit, at `percent`, resetting at `resetsAt`. */
function limitReading(percent: number, resetsAt: number) {
  return {
    ...usage(88_223),
    rateLimits: [{ kind: 'five_hour', percentUsed: percent, resetsAt: new Date(resetsAt).toISOString() }],
    changed: ['context'],
  } as never
}

/** A local date as the history keys it, `daysAgo` days back. */
/** An on or off switch's state, from its label ("● Sound", or "Sound: on" for a screen reader). */
function switchOf(tree: unknown, key: string): 'on' | 'off' {
  const label = String(propsOf(tree as never, key)?.label ?? '')

  return label.startsWith('●') || label.endsWith(': on') ? 'on' : 'off'
}

/** Sets a switch, pressing it only when it isn't so already. */
async function setSwitch(ui: { drawn: () => Promise<unknown>; press: (q: { key: string }) => Promise<unknown> }, key: string, value: 'on' | 'off') {
  if (switchOf(await ui.drawn(), key) !== value) await ui.press({ key })
}

function localDay(daysAgo = 0): string {
  const now = new Date()
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo, 12)

  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

type StoredModels = {
  days: Record<string, Record<string, Record<string, { input: number; cached: number; output: number; costUsd: number; prompts: number }>>>
}

type StoredHistory = { days: Record<string, Record<string, { input: number; cached: number; output: number; costUsd: number; prompts: number }>> }

/** The engine's measurement after a reply, at `tokens` in a 400k window. */
function measured(tokens: number, fiveHour = 5) {
  return {
    ...usage(tokens),
    rateLimits: [
      { kind: 'five_hour', percentUsed: fiveHour, resetsAt: new Date(Date.now() + 3_600_000).toISOString() },
      { kind: 'seven_day', percentUsed: 31 },
    ],
    changed: ['context'],
  } as never
}

type Drawn = { type?: string; props?: Record<string, unknown>; children?: unknown[] }

/** The first element drawn that `matches`, anywhere in a drawn tree. */
function findNode(tree: unknown, matches: (node: Drawn) => boolean): Drawn | undefined {
  if (typeof tree !== 'object' || tree === null) return undefined
  const node = tree as Drawn
  if (!Array.isArray(tree) && matches(node)) return node
  for (const child of Array.isArray(tree) ? tree : (node.children ?? [])) {
    const found = findNode(child, matches)
    if (found !== undefined) return found
  }

  return undefined
}

/** The element drawn with `key`, anywhere in a drawn tree. */
const nodeOf = (tree: unknown, key: string) => findNode(tree, node => node.props?.key === key)

const propsOf = (tree: unknown, key: string) => nodeOf(tree, key)?.props

/** The colour of the text `text`, drawn on its own, anywhere in a drawn tree. */
function colourOf(tree: unknown, text: string): unknown {
  if (typeof tree !== 'object' || tree === null) return undefined
  const node = tree as Drawn & { type?: string }
  if (node.type === 'Text' && node.children?.length === 1 && node.children[0] === text) return node.props?.color ?? 'none'
  for (const child of Array.isArray(tree) ? tree : (node.children ?? [])) {
    const found = colourOf(child, text)
    if (found !== undefined) return found
  }

  return undefined
}

async function step($: Engine, turnId: string, index: number) {
  const stream = $.turn.step({ turnId, index, model: 'claude-opus-5-5', messageCount: 3 } as never)
  for await (const _ of stream) {
    // drain
  }

  return stream.result
}

for (const surface of SURFACES) {
  test(`${surface}: the pane shows context, plan limits and the session`, async ($, on) => {
    engine(on, () => 88_223)
    await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })

    const ui = await $.ui.mount({
      plugin: 'usage-pane',
      surface,
      component: 'Pane',
      requestId: 'usage',
      props: paneProps(),
    } as never)
    const context = (await ui.find({ key: 'context' }))?.text ?? ''
    expect(context).toContain('22%')
    expect(context).toContain('88.2k of 400k')
    expect(context).toContain('compacts at 92%')
    // The breakdown is on the Context tab, a press away.
    expect(context).not.toContain('Messages')
    expect(context).toContain("What's in it")
    // The status line under the tabs says all is well.
    expect((await ui.find({ key: 'status' }))?.text).toContain('All clear')

    expect((await ui.find({ key: 'prompt' }))?.text).toContain("Your prompts' usage shows here once you send one")
    const session = (await ui.find({ key: 'session' }))?.text ?? ''
    expect(session).toContain('~$3.20')
    expect(session).toContain('Opus 5.5')
    expect(session).toContain('warm')
    const limits = (await ui.find({ key: 'limits' }))?.text ?? ''
    expect(limits).toContain('5-hour')
    expect(limits).toContain('31%')
    expect(limits).toContain('resets in')
    await ui.unmount()
  })

  test(`${surface}: a running prompt counts live, then becomes the last prompt`, async ($, on) => {
    let tokens = 80_000
    engine(on, () => tokens)
    await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })

    await $.turn.start({ text: 'hi', turnId: 't1' })
    await step($, 't1', 0)
    await step($, 't1', 1)

    const mount = () =>
      $.ui.mount({
        plugin: 'usage-pane',
        surface,
        component: 'Pane',
        requestId: 'usage',
        props: paneProps(),
      } as never)

    let ui = await mount()
    let prompt = (await ui.find({ key: 'prompt' }))?.text ?? ''
    expect(prompt).toContain('This prompt')
    expect(prompt).toContain('running')
    expect(prompt).toContain('read 628k') // 2 × 314.2k in
    expect(prompt).toContain('wrote 2.6k') // 2 × 1.3k out
    await ui.unmount()

    tokens = 88_223
    await $.turn.complete({
      answer: 'done',
      durationMs: 1000,
      isAborted: false,
      turnId: 't1',
      reason: 'answer',
      usage: STEP_USAGE,
    })

    ui = await mount()
    prompt = (await ui.find({ key: 'prompt' }))?.text ?? ''
    expect(prompt).toContain('Last prompt')
    expect(prompt).toContain('+8.2k')
    expect((await ui.find({ key: 'session' }))?.text).toContain('1 prompt ·')
    await ui.unmount()
  })

  test(`${surface}: each prompt gets a usage line in the transcript`, async ($, on) => {
    let tokens = 80_000
    let cost = 3.2
    const { places } = engine(on, () => tokens, () => cost)
    await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })

    await $.turn.start({ text: 'hi', turnId: 't1' })
    await step($, 't1', 0)
    await step($, 't1', 1)
    tokens = 88_223
    cost = 3.28
    await $.turn.complete({
      answer: 'done',
      durationMs: 1000,
      isAborted: false,
      turnId: 't1',
      reason: 'answer',
      usage: STEP_USAGE,
    })
    expect(places).toEqual(['p-t1'])

    const row = await $.ui.mount({
      plugin: 'usage-pane',
      surface,
      component: 'Placed',
      props: { id: 'p-t1', plugin: 'usage-pane' },
    } as never)
    const line = (await row.find({ key: 'prompt-usage-p-t1' }))?.text ?? ''
    expect(line).toContain('628k in')
    expect(line).toContain('99% cached')
    expect(line).toContain('2.6k out')
    expect(line).toContain('2 requests')
    expect(line).toContain('context +8.2k → 88.2k (22%)')
    expect(line).toContain('~$0.08')
    await row.unmount()

    // The pane's last prompt shows the same cost.
    const ui = await $.ui.mount({
      plugin: 'usage-pane',
      surface,
      component: 'Pane',
      requestId: 'usage',
      props: paneProps(),
    } as never)
    expect((await ui.find({ key: 'prompt' }))?.text).toContain('~$0.08')
    await ui.unmount()

    // Another plugin's placed row is left alone.
    const other = await $.ui.mount({
      plugin: 'usage-pane',
      surface,
      component: 'Placed',
      props: { id: 'p-t1', plugin: 'someone-else' },
    } as never)
    expect(JSON.stringify(await other.drawn())).not.toContain('628k')
    await other.unmount()
  })

  test(`${surface}: the pane lists subagents, shells and wake-ups`, async ($, on) => {
    const { agents } = engine(on, () => 88_223)
    agents.push(EXPLORER)
    await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
    await $.classic.Stop(STOP_WITH_WORK as never)

    const ui = await $.ui.mount({
      plugin: 'usage-pane',
      surface,
      component: 'Pane',
      requestId: 'usage',
      props: paneProps(),
    } as never)
    const section = (await ui.find({ key: 'background' }))?.text ?? ''
    expect(section).toContain('2 running')
    expect(section).toContain('Explore the codebase')
    expect(section).toContain('45.2k (23%)')
    expect(section).toContain('~$0.12')
    expect(section).toContain('Reading hooks/register.tsx')
    expect(section).toContain('▁')
    expect(section).toContain('dev server')
    expect(section).toContain('14:30, 4 Dec')
    expect(section).toContain('check the build')
    expect(section).not.toContain('Explore\n') // the subagent isn't listed twice
    await ui.unmount()
  })

  test(`${surface}: shells, monitors and wake-ups are tracked without the end-of-reply event`, async ($, on) => {
    engine(on, () => 88_223)
    await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
    const call = (tool: string, input: object) =>
      $.tool.call({ tool, ...input, tool_use_id: `toolu_${tool}` } as never)
    const submit = (text: string, kind: string) =>
      $.prompt.submit({ text, wait: false, origin: { kind } } as never)
    const mount = () =>
      $.ui.mount({
        plugin: 'usage-pane',
        surface,
        component: 'Pane',
        requestId: 'usage',
        props: paneProps(),
      } as never)

    await call('Bash', { command: 'npm test', description: 'Run tests', run_in_background: true })
    await call('Monitor', { description: 'Watch the deploy log', timeout_ms: 600_000, command: 'tail -f deploy.log' })
    await call('CronCreate', { cron: '0 9 * * 1-5', prompt: 'Morning standup notes', recurring: true })
    await call('ScheduleWakeup', { delaySeconds: 240, reason: 'Check the CI run' })

    let ui = await mount()
    let section = (await ui.find({ key: 'background' }))?.text ?? ''
    expect(section).toContain('2 running')
    expect(section).toContain('Shell')
    expect(section).toContain('Run tests')
    expect(section).toContain('Monitor')
    expect(section).toContain('Watch the deploy log')
    expect(section).toContain('every weekday at 9:00 · next in 2h')
    expect(section).toContain('Morning standup notes')
    expect(section).toContain('in 4m')
    expect(section).toContain('Check the CI run')
    await ui.unmount()

    // The shell's "finished" notice ends it; a monitor's event notice doesn't end the monitor.
    await submit(
      '<task-notification>\n<task-id>b2</task-id>\n<status>completed</status>\n<summary>Background command "npm test" completed</summary>\n</task-notification>',
      'task-notification',
    )
    await submit(
      '<task-notification>\n<task-id>m1</task-id>\n<summary>New line in deploy.log</summary>\n</task-notification>',
      'task-notification',
    )
    ui = await mount()
    section = (await ui.find({ key: 'background' }))?.text ?? ''
    expect(section).toContain('1 running')
    expect(section).toContain('✓')
    await ui.unmount()

    // Stopping the monitor, then the wake-up firing.
    await call('TaskStop', { task_id: 'm1' })
    await submit('Check the CI run', 'scheduled-trigger')
    ui = await mount()
    section = (await ui.find({ key: 'background' }))?.text ?? ''
    expect(section).not.toContain('running')
    expect(section).toContain('killed')
    expect(section).not.toContain('Check the CI run')
    expect(section).toContain('Morning standup notes')
    await ui.unmount()
  })

  test(`${surface}: background tasks show the tokens they cost`, async ($, on) => {
    let cost = 3.2
    engine(on, () => 88_223, () => cost)
    await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
    const call = (tool: string, input: object) =>
      $.tool.call({ tool, ...input, tool_use_id: `toolu_${tool}` } as never)
    const mount = () =>
      $.ui.mount({
        plugin: 'usage-pane',
        surface,
        component: 'Pane',
        requestId: 'usage',
        props: paneProps(),
      } as never)

    // A workflow's agents run in loops no agent list names.
    await call('Workflow', { name: 'review-changes', description: 'Review the diff' })
    const stream = $.turn.step({
      turnId: 'wt',
      index: 0,
      model: 'claude-sonnet-5-5',
      messageCount: 3,
      agentId: 'wf-agent-1',
    } as never)
    for await (const _ of stream) {
      // drain
    }

    // A shell writes 12.4 KB of output, finishes, and Claude replies to its notice.
    await call('Bash', { command: 'npm test', description: 'Run tests', run_in_background: true })
    const notice =
      '<task-notification>\n<task-id>b2</task-id>\n<status>completed</status>\n<summary>Background command "npm test" completed</summary>\n</task-notification>'
    await $.prompt.submit({ text: notice, wait: false, origin: { kind: 'task-notification' } } as never)
    await $.turn.start({ text: notice, turnId: 'h1' })
    await step($, 'h1', 0)
    cost = 3.25
    await $.turn.complete({
      answer: 'Tests passed.',
      durationMs: 4000,
      isAborted: false,
      turnId: 'h1',
      reason: 'answer',
      usage: STEP_USAGE,
    })

    const ui = await mount()
    const section = (await ui.find({ key: 'background' }))?.text ?? ''
    expect(section).toContain('review-changes')
    expect(section).toContain('agents used 316k tokens')
    expect(section).toContain('Run tests')
    expect(section).toContain('output ≈3.1k tokens')
    expect(section).toContain('reply 314k in / 1.3k out')
    expect(section).toContain('~$0.05')
    await ui.unmount()
  })

  test(`${surface}: context and limit alerts fire once, then re-arm`, async ($, on) => {
    const { toasts, sounds } = engine(on, () => 88_223)
    await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
    expect(toasts).toEqual([])

    await $.session.measure(measured(330_000))
    expect(toasts).toEqual(['⚠ Context 83% full · auto-compact at 92%'])
    expect(sounds).toEqual(['sounds/alert.wav'])

    await $.session.measure(measured(336_000))
    expect(toasts.length).toBe(1)

    await $.session.measure(measured(240_000))
    await $.session.measure(measured(370_000))
    expect(toasts[1]).toBe('⛔ Context 93% full · auto-compact at 92%')

    await $.session.measure(measured(240_000, 91))
    expect(toasts[2]).toContain('⚠ 5-hour limit 91% used · resets in')
    await $.session.measure(measured(240_000, 92))
    expect(toasts.length).toBe(3)
  })

  test(`${surface}: a costly prompt raises an alert`, async ($, on) => {
    let cost = 3.2
    const { toasts } = engine(on, () => 88_223, () => cost)
    await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })

    await $.turn.start({ text: 'refactor everything', turnId: 't9' })
    await step($, 't9', 0)
    await step($, 't9', 1)
    cost = 4.7
    await $.turn.complete({
      answer: 'done',
      durationMs: 60_000,
      isAborted: false,
      turnId: 't9',
      reason: 'answer',
      usage: STEP_USAGE,
    })
    expect(toasts).toContain('⚠ That prompt cost ~$1.50 · 628k in / 2.6k out')
  })

  test(`${surface}: alert settings are saved, and the test button alerts`, async ($, on) => {
    const { toasts, sounds, notices, stored } = engine(on, () => 88_223)
    stored.set('alerts', { context: 70, limit: 90, promptCost: 1, sound: true, notify: false })
    await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })

    // The saved 70% threshold was loaded.
    await $.session.measure(measured(290_000))
    expect(toasts).toEqual(['⚠ Context 73% full · auto-compact at 92%'])

    const ui = await $.ui.mount({
      plugin: 'usage-pane',
      surface,
      component: 'Pane',
      requestId: 'usage',
      props: paneProps(),
    } as never)
    await ui.press({ key: 'tab-settings' })
    expect((await ui.find({ key: 'alerts' }))?.text).toContain('Context 73% full')

    await ui.select({ key: 'alert-context', value: 'off' } as never)
    await setSwitch(ui, 'alert-sound', 'off')
    await setSwitch(ui, 'alert-notify', 'on')
    await ui.select({ key: 'alert-forecast', value: '30' } as never)
    expect(stored.get('alerts')).toEqual({
      context: null,
      limit: 90,
      promptCost: 1,
      forecast: 30,
      sound: false,
      notify: true,
      limitReset: 90,
      cacheReminder: 'away',
      remindNotify: true,
      bigPrompt: 'warn',
      bigPromptShare: 10,
    })

    await $.session.measure(measured(240_000))
    await $.session.measure(measured(380_000))
    expect(toasts.length).toBe(1)

    await ui.press({ key: 'alert-test' })
    expect(toasts[1]).toContain('Test alert')
    expect(sounds.length).toBe(1)
    expect(notices).toEqual(['Test alert: this is how usage alerts look and sound'])
    await ui.unmount()
  })

  test(`${surface}: usage history keeps each day by project, merged across sessions`, async ($, on) => {
    let cost = 3.2
    const { stored, interlopers, where } = engine(on, () => 88_223, () => cost)
    // A worktree counts as its repository.
    where.root = '/Users/me/code/shop/.claude/worktrees/fix-cart'
    stored.set('history', {
      days: {
        [localDay(1)]: {
          '/Users/me/code/garden': { input: 50_000, cached: 900_000, output: 20_000, costUsd: 2.5, prompts: 4 },
        },
        [localDay(90)]: { '/Users/me/code/garden': { input: 1, cached: 0, output: 0, costUsd: 0, prompts: 1 } },
      },
    })
    await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })

    await $.turn.start({ text: 'add a cart', turnId: 't1' })
    await step($, 't1', 0)
    await step($, 't1', 1)
    // Another session adds its own usage just as this one writes.
    interlopers.push(() => {
      const held = stored.get('history') as StoredHistory
      stored.set('history', {
        days: {
          ...held.days,
          [localDay(0)]: {
            ...held.days[localDay(0)],
            '/Users/me/code/garden': { input: 1_000, cached: 90_000, output: 9_000, costUsd: 0.4, prompts: 1 },
          },
        },
      })
    })
    cost = 4.7
    await $.turn.complete({
      answer: 'done',
      durationMs: 30_000,
      isAborted: false,
      turnId: 't1',
      reason: 'answer',
      usage: STEP_USAGE,
    })

    const days = (stored.get('history') as StoredHistory).days
    const shop = days[localDay(0)]?.['/Users/me/code/shop']
    expect(shop?.input).toBe(8_400) // 2 × (1.2k fresh + 3k cache writes)
    expect(shop?.cached).toBe(620_000)
    expect(shop?.output).toBe(2_600)
    expect(shop?.prompts).toBe(1)
    expect(Math.round((shop?.costUsd ?? 0) * 100)).toBe(150)
    // The other session's write was kept, and days past 60 dropped.
    expect(days[localDay(0)]?.['/Users/me/code/garden']?.cached).toBe(90_000)
    expect(days[localDay(1)]?.['/Users/me/code/garden']?.prompts).toBe(4)
    expect(days[localDay(90)]).toBeUndefined()

    const ui = await $.ui.mount({
      plugin: 'usage-pane',
      surface,
      component: 'Pane',
      requestId: 'usage',
      props: paneProps(),
    } as never)
    await ui.press({ key: 'tab-history' })
    const history = (await ui.find({ key: 'history' }))?.text ?? ''
    expect(history).toContain('Today')
    expect(history).toContain('731k') // 631k here + 100k from the other session
    expect(history).toContain('970k') // yesterday
    expect(history).toContain('shop')
    expect(history).toContain('garden')
    expect(history).toContain('Last 7 days1.7M · ~$4.40 · 6 prompts')
    await ui.unmount()
  })

  test(`${surface}: the history chart switches to cost, and remembers it`, async ($, on) => {
    let cost = 3.2
    const { stored } = engine(on, () => 88_223, () => cost)
    await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
    const mount = () =>
      $.ui.mount({
        plugin: 'usage-pane',
        surface,
        component: 'Pane',
        requestId: 'usage',
        props: paneProps(),
      } as never)

    let ui = await mount()
    await ui.press({ key: 'tab-history' })
    expect((await ui.find({ key: 'history' }))?.text).toContain('Builds up as you work')
    await ui.unmount()

    await $.turn.start({ text: 'hi', turnId: 't1' })
    await step($, 't1', 0)
    cost = 4.7
    await $.turn.complete({
      answer: 'done',
      durationMs: 1000,
      isAborted: false,
      turnId: 't1',
      reason: 'answer',
      usage: STEP_USAGE,
    })

    ui = await mount()
    // The tab chosen earlier stays chosen.
    let history = (await ui.find({ key: 'history' }))?.text ?? ''
    expect(history).toContain('316k') // 1.2k + 3k + 310k + 1.3k
    expect(history).toContain('100% · 316k · ~$1.50')
    expect(history).toContain('316k · ~$1.50 · 1 prompt')

    await ui.press({ key: 'history-metric-cost' })
    expect(stored.get('historyMetric')).toBe('cost')
    history = (await ui.find({ key: 'history' }))?.text ?? ''
    expect(history).toContain('~$1.50')
    await ui.unmount()
  })

  test(`${surface}: the history splits each day by model`, async ($, on) => {
    let cost = 3.2
    const { stored, agents, interlopers, reader } = engine(on, () => 88_223, () => cost)
    const garden = { input: 1_000, cached: 90_000, output: 9_000, costUsd: 0.3 }
    stored.set('history', {
      days: {
        // Yesterday was before usage was kept by model.
        [localDay(1)]: {
          '/Users/me/code/garden': { input: 50_000, cached: 900_000, output: 20_000, costUsd: 2.5, prompts: 4 },
        },
        [localDay(0)]: { '/Users/me/code/garden': { ...garden, prompts: 1 } },
      },
    })
    // An agent from before this version loaded is in the history already: only its rises count.
    agents.push({ ...EXPLORER, id: 'a0', cost: { usd: 0.9 }, usage: [HAIKU_USAGE] } as AgentInfo)
    await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })

    await $.turn.start({ text: 'explore the cart', turnId: 't1' })
    await step($, 't1', 0)
    agents.push({ ...EXPLORER, id: 'a1', model: 'haiku', cost: { usd: 0.4 }, usage: [HAIKU_USAGE] } as AgentInfo)
    // Another session writes its usage by model just as this one does.
    interlopers.push(
      () => undefined,
      () => {
        const held = stored.get('historyModels') as StoredModels | undefined
        stored.set('historyModels', {
          days: {
            ...held?.days,
            [localDay(0)]: {
              ...held?.days[localDay(0)],
              '/Users/me/code/garden': { 'claude-sonnet-5-5': { ...garden, prompts: 0 } },
            },
          },
        })
      },
    )
    cost = 4.7
    await $.turn.complete({ answer: 'done', durationMs: 1000, isAborted: false, turnId: 't1', reason: 'answer', usage: STEP_USAGE })

    const today = (stored.get('historyModels') as StoredModels).days[localDay(0)]
    const opus = today?.['/Users/me/code/shop']?.['claude-opus-5-5']
    expect([opus?.input, opus?.cached, opus?.output]).toEqual([4_200, 310_000, 1_300])
    // The prompt's rise of $1.50 less the $0.40 the agent added while it ran.
    expect(Math.round((opus?.costUsd ?? 0) * 100)).toBe(110)
    expect(Math.round((today?.['/Users/me/code/shop']?.['claude-haiku-4-5-20251001']?.costUsd ?? 0) * 100)).toBe(40)
    expect(today?.['/Users/me/code/garden']?.['claude-sonnet-5-5']?.cached).toBe(90_000)
    // The project history is written as before.
    expect((stored.get('history') as StoredHistory).days[localDay(0)]?.['/Users/me/code/shop']?.prompts).toBe(1)

    const mount = () =>
      $.ui.mount({ plugin: 'usage-pane', surface, component: 'Pane', requestId: 'usage', props: paneProps() } as never)
    let ui = await mount()
    await ui.press({ key: 'tab-history' })
    await ui.press({ key: 'history-metric-cost' })
    await ui.press({ key: 'history-split-model' })
    expect(stored.get('historySplit')).toBe('model')
    let models = (await ui.find({ key: 'models' }))?.text ?? ''
    for (const part of [
      'Opus 5.5',
      '26% · 316k · ~$1.10',
      'Haiku 4.5',
      '9% · 0 · ~$0.40',
      'Sonnet 5.5',
      '7% · 100k · ~$0.30',
      'Not split',
      '58% · 970k · ~$2.50',
      'Not split: days before v0.16.0',
    ]) {
      expect(models).toContain(part)
    }
    expect(models.indexOf('Opus 5.5')).toBeLessThan(models.indexOf('Haiku 4.5'))
    expect(models.indexOf('Sonnet 5.5')).toBeLessThan(models.indexOf('Not split'))
    expect((await ui.find({ key: 'days' }))?.text).toContain('░')
    await ui.unmount()

    // In words for a screen reader, and back to projects.
    reader.isOn = true
    ui = await mount()
    expect((await ui.find({ key: 'days' }))?.text).not.toContain('░')
    models = (await ui.find({ key: 'models' }))?.text ?? ''
    expect(models).toContain('Not split')
    await ui.press({ key: 'history-split-project' })
    expect(stored.get('historySplit')).toBe('project')
    expect((await ui.find({ key: 'projects' }))?.text).toContain('garden')
    await ui.unmount()
  })

  test(`${surface}: each plan limit forecasts where this pace takes it`, async ($, on) => {
    const { clock, toasts } = engine(on, () => 88_223)
    await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
    // A later window than the session's first reading, so these readings start their own.
    const resetsAt = clock.now() + 150 * MINUTE
    const mount = (placement: 'dock' | 'widget' = 'dock') =>
      $.ui.mount({
        plugin: 'usage-pane',
        surface,
        component: 'Pane',
        requestId: 'usage',
        props: paneProps(placement),
      } as never)

    // One reading: the window opened 2½ hours ago and stands at 10%, so 4% an hour so far.
    await $.session.measure(limitReading(10, resetsAt))
    let ui = await mount()
    expect((await ui.find({ key: 'limits' }))?.text).toContain('resets in 2h 30m · on pace for about 20%')
    await ui.unmount()

    // 15 points in the next 20 minutes: 75 left at 0.75 a minute.
    await clock.advance(20 * MINUTE)
    await $.session.measure(limitReading(25, resetsAt))
    ui = await mount()
    expect((await ui.find({ key: 'limits' }))?.text).toContain('⚠ At this pace it runs out in about 1h 40m')
    await ui.unmount()
    ui = await mount('widget')
    expect(JSON.stringify(await ui.drawn())).toContain(' · runs out in ~1h 40m')
    await ui.unmount()
    // Further off than the alert's hour.
    expect(toasts).toEqual([])
  })

  test(`${surface}: the forecast alert fires once when a limit will soon run out`, async ($, on) => {
    const { clock, toasts } = engine(on, () => 88_223)
    await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
    const resetsAt = clock.now() + 120 * MINUTE // a later window than the first reading's

    await $.session.measure(limitReading(70, resetsAt))
    await clock.advance(10 * MINUTE)
    await $.session.measure(limitReading(80, resetsAt))
    expect(toasts).toEqual(["⛔ At this pace you'll hit the 5-hour limit in about 20m · resets in 1h 50m"])

    await clock.advance(2 * MINUTE)
    await $.session.measure(limitReading(82, resetsAt))
    expect(toasts.length).toBe(1)

    // Past the plan limit alert's 90%, that alert carries the forecast instead.
    await clock.advance(MINUTE)
    await $.session.measure(limitReading(91, resetsAt))
    expect(toasts.length).toBe(2)
    expect(toasts[1]).toContain('5-hour limit 91% used · resets in')
    expect(toasts[1]).toContain('at this pace it runs out in about 6m')
  })

  test(`${surface}: the controls change auto-compact and its window`, async ($, on) => {
    const { sets } = engine(on, () => 88_223)
    await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })

    const ui = await $.ui.mount({
      plugin: 'usage-pane',
      surface,
      component: 'Pane',
      requestId: 'usage',
      props: paneProps(),
    } as never)
    expect(await ui.find({ key: 'controls' })).toBeUndefined()
    await ui.press({ key: 'tab-context' })
    await ui.press({ key: 'auto-off' })
    await ui.select({ key: 'window', value: '200000' } as never)

    expect(sets).toContainEqual(['autoCompact', false])
    expect(sets).toContainEqual(['autoCompactWindow', '200000'])
    await ui.unmount()
  })

  test(`${surface}: the tabs keep live figures, the context, history and settings apart`, async ($, on) => {
    engine(on, () => 88_223)
    await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
    const ui = await $.ui.mount({
      plugin: 'usage-pane',
      surface,
      component: 'Pane',
      requestId: 'usage',
      props: paneProps(),
    } as never)
    const has = async (key: string) => (await ui.find({ key })) !== undefined

    // Now: live figures only, and nothing empty (no background work yet).
    expect(await has('context')).toBe(true)
    expect(await has('limits')).toBe(true)
    expect(await has('session')).toBe(true)
    expect(await has('background')).toBe(false)
    expect(await has('history')).toBe(false)
    expect(await has('alerts')).toBe(false)
    expect(await has('contents')).toBe(false)

    await ui.press({ key: 'tab-context' })
    expect(await has('contents')).toBe(true)
    expect(await has('context')).toBe(false)

    await ui.press({ key: 'tab-history' })
    expect(await has('history')).toBe(true)
    expect(await has('contents')).toBe(false)

    await ui.press({ key: 'tab-settings' })
    expect(await has('alerts')).toBe(true)
    expect(await has('controls')).toBe(false)
    expect(await has('history')).toBe(false)

    await ui.press({ key: 'tab-now' })
    expect(await has('context')).toBe(true)
    await ui.unmount()
  })

  test(`${surface}: in screen reader mode the pane says it in words`, async ($, on) => {
    const { agents, reader, stored } = engine(on, () => 88_223)
    reader.isOn = true
    agents.push(EXPLORER)
    stored.set('history', {
      days: { [localDay(1)]: { '/Users/me/code/garden': { input: 1_000, cached: 90_000, output: 9_000, costUsd: 0.4, prompts: 1 } } },
    })
    await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
    const ui = await $.ui.mount({
      plugin: 'usage-pane',
      surface,
      component: 'Pane',
      requestId: 'usage',
      props: paneProps(),
    } as never)

    let drawn = JSON.stringify(await ui.drawn())
    expect(drawn).toContain('Now, selected')
    expect(drawn).toContain('22%')
    expect(drawn).not.toContain('━')
    expect(drawn).not.toContain('▁')
    expect((await ui.find({ key: 'background' }))?.text).toContain('running: Explore the codebase')

    await ui.press({ key: 'tab-history' })
    drawn = JSON.stringify(await ui.drawn())
    expect(drawn).toContain('100k')
    expect(drawn).not.toContain('█')
    expect(drawn).not.toContain('■')
    await ui.unmount()
  })

  test(`${surface}: the Context tab lists what fills the context, heaviest first`, async ($, on) => {
    engine(on, () => 88_223)
    await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
    const ui = await $.ui.mount({
      plugin: 'usage-pane',
      surface,
      component: 'Pane',
      requestId: 'usage',
      props: paneProps(),
    } as never)
    await ui.press({ key: 'whats-filling' })

    // The /context categories, Messages split by kind; room left and the reserve aren't content.
    const rows = (await ui.find({ key: 'rows' }))?.text ?? ''
    expect(rows).toContain('88.2k of 400k')
    for (const part of ['System tools', '21.2k', 'Tool use', '17.1k', "Claude's replies", 'Attachments', 'Your messages', '1.2k']) {
      expect(rows).toContain(part)
    }
    expect(rows).toContain('280k free · compacts at 92%')
    expect(rows).not.toContain('Messages')
    expect(rows).not.toContain('Autocompact buffer')
    expect(rows).not.toContain('deferred')

    // Each call and its result, the same file's reads together; Bash scaled to the engine's 4k.
    const results = (await ui.find({ key: 'tool-results' }))?.text ?? ''
    expect(results).toContain('17.1k · 5 calls')
    expect(results).toContain('Read 12.6k · Bash 4k · read 504')
    expect((await ui.find({ key: 'item-0' }))?.text).toContain('11k')
    expect((await ui.find({ key: 'item-0' }))?.text).toContain('Read src/checkout/cart.ts ×2')
    expect((await ui.find({ key: 'item-1' }))?.text).toContain('4k')
    expect((await ui.find({ key: 'item-1' }))?.text).toContain('Bash npm test …')
    expect((await ui.find({ key: 'item-2' }))?.text).toContain('1.6k')
    expect((await ui.find({ key: 'item-2' }))?.text).toContain('Read ~/Desktop/shot.png')
    expect((await ui.find({ key: 'item-3' }))?.text).toContain('read doc-7')
    expect((await ui.find({ key: 'compact-hint' }))?.text).toContain('Tool use is 19% of the context.')
    await ui.unmount()
  })

  test(`${surface}: the Context tab follows the conversation as it changes`, async ($, on) => {
    const { clock, talk } = engine(on, () => 88_223)
    await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
    await $.command.run({ command: 'usage-pane', args: '' } as never)
    const ui = await $.ui.mount({
      plugin: 'usage-pane',
      surface,
      component: 'Pane',
      requestId: 'usage',
      props: paneProps(),
    } as never)
    await ui.press({ key: 'tab-context' })
    expect((await ui.find({ key: 'tool-results' }))?.text).toContain('5 calls')

    // Compacted: a summary in place of the calls. The open tab measures again within seconds.
    talk.messages = [{ role: 'user', content: [{ type: 'text', text: 'Summary of the conversation so far' }] }]
    await clock.advance(10_000)
    await clock.settle()
    expect((await ui.find({ key: 'tool-results' }))?.text).toContain('No file reads or command output in the context yet')
    expect(await ui.find({ key: 'compact-hint' })).toBeUndefined()

    // And again when a reply finishes.
    talk.messages = conversation()
    await $.turn.start({ text: 'again', turnId: 't1' })
    await step($, 't1', 0)
    await $.turn.complete({ turnId: 't1', answer: 'done', durationMs: 1_000, isAborted: false } as never)
    expect((await ui.find({ key: 'tool-results' }))?.text).toContain('5 calls')
    await ui.unmount()
  })

  test(`${surface}: the Context tab says it in words for a screen reader`, async ($, on) => {
    const { reader } = engine(on, () => 88_223)
    reader.isOn = true
    await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
    const ui = await $.ui.mount({
      plugin: 'usage-pane',
      surface,
      component: 'Pane',
      requestId: 'usage',
      props: paneProps(),
    } as never)
    await ui.press({ key: 'tab-context' })
    const drawn = JSON.stringify(await ui.drawn())
    expect(drawn).toContain('Context, selected')
    expect(drawn).toContain('cart.ts')
    expect(drawn).toContain(' · 2 times')
    expect(drawn).not.toContain('×')
    expect(drawn).not.toContain('━')
    await ui.unmount()
  })

  test(`${surface}: the transcript lines and the chip can be switched off`, async ($, on) => {
    const { stored } = engine(on, () => 88_223)
    // Saved by an older or damaged copy: what isn't valid falls back to the defaults.
    stored.set('display', { chip: 'yes', limitWarn: { amber: 90, red: 50 } })
    await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
    await $.turn.start({ text: 'hi', turnId: 't1' })
    await step($, 't1', 0)
    await $.turn.complete({ answer: 'done', durationMs: 1000, isAborted: false, turnId: 't1', reason: 'answer', usage: STEP_USAGE })

    const ui = await $.ui.mount({
      plugin: 'usage-pane',
      surface,
      component: 'Pane',
      requestId: 'usage',
      props: paneProps(),
    } as never)
    await ui.press({ key: 'tab-settings' })
    await ui.press({ key: 'settings-section-display' })
    let drawn = await ui.drawn()
    expect(switchOf(drawn, 'show-lines')).toBe('on')
    expect(switchOf(drawn, 'show-chip')).toBe('on')
    expect(propsOf(drawn, 'warn-limits')?.value).toBe('75-90')
    expect(propsOf(drawn, 'warn-context')?.value).toBe('auto')

    await setSwitch(ui, 'show-lines', 'off')
    await setSwitch(ui, 'show-chip', 'off')
    expect(stored.get('display')).toEqual({
      transcriptLines: false,
      chip: false,
      contextWarn: null,
      limitWarn: { amber: 75, red: 90 },
      weeklyRecap: true,
      statusLine: true,
    })
    expect((await ui.find({ key: 'display' }))?.text).toContain('Open the pane with /usage-pane')

    const line = await $.ui.mount({
      plugin: 'usage-pane',
      surface,
      component: 'Placed',
      props: { id: 'p-t1', plugin: 'usage-pane' },
    } as never)
    expect(await line.find({ key: 'prompt-usage-p-t1' })).toBeUndefined()
    const chip = await $.ui.mount({
      plugin: 'usage-pane',
      surface,
      component: 'BesidePrompt',
      props: { maxColumns: 30, floatRows: 0, floatColumns: 0, isWorking: false, view: {} },
    })
    expect(await chip.find({ key: 'usage-chip' })).toBeUndefined()

    // On again: the lines come back, the earlier ones too.
    await setSwitch(ui, 'show-lines', 'on')
    await setSwitch(ui, 'show-chip', 'on')
    expect((await line.find({ key: 'prompt-usage-p-t1' }))?.text).toContain('in')
    expect(await chip.find({ key: 'usage-chip' })).toBeDefined()
    drawn = await ui.drawn()
    expect(switchOf(drawn, 'show-chip')).toBe('on')
    await line.unmount()
    await chip.unmount()
    await ui.unmount()
  })

  test(`${surface}: your warning levels colour the bars`, async ($, on) => {
    const { stored } = engine(on, () => 240_000)
    stored.set('display', {
      transcriptLines: true,
      chip: true,
      contextWarn: { amber: 50, red: 70 },
      limitWarn: { amber: 50, red: 75 },
    })
    await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
    // Context at 60%, the 5-hour limit at 60%: amber at the saved levels.
    await $.session.measure(measured(240_000, 60))

    const ui = await $.ui.mount({
      plugin: 'usage-pane',
      surface,
      component: 'Pane',
      requestId: 'usage',
      props: paneProps(),
    } as never)
    // The figure beside each bar takes the bar's colour.
    const colour = async (key: string) => colourOf(nodeOf(await ui.drawn(), key), '60%')
    expect(await colour('context')).toBe('warning')
    expect(await colour('limits')).toBe('warning')
    expect(await ui.find({ key: 'compact-now-context' })).toBeDefined()

    // Back to the defaults: near auto-compact (amber at 77%) and 75% for the limits.
    await ui.press({ key: 'tab-settings' })
    await ui.press({ key: 'settings-section-display' })
    await ui.select({ key: 'warn-context', value: 'auto' } as never)
    await ui.select({ key: 'warn-limits', value: '75-90' } as never)
    expect((await ui.find({ key: 'display' }))?.text).toContain(
      'Now amber at 77% and red at 87%, as auto-compact is at 92%.',
    )
    expect(stored.get('display')).toEqual({
      transcriptLines: true,
      chip: true,
      contextWarn: null,
      limitWarn: { amber: 75, red: 90 },
      weeklyRecap: true,
      statusLine: true,
    })
    await ui.press({ key: 'tab-now' })
    expect(await colour('context')).toBe('claude')
    expect(await colour('limits')).toBe('none')
    expect(await ui.find({ key: 'compact-now-context' })).toBeUndefined()
    await ui.unmount()
  })

  test(`${surface}: the pane saves a usage report and links to it`, async ($, on) => {
    const { files, toasts } = engine(on, () => 88_223)
    await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
    const ui = await $.ui.mount({
      plugin: 'usage-pane',
      surface,
      component: 'Pane',
      requestId: 'usage',
      props: paneProps(),
    } as never)
    const linkIn = async () => propsOf(await ui.drawn(), 'open-report')
    expect(await linkIn()).toBeUndefined()

    await ui.press({ key: 'save-report' })
    const [path] = [...files.keys()]
    expect(path).toMatch(/^\/Users\/me\/\.claude\/usage-reports\/\d{4}-\d\d-\d\d-\d{4}-shop\.md$/)
    expect(toasts.at(-1)).toBe(`Usage report saved to ${(path ?? '').replace('/Users/me', '~')}`)
    expect(String((await linkIn())?.text)).toMatch(new RegExp(`^\\[Open the \\d\\d:\\d\\d report\\]\\(file://${path}\\)$`))
    await ui.unmount()
  })

  test(`${surface}: the session's cost splits by model`, async ($, on) => {
    let cost = 0
    const { agents } = engine(on, () => 88_223, () => cost)
    await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
    const mount = () =>
      $.ui.mount({ plugin: 'usage-pane', surface, component: 'Pane', requestId: 'usage', props: paneProps() } as never)
    const done = (turnId: string) =>
      $.turn.complete({ answer: 'done', durationMs: 1000, isAborted: false, turnId, reason: 'answer', usage: STEP_USAGE })

    // One model did it all: a single line.
    await $.turn.start({ text: 'plan it', turnId: 't1' })
    await step($, 't1', 0)
    cost = 0.5
    await done('t1')
    let ui = await mount()
    // The cost by model is in the session card's details.
    expect(await ui.find({ key: 'by-model' })).toBeUndefined()
    await ui.press({ key: 'session-details' })
    expect((await ui.find({ key: 'by-model' }))?.text).toContain('All on Opus 5.5 · main conversation')
    await ui.unmount()

    // A Haiku agent runs during the next prompt: its cost is its own, not the prompt's.
    await $.turn.start({ text: 'explore it', turnId: 't2' })
    await step($, 't2', 0)
    agents.push({ ...EXPLORER, model: 'haiku', cost: { usd: 0.4 }, usage: [HAIKU_USAGE, HAIKU_USAGE] } as AgentInfo)
    cost = 1.5
    await done('t2')
    ui = await mount()
    let byModel = (await ui.find({ key: 'by-model' }))?.text ?? ''
    for (const part of ['By model', 'Opus 5.5', '~$1.10', '73%', 'main conversation', 'Haiku 4.5', '~$0.40', '27%', '1 agent']) {
      expect(byModel).toContain(part)
    }
    expect(byModel.indexOf('Opus 5.5')).toBeLessThan(byModel.indexOf('Haiku 4.5'))
    expect(byModel).not.toContain('Not split')
    expect((await ui.find({ key: 'background' }))?.text).toContain('Explore · Haiku 4.5')
    await ui.unmount()

    // Spend outside prompts and agents (a compaction, say) stays unsplit.
    cost = 1.8
    await $.session.measure({ ...usage(88_223, 1.8), changed: ['cost'] } as never)
    ui = await mount()
    byModel = (await ui.find({ key: 'by-model' }))?.text ?? ''
    expect(byModel).toContain('Not split')
    expect(byModel).toContain('~$0.30')
    expect(byModel).toContain('compaction')
    await ui.unmount()
  })

  test(`${surface}: the minimized widget is a glance`, async ($, on) => {
    engine(on, () => 88_223)
    await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })

    const ui = await $.ui.mount({
      plugin: 'usage-pane',
      surface,
      component: 'Pane',
      requestId: 'usage',
      props: paneProps('widget'),
    } as never)
    const drawn = JSON.stringify(await ui.drawn())
    expect(drawn).toContain('22%')
    expect(drawn).not.toContain('Compaction')
    // The status line comes first.
    expect(drawn).toContain('All clear')
    await ui.unmount()
  })
}

test('desktop: a task row in the agent list shows its tokens and cost', async ($, on) => {
  engine(on, () => 88_223)

  const ui = await $.ui.mount({
    plugin: 'usage-pane',
    surface: 'desktop',
    component: 'AgentRow',
    props: {
      id: 'agent-1',
      description: 'Explore the codebase',
      type: 'Explore',
      status: 'running',
      kind: 'local_agent',
      taskStatus: 'running',
      tokenCount: 45_200,
      tokenSamples: [45_200],
      cost: { usd: 0.12 },
      hasRow: true,
      isHidden: false,
      rowIds: ['agent-1'],
    },
  } as never)
  const drawn = JSON.stringify(await ui.drawn())
  expect(drawn).toContain('45.2k tokens · ~$0.12')
  await ui.unmount()
})

test('desktop: a finished subagent\'s notification shows what it used', async ($, on) => {
  const { agents } = engine(on, () => 88_223)
  agents.push({ ...EXPLORER, status: 'completed', taskStatus: 'completed' } as AgentInfo)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })

  const ui = await $.ui.mount({
    plugin: 'usage-pane',
    surface: 'desktop',
    component: 'UserMessage',
    props: {
      text: 'Agent "Explore the codebase" completed',
      origin: { kind: 'task-notification' },
      isExpanded: false,
      task: { id: 'a1', status: 'completed' },
    },
  } as never)
  const line = (await ui.find({ key: 'task-usage-a1' }))?.text ?? ''
  expect(line).toContain('Explore · 45.2k tokens · ~$0.12')
  await ui.unmount()

  // A prompt row with no task is left as it was.
  const plain = await $.ui.mount({
    plugin: 'usage-pane',
    surface: 'desktop',
    component: 'UserMessage',
    props: { text: 'hi', origin: { kind: 'composer' }, isExpanded: false },
  } as never)
  expect(JSON.stringify(await plain.drawn())).not.toContain('tokens')
  await plain.unmount()
})

test('desktop: a finished shell\'s notification shows what it cost', async ($, on) => {
  engine(on, () => 88_223)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  await $.tool.call({
    tool: 'Bash',
    command: 'npm test',
    description: 'Run tests',
    run_in_background: true,
    tool_use_id: 'toolu_b',
  } as never)
  await $.prompt.submit({
    text: '<task-notification>\n<task-id>b2</task-id>\n<status>completed</status>\n</task-notification>',
    wait: false,
    origin: { kind: 'task-notification' },
  } as never)

  const ui = await $.ui.mount({
    plugin: 'usage-pane',
    surface: 'desktop',
    component: 'UserMessage',
    props: {
      text: 'Background command "npm test" completed',
      origin: { kind: 'task-notification' },
      isExpanded: false,
      task: { id: 'b2', status: 'completed' },
    },
  } as never)
  expect((await ui.find({ key: 'task-usage-b2' }))?.text).toContain('Shell · output ≈3.1k tokens')
  await ui.unmount()
})

test('desktop: the chip beside the message box toggles the pane', async ($, on) => {
  const { panes, agents } = engine(on, () => 88_223)
  agents.push(EXPLORER)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const opensAtStart = panes.opens

  const ui = await $.ui.mount({
    plugin: 'usage-pane',
    surface: 'desktop',
    component: 'BesidePrompt',
    props: { maxColumns: 30, floatRows: 0, floatColumns: 0, isWorking: false, view: {} },
  })
  const chip = JSON.stringify(await ui.drawn({ in: 'usage-chip' }))
  expect(chip).toContain('Usage')
  expect(chip).toContain('22%')
  expect(chip).toContain('⟳1')

  // A click in the chip: down then up with the left button.
  panes.isOpen = false
  await ui.pointer({ type: 'down', x: 2, y: 0, button: 'left' })
  await ui.pointer({ type: 'up', x: 2, y: 0, button: 'left' })
  expect(panes.opens).toBe(opensAtStart + 1)

  await ui.pointer({ type: 'down', x: 2, y: 0, button: 'left' })
  await ui.pointer({ type: 'up', x: 2, y: 0, button: 'left' })
  expect(panes.closes).toBe(1)
  await ui.unmount()
})

test('desktop: the right-click menu has an Open Usage pane row', async ($, on) => {
  const { panes } = engine(on, () => 88_223)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const opensBefore = panes.opens

  const ui = await $.ui.mount({
    plugin: 'usage-pane',
    surface: 'desktop',
    component: 'ContextMenu',
    props: {},
  } as never)
  // The pane opened at session start, so the row offers to close it.
  const row = await ui.find({ key: 'usage-pane' })
  expect(row?.text).toContain('Close Usage pane')
  expect(row?.text).toContain('Context 22%')
  panes.isOpen = false
  await ui.press({ key: 'usage-pane' })
  expect(panes.opens).toBe(opensBefore + 1)
  await ui.unmount()
})

test('what a call worked on, and how it fits', async () => {
  const bases = ['/Users/me/code/shop']
  expect(targetOf('Read', { file_path: CART }, bases).label).toBe('src/checkout/cart.ts')
  expect(targetOf('Read', { file_path: '/Users/me/notes/todo.md' }, bases).label).toBe('~/notes/todo.md')
  expect(targetOf('Grep', { pattern: 'TODO', path: '/Users/me/code/shop/src' }, bases).label).toBe('TODO in src')
  expect(targetOf('WebFetch', { url: 'https://www.example.com/docs/api?x=1' }, bases).label).toBe('example.com/docs/api')
  expect(targetOf('Agent', { description: 'Explore the codebase', prompt: 'look around' }, bases).label).toBe(
    'Explore the codebase',
  )
  expect(targetOf('Read', { file_path: CART }, bases).key).toBe(targetOf('Read', { file_path: CART, offset: 5 }, bases).key)
  expect(toolName('mcp__github__get_issue')).toBe('github get_issue')
  expect(toolName('mcp__00000000-1111-4222-8333-444444444444__read')).toBe('read')
  expect(fitLabel('.claude-plugin/types/claude-code/index.d.ts', 24, true)).toBe('…/claude-code/index.d.ts')
  expect(fitLabel('npm run build && npm test', 12, false)).toBe('npm run bui…')
})

test('/usage-report saves the session\'s prompts, agents, context and cost', async ($, on) => {
  let cost = 3.2
  const { files, agents } = engine(on, () => 88_223, () => cost)
  agents.push(EXPLORER)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })

  const prompts: [string, string, number][] = [
    ['t1', 'fix the cart checkout\nand its tests', 3.28],
    ['t2', 'now update | the docs', 3.6],
  ]
  for (const [turnId, text, costAfter] of prompts) {
    await $.turn.start({ text, turnId })
    await step($, turnId, 0)
    cost = costAfter
    await $.turn.complete({ answer: 'done', durationMs: 1000, isAborted: false, turnId, reason: 'answer', usage: STEP_USAGE })
  }

  const answer = (await $.command.run({ command: 'usage-report', args: '' } as never)) as { text?: string }
  const [path] = [...files.keys()]
  expect(path).toMatch(/^\/Users\/me\/\.claude\/usage-reports\/\d{4}-\d\d-\d\d-\d{4}-shop\.md$/)
  expect(answer.text).toBe(`Saved the usage report to ${(path ?? '').replace('/Users/me', '~')}`)

  const report = files.get(path ?? '') ?? ''
  for (const part of [
    '# Usage report: shop',
    ' · Opus 5.5 · session started ',
    ' (2h 0m ago)',
    'Project: `~/code/shop`',
    'Covers 2 prompts since',
    '## Summary',
    '| Cost estimate | ~$3.60 at API prices, not a bill |',
    '| Prompts | 2 |',
    '| Context | 88.2k of 400k (22%), auto-compact at 92% |',
    '| 5-hour limit | 5%, resets ',
    '| Weekly limit | 31% |',
    '## Costliest prompts',
    '1. ~$0.32 · ',
    '· now update | the docs · 314k in, 1.3k out',
    '| # | Started | Prompt | In | Cached | Out | Requests | Context | Took | Cost |',
    '| fix the cart checkout | 314k | 99% | 1.3k | 1 |',
    'now update \\| the docs',
    '## Cost by model',
    '| Model | Cost | Share | Used by | Requests | In | Cached | Out |',
    '| Opus 5.5 | ~$0.40 | 11% | main conversation | 2 | 628k | 99% | 2.6k |',
    '| Not split by model | ~$3.20 | 89% | compaction,',
    "Each agent's cost is the engine's own figure for it.",
    '## Agents',
    '| Explore the codebase | Explore | Sonnet 5.5 | 45.2k | ~$0.12 |',
    '1 agent used 45.2k tokens, ~$0.12.',
    '## What fills the context',
    '| Tool use | 17.1k |',
    '- 11k · Read src/checkout/cart.ts ×2',
    'not a bill',
  ]) {
    expect(report).toContain(part)
  }
  expect(report).not.toContain('## Background work')

  // A second report in the same minute is a new file beside the first.
  await $.command.run({ command: 'usage-report', args: '' } as never)
  expect([...files.keys()][1]).toBe((path ?? '').replace(/\.md$/, '-2.md'))
})

test('a report before any prompt, in a session with no transcript', async ($, on) => {
  const { files, where } = engine(on, () => 88_223)
  where.transcript = ''
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  await $.command.run({ command: 'usage-report', args: '' } as never)
  const [path] = [...files.keys()]
  expect(path).toMatch(/^\/Users\/me\/code\/shop\/\.claude\/usage-reports\/.+-shop\.md$/)
  const report = files.get(path ?? '') ?? ''
  expect(report).toContain('No prompts yet in this session.')
  expect(report).toContain('| Prompts | 0 |')
  expect(report).not.toContain('## Prompts')
  expect(report).not.toContain('## Costliest prompts')
})

test('report names, folders and links', async () => {
  const at = new Date(2026, 11, 9, 14, 32).getTime()
  expect(reportFileName(at, '/Users/me/Claude Code/Context window and token')).toBe(
    '2026-12-09-1432-Context-window-and-token.md',
  )
  expect(reportFileName(at, null)).toBe('2026-12-09-1432-session.md')
  expect(reportsDir('/Users/me/.claude/projects/-x/abc.jsonl', '/Users/me/code/shop')).toBe('/Users/me/.claude/usage-reports')
  expect(reportsDir('C:\\Users\\me\\.claude\\projects\\x\\a.jsonl', null)).toBe('C:\\Users\\me\\.claude\\usage-reports')
  expect(reportsDir(null, '/Users/me/code/shop')).toBe('/Users/me/code/shop/.claude/usage-reports')
  expect(fileUrl('/Users/me/.claude/usage-reports/a b.md')).toBe('file:///Users/me/.claude/usage-reports/a%20b.md')
  // A # or ? in a folder name is part of the path, not a fragment or a query.
  expect(fileUrl('/Users/me/C# notes/what?/r.md')).toBe('file:///Users/me/C%23%20notes/what%3F/r.md')
  expect(fileUrl('C:\\Users\\me\\100% done\\r.md')).toBe('file:///C:/Users/me/100%25%20done/r.md')
  expect(fileUrl('/Users/me/café/r.md')).toBe('file:///Users/me/caf%C3%A9/r.md')
  expect(snippet('\n  fix   the cart\nmore')).toBe('fix the cart')
  expect(snippet('x'.repeat(100))).toBe(`${'x'.repeat(79)}…`)
  expect(snippet('  \n ')).toBeNull()
})

test('cost by model: splits, merges and what is left over', async () => {
  const opus = { input: 1_000, cacheWrite: 0, cached: 0, output: 1_000, requests: 1 }
  const haiku = { input: 4_000, cacheWrite: 0, cached: 0, output: 0, requests: 1 }
  const cents = (n: number | null | undefined) => (n === null || n === undefined ? n : Math.round(n * 100) / 100)

  // One model takes it all; two split it by their tokens' weight (output counts five times).
  expect(splitCost({ a: opus }, 1)).toEqual({ a: 1 })
  const split = splitCost({ a: opus, b: haiku }, 1)
  expect([cents(split.a), cents(split.b)]).toEqual([0.6, 0.4])

  // What agents added while a prompt ran comes off it; not knowing, the prompt claims none.
  expect(cents(mainCostOf(1, 0.2, 0.6))).toBe(0.6)
  expect(mainCostOf(0.1, 0, 0.5)).toBe(0)
  expect(mainCostOf(1, undefined, 0.6)).toBeNull()

  // An agent's model by what answered it, else the alias it was started on.
  expect(agentModelName({ model: 'haiku', models: {} })).toBe('Haiku')
  expect(agentModelName({ model: 'haiku', models: { 'claude-haiku-4-5-20251001': haiku } })).toBe('Haiku 4.5')

  const agent: BgAgent = {
    id: 'x',
    description: 'look around',
    type: 'Explore',
    status: 'completed',
    label: '',
    startTime: 0,
    endedAt: 1,
    tokens: 4_000,
    window: null,
    samples: [],
    costUsd: 0.3,
    model: 'haiku',
    models: { 'claude-haiku-4-5-20251001': haiku },
  }
  const main = {
    models: {
      'claude-haiku-4-5': { ...haiku, costUsd: 0.1 },
      'claude-opus-5-5': { ...opus, costUsd: 2 },
    },
    costMark: 3,
  }
  // A dated and an undated id of one model are one row; the rest of the estimate is last.
  const breakdown = modelBreakdown({ main, current: null, agents: [agent], costUsd: 3, isPriceGuessed: true })
  expect(
    breakdown.rows.map(r => [r.model, cents(r.costUsd), Math.round((r.share ?? 0) * 100), r.model !== null ? usedBy(r) : '']),
  ).toEqual([
    ['Opus 5.5', 2, 67, 'main conversation'],
    ['Haiku 4.5', 0.4, 13, 'main + 1 agent'],
    [null, 0.6, 20, ''],
  ])
  expect(breakdown.isPriceGuessed).toBe(true)

  // Without an estimate the rows carry tokens alone, heaviest first, and nothing is left over.
  const tokensOnly = modelBreakdown({ main, current: null, agents: [agent], costUsd: null, isPriceGuessed: false })
  expect(tokensOnly.totalUsd).toBeNull()
  expect(tokensOnly.rows.map(r => [r.model, r.costUsd])).toEqual([
    ['Haiku 4.5', null],
    ['Opus 5.5', null],
  ])

  // An estimate lower than the last one counted means /clear: the count starts over.
  const prompt = { model: 'claude-opus-5-5', models: { 'claude-opus-5-5': opus } } as unknown as PromptUsage
  let ledger = addPrompt(NO_MAIN_MODELS, prompt, 0.5, 0.5)
  ledger = addPrompt(ledger, prompt, 0.25, 1)
  expect(cents(ledger.models['claude-opus-5-5']?.costUsd)).toBe(0.75)
  expect(ledger.models['claude-opus-5-5']?.requests).toBe(2)
  ledger = addPrompt(ledger, prompt, 0.1, 0.1)
  expect(cents(ledger.models['claude-opus-5-5']?.costUsd)).toBe(0.1)
  expect(ledger.models['claude-opus-5-5']?.requests).toBe(1)
})

test('the first start brings over what the mod saved as usage-band', async ($, on) => {
  const { stored, toasts, disk } = engine(on, () => 88_223)
  const folder = '/Users/me/.claude/plugins/store'
  const history = {
    days: {
      [localDay(1)]: { '/Users/me/code/garden': { input: 50_000, cached: 900_000, output: 20_000, costUsd: 2.5, prompts: 4 } },
    },
  }
  disk.set(
    `${folder}/usage-band_inline-0123abcd.json`,
    JSON.stringify({
      history,
      alerts: { context: 70, limit: 90, promptCost: 2, forecast: 60, sound: false, notify: false },
      historyMetric: 'cost',
      historySplit: 'project',
    }),
  )
  // Another marketplace's copy, and this mod's own file, are not it.
  disk.set(`${folder}/usage-band_elsewhere-0123abcd.json`, JSON.stringify({ historyMetric: 'tokens' }))
  disk.set(`${folder}/usage-pane_inline-4567cdef.json`, '{}')
  // What this mod saved already stays.
  stored.set('historySplit', 'model')
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })

  expect(stored.get('history')).toEqual(history)
  expect(stored.get('historyMetric')).toBe('cost')
  expect(stored.get('historySplit')).toBe('model')
  expect((stored.get('alerts') as { context: number }).context).toBe(70)
  expect((stored.get('carriedOver') as { from: string }).from).toBe('usage-band_inline-0123abcd.json')
  expect(toasts).toContain('Brought over your usage history and settings from usage-band')

  // The pane reads what came over: the history chart in cost, and yesterday's figure.
  const ui = await $.ui.mount({ plugin: 'usage-pane', surface: 'desktop', component: 'Pane', requestId: 'usage', props: paneProps() } as never)
  await ui.press({ key: 'tab-history' })
  expect((await ui.find({ key: 'history' }))?.text).toContain('~$2.50')
  await ui.unmount()

  // It looks once: a later start leaves the store alone.
  toasts.length = 0
  stored.delete('historyMetric')
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  expect(stored.get('historyMetric')).toBeUndefined()
  expect(toasts).not.toContain('Brought over your usage history and settings from usage-band')
})

test('a first start with nothing to bring over', async ($, on) => {
  const { stored, toasts } = engine(on, () => 88_223)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  expect((stored.get('carriedOver') as { from: string | null }).from).toBeNull()
  expect(stored.get('history')).toBeUndefined()
  expect(toasts.some(t => t.includes('Brought over'))).toBe(false)
})

test('which store file is the old one', async () => {
  expect(marketplaceOf('/Users/me/.claude/plugins/cache/local-mods/usage-pane/1.0.0')).toBe('local-mods')
  expect(marketplaceOf('C:\\Users\\me\\.claude\\plugins\\cache\\local-mods\\usage-pane\\1.0.0')).toBe('local-mods')
  expect(marketplaceOf('/Users/me/.claude/dev-mods/abc/usage-pane')).toBe('inline')
  const entry = (name: string, mtimeMs = 0, kind = 'file') => ({ name, kind, mtimeMs })
  expect(
    storeFileOf(
      [
        entry('usage-band_local-mods-aaaa.json', 1),
        entry('usage-band_local-mods-bbbb.json', 5),
        entry('usage-band_local-mods-extra-cccc.json', 9),
        entry('usage-band_local-mods-dddd.json', 9, 'dir'),
        entry('usage-pane_local-mods-eeee.json', 9),
      ],
      'usage-band',
      'local-mods',
    ),
  ).toBe('usage-band_local-mods-bbbb.json')
  expect(storeFileOf([entry('usage-band_inline-aaaa.json')], 'usage-band', 'local-mods')).toBeNull()
})

test("the old file is the one from the marketplace the mod's own store file names", async ($, on) => {
  const { stored, disk, own } = engine(on, () => 88_223)
  const folder = '/Users/me/.claude/plugins/store'
  // A marketplace in a local folder loads the mod from there: its folder names no marketplace.
  own.path = `${folder}/usage-pane_local-mods-4567cdef.json`
  const day = { input: 1_000, cached: 2_000, output: 300, costUsd: 0.5, prompts: 1 }
  disk.set(`${folder}/usage-band_local-mods-0123abcd.json`, JSON.stringify({ history: { days: { [localDay(2)]: { '/Users/me/code/garden': day } } } }))
  disk.set(`${folder}/usage-band_inline-89abcdef.json`, JSON.stringify({ history: { days: { [localDay(3)]: { '/Users/me/code/other': day } } } }))
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })

  expect((stored.get('carriedOver') as { from: string }).from).toBe('usage-band_local-mods-0123abcd.json')
  const days = (stored.get('history') as StoredHistory).days
  expect(days[localDay(2)]?.['/Users/me/code/garden']?.costUsd).toBe(0.5)
  expect(days[localDay(3)]).toBeUndefined()
  // The value that told the files apart is gone again.
  expect(stored.has('storeProbe')).toBe(false)
})

test('a 1.0.0 start that found nothing looks again, adding to what the mod saved since', async ($, on) => {
  const { stored, disk, own, toasts } = engine(on, () => 88_223)
  const folder = '/Users/me/.claude/plugins/store'
  own.path = `${folder}/usage-pane_local-mods-4567cdef.json`
  const shop = (costUsd: number, prompts: number) => ({ input: 1_000, cached: 2_000, output: 300, costUsd, prompts })
  disk.set(
    `${folder}/usage-band_local-mods-0123abcd.json`,
    JSON.stringify({
      history: { days: { [localDay(1)]: { '/Users/me/code/shop': shop(2, 4) }, [localDay(0)]: { '/Users/me/code/shop': shop(1, 2) } } },
      alerts: { context: 70, limit: 90, promptCost: 2, forecast: 60, sound: false, notify: true },
    }),
  )
  stored.set('carriedOver', { from: null, at: 1 })
  stored.set('history', { days: { [localDay(0)]: { '/Users/me/code/shop': shop(0.5, 1) } } })
  stored.set('alerts', { context: 80, limit: 90, promptCost: 1, forecast: 60, sound: true, notify: false })
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })

  const days = (stored.get('history') as StoredHistory).days
  expect(days[localDay(1)]?.['/Users/me/code/shop']?.prompts).toBe(4)
  // Today has both: what usage-band counted before the move and what usage-pane counted after.
  expect(days[localDay(0)]?.['/Users/me/code/shop']?.prompts).toBe(3)
  expect(days[localDay(0)]?.['/Users/me/code/shop']?.costUsd).toBe(1.5)
  // A setting the mod has saved stays its own.
  expect((stored.get('alerts') as { notify: boolean }).notify).toBe(false)
  expect(stored.get('carriedOver')).toEqual({ from: 'usage-band_local-mods-0123abcd.json', at: expect.anything(), version: 2 } as never)
  expect(toasts).toContain('Brought over your usage history and settings from usage-band')

  // Once found, it doesn't look again.
  toasts.length = 0
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  expect((stored.get('history') as StoredHistory).days[localDay(1)]?.['/Users/me/code/shop']?.prompts).toBe(4)
  expect(toasts.some(t => t.includes('Brought over'))).toBe(false)
})

test('store files, marks and merging', async () => {
  expect(marketplaceOfStoreFile('usage-pane_local-mods-595e16969040.json', 'usage-pane')).toBe('local-mods')
  expect(marketplaceOfStoreFile('usage-pane_inline-2a726e1da85a.json', 'usage-pane')).toBe('inline')
  expect(marketplaceOfStoreFile('usage-band_local-mods-595e16969040.json', 'usage-pane')).toBeNull()
  expect(marketplaceOfStoreFile('usage-pane_local-mods.json', 'usage-pane')).toBeNull()

  expect(shouldCarryOver(undefined)).toBe(true)
  expect(shouldCarryOver({ from: null, at: 1 })).toBe(true)
  expect(shouldCarryOver({ from: 'usage-band_inline-aa.json', at: 1 })).toBe(false)
  expect(shouldCarryOver({ from: null, at: 1, version: 2 })).toBe(false)

  expect(mergeSum({ days: { a: { x: { n: 1, s: 'kept' } } } }, { days: { a: { x: { n: 2, s: 'old' } }, b: { y: { n: 3 } } } })).toEqual({
    days: { a: { x: { n: 3, s: 'kept' } }, b: { y: { n: 3 } } },
  })
})

/** Wednesday 9 December 2026, noon: its week began on Monday the 7th. */
const WEDNESDAY = new Date(2026, 11, 9, 12).getTime()
const daysBefore = (n: number) => dayKey(new Date(2026, 11, 9 - n, 12).getTime())
const spent = (costUsd: number) => ({ input: 1_000, cached: 9_000, output: 0, costUsd, prompts: 1 })

test('budgets count every session and project, and alert at 80% and 100%', async ($, on) => {
  let cost = 3.2
  const { stored, toasts, where, files, reader } = engine(on, () => 88_223, () => cost, WEDNESDAY)
  where.root = '/Users/me/code/shop'
  stored.set('history', {
    days: {
      // Today, written by other sessions; Monday; and last Sunday, a week before this one.
      [daysBefore(0)]: { '/Users/me/code/garden': spent(2), '/Users/me/code/shop': spent(0.5) },
      [daysBefore(2)]: { '/Users/me/code/shop': spent(10) },
      [daysBefore(3)]: { '/Users/me/code/shop': spent(100) },
    },
  })
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const mount = () =>
    $.ui.mount({ plugin: 'usage-pane', surface: 'desktop', component: 'Pane', requestId: 'usage', props: paneProps() } as never)
  const prompt = async (turnId: string, costAfter: number) => {
    await $.turn.start({ text: 'work', turnId })
    await step($, turnId, 0)
    cost = costAfter
    await $.turn.complete({ answer: 'done', durationMs: 1000, isAborted: false, turnId, reason: 'answer', usage: STEP_USAGE })
  }

  let ui = await mount()
  await ui.press({ key: 'tab-settings' })
  await ui.press({ key: 'settings-section-budgets' })
  await ui.select({ key: 'budget-all-daily', value: '5' } as never)
  await ui.select({ key: 'budget-project-weekly', value: '25' } as never)
  const none = { daily: null, weekly: null }
  expect(stored.get('budgets')).toEqual({
    measure: 'cost',
    all: { cost: { daily: 5, weekly: null }, tokens: none },
    projects: { '/Users/me/code/shop': { cost: { daily: null, weekly: 25 }, tokens: none } },
  })
  // Each measure keeps its own amounts.
  await ui.select({ key: 'budget-measure', value: 'tokens' } as never)
  expect(propsOf(await ui.drawn(), 'budget-all-daily')?.value).toBe('off')
  await ui.select({ key: 'budget-measure', value: 'cost' } as never)
  expect(propsOf(await ui.drawn(), 'budget-all-daily')?.value).toBe('5')
  // Under 80%, no alert yet.
  expect(toasts.some(t => t.includes('budget'))).toBe(false)
  await ui.unmount()

  // $1.50 here: all projects today come to $4, 80% of $5.
  await prompt('t1', 4.7)
  expect(toasts).toContain("⚠ You've used 80% of today's $5 budget ($4)")

  ui = await mount()
  await ui.press({ key: 'tab-now' })
  const budget = (await ui.find({ key: 'budget' }))?.text ?? ''
  for (const part of [
    'Budget',
    'All projects',
    'Today',
    '80%',
    '$4 of $5 · $1 left',
    'shop (this project)',
    'This week',
    // Monday's $10, today's $0.50 from another session and $1.50 here; last week's $100 isn't in it.
    '48%',
    '$12 of $25 · $13 left · resets Mon',
  ]) {
    expect(budget).toContain(part)
  }
  await ui.unmount()

  // Past the budget: the 100% alert, once.
  await prompt('t2', 5.9)
  expect(toasts).toContain("⛔ You're over today's $5 budget ($5.20)")
  toasts.length = 0
  await prompt('t3', 5.9)
  expect(toasts.some(t => t.includes('budget'))).toBe(false)
  expect(stored.get('budgetAlerts')).toEqual([`${daysBefore(0)}|all|daily|cost|5|80`, `${daysBefore(0)}|all|daily|cost|5|100`])

  // The report's summary has each budget.
  await $.command.run({ command: 'usage-report', args: '' } as never)
  const report = [...files.values()][0] ?? ''
  expect(report).toContain('| Budget, today (all projects) | $5.20 of $5 (104%) |')
  expect(report).toContain('| Budget, this week (shop) | $13.20 of $25 (53%) |')

  // In words for a screen reader: no bars, the same figures.
  reader.isOn = true
  ui = await mount()
  const spoken = (await ui.find({ key: 'budget' }))?.text ?? ''
  expect(spoken).toContain('104%')
  expect(spoken).toContain('$5.20 of $5 · $0.20 over')
  expect(spoken).not.toContain('━')
  await ui.unmount()
})

test('a budget alert another session raised is not raised again', async ($, on) => {
  let cost = 3.2
  const { stored, toasts } = engine(on, () => 88_223, () => cost, WEDNESDAY)
  stored.set('budgets', { measure: 'cost', all: { cost: { daily: 5, weekly: null } }, projects: {} })
  stored.set('history', { days: { [daysBefore(0)]: { '/Users/me/code/garden': spent(2.5) } } })
  // Another session got to 80% first; yesterday's alert has had its day.
  stored.set('budgetAlerts', [`${daysBefore(0)}|all|daily|cost|5|80`, `${daysBefore(1)}|all|daily|cost|5|80`])
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const prompt = async (turnId: string, costAfter: number) => {
    await $.turn.start({ text: 'work', turnId })
    await step($, turnId, 0)
    cost = costAfter
    await $.turn.complete({ answer: 'done', durationMs: 1000, isAborted: false, turnId, reason: 'answer', usage: STEP_USAGE })
  }
  // $4 of $5: this session reaches 80% too, but says nothing.
  await prompt('t1', 4.7)
  expect(toasts.some(t => t.includes('budget'))).toBe(false)
  // Over it: this session is first there, and the list keeps today's alerts alone.
  await prompt('t2', 6)
  expect(toasts).toContain("⛔ You're over today's $5 budget ($5.30)")
  expect(stored.get('budgetAlerts')).toEqual([`${daysBefore(0)}|all|daily|cost|5|80`, `${daysBefore(0)}|all|daily|cost|5|100`])
})

test('budget weeks, days and settings', async () => {
  expect(weekStartKey(WEDNESDAY)).toBe('2026-12-07')
  expect(weekStartKey(new Date(2026, 11, 7, 0, 1).getTime())).toBe('2026-12-07')
  expect(weekStartKey(new Date(2026, 11, 13, 23, 59).getTime())).toBe('2026-12-07')
  expect(periodDays(WEDNESDAY, 'weekly')).toEqual(['2026-12-07', '2026-12-08', '2026-12-09'])
  expect(periodDays(WEDNESDAY, 'daily')).toEqual(['2026-12-09'])

  expect(budgetsOf('nonsense')).toEqual({
    measure: 'cost',
    all: { cost: { daily: null, weekly: null }, tokens: { daily: null, weekly: null } },
    projects: {},
  })
  const saved = budgetsOf({ measure: 'tokens', all: { tokens: { daily: 5e6 } }, projects: { '/x': { cost: { weekly: -1 } } } })
  expect(saved.all.tokens.daily).toBe(5e6)
  expect(saved.projects).toEqual({})
  // A project left with no budget is dropped.
  const one = withBudget(saved, '/x', 'weekly', 25e6)
  expect(one.projects['/x']?.tokens.weekly).toBe(25e6)
  expect(withBudget(one, '/x', 'weekly', null).projects).toEqual({})
})

/** The engine's measurement with a 5-hour reading and a prompt cache of its own. */
function measuredWith(tokens: number, fiveHour: number, resetsAt: number, cache?: { ttl: string; expiresAt: number }) {
  return {
    ...usage(tokens),
    rateLimits: [{ kind: 'five_hour', percentUsed: fiveHour, resetsAt: new Date(resetsAt).toISOString() }],
    promptCache: cache !== undefined ? { isWarm: true, ...cache } : undefined,
    changed: ['context'],
  } as never
}

test('a limit that passed 90% books a notification for when it resets', async ($, on) => {
  const { clock, booked, cancelled, toasts, notices } = engine(on, () => 88_223)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const resetsAt = clock.now() + 2 * 3_600_000
  booked.length = 0

  // At 85%: under the level, nothing booked.
  await $.session.measure(measuredWith(88_223, 85, resetsAt))
  expect(booked.filter(b => b.key === 'limit-reset-five_hour')).toEqual([])
  // Past 90%: booked for the reset, keyed so a second booking replaces it.
  await $.session.measure(measuredWith(88_223, 96, resetsAt))
  expect(booked.filter(b => b.key === 'limit-reset-five_hour')).toEqual([
    { text: 'Your 5-hour limit has reset. It had reached 96%.', key: 'limit-reset-five_hour', at: resetsAt, untilBack: undefined },
  ])
  // The same reading again books nothing new.
  await $.session.measure(measuredWith(88_223, 96, resetsAt))
  expect(booked.filter(b => b.key === 'limit-reset-five_hour')).toHaveLength(1)

  // At the reset: a pop-up here, and no second notification, which the app raises itself.
  await clock.advance(2 * 3_600_000 + 1_000)
  expect(toasts).toContain('⏰ Your 5-hour limit has reset. It had reached 96%.')
  expect(notices).toEqual([])
  expect(cancelled).toEqual([])
})

test('in a terminal, the limit reset reminder comes from the session, once across sessions', async ($, on) => {
  const { clock, booked, surfaces, toasts, notices, stored } = engine(on, () => 88_223)
  surfaces.list = ['terminal']
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const resetsAt = clock.now() + 3_600_000
  await $.session.measure(measuredWith(88_223, 100, resetsAt))
  expect(booked).toEqual([])
  // Another session already said it: this one stays quiet.
  stored.set('resetsReminded', [`five_hour|${resetsAt}`])
  await clock.advance(3_600_000 + 1_000)
  expect(toasts.some(t => t.startsWith('⏰'))).toBe(false)
  expect(notices).toEqual([])
})

test('the limit reset reminder fires once per reset in a terminal', async ($, on) => {
  const { clock, surfaces, toasts, notices, stored } = engine(on, () => 88_223)
  surfaces.list = ['terminal']
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const resetsAt = clock.now() + 3_600_000
  await $.session.measure(measuredWith(88_223, 100, resetsAt))
  await clock.advance(3_600_000 + 1_000)
  expect(toasts).toContain('⏰ Your 5-hour limit has reset. It had reached 100%.')
  expect(notices).toEqual(['Your 5-hour limit has reset. It had reached 100%.'])
  expect(stored.get('resetsReminded')).toEqual([`five_hour|${resetsAt}`])
})

test('the cache reminder is booked before it expires, only while idle, and moves with each reply', async ($, on) => {
  const { clock, booked, cancelled, toasts } = engine(on, () => 88_223)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const later = clock.now() + 5 * 3_600_000
  booked.length = 0
  const cacheBooked = () => booked.filter(b => b.key === 'cache-expiry')

  // A 5-minute cache: due a minute before it expires, dropped if you're back first.
  let expiresAt = clock.now() + 5 * 60_000
  await $.session.measure(measuredWith(88_223, 10, later, { ttl: '5m', expiresAt }))
  expect(cacheBooked()).toEqual([
    {
      text: 'The prompt cache expires in 1 minute. Reply before then to keep 88.2k tokens cached.',
      key: 'cache-expiry',
      at: expiresAt - 60_000,
      untilBack: true,
    },
  ])

  // A prompt starts: taken back.
  await $.turn.start({ text: 'go on', turnId: 't1' })
  expect(cancelled).toContain('cache-expiry')
  // Readings while it runs book nothing.
  expiresAt = clock.now() + 60 * 60_000
  await $.session.measure(measuredWith(88_223, 10, later, { ttl: '1h', expiresAt }))
  expect(cacheBooked()).toHaveLength(1)
  // After the reply, its expiry: a 1-hour cache is due five minutes ahead.
  await $.turn.complete({ answer: 'done', durationMs: 1000, isAborted: false, turnId: 't1', reason: 'answer', usage: STEP_USAGE })
  await $.session.measure(measuredWith(88_223, 10, later, { ttl: '1h', expiresAt }))
  expect(cacheBooked().at(-1)?.at).toBe(expiresAt - 5 * 60_000)

  // Set to "When I've left", nothing pops up here when it's due.
  await clock.advance(56 * 60_000)
  expect(toasts.some(t => t.includes('prompt cache'))).toBe(false)
})

test('the cache reminder set to Always pops up in the session; a small context gets none', async ($, on) => {
  let tokens = 12_000
  const { clock, booked, stored, toasts } = engine(on, () => tokens)
  stored.set('alerts', { cacheReminder: 'always' })
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const later = clock.now() + 5 * 3_600_000
  booked.length = 0

  await $.session.measure(measuredWith(12_000, 10, later, { ttl: '5m', expiresAt: clock.now() + 5 * 60_000 }))
  expect(booked.filter(b => b.key === 'cache-expiry')).toEqual([])

  tokens = 88_223
  const expiresAt = clock.now() + 5 * 60_000
  await $.session.measure(measuredWith(88_223, 10, later, { ttl: '5m', expiresAt }))
  expect(booked.filter(b => b.key === 'cache-expiry').at(-1)?.untilBack).toBe(false)
  await clock.advance(4 * 60_000 + 1_000)
  expect(toasts).toContain('⏰ The prompt cache expires in 1 minute. Reply before then to keep 88.2k tokens cached.')
})

test('reminder settings are saved, and the test button sends a notification', async ($, on) => {
  const { stored, notices, toasts, booked, cancelled, clock } = engine(on, () => 88_223)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const resetsAt = clock.now() + 3_600_000
  await $.session.measure(measuredWith(88_223, 95, resetsAt))
  expect(booked.some(b => b.key === 'limit-reset-five_hour')).toBe(true)

  const ui = await $.ui.mount({ plugin: 'usage-pane', surface: 'desktop', component: 'Pane', requestId: 'usage', props: paneProps() } as never)
  await ui.press({ key: 'tab-settings' })
  await ui.press({ key: 'settings-section-reminders' })
  expect((await ui.find({ key: 'reminders' }))?.text).toContain('As notifications')
  // Turned off: the booked reminder is taken back.
  await ui.select({ key: 'remind-limit', value: 'off' } as never)
  expect(cancelled).toContain('limit-reset-five_hour')
  await ui.select({ key: 'remind-cache', value: 'always' } as never)
  await setSwitch(ui, 'remind-notify', 'off')
  const saved = stored.get('alerts') as { limitReset: number | null; cacheReminder: string; remindNotify: boolean }
  expect([saved.limitReset, saved.cacheReminder, saved.remindNotify]).toEqual([null, 'always', false])

  await ui.press({ key: 'remind-test' })
  expect(notices).toContain('Test notification: usage reminders reach you like this')
  expect(toasts).toContain('Sent a test notification through the Claude app')
  await ui.unmount()
})

const TEST_TEXT = 'Test notification: usage reminders reach you like this'

/** Presses Test notification on the Settings tab. */
async function pressTest($: Engine) {
  const ui = await $.ui.mount({ plugin: 'usage-pane', surface: 'desktop', component: 'Pane', requestId: 'usage', props: paneProps() } as never)
  await ui.press({ key: 'tab-settings' })
  await ui.press({ key: 'settings-section-reminders' })
  await ui.press({ key: 'remind-test' })
  await ui.unmount()
}

test('in the desktop app, which takes no notifications from a mod, the system notifier sends them', async ($, on) => {
  const { clock, notifyAnswer, runs, toasts } = engine(on, () => 88_223)
  notifyAnswer.value = { isSent: false, reason: 'no-surface' }
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const resetsAt = clock.now() + 2 * 3_600_000

  // The reset: no app holds it, so the session's timer sends it, through macOS.
  await $.session.measure(measuredWith(88_223, 96, resetsAt))
  // The cache, set to "When I've left": the notification alone, when it's due.
  const expiresAt = clock.now() + 5 * 60_000
  await $.session.measure(measuredWith(88_223, 96, resetsAt, { ttl: '5m', expiresAt }))
  await clock.advance(4 * 60_000 + 1_000)
  const cacheText = 'The prompt cache expires in 1 minute. Reply before then to keep 88.2k tokens cached.'
  expect(runs).toContainEqual(['osascript', '-e', 'on run argv', '-e', 'display notification (item 2 of argv) with title (item 1 of argv)', '-e', 'end run', 'Claude usage', cacheText])
  expect(toasts.some(t => t.includes('prompt cache'))).toBe(false)

  await clock.advance(2 * 3_600_000)
  const resetText = 'Your 5-hour limit has reset. It had reached 96%.'
  expect(toasts).toContain(`⏰ ${resetText}`)
  expect(runs.some(argv => argv.at(-1) === resetText)).toBe(true)
})

test('Windows, WSL and Linux each use their own notifier', async ($, on) => {
  const { notifyAnswer, runs, toasts, where, runAnswer } = engine(on, () => 88_223)
  notifyAnswer.value = { isSent: false, reason: 'no-surface' }
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })

  where.platform = 'windows'
  await pressTest($)
  const windows = runs.at(-1) ?? []
  expect(windows.slice(0, 4)).toEqual(['powershell', '-NoProfile', '-NonInteractive', '-EncodedCommand'])
  expect(windows[4]).toBe(base64Utf16le(toastScript('Claude usage', TEST_TEXT)))
  expect(toasts).toContain('Sent a test notification through Windows')

  where.platform = 'wsl'
  await pressTest($)
  expect(runs.at(-1)?.[0]).toBe('powershell.exe')

  where.platform = 'linux'
  await pressTest($)
  expect(runs.at(-1)).toEqual(['notify-send', 'Claude usage', TEST_TEXT])
  expect(toasts).toContain('Sent a test notification through Linux')

  runAnswer.value = 'missing'
  await pressTest($)
  expect(toasts).toContain("Couldn't send a notification: notify-send isn't installed (it comes with libnotify)")
})

test('notifications turned off in Claude Code stay off, and a hosted session sends none', async ($, on) => {
  const { notifyAnswer, runs, toasts, where } = engine(on, () => 88_223)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })

  notifyAnswer.value = { isSent: false, reason: 'disabled' }
  await pressTest($)
  expect(runs).toEqual([])
  expect(toasts).toContain("Couldn't send a notification: notifications are off in Claude Code's settings")

  notifyAnswer.value = { isSent: false, reason: 'no-surface' }
  where.isHosted = true
  await pressTest($)
  expect(runs).toEqual([])
  expect(toasts).toContain("Couldn't send a notification: this session runs on a server, not your computer")
})

test('a terminal bell shows no text, so the system notifier sends it too', async ($, on) => {
  const { notifyAnswer, runs, toasts } = engine(on, () => 88_223)
  notifyAnswer.value = { isSent: true, channel: 'terminal_bell' }
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  await pressTest($)
  expect(runs.at(-1)?.[0]).toBe('osascript')
  expect(toasts).toContain('Sent a test notification through macOS')
})

test('a cache reminder nothing can send pops up instead', async ($, on) => {
  const { clock, notifyAnswer, runAnswer, where, toasts } = engine(on, () => 88_223)
  notifyAnswer.value = { isSent: false, reason: 'no-surface' }
  where.platform = 'linux'
  runAnswer.value = 'missing'
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  await $.session.measure(measuredWith(88_223, 10, clock.now() + 5 * 3_600_000, { ttl: '5m', expiresAt: clock.now() + 5 * 60_000 }))
  await clock.advance(4 * 60_000 + 1_000)
  expect(toasts).toContain('⏰ The prompt cache expires in 1 minute. Reply before then to keep 88.2k tokens cached.')
})

test('system notifier commands', async () => {
  expect(systemNotifyCommand('macos', 'T', 'x')?.argv[0]).toBe('osascript')
  expect(systemNotifyCommand('linux', 'T', 'x')).toEqual({ argv: ['notify-send', 'T', 'x'], system: 'Linux' })
  expect(systemNotifyCommand('wsl', 'T', 'x')?.argv[0]).toBe('powershell.exe')
  expect(systemNotifyCommand('unknown', 'T', 'x')).toBeNull()
  // PowerShell takes the script as UTF-16LE in base64; quotes in the text are doubled, not read as code.
  expect(base64Utf16le('A')).toBe('QQA=')
  expect(base64Utf16le('ab')).toBe('YQBiAA==')
  expect(toastScript('T', "it's $5")).toContain("CreateTextNode('it''s $5')")
  // PowerShell ends a single-quoted string at a curly quote too: each is doubled.
  expect(toastScript('T', 'Claude\u2019s reply \u2018done\u2019')).toContain("CreateTextNode('Claude\u2019\u2019s reply \u2018\u2018done\u2019\u2019')")
  expect(toastScript('T', 'a\u201Ab\u201Bc')).toContain("CreateTextNode('a\u201A\u201Ab\u201B\u201Bc')")
})

// The weekly recap, on Monday 14 Dec 2026: last week ran 7–13 Dec, the week before 30 Nov – 6 Dec.
const MONDAY = new Date(2026, 11, 14, 10).getTime()
const weekDay = (offset: number) => dayKey(new Date(2026, 11, 14 + offset, 12).getTime())
const used = (tokens: number, costUsd: number, prompts = 1) => ({
  input: tokens / 10,
  cached: (tokens / 10) * 9,
  output: 0,
  costUsd,
  prompts,
})
const SHOP = '/Users/me/code/shop'
const GARDEN = '/Users/me/code/garden'

/** Two weeks of use: last week 3.5M tokens and $34 over 18 prompts, the week before 2M, $25 and 12. */
function seedWeeks(stored: Map<string, unknown>) {
  stored.set('history', {
    days: {
      [weekDay(-8)]: { [SHOP]: used(2_000_000, 25, 12) },
      [weekDay(-7)]: { [SHOP]: used(2_000_000, 20, 10), [GARDEN]: used(500_000, 4, 3) },
      [weekDay(-1)]: { [SHOP]: used(1_000_000, 10, 5) },
      // This week's, which the recap leaves out.
      [weekDay(0)]: { [GARDEN]: used(100_000, 1, 1) },
    },
  })
  stored.set('historyModels', {
    days: {
      [weekDay(-7)]: {
        // The same model with and without a date in its id.
        [SHOP]: { 'claude-opus-5-5': used(1_500_000, 18), 'claude-opus-5-5-20261101': used(500_000, 2) },
        [GARDEN]: { 'claude-haiku-5-5': used(500_000, 4) },
      },
      [weekDay(-1)]: { [SHOP]: { 'claude-haiku-5-5': used(1_000_000, 10) } },
    },
  })
}

/** Lets what a session start set going in the background finish. */
async function settle() {
  for (let i = 0; i < 200; i++) await Promise.resolve()
}

const recapToasts = (toasts: string[]) => toasts.filter(t => t.startsWith('Last week'))

test('the first session of a new week shows last week in one line, once', async ($, on) => {
  const { stored, toasts } = engine(on, () => 88_223, () => 3.2, MONDAY)
  seedWeeks(stored)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  await settle()
  expect(recapToasts(toasts)).toEqual([
    'Last week (7–13 Dec): 3.5M tokens, up 75% · ~$34.00, up 36% · busiest: shop · mostly Opus 5.5',
  ])
  expect(stored.get('recapWeek')).toBe('2026-12-14')

  // A later start in the same week (a reload, another session) says nothing.
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  await settle()
  expect(recapToasts(toasts)).toHaveLength(1)
})

test('the History tab has last week in full, ranked by what the bars show', async ($, on) => {
  const { stored } = engine(on, () => 88_223, () => 3.2, MONDAY)
  seedWeeks(stored)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  await settle()
  const ui = await $.ui.mount({
    plugin: 'usage-pane',
    surface: 'desktop',
    component: 'Pane',
    requestId: 'usage',
    props: paneProps(),
  } as never)
  await ui.press({ key: 'tab-history' })
  const recap = (await ui.find({ key: 'recap' }))?.text ?? ''
  for (const part of [
    'Last week7–13 Dec',
    '3.5M',
    'up 75% on 2M',
    '~$34.00',
    'up 36% on ~$25.00',
    'Prompts',
    'up 50% on 12',
    'Busiest',
    'shop',
    '86% of the tokens',
    'Top model',
    // 2M of the 3.5M split by model; Haiku had 1.5M.
    'Opus 5.5',
    '57% of the tokens',
  ]) {
    expect(recap).toContain(part)
  }
  // By cost: shop had $30 of $34, Opus $20 against Haiku's $14.
  await ui.press({ key: 'history-metric-cost' })
  const byCost = (await ui.find({ key: 'recap' }))?.text ?? ''
  expect(byCost).toContain('88% of the cost')
  expect(byCost).toContain('59% of the cost')
  await ui.unmount()
})

test("a recap another session showed isn't shown again, and the switch turns the line off", async ($, on) => {
  const { stored, toasts, interlopers } = engine(on, () => 88_223, () => 3.2, MONDAY)
  seedWeeks(stored)
  // Another session claims the week just as this one does.
  interlopers.push(() => stored.set('recapWeek', '2026-12-14'))
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  await settle()
  expect(recapToasts(toasts)).toEqual([])

  const ui = await $.ui.mount({
    plugin: 'usage-pane',
    surface: 'desktop',
    component: 'Pane',
    requestId: 'usage',
    props: paneProps(),
  } as never)
  await ui.press({ key: 'tab-settings' })
  await ui.press({ key: 'settings-section-display' })
  expect(switchOf(await ui.drawn(), 'show-recap')).toBe('on')
  await setSwitch(ui, 'show-recap', 'off')
  expect((stored.get('display') as { weeklyRecap: boolean }).weeklyRecap).toBe(false)
  expect((await ui.find({ key: 'display' }))?.text ?? '').toContain('The History tab still has last week in full.')
  await ui.unmount()

  // Switched off, a new week shows no line and claims nothing.
  stored.set('recapWeek', '2026-12-07')
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  await settle()
  expect(recapToasts(toasts)).toEqual([])
  expect(stored.get('recapWeek')).toBe('2026-12-07')
})

test('a week with nothing used shows no line, and the History tab says when the first recap comes', async ($, on) => {
  const { stored, toasts } = engine(on, () => 88_223, () => 3.2, MONDAY)
  stored.set('history', { days: { [weekDay(0)]: { [GARDEN]: used(100_000, 1, 1) } } })
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  await settle()
  expect(recapToasts(toasts)).toEqual([])
  expect(stored.get('recapWeek')).toBe('2026-12-14')
  const ui = await $.ui.mount({
    plugin: 'usage-pane',
    surface: 'desktop',
    component: 'Pane',
    requestId: 'usage',
    props: paneProps(),
  } as never)
  await ui.press({ key: 'tab-history' })
  expect((await ui.find({ key: 'recap' }))?.text ?? '').toBe('Last week7–13 DecYour first recap comes next Monday')
  await ui.unmount()
})

test('recap weeks, changes and wording', async () => {
  // Monday to Sunday by the local date.
  expect(weekKeys(MONDAY, 1)).toEqual([
    '2026-12-07',
    '2026-12-08',
    '2026-12-09',
    '2026-12-10',
    '2026-12-11',
    '2026-12-12',
    '2026-12-13',
  ])
  expect(weekKeys(new Date(2026, 11, 13, 23, 59).getTime(), 0)[0]).toBe('2026-12-07')
  expect(weekKeys(new Date(2026, 11, 14, 0, 1).getTime(), 0)[0]).toBe('2026-12-14')
  expect(weekLabel(weekKeys(MONDAY, 1))).toBe('7–13 Dec')
  expect(weekLabel(weekKeys(new Date(2027, 0, 1, 12).getTime(), 0))).toBe('28 Dec – 3 Jan')

  expect(changeText(150, 100)).toBe('up 50%')
  expect(changeText(92, 100)).toBe('down 8%')
  expect(changeText(100.2, 100)).toBe('about the same')
  expect(changeText(2_500, 100)).toBe('up 25×')
  expect(changeText(5, 0)).toBeNull()

  // A first week: nothing to compare with.
  const first = recapOf({ [weekDay(-3)]: { [SHOP]: used(1_000_000, 8, 4) } }, {}, MONDAY, 'tokens')
  expect(first === null ? '' : recapLine(first)).toBe(
    'Last week (7–13 Dec): 1M tokens · ~$8.00 · nothing the week before · busiest: shop',
  )
  // No cost recorded: ranked by tokens, and the line leaves cost out.
  const free = recapOf({ [weekDay(-3)]: { [SHOP]: used(1_000_000, 0, 4) } }, {}, MONDAY, 'cost')
  expect(free?.metric).toBe('tokens')
  expect(free === null ? '' : recapLine(free)).not.toContain('$')
  // Two projects with the same folder name are told apart.
  const twins = recapOf(
    { [weekDay(-3)]: { '/a/shop': used(3_000_000, 1), '/b/shop': used(1_000_000, 1) } },
    {},
    MONDAY,
    'tokens',
  )
  expect(twins?.project).toEqual({ name: 'a/shop', percent: 75 })
  expect(recapOf({ [weekDay(0)]: { [SHOP]: used(1_000_000, 1) } }, {}, MONDAY, 'tokens')).toBeNull()

  expect(hasUseBefore({ [weekDay(-20)]: { [SHOP]: used(10, 0) } }, MONDAY)).toBe(true)
  expect(hasUseBefore({ [weekDay(0)]: { [SHOP]: used(10, 0) } }, MONDAY)).toBe(false)
})

// The terminal's status line.
type StatusProps = { text: string | null; isManaged: boolean; isWorking: boolean; maxRows: number; columns: number }
const STATUS: StatusProps = { text: null, isManaged: false, isWorking: false, maxRows: 5, columns: 120 }

/** A measurement with the 5-hour limit resetting at `resetsAt`, and the weekly one. */
function statusReading(tokens: number, fiveHour: number, resetsAt: number, week = 31) {
  return {
    ...usage(tokens),
    rateLimits: [
      { kind: 'five_hour', percentUsed: fiveHour, resetsAt: new Date(resetsAt).toISOString() },
      { kind: 'seven_day', percentUsed: week },
    ],
    changed: ['context'],
  } as never
}

/** What the mod hands the engine to draw as the status line's text, each time it's drawn. */
function statusHanded(on: On): (string | null)[] {
  const handed: (string | null)[] = []
  on('ui.render', { component: 'StatusLine' } as never, ((_: unknown, e: { props: StatusProps }, next: (e: unknown) => unknown) => {
    handed.push(e.props.text)

    return next(e)
  }) as never)

  return handed
}

/** Draws the status line in a terminal. */
async function statusLine($: Engine, props: Partial<StatusProps> = {}) {
  const ui = await $.ui.mount({
    plugin: 'usage-pane',
    surface: 'terminal',
    component: 'StatusLine',
    props: { ...STATUS, ...props },
  } as never)
  const line = async () => (await ui.find({ key: 'usage-status' }))?.text

  return { ui, line }
}

/** Each figure's colour on the mod's own row, in order: a figure past no level is dim. */
async function statusColours(ui: { drawn: () => Promise<unknown> }): Promise<unknown[]> {
  const row = findNode(await ui.drawn(), node => node.props?.key === 'usage-status')
  const text = (row?.children ?? [])[0] as Drawn | undefined

  return (text?.children ?? [])
    .map(child => child as Drawn)
    .filter(child => (child.children ?? []).length === 2)
    .map(child => child.props?.color ?? 'dim')
}

test("the terminal's status line shows the context and the 5-hour limit, and keeps time", async ($, on) => {
  const { clock } = engine(on, () => 168_000)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  await $.session.measure(statusReading(168_000, 31, clock.now() + 130 * MINUTE))
  const { ui, line } = await statusLine($)
  // The weekly limit, at 31%, is below its amber level: left out.
  expect(await line()).toBe('Context 42% · 5h limit 31% · resets in 2h 10m')
  expect(await statusColours(ui)).toEqual(['dim', 'dim', 'dim'])
  await clock.advance(10 * MINUTE)
  expect(await line()).toBe('Context 42% · 5h limit 31% · resets in 2h 0m')
  await ui.unmount()

  // Narrower terminals get a shorter line, then none; no row to spare, none either.
  for (const [columns, expected] of [
    [40, 'ctx 42% · 5h 31% · 2h 0m'],
    [20, '42% · 5h 31%'],
    [10, undefined],
  ] as const) {
    const narrow = await statusLine($, { columns })
    expect(await narrow.line()).toBe(expected)
    await narrow.ui.unmount()
  }
  const full = await statusLine($, { maxRows: 0 })
  expect(await full.line()).toBeUndefined()
  await full.ui.unmount()
})

test('past your warning levels the figures turn amber and red, and the weekly limit joins', async ($, on) => {
  const { clock, stored } = engine(on, () => 240_000)
  stored.set('display', { contextWarn: { amber: 50, red: 70 }, limitWarn: { amber: 50, red: 75 } })
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  // Context at 60%, the 5-hour limit at 80%, the week at 60%.
  await $.session.measure(statusReading(240_000, 80, clock.now() + 60 * MINUTE, 60))
  const { ui, line } = await statusLine($)
  expect(await line()).toBe('Context 60% · 5h limit 80% · resets in 1h 0m · week 60%')
  expect(await statusColours(ui)).toEqual(['warning', 'error', 'dim', 'warning'])
  await ui.unmount()

  // An organization's status line is drawn above: the mod's row goes under it.
  const managed = await statusLine($, { isManaged: true })
  expect(await managed.line()).toBe('Context 60% · 5h limit 80% · resets in 1h 0m · week 60%')
  await managed.ui.unmount()
})

test("your own status line command's output keeps its rows, with the figures added", async ($, on) => {
  const { clock } = engine(on, () => 240_000)
  const handed = statusHanded(on)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  await $.session.measure(statusReading(240_000, 80, clock.now() + 130 * MINUTE))

  // At the end of its last row, in its own style; the 5-hour figure past 75% in yellow.
  let drawn = await statusLine($, { text: '~/code/shop main' })
  expect(handed.at(-1)).toBe('~/code/shop main · ctx 60% · 5h \u001b[33m80%\u001b[39m · 2h 10m')
  expect(await drawn.line()).toBeUndefined()
  await drawn.ui.unmount()

  // No room at the end of a long row: a row of its own under it, where one is spare.
  const long = `~/code/shop \u001b[1m${'x'.repeat(100)}\u001b[0m`
  drawn = await statusLine($, { text: `branch main\n${long}` })
  expect(handed.at(-1)).toBe(
    `branch main\n${long}\nContext 60% · 5h limit \u001b[33m80%\u001b[39m · resets in 2h 10m`,
  )
  await drawn.ui.unmount()

  // None spare: the output as it was.
  drawn = await statusLine($, { text: `branch main\n${long}`, maxRows: 2 })
  expect(handed.at(-1)).toBe(`branch main\n${long}`)
  await drawn.ui.unmount()
})

test('the status line entry can be switched off', async ($, on) => {
  const { stored } = engine(on, () => 168_000)
  const handed = statusHanded(on)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const pane = await $.ui.mount({
    plugin: 'usage-pane',
    surface: 'terminal',
    component: 'Pane',
    requestId: 'usage',
    props: paneProps(),
  } as never)
  await pane.press({ key: 'tab-settings' })
  await pane.press({ key: 'settings-section-display' })
  expect(switchOf(await pane.drawn(), 'show-status-line')).toBe('on')
  await setSwitch(pane, 'show-status-line', 'off')
  expect((stored.get('display') as { statusLine: boolean }).statusLine).toBe(false)
  await pane.unmount()

  const own = await statusLine($)
  expect(await own.line()).toBeUndefined()
  await own.ui.unmount()
  const command = await statusLine($, { text: '~/code/shop main' })
  expect(handed.at(-1)).toBe('~/code/shop main')
  await command.ui.unmount()
})

test('status line figures, widths and rows', async () => {
  const fill = { tokens: 168_000, window: 400_000, percent: 42, compactAt: 368_000, categories: [] }
  const base = { fill, limits: [], contextWarn: null, limitWarn: { amber: 75, red: 90 }, now: 0 }
  // No plan limits (an API key): the context alone. Before the first reply: nothing.
  expect(statusParts(base, 'long')).toEqual([{ label: 'Context ', figure: '42%', tone: undefined }])
  expect(statusParts({ ...base, fill: null }, 'long')).toEqual([])
  expect(statusParts({ ...base, fill: { ...fill, tokens: null, percent: null } }, 'long')).toEqual([])
  // Near auto-compact (92% here): amber 15 points before it, red 5.
  expect(statusParts({ ...base, fill: { ...fill, percent: 80 } }, 'short')[0]?.tone).toBe('warning')
  expect(statusParts({ ...base, fill: { ...fill, percent: 88 } }, 'short')[0]?.tone).toBe('error')
  // A reset already past says so, with no countdown and no old figure; one not given has no countdown.
  const past = [
    { kind: 'five_hour', percentUsed: 95, resetsAt: new Date(0).toISOString() },
    { kind: 'seven_day', percentUsed: 95, resetsAt: new Date(0).toISOString() },
  ]
  expect(statusParts({ ...base, limits: past, now: 1_000 }, 'long')).toEqual([
    { label: 'Context ', figure: '42%', tone: undefined },
    { label: '5h limit ', figure: 'reset', tone: undefined },
  ])
  const unknown = [{ kind: 'five_hour', percentUsed: 10, resetsAt: null }]
  expect(statusParts({ ...base, limits: unknown, now: 1_000 }, 'long').map(p => p.figure)).toEqual(['42%', '10%'])

  // Styles and links take no columns.
  expect(visibleWidth('\u001b[1;32mmain\u001b[0m')).toBe(4)
  expect(visibleWidth('\u001b]8;;https://example.com\u0007link\u001b]8;;\u0007')).toBe(4)
  // No room anywhere: the output as it was.
  expect(withCommandOutput('x'.repeat(30), base, 30, 1)).toBeNull()
  // Three rows where only two fit (fullscreen with a task list): left as it was, so none is cut.
  expect(withCommandOutput('main\n~/code/shop\nnode 22', base, 120, 2)).toBeNull()
  // Rows that fit: the figures go on the last one.
  expect(withCommandOutput('main\n~/code/shop', base, 120, 2)).toContain('~/code/shop · ')
})

// The CSV export.
const EXPORTS = '/Users/me/.claude/usage-reports'
const HEADER = 'date,project,project_path,model,input_tokens,cached_tokens,output_tokens,total_tokens,cost_usd_estimate'

/** A saved CSV's rows, its byte-order mark and header checked. */
function csvLines(text: string | undefined): string[] {
  expect(text?.startsWith('\uFEFF')).toBe(true)
  const lines = (text ?? '').slice(1).split('\r\n')
  expect(lines[0]).toBe(HEADER)
  expect(lines.at(-1)).toBe('')

  return lines.slice(1, -1)
}

test('the History tab exports every day, project and model as CSV, and links to it', async ($, on) => {
  const { stored, files, toasts } = engine(on, () => 88_223, () => 3.2, MONDAY)
  seedWeeks(stored)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  await settle()
  const ui = await $.ui.mount({
    plugin: 'usage-pane',
    surface: 'desktop',
    component: 'Pane',
    requestId: 'usage',
    props: paneProps(),
  } as never)
  await ui.press({ key: 'tab-history' })
  expect(propsOf(await ui.drawn(), 'open-export')).toBeUndefined()

  await ui.press({ key: 'export-csv' })
  const path = `${EXPORTS}/usage-history-2026-12-14.csv`
  expect(toasts.at(-1)).toBe('Usage history saved to ~/.claude/usage-reports/usage-history-2026-12-14.csv')
  // Days with no use have no rows. A day before usage by model is one "Not split" row; the two ids
  // of Opus 5.5 are one model; a day counted in full by model has no "Not split" row.
  const rows = csvLines(files.get(path))
  expect(rows).toEqual([
    '2026-12-06,shop,/Users/me/code/shop,Not split,200000,1800000,0,2000000,25.0000',
    '2026-12-07,garden,/Users/me/code/garden,Haiku 5.5,50000,450000,0,500000,4.0000',
    '2026-12-07,shop,/Users/me/code/shop,Opus 5.5,200000,1800000,0,2000000,20.0000',
    '2026-12-13,shop,/Users/me/code/shop,Haiku 5.5,100000,900000,0,1000000,10.0000',
    '2026-12-14,garden,/Users/me/code/garden,Not split,10000,90000,0,100000,1.0000',
  ])
  // The cost adds up to every day's total.
  expect(rows.reduce((sum, row) => sum + Number(row.split(',').at(-1)), 0)).toBe(60)
  expect(String(propsOf(await ui.drawn(), 'open-export')?.text)).toContain(`(file://${path})`)

  // Another export the same day is a new file.
  await ui.press({ key: 'export-csv' })
  expect(files.has(`${EXPORTS}/usage-history-2026-12-14-2.csv`)).toBe(true)
  await ui.unmount()
})

test("/usage-export saves this session's latest use and what other sessions wrote", async ($, on) => {
  const { stored, files } = engine(on, () => 88_223, () => 3.2, MONDAY)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  // A prompt still running: its usage so far isn't written yet.
  await $.turn.start({ text: 'add a cart', turnId: 't1' })
  await step($, 't1', 0)
  // Another session wrote its own usage meanwhile.
  stored.set('history', { days: { [weekDay(0)]: { [GARDEN]: used(100_000, 1, 1) } } })

  const answer = (await $.command.run({ command: 'usage-export', args: '' } as never)) as { text?: string }
  expect(answer.text).toBe('Usage history saved to ~/.claude/usage-reports/usage-history-2026-12-14.csv')
  const rows = csvLines(files.get(`${EXPORTS}/usage-history-2026-12-14.csv`))
  expect(rows).toContain('2026-12-14,garden,/Users/me/code/garden,Not split,10000,90000,0,100000,1.0000')
  expect(rows.some(row => row.startsWith('2026-12-14,shop,/Users/me/code/shop,'))).toBe(true)
})

test('with no usage history, the export saves nothing', async ($, on) => {
  const { files } = engine(on, () => 88_223, () => 3.2, MONDAY)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const answer = (await $.command.run({ command: 'usage-export', args: '' } as never)) as { text?: string }
  expect(answer.text).toBe('No usage history to export yet')
  expect([...files.keys()].some(path => path.endsWith('.csv'))).toBe(false)
  const ui = await $.ui.mount({
    plugin: 'usage-pane',
    surface: 'desktop',
    component: 'Pane',
    requestId: 'usage',
    props: paneProps(),
  } as never)
  await ui.press({ key: 'tab-history' })
  expect(await ui.find({ key: 'export' })).toBeUndefined()
  await ui.unmount()
})

test('CSV rows, fields and names', async () => {
  // Commas, quotes and leading spaces are quoted; a field that starts like a formula isn't one.
  expect(csvField('/Users/me/code/my shop')).toBe('/Users/me/code/my shop')
  expect(csvField('a,b')).toBe('"a,b"')
  expect(csvField('say "hi"')).toBe('"say ""hi"""')
  expect(csvField(' lead')).toBe('" lead"')
  expect(csvField('=SUM(A1)')).toBe("'=SUM(A1)")
  expect(csvField('-x,y')).toBe(`"'-x,y"`)

  // Part of a day counted by model: the rest is "Not split". Usage by model with no total (a
  // write that didn't land) still gets its rows.
  const rows = historyRows(
    {
      '2026-12-01': { '/w/a,b': used(1_000_000, 10, 2) },
    },
    {
      '2026-12-01': { '/w/a,b': { 'claude-sonnet-5-5': used(600_000, 7) } },
      '2026-12-02': { '/w/c': { 'claude-sonnet-5-5': used(10_000, 0.5) } },
    },
  )
  expect(csvText(rows)).toBe(
    [
      `\uFEFF${HEADER}`,
      '2026-12-01,"a,b","/w/a,b",Sonnet 5.5,60000,540000,0,600000,7.0000',
      '2026-12-01,"a,b","/w/a,b",Not split,40000,360000,0,400000,3.0000',
      '2026-12-02,c,/w/c,Sonnet 5.5,1000,9000,0,10000,0.5000',
      '',
    ].join('\r\n'),
  )
  expect(historyRows({}, {})).toEqual([])
  expect(exportFileName('2026-12-18', 1)).toBe('usage-history-2026-12-18.csv')
  expect(exportFileName('2026-12-18', 3)).toBe('usage-history-2026-12-18-3.csv')
})

// A heads-up before a big prompt. The window is 400k and auto-compact is at 92%.
type Edit = { text: string; cursor: number; start: number; end: number; inputText: string; key?: unknown }

/**
 * The prompt box as the terminal keeps it, each edit spliced in. (A long paste never comes as an
 * edit: the engine puts its placeholder in the box, raising `prompt.change`.) Answers Ask first's
 * question with `answer`, and records clipboard copies.
 */
function promptBox(on: On) {
  on('prompt.edit', ((_: unknown, e: Edit) => {
    const text = e.text.slice(0, e.start) + e.inputText + e.text.slice(e.end)

    return { text, cursor: e.start + e.inputText.length }
  }) as never)
  on('prompt.change', ((_: unknown, e: { text: string }) => ({ text: e.text })) as never)
  const asked: string[] = []
  const answer: { value: string | null } = { value: 'Send' }
  on('tool.call', { tool: 'AskUserQuestion' } as never, ((_: unknown, e: { questions: { question: string }[] }) => {
    const question = e.questions[0]?.question ?? ''
    asked.push(question)
    if (answer.value === null) return { deny: 'dismissed' }

    return { result: { questions: e.questions, answers: { [question]: answer.value } } }
  }) as never)
  const copies: string[] = []
  on('ui.copy', ((_: unknown, e: { text: string }) => {
    copies.push(e.text)

    return { value: { isCopied: true } }
  }) as never)

  return { asked, answer, copies }
}

/** The prompt box's events, which the test engine raises like any other. */
const box = ($: Engine) =>
  $.prompt as unknown as { edit: (e: unknown) => Promise<unknown>; change: (e: unknown) => Promise<unknown> }

/** Types `inputText` at the end of the draft, as one burst of keys; resolves to the box after it. */
async function typeIn($: Engine, draft: string, inputText: string): Promise<string> {
  const result = (await box($).edit({
    origin: { kind: 'composer' },
    text: draft,
    cursor: draft.length,
    start: draft.length,
    end: draft.length,
    inputText,
  } as never)) as { text: string }
  await settle()

  return result.text
}

async function aboveRow($: Engine) {
  const ui = await $.ui.mount({
    plugin: 'usage-pane',
    surface: 'terminal',
    component: 'AbovePrompt',
    props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 5, bodyColumns: 120, scroll: {}, view: {} },
  } as never)
  const row = findNode(await ui.drawn(), node => node.props?.key === 'big-prompt')
  const text = (await ui.find({ key: 'big-prompt' }))?.text
  const tone = ((row?.children ?? [])[0] as Drawn | undefined)?.props?.color
  await ui.unmount()

  return { text, tone }
}

/** A prompt of `chars` characters, in lines. */
const lines = (chars: number) => `${'y'.repeat(99)}\n`.repeat(Math.floor(chars / 100)) + 'y'.repeat(chars % 100)

test('in the terminal, a row above the prompt box warns once a draft is big', async ($, on) => {
  const { surfaces } = engine(on, () => 290_000)
  surfaces.list = ['terminal']
  promptBox(on)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })

  let draft = await typeIn($, '', 'summarise this: ')
  expect((await aboveRow($)).text).toBeUndefined()

  // 157,500 more characters: ~45k tokens on a context at 73%.
  draft = await typeIn($, draft, lines(157_500))
  let row = await aboveRow($)
  expect(row.text).toBe('⚠This prompt adds ~45k tokens, 11% of the context: 73% → 84%. Auto-compact is close (92%).')
  expect(row.tone).toBe('warning')

  // More takes it past auto-compact: red.
  draft = await typeIn($, draft, lines(140_000))
  row = await aboveRow($)
  expect(row.text).toBe('⚠This prompt adds ~85k tokens, 21% of the context: 73% → 94%. That passes auto-compact (92%).')
  expect(row.tone).toBe('error')

  // Sent or cleared, the row goes.
  await box($).change({ text: '', cursor: 0, origin: { kind: 'clear' } })
  await settle()
  expect((await aboveRow($)).text).toBeUndefined()
})

test("in the terminal, a long paste is measured as it's sent, unless the row already showed it", async ($, on) => {
  const { surfaces, toasts } = engine(on, () => 290_000)
  surfaces.list = ['terminal']
  promptBox(on)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const send = (text: string) => $.prompt.submit({ text, wait: false, origin: { kind: 'composer' } } as never)
  const added = () => toasts.filter(t => t.includes('prompt added'))

  // The engine puts a long paste in the box as a placeholder; mods never see what it holds.
  const typed = await typeIn($, '', 'summarise this: ')
  await box($).change({ text: `${typed}[Pasted text #1 +1576 lines]`, cursor: 44, origin: { kind: 'engine' } })
  await settle()
  expect((await aboveRow($)).text).toBeUndefined()
  // Sent, the paste is in the text.
  await send(`${typed}${lines(157_500)}`)
  expect(added()).toEqual(['⚠ That prompt added ~45k tokens, 11% of the context (about 84% now). Auto-compact is close (92%).'])

  // A prompt the row warned about isn't warned about again.
  const big = await typeIn($, '', lines(157_500))
  expect((await aboveRow($)).text).toContain('This prompt adds ~45k tokens')
  await send(big)
  expect(added()).toHaveLength(1)
})

test("files named after an @ count at their size on disk; images don't", async ($, on) => {
  const { surfaces, stored } = engine(on, () => 88_223)
  surfaces.list = ['terminal']
  stored.set('alerts', { bigPromptShare: 5 })
  promptBox(on)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  // 60k characters typed: ~17.2k tokens, 4% of the context, under 5%.
  const typed = await typeIn($, '', 'x'.repeat(60_000))
  expect((await aboveRow($)).text).toBeUndefined()
  // A 12.4k-character file takes it over; the screenshot isn't counted.
  await typeIn($, typed, ' @src/cart.ts @shot.png')
  expect((await aboveRow($)).text).toBe('⚠This prompt adds ~20.7k tokens, 5% of the context: 22% → 27%.')
})

test('in the desktop app, the heads-up comes as a big prompt is sent', async ($, on) => {
  const { toasts } = engine(on, () => 290_000)
  promptBox(on)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const send = (text: string, kind = 'sdk') =>
    $.prompt.submit({ text, wait: false, origin: { kind } } as never) as Promise<{ text?: string; drop?: string }>

  expect((await send('fix the cart')).text).toBe('fix the cart')
  expect(toasts.filter(t => t.includes('prompt added'))).toEqual([])
  // A task's notice isn't the person's prompt.
  await send('x'.repeat(157_500), 'task-notification')
  expect(toasts.filter(t => t.includes('prompt added'))).toEqual([])

  const big = 'z'.repeat(157_500)
  expect((await send(big)).text).toBe(big)
  expect(toasts).toContain('⚠ That prompt added ~45k tokens, 11% of the context (about 84% now). Auto-compact is close (92%).')
})

test("Ask first: Send lets a big prompt through; Don't send keeps it out and copies it", async ($, on) => {
  const { stored, toasts } = engine(on, () => 290_000)
  stored.set('alerts', { bigPrompt: 'ask' })
  const { asked, answer, copies } = promptBox(on)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const send = (text: string) =>
    $.prompt.submit({ text, wait: false, origin: { kind: 'sdk' } } as never) as Promise<{ text?: string; drop?: string }>
  const big = 'z'.repeat(157_500)

  expect((await send(big)).text).toBe(big)
  expect(asked).toEqual([
    'This prompt adds ~45k tokens, 11% of the context: 73% → 84%. Auto-compact is close (92%). Send it?',
  ])
  // Asked, so no heads-up after.
  expect(toasts.filter(t => t.includes('prompt added'))).toEqual([])

  answer.value = "Don't send"
  expect(await send(big)).toEqual({ drop: 'Not sent. The prompt is on your clipboard.' })
  expect(copies).toEqual([big])
  // A dismissed question counts as Don't send.
  answer.value = null
  expect((await send(big)).drop).toBe('Not sent. The prompt is on your clipboard.')
  // A small prompt isn't asked about.
  expect((await send('fix the cart')).text).toBe('fix the cart')
  expect(asked).toHaveLength(3)

  // The question is the mod's own call, not one in the conversation: Whole session leaves it out.
  const ui = await sessionView($)
  const whole = (await ui.find({ key: 'session-tools' }))?.text ?? ''
  expect(whole).toContain('5 calls · since')
  expect(whole).not.toContain('AskUserQuestion')
  await ui.unmount()
})

test('big prompt settings are saved, and Off turns the row, the heads-up and the question off', async ($, on) => {
  const { stored, toasts, surfaces } = engine(on, () => 290_000)
  promptBox(on)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const pane = await $.ui.mount({
    plugin: 'usage-pane',
    surface: 'desktop',
    component: 'Pane',
    requestId: 'usage',
    props: paneProps(),
  } as never)
  await pane.press({ key: 'tab-settings' })
  expect(propsOf(await pane.drawn(), 'alert-big-prompt')?.value).toBe('warn')
  expect(propsOf(await pane.drawn(), 'alert-big-share')?.value).toBe('10')
  await pane.select({ key: 'alert-big-share', value: '20' } as never)
  await pane.select({ key: 'alert-big-prompt', value: 'off' } as never)
  expect(await pane.find({ key: 'alert-big-share' })).toBeUndefined()
  const saved = stored.get('alerts') as { bigPrompt: string; bigPromptShare: number }
  expect([saved.bigPrompt, saved.bigPromptShare]).toEqual(['off', 20])
  await pane.unmount()

  await $.prompt.submit({ text: 'z'.repeat(400_000), wait: false, origin: { kind: 'sdk' } } as never)
  expect(toasts.filter(t => t.includes('prompt added'))).toEqual([])
  surfaces.list = ['terminal']
  await typeIn($, '', lines(400_000))
  expect((await aboveRow($)).text).toBeUndefined()
})

test('big prompt estimates, pastes, mentions and wording', async () => {
  expect(tokensOfChars(7)).toBe(2)
  expect(tokensOfChars(8)).toBe(3)

  // A long paste's placeholder counts for nothing until the prompt is sent.
  expect(draftChars('see [Pasted text #1] and [Pasted text #2 +11 lines]')).toBe('see  and '.length)

  expect(mentionsIn('read @src/a.ts, @"my notes.md" and @lib/b.ts#L10-20 but not @shot.png or me@x.com')).toEqual([
    'src/a.ts',
    'my notes.md',
    'lib/b.ts',
  ])

  const fill = { tokens: 100_000, window: 400_000, percent: 25, compactAt: 368_000, categories: [] }
  expect(bigPromptOf(30_000, fill, 10)).toBeNull()
  // Before the first reply there's no "before".
  const first = bigPromptOf(60_000, { ...fill, tokens: null, percent: null }, 10)
  expect(first === null ? '' : draftWarning(first)).toBe('This prompt adds ~60k tokens, 15% of the context.')
  // Auto-compact off: no word on it until the window itself is full.
  const off = bigPromptOf(60_000, { ...fill, compactAt: null }, 10)
  expect(off === null ? '' : draftWarning(off)).toBe('This prompt adds ~60k tokens, 15% of the context: 25% → 40%.')
  const over = bigPromptOf(320_000, { ...fill, compactAt: null }, 10)
  expect(over?.tone).toBe('error')
  expect(over === null ? '' : draftWarning(over)).toBe(
    "This prompt adds ~320k tokens, 80% of the context: 25% → 105%. That's more than the context window holds.",
  )
})

// Tool use over the whole session. The conversation the engine helper starts with holds five calls.
const NOTES = '/Users/me/code/shop/docs/notes.md'
const OTHER = '/Users/me/code/shop/src/app.ts'

/** Reads answered with 40,000 characters of the notes, 400 of anything else; a web search with 1,200. */
function readsAnswered(on: On) {
  on('tool.call', { tool: 'Read' }, ((_: unknown, e: { file_path: string }) => ({
    result: { type: 'text' },
    text: 'q'.repeat(e.file_path === NOTES ? 40_000 : 400),
  })) as never)
  on('tool.call', { tool: 'WebSearch' }, (() => ({ result: {}, text: 'g'.repeat(1_200) })) as never)
}

async function sessionView($: Engine) {
  const ui = await $.ui.mount({
    plugin: 'usage-pane',
    surface: 'desktop',
    component: 'Pane',
    requestId: 'usage',
    props: paneProps(),
  } as never)
  await ui.press({ key: 'tab-context' })
  await ui.press({ key: 'context-view-session' })

  return ui
}

/** The whole-session entries as drawn: each one's text, and whether it's dimmed as cleared. */
async function sessionItems(ui: { drawn: () => Promise<unknown>; find: (q: { key: string }) => Promise<{ text: string } | undefined> }) {
  const tree = await ui.drawn()
  const items: { text: string; isCleared: boolean }[] = []
  for (let i = 0; i < 8; i++) {
    const node = findNode(tree, n => n.props?.key === `session-item-${i}`)
    if (node === undefined) break
    const figure = (node.children ?? [])[0] as Drawn | undefined
    const text = ((await ui.find({ key: `session-item-${i}` }))?.text ?? '').trim()
    items.push({ text, isCleared: figure?.props?.dimColor === true })
  }

  return items
}

test("the Whole session view counts each call as it finishes, and a subagent's apart", async ($, on) => {
  const { files } = engine(on, () => 88_223)
  readsAnswered(on)
  const kept: unknown[] = []
  on('state.set', { plugin: 'usage-pane', key: 'sessionTools' } as never, ((_: unknown, e: { lasts?: string }, next: (e: unknown) => unknown) => {
    kept.push(e.lasts)

    return next(e)
  }) as never)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const ui = await sessionView($)

  // Counting began with the five calls already in the conversation.
  let text = (await ui.find({ key: 'session-tools' }))?.text ?? ''
  expect(text).toContain('5 calls · since')
  expect(text).toContain('Counting began at')
  expect(text).toContain('Nothing has been compacted yet')

  await $.tool.call({ tool: 'Read', file_path: NOTES, tool_use_id: 'toolu_n1' } as never)
  await $.tool.call({ tool: 'Read', file_path: NOTES, tool_use_id: 'toolu_n2' } as never)
  await $.tool.call({ tool: 'WebSearch', query: 'TODO', agentId: 'agent-1', tool_use_id: 'toolu_g1' } as never)
  text = (await ui.find({ key: 'session-tools' }))?.text ?? ''
  expect(text).toContain('7 calls')
  expect(text).toContain("Subagents' own tools read another 304 in 1 call, outside this conversation.")
  const items = await sessionItems(ui)
  expect(items[0]).toEqual({ text: '20kRead docs/notes.md ×2', isCleared: false })
  expect(items.map(i => i.text)).toContain('11kRead src/checkout/cart.ts ×2')
  // Kept with the conversation, so a resume or a fork brings it back.
  expect(kept.length).toBeGreaterThan(0)
  expect(kept.every(l => l === 'transcript')).toBe(true)
  await ui.unmount()

  await $.command.run({ command: 'usage-report', args: '' } as never)
  const report = [...files.values()].find(t => t.includes('## Tool use over the whole session')) ?? ''
  expect(report).toContain('Counting began at')
  expect(report).toContain("Subagents' own tools read another 304 in 1 call.")
  expect(report).toContain('| Read | ')
})

test('a compaction marks what it cleared; what it kept and what came after stay in the context', async ($, on) => {
  engine(on, () => 88_223)
  readsAnswered(on)
  const keptRows: unknown[] = []
  on('session.compact', (() => ({
    messages: [{ role: 'user', text: 'Summary of the conversation so far', toolUses: [] }, ...keptRows],
  })) as never)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const ui = await sessionView($)
  const compactNow = (extra: Record<string, unknown> = {}) =>
    $.session.compact({ trigger: 'manual', messages: [{ role: 'user', text: 'fix the cart', toolUses: [] }], ...extra } as never)

  await $.tool.call({ tool: 'Read', file_path: NOTES, tool_use_id: 'toolu_n1' } as never)
  await compactNow()
  await $.tool.call({ tool: 'Read', file_path: OTHER, tool_use_id: 'toolu_o1' } as never)
  let items = await sessionItems(ui)
  expect(items.find(i => i.text.includes('docs/notes.md'))?.isCleared).toBe(true)
  expect(items.find(i => i.text.includes('src/app.ts'))?.isCleared).toBe(false)
  let text = (await ui.find({ key: 'session-tools' }))?.text ?? ''
  expect(text).toContain('A compaction cleared 25.2k of this. Dimmed entries are no longer in the context.')

  // A compaction that keeps the app read leaves it in the context.
  keptRows.push({
    role: 'assistant',
    text: '',
    toolUses: [{ tool_use_id: 'toolu_o1', tool: 'Read', input: { file_path: OTHER }, text: 'q'.repeat(400), result: { type: 'text' } }],
  })
  await compactNow()
  // A precompute installs nothing, and a subagent's compaction is its own context.
  await compactNow({ trigger: 'precompute' })
  await compactNow({ agentId: 'agent-1' })
  items = await sessionItems(ui)
  expect(items.find(i => i.text.includes('src/app.ts'))?.isCleared).toBe(false)
  expect(items.find(i => i.text.includes('docs/notes.md'))?.isCleared).toBe(true)
  text = (await ui.find({ key: 'session-tools' }))?.text ?? ''
  expect(text).toContain('2 compactions cleared 25.2k of this.')
  await ui.unmount()
})

test('a new session starts counting from nothing, and the report lists the whole session', async ($, on) => {
  const { talk, files } = engine(on, () => 88_223)
  talk.messages = []
  readsAnswered(on)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const ui = await sessionView($)
  expect((await ui.find({ key: 'session-tools' }))?.text).toContain('No tool calls yet this session')

  await $.tool.call({ tool: 'Read', file_path: NOTES, tool_use_id: 'toolu_n1' } as never)
  const text = (await ui.find({ key: 'session-tools' }))?.text ?? ''
  expect(text).toContain('1 call · since')
  expect(text).not.toContain('Counting began at')
  // Back to Now: the Context tab as it was.
  await ui.press({ key: 'context-view-now' })
  expect(await ui.find({ key: 'session-tools' })).toBeUndefined()
  expect(await ui.find({ key: 'contents' })).toBeDefined()
  await ui.unmount()

  await $.command.run({ command: 'usage-report', args: '' } as never)
  const report = [...files.values()].find(t => t.includes('# ')) ?? ''
  expect(report).toContain('## Tool use over the whole session')
  expect(report).toMatch(/Since \d\d:\d\d: 10k in 1 call\./)
  expect(report).toContain('- 10k · Read docs/notes.md')
})

test('the session tally: sizes, the cap on targets, and compactions', async () => {
  expect(callTokens({ file_path: 'a' }, 'x'.repeat(400), { type: 'text' })).toBe(104)
  // An image or a PDF at the set figure.
  expect(callTokens({}, undefined, { type: 'image' })).toBe(1_601)

  let t = emptyTally(0)
  for (let i = 0; i < TARGETS_KEPT + 50; i++) t = withCall(t, { tool: 'Bash', label: `echo ${i}`, tokens: i + 1 })
  expect(t.targets).toHaveLength(TARGETS_KEPT)
  // The lightest went; every call still counts in the tool's total.
  expect(t.targets.some(x => x.label === 'echo 0')).toBe(false)
  expect(t.tools).toEqual([{ tool: 'Bash', tokens: ((TARGETS_KEPT + 50) * (TARGETS_KEPT + 51)) / 2, count: TARGETS_KEPT + 50, cleared: 0 }])
  expect(t.calls).toBe(TARGETS_KEPT + 50)
  // Long labels stay well inside what a kept value may hold.
  let big = emptyTally(0)
  for (let i = 0; i < 400; i++) big = withCall(big, { tool: 'Bash', label: `${'x'.repeat(300)}${i}`, tokens: i + 1 })
  expect(JSON.stringify(big).length).toBeLessThan(100_000)

  let c = withCall(withCall(emptyTally(0), { tool: 'Read', label: 'a.ts', tokens: 500 }), { tool: 'Read', label: 'b.ts', tokens: 300 })
  c = compacted(c, [{ tool: 'Read', label: 'b.ts', tokens: 300 }])
  expect(c.cleared).toBe(500)
  expect(c.compactions).toBe(1)
  expect(c.targets.map(x => [x.label, x.cleared])).toEqual([
    ['a.ts', 500],
    ['b.ts', 0],
  ])
  expect(withAgentCall(c, 40).agents).toEqual({ calls: 1, tokens: 40 })
})

// The weekly forecast: a week that opened 1 day 20 hours ago and resets in 5 days 4 hours.
test("a weekly limit's pace is the week so far, or a full day watched, never a busy hour", async () => {
  const HOUR = 3_600_000
  const now = Date.parse('2026-12-21T06:56:00Z')
  const week = (kind: string, percent: number, resetsAt = '2026-12-26T11:00:00.000Z') => ({
    kind,
    percentUsed: percent,
    resetsAt,
  })
  const watched = (kind: string, readings: [number, number][], resetsAt?: string) => {
    let track: ReturnType<typeof trackReading> | undefined
    for (const [hoursAgo, percent] of readings) track = trackReading(track, week(kind, percent, resetsAt), now - hoursAgo * HOUR)

    return forecastOf(week(kind, readings.at(-1)?.[1] ?? 0, resetsAt), track, now)
  }

  // 7% in 44 hours: about 27% by the reset, however busy the last hour was.
  expect(watched('seven_day', [[0, 7]])).toEqual({ fullIn: null, resetsIn: (124 * 60 + 4) * 60_000, atReset: 27 })
  expect(watched('seven_day', [[1 / 3, 5], [0, 7]])?.atReset).toBe(27)
  expect(watched('seven_day', [[6, 3], [2, 6], [0, 7]])?.atReset).toBe(27)
  // A per-model weekly limit is a weekly limit too.
  expect(watched('seven_day_opus', [[1 / 3, 5], [0, 7]])?.atReset).toBe(27)

  // A full day watched: still 2% when read 23 hours ago, then 10 points in the last day, so
  // about 52 more by the reset.
  expect(watched('seven_day', [[30, 2], [23, 2], [20, 5], [0, 12]])?.atReset).toBe(64)
  // Last read at 2% 30 hours ago: the rise could have begun any time since, so 10 points in 30 hours.
  expect(watched('seven_day', [[30, 2], [20, 5], [0, 12]])?.atReset).toBe(53)

  // Less than a day into the week, there's too little to go on.
  expect(watched('seven_day', [[1, 4], [0, 6]], new Date(now + 6.6 * 24 * HOUR).toISOString())).toBeNull()

  // The 5-hour limit still takes a quick rise as its pace.
  const fiveHour = { kind: 'five_hour', percentUsed: 30, resetsAt: new Date(now + 2 * HOUR).toISOString() }
  let track = trackReading(undefined, { ...fiveHour, percentUsed: 20 }, now - 10 * 60_000)
  track = trackReading(track, fiveHour, now)
  expect(forecastOf(fiveHour, track, now)?.fullIn).toBe(70 * 60_000)
})

// A session reads the limits only with its own replies, so it can miss a rise another session made.
test('after a gap in readings, the pace runs from the last reading, not from an hour or a day ago', () => {
  const HOUR = 3_600_000
  const MIN = 60_000
  const now = Date.parse('2026-12-21T15:00:00Z')
  const fiveHour = (percent: number) => ({ kind: 'five_hour', percentUsed: percent, resetsAt: '2026-12-21T16:30:00.000Z' })
  const track = (readings: [number, number][], limit: (p: number) => { kind: string; percentUsed: number; resetsAt: string }) => {
    let t: ReturnType<typeof trackReading> | undefined
    for (const [msAgo, percent] of readings) t = trackReading(t, limit(percent), now - msAgo)

    return t
  }

  // Last read at 40% two hours ago, now 75%: 35 points in 2 hours, so 25 left lasts about 86 minutes.
  const idle = forecastOf(fiveHour(75), track([[2 * HOUR, 40], [0, 75]], fiveHour), now)
  expect(Math.round((idle?.fullIn ?? 0) / MIN)).toBe(86)
  // Read again at 40% five minutes ago: the 35 points did come within the last hour.
  const confirmed = forecastOf(fiveHour(75), track([[2 * HOUR, 40], [5 * MIN, 40], [0, 75]], fiveHour), now)
  expect(Math.round((confirmed?.fullIn ?? 0) / MIN)).toBe(43)
  // The figure read again is kept as when it was last seen, not as a new reading.
  expect(track([[2 * HOUR, 40], [5 * MIN, 40]], fiveHour)?.samples).toEqual([
    { at: now - 2 * HOUR, percent: 40, seen: now - 5 * MIN },
  ])
  // A reading kept before v1.7.2 has no seen time: it counts as seen when it moved there.
  const old = { resetsAt: Date.parse('2026-12-21T16:30:00Z'), samples: [{ at: now - 2 * HOUR, percent: 40 }], forecastAlerted: false }
  expect(Math.round((forecastOf(fiveHour(75), trackReading(old, fiveHour(75), now), now)?.fullIn ?? 0) / MIN)).toBe(86)

  // Weekly: 10% on Monday, 50% on Wednesday is 20 points a day, so it runs out in 2½ days, not 1¼.
  const weekly = (percent: number) => ({ kind: 'seven_day', percentUsed: percent, resetsAt: '2026-12-26T00:00:00.000Z' })
  const week = forecastOf(weekly(50), track([[48 * HOUR, 10], [0, 50]], weekly), now)
  expect(week?.fullIn).toBe(60 * HOUR)
})

test('once a limit has reset, the old figure has no forecast and says it reset', async ($, on) => {
  const { clock } = engine(on, () => 88_223)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const resetsAt = clock.now() + 40 * MINUTE
  await $.session.measure(limitReading(60, resetsAt))
  await clock.advance(20 * MINUTE)
  await $.session.measure(limitReading(85, resetsAt))
  const mount = (placement: 'dock' | 'widget' = 'dock') =>
    $.ui.mount({ plugin: 'usage-pane', surface: 'desktop', component: 'Pane', requestId: 'usage', props: paneProps(placement) } as never)
  let ui = await mount()
  expect((await ui.find({ key: 'limits' }))?.text).toContain('runs out in about')
  await ui.unmount()

  // No reply since the window reset at the 40-minute mark.
  await clock.advance(30 * MINUTE)
  ui = await mount()
  const text = (await ui.find({ key: 'limits' }))?.text ?? ''
  expect(text).not.toContain('runs out')
  expect(text).toContain('reset at ')
  expect(text).toContain('updates with your next reply')
  await ui.unmount()
  ui = await mount('widget')
  const glance = JSON.stringify(await ui.drawn())
  expect(glance).toContain('5-hour reset')
  expect(glance).not.toContain('runs out')
  await ui.unmount()
  const track = { resetsAt, samples: [{ at: resetsAt - 60 * MINUTE, percent: 70 }], forecastAlerted: false }
  expect(forecastOf({ kind: 'five_hour', percentUsed: 85, resetsAt: new Date(resetsAt).toISOString() }, track, resetsAt)).toBeNull()
})

test('a failed CronCreate, ScheduleWakeup or TaskStop changes nothing, and the pane still draws', async ($, on) => {
  const { failing } = engine(on, () => 88_223)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const call = (tool: string, input: object) => $.tool.call({ tool, ...input, tool_use_id: `toolu_${tool}` } as never)
  await call('Bash', { command: 'npm run dev', description: 'Dev server', run_in_background: true })
  failing.add('CronCreate')
  failing.add('ScheduleWakeup')
  failing.add('TaskStop')
  await call('CronCreate', { cron: 'not a cron', prompt: 'Never valid', recurring: false })
  await call('ScheduleWakeup', { delaySeconds: 240, reason: 'Never scheduled' })
  await call('TaskStop', { task_id: 'b2' })

  const ui = await $.ui.mount({ plugin: 'usage-pane', surface: 'desktop', component: 'Pane', requestId: 'usage', props: paneProps() } as never)
  const drawn = JSON.stringify(await ui.drawn())
  expect(drawn).toContain('Context')
  const section = (await ui.find({ key: 'background' }))?.text ?? ''
  expect(section).toContain('1 running')
  expect(section).toContain('Dev server')
  expect(section).not.toContain('Never')
  expect(section).not.toContain('undefined')
  await ui.unmount()
})

test('a teammate dropped before it was seen to finish ends, and an idle one is not running', async ($, on) => {
  const { agents, clock } = engine(on, () => 88_223)
  const teammate = (id: string, status: string) =>
    ({ ...EXPLORER, id, description: `teammate ${id}`, status, taskStatus: status }) as unknown as AgentInfo
  agents.push(teammate('t1', 'running'), teammate('t2', 'idle'))
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  await clock.advance(6_000)
  const background = async () => {
    const ui = await $.ui.mount({ plugin: 'usage-pane', surface: 'desktop', component: 'Pane', requestId: 'usage', props: paneProps() } as never)
    const text = (await ui.find({ key: 'background' }))?.text ?? ''
    await ui.unmount()

    return text
  }
  // The idle teammate waits for a message: only the working one counts.
  expect(await background()).toContain('1 running')

  // The engine drops the working one as it ends, between two checks.
  agents.splice(0, 1)
  await clock.advance(6_000)
  const text = await background()
  expect(text).not.toContain('running')
  expect(text).toContain('teammate t1')
  expect(text).toContain('✓')
})

test('the model in the session card and in the report follows /model', async ($, on) => {
  const { model, files } = engine(on, () => 88_223)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const contextText = async () => {
    const ui = await $.ui.mount({ plugin: 'usage-pane', surface: 'desktop', component: 'Pane', requestId: 'usage', props: paneProps() } as never)
    const text = (await ui.find({ key: 'session' }))?.text ?? ''
    await ui.unmount()

    return text
  }
  expect(await contextText()).toContain('Opus 5.5')

  model.value = 'claude-sonnet-5-5'
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await step($, 't1', 0)
  await $.turn.complete({ answer: 'done', durationMs: 1000, isAborted: false, turnId: 't1', reason: 'answer', usage: STEP_USAGE })
  expect(await contextText()).toContain('Sonnet 5.5')
  await $.command.run({ command: 'usage-report', args: '' } as never)
  const report = [...files.values()].find(text => text.startsWith('# Usage report')) ?? ''
  expect(report).toContain('Sonnet 5.5')
})

test("saving a setting keeps what another session saved, and each prompt takes up the other session's settings", async ($, on) => {
  const { stored, toasts } = engine(on, () => 88_223)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  // Another session sets a daily budget and turns the alert sound off after this one started.
  stored.set('budgets', { measure: 'cost', all: { cost: { daily: 10, weekly: null } }, projects: {} })
  stored.set('alerts', { ...(stored.get('alerts') as object | undefined), sound: false, context: 50 })
  const ui = await $.ui.mount({ plugin: 'usage-pane', surface: 'desktop', component: 'Pane', requestId: 'usage', props: paneProps() } as never)
  await ui.press({ key: 'tab-settings' })
  await ui.press({ key: 'settings-section-budgets' })
  // Opening Settings shows them.
  expect(propsOf(await ui.drawn(), 'budget-all-daily')?.value).toBe('10')
  await ui.select({ key: 'budget-all-weekly', value: '50' } as never)
  await ui.press({ key: 'settings-section-alerts' })
  await setSwitch(ui, 'alert-notify', 'on')
  await ui.unmount()
  const budgets = stored.get('budgets') as { all: { cost: { daily: number | null; weekly: number | null } } }
  expect(budgets.all.cost).toEqual({ daily: 10, weekly: 50 })
  const alerts = stored.get('alerts') as { sound: boolean; notify: boolean; context: number }
  expect([alerts.sound, alerts.notify, alerts.context]).toEqual([false, true, 50])

  // Another session lowers the context alert to 20%: this session's next prompt alerts at it.
  stored.set('alerts', { ...alerts, context: 20 })
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await step($, 't1', 0)
  await $.turn.complete({ answer: 'done', durationMs: 1000, isAborted: false, turnId: 't1', reason: 'answer', usage: STEP_USAGE })
  expect(toasts.some(t => t.includes('Context 22% full'))).toBe(true)
})

test("the session's prompts, tokens and cost by model stay with the conversation", async ($, on) => {
  engine(on, () => 88_223)
  const kept: Record<string, unknown[]> = {}
  for (const key of ['totals', 'last', 'mainModels']) {
    on('state.set', { plugin: 'usage-pane', key } as never, ((_: unknown, e: { lasts?: string }, next: (e: unknown) => unknown) => {
      ;(kept[key] ??= []).push(e.lasts)

      return next(e)
    }) as never)
  }
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await step($, 't1', 0)
  await $.turn.complete({ answer: 'done', durationMs: 1000, isAborted: false, turnId: 't1', reason: 'answer', usage: STEP_USAGE })
  for (const key of ['totals', 'last', 'mainModels']) {
    expect(kept[key]?.length).toBeGreaterThan(0)
    expect(kept[key]?.every(l => l === 'transcript')).toBe(true)
  }
})

test('a report from a resumed session says its earlier prompts are not listed', () => {
  const input = {
    now: Date.parse('2026-12-21T15:00:00Z'),
    project: '/Users/me/code/shop',
    model: 'claude-opus-5-5',
    sessionStartedAt: null,
    costUsd: 4.2,
    byModel: modelBreakdown({ costUsd: 4.2, main: NO_MAIN_MODELS, current: null, agents: [], isPriceGuessed: false }),
    budgets: [],
    // A resume brings the totals back; each prompt's row isn't kept.
    totals: { prompts: 12, input: 40_000, cached: 3_000_000, output: 20_000 },
    rows: [],
    rowsKept: 300,
    current: null,
    fill: null,
    limits: [],
    limitTracks: {},
    agents: [],
    background: { tasks: [], wakeups: [] },
    contents: null,
    alerts: [],
  }
  const text = reportText(input as never)
  expect(text).toContain("The session's 12 prompts came before it was resumed, so none is listed.")
  expect(text).not.toContain('No prompts yet')
  expect(reportText({ ...input, totals: { prompts: 0, input: 0, cached: 0, output: 0 } } as never)).toContain('No prompts yet in this session.')
})

test("the history counts each dollar of the session's cost once: late readings, /clear and a resume", async ($, on) => {
  let cost = 5.2
  const { stored, clock } = engine(on, () => 88_223, () => cost)
  on('session.end', () => ({ sessionId: 'abc123' }) as never)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const today = () => {
    const h = stored.get('history') as StoredHistory | undefined
    const spent = Object.values(h?.days[localDay(0)] ?? {}).reduce((n, d) => n + d.costUsd, 0)

    return Math.round(spent * 100) / 100
  }
  const prompt = async (id: string, to: number) => {
    await $.turn.start({ text: 'hi', turnId: id })
    await step($, id, 0)
    cost = to
    await $.turn.complete({ answer: 'done', durationMs: 1000, isAborted: false, turnId: id, reason: 'answer', usage: STEP_USAGE })
  }

  await prompt('t1', 5.5)
  expect(today()).toBe(0.3)

  // A reading from before that reply lands late; the next sync between prompts adds nothing.
  await $.session.measure({ ...usage(88_223, 5.48), changed: ['context'] } as never)
  await clock.advance(10 * MINUTE)
  expect(today()).toBe(0.3)
  await prompt('t2', 5.6)
  expect(today()).toBe(0.4)

  // /clear: the new conversation's cost starts from nothing.
  await $.session.end({ reason: 'clear' } as never)
  cost = 0
  await prompt('t3', 0.25)
  expect(today()).toBe(0.65)

  // A resume: the conversation it returns to cost $12 before, which the history already has.
  await $.session.end({ reason: 'resume' } as never)
  cost = 12
  await prompt('t4', 12.5)
  expect(today()).toBe(1.15)
})

test('a pane drawn after it opened counts as open: the menu offers to close it', async ($, on) => {
  const { panes, clock } = engine(on, () => 88_223)
  // The desktop app attaches after the session starts: the pane waits undrawn at first.
  panes.isPlaced = false
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const menuRow = async () => {
    const ui = await $.ui.mount({ plugin: 'usage-pane', surface: 'desktop', component: 'ContextMenu', props: {} } as never)
    const text = (await ui.find({ key: 'usage-pane' }))?.text ?? ''
    await ui.unmount()

    return text
  }
  expect(await menuRow()).toContain('Open Usage pane')

  panes.isPlaced = true
  await clock.advance(6_000)
  expect(await menuRow()).toContain('Close Usage pane')

  // Hidden behind another tab, it's no longer on screen.
  panes.isPlaced = false
  await clock.advance(6_000)
  expect(await menuRow()).toContain('Open Usage pane')
})

test('model names, with and without a date or a minor version', () => {
  expect(modelLabel('claude-opus-5-5')).toBe('Opus 5.5')
  expect(modelLabel('claude-haiku-4-5-20251001')).toBe('Haiku 4.5')
  expect(modelLabel('claude-opus-4-1-20250805')).toBe('Opus 4.1')
  expect(modelLabel('claude-opus-4-20250514')).toBe('Opus 4')
  expect(modelLabel('claude-sonnet-4-20250514')).toBe('Sonnet 4')
  expect(modelLabel('claude-sonnet-4')).toBe('Sonnet 4')
  expect(modelLabel('claude-sonnet-5-5[1m]')).toBe('Sonnet 5.5 [1m]')
  expect(modelLabel('gpt-oss')).toBe('gpt-oss')
  // The same model with and without its date is one row.
  expect(agentModelName({ model: 'claude-sonnet-4-20250514', models: [] } as never)).toBe(agentModelName({ model: 'claude-sonnet-4', models: [] } as never))
})

test('figures rounded up into the next unit', () => {
  expect([compact(0), compact(999), compact(999.6), compact(88_223), compact(99_960), compact(400_000)]).toEqual([
    '0', '999', '1k', '88.2k', '100k', '400k',
  ])
  expect([compact(999_499), compact(999_600), compact(-999_600), compact(1_000_000), compact(1_250_000)]).toEqual([
    '999k', '1M', '-1M', '1M', '1.3M',
  ])
  expect([usd(0.04), usd(99.99), usd(99.996), usd(120.4)]).toEqual(['$0.04', '$99.99', '$100', '$120'])
  const MIN = 60_000
  expect([aboutDuration(20 * MIN), aboutDuration(118 * MIN), aboutDuration(1412 * MIN), aboutDuration(1438 * MIN)]).toEqual([
    '20m', '2h', '23h 30m', '1d',
  ])
  expect([aboutDuration(53 * 60 * MIN), aboutDuration((71 * 60 + 40) * MIN)]).toEqual(['2d 5h', '3d'])
})

test('the cache reads cold once its expiry passes with no reply since', async ($, on) => {
  const { clock } = engine(on, () => 88_223)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const sessionText = async () => {
    const ui = await $.ui.mount({ plugin: 'usage-pane', surface: 'desktop', component: 'Pane', requestId: 'usage', props: paneProps() } as never)
    const text = (await ui.find({ key: 'session' }))?.text ?? ''
    await ui.unmount()

    return text
  }
  expect(await sessionText()).toContain('cache warm for 4m')
  await clock.advance(5 * MINUTE)
  const text = await sessionText()
  expect(text).toContain('cache cold')
  expect(text).not.toContain('cache warm')
})

test('in screen reader mode, background tasks and wake-ups say their status in words', async ($, on) => {
  const { reader } = engine(on, () => 88_223)
  reader.isOn = true
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const call = (tool: string, input: object) => $.tool.call({ tool, ...input, tool_use_id: `toolu_${tool}` } as never)
  await call('Bash', { command: 'npm test', description: 'Run tests', run_in_background: true })
  await call('ScheduleWakeup', { delaySeconds: 240, reason: 'Check the CI run' })
  const section = async () => {
    const ui = await $.ui.mount({ plugin: 'usage-pane', surface: 'desktop', component: 'Pane', requestId: 'usage', props: paneProps() } as never)
    const text = (await ui.find({ key: 'background' }))?.text ?? ''
    await ui.unmount()

    return text
  }
  let text = await section()
  expect(text).toContain('running: Shell Run tests')
  expect(text).toContain('scheduled: in 4m')
  expect(text).not.toContain('▸')
  expect(text).not.toContain('◷')

  await $.prompt.submit({
    text: '<task-notification>\n<task-id>b2</task-id>\n<status>completed</status>\n<summary>Background command "npm test" completed</summary>\n</task-notification>',
    wait: false,
    origin: { kind: 'task-notification' },
  } as never)
  text = await section()
  expect(text).toContain('completed: Shell Run tests')
  expect(text).not.toContain('✓')
})

test('a /loop wake-up keeps its time and reason when the end-of-reply list names it differently', async ($, on) => {
  engine(on, () => 88_223)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const call = (tool: string, input: object) => $.tool.call({ tool, ...input, tool_use_id: `toolu_${tool}` } as never)
  await call('CronCreate', { cron: '0 9 * * 1-5', prompt: 'Morning standup notes', recurring: true })
  await call('ScheduleWakeup', { delaySeconds: 240, reason: 'Check the CI run', prompt: '<<autonomous-loop-dynamic>>' })
  const section = async () => {
    const ui = await $.ui.mount({ plugin: 'usage-pane', surface: 'desktop', component: 'Pane', requestId: 'usage', props: paneProps() } as never)
    const text = (await ui.find({ key: 'background' }))?.text ?? ''
    await ui.unmount()

    return text
  }
  // The engine lists the loop under its own id, with the prompt it will submit.
  await $.classic.Stop({
    stop_hook_active: false,
    background_tasks: [],
    session_crons: [
      { id: 'cron-77', schedule: '0 9 * * 1-5', recurring: true, prompt: 'Morning standup notes' },
      { id: 'cron-91', schedule: '34 15 21 12 *', recurring: false, prompt: '<<autonomous-loop-dynamic>>' },
    ],
  } as never)
  let text = await section()
  expect(text).toContain('Check the CI run')
  expect(text).toContain('in 4m')
  expect(text).toContain('Morning standup notes')
  expect(text).not.toContain('autonomous-loop')

  // Stopping the loop takes it off the list.
  await call('ScheduleWakeup', { stop: true })
  text = await section()
  expect(text).not.toContain('Check the CI run')
  expect(text).toContain('Morning standup notes')
})

test('history: the bars start in one column when a day costs $10 or more', async ($, on) => {
  const { stored } = engine(on, () => 88_223)
  stored.set('history', {
    days: {
      [localDay(1)]: { '/Users/me/code/garden': { input: 1_000, cached: 90_000, output: 9_000, costUsd: 12.34, prompts: 3 } },
      [localDay(2)]: { '/Users/me/code/garden': { input: 1_000, cached: 40_000, output: 4_000, costUsd: 0.4, prompts: 1 } },
    },
  })
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const ui = await $.ui.mount({ plugin: 'usage-pane', surface: 'terminal', component: 'Pane', requestId: 'usage', props: paneProps() } as never)
  await ui.press({ key: 'tab-history' })
  await ui.press({ key: 'history-metric-cost' })
  // Each figure is padded to the widest one, "~$12.34", so every bar starts in the same column.
  const days = (await ui.find({ key: 'days' }))?.text ?? ''
  expect(days).toMatch(/[A-Z][a-z]{2} [ \d]\d ~\$0\.40█/)
  expect(days).toMatch(/[A-Z][a-z]{2} [ \d]\d~\$12\.34█/)
  expect(days).toContain('Today       —')
  await ui.unmount()
})

test('the alerts heading and the agents line count past what their lists keep', async ($, on) => {
  let cost = 1
  const { agents, files } = engine(on, () => 88_223, () => cost)
  for (let i = 0; i < 55; i++) {
    agents.push({
      ...EXPLORER,
      id: `x${i}`,
      description: `Job ${i}`,
      status: 'completed',
      taskStatus: 'completed',
      startTime: Date.now() - (120 - i) * 60_000,
      cost: { usd: 0.1 },
    } as never)
  }
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  // Seven prompts over the $1 alert.
  for (let i = 1; i <= 7; i++) {
    const id = `t${i}`
    await $.turn.start({ text: 'hi', turnId: id })
    await step($, id, 0)
    cost += 1.5
    await $.turn.complete({ answer: 'done', durationMs: 1000, isAborted: false, turnId: id, reason: 'answer', usage: STEP_USAGE })
  }
  const ui = await $.ui.mount({ plugin: 'usage-pane', surface: 'desktop', component: 'Pane', requestId: 'usage', props: paneProps() } as never)
  const background = (await ui.find({ key: 'background' }))?.text ?? ''
  expect(background).toContain('55 agents this session · ~$5.50')
  expect(background).toContain('+ 51 earlier')
  expect(background).toContain('Job 54')
  expect(background).not.toContain('earlier agents')
  await ui.press({ key: 'tab-settings' })
  const alerts = (await ui.find({ key: 'alerts' }))?.text ?? ''
  expect(alerts).toContain('7 this session')
  expect(alerts).toContain('That prompt cost ~$1.50')
  await ui.unmount()

  await $.command.run({ command: 'usage-report', args: '' } as never)
  const report = [...files.values()].find(text => text.startsWith('# Usage report')) ?? ''
  expect(report).toContain('5 earlier agents, not listed one by one, used')
  expect(report).toContain('55 agents used')
  expect(report).toContain('~$5.50.')
})

test('agents folded into the earlier entry keep their count, tokens, cost and models', () => {
  const agent = (id: string, start: number, model: string): BgAgent => ({
    id,
    description: id,
    type: 'Explore',
    status: 'completed',
    label: '',
    startTime: start,
    endedAt: start + 1000,
    tokens: 1000,
    window: null,
    samples: [],
    costUsd: 0.25,
    model,
    models: { [model]: { input: 100, cacheWrite: 0, cached: 800, output: 100, requests: 2 } },
  })
  const first = foldEarlier(undefined, [agent('a', 1, 'claude-sonnet-5-5'), agent('b', 2, 'claude-haiku-5-5')])
  const both = foldEarlier(first, [agent('c', 3, 'claude-sonnet-5-5')])
  expect(both.earlier).toEqual({ count: 3, byModel: { 'claude-sonnet-5-5': 2, 'claude-haiku-5-5': 1 }, ids: ['a', 'b', 'c'] })
  expect([both.tokens, both.costUsd, both.startTime, both.endedAt]).toEqual([3000, 0.75, 1, 1003])
  expect(both.models?.['claude-sonnet-5-5']?.requests).toBe(4)
  expect(agentCount([agent('d', 4, 'claude-sonnet-5-5'), both])).toBe(4)
  const rows = modelBreakdown({ main: NO_MAIN_MODELS, current: null, agents: [agent('d', 4, 'claude-sonnet-5-5'), both], costUsd: 1, isPriceGuessed: false }).rows
  expect(rows.find(r => r.model === 'Sonnet 5.5')?.agents).toBe(3)
  expect(rows.find(r => r.model === 'Haiku 5.5')?.agents).toBe(1)
})

test('the Context tab gives where auto-compact falls in the window its rows count against', async ($, on) => {
  const { window } = engine(on, () => 88_223)
  // A 1M model window, with auto-compact working in a 400k compaction window.
  window.value = 1_000_000
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const ui = await $.ui.mount({ plugin: 'usage-pane', surface: 'desktop', component: 'Pane', requestId: 'usage', props: paneProps() } as never)
  // The Now tab measures against the model's window.
  expect((await ui.find({ key: 'context' }))?.text).toContain('compacts at 37%')
  await ui.press({ key: 'whats-filling' })
  const rows = (await ui.find({ key: 'rows' }))?.text ?? ''
  expect(rows).toContain('88.2k of 400k')
  expect(rows).toContain('280k free · compacts at 92%')
  await ui.unmount()
})

test('a prompt rebuilt after a reload leaves out the requests it can not know; the widget waits for a figure', async ($, on) => {
  let tokens: number | null = null
  engine(on, () => tokens as never)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const mount = (placement: 'dock' | 'widget') =>
    $.ui.mount({ plugin: 'usage-pane', surface: 'desktop', component: 'Pane', requestId: 'usage', props: paneProps(placement) } as never)

  // Before the first reply there's no context figure: "—", as the pane's heading says.
  let ui = await mount('widget')
  expect(JSON.stringify(await ui.drawn())).toContain('—')
  expect(JSON.stringify(await ui.drawn())).not.toContain('Context 0%')
  await ui.unmount()

  // The module loaded mid-prompt: the turn's end is all it saw.
  tokens = 88_223
  await $.turn.complete({ answer: 'done', durationMs: 4000, isAborted: false, turnId: 'mid', reason: 'answer', usage: STEP_USAGE })
  ui = await mount('dock')
  const prompt = (await ui.find({ key: 'prompt' }))?.text ?? ''
  expect(prompt).toContain('wrote 1.3k')
  expect(prompt).not.toContain('0 requests')
  expect(prompt).not.toContain('request')
  await ui.unmount()
})

test('in a terminal, turning notifications off after the reset reminder was armed keeps it to a pop-up', async ($, on) => {
  const { clock, surfaces, toasts, notices } = engine(on, () => 88_223)
  surfaces.list = ['terminal']
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const resetsAt = clock.now() + 3_600_000
  await $.session.measure(measuredWith(88_223, 100, resetsAt))
  const ui = await $.ui.mount({ plugin: 'usage-pane', surface: 'terminal', component: 'Pane', requestId: 'usage', props: paneProps() } as never)
  await ui.press({ key: 'tab-settings' })
  await ui.press({ key: 'settings-section-reminders' })
  await setSwitch(ui, 'remind-notify', 'off')
  await ui.unmount()
  await clock.advance(3_600_000 + 1_000)
  expect(toasts).toContain('⏰ Your 5-hour limit has reset. It had reached 100%.')
  expect(notices).toEqual([])
})

test('with notifications off, a "When I\'ve left" cache reminder pops up in the session', async ($, on) => {
  const { clock, notifyAnswer, runs, toasts, notices, stored, booked } = engine(on, () => 88_223)
  notifyAnswer.value = { isSent: false, reason: 'no-surface' }
  stored.set('alerts', { cacheReminder: 'away', remindNotify: false })
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const expiresAt = clock.now() + 5 * 60_000
  await $.session.measure(measuredWith(88_223, 10, clock.now() + 3_600_000, { ttl: '5m', expiresAt }))
  await clock.advance(4 * 60_000 + 1_000)
  expect(toasts).toContain('⏰ The prompt cache expires in 1 minute. Reply before then to keep 88.2k tokens cached.')
  expect(booked).toEqual([])
  expect(notices).toEqual([])
  expect(runs.some(argv => String(argv.at(-1)).includes('prompt cache'))).toBe(false)
})

test('two checks at once raise each alert once', async ($, on) => {
  const { toasts } = engine(on, () => 88_223)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  // Context at 85% and the 5-hour limit at 95%, measured twice at the same moment.
  await Promise.all([$.session.measure(measured(340_000, 95)), $.session.measure(measured(340_000, 95))])
  expect(toasts.filter(t => t.includes('Context 85% full')).length).toBe(1)
  expect(toasts.filter(t => t.includes('5-hour limit 95% used')).length).toBe(1)
})

test('a plan-limit alert is raised by one session per window, not in every open session', async ($, on) => {
  const { clock, toasts, stored } = engine(on, () => 88_223)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const resetsAt = Math.round((clock.now() + 2 * 3_600_000) / 60_000) * 60_000
  // Another session already raised the 90% alert for this window.
  stored.set('limitAlerts', [`limit|five_hour|${resetsAt}|90`])
  await $.session.measure(measuredWith(88_223, 93, resetsAt))
  expect(toasts.some(t => t.includes('5-hour limit 93% used'))).toBe(false)

  // The next window: this session is first.
  const next = resetsAt + 5 * 3_600_000
  await $.session.measure(measuredWith(88_223, 10, next))
  await $.session.measure(measuredWith(88_223, 94, next))
  expect(toasts.filter(t => t.includes('5-hour limit 94% used')).length).toBe(1)
  expect(stored.get('limitAlerts')).toEqual([`limit|five_hour|${resetsAt}|90`, `limit|five_hour|${next}|90`])
})

test('a forecast alert is raised by one session per window', async ($, on) => {
  const { clock, toasts, stored } = engine(on, () => 88_223)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const reading = (percent: number, resetsAt: number) => measuredWith(88_223, percent, resetsAt)
  // 70% to 80% in ten minutes: about 20 minutes left. Another session already raised it.
  const resetsAt = Math.round((clock.now() + 120 * 60_000) / 60_000) * 60_000
  stored.set('limitAlerts', [`forecast|five_hour|${resetsAt}|60`])
  await $.session.measure(reading(70, resetsAt))
  await clock.advance(10 * 60_000)
  await $.session.measure(reading(80, resetsAt))
  expect(toasts.some(t => t.includes("you'll hit the 5-hour limit"))).toBe(false)

  // The next window, with the same pace: this session is first, and says it.
  const next = resetsAt + 5 * 3_600_000
  await clock.advance(5 * 3_600_000 - 15 * 60_000)
  await $.session.measure(reading(70, next))
  await clock.advance(10 * 60_000)
  await $.session.measure(reading(80, next))
  expect(toasts.filter(t => t.includes("you'll hit the 5-hour limit")).length).toBe(1)
  expect(stored.get('limitAlerts')).toContain(`forecast|five_hour|${next}|60`)
})

test('a notification a hook refused stays unsent: no system notifier stands in', async ($, on) => {
  const { clock, notifyAnswer, runs, toasts, stored } = engine(on, () => 88_223)
  notifyAnswer.value = { isSent: false, reason: 'refused' }
  stored.set('alerts', { context: 80, limit: 90, promptCost: 1, sound: false, notify: true, cacheReminder: 'away', remindNotify: true })
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const resetsAt = clock.now() + 2 * 3_600_000
  // An alert with System notification on, a reset reminder and a cache reminder.
  await $.session.measure(measuredWith(340_000, 96, resetsAt, { ttl: '5m', expiresAt: clock.now() + 5 * 60_000 }))
  await clock.advance(2 * 3_600_000 + 1_000)
  await pressTest($)
  expect(toasts.some(t => t.includes('Context 85% full'))).toBe(true)
  expect(toasts.some(t => t.includes('limit has reset'))).toBe(true)
  expect(runs).toEqual([])
})

test('the forecast alert fires once a window, even when the pace eases and picks up again', async ($, on) => {
  const { clock, toasts, stored } = engine(on, () => 88_223)
  stored.set('alerts', { context: 80, limit: null, promptCost: 1, forecast: 60, sound: false, notify: false })
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const resetsAt = clock.now() + 4 * 3_600_000
  const reading = (percent: number) => measuredWith(88_223, percent, resetsAt)
  const alerts = () => toasts.filter(t => t.includes("you'll hit the 5-hour limit")).length
  // 70% to 80% in ten minutes: it runs out in about 20.
  await $.session.measure(reading(70))
  await clock.advance(10 * 60_000)
  await $.session.measure(reading(80))
  expect(alerts()).toBe(1)
  // An hour and a half without a rise: it won't run out before the reset.
  await clock.advance(90 * 60_000)
  await $.session.measure(reading(80))
  // Then quick again.
  await clock.advance(10 * 60_000)
  await $.session.measure(reading(90))
  expect(alerts()).toBe(1)
})

test("a prompt's cost leaves out what agents from earlier prompts spent meanwhile, and keeps its own subagents", async ($, on) => {
  let cost = 3.2
  const { agents } = engine(on, () => 88_223, () => cost)
  // An agent an earlier prompt started, still at work: $0.10 so far.
  agents.push({ ...EXPLORER, id: 'earlier', status: 'running', cost: { usd: 0.1 } } as never)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  await $.turn.start({ text: 'fix the cart', turnId: 't1' })
  await step($, 't1', 0)
  // Meanwhile: the earlier agent spends $0.50, this prompt's own subagent $0.40, and its replies $0.30.
  agents[0] = { ...agents[0], cost: { usd: 0.6 } } as never
  agents.push({ ...EXPLORER, id: 'own', description: 'Check the tests', status: 'completed', startTime: Date.now(), cost: { usd: 0.4 } } as never)
  cost = 3.2 + 0.5 + 0.4 + 0.3
  await $.turn.complete({ answer: 'done', durationMs: 1000, isAborted: false, turnId: 't1', reason: 'answer', usage: STEP_USAGE })
  const ui = await $.ui.mount({ plugin: 'usage-pane', surface: 'desktop', component: 'Pane', requestId: 'usage', props: paneProps() } as never)
  const prompt = (await ui.find({ key: 'prompt' }))?.text ?? ''
  expect(prompt).toContain('~$0.70')
  expect(prompt).not.toContain('~$1.20')
  await ui.unmount()
})

test('in the desktop app, an @ file is measured again with each prompt sent', async ($, on) => {
  const { toasts, fileSize } = engine(on, () => 290_000)
  promptBox(on)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const send = (text: string) => $.prompt.submit({ text, wait: false, origin: { kind: 'sdk' } } as never)
  const headsUp = () => toasts.filter(t => t.includes('prompt added'))

  await send('look at @src/cart.ts')
  expect(headsUp()).toEqual([])
  // The file grew to 200 kB since: past the 10% heads-up.
  fileSize.value = 200_000
  await send('look at @src/cart.ts again')
  expect(headsUp()).toHaveLength(1)
  expect(headsUp()[0]).toContain('That prompt added ~57.2k tokens')
})

test('Windows paths: shortened against the project and the home folder, either slash, any case', () => {
  const bases = ['C:\\Users\\me\\code\\shop']
  expect(shortPath('C:\\Users\\me\\code\\shop\\src\\cart.ts', bases)).toBe('src\\cart.ts')
  expect(shortPath('c:/Users/Me/code/shop/src/cart.ts', bases)).toBe('src/cart.ts')
  expect(shortPath('C:\\Users\\me\\notes\\todo.md', bases)).toBe('~\\notes\\todo.md')
  expect(shortPath('C:\\Users\\me\\code\\shopping\\a.ts', bases)).toBe('~\\code\\shopping\\a.ts')
  expect(shortPath('D:\\data\\x.csv', bases)).toBe('D:\\data\\x.csv')
  expect(targetOf('Grep', { pattern: 'TODO', path: 'C:\\Users\\me\\code\\shop\\src' }, bases).label).toBe('TODO in src')
  // A project's name is its last folder, on Windows too.
  expect(projectName('C:\\Users\\me\\code\\shop')).toBe('shop')
  expect(projectName('C:\\Users\\me\\code\\shop', ['D:\\work\\shop'])).toBe('code/shop')
  // Mac and Linux paths are unchanged.
  expect(shortPath('/Users/me/code/shop/src/a.ts', ['/Users/me/code/shop'])).toBe('src/a.ts')
  expect(shortPath('/home/me/x.md', [])).toBe('~/x.md')
})

test("a reply's end leaves the next prompt's live figures alone when that prompt started first", async ($, on) => {
  engine(on, () => 88_223)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const widget = async () => {
    const ui = await $.ui.mount({ plugin: 'usage-pane', surface: 'desktop', component: 'Pane', requestId: 'usage', props: paneProps('widget') } as never)
    const text = JSON.stringify(await ui.drawn())
    await ui.unmount()

    return text
  }
  await $.turn.start({ text: 'first', turnId: 't1' })
  await step($, 't1', 0)
  // The next prompt starts before the first one's end arrives.
  await $.turn.start({ text: 'second', turnId: 't2' })
  await $.turn.complete({ answer: 'done', durationMs: 1000, isAborted: false, turnId: 't1', reason: 'answer', usage: STEP_USAGE })
  expect(await widget()).toContain('Running')
  await step($, 't2', 0)
  await $.turn.complete({ answer: 'done', durationMs: 1000, isAborted: false, turnId: 't2', reason: 'answer', usage: STEP_USAGE })
  expect(await widget()).not.toContain('Running')
})

test("a compaction's own model call isn't counted as a running workflow's agents", async ($, on) => {
  engine(on, () => 88_223)
  const stepIn = async (agentId: string) => {
    const stream = $.turn.step({ turnId: 'wt', index: 0, model: 'claude-sonnet-5-5', messageCount: 3, agentId } as never)
    for await (const _ of stream) {
      // drain
    }
  }
  // While the compaction runs: its summarizer's loop, and a workflow agent that starts just then.
  on('session.compact', (async () => {
    await stepIn('compact-fork')
    await stepIn('wf-agent-2')

    return { messages: [{ role: 'user', text: 'Summary of the conversation so far', toolUses: [] }] }
  }) as never)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  await $.tool.call({ tool: 'Workflow', name: 'review-changes', description: 'Review the diff', tool_use_id: 'toolu_w' } as never)
  await stepIn('wf-agent-1')
  await $.session.compact({ trigger: 'manual', messages: [{ role: 'user', text: 'fix the cart', toolUses: [] }] } as never)
  // The agent that started during it keeps going: from here it counts.
  await stepIn('wf-agent-2')
  const ui = await $.ui.mount({ plugin: 'usage-pane', surface: 'desktop', component: 'Pane', requestId: 'usage', props: paneProps() } as never)
  const section = (await ui.find({ key: 'background' }))?.text ?? ''
  expect(section).toContain('review-changes')
  expect(section).toContain('agents used 631k tokens')
  await ui.unmount()
})

test('a pane you closed stays closed when the mod reloads; one you opened comes back', async ($, on) => {
  const { panes } = engine(on, () => 88_223)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  expect(panes.opens).toBe(1)
  // Closed from the right-click menu, then the mod reloads: session.start runs again.
  const menu = await $.ui.mount({ plugin: 'usage-pane', surface: 'desktop', component: 'ContextMenu', props: {} } as never)
  await menu.press({ key: 'usage-pane' })
  await menu.unmount()
  expect(panes.closes).toBe(1)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  expect(panes.opens).toBe(1)
  // Opened again with /usage-pane: a reload keeps it open.
  await $.command.run({ command: 'usage-pane', args: '' } as never)
  expect(panes.opens).toBe(2)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  expect(panes.opens).toBe(3)
})

test('an end-of-reply event without its task or wake-up lists leaves what is tracked alone', async ($, on) => {
  engine(on, () => 88_223)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const call = (tool: string, input: object) => $.tool.call({ tool, ...input, tool_use_id: `toolu_${tool}` } as never)
  await call('Bash', { command: 'npm run dev', description: 'dev server', run_in_background: true })
  await call('ScheduleWakeup', { delaySeconds: 240, reason: 'Check the CI run' })
  const section = async () => {
    const ui = await $.ui.mount({ plugin: 'usage-pane', surface: 'desktop', component: 'Pane', requestId: 'usage', props: paneProps() } as never)
    const text = (await ui.find({ key: 'background' }))?.text ?? ''
    await ui.unmount()

    return text
  }
  await $.classic.Stop({ stop_hook_active: false } as never)
  let text = await section()
  expect(text).toContain('1 running')
  expect(text).toContain('Check the CI run')

  // With only the task list, the wake-ups stay; with an empty one, the shell has finished.
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [] } as never)
  text = await section()
  expect(text).not.toContain('1 running')
  expect(text).toContain('Check the CI run')
})

test('two sessions starting together bring the usage-band history over once', async ($, on) => {
  const { stored, toasts, disk, clock } = engine(on, () => 88_223)
  const folder = '/Users/me/.claude/plugins/store'
  const day = { input: 50_000, cached: 900_000, output: 20_000, costUsd: 2.5, prompts: 4 }
  disk.set(`${folder}/usage-band_inline-0123abcd.json`, JSON.stringify({ history: { days: { [localDay(1)]: { '/Users/me/code/garden': day } } } }))
  disk.set(`${folder}/usage-pane_inline-4567cdef.json`, '{}')
  // Another session claimed it a moment ago and is bringing it over now.
  stored.set('carriedOver', { claimedAt: clock.now() - 1_000 })
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  expect(stored.get('history')).toBeUndefined()
  expect(toasts).not.toContain('Brought over your usage history and settings from usage-band')

  // A claim that never finished: after ten minutes this session takes it over, once.
  stored.set('carriedOver', { claimedAt: clock.now() - 11 * 60_000 })
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const saved = stored.get('history') as { days: Record<string, Record<string, { costUsd: number }>> }
  expect(saved.days[localDay(1)]?.['/Users/me/code/garden']?.costUsd).toBe(2.5)
  expect((stored.get('carriedOver') as { version?: number }).version).toBe(2)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  expect((stored.get('history') as typeof saved).days[localDay(1)]?.['/Users/me/code/garden']?.costUsd).toBe(2.5)
})

test("each session's cache reminder has its own key, so sessions don't replace or cancel each other's", async ($, on) => {
  const { clock, booked, cancelled } = engine(on, () => 88_223)
  on('session.id', () => ({ value: 'sess-a1' }) as never)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  booked.length = 0
  const expiresAt = clock.now() + 5 * 60_000
  await $.session.measure(measuredWith(88_223, 10, clock.now() + 5 * 3_600_000, { ttl: '5m', expiresAt }))
  expect(booked.filter(b => b.key?.startsWith('cache-expiry')).map(b => b.key)).toEqual(['cache-expiry-sess-a1'])
  await $.turn.start({ text: 'go on', turnId: 't1' })
  expect(cancelled).toContain('cache-expiry-sess-a1')
  expect(cancelled).not.toContain('cache-expiry')
})

test('where auto-compact runs, guarded against a window not yet known', async ($, on) => {
  expect(compactPercentOf({ compactAt: 368_000, window: 400_000 })).toBe(92)
  expect(compactPercentOf({ compactAt: null, window: 400_000 })).toBeNull()
  expect(compactPercentOf({ compactAt: 368_000, window: 0 })).toBeNull()
  // The pane and the status line with a zero window: no Infinity anywhere.
  const { window } = engine(on, () => 0)
  window.value = 0
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const ui = await $.ui.mount({ plugin: 'usage-pane', surface: 'terminal', component: 'Pane', requestId: 'usage', props: paneProps() } as never)
  expect(JSON.stringify(await ui.drawn())).not.toMatch(/Infinity|NaN/)
  await ui.unmount()
})

test('the status line under the tabs says what most needs you, or that all is clear', async ($, on) => {
  const { clock, stored } = engine(on, () => 88_223)
  const status = async () => {
    const ui = await $.ui.mount({ plugin: 'usage-pane', surface: 'desktop', component: 'Pane', requestId: 'usage', props: paneProps() } as never)
    const text = (await ui.find({ key: 'status' }))?.text ?? ''
    const canCompact = (await ui.find({ key: 'compact-now-context' })) !== undefined
    await ui.press({ key: 'tab-settings' })
    const onSettings = (await ui.find({ key: 'status' }))?.text ?? ''
    await ui.unmount()

    return { text, canCompact, onSettings }
  }
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  let s = await status()
  expect(s.text).toContain('✓ All clear')
  expect(s.canCompact).toBe(false)
  // On every tab.
  expect(s.onSettings).toBe(s.text)

  // Context near auto-compact: amber, with a way to compact.
  await $.session.measure(measured(345_000, 5))
  s = await status()
  expect(s.text).toContain('⚠ Context 86%, near auto-compact at 92%')
  expect(s.canCompact).toBe(true)

  // A limit that runs out before it resets comes first.
  const resetsAt = clock.now() + 120 * 60_000
  await $.session.measure(measuredWith(345_000, 70, resetsAt))
  await clock.advance(10 * 60_000)
  await $.session.measure(measuredWith(345_000, 80, resetsAt))
  s = await status()
  expect(s.text).toContain('At this pace the 5-hour limit runs out in about 20m')
  expect(s.canCompact).toBe(false)

  void stored
})

test('the status line names a budget past 80% when nothing else needs you', async ($, on) => {
  const { stored } = engine(on, () => 88_223)
  stored.set('budgets', { measure: 'cost', all: { cost: { daily: 1, weekly: null } }, projects: {} })
  stored.set('history', { days: { [localDay(0)]: { '/Users/me/code/shop': { input: 1, cached: 1, output: 1, costUsd: 0.9, prompts: 1 } } } })
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const ui = await $.ui.mount({ plugin: 'usage-pane', surface: 'desktop', component: 'Pane', requestId: 'usage', props: paneProps() } as never)
  expect((await ui.find({ key: 'status' }))?.text).toContain('⚠ 90% of your daily budget used')
  await ui.unmount()
})

test('a budget far from its limit is one line on the Now tab; from half used it gets its bars', async ($, on) => {
  const { stored } = engine(on, () => 88_223)
  stored.set('budgets', { measure: 'cost', all: { cost: { daily: 50, weekly: null } }, projects: {} })
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  let ui = await $.ui.mount({ plugin: 'usage-pane', surface: 'desktop', component: 'Pane', requestId: 'usage', props: paneProps() } as never)
  // Inside the plan limits card, as a line.
  expect((await ui.find({ key: 'limits' }))?.text).toContain('Budget · $0 of $50 today')
  await ui.unmount()
  stored.set('budgets', { measure: 'cost', all: { cost: { daily: 5, weekly: null } }, projects: {} })
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  stored.set('history', { days: { [localDay(0)]: { '/Users/me/code/shop': { input: 1, cached: 1, output: 1, costUsd: 3, prompts: 1 } } } })
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  ui = await $.ui.mount({ plugin: 'usage-pane', surface: 'desktop', component: 'Pane', requestId: 'usage', props: paneProps() } as never)
  const budget = (await ui.find({ key: 'budget' }))?.text ?? ''
  expect(budget).toContain('Budget')
  expect(budget).toContain('Today')
  expect(budget).toContain('60%')
  expect((await ui.find({ key: 'limits' }))?.text).not.toContain('Budget ·')
  await ui.unmount()
})

test('cards on the app surfaces, plain sections in the terminal', async ($, on) => {
  engine(on, () => 88_223)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  for (const [surface, hasCards] of [['desktop', true], ['vscode', true], ['mobile', true], ['terminal', false]] as const) {
    const ui = await $.ui.mount({ plugin: 'usage-pane', surface, component: 'Pane', requestId: 'usage', props: paneProps() } as never)
    const tree = await ui.drawn()
    for (const key of ['context', 'limits', 'session']) {
      expect(propsOf(tree, key)?.borderStyle === 'round').toBe(hasCards)
    }
    await ui.unmount()
  }
})

test('Settings shows one section at a time, and remembers which', async ($, on) => {
  engine(on, () => 88_223)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const mount = () => $.ui.mount({ plugin: 'usage-pane', surface: 'desktop', component: 'Pane', requestId: 'usage', props: paneProps() } as never)
  let ui = await mount()
  await ui.press({ key: 'tab-settings' })
  const shown = async () =>
    (await Promise.all(['alerts', 'reminders', 'budget-settings', 'display'].map(async k => ((await ui.find({ key: k })) ? k : null)))).filter(
      k => k !== null,
    )
  expect(await shown()).toEqual(['alerts'])
  await ui.press({ key: 'settings-section-reminders' })
  expect(await shown()).toEqual(['reminders'])
  await ui.press({ key: 'settings-section-budgets' })
  expect(await shown()).toEqual(['budget-settings'])
  await ui.press({ key: 'settings-section-display' })
  expect(await shown()).toEqual(['display'])
  await ui.unmount()
  ui = await mount()
  expect(await shown()).toEqual(['display'])
  await ui.unmount()
})

test('switches flip with one press, and read as on or off for a screen reader', async ($, on) => {
  const { stored, reader } = engine(on, () => 88_223)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  let ui = await $.ui.mount({ plugin: 'usage-pane', surface: 'desktop', component: 'Pane', requestId: 'usage', props: paneProps() } as never)
  await ui.press({ key: 'tab-settings' })
  expect(propsOf(await ui.drawn(), 'alert-sound')?.label).toBe('● Sound')
  await ui.press({ key: 'alert-sound' })
  expect((stored.get('alerts') as { sound: boolean }).sound).toBe(false)
  expect(propsOf(await ui.drawn(), 'alert-sound')?.label).toBe('○ Sound')
  await ui.unmount()
  reader.isOn = true
  ui = await $.ui.mount({ plugin: 'usage-pane', surface: 'desktop', component: 'Pane', requestId: 'usage', props: paneProps() } as never)
  expect(propsOf(await ui.drawn(), 'alert-sound')?.label).toBe('Sound: off')
  expect(propsOf(await ui.drawn(), 'settings-section-alerts')?.label).toBe('Alerts, selected')
  await ui.unmount()
})

test('compaction lives on the Context tab, beside what it would clear', async ($, on) => {
  engine(on, () => 88_223)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const ui = await $.ui.mount({ plugin: 'usage-pane', surface: 'desktop', component: 'Pane', requestId: 'usage', props: paneProps() } as never)
  await ui.press({ key: 'tab-context' })
  expect((await ui.find({ key: 'controls' }))?.text).toContain('Compaction')
  await ui.press({ key: 'context-view-session' })
  expect(await ui.find({ key: 'controls' })).toBeDefined()
  await ui.press({ key: 'tab-settings' })
  expect(await ui.find({ key: 'controls' })).toBeUndefined()
  await ui.unmount()
})

test('This session keeps its totals and cost by model behind Details', async ($, on) => {
  engine(on, () => 88_223)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  await $.turn.start({ text: 'hi', turnId: 't1' })
  await step($, 't1', 0)
  await $.turn.complete({ answer: 'done', durationMs: 1000, isAborted: false, turnId: 't1', reason: 'answer', usage: STEP_USAGE })
  const ui = await $.ui.mount({ plugin: 'usage-pane', surface: 'desktop', component: 'Pane', requestId: 'usage', props: paneProps() } as never)
  let session = (await ui.find({ key: 'session' }))?.text ?? ''
  expect(session).toContain('Last prompt')
  expect(session).toContain('read 314k (99% cached) · wrote 1.3k')
  expect(session).toContain('1 prompt · Opus 5.5')
  expect(session).not.toContain('in all')
  await ui.press({ key: 'session-details' })
  session = (await ui.find({ key: 'session' }))?.text ?? ''
  expect(session).toContain('Read 314k · wrote 1.3k in all · 1 request in the last prompt')
  expect(propsOf(await ui.drawn(), 'session-details')?.label).toBe('Hide details')
  await ui.unmount()
})

test('a weekly limit more than a day from its reset says the day and time', async ($, on) => {
  const { clock } = engine(on, () => 88_223)
  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  const at = clock.now() + 3 * 24 * 3_600_000
  await $.session.measure({
    ...usage(88_223),
    rateLimits: [{ kind: 'seven_day', percentUsed: 31, resetsAt: new Date(at).toISOString() }],
    changed: ['context'],
  } as never)
  const ui = await $.ui.mount({ plugin: 'usage-pane', surface: 'desktop', component: 'Pane', requestId: 'usage', props: paneProps() } as never)
  expect((await ui.find({ key: 'limits' }))?.text).toContain(`resets ${dayTime(at)}`)
  await ui.unmount()
})
