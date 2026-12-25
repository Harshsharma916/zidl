import { describe, it, expect, vi } from 'vitest'
import { useState, type ComponentProps } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Composer from '../components/DevScribePanel/modules/Chat/Composer'

const IMAGE = { dataUrl: 'data:image/png;base64,AAAA' }

function Box(props: Partial<ComponentProps<typeof Composer>>) {
  const [value, setValue] = useState('')
  return (
    <Composer
      chipLabel={null}
      onClearChip={() => {}}
      disabled={false}
      running={false}
      value={value}
      onChange={setValue}
      onSend={() => {}}
      onStop={() => {}}
      {...props}
    />
  )
}

describe('composer screenshots', () => {
  it('offers the camera and arms it', async () => {
    const onScreenshot = vi.fn()
    render(<Box onScreenshot={onScreenshot} />)
    await userEvent.click(screen.getByRole('button', { name: 'Screenshot an area' }))
    expect(onScreenshot).toHaveBeenCalled()
  })

  it('shows the waiting screenshot, removable', async () => {
    const onClearImage = vi.fn()
    render(<Box image={IMAGE} onClearImage={onClearImage} />)
    expect(screen.getByAltText('Screenshot to send')).toHaveAttribute('src', IMAGE.dataUrl)
    await userEvent.click(screen.getByRole('button', { name: 'Remove screenshot' }))
    expect(onClearImage).toHaveBeenCalled()
  })

  it('sends a screenshot with no words, saying what it is', async () => {
    const onSend = vi.fn()
    render(<Box image={IMAGE} onSend={onSend} />)
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(onSend).toHaveBeenCalledWith('See the screenshot.')
  })

  it('disables the camera, and Send for a waiting screenshot, when the model cannot see it', async () => {
    const onSend = vi.fn()
    render(<Box image={IMAGE} onSend={onSend} onScreenshot={vi.fn()} screenshotBlocked="This model can't see images" />)
    expect(screen.getByRole('button', { name: 'Screenshot an area' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
    expect(screen.getByTestId('zidl-chat-image')).toHaveAttribute('title', "This model can't see images")
  })
})
