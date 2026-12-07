// A client's main contact lives on the client record (client_name/email) and, for newer
// clients, also as a primary row in client_contacts. Pickers list the main contact once.
const norm = (s) => (s || '').trim().toLowerCase()

/** True when this client_contacts row is the same person as the client's main contact. */
export function isMainContactRow(contact, client) {
  if (!contact || !client || !norm(client.client_name)) return false
  return norm(contact.full_name) === norm(client.client_name) && norm(contact.email) === norm(client.email)
}
