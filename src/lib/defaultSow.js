// Starting Scope of Work for manufacturers. Used until an admin saves their own in Settings → Proposals.
// {{placeholders}} are filled in when a rep adds it to a proposal.
export const DEFAULT_MFR_SOW = `<h3>Overview</h3>
<p>{{companyName}} will supply the equipment listed in this proposal for {{proposalName}}, prepared for {{clientName}}. Pricing reflects the partner pricing shown and is valid until the quote expiration date.</p>
<h3>Included</h3>
<ul>
<li>All hardware, software licenses and subscriptions listed in the parts list, in the quantities shown</li>
<li>Standard manufacturer packaging and documentation for each product</li>
<li>Pre-sale design review of the parts list by {{companyName}}</li>
<li>Access to installation guides, configuration tools and partner technical support</li>
</ul>
<h3>Not included</h3>
<ul>
<li>Installation, cabling, conduit, mounting and on-site labor (provided by the installing integrator)</li>
<li>Network equipment, servers or third-party products not listed in this proposal</li>
<li>Permits, inspections, and fire alarm or electrical work</li>
<li>Changes to quantities or products after the order is placed, unless agreed in writing</li>
</ul>
<h3>Shipping and delivery</h3>
<p>Products ship to the address on the order once it is confirmed. Lead times are estimates and depend on stock at the time of order. Shipping charges are shown separately where they apply.</p>
<h3>Subscriptions and licenses</h3>
<p>Subscriptions start on the date the order is marked won (or the start date agreed with {{companyName}}) and run for the term shown on each line. Renewals are invoiced for the same term before the current term ends.</p>
<h3>Warranty and support</h3>
<p>Products carry the standard {{companyName}} manufacturer warranty. Warranty claims and technical support go through your {{companyName}} representative, {{repName}}.</p>`
