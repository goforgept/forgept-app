import { supabase } from '../supabase'

// Deal team: people on a deal besides the owner (proposals.collaborator_ids),
// each with an optional role (proposals.team_roles = { [profileId]: roleName }).
// Membership stays in collaborator_ids so existing edit access keeps working.

export const DEFAULT_DEAL_ROLES = ['Sales Engineer', 'Project Manager', 'Estimator', 'Co-rep']

export async function loadDealRoles(orgId) {
  if (!orgId) return DEFAULT_DEAL_ROLES
  const { data, error } = await supabase.from('organizations').select('deal_team_roles').eq('id', orgId).single()
  if (error) return DEFAULT_DEAL_ROLES
  const roles = Array.isArray(data?.deal_team_roles) ? data.deal_team_roles.filter(r => typeof r === 'string' && r.trim()) : null
  return roles && roles.length ? roles : DEFAULT_DEAL_ROLES
}

export const teamOf = (p) => (p?.collaborator_ids || []).map(id => ({ id, role: p?.team_roles?.[id] || null }))

export const isOnDeal = (p, profileId) =>
  !!profileId && (p?.user_id === profileId || (p?.collaborator_ids || []).includes(profileId))

// PostgREST filter: deals I own or am on the team for
export const mineOrTeamFilter = (profileId) => `user_id.eq.${profileId},collaborator_ids.cs.{${profileId}}`
