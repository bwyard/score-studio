/** Text on a tint of its own colour. The colour itself is too close to that, so it is mixed with the colour of text. */
export const STATUS_TEXT = {
  destructive: 'text-[color-mix(in_oklab,var(--color-destructive)_45%,var(--color-foreground))]',
} as const
