// Push notifications: which messages notify, bursts, the payload, and devices that fail or are gone.
// The push service is never called: setSender replaces it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '#/server/db.server'
import { postMessage } from '#/server/messages.server'
import type { Payload, Subscription } from '#/server/push.server'
import { removePasskey } from '#/server/auth.server'
import { checkSubscription, claimSubscription, flushAll, listDevices, saveSubscription, sendTest, setSender, shouldPush } from '#/server/push.server'
import { postTitle } from '#/server/post-title.server'
import { listNotifications } from '#/server/notifications.server'

process.env.VAPID_PUBLIC_KEY = 'test-public'
process.env.VAPID_PRIVATE_KEY = 'test-private'
const at = vi.hoisted(() => ({ address: 'https://nocha.test.ts.net' as string | null }))
vi.mock('#/server/address.server', () => ({ address: () => at.address }))

type Sent = { endpoint: string; payload: Payload; urgency?: string }
let sent: Sent[] = []
let status: Record<string, number> = {}
setSender(async (sub: Subscription, body, options) => {
  sent.push({ endpoint: sub.endpoint, payload: JSON.parse(body), urgency: options.urgency })
  const code = status[sub.endpoint] ?? 201
  if (code >= 400) throw Object.assign(new Error(`HTTP ${code}`), { statusCode: code })
  return { statusCode: code }
}, [0, 0])

const device = (name: string) => ({
  endpoint: `https://web.push.apple.com/${name}`,
  keys: { p256dh: 'BPk-test_key', auth: 'auth_key' },
  label: name,
})

beforeEach(async () => {
  await flushAll()
  sent = []
  status = {}
  db.prepare('DELETE FROM push_subscriptions').run()
  saveSubscription(device('phone'))
})

describe('which messages notify', () => {
  it('a new bot post does, mine and hidden ones do not', () => {
    const bot = postMessage({ channel: 'p-who', body: '# Results' })
    expect(shouldPush(bot)).toBe(true)
    const mine = postMessage({ channel: 'p-who', body: 'note to self', author: 'me' })
    expect(shouldPush(mine)).toBe(false)
    db.prepare('UPDATE messages SET hidden_at = 1 WHERE id = ?').run(bot)
    expect(shouldPush(bot)).toBe(false)
  })

  it('muted channels and channels with 🔔 off do not', () => {
    const a = postMessage({ channel: 'p-muted', body: 'x' })
    db.prepare('UPDATE channels SET muted = 1 WHERE id = ?').run('p-muted')
    expect(shouldPush(a)).toBe(false)
    const b = postMessage({ channel: 'p-off', body: 'x' })
    db.prepare('UPDATE channels SET push = 0 WHERE id = ?').run('p-off')
    expect(shouldPush(b)).toBe(false)
  })

  it('the Journal starts with 🔔 on', () => {
    expect(db.prepare("SELECT push FROM channels WHERE id = 'daily'").pluck().get()).toBe(1)
  })

  it('the same version again sends nothing; a new version sends', async () => {
    postMessage({ channel: 'p-version', body: '# v1', source: 'src', version: '1' })
    await flushAll()
    expect(sent).toHaveLength(1)
    postMessage({ channel: 'p-version', body: '# v1', source: 'src', version: '1' })
    await flushAll()
    expect(sent).toHaveLength(1)
    postMessage({ channel: 'p-version', body: '# v2', source: 'src', version: '2' })
    await flushAll()
    expect(sent).toHaveLength(2)
    expect(sent[1].payload.body).toBe('v2')
  })

  it('a bot reply in a thread does', async () => {
    const top = postMessage({ channel: 'p-thread', body: '# Post' })
    await flushAll()
    sent = []
    postMessage({ channel: 'p-thread', body: 'An answer', threadId: top })
    await flushAll()
    expect(sent).toHaveLength(1)
    expect(sent[0].payload.title).toMatch(/ · replied to you$/)
  })
})

