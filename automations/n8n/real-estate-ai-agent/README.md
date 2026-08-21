# Real Estate AI Agent (n8n)

A single n8n workflow that runs a bilingual (Hindi / English / Hinglish) real
estate assistant across three inbound channels — WhatsApp, Meta lead ads, and
voice — plus an automated follow-up sequence for clients who go quiet.

This directory is standalone. It is not part of the pnpm workspace, has no build
step, and nothing in `packages/` or `examples/` imports it.

```
workflow.json    the importable n8n workflow
validate.mjs     structural checks (run before importing)
README.md        this file
```

## What it does

```mermaid
flowchart LR
  WA[WhatsApp webhook] --> ACK1[Ack 200] --> P1[Parse message] --> N
  META[Meta lead webhook] --> ACK2[Ack 200] --> P2[Fetch lead via Graph API] --> N
  VOICE[Voice webhook] --> P3[Parse transcript] --> N

  N[Normalize input] --> AGENT[AI agent<br/>gpt-4o-mini + buffer memory]

  AGENT -.tool.-> T1[Get_Available_Properties]
  AGENT -.tool.-> T2[Save_Booking_And_Assign_Broker]
  AGENT -.tool.-> T3[Mark_Client_For_Followup]

  AGENT --> EX[Extract reply] --> RT{Channel?}
  RT -->|whatsapp / meta| SEND[Send WhatsApp reply]
  RT -->|voice| VR[Respond to voice webhook]

  T2 --> BR[Assign broker] --> SH[(Bookings sheet)] --> TG[Telegram to broker]
  T3 --> FQ[(Follow_Up_Queue sheet)]

  CRON[Every 4h] --> READ[(Read queue)] --> DUE[Filter due] --> MSG[Compose] --> OUT[Send] --> UPD[(Update count)]
```

Three inbound channels converge on one normalizing node, so the agent, its
memory, and its tools exist once rather than once per channel. The two
side-effecting tools re-enter the same workflow through an **Agent Tool Call
Entry** trigger, which is why the workflow contains five trigger nodes.

## Setup

### 1. Validate, then import

```bash
node automations/n8n/real-estate-ai-agent/validate.mjs
```

It checks for duplicate JSON keys, connections pointing at nodes that do not
exist, orphaned nodes, sub-nodes not attached to an agent, syntax errors inside
Code nodes, and `$('Node Name')` references that do not resolve — then lists
every placeholder you still need to replace. It exits non-zero on any error, so
it drops straight into a pre-commit hook or CI step.

Then import `workflow.json` via **Workflows → Import from File** in n8n.

### 2. Credentials

| Node | Credential | Notes |
| --- | --- | --- |
| OpenAI GPT-4o Mini | OpenAI API | any chat model works; swap the node to use Anthropic/Gemini if preferred |
| Save Booking / Follow-up queue / Get Pending | Google Sheets OAuth2 | one credential shared by four nodes |
| Notify Broker via Telegram | Telegram Bot API | the bot must already be a member of each broker chat |

The credential `id`/`name` pairs in the JSON are placeholders — reselect the real
credential in each node after import.

### 3. Placeholders

| Placeholder | Where | What to put |
| --- | --- | --- |
| `YOUR_META_VERIFY_TOKEN` | both verification IF nodes | the token you type into the Meta webhook setup form |
| `YOUR_META_ACCESS_TOKEN` | 3 HTTP nodes | permanent system-user token, not a 24h dev token |
| `YOUR_PHONE_NUMBER_ID` | 2 send nodes | WhatsApp Business phone number ID |
| `YOUR_GOOGLE_SHEET_ID` | 4 Sheets nodes | the `/d/<id>/` segment of the sheet URL |
| `BROKER_CHAT_ID_1..3` | Assign Broker code node | Telegram chat IDs (negative for groups) |
| `YOUR_COMPANY_PHONE`, `YOUR_WEBSITE` | follow-up template 3 | contact details in the final message |

Nothing here reads from environment variables — n8n expressions in this workflow
are literal. If you would rather not have tokens inside the workflow JSON, move
each `Authorization` header onto a **Header Auth** credential and switch the HTTP
nodes to `Authentication: Generic → Header Auth`.

### 4. Google Sheet

Create one spreadsheet with two tabs. Header row must match exactly.

**`Bookings`**

```
Booking Date | Client Name | Phone Number | Property Name | Budget | Visit Date | Source | Broker Assigned | Status | Notes
```

**`Follow_Up_Queue`**

```
Added Date | Client Name | Phone Number | Reason | Property Interest | Follow Up Count | Last Follow Up | Status | Source
```

`Phone Number` is the match key for both follow-up writes, so it must be unique
per client. Dates are written as `dd/MM/yyyy HH:mm`; the filter node parses that
format explicitly rather than trusting `Date.parse`.

### 5. Meta webhooks

Both the WhatsApp webhook and the lead-ads webhook accept `GET` and `POST` on the
same path, because Meta verifies a subscription with a `GET` carrying
`hub.mode` / `hub.verify_token` / `hub.challenge`, then delivers events by `POST`
to that same URL. Each webhook's first node checks for the handshake, echoes
`hub.challenge` back as plain text when it matches, and otherwise falls through
to the event path.

Callback URLs (production, not test):

```
https://<your-n8n>/webhook/realstate-whatsapp
https://<your-n8n>/webhook/realstate-meta-lead
```

Subscribe the WhatsApp app to the `messages` field and the lead app to the
`leadgen` field.

### 6. Voice

