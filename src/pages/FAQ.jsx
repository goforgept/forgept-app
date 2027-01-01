import { useState, useRef, useEffect } from 'react'
import Sidebar from '../components/Sidebar'
import { supabase } from '../supabase'
import { useProfile } from '../context/ProfileContext'

const SUPABASE_URL = 'https://qxypaepvmtmkhbssedki.supabase.co'

const faqs = [
  {
    category: 'Getting Started',
    items: [
      { q: 'How do I create my first proposal?', a: 'Click New Proposal in the sidebar or dashboard. Fill in the rep and client details, then add your line items either by typing them in or uploading an Excel file. Click Submit Proposal when ready.' },
      { q: 'How do I add my company branding to proposals?', a: 'Go to Settings and upload your company logo, set your brand color, and enter your company name. These will automatically appear on all PDF proposals you generate.' },
      { q: 'How do I add team members?', a: 'Go to the Team page in the sidebar. Click Add Rep, enter their name, email, and a temporary password. They will be added to your organization and can log in immediately.' },
      { q: 'How do I add clients?', a: 'Go to the Clients page and click Add Client. Once added, you can click any client to view all their proposals and create new ones pre-filled with their details. From the client detail page you can also Archive a client (hides them from the list but keeps their history) or Delete them permanently.' },
      { q: 'Can a contact have more than one phone number?', a: 'Yes. Open the client, click the contact, and use + Add another number under Phone. Pick a type for each (Mobile, Office, Home, Fax or Other), including the main number, up to 10 extra numbers. The main Phone field is the number used everywhere else, like service tickets and the contact pickers.' },
      { q: 'What are Site Notes?', a: 'Site Notes are internal notes about the job site: conditions, client requests, access, concerns. Add them on the proposal page or in the Designer under the Site Notes tab. Both places show the same notes, and every revision of a proposal shares them. They are never shown on the quote, PDF, signing page or embedded designer. Each note has a Use in SOW checkbox for a future SOW feature. Anyone on your team can read notes; only the author or an admin can edit or delete them. If your plan includes the AI agent, you can type rough notes and click Organize with AI to turn them into a clean note under Site conditions, Client requests, Concerns and Open questions. You can edit it or Undo before adding, and your original text is kept with the note (Show original). Summarize with AI turns the notes into a draft with site conditions, client requests, concerns and open questions. It never guesses quantities, and you can save the draft as a note or copy it.' },
    ]
  },
  {
    category: 'Proposals',
    items: [
      { q: 'If I hide unit prices, does the proposal still show a total?', a: 'Yes. Hide Material Unit Prices and Hide Labor Breakdown only hide the per-item and per-role prices. The proposal PDF, Word download and signing page always show the totals and Grand Total (including tax and shipping). The only copy with no pricing at all is the Installer Copy.' },
      { q: 'How do I generate a Scope of Work?', a: 'Open a proposal and click the Generate SOW button. ForgePt. will use your BOM line items to automatically write a professional scope of work. You can regenerate it anytime after editing the BOM.' },
      { q: 'Can I write my own Scope of Work instead of using AI?', a: 'Yes — if no SOW has been generated yet, click the "Write my SOW" link in the Scope of Work section to open a text editor and write it yourself. If a SOW already exists, click anywhere in the text to edit it directly. Either way, your text goes into the same field and appears on the PDF.' },
      { q: 'Can I edit the Scope of Work after it is generated?', a: 'Yes — click into the Scope of Work text on the proposal detail page to edit it directly. Changes are saved automatically.' },
      { q: 'How do I add a contract number to a proposal?', a: 'Open the proposal and find the Contract # field in the header row below the proposal name. Click it to type in your contract number and press Enter or click the checkmark to save. The contract number appears on the PDF and DOCX exports alongside the quote number.' },
      { q: 'How do I download a proposal as a PDF?', a: 'Open any proposal and click the Download PDF button next to the Scope of Work section. The PDF will include your branding, scope of work, BOM pricing, and terms and conditions.' },
      { q: 'How do I link a proposal to a client?', a: 'When creating a new proposal, use the Select Client dropdown to choose an existing client. Their details will auto-fill. You can also create proposals directly from the client detail page.' },
      { q: 'How do I upload a BOM from Excel?', a: 'On the New Proposal page, click Upload Excel and select your file. Download the template first to make sure your columns are formatted correctly. Supported formats are .xlsx, .xls, and .csv.' },
      { q: 'Can new proposals start with a cover page automatically?', a: 'Yes. Go to Settings → Proposals → Proposal Defaults and turn on Cover Page. New proposals will then start with a cover page; with it off they start without one. You can still switch the cover page on or off on any single proposal, and changing the setting doesn\'t change proposals you\'ve already created.' },
      { q: 'Can I change how my quote PDF looks?', a: 'Yes. Go to Settings → Proposals and pick a Quote Layout. Classic has the colored header banner and a separate Part # column, and lets you pick a logo size. Clean is a quote-style layout: your logo and address top-left, "Quote" with the quote number and date top-right, Prepared For and Sales Rep columns, a TOTAL box with the expiry date, and a Project bar with the proposal name and partner tier (manufacturers). Each line shows the part number in bold (blue and clickable when it has a spec sheet) with the item name under it, and every page has a footer with the quote number and page count. Color Bands applies to both: on uses your brand color (with dark text if your color is light), off keeps it grey. Manufacturers start on Clean and integrators on Classic; either can switch any time. If the cover page is on, it comes first and the layout starts on the next page. The signed copy saved when your customer signs online uses the same layout.' },
      { q: 'Why are some part numbers blue on my PDF?', a: 'A blue part number is a clickable link to that product\'s spec sheet. It appears when the part number matches a product in your Catalog that has a Spec Sheet Link. Part numbers without a link stay in normal black. The same links show on the client signing page.' }
    ]
  },
  {
    category: 'Deal Teams',
    items: [
      { q: 'How do I add a Sales Engineer or another teammate to a deal?', a: 'Open the proposal and click Deal team at the top. Choose a person and a role (for example Sales Engineer), then click Add. They get an email and a bell notification, and an activity entry records who added them.' },
      { q: 'What can deal team members do?', a: 'Everyone on the deal team can view and edit the deal, the same as the owner. They also get a bell notification when the deal moves to a new stage or is won or lost (except for changes they make themselves).' },
      { q: 'Where do team members see their deals?', a: 'Deals you are on the team for show up on Proposals and Pipeline alongside your own, even if your role only shows your own deals. Use the Anyone on deal filter to see every deal a specific person owns or is on — for example a Sales Engineer’s workload.' },
      { q: 'How do I change the list of roles?', a: 'Admins go to Settings → Team and scroll to Deal team roles. Add, reorder or remove roles; the defaults are Sales Engineer, Project Manager, Estimator and Co-rep. Removing a role doesn’t change deals that already use it.' },
      { q: 'Does the deal team carry over to the job?', a: 'Yes. The job page shows the deal team under the job summary. Assigning a PM on the job adds them to the deal team as Project Manager if they don’t already have a role.' },
      { q: 'Do team members get sales credit?', a: 'Not yet. The deal owner (rep) still gets the credit in reports and Sales KPIs. Roles are saved so per-role targets can be added later.' },
    ]
  },
  {
    category: 'Pipeline & Forecast',
    items: [
      { q: 'What are Leads?', a: 'Leads are prospects that are not deals yet, so they stay out of your pipeline, forecast and KPIs. Go to Leads in the menu and click + New Lead. Only a name is required; company, email, phone, source, estimated value and notes are optional. Each lead has a status (New, Contacted, Qualified, Unqualified) and an owner. New leads you add are yours; unassigned leads can be claimed by anyone, and admins can assign leads to any rep. Only the owner or an admin can edit or delete a lead. When a lead is ready, open it and click Convert: create a new client (commercial or residential) or link an existing client. The person is added as a contact, the lead details are logged as a note on the client, and you can start a proposal right away.' },
      { q: 'What is the Pipeline view?', a: 'The Pipeline is a drag-and-drop Kanban board that shows all your proposals grouped by CRM stage (Lead, Contacted, Proposal Sent, Negotiating, Won, Lost). Drag any card to move it to a new stage. You can also change the stage directly from the proposal detail page using the stage dropdown in the header.' },
      { q: 'How do I add or rename pipeline stages?', a: 'On the Pipeline page, click Add Stage at the end of the board to create a new column. You can customize stage names to match your sales process.' },
      { q: 'What does the Forecast page show?', a: 'The Forecast page shows your projected and won revenue by month, broken down by pipeline stage. Each stage has a weighted probability so you can see a realistic revenue projection alongside your pipeline total.' },
      { q: 'How do I see a deal\'s chance to close?', a: 'Each pipeline stage carries a % (set by an admin on the Pipeline page). A deal\'s chance to close comes from its stage — move it to a new stage and it takes that stage\'s %. You can see it in the stage dropdown on the proposal and on the Proposals list. Set a Close Date on the proposal to see "Closes in N days", or a red "Past close date" if it slips. The Closing This Month card on the Proposals page shows how many open deals are due to close this month and their total value — click it to filter the list.' },
      { q: 'How is weighted forecast calculated?', a: 'ForgePt. applies a probability percentage to each pipeline stage (e.g. 20% for Qualifying, 80% for Negotiating). Your weighted forecast multiplies each proposal\'s value by its stage probability and sums them up.' }
    ]
  },
  {
    category: 'RFQs & Vendors',
    items: [
      { q: 'How do I send an RFQ to a vendor?', a: 'Open a proposal with line items that need pricing. Click Send All RFQs — ForgePt. will group items by vendor and prompt you for each vendor email. One email per vendor with all their items.' },
      { q: 'How do I track pricing status on line items?', a: 'Each line item has a status badge — Needs Pricing, RFQ Sent, or Confirmed. Once you receive pricing from a vendor, edit the BOM and enter the costs to mark items as Confirmed.' },
      { q: 'How do I add vendors?', a: 'Go to the Vendors page and click Add Vendor. You can store their contact info, account number, payment terms, and default markup percentage.' }
    ]
  },
  {
    category: 'Purchase Orders',
    items: [
      { q: 'How do I generate a Purchase Order?', a: 'Open a proposal and click Generate PO in the BOM section. Select the vendor, choose auto-generate or enter your own PO number, and click Generate PO. The PDF downloads and the PO is saved for tracking.' },
      { q: 'How do I track PO status?', a: 'Go to the Purchase Orders page in the sidebar to see all POs across all proposals. You can update status to Sent, Partial, Received, or Cancelled. PO status also shows on each proposal detail page.' },
      { q: 'Can I use my own PO numbering system?', a: 'Yes — when generating a PO you can choose Auto-Generate (ForgePt. assigns the next sequential number) or Enter Manually to use your own PO number format.' }
    ]
  },
  {
    category: 'Manufacturer Orders',
    items: [
      { q: 'What are Manufacturer Orders?', a: 'Manufacturer Orders track orders placed directly with manufacturers or distributors, separate from your vendor POs. They are linked to proposals and let you track fulfillment at the line-item level.' },
      { q: 'How do I track received quantities?', a: 'Open a Manufacturer Order and expand it to see individual line items. Enter the received quantity for each item as shipments arrive. The order status automatically updates to Partial or Received once quantities are entered.' },
      { q: 'How do I update an order status?', a: 'On the Manufacturer Orders page, find your order and use the status dropdown to set it to Ordered, Partial, Received, or Cancelled. You can also update the expected delivery date and notes directly inline.' },
      { q: 'How does a won deal become an order?', a: 'For manufacturers it happens automatically: when a deal is marked Won — on the proposal, by dragging it to Won on the Pipeline, through the AI agent, or when the customer e-signs — ForgePt creates an order on the Orders page with all the proposal\'s items, numbered ORD-…, with the ship-to filled from the client. Manufacturers don\'t get jobs. If you ever need one manually, use Convert to Order in the parts list\'s More menu on a Won proposal.' },
      { q: 'Can an order have more than one tracking number?', a: 'Yes. Open the order on the Orders page and click + Add tracking number for each package. Pick the carrier (UPS, FedEx, USPS, DHL or Other) — ForgePt guesses it from the number\'s format when you paste one in. For known carriers, a Track ↗ link opens the carrier\'s tracking page. For Other (freight, LTL), you can paste the carrier\'s tracking link; only normal https:// web links are accepted.' },
      { q: 'Where do I put how the customer wants it shipped?', a: 'Manufacturers: on the proposal, set Requested Shipping at the top (UPS Ground, Freight, Will Call, etc.). When the deal is Won it carries over to the order as Requested Shipping. It\'s what the customer asked for — how each item actually shipped comes from the tracking numbers. The order PDF shows Requested Shipping until tracking numbers are added, then shows the tracking instead.' },
      { q: 'Some items ship UPS and others FedEx — how do I show that?', a: 'Add a tracking number for each package on the order (+ Add tracking number). Then, in the order\'s line items, use the Shipped via dropdown on each item to pick the tracking number it went out with. Each item gets a ↗ link to its carrier\'s tracking page, and the customer PDF adds a Tracking column showing each item\'s carrier and clickable tracking number.' },
      { q: 'Where do I find the order for a won deal?', a: 'Manufacturers see View Order (ORD-…) at the top of a Won proposal, where integrators see their job. Click it to jump straight to that order on the Orders page. If a Won proposal has no order yet, the same spot shows + Create Order.' },
      { q: 'Can I send my customer a PDF of their order?', a: 'Yes (manufacturers). Open the order on the Orders page and click ↓ PDF. It uses your logo, brand color and font like your proposals, and shows the customer, ship-to, order and ship dates, shipping method, clickable tracking links and the items with quantities — no prices. Before it ships it\'s titled Order Confirmation; once the order is Shipped it becomes a Shipping Confirmation. Anything you type in Notes to customer on the order is printed on it; the regular Notes field stays internal.' }
    ]
  },
  {
    category: 'Invoices',
    items: [
      { q: 'How do I create an invoice?', a: 'Go to the Invoices page and click New Invoice. Select the proposal or client, enter the invoice amount, due date, and any notes. The invoice is saved and tracked from there.' },
      { q: 'How do I track invoice aging?', a: 'The Invoices page shows an aging badge on each overdue invoice — 1–30 days, 31–60 days, or 60+ days past due. Overdue status is updated automatically based on the due date.' },
      { q: 'What invoice statuses are available?', a: 'Invoices can be set to Draft, Sent, Partially Paid, Paid, or Overdue. Use the status filter at the top of the Invoices page to view invoices by status. Overdue status is applied automatically when the due date passes and a balance is still owed.' },
      { q: 'How do I get notified about overdue invoices?', a: 'ForgePt automatically marks invoices as Overdue once their due date passes with a balance remaining, and sends a bell notification to the rep and org admins. The notification includes the client name, invoice number, amount, and original due date with a direct link to the invoice.' },
      { q: 'Where do payment terms show on an invoice?', a: 'Payment terms are pulled from the client record (set under the client\'s Net Terms field) and displayed in the invoice detail header alongside the invoice date and due date. They also appear on the PDF invoice. If you are connected to QuickBooks, terms are matched by name and sent to QBO so the invoice shows the correct terms there too.' },
      { q: 'Can I send an invoice through QuickBooks?', a: 'Yes — if your organization is connected to QuickBooks Online, an invoice detail page will show a QuickBooks button. Check the Send checkbox to have QBO email the invoice to the client automatically. Once pushed, the invoice status updates to Sent in ForgePt. If the client pays in QBO, the status syncs back to Paid automatically via webhook.' }
    ]
  },
  {
    category: 'Jobs',
    items: [
      { q: 'Can I edit a Tech Log entry?', a: 'Yes. Click Edit on the log in the Tech Log to change the date, hours, work summary, issues or materials. On job logs you can change each material\'s quantity, remove items, or add items from the job\'s parts list; the job\'s material totals update to match. Techs can edit their own logs; admins and project managers can edit anyone\'s. The job or ticket a log belongs to stays as logged. Editing a service ticket log doesn\'t change the ticket\'s billing or inventory pulls.' },
      { q: 'What is a Job in ForgePt.?', a: 'A Job represents a field installation or service project linked to a proposal or client. Jobs have a job number, progress checklist, assigned technicians, and status tracking from Scheduled through to Complete.' },
      { q: 'How do I create a Job?', a: 'Go to the Jobs page and click New Job. Select the client and proposal it relates to, set a scheduled date, assign technicians, and add checklist items for the work to be completed.' },
      { q: 'How does Job progress tracking work?', a: 'Each job has a list of checklist items (tasks to complete on site). As items are marked done, the job progress bar updates in real time. When all items are checked, the job is considered complete.' },
      { q: 'Can technicians see their jobs?', a: 'Yes — technicians log in with their own credentials and see only the jobs assigned to them. They can update checklist items, log time, and add notes directly from the job view.' },
      { q: 'What does the Cost Report tab show?', a: 'The Cost Report tab (on any job detail page) gives you a full profitability breakdown: total quoted revenue vs. actual cost, margin by category (materials, labor, change orders, freeform POs), and labor-specific tracking showing budgeted vs. actual hours and cost. It also shows a per-tech breakdown so you can see exactly who logged time and at what rate.' },
      { q: 'How is labor cost calculated on a job?', a: 'Labor cost is calculated using each technician\'s assigned rate card role. Go to Settings → Team and assign each tech a Labor Rate Card Role. When they log time on a job, ForgePt uses their role\'s cost-per-hour from the Rate Card. If a tech has no role assigned, the system falls back to a blended average based on the job\'s total budgeted labor.' },
      { q: 'What happens when a job goes over its labor budget?', a: 'The Cost Report flags it clearly. The Hours card turns red and shows the overage in hours. The Budgeted Cost card shows the dollar overage (actual cost vs. budgeted). The per-tech table shows which technician\'s hours are driving the overage and how much over budget each role is.' },
      { q: 'What is the PM True-Up and when do I use it?', a: 'The PM True-Up (on the Cost Report tab) lets a Project Manager add labor or materials without going through a tech daily log. Use it to log PM coordination time for a specific tech, record materials that were pulled from stock but not logged in the field, or add freeform cost adjustments. For labor, pick the tech from the dropdown and their rate is pulled automatically. For materials, pick from the job\'s BOM items (flows into used/remaining tracking) or enter a freeform cost amount.' },
      { q: 'How do Change Orders affect job profitability?', a: 'Approved change orders are included in the job\'s total revenue on the Cost Report. If you add line items to the CO, their costs are calculated automatically. For lump-sum COs with no line items, enter a "Your Cost" amount in the change order form so the profitability numbers stay accurate.' },
    ]
  },
  {
    category: 'Service Tickets',
    items: [
      { q: 'What are Service Tickets?', a: 'Service Tickets are support or service requests from clients — like a help desk system built into ForgePt. You can create tickets, assign them to technicians, set priority levels, and track them through to resolution.' },
      { q: 'How do I create a Service Ticket?', a: 'Go to the Service Tickets page and click New Ticket. Select the client, enter a description of the issue, set the priority (Low, Medium, High, or Urgent), and assign it to a technician. Each ticket is automatically assigned the next sequential ticket number for your organization.' },
      { q: 'Can clients submit tickets by email?', a: 'Yes — each organization has a unique inbound email address. When a client (or your team) forwards or sends an email to that address, ForgePt automatically creates a new ticket with the email subject as the title and the body as the description. Ticket numbers are assigned automatically. Find your inbound email address in Settings.' },
      { q: 'What priority levels are available?', a: 'Service Tickets support Low, Medium, High, and Urgent priority levels. Priority is shown as a colored badge on each ticket so your team can quickly identify critical issues.' },
      { q: 'How do I filter and find tickets?', a: 'Use the Status and Priority filters at the top of the Service Tickets page to narrow down your view. You can also search by client name or ticket description using the search bar.' }
    ]
  },
  {
    category: 'Dispatch & Scheduling',
    items: [
      { q: 'What is the Dispatch board?', a: 'The Dispatch board is a visual scheduling tool for your field team. It shows all jobs and service tickets scheduled for each technician in a day or week view, with drag-and-drop to reassign or reschedule.' },
      { q: 'How do I schedule a job or ticket on the Dispatch board?', a: 'Open the Dispatch page and switch to the Unscheduled view to see work that has not been assigned a time slot. Drag items from the unscheduled list onto a technician\'s column to assign and schedule them.' },
      { q: 'Can I switch between day and week view?', a: 'Yes — use the Day/Week toggle at the top of the Dispatch page to switch views. Day view shows a single day at a time in detail; week view shows the full week for all technicians side by side.' },
      { q: 'How do I reassign a job to a different technician?', a: 'On the Dispatch board, drag the job or ticket card from one technician\'s column to another. The assignment is saved immediately.' }
    ]
  },
  {
    category: 'Activity Logging',
    items: [
      { q: 'How do I log a call, email, meeting or note?', a: 'Open a client (Activity tab) or a proposal and use the box at the top of Activity. Pick Note, Call, Email or Meeting, then type what happened — the first line becomes the title and anything below it becomes the notes. Press Log (or ⌘/Ctrl + Enter) to save.' },
      { q: 'Can I record how a call went?', a: 'Yes. For calls, pick an outcome: Connected, Left voicemail or No answer. For meetings, pick Held or No-show. The outcome shows as a small badge on the entry.' },
      { q: 'How do I log something that happened earlier?', a: 'Under When, click Earlier… and choose the date and time it actually happened. The entry is placed on that day in the timeline. Future times are not allowed; use a follow-up for upcoming work.' },
      { q: 'How do I schedule a follow-up while logging?', a: 'Under Follow up, choose Tomorrow, 3 days, 1 week or Pick date. A task is created for the same person, linked to the client and proposal, and it shows in the Upcoming list above the timeline until it is checked off.' },
      { q: 'Can I edit or delete an activity?', a: 'Yes. Hover an entry and click the ⋯ menu, then Edit or Delete. You can change your own entries; admins can change anyone’s. Automatic updates (status changes, signatures, invoices and similar) can’t be edited. Changed entries show an Edited tag — hover or tap it to see who edited it and when. If someone logged an entry for another person (for example a manager logging for a rep on Sales KPIs), it shows “logged by” with their name. Deleted entries are kept in a history record with who deleted them and when.' },
      { q: 'What are the small gray lines in the timeline?', a: 'Those are automatic updates ForgePt records for you, such as status changes or a proposal being signed. They are kept small so calls, emails and meetings stand out. Use the filter buttons (All, Calls, Emails, Meetings, Notes, Updates) to show only one kind.' },
    ]
  },
  {
    category: 'Tasks',
    items: [
      { q: 'How do I create a task?', a: 'Go to the Tasks page and click New Task. Enter a title, assign it to a team member, set a due date, and optionally link it to a client or proposal. Tasks can also be created as meetings with attendees.' },
      { q: 'Can I view tasks in a calendar?', a: 'Yes — use the List/Calendar toggle on the Tasks page. Calendar view shows tasks on a monthly grid so you can see workload spread across the team at a glance.' },
      { q: 'How do I schedule a meeting from a task?', a: 'When creating a task, enable the Meeting toggle. You can set start time, duration, meeting type (in-person or virtual), and add attendees by email. ForgePt. can push the meeting to Google Calendar or Microsoft Outlook if connected.' },
      { q: 'How do I connect Google or Microsoft Calendar?', a: 'Go to Settings and find the Calendar Integration section. Click Connect Google Calendar or Connect Microsoft Outlook and follow the authorization steps. Once connected, meetings created in ForgePt. will sync to your calendar automatically.' }
    ]
  },
  {
    category: 'Contracts',
    items: [
      { q: 'What are Contracts in ForgePt.?', a: 'The Contracts page lets you track service agreements, maintenance contracts, and other client agreements. Each contract has a start date, end date, type, and status (Active, Expired, or Cancelled).' },
      { q: 'How do I know when a contract is expiring?', a: 'Contracts expiring within 90 days are highlighted with a warning badge on the Contracts page. The dashboard also shows a count of contracts expiring soon so nothing slips through.' },
      { q: 'What contract types are supported?', a: 'You can categorize contracts by type — for example Service Agreement, Maintenance, Monitoring, or SLA. Use the type filter on the Contracts page to view contracts by category.' },
      { q: 'What is the Recurring Items tab on the Contracts page?', a: 'The Recurring Items tab shows all BOM line items across your proposals that have been marked as recurring — such as monthly monitoring fees or software subscriptions. From this tab you can enable or disable auto-invoicing for each item and see the next scheduled invoice date. Items with auto-invoice on will be billed automatically on their renewal date.' }
    ]
  },
  {
    category: 'Designer & Drawing Tool',
    items: [
      { q: 'I\'m on the Designer plan — how do I keep projects organized by client?', a: 'Use Clients in the menu to add clients, their contacts and their locations. When you click New Project, pick the client (or add a new one), the contact and the location, then name the project — it opens straight in the Designer. Each client\'s page lists its projects, and you can start a new one from there with + New Project. Quotes, pricing, pipeline and the AI agent are part of the full suite; when you upgrade, every project is already saved under the right client, contact and location.' },
      { q: 'What is the Designer?', a: 'The Designer is a built-in floor plan and system design tool. You can upload architectural drawings (PDFs or images) as a backdrop, then place security and AV symbols directly on the drawing to create a professional system design.' },
      { q: 'How do I add a drawing sheet?', a: 'Open a proposal and navigate to the Designer. Click Add Sheet to upload a floor plan or image file. You can have multiple sheets per proposal — one per floor or area.' },
      { q: 'How do I place devices on a drawing?', a: 'Select a symbol from the symbol palette on the left, then click anywhere on the drawing to place it. You can then select placed devices to assign a product from your catalog, set quantities, and add accessories.' },
      { q: 'How do I add cable runs to the drawing?', a: 'Select the Cable tool from the toolbar, then click to set the start and end points of a cable run. Cables appear as lines on the drawing and can be labeled with type and length.' },
      { q: 'How do I approve and push a design to the proposal BOM?', a: 'Once your drawing is complete, click Approve & Push to BOM. ForgePt will aggregate all placed devices, cable runs, pathways, and (if labor estimation is enabled) labor hours by role, then write them directly into the proposal BOM. Materials are added as line items with Needs Pricing status so your team can confirm costs. Labor rows are written to the Labor section with rates pulled automatically from your Rate Card.' },
      { q: 'Does the designer calculate labor automatically?', a: 'Yes — if you enable Labor Estimation in Settings → Designer. First set up your labor defaults: for each device category, specify a labor role and the number of hours to install one unit. The role names must match your Rate Card exactly. When you approve a design, ForgePt totals the hours per role across all placed devices (using any per-placement overrides you set in the placement panel), then pulls cost and bill rate from the Rate Card to build the labor rows in the proposal. If a role has no matching rate card entry the row still appears with $0 cost so you can fill it in.' },
      { q: 'Can I copy and paste placements?', a: 'Yes — select a placed device on the drawing, then use the Copy button in the side panel. Click elsewhere on the drawing to paste a copy with the same product and settings.' },
      { q: 'Can I adjust camera FOV cones directly on the drawing?', a: 'Yes — click on a camera\'s FOV cone on the canvas. Drag the orange center handle to rotate and adjust range, or drag the white edge handles to widen or narrow the field of view. Changes sync to the panel on the right automatically. Use the FOV Opacity slider in the device panel to make a cone lighter or darker; on site maps cones get a white outline so they stand out against satellite imagery.' },
      { q: 'Can I undo a change on the drawing?', a: 'Yes. Press Ctrl+Z (⌘Z on Mac) or click the Undo arrow next to the zoom controls. Redo with Ctrl+Y (⇧⌘Z on Mac) or the Redo arrow. Hover the arrow to see what it will undo, like "Undo move CAM-04". Undo covers placing, pasting, moving, rotating and deleting devices (deleted devices come back with their components, label and cable connections), camera view changes, drawing or deleting cable runs and pathways, moving their points, and adding, moving, editing or deleting markups. It goes back up to 50 steps on the sheet you are on and resets when you switch sheets or leave the Designer. Changes made in the device side panel (like product or notes) are not part of undo. Undo is turned off while you are offline.' },
      { q: 'Does Approve & Push price the devices?', a: 'Yes, from wherever your products live. Integrators: devices are priced from your Product Library (cheapest vendor cost plus your default markup) and pick up MSRP, lead time, country of origin and Berry compliance. Manufacturers: devices are priced from your Catalog by part number, the same way Reprice works — MSRP minus the partner\'s tier discount (the proposal\'s tier, or the client\'s if the proposal has none) plus any registered-deal points; with no tier it uses cost plus the product\'s markup. Products marked not discountable stay at MSRP, and subscription products are marked recurring with their term. Anything without a matching part number comes in as Needs Pricing. Spec sheet links show for any part that has a spec sheet in your Product Library or Catalog.' },
      { q: 'How do I put device numbers back in order?', a: 'If you added a device later (for example a missed camera on page 1 that came out as CAM-32), click Renumber in the drawing toolbar. Choose Placement order (the order devices were added) or Position on page (nearest device next, like walking the floor). Pick where to start — the beginning of the drawing or a specific device (select it on the drawing first and it is picked for you). When starting partway in, choose Keep earlier devices (earlier pages stay the same) or Start over here (that device becomes 01). You will see every change before it is saved, and an Undo button afterward. Custom labels like "LOBBY-ENT" are never changed.' },
      { q: 'Can I embed the Designer in my own platform?', a: 'Yes. Generate an API key with the "Designer (embed)" scope in Settings → API. Your server exchanges the key for a 2-hour session token, which you pass to an iframe URL. The embedded designer works exactly as it does in ForgePt — same canvas, symbol picker, and device panels — but without the ForgePt navigation. When the user clicks Export BOM, the device list is sent to your page via postMessage. The iframe also sends a session expiry warning 5 minutes before the token expires so your page can silently refresh it without interrupting the user. See the API & Integrations section for the full four-step setup.' }
    ]
  },
  {
    category: 'Product Library',
    items: [
      { q: 'What is the Product Library?', a: 'The Product Library is your organization\'s central catalog of products and equipment. Products stored here can be quickly selected when adding line items to proposals, saving time and ensuring consistent pricing.' },
      { q: 'How do I import products from Excel?', a: 'On the Product Library page, click Import Excel and select your file. The importer supports QuickBooks-style exports as well as the ForgePt. template format. It will add new products and update pricing on existing ones.' },
      { q: 'What data is imported from Excel?', a: 'The importer reads product name, part number, vendor, your cost, and list price. For QuickBooks exports, it maps the Cost column to your cost and the Price column as a fallback. Vendor records are created automatically if they do not already exist.' },
      { q: 'How do I manually add a product?', a: 'On the Product Library page, click Add Product, enter the product name, part number, vendor, and pricing. The product is immediately available to use in any proposal BOM.' },
      { q: 'What are compliance fields on a product?', a: 'If your organization has the Compliance Fields feature enabled, each product in the library can store Lead Time, Country of Origin (COO), and Berry Amendment compliance status. When a drawing is pushed to a BOM or a BOM sync runs, these values are automatically pulled from the product library into the BOM line items by part number — so you are not re-entering them on every job.' },
      { q: 'How do compliance columns appear on proposals?', a: 'Compliance columns (Lead Time, COO, Berry Amendment) are hidden by default on every proposal even when the feature is enabled org-wide. To show them on a specific proposal, open the proposal, click the Pricing Options button, and toggle Show Compliance Columns on. This controls both the BOM view and the PDF/DOCX exports for that proposal.' },
      { q: 'How do I add a spec sheet link to a product?', a: 'Integrators: on the Product Library page, add it in the Spec Sheet Link box when adding a product or with Edit on the product (the Excel template has a Spec Sheet URL column too, and importing it adds or updates links on existing part numbers). Manufacturers: on the Catalog page, add the link in the Spec Sheet Link box when creating a product, or click Edit on a product row and paste it under the part number. You can also fill the "Spec Sheet URL" column in the catalog Excel template. Under the box you\'ll see which website the link goes to and a Test link button. Once saved, that product\'s part number becomes a clickable link on proposal PDFs and the client signing page — including proposals you already made.' },
      { q: 'How do I know a product has a spec sheet while building a quote?', a: 'In the proposal parts list, part numbers with a saved spec sheet show in blue with a small document icon — click to open the spec sheet in a new tab. When adding items from the Product Library search, products with a spec sheet show a blue Spec tag. While editing the parts list, a document icon appears next to the Part # box as soon as the part number matches a product with a spec sheet.' },
      { q: 'What spec sheet links are allowed?', a: 'Only normal web addresses that start with https:// or http:// (if you leave it off, https:// is added for you). Links that could run code or hide where they go — like javascript: or data: links, links with a username and password in them, or bare IP addresses — are refused. Links are checked when you save them and again before they\'re shown, so a bad link never ends up on a customer\'s PDF.' }
    ]
  },
  {
    category: 'Follow-ups & Emails',
    items: [
      { q: 'How does automatic follow-up work?', a: 'When a proposal status is set to Sent, ForgePt. automatically sends follow-up emails to the client on your behalf based on your cadence settings. The rep also gets a reminder notification each time.' },
      { q: 'How do I customize my follow-up schedule?', a: 'Go to Settings and find the Follow-up Cadence section. Enter the number of days before the close date you want emails sent, separated by commas. Example: 30,14,7,0 sends emails 30, 14, and 7 days before close, and on the close date.' },
      { q: 'Who does the follow-up email go to?', a: 'The client receives a friendly follow-up email on behalf of the rep. The rep also receives a reminder with a direct link to the proposal. The client reply goes directly to the rep email.' }
    ]
  },
  {
    category: 'Settings & Branding',
    items: [
      { q: 'How do I switch between light and dark mode?', a: 'Click your profile icon or use the theme toggle in the sidebar to switch between light and dark mode. The setting is saved per-browser and applies across the whole app immediately.' },
      { q: 'How do I add terms and conditions to my proposals?', a: 'Go to Settings and find the Terms and Conditions section. Paste your standard terms there and they will automatically appear on the last page of every PDF proposal you generate.' },
      { q: 'How do I change my brand color?', a: 'Go to Settings and find the Brand Color field under Proposal Branding. Use the color picker or enter a hex code. Your brand color will be used in PDF headers, tables, and section headings.' },
      { q: 'Where do I set my default markup and tax rate?', a: 'Go to Settings → Rate Card. The Pricing Defaults section at the bottom has both Default Markup % and Default Tax Rate %. These apply to all new proposals as starting defaults. You can override both on any individual proposal.' },
      { q: 'What is the Rate Card?', a: 'The Rate Card (Settings → Rate Card) is where you define your labor roles, their cost to you, and what you charge clients (bill rate). When you add a labor line to a proposal and select a role, ForgePt automatically fills in the cost and calculates the markup based on your rate card. If you use the Designer, those same rates are applied when you approve a design and push labor to the proposal BOM.' },
      { q: 'How do I set up two-factor authentication (2FA)?', a: 'Go to Settings → Security and click Enable Two-Factor Authentication. Scan the QR code with an authenticator app (such as Google Authenticator or Authy), then enter the 6-digit code shown in the app to verify and activate 2FA. Once enabled, you will be prompted for a code each time you log in. To turn it off, go back to Settings → Security and click Disable.' },
      { q: 'What is my support code and where do I find it?', a: 'Your support code is a unique 8-character code found in Settings → Support. Copy it and share it with the ForgePt support team when starting a support session — it lets us quickly look up your account without needing sensitive login details.' },
      { q: 'How do I get remote support from ForgePt?', a: 'Go to Settings → Support for step-by-step instructions. For desktop support, the team uses Google Remote Desktop — install the Chrome Remote Desktop extension from the Chrome Web Store and share the one-time access code with support. For iOS, you can share your screen by starting an iPhone screen recording and mirroring it to a Mac via AirPlay, then sharing that Mac\'s screen. Have your support code ready so the team can pull up your account before the session starts.' }
    ]
  },
  {
    category: 'API & Integrations',
    items: [
      { q: 'How do I get API access?', a: 'API access is available on eligible plans. Once enabled for your account, go to Settings → API to generate keys. Contact us if you need API access enabled.' },
      { q: 'How do I generate an API key?', a: 'Go to Settings → API and click Generate Key. Give the key a name (e.g. "Salesforce Integration"), select which scopes it needs (Proposals, Clients, Jobs, Designer), then click Generate. Copy the key immediately — it will only be shown once.' },
      { q: 'How do I authenticate API requests?', a: 'Include your API key in the Authorization header of every request: Authorization: Bearer fpk_your_key_here. Keys that are revoked or belong to accounts without API access will be rejected with a 401.' },
      { q: 'What endpoints are available?', a: 'The API provides access to: POST /v1/proposals (create), GET /v1/proposals (list), GET /v1/proposals/:id (with full BOM and labor), GET /v1/clients, GET /v1/clients/:id, GET /v1/jobs, GET /v1/jobs/:id, GET /v1/drawings (list projects with drawings), GET /v1/drawings/:id (sheets list), GET /v1/drawings/:id/placements (every device with position, label, and FOV), and GET /v1/drawings/:id/bom (aggregated device list). A machine-readable OpenAPI spec is available at /v1/openapi.json.' },
      { q: 'What is the base URL for the API?', a: 'All API requests go to: https://qxypaepvmtmkhbssedki.supabase.co/functions/v1/api/v1/... — for example https://qxypaepvmtmkhbssedki.supabase.co/functions/v1/api/v1/proposals' },
      { q: 'How do I connect QuickBooks Online?', a: 'Go to Settings → Integrations and click Connect QuickBooks. You will be redirected to Intuit to authorize the connection. Once connected, ForgePt can push invoices to QBO, sync customer records both ways, and receive payment status updates automatically.' },
      { q: 'How do invoices sync to QuickBooks?', a: 'Open any invoice in ForgePt and click the QuickBooks button. Line items, tax, due date, customer, and payment terms are all sent to QBO. If the invoice was already pushed before, clicking Re-sync updates the existing QBO invoice instead of creating a duplicate. Check the Send checkbox to have QBO email the invoice to the client at the same time.' },
      { q: 'How do customers sync between ForgePt and QuickBooks?', a: 'The sync works both ways automatically. When you add or edit a client in ForgePt, they are pushed to QBO as a customer. When you add or update a customer in QBO, the webhook fires and creates or updates the matching ForgePt client within a minute or two. To do a one-time bulk import of all existing QBO customers, go to Settings → Integrations → QuickBooks → Import Customers.' },
      { q: 'Does payment status sync back from QuickBooks?', a: 'Yes — when an invoice is marked paid in QBO, a webhook fires and automatically updates the ForgePt invoice status to Paid and records the payment. If QBO emails the invoice, the status also updates to Sent. Webhooks must be registered in the Intuit developer portal for this to work.' },
      { q: 'How do I connect Zoho CRM?', a: 'Go to Settings → Integrations and click Connect Zoho CRM. You will be redirected to Zoho to authorize the connection. Once connected, use the Sync Now button to pull all your Zoho Accounts and Contacts into ForgePt. as clients and contacts. New clients you add in ForgePt. are automatically pushed to Zoho as Accounts. Zoho webhooks keep records in sync as changes happen in Zoho.' },
      { q: 'What data syncs between ForgePt. and Zoho?', a: 'The current sync covers Accounts (Zoho) ↔ Clients (ForgePt.) and Contacts (Zoho) ↔ Client Contacts (ForgePt.). Hitting Sync Now does a full pull of all your Zoho records. New clients and contacts added in ForgePt. are automatically pushed to Zoho in real time. Zoho webhooks push Account and Contact changes back to ForgePt. as they happen.' },
      { q: 'How do I connect ForgePt. to Salesforce or another CRM?', a: 'Use the REST API to pull proposal data into your CRM. Authenticate with your API key, call GET /v1/proposals to list deals with status, value, and close date, and GET /v1/clients for contact records. Most CRM tools (Salesforce, HubSpot, Zoho) support custom API integrations or you can use a tool like Zapier, Make, or n8n to automate the sync.' },
      { q: 'How do I get a BOM out of a floor plan drawing?', a: 'Call GET /v1/drawings/:id/bom with your API key. The response includes an aggregated list of every device placed on the drawing — part number, name, category, manufacturer, and quantity. Use GET /v1/drawings/:id/placements to get the full detail including position, label, notes, and FOV data for each individual device.' },
      { q: 'Can I embed the Designer in my own website or platform?', a: 'Yes — this is built for manufacturers who want to offer a design tool on their own site. The flow has four steps:\n\n1. Generate an API key with the "Designer (embed)" scope in Settings → API.\n\n2. From your server, call POST /functions/v1/embed-session (Authorization: Bearer your_api_key) to exchange it for a 2-hour session token. The API key never touches the browser. Pass user.id, user.email, and user.name in the body so each of your users gets their own isolated session — required if multiple users work simultaneously.\n\n3. Drop an iframe into your page:\n<iframe id="forgept-designer" src="https://app.goforgept.com/embed?session=SESSION_TOKEN&proposal=PROPOSAL_UUID" width="100%" height="700" frameborder="0" />\n\n4. Handle the two postMessages the iframe sends:\n\nforgept:session_expiring — fired 5 minutes before the token expires. Respond by fetching a new token from your server and posting it back:\nwindow.addEventListener("message", async (e) => {\n  if (e.data?.type !== "forgept:session_expiring") return\n  const res = await fetch("/api/embed-token", { method: "POST" })\n  const { access_token } = await res.json()\n  document.getElementById("forgept-designer").contentWindow.postMessage(\n    { type: "forgept:refresh_session", access_token },\n    "https://app.goforgept.com"\n  )\n})\n\nforgept:export — fired when the user clicks Export BOM:\nwindow.addEventListener("message", (e) => {\n  if (e.data?.type === "forgept:export") {\n    const { devices, cables } = e.data // push to your CRM or cart\n  }\n})\n\nOmit the proposal parameter to auto-create a new design project on load. Or create one first via POST /v1/proposals and pass its id.' },
      { q: 'Can I use the API with an AI agent?', a: 'Yes. The OpenAPI spec at the URL below is a machine-readable description of every endpoint. The spec URL is: https://qxypaepvmtmkhbssedki.supabase.co/functions/v1/api/v1/openapi.json\n\nFor ChatGPT: go to Explore GPTs → Create → Configure → Add actions → Import from URL, paste the spec URL, set Authentication to Bearer and paste your API key.\n\nFor Claude (or ChatGPT chats): the easier route is the built-in connector — see "How do I connect Claude to ForgePt?" under AI Agent. It needs no API key.\n\nFor n8n: add an AI Agent node with an HTTP Request tool pointed at the spec URL and your API key in the Authorization header.\n\nFor Postman: click Import, paste the spec URL, and every endpoint is imported automatically.' },
      { q: 'What are API scopes?', a: 'Scopes limit what a key can access. A key with only the Proposals scope cannot read client or job data. Assign the minimum scopes needed for each integration — for example, a CRM sync key gets Proposals and Clients, while a drawing export key gets Designer only. This limits exposure if a key is ever compromised.' },
      { q: 'How do I revoke an API key?', a: 'Go to Settings → API and click Revoke next to the key. It stops working immediately. Any integration using that key will get a 401 error and will need to be updated with a new key.' }
    ]
  },
  {
    category: 'AI Agent',
    items: [
      { q: 'What is the AI Agent?', a: 'The AI Agent is a built-in assistant that lets you create and find things in ForgePt using plain language. It appears as an orange chat button in the bottom-right corner of every page. Type something like "Create a client named Acme Corp" or "Show me the pipeline summary" and it handles the rest.' },
      { q: 'What can the AI Agent do?', a: 'The AI Agent can create clients, service tickets, tasks, and proposals — and can search for existing clients or pull a pipeline summary. Just describe what you need in plain English. Example commands: "Create a service ticket — AC unit down, high priority", "Create a proposal for Acme Corp worth $15,000", "Find clients named Smith", "What does my pipeline look like this month?"' },
      { q: 'Can the AI Agent help me with jobs and cost tracking?', a: 'Yes — when you are on a job\'s Cost Report tab, the AI Agent automatically picks up the full cost snapshot for that job: total revenue, budgeted vs. actual costs, labor hours logged, margin by category, and change order status. Just open the agent and ask things like "Are we over budget on labor?", "What\'s our projected margin?", "How many hours are left?", or "Summarize this job\'s profitability." The agent answers with the live numbers from the report — no copy-pasting required.' },
      { q: 'How do I enable the AI Agent?', a: 'The AI Agent is a feature that must be enabled by your ForgePt account manager. If you do not see the orange chat button, contact support at hello@goforgept.com to have it turned on for your organization.' },
      { q: 'Does the AI Agent see my data?', a: 'Yes — the agent is scoped to your organization only. It can only read and create records within your account. No data is shared across organizations. Conversations are not stored and are only used in-session to complete your request.' },
      { q: 'Can the AI Agent answer questions about ForgePt?', a: 'Yes — in addition to taking action, the agent can answer how-to questions about ForgePt features. For help questions you can also use the "Ask AI" panel at the top of this Help page, which is optimized for answering questions rather than creating records.' },
      { q: 'Can I use ForgePt from Claude or ChatGPT?', a: 'Yes. You can connect your own Claude or ChatGPT account to ForgePt so you can work in plain language from there — for example "What proposals are expiring this week?", "Create a client named Acme Corp", "Add 12 cameras to the Smith proposal", or "Log a call with Jane at Acme".\n\nThe assistant acts as you and only sees your company\'s data. Setup takes about two minutes and uses a ForgePt sign-in, so there is no key to copy.\n\nYou\'ll need: the AI Agent / API feature turned on for your company (Settings → AI Agent shows the setup steps when it is on), and a Claude plan that allows custom connectors or a paid ChatGPT plan.\n\nThe server URL for both is: https://app.goforgept.com/api/mcp' },
      { q: 'How do I connect Claude to ForgePt?', a: '1. In Claude (desktop app or claude.ai), open Settings → Connectors.\n2. Click Add custom connector. Name it ForgePt and paste the server URL: https://app.goforgept.com/api/mcp\n3. Click Add, then Connect. You\'ll be sent to a ForgePt sign-in page.\n4. Sign in if asked, then click Allow Access.\n5. Back in Claude, start a chat and ask something like "Show my ForgePt pipeline".\n\nOn a Claude Team or Enterprise plan, an owner adds the connector once under Organization settings → Connectors, then each person clicks Connect.' },
      { q: 'How do I connect ChatGPT to ForgePt?', a: '1. In ChatGPT, open Plugins (or Settings → Apps & Connectors).\n2. Choose Add custom MCP server. If you only see a Create button, open Advanced and turn on Developer mode first.\n3. Name it ForgePt and paste the server URL: https://app.goforgept.com/api/mcp\n4. For Authentication choose OAuth, accept the notice, and click Create.\n5. You\'ll be sent to a ForgePt sign-in page. Sign in if asked, then click Allow Access.\n6. In a new chat, turn ForgePt on from the + / tools menu, then ask something like "Show my ForgePt pipeline".\n\nChatGPT needs a paid plan for custom connectors. On Business or Enterprise workspaces, an admin may need to allow custom connectors first. On some plans ChatGPT only allows look-up actions, so it can search ForgePt but not create records. ChatGPT renames its menus often — if a label is different, look for "custom connector" or "MCP server".' },
      { q: 'My Claude or ChatGPT connection isn\'t working. What should I check?', a: '• Make sure the URL is exactly https://app.goforgept.com/api/mcp (no trailing spaces or extra path).\n• If you never saw the ForgePt sign-in page, remove the connector and add it again, choosing OAuth.\n• If you see "requires an API-enabled plan" in Settings → AI Agent, ask your ForgePt admin or hello@goforgept.com to turn the feature on.\n• Check Settings → AI Agent → Your connections. A working connection shows there with a "Last used" date. If it is missing, the sign-in didn\'t finish — connect again.\n• In ChatGPT, make sure ForgePt is switched on in the chat\'s tools menu.\n• Still stuck? Email hello@goforgept.com with which app you used and what you saw.' },
      { q: 'How do I disconnect Claude or ChatGPT?', a: 'Go to Settings → AI Agent → Your connections and click Remove next to the connection. Access stops immediately. You can also remove the connector inside Claude or ChatGPT, but removing it in ForgePt is what actually cuts off access.' },
      { q: 'Can I connect other AI tools, like Claude Code, Cursor, or Grok?', a: 'Yes — any tool that supports MCP servers with a request header. In Settings → AI Agent click + Connect an AI Agent to generate a key (copy it right away, it is only shown once). Then use the server URL https://app.goforgept.com/api/mcp with the header Authorization: Bearer your_key. For Claude Code, run:\nclaude mcp add --transport http forgept https://app.goforgept.com/api/mcp --header "Authorization: Bearer your_key"' },
    ]
  },
  {
    category: 'Notifications',
    items: [
      { q: 'What triggers a notification?', a: 'The bell icon in the sidebar shows notifications for: tasks that are due today or overdue, invoices that have passed their due date unpaid, and invoices sent by the auto-invoice engine. When a client signs a proposal, the rep who created it also receives a notification.' },
      { q: 'How do I mark notifications as read?', a: 'Click the bell icon to open the notification panel. Clicking on any individual notification marks it as read and navigates you to the related record. You can also click "Mark all read" at the top of the panel to clear all unread notifications at once.' },
      { q: 'Why am I getting task notifications every day?', a: 'If a task is overdue and still not completed, you will receive a daily notification reminding you it is outstanding. Complete or reassign the task to stop the daily reminders. Notifications are deduplicated so you only get one per task per day.' },
      { q: 'Can I get notified when an invoice is paid?', a: 'Yes — if you have Stripe or QuickBooks connected and a client pays their invoice through one of those integrations, a notification is sent to the rep linked to that invoice.' },
    ]
  },
  {
    category: 'Inventory',
    items: [
      { q: 'What is Inventory Management?', a: 'Inventory Management lets you track stock levels for products your organization holds on hand. You can see current quantities, record receiving and usage adjustments, and keep your inventory in sync with what is physically in your warehouse or van stock.' },
      { q: 'How do I add inventory items?', a: 'Go to the Inventory page and click Add Item. You can link an item directly to a product in your Product Library so pricing and part numbers stay consistent. Set an initial quantity and the system will track adjustments from there.' },
      { q: 'How do I record a stock adjustment?', a: 'Open any inventory item and click Adjust. Enter the quantity change — positive to add stock (receiving a shipment), negative to reduce it (usage on a job). Each adjustment is logged with a timestamp and optional note so you have a full audit trail.' },
      { q: 'Is inventory linked to proposals or jobs?', a: 'Inventory is currently tracked separately from proposals and jobs — it is a standalone ledger for your stock. Use the notes field on adjustments to reference a job or proposal number if you want to tie usage back to a specific project.' },
    ]
  },
  {
    category: 'Reports',
    items: [
      { q: 'What reports are available in ForgePt?', a: 'The Reports page (admin only) includes: revenue by rep, proposal win/loss rates, pipeline value by stage, invoice aging summary, and client activity. Filters let you narrow by date range, rep, and status.' },
      { q: 'Who can access Reports?', a: 'Reports are available to organization admins and sales managers only. Standard reps see their own data through the Dashboard and Pipeline pages but do not have access to the full Reports page.' },
      { q: 'Can I export report data?', a: 'Yes — most report tables have a Download CSV button that exports the filtered data. You can then open it in Excel, import it into your BI tool, or share it with stakeholders.' },
      { q: 'How current is the data in Reports?', a: 'Report data is live — it pulls directly from your current proposal, invoice, and client records every time you load or refresh the page. There is no delayed sync or caching.' },
      { q: 'What is on the Sales KPIs page?', a: 'Across the top, a ring for each metric (calls, emails, meetings, notes, proposals, deals won) shows the team total against the team target, with the change from last week or month. Managers get a leaderboard with one row per rep: each number shows actual against target, click it to see the records, and click a column to sort. Each row has Log, Targets and CSV, and Export CSV downloads the whole team. Activity by day shows when the team was busy, and the Activity feed lists what was actually logged, plus new proposals and deals won, filterable by rep and type; click an entry to open the client or proposal. Reps see only their own numbers, chart and feed.' },
      { q: 'Can I view Sales KPIs for previous months or weeks?', a: 'Yes — on the Sales KPIs page, use the ‹ and › arrows next to the period label to navigate backward or forward through past weeks and months. The label updates to show the period you are viewing (for example "Last Month" or "Aug 2026"). Click the Weekly or Monthly button at any time to jump back to the current period.' },
    ]
  },
]

