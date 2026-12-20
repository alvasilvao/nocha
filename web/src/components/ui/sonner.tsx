import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react"
import { Toaster as Sonner, type ToasterProps } from "sonner"

// Nocha has no next-themes: the caller passes the mode from Settings (light | dark | system).
// Sonner's own stylesheet uses attribute selectors, so the classes below win with `!`. They use the
// theme's tokens only (font, surface, primary, status colours), so toasts follow the chosen style.
const Toaster = ({ theme = "system", ...props }: ToasterProps) => {
  return (
    <Sonner
      theme={theme}
      className="toaster group"
      closeButton
      icons={{
        success: <CircleCheckIcon className="size-[18px]" />,
        info: <InfoIcon className="size-[18px]" />,
        warning: <TriangleAlertIcon className="size-[18px]" />,
        error: <OctagonXIcon className="size-[18px]" />,
        loading: <Loader2Icon className="size-[18px] animate-spin" />,
      }}
      toastOptions={{
        classNames: {
          // Icon and text top-aligned; room on the right for the close X inside the card.
          toast:
            "font-sans! items-start! gap-3! py-3! pl-3.5! pr-10! text-[15px]! rounded-xl! shadow-[0_8px_24px_-6px_rgb(0_0_0/0.18),0_2px_6px_-2px_rgb(0_0_0/0.08)]!",
          title: "font-semibold! leading-snug!",
          description: "text-muted-foreground! text-sm! leading-snug! line-clamp-2",
          // Emoji or svg, the size of the title's first line.
          icon: "size-5! m-0! mt-px! justify-center! text-base! leading-none! text-muted-foreground",
          actionButton:
            "self-center! ml-0! h-8! px-2.5! rounded-md! text-sm! font-semibold! bg-transparent! text-primary! hover:bg-primary/10! transition-colors!",
          cancelButton:
            "self-center! -mr-1! h-8! px-2.5! rounded-md! text-sm! font-medium! bg-transparent! text-muted-foreground! hover:bg-muted! hover:text-foreground! transition-colors!",
          closeButton:
            "left-auto! right-2! top-2! transform-none! size-6! rounded-md! border-0! bg-transparent! text-muted-foreground! hover:bg-muted! hover:text-foreground!",
          success: "[&_[data-icon]]:text-success!",
          warning: "[&_[data-icon]]:text-warning!",
          error: "border-destructive/40! [&_[data-icon]]:text-destructive!",
        },
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius)",
        } as React.CSSProperties
      }
      {...props}
    />
  )
}

export { Toaster }
