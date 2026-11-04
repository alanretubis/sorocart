import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'

function renderSelect(onValueChange: (v: string) => void) {
  render(
    <Select onValueChange={onValueChange}>
      <SelectTrigger aria-label="Fruit">
        <SelectValue placeholder="Pick" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="apple">Apple</SelectItem>
        <SelectItem value="pear">Pear</SelectItem>
      </SelectContent>
    </Select>
  )
}

describe('Select', () => {
  it('opens with a click and selects an option', async () => {
    const user = userEvent.setup()
    const onValueChange = jest.fn()
    renderSelect(onValueChange)
    await user.click(screen.getByRole('combobox', { name: 'Fruit' }))
    await user.click(await screen.findByRole('option', { name: 'Pear' }))
    expect(onValueChange).toHaveBeenCalledWith('pear')
  })

  it('opens with keyboard Enter and selects with the keyboard', async () => {
    const user = userEvent.setup()
    const onValueChange = jest.fn()
    renderSelect(onValueChange)
    screen.getByRole('combobox', { name: 'Fruit' }).focus()
    await user.keyboard('{Enter}')
    expect(await screen.findByRole('option', { name: 'Apple' })).toBeInTheDocument()
    await user.keyboard('{ArrowDown}{Enter}')
    expect(onValueChange).toHaveBeenCalledTimes(1)
  })
})

describe('AlertDialog', () => {
  function setup(onAction: () => void) {
    render(
      <AlertDialog>
        <AlertDialogTrigger>Open</AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogTitle>Sure?</AlertDialogTitle>
          <AlertDialogDescription>This cannot be undone.</AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={onAction}>Confirm</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    )
  }

  it('opens and closes on Escape', async () => {
    const user = userEvent.setup()
    setup(jest.fn())
    await user.click(screen.getByText('Open'))
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('Cancel closes without calling the action', async () => {
    const user = userEvent.setup()
    const onAction = jest.fn()
    setup(onAction)
    await user.click(screen.getByText('Open'))
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(onAction).not.toHaveBeenCalled()
  })

  it('Action calls the handler and closes', async () => {
    const user = userEvent.setup()
    const onAction = jest.fn()
    setup(onAction)
    await user.click(screen.getByText('Open'))
    await user.click(screen.getByRole('button', { name: 'Confirm' }))
    expect(onAction).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })
})

describe('Switch', () => {
  it('toggles with Space', async () => {
    const user = userEvent.setup()
    const onCheckedChange = jest.fn()
    render(<Switch aria-label="Enabled" onCheckedChange={onCheckedChange} />)
    const sw = screen.getByRole('switch', { name: 'Enabled' })
    sw.focus()
    await user.keyboard(' ')
    expect(onCheckedChange).toHaveBeenCalledWith(true)
    expect(sw).toBeChecked()
  })
})

describe('Button', () => {
  it('renders disabled', () => {
    render(<Button disabled>Save</Button>)
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  })
})

describe('primary token', () => {
  it('default Button and checked Switch use the primary token', () => {
    render(
      <>
        <Button>Go</Button>
        <Switch aria-label="s" />
      </>
    )
    expect(screen.getByRole('button', { name: 'Go' })).toHaveClass('bg-primary')
    expect(screen.getByRole('switch', { name: 's' }).className).toContain('data-[state=checked]:bg-primary')
  })
})