describe('sending', () => {
  it('a burst in one channel is one notification; two channels are two', async () => {
    postMessage({ channel: 'p-burst', body: '# One' })
    postMessage({ channel: 'p-burst', body: '# Two' })
    const last = postMessage({ channel: 'p-burst', body: '# Three' })
    postMessage({ channel: 'p-burst-2', body: '# Other' })
    await flushAll()
    expect(sent).toHaveLength(2)
    const burst = sent.find((s) => s.payload.tag === 'p-burst')!
    expect(burst.payload.body).toBe('3 new · Three')
    expect(burst.payload.url).toBe(`/messages/${last}`)
  })

  it('an alert: what failed is the title, then why, in plain text; urgent', async () => {
    db.prepare("INSERT OR IGNORE INTO channels (id, name, icon, label, created_at) VALUES ('alerts', 'alerts', '🚨', 'Alerts', 0)").run()
    postMessage({ channel: 'alerts', body: '# nocha-sync failed\n\nsee [the journal](https://x.example)' })
    await flushAll()
    expect(sent[0].payload).toMatchObject({ title: '🚨 nocha-sync failed', body: 'see the journal', tag: 'alerts' })
    expect(sent[0].urgency).toBe('high')
    expect(typeof sent[0].payload.unread).toBe('number')
  })

  it('every device gets it; a gone one (410) is removed, a failing one kept with its error', async () => {
    saveSubscription(device('laptop'))
    saveSubscription(device('old'))
    status['https://web.push.apple.com/old'] = 410
    status['https://web.push.apple.com/laptop'] = 500
    postMessage({ channel: 'p-devices', body: '# Hi' })
    await flushAll()
    expect(sent.map((s) => s.endpoint).sort()).toEqual([
      // A 500: tried three times, then kept with its error.
      'https://web.push.apple.com/laptop',
      'https://web.push.apple.com/laptop',
      'https://web.push.apple.com/laptop',
      'https://web.push.apple.com/old', // a 410 is final: once
      'https://web.push.apple.com/phone',
    ])
    const devices = listDevices()
    expect(devices.map((d) => d.label).sort()).toEqual(['laptop', 'phone'])
    expect(devices.find((d) => d.label === 'laptop')!.lastError).toMatch(/500/)
    expect(devices.find((d) => d.label === 'phone')!.lastOkAt).toBeTruthy()
  })
})

describe('a push service that fails for a moment', () => {
  it('gets another try, and the notification gets there', async () => {
    let calls = 0
    setSender(async (sub, body) => {
      calls++
      if (calls === 1) throw Object.assign(new Error('HTTP 503'), { statusCode: 503 })
      sent.push({ endpoint: sub.endpoint, payload: JSON.parse(body) })
      return { statusCode: 201 }
    }, [0, 0])
    for (const d of listDevices()) if (d.label !== 'phone') db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(d.endpoint)
    postMessage({ channel: 'p-retry', body: '# Hi' })
    await flushAll()
    expect(sent.map((s) => s.endpoint)).toEqual(['https://web.push.apple.com/phone'])
    expect(listDevices().find((d) => d.label === 'phone')!.lastError).toBeFalsy()
  })
})

describe('quiet hours', () => {
  const setQuiet = (from: string, to: string) => {
    const put = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    put.run('quietFrom', from)
    put.run('quietTo', to)
  }
  afterEach(() => {
    setQuiet('', '')
    vi.useRealTimers()
  })

  it('posts in quiet hours send nothing; #alerts still does; outside them posts send', async () => {
    db.prepare("INSERT OR IGNORE INTO channels (id, name, icon, label, created_at) VALUES ('alerts', 'alerts', '🚨', 'Alerts', 0)").run()
    setQuiet('22:00', '07:00')
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 15, 23, 30))
    postMessage({ channel: 'p-quiet', body: '# Late' })
    postMessage({ channel: 'alerts', body: '# Broke' })
    await flushAll()
    expect(sent.map((s) => s.payload.tag)).toEqual(['alerts'])
    vi.setSystemTime(new Date(2026, 11, 16, 7, 0))
    postMessage({ channel: 'p-quiet', body: '# Morning' })
    await flushAll()
    expect(sent.map((s) => s.payload.tag)).toEqual(['alerts', 'p-quiet'])
  })
})

describe('a signed-in iPhone', () => {
  // As it reaches the push service, with the fields WebKit's parser looks at.
  type Wire = Payload & { web_push?: number; app_badge?: number; mutable?: boolean; notification?: Record<string, unknown> }
  const wire = (name: string) => sent.find((s) => s.endpoint.endsWith(`/${name}`))!.payload as Wire
  const signedIn = (name: string, endpoint?: string) => {
    db.pragma('foreign_keys = OFF') // a sign-in without the passkey it came from
    db.prepare("INSERT OR REPLACE INTO sessions (token_hash, passkey_id, created_at, last_seen_at, expires_at) VALUES ('in', 'none', 0, 0, ?)").run(Date.now() + 1e9)
    db.pragma('foreign_keys = ON')
    saveSubscription({ ...device(name), ...(endpoint && { endpoint }) }, 'in')
  }
  beforeEach(() => {
    setSender(async (sub, body) => {
      sent.push({ endpoint: sub.endpoint, payload: JSON.parse(body) })
      return { statusCode: 201 }
    })
  })
  afterEach(() => void (at.address = 'https://nocha.test.ts.net'))

  it('is told where a tap goes, in full, for the system to open', async () => {
    signedIn('iphone')
    signedIn('android', 'https://fcm.googleapis.com/fcm/send/android')
    const id = postMessage({ channel: 'p-apple', body: '# Hi' })
    await flushAll()
    const p = wire('iphone')
    expect(p).toMatchObject({ web_push: 8030, app_badge: p.unread, url: `/messages/${id}` })
    // Nothing else in it: one bad field, such as a relative icon, and iOS ignores the lot.
    expect(p.notification).toEqual({ title: p.title, body: 'Hi', tag: 'p-apple', navigate: `https://nocha.test.ts.net/messages/${id}` })
    expect(p.mutable).toBeUndefined()
    // Not other browsers, nor this computer (at localhost, maybe).
    expect(wire('android').web_push).toBeUndefined()
    expect(wire('phone').web_push).toBeUndefined()
  })

  it('gets it the old way while Nocha has no address', async () => {
    at.address = null
    signedIn('iphone')
    postMessage({ channel: 'p-apple-2', body: '# Hi' })
    await flushAll()
    expect(wire('iphone').web_push).toBeUndefined()
  })
})

