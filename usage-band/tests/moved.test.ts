import { expect, test } from 'claude-code/testing'

test('it says where the mod went, and how to move over', async ($, on) => {
  const toasts: string[] = []
  on('ui.toast', (_, e) => {
    toasts.push(e.text ?? '')

    return { value: undefined }
  })
  on('command.register', () => ({ value: { isRegistered: true } }) as never)
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: '/tmp', surface: null, isInteractive: true })
  expect(toasts[0]).toContain('usage-band is now usage-pane')
  expect(toasts[0]).toContain('/usage-band')

  const answer = (await $.command.run({ command: 'usage-band', args: '' } as never)) as { text?: string }
  expect(answer.text).toContain('claude plugin install usage-pane@local-mods')
  expect(answer.text).toContain('claude plugin uninstall usage-band@local-mods')
})
