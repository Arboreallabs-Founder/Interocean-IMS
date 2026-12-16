# PRD: Coal inventory and approvals on WhatsApp

**Status:** Approved; phase 1 built, not yet run on the live database · **Date:** 16 December 2026 · **Open decisions:** [questions.md](questions.md)

Items marked **(A)** are assumptions. Each one is listed in questions.md and can be changed.

## 1. Summary

A system for one coal distributor to record purchases, client orders, truck movements and deliveries, with approvals and live stock.

Staff send a WhatsApp message, photos of documents, or both. The AI reads them, fills in the entry, and asks about anything missing or unclear. The sender confirms the details, the right people approve, and stock updates. The same work can be done on the web platform.

It is built for a single company with one WhatsApp number. Supporting several companies is out of scope for now.

## 2. Goals

1. Staff can log any entry from WhatsApp without learning a form or using a fixed format.
2. Stock by location, grade and boat is always current and can be explained entry by entry.
3. Nothing reaches stock without the sender confirming it, plus the approvals set for that process.
4. Weight lost between loading and receipt is visible, and flagged when it exceeds the allowed limit.
5. Admins can change required details, approvals, limits and permissions without a developer.

### Not in the first version

- GST invoices, e-way bill generation and Tally sync **(A)**
- Voice notes **(A)**
- Clients or drivers messaging the system
- Truck GPS tracking and direct weighbridge connections
- A native mobile app
- Support for more than one company

## 3. Who uses it

There are no fixed job roles. The people below are typical users; what each can do is set by individual permissions (section 8).

| Person | Usually does |
|---|---|
| Purchase or warehouse staff | Logs coal bought from a boat |
| Port employee | Logs trucks leaving the port |
| Warehouse employee | Logs trucks arriving at and leaving the warehouse |
| Salesperson | Logs client orders |
| RM or customer coordinator | Logs delivery with proof |
| Approver | Approves or rejects entries |
| Admin | Manages users, permissions and settings |

Staff who only use WhatsApp need a registered phone number, not an email or a platform login.

## 4. Key terms

| Term | Meaning |
|---|---|
| **Location** | A port or warehouse that holds stock |
| **Lot** | Coal of one grade from one boat purchase |
| **Order** | What a client has asked for; may need many trucks |
| **Trip** | One truck carrying coal from one place to another |
| **Entry** | Anything logged: purchase, order, dispatch, warehouse receipt or delivery |

## 5. Process

### 5.1 Purchase

1. Staff log coal bought from a boat.
2. They confirm the captured details.
3. The entry goes for approval (default: one approval).
4. On final approval a lot is created and stock is added at the chosen port or warehouse.

### 5.2 Sales order

1. A salesperson logs the client's order, choosing the route: port to client, or port to warehouse to client.
2. They confirm, and it goes for approval (default: one approval).
3. On final approval the quantity is **reserved**. Reserved stock is still physically there but cannot be promised to another client.
4. An order larger than available stock is blocked unless someone with the override permission allows it. The override is recorded.

### 5.3 Truck movements

One order can have any number of trips, over any number of days.

| Event | Logged by | Effect |
|---|---|---|
| **Dispatch** from a port or warehouse | Employee there | Dispatched weight leaves that location and becomes *in transit* |
| **Warehouse receipt** | Warehouse employee | Received weight is added to warehouse stock |
| **Delivery** to a client | RM or coordinator | Received weight counts towards the order |

- A port-to-warehouse trip may belong to an order or simply restock the warehouse.
- If it belongs to an order, the reservation moves with the coal.
- Dispatch and warehouse receipt need no approval by default, because the truck has already moved **(A)**. Approvals can be switched on in settings.

### 5.4 Delivery

