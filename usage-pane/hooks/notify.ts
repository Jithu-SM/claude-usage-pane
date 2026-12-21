// System notifications without Claude Code's own channel: the Claude desktop app doesn't take a
// mod's notifications, and a terminal bell shows no text. Each system has a notifier of its own
// that a command can raise: osascript on macOS, a toast through Windows PowerShell on Windows (and
// from WSL), notify-send on Linux.

export type Platform = 'macos' | 'windows' | 'wsl' | 'linux' | 'unknown'

/** The command that raises a notification on a system, and the system's name; null where none is known. */
export function systemNotifyCommand(
  platform: Platform,
  title: string,
  text: string,
): { argv: string[]; system: string } | null {
  switch (platform) {
    case 'macos':
      // The texts go as arguments, so nothing in them is read as AppleScript.
      return {
        argv: [
          'osascript',
          '-e',
          'on run argv',
          '-e',
          'display notification (item 2 of argv) with title (item 1 of argv)',
          '-e',
          'end run',
          title,
          text,
        ],
        system: 'macOS',
      }
    case 'windows':
    case 'wsl':
      return {
        argv: [
          platform === 'wsl' ? 'powershell.exe' : 'powershell',
          '-NoProfile',
          '-NonInteractive',
          '-EncodedCommand',
          base64Utf16le(toastScript(title, text)),
        ],
        system: 'Windows',
      }
    case 'linux':
      return { argv: ['notify-send', title, text], system: 'Linux' }
    default:
      return null
  }
}

/** A PowerShell string literal: single quotes, each one inside doubled. */
/**
 * A PowerShell single-quoted string. PowerShell also ends one at a curly quote (‘ ’ ‚ ‛), so each
 * quote of any kind is doubled, which keeps it as written.
 */
function psLiteral(s: string): string {
  return `'${s.replace(/['\u2018-\u201B]/g, q => q + q)}'`
}

/** Windows PowerShell's toast: the title and the text, shown under PowerShell's own app id. */
export function toastScript(title: string, text: string): string {
  return [
    "$ErrorActionPreference = 'Stop'",
    '[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] > $null',
    '$xml = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)',
    "$lines = $xml.GetElementsByTagName('text')",
    `$lines.Item(0).AppendChild($xml.CreateTextNode(${psLiteral(title)})) > $null`,
    `$lines.Item(1).AppendChild($xml.CreateTextNode(${psLiteral(text)})) > $null`,
    '$toast = [Windows.UI.Notifications.ToastNotification]::new($xml)',
    "[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe').Show($toast)",
  ].join('\n')
}

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

/** A script as PowerShell's -EncodedCommand takes it: UTF-16LE, in base64. */
export function base64Utf16le(s: string): string {
  const bytes: number[] = []
  for (let i = 0; i < s.length; i++) {
    const unit = s.charCodeAt(i)
    bytes.push(unit & 0xff, unit >> 8)
  }
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const [a = 0, b = 0, c = 0] = [bytes[i], bytes[i + 1], bytes[i + 2]]
    const n = (a << 16) | (b << 8) | c
    out += BASE64[(n >> 18) & 63] ?? ''
    out += BASE64[(n >> 12) & 63] ?? ''
    out += i + 1 < bytes.length ? (BASE64[(n >> 6) & 63] ?? '') : '='
    out += i + 2 < bytes.length ? (BASE64[n & 63] ?? '') : '='
  }

  return out
}

/** Why a notification wasn't sent, in words for the Test button. */
export function notSentReason(reason: string | undefined, platform: Platform): string {
  switch (reason) {
    case 'disabled':
      return "notifications are off in Claude Code's settings"
    case 'refused':
      return 'another plugin held it back'
    case 'hosted':
      return 'this session runs on a server, not your computer'
    case 'missing':
      return platform === 'linux' ? "notify-send isn't installed (it comes with libnotify)" : "the system's notifier couldn't be run"
    case 'none':
      return "there's no notifier this mod knows for this system"
    default:
      return reason !== undefined && reason !== '' ? reason : 'the notifier failed'
  }
}
