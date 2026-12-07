// Regional managers see only their region (dashboard, Reports, Pipeline, Forecast, Sales KPIs):
// the org has Regions turned on and this person manages a region. Admins always see everything.
import { supabase } from '../supabase'

export const isOrgAdmin = (profile) => profile?.org_role === 'admin' || profile?.role === 'admin'

export const isRegionScoped = (profile) =>
  !!(profile?.organizations?.feature_regions && profile?.is_regional_vp && profile?.region_id && !isOrgAdmin(profile))

/** Set of profile ids in this person's region, or null when they aren't region-scoped. */
export async function regionMemberIds(profile) {
  if (!isRegionScoped(profile)) return null
  const { data } = await supabase.from('profiles').select('id').eq('org_id', profile.org_id).eq('region_id', profile.region_id)
  const ids = new Set((data || []).map(p => p.id))
  ids.add(profile.id) // always include the manager's own deals
  return ids
}
