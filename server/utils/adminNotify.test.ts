import { describe, expect, it } from 'vitest'
import { adminNoticeMessage, adminNoticeRecipients, claimNeedsAdminEmail } from './adminNotify'

describe('claimNeedsAdminEmail', () => {
  it('emails admins when a claim or reclaim first arrives', () => {
    expect(claimNeedsAdminEmail('claim', null)).toBe(true)
    expect(claimNeedsAdminEmail('reclaim', null)).toBe(true)
  })

  it('emails again when a decided claim comes back to the queue', () => {
    expect(claimNeedsAdminEmail('claim', 'rejected')).toBe(true)
    expect(claimNeedsAdminEmail('claim', 'info_required')).toBe(true)
    expect(claimNeedsAdminEmail('reclaim', 'approved')).toBe(true)
  })

  it('stays quiet for a join, and for a claim that is already waiting', () => {
    expect(claimNeedsAdminEmail('join', null)).toBe(false)
    expect(claimNeedsAdminEmail('join', 'rejected')).toBe(false)
    expect(claimNeedsAdminEmail('claim', 'pending')).toBe(false)
    expect(claimNeedsAdminEmail('reclaim', 'pending')).toBe(false)
  })
})

describe('adminNoticeRecipients', () => {
  const rows = [
    { id: 'a', email: 'alex@wedance.vip', isAdmin: true },
    { id: 'b', email: '  ', isAdmin: true },
    { id: 'c', email: 'pat@example.com', isAdmin: false },
    { id: 'd', email: 'Alex@wedance.vip', isAdmin: true },
    { id: 'e', email: null, isAdmin: true },
    { id: 'f', email: 'sam@wedance.vip', isAdmin: true },
  ]

  it('emails each admin address once, and not the person who just submitted', () => {
    expect(adminNoticeRecipients(rows, 'f')).toEqual([
      { id: 'a', email: 'alex@wedance.vip' },
    ])
  })

  it('still emails every admin when the submitter is not an admin', () => {
    expect(adminNoticeRecipients(rows, null).map(r => r.email)).toEqual([
      'alex@wedance.vip',
      'sam@wedance.vip',
    ])
    expect(adminNoticeRecipients(rows, 'c').map(r => r.id)).toEqual(['a', 'f'])
  })
})

describe('adminNoticeMessage', () => {
  const site = 'https://2026.wedance.vip'

  it('points a new claim at Admin → Claims', () => {
    const m = adminNoticeMessage({
      queue: 'claim',
      kind: 'claim',
      title: 'Montuno Club',
      line: 'Ana asked to claim @montunoclub.',
    }, `${site}/`)
    expect(m.subject).toBe('New page claim: Montuno Club')
    expect(m.link).toBe('https://2026.wedance.vip/admin/claims')
    expect(m.html).toContain('Ana asked to claim @montunoclub.')
    expect(m.html).toContain(m.link)
  })

  it('names a reclaim and escapes the page name', () => {
    const m = adminNoticeMessage({
      queue: 'claim',
      kind: 'reclaim',
      title: 'La <Clave>',
      line: 'Luis asked to take back @laclave.',
    }, site)
    expect(m.subject).toBe('New page reclaim: La <Clave>')
    expect(m.html).toContain('La &lt;Clave&gt;')
    expect(m.html).not.toContain('La <Clave>')
  })

  it('points a video at Admin → Videos', () => {
    const m = adminNoticeMessage({
      queue: 'video',
      title: 'Friday social',
      line: 'A video for munich is waiting for review.',
    }, site)
    expect(m.subject).toBe('New video to review: Friday social')
    expect(m.link).toBe('https://2026.wedance.vip/admin/videos')
  })

  it('points a community group at Admin → Community', () => {
    const m = adminNoticeMessage({
      queue: 'group',
      title: 'Salsa Chat',
      line: 'A whatsapp group in berlin is waiting for review.',
    }, site)
    expect(m.subject).toBe('New community group: Salsa Chat')
    expect(m.link).toBe('https://2026.wedance.vip/admin/community-groups')
    expect(m.html).toContain('A whatsapp group in berlin is waiting for review.')
  })
})
