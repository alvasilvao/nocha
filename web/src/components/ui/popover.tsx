// A small card by the button that opened it, in the app's own colours.
import * as React from 'react'
import { Popover as P } from 'radix-ui'
import { cn } from '#/lib/utils'

const Popover = P.Root
const PopoverTrigger = P.Trigger
const PopoverAnchor = P.Anchor

function PopoverContent({ className, sideOffset = 4, ...props }: React.ComponentProps<typeof P.Content>) {
  return (
    <P.Portal>
      <P.Content
        sideOffset={sideOffset}
        collisionPadding={8}
        className={cn(
          'z-50 rounded-lg border bg-popover text-popover-foreground shadow-lg outline-none',
          'data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95',
          className,
        )}
        {...props}
      />
    </P.Portal>
  )
}

export { Popover, PopoverAnchor, PopoverContent, PopoverTrigger }