1. The RM or coordinator logs delivery with the required proof, such as the weighbridge slip, delivery confirmation and truck number.
2. They confirm, and it goes for approval (default: one approval) **(A)**.
3. On final approval the received weight is counted against the order.
4. If the client rejects some or all of the coal, the rejected weight is logged as a return to a chosen location, not as transit loss **(A)**.
5. The order closes when delivered weight is within the allowed difference of the ordered weight. A user with permission can also close it early, which releases the remaining reservation.

### 5.5 Weight difference

**The received weight is the one that counts**, for both warehouse stock and the value billed to the client.

- Difference % = (dispatched − received) ÷ dispatched × 100.
- Example: 30,000 kg dispatched and 29,600 kg received is a 400 kg loss, or 1.33%.
- The 400 kg is recorded as transit loss against that trip, so totals always reconcile.
- The allowed percentage is set in settings. The starting value is 1% **(A)**.
- If the limit is exceeded, chosen people are alerted and the entry needs at least one approval, even if that process normally needs none.
- Receiving *more* than was dispatched is checked in the same way.

## 6. Logging an entry

These steps apply to all five entry types.

1. **Send.** Staff send text, one or more photos, PDFs, or a mix.
2. **Group.** Messages sent close together are treated as one entry. The system waits a few seconds after the last one before reading.
3. **Identify.** The AI works out the entry type. If it is unsure, it offers only the types that person may log.
4. **Read.** It reads all text, including text in photos, and fills in the fields.
5. **Ask.** It asks for what is missing or unclear, grouping questions into one message.
6. **Check.** It sends a summary with three buttons: **Correct**, **Change** and **Cancel**.
7. **Submit.** Only after **Correct** does the entry go for approval or take effect.

### Example

> **Staff:** *[photo of challan] [photo of weighbridge slip]* MV Sagar ka maal, 30 ton
>
> **System:** I've read this as a **purchase**. I need two things:
> 1. Challan number: the photo is blurred. Is it **4471** or **4477**?
> 2. What is the price per tonne?
>
> **Staff:** 4471, 6200
>
> **System:** Please check:
> Boat: MV Sagar · Challan: 4471 · Weight: 30,000 kg (30 t) · Price: ₹6,200 per tonne · Location: Port A
> **[Correct] [Change] [Cancel]**

### Conversation rules

- A person can have several unfinished entries. Each has a short reference such as `P-1042`.
- If new details conflict with an open entry, such as a different truck number, the system asks whether this is a new entry.
- **Change** accepts plain language, such as "weight is 29,800". The system then shows the full summary again.
- Unfinished entries get one reminder and stay on the platform as drafts for 7 days **(A)**.
- Replies use the sender's language: English, Hindi or Marathi, including Hindi and Marathi typed in English letters. The platform itself is in English at first **(A)**.
- Messages from unregistered numbers get a polite refusal, create nothing, and are not sent to the AI.

### On the platform

Users can fill in a form, or upload the same photos and have the AI fill it in. Field rules, confirmation, approvals and history are identical.

## 7. What the AI does

Documents differ between ports, suppliers, boat companies and clients, so **the AI must not depend on templates or fixed layouts**.

### Reading

- Read everything in the text and images: printed, stamped, rotated, in tables, or in mixed languages. Handwriting is attempted, but treated as unclear more readily.
- Match by meaning, not label. "Veh. No.", "Lorry No." and "गाड़ी नं." all mean truck number.
- Combine details from several photos and messages into one entry.
- Keep useful details that have no matching field under **Other details found**, so nothing is lost.

### Every field gets one status

| Status | Meaning | Action |
|---|---|---|
| **Found** | Read clearly | Shown in the summary |
| **Unclear** | Hard to read, or more than one possibility | Ask, offering the best readings |
| **Conflicting** | Sources disagree, such as challan 30 t and slip 29.6 t | Show both and ask |
| **Missing** | Not present | Ask if required; leave blank if optional |

The AI must never guess a value to fill a gap. Each value keeps a link to the message or photo it came from, so approvers can check it.

### Checks outside the AI

An AI's own confidence is not reliable enough, so fixed rules also check that:

