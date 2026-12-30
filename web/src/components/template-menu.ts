// /template in a note: the notes in the templates' folder (server/note-templates.server.ts), and the one picked put in it.
import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete'
import type { EditorView } from '@codemirror/view'
import { toast } from 'sonner'
import { frontmatterEnd } from '#/components/frontmatter'
import { getNoteTemplates, getTemplateText } from '#/functions/notes'
import { insertTemplate } from '#/lib/insert-template'
import { failed } from '#/lib/notice'

async function put(view: EditorView, template: string, note: string) {
  try {
    const r = await getTemplateText({ data: { template, note } })
    // Closed meanwhile.
    if (!view.dom.isConnected) return
    if (!r.ok) return void toast.error(r.error)
    const { changes, cursor } = insertTemplate(view.state.doc.toString(), view.state.selection.main.head, r.text)
    view.dispatch({ changes, selection: { anchor: cursor }, userEvent: 'input.template', scrollIntoView: true })
  } catch (e) {
    failed(e)
  }
}

/** After "/template " (editor-actions.ts writes it): their names. Picking one takes the typed words out. */
export function templateCompletion(note: () => string) {
  return async (ctx: CompletionContext): Promise<CompletionResult | null> => {
    const m = ctx.matchBefore(/(?:^|\s)\/template [^\n]*$/i)
    if (!m || ctx.pos <= frontmatterEnd(ctx.state.doc)) return null
    const slash = m.from + m.text.search(/\/template /i)
    const from = slash + '/template '.length
    let found
    try {
      found = await getNoteTemplates()
    } catch (e) {
      failed(e)
      return null
    }
    const clear = (view: EditorView, to: number) => view.dispatch({ changes: { from: slash, to }, selection: { anchor: slash }, userEvent: 'input.complete' })
    if (!found.templates.length)
      return { from, filter: false, options: [{ label: 'No templates yet', type: 'template', detail: `Notes in ${found.folder}/ show here`, apply: (view, _c, _from, to) => clear(view, to) }] }
    return {
      from,
      validFor: /^[^\n]*$/,
      options: found.templates.map((t): Completion => ({
        label: t.title,
        type: 'template',
        detail: t.folder || undefined,
        apply: (view, _c, _from, to) => {
          clear(view, to)
          void put(view, t.id, note())
        },
      })),
    }
  }
}