`POST https://<your-n8n>/webhook/realstate-voice-call` returns
`{ "response": "...", "sessionId": "...", "timestamp": "..." }`. Adapt
**Voice Webhook Response** to whatever envelope your voice platform expects —
VAPI's custom-LLM and tool-call endpoints each want a different shape, so this
node is deliberately generic.

## Production constraints worth knowing

- **The 24-hour window is the big one.** WhatsApp only allows free-form business
  messages within 24 hours of the customer's last message. The follow-up sequence
  fires at 24-hour-plus intervals by design, so **template 1 onwards will be
  rejected by the Cloud API unless you send an approved message template**.
  Replace the body of *Send Follow-up WhatsApp* with a `type: "template"` payload
  and get the three variants approved in Meta Business Manager before enabling
  the schedule. Replies inside the conversation (the *Send WhatsApp Reply* node)
  are unaffected — those are always inside the window.
- **Memory is in-process.** `memoryBufferWindow` holds the last 20 turns in the
  n8n instance's RAM. It is wiped by a restart and is not shared across a
  multi-replica deployment. Swap in Redis or Postgres chat memory if either
  matters.
- **The property catalogue is hardcoded** inside `Get_Available_Properties`. That
  is intentional — it is what stops the model inventing prices. Point it at
  Sheets or Postgres when the list outgrows a handful of listings, but keep the
  lookup in a tool rather than in the system prompt.
- **No inbound deduplication.** Acking Meta within milliseconds makes retries
  unlikely, but a redelivered `message.id` would be processed twice. If you see
  duplicates, key a short-lived cache off `messageId` in *Parse WhatsApp
  Message*.
- **Self-referencing sub-workflow calls** require `callerPolicy:
  workflowsFromSameOwner` (already set) and the workflow to be **saved and
  active** — the tools resolve `{{ $workflow.id }}` at runtime, so they cannot
  work in an unsaved draft.

## Changes from the original draft

The version this was derived from would not have run end to end. The substantive
fixes, in rough order of severity:

**Would not import or execute correctly**

1. `WhatsApp Webhook Trigger` had **two `parameters` keys**. `JSON.parse` keeps
   only the last, so `httpMethod`, `path`, and `responseMode` were silently
   discarded and the node imported unconfigured. `validate.mjs` now fails on any
   duplicate key.
2. All three tools pointed at `{{ $workflow.id }}`, but the workflow contained
   **no Execute Workflow Trigger**, so every tool call errored. Added an *Agent
   Tool Call Entry* trigger plus an action switch; `Get_Available_Properties`
   became a Code tool since it needs no side effects.
3. The agent node carried a `model` parameter it does not accept and no
   `promptType`/`text`, so it received no user input. Now
   `promptType: "define"` with `text: {{ $json.input }}`.
4. `Format Voice Response` and `Webhook Response Meta` had **no inbound
   connections** — the voice path ran the agent and then tried to answer the
   caller over WhatsApp. Added a channel switch after the agent.

**Wrong results at runtime**

5. `Extract Agent Response` fanned out to `Assign Broker` unconditionally, so
   **every single inbound message wrote a booking row and paged a broker**.
   Broker assignment now happens only inside the booking tool.
6. The memory node's session key referenced `$('Parse WhatsApp Message')`, a node
   that does not execute on the Meta or voice paths, breaking memory there. It
   now reads `$json.sessionId`, which the normalizer always sets.
7. `Update Follow-up Count` read `$json['Phone Number']` and
   `$json.newFollowUpCount` — but its input is the WhatsApp API *response*, where
   neither field exists, so the counter never advanced and clients could be
   messaged forever. It now reads back from `Generate Follow-up Messages`.
8. The Sheets update used a `where` clause the node does not support; replaced
   with `matchingColumns`.
9. Dates used Moment tokens (`DD/MM/YYYY`) in Luxon, where `DD` means a localized
   date, not a padded day. Corrected to `dd/MM/yyyy HH:mm`.
10. `Assign Broker` computed a round-robin index and then **overwrote it** on
    every path — dead code, and not round-robin. Now round-robin within a
    property category, with the cursor in workflow static data.
11. Meta lead-gen events only carry a `leadgen_id`; the original passed that
    straight to the agent as if it contained a name and phone. Added the Graph
    API lookup and a `field_data` flattener.
12. The message body was interpolated raw into `jsonBody`, so any newline, quote,
    or emoji in the agent's reply produced malformed JSON. Bodies are now built
    with `JSON.stringify`.
13. The HTTP nodes set `authentication: "headerAuth"` *and* a manual header, and
    sent `bodyParameters` *and* `jsonBody`. Both conflicts removed.
14. The skip filter compared `$json.skip` under strict type validation, but the
    parser only set `skip` on the failure path — normal messages arrived with it
    `undefined`. The parser now always sets it.
15. The system prompt's `{{ $now.format(...) }}` sat in a plain string, so the
    model was shown the literal template. It is an expression now.

**Behavioural**

16. Webhooks now **ack Meta immediately** and continue processing afterwards.
    Previously the 200 came only after the LLM round trip, well inside Meta's
    retry window — a slow model meant duplicate deliveries.
17. Added `hub.verify_token` checking, without which anyone can complete your
    webhook handshake.
18. Follow-ups now gate on *time since last contact* (24h) as well as attempt
    count. The 4-hourly schedule previously re-sent to the same person on every
    tick until the counter hit 3 — three messages in twelve hours.
19. The property list lived in the system prompt *and* in a tool description.
    Single source of truth now, in the tool.
20. Added retries on every network node, a 4000-character clamp on WhatsApp
    replies, and a fallback message so a model error does not leave the client
    with silence.