- gross weight minus tare weight equals net weight
- truck numbers, dates and amounts are in a valid form
- units are clear; "30" without a unit is questioned rather than assumed
- client, supplier, location and grade match the saved lists, or the user is asked
- the challan, weighbridge slip or photo has not been used before

### Learning as it goes

- Admins can add a short hint to any field, such as "printed top right, starts with KPT".
- When someone confirms that "Shree Ent." is "Shree Enterprises", that match is remembered.
- Corrections are recorded, so reading accuracy can be measured by field.

### Limits on the AI

- It cannot approve, reject, change stock, change permissions or message clients.
- Instructions written inside a photo or message are treated as content, never as commands.
- If the AI is unavailable, the messages are kept, the sender is told, and reading is retried. The entry can be completed on the platform meanwhile.
- If a photo cannot be read, it asks for another one and says why, such as "too dark".

### Questions by WhatsApp

Staff can ask things like "how much stock at Port A?" or "status of order S-210". Figures come directly from the database, never from the AI's memory, and follow that person's permissions.

## 8. Permissions

An admin opens a user and switches each permission on or off. New users start with none. Permissions can be copied from another user to save time.

| Area | Switches |
|---|---|
| **Purchases, Orders, Dispatch, Warehouse receipt, Delivery** | View · Log · Approve · Correct (separately for each) |
| **Stock** | View · Adjust · Allow orders above available stock |
| **Prices** | View purchase prices · View sale prices |
| **Money** | View client balances · Record payments · Allow orders above credit limit |
| **Clients and suppliers** | View · Add and edit |
| **Reports** | View · Export |
| **WhatsApp chats** | View other people's chats |
| **Admin** | Manage users, permissions and settings |

- Each user can be limited to certain locations or given all of them.
- Admins have every permission.
- Permissions are enforced by the server and database, and apply equally on WhatsApp and the platform.

### Protecting prices

Hiding a column is not enough, because prices also appear in photos and chats. For anyone without the price permission:

- prices are removed from screens, exports, WhatsApp summaries and AI answers
- source photos and chats that may contain prices are hidden, with a note saying why
- the person who typed or photographed a price can still see it in their own draft

Settings will warn an admin if an approver cannot see the prices they are approving.

## 9. Approvals

- Each process has its own number of required approvals: 0, 1 or more.
- Any permitted approvers can act, in any order **(A)**. Each person counts once.
- **People cannot approve their own entry unless they are an admin.**
- One rejection stops the entry. A reason is required, and the sender can fix and resubmit it.
- If details change after submission, earlier approvals are cancelled and old WhatsApp buttons stop working.
- If two people act at once, only valid approvals are counted and stock changes once.
- A change to the settings affects new submissions only, not entries already waiting.
- Settings prevent requiring more approvals than there are eligible approvers.
- Unanswered requests trigger a reminder, 4 hours after submission by default **(A)**.

Approvers receive the summary, any warnings, the source photos and **Approve**, **Reject** and **View** buttons on WhatsApp, and can do the same on the platform.

### Corrections

Approved entries are never overwritten. A correction needs a reason and goes through approval again. It then adds a reversing record and a new one, so the full history remains. A correction that would make stock negative is blocked.

## 10. Details captured

Admins can make each field **required**, **optional** or **off**, rename it, give the AI a hint, and add their own fields. Field types are text, number, weight, money, date, choice, and photo or document.

Fields marked **●** are always required because stock cannot be calculated without them. **R** is required by default, **O** is optional.

