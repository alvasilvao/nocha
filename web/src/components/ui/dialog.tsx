import * as React from "react"
import { XIcon } from "lucide-react"
import { Dialog as DialogPrimitive } from "radix-ui"
import { cn } from "#/lib/utils"

function Dialog({ ...props }: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

function DialogTrigger({ ...props }: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({ ...props }: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({ ...props }: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0",
        className
      )}
      {...props}
    />
  )
}

// Where a dialog sits. center: in the middle (the stock look). top: near the top, clear of the phone's
// keyboard, for one you type into. sheet: up from the bottom on a phone (the thumb's reach, with a handle
// to drag it away), a card in the middle on a wider screen. The phone layout is below `md`
// (lib/viewport.ts isNarrow), so that is where a sheet starts.
const VARIANTS = {
  center:
    "top-[50%] left-[50%] w-full max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] rounded-lg data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 sm:max-w-lg",
  top: "top-[calc(env(safe-area-inset-top)+1rem)] left-[50%] w-full max-w-[calc(100%-2rem)] translate-x-[-50%] rounded-lg data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 sm:max-w-lg md:top-[12%]",
  sheet:
    "max-h-[90dvh] w-full overflow-y-auto overscroll-contain " +
    "max-md:inset-x-0 max-md:bottom-0 max-md:rounded-t-2xl max-md:border-x-0 max-md:border-b-0 max-md:pb-[calc(env(safe-area-inset-bottom)+1rem)] max-md:data-[state=open]:slide-in-from-bottom max-md:data-[state=closed]:slide-out-to-bottom " +
    "md:top-[50%] md:left-[50%] md:max-w-md md:translate-x-[-50%] md:translate-y-[-50%] md:rounded-lg md:data-[state=closed]:zoom-out-95 md:data-[state=open]:zoom-in-95",
} as const

function DialogContent({
  className,
  children,
  showCloseButton = true,
  variant = "center",
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & { showCloseButton?: boolean; variant?: keyof typeof VARIANTS }) {
  return (
    <DialogPortal data-slot="dialog-portal">
      <DialogOverlay />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        data-variant={variant}
        className={cn(
          "fixed z-50 grid gap-4 border bg-background p-6 shadow-lg duration-200 outline-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0",
          VARIANTS[variant],
          className
        )}
        {...props}
      >
        {variant === "sheet" && <SheetHandle />}
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="dialog-close"
            // 44px to the finger, the ✕ itself as small as ever.
            className="absolute top-1 right-1 grid size-11 place-items-center rounded-md opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"
          >
            <XIcon />
            <span className="sr-only">Close</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPortal>
  )
}

/** A sheet's handle (phone only): drag it down to close the sheet, or flick it. */
function SheetHandle() {
  const drag = React.useRef<{ y: number; t: number } | null>(null)
  const close = React.useRef<HTMLButtonElement>(null)
  const sheet = (el: HTMLElement) => el.closest<HTMLElement>('[data-slot="dialog-content"]')
  const end = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const d = drag.current
    drag.current = null
    const s = sheet(e.currentTarget)
    if (!d || !s) return
    const dy = e.clientY - d.y
    const flick = dy / Math.max(1, e.timeStamp - d.t) > 0.5
    s.style.transition = ""
    if (!cancelled && (dy > 80 || (flick && dy > 20))) {
      // Left where the finger put it: the closing slide carries on from there.
      close.current?.click()
    } else s.style.transform = ""
  }
  return (
    <>
      <div
        aria-hidden
        className="-mb-1 flex h-5 shrink-0 cursor-grab touch-none items-center justify-center md:hidden"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = { y: e.clientY, t: e.timeStamp }
          const s = sheet(e.currentTarget)
          if (s) s.style.transition = "none"
        }}
        onPointerMove={(e) => {
          const s = sheet(e.currentTarget)
          if (drag.current && s) s.style.transform = `translateY(${Math.max(0, e.clientY - drag.current.y)}px)`
        }}
        onPointerUp={(e) => end(e, false)}
        onPointerCancel={(e) => end(e, true)}
      >
        <div className="h-1 w-10 rounded-full bg-muted-foreground/30" />
      </div>
      <DialogPrimitive.Close ref={close} tabIndex={-1} aria-hidden className="hidden" />
    </>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div data-slot="dialog-header" className={cn("flex flex-col gap-2 text-center sm:text-left", className)} {...props} />
  )
}

function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn("flex flex-col-reverse gap-2 sm:flex-row sm:justify-end", className)}
      {...props}
    />
  )
}

function DialogTitle({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("text-base leading-snug font-semibold", className)}
      {...props}
    />
  )
}

function DialogDescription({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}
