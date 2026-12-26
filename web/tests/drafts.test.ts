// Drafts: a reply typed in a thread and not sent, kept in Nocha for every device.
import { describe, expect, it } from 'vitest'
import { bus } from '#/server/bus.server'
import { db } from '#/server/db.server'
import { clearDraft, draftCount, draftOf, listDrafts, removeDrafts, restoreDrafts, saveDraft } from '#/server/drafts.server'
import { postMessage } from '#/server/messages.server'
import { sendReply } from '#/server/thread-actions.server'
import { vault } from './helpers'

const changes = (f: () => void) => {
  let n = 0
  const on = () => n++
  bus.on('change', on)
  try {
    f()
  } finally {
    bus.off('change', on)
  }
  return n
}

describe('drafts', () => {
  it('saves, replaces and removes a draft; pages hear only when it comes or goes', () => {
    vault({})
    const post = postMessage({ channel: 'd-basic', body: '# A post', channelInfo: { label: 'd' } })
    expect(changes(() => saveDraft(post, 'Hel'))).toBe(1)
    expect(changes(() => saveDraft(post, 'Hello'))).toBe(0)
    expect(draftOf(post)?.body).toBe('Hello')
    expect(draftCount()).toBe(1)
    expect(listDrafts()).toMatchObject([{ postId: post, body: 'Hello', channel: { id: 'd-basic' } }])
    expect(changes(() => saveDraft(post, '   '))).toBe(1)
    expect(draftOf(post)).toBeNull()
    expect(draftCount()).toBe(0)
  })

  it('sending the reply removes it (clearDraft)', () => {
    const post = postMessage({ channel: 'd-send', body: '# A post', channelInfo: { label: 'd' } })
    saveDraft(post, 'About to send')
    expect(clearDraft(post)).toBe(true)
    expect(draftOf(post)).toBeNull()
  })

  it('refuses a reply, a hidden post and one too long; leaves out a hidden post’s draft', () => {
    const post = postMessage({ channel: 'd-refuse', body: '# A post', channelInfo: { label: 'd' } })
    const reply = postMessage({ channel: 'd-refuse', body: 'mine', author: 'me', threadId: post })
    expect(() => saveDraft(reply, 'x')).toThrow('A reply has no thread')
    expect(() => saveDraft(post, 'x'.repeat(20_001))).toThrow('Too long')
    expect(() => saveDraft(999_999, 'x')).toThrow('That post is gone')
    saveDraft(post, 'Kept')
    const before = draftCount()
    db.prepare('UPDATE messages SET hidden_at = ? WHERE id = ?').run(Date.now(), post)
    expect(draftCount()).toBe(before - 1)
    expect(listDrafts().some((d) => d.postId === post)).toBe(false)
    expect(() => saveDraft(post, 'more')).toThrow('That post is gone')
  })

  it('follows the post to a new version, also when saved under the old id', () => {
    vault({})
    const v1 = postMessage({ channel: 'd-ver', body: '# v1', note: 'day', source: 's', version: '1', channelInfo: { label: 'd' } })
    saveDraft(v1, 'Typed on v1')
    const v2 = postMessage({ channel: 'd-ver', body: '# v2', note: 'day', source: 's', version: '2' })
    expect(v2).not.toBe(v1)
    expect(draftOf(v2)?.body).toBe('Typed on v1')
    // A reply box still open on v1 keeps saving under the old id.
    expect(saveDraft(v1, 'Still typing')).toBe(v2)
    expect(draftOf(v2)?.body).toBe('Still typing')
    expect(draftOf(v1)?.body).toBe('Still typing')
  })

  it('a reply written to the old version goes to the new one, and its draft goes', async () => {
    const v1 = postMessage({ channel: 'd-sent', body: '# v1', note: 'day', source: 's2', version: '1', channelInfo: { label: 'd' } })
    saveDraft(v1, 'Typed on v1')
    const v2 = postMessage({ channel: 'd-sent', body: '# v2', note: 'day', source: 's2', version: '2' })
    const { id } = await sendReply(v1, 'Typed on v1')
    expect(db.prepare('SELECT thread_id FROM messages WHERE id = ?').pluck().get(id)).toBe(v2)
    expect(draftOf(v2)).toBeNull()
  })

  it('deletes one draft or all of them, and Undo puts them back as they were', () => {
    db.prepare('DELETE FROM drafts').run()
    const a = postMessage({ channel: 'd-del', body: '# A', channelInfo: { label: 'd' } })
    const b = postMessage({ channel: 'd-del2', body: '# B', channelInfo: { label: 'd' } })
    saveDraft(a, 'Draft A')
    saveDraft(b, 'Draft B')
    const atA = draftOf(a)!.updatedAt

    let gone: ReturnType<typeof removeDrafts> = []
    expect(changes(() => (gone = removeDrafts([a])))).toBe(1)
    expect(gone).toEqual([{ postId: a, body: 'Draft A', updatedAt: atA }])
    expect(draftOf(a)).toBeNull()
    expect(draftOf(b)?.body).toBe('Draft B')
    expect(removeDrafts([a])).toEqual([])

    expect(restoreDrafts(gone)).toBe(1)
    expect(draftOf(a)).toEqual({ body: 'Draft A', updatedAt: atA })

    // Delete all: both channels hear of it.
    expect(changes(() => (gone = removeDrafts()))).toBe(2)
    expect(gone).toHaveLength(2)
    expect(draftCount()).toBe(0)

    // Typed again meanwhile: Undo keeps the newer draft.
    saveDraft(b, 'Newer B')
    expect(restoreDrafts(gone)).toBe(1)
    expect(draftOf(a)?.body).toBe('Draft A')
    expect(draftOf(b)?.body).toBe('Newer B')
  })

  it('Undo skips a post hidden meanwhile', () => {
    const post = postMessage({ channel: 'd-undo-hidden', body: '# A', channelInfo: { label: 'd' } })
    saveDraft(post, 'Kept')
    const gone = removeDrafts([post])
    db.prepare('UPDATE messages SET hidden_at = ? WHERE id = ?').run(Date.now(), post)
    expect(restoreDrafts(gone)).toBe(0)
    expect(draftOf(post)).toBeNull()
  })
})