describe('payload size', () => {
  it('a very long channel label is clipped, and the topic is a hash, not the channel id', async () => {
    let topic: string | undefined
    setSender(async (sub, body, options) => {
      sent.push({ endpoint: sub.endpoint, payload: JSON.parse(body), urgency: options.urgency })
      topic = options.topic
      return { statusCode: 201 }
    })
    postMessage({ channel: 'p-long', body: '# Hi', channelInfo: { label: 'L'.repeat(5000) } })
    await flushAll()
    expect(sent[0].payload.title.length).toBeLessThanOrEqual(90)
    expect(JSON.stringify(sent[0].payload).length).toBeLessThan(1000)
    expect(topic).toMatch(/^[A-Za-z0-9_-]{16}$/)
    expect(topic).not.toContain('p-long')
  })
})

describe('subscriptions', () => {
  it('saving the same endpoint twice keeps one', () => {
    saveSubscription(device('phone'))
    expect(listDevices()).toHaveLength(1)
  })

  it('refuses what is not a subscription', () => {
    expect(() => checkSubscription({ endpoint: 'http://push.example/x', keys: { p256dh: 'a', auth: 'b' } })).toThrow()
    expect(() => checkSubscription({ endpoint: 'https://web.push.apple.com/x', keys: { p256dh: 'a b', auth: 'b' } })).toThrow()
    expect(() => checkSubscription({ endpoint: 'nope' })).toThrow()
    // Only the browsers' push services: not other machines.
    for (const endpoint of ['https://127.0.0.1/x', 'https://evil.example/x', 'https://web.push.apple.com.evil.example/x',
      'https://web.push.apple.com:8443/x', 'https://nocha.tailnet-example.ts.net/api/post'])
      expect(() => checkSubscription({ endpoint, keys: { p256dh: 'abc', auth: 'def' } })).toThrow()
    for (const endpoint of ['https://web.push.apple.com/x', 'https://fcm.googleapis.com/fcm/send/x',
      'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://wns2-db5p.notify.windows.com/w/?token=x'])
      expect(checkSubscription({ endpoint, keys: { p256dh: 'abc', auth: 'def' } }).endpoint).toBe(endpoint)
    expect(() => checkSubscription(null)).toThrow()
  })
})

describe('notification text', () => {
  const t = (md: string, icon: string, label: string) => postTitle(md, { icon, label })

  it('a digest headed by its channel and date shows its summary line', () => {
    const md = '# ⚽ Football — Monday 14 December\n*A quiet Monday with two big clubs upset.*\n\n### 1 · Juventus 1–2 Monza'
    expect(t(md, '⚽', 'Football')).toBe('A quiet Monday with two big clubs upset.')
    const iso = '# 📰 Stockholm — Tuesday 2026-12-15\n*Sleet turning to rain today.*\n\n## Weather'
    expect(t(iso, '📰', 'Stockholm')).toBe('Sleet turning to rain today.')
  })

  it('a digest with no summary shows the first line of text', () => {
    expect(t('# 📰 Stockholm — Sunday 2026-12-13\n\n## Weather\n🌡️ Today: −3 °C', '📰', 'Stockholm')).toBe('🌡️ Today: −3 °C')
  })

  it('a titled post keeps its title, without the channel emoji or the date', () => {
    const md = '# 🧘 The hip hinge: who moves first — Tuesday 2026-12-15\n*After this you know.*'
    expect(t(md, '🧘', 'Yoga')).toBe('The hip hinge: who moves first')
  })

  it('an alert keeps what failed, without the time', () => {
    const md = '# 🚨 🍼 Raising our daughter failed — Tue 15 Dec 12:00\n*`job.service`: exit 1*'
    expect(t(md, '🚨', 'Alerts')).toBe('🍼 Raising our daughter failed')
  })

  it('leaves words that only start like the channel name or a weekday', () => {
    expect(t('# Footballers — Monza win', '⚽', 'Football')).toBe('Footballers — Monza win')
    expect(t('# Football highlights — Friday', '⚽', 'Football')).toBe('Football highlights')
    expect(t('Right, it is not the World Championships.', '🚴', 'Cycling')).toBe('Right, it is not the World Championships.')
  })
})