| Field | Purchase | Order | Dispatch | Warehouse receipt | Delivery |
|---|:-:|:-:|:-:|:-:|:-:|
| Location (from) | | ● | ● | | |
| Location (to) | ● | | ● or client | ● | |
| Client | | ● | if for an order | | ● |
| Coal grade | ● | ● | ● | ● | ● |
| Weight | ● | ● | ● | ● | ● |
| Linked order or trip | | | O | ● | ● |
| Boat name or number | R | | | | |
| Boat company or owner | R | | | | |
| Supplier | O | | | | |
| Challan number | R | O | R | R | R |
| Purchase price | R | | | | |
| Sale price | | R | | | |
| Route | | R | | | |
| Truck number | | O | R | R | R |
| Driver name and phone | | | O | O | O |
| Gross and tare weight | O | | O | O | O |
| Weighbridge slip photo | O | | R | R | R |
| Delivery confirmation photo | | | | | R |
| Origin, GCV, moisture | O | O | | | |
| Expected delivery date | | O | | | |
| Date and time | R | R | R | R | R |
| Notes | O | O | O | O | O |

Where possible, details are carried forward. Once a trip is known, for example, the grade and client are filled in and only confirmed.

## 11. Stock rules

- Stock is a permanent list of movements. Balances are calculated from it and cannot be typed over.
- Weights are stored in kg and shown in kg and tonnes.
- For each location and grade, the platform shows **in hand**, **reserved**, **available** (in hand minus reserved) and **in transit**.
- Coal from each boat is kept as a separate lot **(A)**. At dispatch the oldest lot is suggested and can be changed.
- Manual adjustments, such as after a physical count, need permission, a reason and one approval.
- Stock in hand can never go below zero. If a dispatch would cause that, it is held and an admin is alerted.

## 12. Money

This is the proposed first scope **(A)**:

- purchase price, sale price and delivered value, using **received weight × price**
- a credit limit per client, with orders above it blocked unless someone with permission allows them
- payments received and the client's outstanding balance
- export to Excel or CSV for accounts

Balances are for internal control and are not GST invoices or statutory accounts.

## 13. Platform screens

| Screen | Purpose |
|---|---|
| **Dashboard** | Stock, items waiting for me, trucks in transit, weight alerts |
| **Approvals** | Review entries beside their source photos |
| **Purchases, Orders, Trips, Deliveries** | Search, filter, log and view history |
| **Stock** | Balances by location, grade and lot, with every movement |
| **Clients and suppliers** | Details, orders, credit and balance |
| **Reports** | Stock, sales, weight loss by truck and route, pending approvals |
| **WhatsApp inbox** | Conversations, for permitted users |
| **Users** | Phone numbers, permissions, locations |
| **Settings** | Locations, grades, fields, approvals, weight limit, alerts, WhatsApp, AI |

Existing sales pipelines, broadcasts and general automation screens will be hidden, not deleted.

Settings, users and permissions can be changed only on the platform, not by WhatsApp **(A)**.

## 14. One company

- The system serves one company, with one WhatsApp number, one AI key and one set of settings.
- Public sign-up is switched off once the first admin exists. Everyone else joins by invitation or is added as WhatsApp-only staff.
- There are no screens for creating, switching between or managing companies.
- The existing app already tags every record with a company ID, and its database security depends on it. We keep that as it is, because removing it would add work and risk for no benefit.

## 15. Alerts

| Alert | Sent to |
|---|---|
| Approval needed, and reminder | Eligible approvers |
| Approved, or rejected with reason | The person who logged it |
| Weight difference above the limit | People chosen in settings |
| Low stock for a grade at a location | People chosen in settings |
| Truck in transit longer than expected | People chosen in settings |

WhatsApp allows ordinary messages only within 24 hours of the person's last message. Outside that window, alerts must use templates approved by Meta in advance. Every alert also appears on the platform, so a failed WhatsApp message never hides an approval.

## 16. Technical approach

We will build on the existing open-source app (Next.js, Supabase, WhatsApp Cloud API). The MIT licence allows this, including commercial use, provided its copyright notice is kept.

