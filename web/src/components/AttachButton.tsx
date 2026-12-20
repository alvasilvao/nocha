// 📎: pick pictures or files to add (on a phone: Photos, the camera or Files). They go in the vault's
// attachments folder and `![[name]]` goes in the text (lib/upload.ts). On a computer, pasting or
// dropping works too.
import { Paperclip } from 'lucide-react'
import { useRef } from 'react'
import { Button } from '#/components/ui/button'

export function AttachButton({ onFiles, size = 'icon-sm' }: { onFiles: (files: File[]) => void; size?: 'icon' | 'icon-sm' }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <Button
        size={size}
        variant="ghost"
        aria-label="Add a picture or file"
        title="Add a picture or file (or paste or drop one)"
        // Keeps the focus (and the cursor) where it is.
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => input.current?.click()}
      >
        <Paperclip />
      </Button>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])]
          e.target.value = ''
          if (files.length) onFiles(files)
        }}
      />
    </>
  )
}