describe('each kind says what it is', () => {
  beforeEach(() => db.prepare('DELETE FROM notifications').run())
  const last = () => sent.map((s) => [s.payload.title, s.payload.body])

  it('a DM’s answer is its agent’s; a thread’s says it replied to you; neither is on Reminders', async () => {
    const dm = postMessage({ channel: 'dm-tutor', body: 'Is it right?', author: 'me', channelInfo: { icon: '🎓', label: 'Tutor' } })
    postMessage({ channel: 'dm-tutor', body: 'Yes, it is.', threadId: dm })
    const top = postMessage({ channel: 'p-foot', body: '# Matches', channelInfo: { icon: '⚽', label: 'Football' } })
    await flushAll()
    postMessage({ channel: 'p-foot', body: 'They play on Sunday.', threadId: top })
    await flushAll()
    expect(last()).toEqual([
      ['🎓 Tutor', 'Yes, it is.'],
      ['⚽ Football', 'Matches'],
      ['⚽ Football · replied to you', 'They play on Sunday.'],
    ])
    expect(sent.every((s) => s.payload.nid === undefined)).toBe(true)
    expect(listNotifications()).toEqual([])
  })

  it('one per thread in a burst, counting what’s unread in it, each with a tag of its own', async () => {
    const a = postMessage({ channel: 'p-burst2', body: '# A' })
    const b = postMessage({ channel: 'p-burst2', body: '# B' })
    await flushAll()
    sent = []
    postMessage({ channel: 'p-burst2', body: 'one', threadId: a })
    postMessage({ channel: 'p-burst2', body: 'two', threadId: a })
    postMessage({ channel: 'p-burst2', body: 'other', threadId: b })
    postMessage({ channel: 'p-burst2', body: '# New post' })
    await flushAll()
    expect(sent.map((s) => [s.payload.tag, s.payload.body])).toEqual([
      ['p-burst2', 'New post'],
      [`p-burst2:thread:${a}`, '2 new · two'],
      [`p-burst2:thread:${b}`, 'other'],
    ])
    sent = []
    postMessage({ channel: 'p-burst2', body: 'three', threadId: a })
    await flushAll()
    expect(sent.map((s) => s.payload.body)).toEqual(['3 new · three'])
  })
})

describe('notifications go only to devices let in', () => {
  const sent: string[] = []
  const session = (h: string, expires = Date.now() + 60_000) => {
    db.prepare("INSERT OR IGNORE INTO passkeys (id, public_key, counter, transports, rp_id, name, created_at) VALUES ('pk', x'00', 0, '[]', 'x.ts.net', 'iPhone', 0)").run()
    db.prepare('INSERT INTO sessions (token_hash, passkey_id, created_at, last_seen_at, expires_at) VALUES (?, ?, 0, 0, ?)').run(h, 'pk', expires)
  }
  const reach = async () => {
    sent.length = 0
    await sendTest()
    return sent.sort()
  }

  it('stops with the sign-in, and comes back with a new one', async () => {
    db.exec('DELETE FROM push_subscriptions; DELETE FROM sessions; DELETE FROM passkeys')
    setSender(async (s) => {
      sent.push(s.endpoint.split('/').at(-1)!)
      return { statusCode: 201, body: '', headers: {} }
    })
    saveSubscription(device('here'))
    session('a')
    saveSubscription(device('phone'), 'a')
    session('gone', Date.now() - 1)
    saveSubscription(device('expired'), 'gone')
    saveSubscription(device('from-before'), '')
    expect(await reach()).toEqual(['here', 'phone'])
    expect(listDevices().map((d) => d.label).sort()).toEqual(['here', 'phone'])

    db.exec("DELETE FROM sessions WHERE token_hash = 'a'") // signed out
    expect(await reach()).toEqual(['here'])
    session('b')
    expect(claimSubscription(device('phone').endpoint, 'b')).toBe(true) // signed in again, opened
    expect(await reach()).toEqual(['here', 'phone'])

    removePasskey('pk')
    expect(await reach()).toEqual(['here'])
    expect(claimSubscription(device('phone').endpoint, null)).toBe(false) // removed: turns itself off
  })
})
