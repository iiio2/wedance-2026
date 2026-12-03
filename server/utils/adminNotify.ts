/**
 * Email every WeDance admin when something new is waiting on them (RAZ-1104):
 * a page claim or reclaim, a city video, or a community group. The same three
 * queues as `admin.attention`. Join requests stay with the page's owners.
 *
 * One email per admin address. The person who submitted it is not emailed.
 * A claim that is already pending is not emailed again; one that comes back
 * from a decision (rejected, more info, approved) is.
 * Best-effort: a failed send never undoes the submission.
 */
import { eq } from 'drizzle-orm'
import { dancers } from '../database/schema'
import { sendAdminNoticeEmail } from './email'

export type AdminQueue = 'claim' | 'video' | 'group'

export interface AdminNotice {
  queue: AdminQueue
  /** claim vs reclaim. Ignored for video and group. */
  kind?: 'claim' | 'reclaim'
  /** Page, video or group name. Plain text; the HTML escapes it. */
  title: string
  /** One line of context. No email addresses or phone numbers. */
  line: string
}

const QUEUE_PATH: Record<AdminQueue, string> = {
  claim: '/admin/claims',
  video: '/admin/videos',
  group: '/admin/community-groups',
}

/** A claim or reclaim that just became pending needs an email. A join does not. */
export function claimNeedsAdminEmail(kind: 'claim' | 'join' | 'reclaim', previousStatus: string | null): boolean {
  if (kind === 'join') return false
  return previousStatus !== 'pending'
}

/** Admins with an email, one row per address, excluding whoever just submitted. */
export function adminNoticeRecipients(
  admins: { id: string; email: string | null; isAdmin: boolean | null }[],
  actorId: string | null,
): { id: string; email: string }[] {
  const seen = new Set<string>()
  const out: { id: string; email: string }[] = []
  for (const a of admins) {
    if (!a.isAdmin) continue
    if (actorId && a.id === actorId) continue
    const email = (a.email ?? '').trim()
    if (!email) continue
    const key = email.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ id: a.id, email })
  }
  return out
}

function escapeHtml(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function subjectFor(notice: AdminNotice): string {
  if (notice.queue === 'claim') {
    return notice.kind === 'reclaim' ? `New page reclaim: ${notice.title}` : `New page claim: ${notice.title}`
  }
  if (notice.queue === 'video') return `New video to review: ${notice.title}`
  return `New community group: ${notice.title}`
}

export function adminNoticeMessage(notice: AdminNotice, siteUrl: string): { subject: string; html: string; link: string } {
  const link = `${siteUrl.replace(/\/$/, '')}${QUEUE_PATH[notice.queue]}`
  const subject = subjectFor(notice)
  const html = `<div style="font-family: sans-serif; max-width: 420px; margin: 0 auto; padding: 20px;">
      <h2 style="color: #333;">${escapeHtml(subject)}</h2>
      <p>${escapeHtml(notice.line)}</p>
      <a href="${link}" style="display: inline-block; background: #000; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: bold;">Review it</a>
    </div>`
  return { subject, html, link }
}

function siteUrl(): string {
  let url: string | undefined
  try { url = useRuntimeConfig().siteUrl as string | undefined } catch { /* outside Nuxt (tests, scripts) */ }
  return url || 'https://2026.wedance.vip'
}

/**
 * Email the admins. Returns how many sends landed (a missing Resend key still
 * counts: the message is logged). Never throws.
 */
export async function notifyAdmins(db: any, notice: AdminNotice, actorId: string | null): Promise<{ emailed: number }> {
  try {
    const admins = await db.select({ id: dancers.id, email: dancers.email, isAdmin: dancers.isAdmin })
      .from(dancers).where(eq(dancers.isAdmin, true))
    const to = adminNoticeRecipients(admins, actorId)
    if (!to.length) return { emailed: 0 }
    const message = adminNoticeMessage(notice, siteUrl())
    let emailed = 0
    for (const r of to) {
      try {
        await sendAdminNoticeEmail({ to: r.email, subject: message.subject, html: message.html })
        emailed++
      } catch (e) {
        console.warn('[admin-notice] not sent:', (e as Error)?.message)
      }
    }
    return { emailed }
  } catch (e) {
    console.warn('[admin-notice] skipped:', (e as Error)?.message)
    return { emailed: 0 }
  }
}