const GUIDES_URL = 'https://quilled-income-ab4.notion.site/How-to-Guides-3cfe4fc05815809ab371e6095ec60ac5'

export default function FAQ({ isAdmin, featureProposals = true, featureCRM = false, featureAiAgent = false, isTechnician = false, isSalesManager = false, isPM = false }) {
  const { profile } = useProfile()
  const [openItem, setOpenItem] = useState(null)
  const [search, setSearch] = useState('')
  const [reqForm, setReqForm] = useState({ title: '', description: '', category: 'feature' })
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [submitError, setSubmitError] = useState(null)

  // Embedded help chat
  const [chatMessages, setChatMessages] = useState([])
  const [chatInput, setChatInput] = useState('')
  const [chatLoading, setChatLoading] = useState(false)
  const chatBottomRef = useRef(null)

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [chatMessages, chatLoading])

  const sendHelpMessage = async (text) => {
    const msg = text || chatInput.trim()
    if (!msg || chatLoading) return
    const newMessages = [...chatMessages, { role: 'user', content: msg }]
    setChatMessages(newMessages)
    setChatInput('')
    setChatLoading(true)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      const res = await fetch(`${SUPABASE_URL}/functions/v1/ai-agent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token}` },
        body: JSON.stringify({ messages: newMessages, helpMode: true }),
      })
      const data = await res.json()
      if (data.error) throw new Error(data.error)
      setChatMessages(prev => [...prev, { role: 'assistant', content: data.reply }])
    } catch (err) {
      setChatMessages(prev => [...prev, { role: 'assistant', content: `Sorry, something went wrong: ${err.message}` }])
    }
    setChatLoading(false)
  }

  const submitRequest = async () => {
    if (!reqForm.title.trim() || !profile?.org_id) return
    setSubmitting(true)
    setSubmitError(null)
    const { error } = await supabase.from('roadmap_items').insert({
      org_id:       profile.org_id,
      title:        reqForm.title.trim(),
      description:  reqForm.description.trim() || null,
      category:     reqForm.category,
      status:       'backlog',
      requested_by: profile.id,
    })
    setSubmitting(false)
    if (error) { setSubmitError(error.message); return }
    setSubmitted(true)
    setReqForm({ title: '', description: '', category: 'feature' })
  }

  const filtered = faqs.map(cat => ({
    ...cat,
    items: cat.items.filter(item =>
      item.q.toLowerCase().includes(search.toLowerCase()) ||
      item.a.toLowerCase().includes(search.toLowerCase())
    )
  })).filter(cat => cat.items.length > 0)

  return (
    <div className="flex min-h-screen bg-fp-inset">
      <Sidebar isAdmin={isAdmin} featureProposals={featureProposals} featureCRM={featureCRM} isSalesManager={isSalesManager} isPM={isPM} isTechnician={isTechnician} />

      <div className="flex-1 p-6 space-y-6 max-w-3xl">
        <div>
          <h2 className="text-fp-text text-2xl font-bold">FAQ & Help</h2>
          <p className="text-fp-muted mt-1">Everything you need to know about using ForgePt.</p>
        </div>

        {/* Welcome banner */}
        <div className="bg-fp-card rounded-xl p-6 border border-fp-border relative overflow-hidden">
          <div className="absolute top-0 left-0 w-1 h-full bg-[#C8622A] rounded-l-xl" />
          <div className="pl-4">
            <p className="text-fp-text font-bold text-base mb-2">Thank you for being part of ForgePt.</p>
            <p className="text-fp-muted text-sm leading-relaxed">As we continue to grow and add features, we're all building a more robust platform together. Your feedback and ideas directly shape what gets built next — keep them coming. Every suggestion gets read, and the best ones ship.</p>
            <p className="text-fp-muted text-sm mt-2">Have an idea? Use the <span className="text-fp-text font-medium">Request a Feature</span> section at the bottom of this page.</p>
          </div>
        </div>

        {/* Embedded AI Help Chat */}
        <div className="bg-fp-card rounded-xl border border-fp-border overflow-hidden">
          <div className="flex items-center gap-2 px-4 py-3 border-b border-fp-border">
            <div className="w-2 h-2 rounded-full bg-[#C8622A]" />
            <span className="text-fp-text text-sm font-semibold">Ask AI</span>
            <span className="text-[10px] text-fp-muted bg-fp-inset px-1.5 py-0.5 rounded-full">ForgePt Help</span>
            {chatMessages.length > 0 && (
              <button onClick={() => setChatMessages([])} className="ml-auto text-fp-muted hover:text-fp-text text-xs transition-colors">Clear</button>
            )}
          </div>

          {/* Messages */}
          {chatMessages.length > 0 && (
            <div className="px-4 py-3 space-y-3 max-h-72 overflow-y-auto">
              {chatMessages.map((msg, i) => (
                <div key={i} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[85%] text-sm rounded-xl px-3 py-2 ${
                    msg.role === 'user'
                      ? 'bg-[#C8622A] text-white rounded-tr-sm'
                      : 'bg-fp-inset text-fp-text rounded-tl-sm'
                  }`}>
                    <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                  </div>
                </div>
              ))}
              {chatLoading && (
                <div className="flex justify-start">
                  <div className="bg-fp-inset rounded-xl rounded-tl-sm px-3 py-2">
                    <div className="flex gap-1 items-center h-4">
                      <span className="w-1.5 h-1.5 bg-fp-muted rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                      <span className="w-1.5 h-1.5 bg-fp-muted rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                      <span className="w-1.5 h-1.5 bg-fp-muted rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
                    </div>
                  </div>
                </div>
              )}
              <div ref={chatBottomRef} />
            </div>
          )}

          {/* Prompts when empty */}
          {chatMessages.length === 0 && (
            <div className="px-4 py-3">
              <p className="text-fp-muted text-xs mb-2">Ask anything about ForgePt — or try one of these:</p>
              <div className="flex flex-wrap gap-2">
                {[
                  'How do I send a proposal to a client?',
                  'How does auto-invoicing work?',
                  'What can the AI Agent do?',
                  'How do I connect QuickBooks?',
                ].map(q => (
                  <button key={q} onClick={() => sendHelpMessage(q)}
                    className="text-xs text-fp-muted hover:text-fp-text bg-fp-inset hover:bg-fp-hover px-3 py-1.5 rounded-full border border-fp-border transition-colors">
                    {q}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Input */}
          <div className="px-4 py-3 border-t border-fp-border flex gap-2">
            <input
              type="text"
              value={chatInput}
              onChange={e => setChatInput(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && sendHelpMessage()}
              placeholder="Ask a question about ForgePt..."
              className="flex-1 bg-fp-inset text-fp-text text-sm rounded-lg px-3 py-2 focus:outline-none focus:ring-1 focus:ring-[#C8622A]/40 placeholder-fp-muted border border-fp-border"
            />
            <button onClick={() => sendHelpMessage()} disabled={!chatInput.trim() || chatLoading}
              className="bg-[#C8622A] text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-[#b5571f] transition-colors disabled:opacity-40">
              Ask
            </button>
          </div>
        </div>

        {/* How-To Guides */}
        <div className="bg-fp-card rounded-xl p-6">
          <div className="flex items-start justify-between gap-4 mb-4">
            <div>
              <h3 className="text-fp-text font-bold text-lg mb-1">How-To Guides</h3>
              <p className="text-fp-muted text-sm">Step-by-step walkthroughs for every major workflow in ForgePt. — with screenshots and examples.</p>
            </div>
            <a href={GUIDES_URL} target="_blank" rel="noreferrer"
              className="shrink-0 bg-fp-brand text-white px-5 py-2 rounded-lg text-sm font-semibold hover:bg-[#b5571f] transition-colors">
              Open Guides →
            </a>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {[
              { label: 'Building your first proposal', icon: '📄' },
              { label: 'Setting up your Rate Card', icon: '💰' },
              { label: 'Using the Designer tool', icon: '✏️' },
              { label: 'Tracking a job to completion', icon: '🔧' },
              { label: 'Reading the Cost Report', icon: '📊' },
              { label: 'Connecting QuickBooks', icon: '🔗' },
            ].map(g => (
              <a key={g.label} href={GUIDES_URL} target="_blank" rel="noreferrer"
                className="flex items-center gap-2 bg-fp-inset hover:bg-fp-hover rounded-lg px-3 py-2.5 text-xs text-fp-muted hover:text-fp-text transition-colors">
                <span>{g.icon}</span>
                <span>{g.label}</span>
              </a>
            ))}
          </div>
        </div>

        <input type="text" placeholder="Search FAQ..." value={search} onChange={e => setSearch(e.target.value)}
          className="w-full bg-fp-card text-fp-text border border-fp-border rounded-lg px-4 py-3 text-sm focus:outline-none focus:border-fp-brand placeholder-[#8A9AB0]" />

        {filtered.length === 0 ? (
          <div className="bg-fp-card rounded-xl p-6 text-center">
            <p className="text-fp-muted">No results found for "{search}"</p>
            <p className="text-fp-muted text-sm mt-2">Try a different search term or browse all categories below.</p>
          </div>
        ) : (
          filtered.map(category => (
            <div key={category.category} className="bg-fp-card rounded-xl p-6">
              <h3 className="text-fp-text font-bold text-lg mb-4">{category.category}</h3>
              <div className="space-y-2">
                {category.items.map((item, i) => {
                  const key = `${category.category}-${i}`
                  const isOpen = openItem === key
                  return (
                    <div key={key} className="border border-fp-border rounded-lg overflow-hidden">
                      <button onClick={() => setOpenItem(isOpen ? null : key)}
                        className="w-full text-left px-4 py-3 flex justify-between items-center hover:bg-fp-inset transition-colors">
                        <span className="text-fp-text text-sm font-medium">{item.q}</span>
                        <span className="text-[#C8622A] text-lg ml-4">{isOpen ? '−' : '+'}</span>
                      </button>
                      {isOpen && (
                        <div className="px-4 pb-4 pt-1">
                          <p className="text-fp-muted text-sm leading-relaxed whitespace-pre-line">{item.a}</p>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          ))
        )}

        {/* Feature request */}
        <div className="bg-fp-card rounded-xl p-6">
          <h3 className="text-fp-text font-bold text-lg mb-1">Request a Feature</h3>
          <p className="text-fp-muted text-sm mb-4">Have an idea or something you wish ForgePt could do? Let us know — we read every submission.</p>
          {submitted ? (
            <div className="bg-green-500/10 border border-green-500/30 rounded-lg px-4 py-3 flex items-center gap-3">
              <span className="text-green-400 text-sm font-semibold">Thanks! Your request has been submitted.</span>
              <button onClick={() => setSubmitted(false)} className="text-fp-muted hover:text-fp-text text-xs ml-auto transition-colors">Submit another</button>
            </div>
          ) : (
            <div className="space-y-3">
              <input type="text" placeholder="What do you need? (required)"
                value={reqForm.title} onChange={e => setReqForm(p => ({ ...p, title: e.target.value }))}
                className="w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand placeholder-[#8A9AB0]" />
              <textarea rows={3} placeholder="More detail — why would this help you or your customers?"
                value={reqForm.description} onChange={e => setReqForm(p => ({ ...p, description: e.target.value }))}
                className="w-full bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand placeholder-[#8A9AB0] resize-none" />
              <div className="flex items-center gap-3">
                <select value={reqForm.category} onChange={e => setReqForm(p => ({ ...p, category: e.target.value }))}
                  className="bg-fp-inset text-fp-text border border-fp-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-fp-brand">
                  <option value="feature">Feature</option>
                  <option value="improvement">Improvement</option>
                  <option value="bug_fix">Bug Fix</option>
                  <option value="product">Product</option>
                </select>
                <button onClick={submitRequest} disabled={submitting || !reqForm.title.trim()}
                  className="bg-fp-brand text-white px-5 py-2 rounded-lg text-sm font-semibold hover:bg-[#b5571f] transition-colors disabled:opacity-50">
                  {submitting ? 'Submitting...' : 'Submit Request'}
                </button>
              </div>
              {submitError && <p className="text-red-400 text-xs">{submitError}</p>}
            </div>
          )}
        </div>

        <div className="bg-fp-card rounded-xl p-6 text-center">
          <p className="text-fp-text font-semibold mb-2">Still have questions?</p>
          <p className="text-fp-muted text-sm mb-4">Reach out to us and we will get back to you within 1 business day.</p>
          <a href="mailto:hello@goforgept.com" className="bg-fp-brand text-white px-6 py-2 rounded-lg text-sm font-semibold hover:bg-[#b5571f] transition-colors inline-block">
            Contact Support
          </a>
        </div>
      </div>
    </div>
  )
}