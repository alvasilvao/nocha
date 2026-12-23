// The Journal: the daily notes' channel, once #daily. Its id stays 'daily' (jobs post to it).
import { describe, expect, it } from 'vitest'

const { postMessage } = await import('#/server/messages.server')
const { stmt } = await import('#/server/db.server')

describe('the Journal', () => {
  it('is the daily channel, by its new name', () => {
    expect(stmt("SELECT name, label FROM channels WHERE id = 'daily'").get()).toEqual({ name: 'journal', label: 'Journal' })
  })

  it('takes posts sent to either name', () => {
    postMessage({ channel: 'journal', body: 'one' })
    postMessage({ channel: 'daily', body: 'two' })
    expect(stmt("SELECT count(*) FROM messages WHERE channel_id = 'daily'", true).get()).toBe(2)
    expect(stmt("SELECT count(*) FROM channels WHERE id = 'journal'", true).get()).toBe(0)
  })
})
