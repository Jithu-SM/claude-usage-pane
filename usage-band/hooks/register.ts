import type { Register } from 'claude-code'

// usage-band was renamed usage-pane in v1.0.0. Claude Code can't rename an installed mod, so
// this last version of usage-band only says how to move over. usage-pane brings the history
// and settings usage-band saved with it.

const STEPS = [
  'usage-band is now called usage-pane. To move over, run these two commands in a terminal:',
  '',
  '  claude plugin install usage-pane@local-mods',
  '  claude plugin uninstall usage-band@local-mods',
  '',
  'usage-pane brings your usage history and settings with it. If it is installed already, only the second command is needed.',
].join('\n')

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const result = await next(e)
    try {
      await $.command.register({ name: 'usage-band', description: 'How to move over to usage-pane, the new name of this mod' })
    } catch {
      // The toast still says where to look.
    }
    $.ui.toast('usage-band is now usage-pane: send /usage-band for the two commands that move you over', {
      timeoutMs: 15_000,
    })

    return result
  })

  on('command.run', { command: 'usage-band' }, () => ({ text: STEPS }))
}
