import 'server-only'
import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { requireUser } from '@/lib/supabase/require-user'
import { getWorkspaceAccess } from '@/lib/supabase/workspace-access'
import { serviceClient } from '@/lib/supabase/service'

export const noStore = { 'Cache-Control': 'private, no-store' }
export const errorResponse = (message: string, status = 400) => NextResponse.json({ error: message }, { status, headers: noStore })
export function newInvite(roundId: string, role: 'expert'|'audience', seat: number, label: string, audienceId?: string) {
  return { round_id: roundId, role, seat, label, audience_id: audienceId ?? null,
    token: randomBytes(24).toString('hex'), invite_code: String(randomInt(0,100000000)).padStart(8,'0') }
}
export function codesEqual(a: string, b: string) {
  const x=Buffer.from(a), y=Buffer.from(b)
  return x.length===y.length && timingSafeEqual(x,y)
}
export async function requireScreeningOwner() {
  const { user, response } = await requireUser()
  if (response || !user) return { ownerId: null, response: response ?? errorResponse('请先登录',401) }
  const access = await getWorkspaceAccess(user.id,'content')
  if (!access || access.role !== 'owner' || access.ownerId !== user.id) return { ownerId: null, response: errorResponse('仅工作台所有者可管理审片',403) }
  return { ownerId: user.id, response: null }
}
export async function ownedRound(id: string, ownerId: string) {
  const { data, error } = await serviceClient.from('screening_rounds').select('*').eq('id',id).eq('owner_id',ownerId).maybeSingle()
  if(error) throw error
  return data
}