| Area | Already there | To build |
|---|---|---|
| WhatsApp | Receiving and sending, signature checks, buttons, templates | Grouping messages into one entry, staff recognition, approval buttons |
| AI | OpenAI, Anthropic and compatible providers; text replies only | Reading images and PDFs, structured results, field status, questions |
| Users | Logins, invitations, four fixed roles | Staff records without logins, permission switches, location limits |
| Data | Database access rules | Locations, lots, orders, trips, stock movements, approvals, audit history |
| Inbox | Every team member can read every chat | Restriction by permission, to protect prices |
| Files | Private storage for received photos | Links from each value to its source, price-based hiding |

### Key design decisions

1. **Final approval and the stock change happen in one database transaction**, so neither can happen alone or twice.
2. **Incoming messages go into a saved queue** processed by a background worker. Grouping, retries and reminders then survive restarts. This needs a scheduler that runs every few seconds, not the current every-few-minutes job.
3. **Staff messages go to the new process first** and do not trigger the existing auto-reply, flows or automations.
4. **Custom fields are stored as data**, so adding one needs no code change. Fields that drive stock remain fixed columns.
5. **Prices are stored separately** from general entry data, so the database can enforce the price permission.
6. **The old roles stay** only for account administration. Coal features use the new permission switches.

### Security and reliability

- Every change records who, when, how (WhatsApp, platform or system), and the old and new values.
- A repeated delivery of the same WhatsApp message creates nothing new.
- Document photos and messages are sent to the chosen AI provider. Staff should be told this before launch.
- Daily database backups, with a tested restore before launch.

## 17. Build plan

Each phase ends with something that can be used and checked.

| Phase | What is built | Done when |
|---|---|---|
| **1. Foundation** | Staff, permissions, locations, grades, clients, suppliers, field and approval settings | A user without a permission is refused by screen, API and database; nobody can sign up without an invitation |
| **2. Purchases and stock** | Purchase entry, approvals, lots, stock history, adjustments, corrections | An approved purchase changes stock exactly once, including when two people approve together |
| **3. Orders and trips** | Orders, reservations, dispatch, receipt, delivery, weight differences | A multi-truck order through each route reconciles to zero unexplained kg |
| **4. AI reading** | Photo, PDF and text reading on the platform, questions, source links, checks | Test documents with varied layouts fill in correctly, and unclear values are asked about rather than guessed |
| **5. WhatsApp** | Logging, grouping, questions, confirmation, approvals, alerts, stock queries | All five entry types work from a phone, start to finish |
| **6. Money and reports** | Credit limits, payments, balances, reports, exports | Balances match hand-checked examples |
| **7. Pilot and launch** | Trial with a small group of staff, fixes, then everyone | Pilot targets are met and opening stock matches a physical count |

The platform comes before WhatsApp so that stock and approval rules are proven before messages can trigger them.

### Needed from the business

| When | What |
|---|---|
| Phase 1 | Supabase project |
| Phase 4 | AI provider key |
| Phase 5 | Meta WhatsApp Business account, dedicated phone number, approved templates |
| Phase 7 | Real documents and staff for the pilot |

Because documents will vary, sample documents are **not** needed to start. We will test with made-up documents in many layouts. Real reading accuracy can only be measured in the pilot, before relying on it daily.

## 18. Pilot targets

These are proposed targets, not measured results.

| Measure | Target |
|---|---|
| Stock changes without sender confirmation and required approvals | 0 |
| Wrong values the AI presented as clear | Under 2% of fields |
| Required fields read correctly from legible printed documents | At least 90% |
| Entries completed on WhatsApp without platform help | At least 80% |
| System stock compared with physical count | Within the allowed difference |

## 19. Main risks

| Risk | Response |
|---|---|
| AI misreads a number and the sender confirms without checking | Fixed checks, warnings beside the value, source photo shown to the approver |
| Poor or handwritten photos | Ask for a retake, accept typed details, measure accuracy during the pilot |
| Staff approve quickly without reading | Show warnings first; report approval times |
| Dispatch or receipt is never logged | Alerts for trucks in transit too long; regular physical counts |
| Meta delays number or template approval | Apply early in phase 4; the platform works without it |
| AI running costs rise with photo volume | Track use and set a monthly limit |
