# Open questions

Companion to [PRD.md](PRD.md). Work can start with the assumptions below. Write an answer in the **Answer** column to change one.

## Please confirm first

Your earlier answers could be read more than one way, or the choices are costly to change later.

| # | Question | Assumption for now | Needed by | Answer |
|---|---|---|---|---|
| 1 | Must each boat's coal stay separate, or does it mix in the yard? | Grade is tracked and each boat's coal is kept as a separate lot | Phase 2 | Confirmed |
| 2 | Does delivery need approval, or does logging it with proof close it? | It needs one approval; can be changed in settings | Phase 3 | Confirmed |
| 3 | How much money handling is needed? | Prices, credit limits, payments and balances now; GST invoices and Tally later | Phase 6 | Confirmed |
| 4 | Do truck dispatch and warehouse receipt need approval? | No, unless the weight difference is above the limit; can be changed in settings | Phase 3 | Confirmed |

## Process

| # | Question | Assumption for now | Needed by | Answer |
|---|---|---|---|---|
| 5 | What weight difference is allowed at first? | 1%; can be changed in settings | Phase 3 | |
| 6 | When several approvals are needed, must they happen in a set order? | No, any permitted approvers in any order | Phase 2 | |
| 7 | Should larger orders need more approvals than smaller ones? | No, one number per process | Phase 2 | |
| 8 | If the boat's paper weight differs from the weight received, which is paid for? | Received weight is used for stock; both are recorded | Phase 2 | |
| 9 | Can one truck carry coal for two clients or of two grades? | No, one truck trip has one client and one grade | Phase 3 | |
| 10 | What happens if a client rejects coal or accepts only part of a truck? | The accepted weight is delivered; the rest is returned to a chosen location | Phase 3 | |
| 11 | Are transport costs and truck owners tracked? | No, only truck and driver details | Phase 6 | |
| 20 | Is the purchase price per tonne, or for the whole lot? | Per tonne; the total is calculated from the weight | Phase 2 | |
| 21 | Who can approve a stock adjustment? | Anyone else who may adjust stock, or an admin | Phase 2 | |

## WhatsApp and AI

| # | Question | Assumption for now | Needed by | Answer |
|---|---|---|---|---|
| 12 | Are voice notes needed? | Not in the first version | Phase 5 | |
| 13 | Should the platform screens also be in Hindi and Marathi? | WhatsApp replies in all three; platform in English first | Phase 5 | |
| 14 | How long before an approver is reminded? | 4 hours; can be changed | Phase 5 | |
| 15 | How long are unfinished entries kept? | 7 days | Phase 5 | |
| 16 | Should admins be able to change settings by WhatsApp? | No, only on the platform, for safety | Phase 5 | |

## Operations

| # | Question | Assumption for now | Needed by | Answer |
|---|---|---|---|---|
| 17 | What opening stock should be loaded at launch? | Entered by an admin as approved opening entries | Phase 7 | |
| 18 | How long must photos and records be kept? | Kept indefinitely | Phase 7 | |
| 19 | What will the product be called? | "Coal IMS" as a working name | Phase 7 | |

## Already decided

| Topic | Decision |
|---|---|
| Trucks per order | One order can use many trucks |
| Truck logging | Port employee logs departure; warehouse employee logs arrival |
| Weight that counts | The weight received |
| Allowed weight difference | A percentage, editable in settings |
| Approvals | Number required is set per process, and can be one |
| Approving your own entry | Admins only |
| Prices | Visible only with permission |
| Roles | No fixed roles; permissions are switched on per user |
| Languages | Mostly English, also Hindi and Marathi |
| Documents | Layouts vary, so the AI must read any format |
| Companies | One company only for now; not multi-tenant |
