import { cn } from '@/lib/utils'

describe('cn', () => {
  it('lets the later tailwind class win', () => {
    expect(cn('p-2', 'p-4')).toBe('p-4')
  })

  it('drops falsy values', () => {
    expect(cn('a', false && 'b', 'c')).toBe('a c')
  })
})
