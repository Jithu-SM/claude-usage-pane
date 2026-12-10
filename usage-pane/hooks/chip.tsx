import type { ClientSurface, RenderElement } from 'claude-code'

/** What the hooks module hands the chip on each redraw. */
type ChipProps = { percent: number | null; color: string; isOpen: boolean; running?: number }
type ChipState = { isHover: boolean; isDown: boolean }

/**
 * A pill beside the message box: "Usage 22%". A click toggles the Usage pane
 * by posting to the hooks module, which opens or closes it.
 */
export default function UsageChip(props: ChipProps, surface: ClientSurface<ChipState>): RenderElement {
  const { Box, Text } = surface.elements
  const state = surface.state ?? { isHover: false, isDown: false }

  surface.onPointer(event => {
    if (event.type === 'enter') {
      surface.setState({ ...state, isHover: true })
    } else if (event.type === 'leave') {
      surface.setState({ isHover: false, isDown: false })
    } else if (event.type === 'down' && event.button === 'left') {
      surface.setState({ ...state, isDown: true })
    } else if (event.type === 'up' && event.button === 'left' && state.isDown) {
      surface.setState({ ...state, isDown: false })
      surface.post({ toggle: true })
    }
  })

  const isLit = state.isHover || props.isOpen

  return (
    <Box
      flexDirection="row"
      borderStyle="round"
      borderColor={isLit ? props.color : 'subtle'}
      paddingX={1}
    >
      <Text color={isLit ? props.color : undefined} dimColor={!isLit}>
        {props.isOpen ? '▸ Usage ' : '◂ Usage '}
      </Text>
      <Text bold color={props.color}>
        {props.percent === null ? '—' : `${props.percent}%`}
      </Text>
      {props.running !== undefined && props.running > 0 ? (
        <Text color="claude">{` ⟳${props.running}`}</Text>
      ) : null}
    </Box>
  )
}
