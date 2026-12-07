# Distributed Solar Installation & Operations

**V2.0 · Requirements for review**<br>
For distributed solar in Thailand. Business dates and deadlines use Thailand time (ICT).

## Product goals and scope

A small internal team supports thousands of dispersed household and business sites. A single site ID connects survey, installation, stock issue, handoff and seven years of operations. Dispatch logs repair requests coming from phone or chat, and field technicians can find sites, navigate and record work from their phones.

| Priority | Deliverable |
| --- | --- |
| P0 | Site and equipment registry, Excel imports and batch updates |
| P0 | Household surveys, six installation and grid stages, and operations handoff |
| P0 | Warehouse balances, receipt and issue history, daily materials and low-stock alerts |
| P0 | Seven-year service terms, operational maps, Google Maps directions and dispatch |
| P0 | Repair work orders, recurring inspections, mobile workspace and basic metrics |
| P0 | Simplified Chinese, English and Thai UI and Markdown requirements |
| P1 | Nearby open work, warranty alerts, offline work, replacements, spare parts and monthly reports |

Internal survey crews, installation leads, warehouse staff, dispatchers and service technicians share the site registry. Production employee accounts identify who performed a change. A resident portal, equipment telemetry, cross-system integration, multi-warehouse transfers, LINE notifications and route optimization are future scope.

## Survey and installation

Each household gets a stable site ID. The survey records the resident name, meter number, street address, precise coordinates, arrival instructions, and survey date. Supporting documents are the ID card copy, house registration copy, house frontage photo and house number photo. The public demo records sample attachment statuses. The installation plan records the team, installation date and kit. Coordinates can be collected on a phone or entered manually.

| Stage | Example evidence |
| --- | --- |
| Not started | Site preparation and material delivery |
| Installation underway | Work in progress, PV array, inverter and combiner wiring |
| Installation complete | Commissioning and completion photos |
| Bidirectional meter installed | Meter and nameplate |
| Grid application submitted | Submission receipt |
| Grid connection approved | Approval proof |

Team leads record the date, operator, notes and photos at every stage. Stages advance in order. The dashboard totals households by current confirmed stage and handoff status. The demo accepts up to three test photos per entry and has a sample photo. The production system preserves change history and versions.

## Handoff and seven-year service

After grid approval, confirm handoff, its date and the service owner. Keep the site ID, coordinates and installation history. The demo calculates expiry seven calendar years from the handoff date. A leap-day start uses the last day of that month in a non-leap expiry year. Contract start rules remain open for review. Existing sites can add the contract start date and its basis. Remaining days use Thai local dates. Expiry starts on the end date and does not change warranties or inspection intervals. The service map colors sites in term, expiring within 90 days, expired, and unrecorded or pending. The installation map colors each current stage. Site markers link to details and Google Maps directions.

## Warehouse

Track stock by material code and model, with an inventory unit and minimum. The ledger derives on-hand stock from opening balances, receipts and confirmed issues. Receipts include date, model, quantity, operator and optional notes. Balances below minimum trigger alerts.

Select a planned installation day and optionally a team. Sum each household kit's bill of materials by model and show pending and already-issued households separately. Projected balances support picking. Confirming a batch records the households, quantities, planned date and actual issue date. Recheck the household issue status and current stock before writing the entire batch. Any shortage holds the batch. An already-issued household is excluded from the next batch. The demo provides fixed 6 kWp and 10 kWp kits. Confirm actual models, bills of materials, additional draws and returns before production.

## Work orders and inspections

Log the site, issue, request source, schedule, priority and assignee. The assignee starts work, records results and photos and submits for completion or supervisor acceptance. Reassigning, rescheduling, holding, returning, cancelling and reopening preserve the action history. Create a related repair from an inspection finding. Active sites can generate new operations work. Excel imports validate every row before writing and batch updates use the site ID to update the owner or enabled inspection interval.

Recurring plans use fixed due dates or the actual completion date. Each plan and due date may produce only one work order. The default lead time is 14 days, with alerts for dispatch at seven days and assignees at one day. Generated orders keep their original checklist. Cancellation does not reissue the same order. Dispatch shows the next seven days and can assign work in bulk.

## Maps and offline work

The maps display sites, open work, installation stages and service terms. Nearby tasks can be ranked by straight-line distance from an existing site or the device location, with 5, 10 and 30 km filters. Device location requires browser permission and coordinates can be entered manually. Google Maps calculates driving routes using the stored coordinates. The demo basemap uses OpenStreetMap.

Offline work uses previously loaded tasks and saves notes and photos on the device. Submission resumes on reconnect. Production needs idempotent submissions and a dispatch process for records affected by reassignment or cancellation while offline.

## Warranty and monthly reports

Show warranty alerts starting 30 days before expiry. Equipment replacement preserves old and new serials, date, reason and optionally its work order. Spare part usage records quantity, unit, date, site and operator. The monthly report includes work orders logged or completed that month, with current open and overdue totals. Choose all sites or one site, then print or save PDF and export Excel details.

## Accounts and multi-device sync

Account Management provides four roles. Senior administrators can manage all business records and user permissions. Read-only administrators can view and export business records. Installation team members can update their own team’s construction records and work on tickets assigned to them. Field surveyors can create surveys and complete their own assignments until construction starts. A senior administrator can send a survey with just the site name and area so field staff can collect meter details, coordinates, and documents on site. Every user can change their own password.

All accounts, site records, pre-surveys, 6-stage construction jobs, work tickets, equipment ledgers, and inventory ledger movements persist in a single normalized relational SQLite database (`solar_ops.sqlite3`) via transactional per-entity REST endpoints so concurrent edits on separate entities never overwrite one another, while mobile field work queues offline ticket submissions independently per ticket and resumes on reconnect. Photos are compressed client-side to JPEG within 1 MB before upload—raw originals are not stored—and orphan uploads are cleaned automatically after retention. Sensitive ID/household photos enforce access limited to administrators and the assigned surveyor, `no-store` headers, and server access logging.

## Initial seed data and scope

First-time workspace initialization seeds sample sites (with 7-year O&M terms), construction jobs, inventory, and sample photos for walkthrough testing. All subsequent edits persist directly to normalized server tables; resetting the workspace clears sample data cleanly inside a single database transaction. Confirm warranty thresholds, report formats, contract start rules, and material kits with stakeholders prior to production cutover.

[Google Maps URLs](https://developers.google.com/maps/documentation/urls/get-started) · [OpenStreetMap](https://www.openstreetmap.org/copyright)
