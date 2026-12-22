## Project name

Safe Sign-off

## Elevator pitch

A transfer of zero could change who controls a shared crypto wallet. Safe Sign-off shows finance teams the risk in Jira and flags old approvals when the proposal changes.

## About the project

### Inspiration

A finance reviewer sees a request to transfer zero. Signing it could **give someone else control of the team’s crypto wallet**. Safe Sign-off flags the risk on the Jira ticket and records exactly what the reviewer checked.

We built this for teams that use Safe, a wallet several people can manage together. In February 2025, the [Safe Ecosystem Foundation](https://safefoundation.org/blog/safe-ecosystem-foundation-statement) shared the wallet team’s preliminary finding that a compromised developer machine led to a **disguised transaction proposal** targeting Bybit. The [FBI](https://www.ic3.gov/PSA/2025/PSA250226) estimated the theft at approximately $1.5 billion in virtual assets.

We wanted a second place to read the wallet instructions before signing. We chose Jira Service Management because the request is where finance can ask **which proposal did we actually approve?**

### What it does

Both examples say `transfer`. Under the same treasury policy, **the larger payment passes and the zero transfer is blocked**.

- A payroll request proposes sending 85,000 USDC, a digital currency, to an approved payroll account. The checklist shows **PASS with 0 / 2 approvals recorded**. Both reviewers still need to decide.
- The zero transfer uses `DELEGATECALL`, an instruction that lets another program act as the wallet. Here, **the program is untrusted** and could rewrite the wallet’s settings. The app raises four warnings, rates the risk CRITICAL and blocks approval in the checklist.

Safe Sign-off calculates a digital fingerprint for the proposal, called the Safe transaction hash (`safeTxHash`). **Each decision stays with that fingerprint**. Reject the zero transfer, then attach a revised proposal to the same ticket. The rejection stays in the audit trail, marked STALE TX HASH. Approvals for a different hash don’t count.

**Wallet owners decide whether to sign outside Jira.** Safe Sign-off never signs or moves funds.

### How we built it

A Forge panel previews the policy result and hash on the request form. The Jira checklist shows the recipient, amount and operation. **The same TypeScript code checks the proposal** in the portal, the checklist and the Rovo agent’s tools. It uses ethers to read wallet instructions and calculate the hashes. Forge stores the policy, analysis and review history.

### Challenges

What if one reviewer clicks Approve just as a colleague replaces the proposal? **We check the hash again when saving.** If another update gets there first, we read the latest record and refuse to save a decision against a different hash.

### Accomplishments

All 24 offline tests passed. In tests with simulated Forge storage, **both reviewers’ approvals survived** when they reviewed the same proposal at once. When a replacement arrived first, the app refused the old approval.

### What we learned

A green policy check can look like permission to sign. We put **the human approval count beside the verdict**. To approve, a reviewer must confirm that they compared the hashes on their hardware wallet, a physical signing device. The app records that statement. It cannot see the device.

### Best Agents - Rovo/Assignable agents

Ask Safe Sign-off Reviewer why the zero transfer is blocked. **Rovo explains the finding and leaves the decision to a person.** Its Forge tools supply the wallet instructions and policy results. On request, the agent can post a structured Jira comment so the next reviewer can compare its full transaction hash with the checklist.

### What's next

We’d like to test whether finance reviewers can **catch a changed proposal on a familiar ticket**. We’d give them matched routine and disguised requests and count a review as correct only when both the decision and the transaction hash match the answer key.

## Built with

Atlassian Forge, Jira Service Management, Jira Cloud, Rovo, Forge UI Kit, Forge KVS, TypeScript, React, Node.js, ethers, EIP-712, Safe, Vitest

## Try it out

https://github.com/imfeng/safe-signoff

## What date did you start this project?

2026-12-01

## New or Existing before October 27, 2026

New

## Testing instructions for the judges

1. Install as a site admin on a Jira Cloud test site with Jira Service Management. Create a service project with a portal request type you can use. Sign in as an agent who can open the portal, create requests, browse and edit tickets and add comments. Keep the default treasury policy. Use disposable tickets and built-in examples only. No wallet, funds or external service credentials are needed. Leave the hardware checkbox unchecked throughout.

2. Compare two requests. In the customer portal, open the request form. Under Treasury Safe Multisig Transaction Payload, select Optional: Load Example Treasury Request, then 1. Clean Routine Payout. Wait for PASS, copy the safeTxHash, complete the required fields and submit. Repeat on a second request with 2. Malicious DelegateCall.

3. In Jira, open Safe Sign-off Checklist on each ticket from the issue buttons or the ••• menu. Grant access if prompted. If the portal is unavailable or the transaction is missing, create two disposable tickets in Jira with summaries and blank descriptions. Open the checklist on each and choose 3. Attach / Load Transaction. Click Load Scenario beside example 1 on the first ticket and example 2 on the second. Return to 1. Sign-off Checklist. This skips the portal comparison.

4. Check payroll. The full safeTxHash should match its unchanged portal preview. Look for CALL, 85000.0 USDC, PASS and 0 / 2 recorded. On the second ticket, look for transfer, 0 raw units and DELEGATECALL. Expect four flags including the untrusted contract, BLOCK and CRITICAL. Approve & Bind to Hash should be disabled.

5. On the second ticket, select Ask Safe Sign-off Reviewer (Rovo AI) if Rovo Chat is enabled. If the prompt is still in the composer, send it once. Confirm the comment action if asked. Alternatively, select Safe Sign-off Reviewer in Rovo Chat and ask “Explain the risk on TICKET-KEY and post a structured review to that ticket.” Replace TICKET-KEY with the actual key. Without Rovo, use Post Structured Review Comment. In Activity, compare the comment’s full safeTxHash with the checklist on this ticket. The video uses a separate example record, so its hash can differ.

6. Record a decision. With the hardware box unchecked, enter “Untrusted delegate call” in the note and choose Reject Transaction. Open 2. Audit Trail. Look for REJECTED, MATCHES ACTIVE TX and NO under HW Screen Checked.

7. Change the proposal on that same disposable ticket. In 1. Sign-off Checklist choose Refresh Policy & State, then 3. Attach / Load Transaction. Under Option B, change Transaction Nonce (the sequence number) from 17 to 18. Leave the adjacent field alone. Select Decode & Attach Structured Transaction. If the fields are missing, load example 1 instead. Reopen 2. Audit Trail. The original rejection should now say STALE TX HASH.

## App ID

f03ca23f-64c1-47dd-9aaa-ee2b4b95238b

## Explain how your project meets the main technology requirement

Safe Sign-off runs on Atlassian Forge. Jira Service Management portal modules collect the proposed transaction and show its status. A Jira issue panel records decisions, and a Jira admin page configures treasury policy. Forge KVS stores policy and a versioned Forge custom entity stores each ticket’s review history. The rovo:agent module registers Safe Sign-off Reviewer. Its three Forge actions decode a proposal, evaluate a ticket and post a structured review. The agent has no approval or signing action.

## Category

Apps for Specialized Industries

## Please explain why you chose the above track

A finance team using a shared wallet needs to check more than the payee and amount. A request that looks like a payment can change who controls the wallet. Safe Sign-off shows reviewers the underlying instruction and tells the next signer which proposal each Jira decision covers.

## Bonus

Best Agents - Rovo/Assignable agents

## Experience building with Forge

We reused the same treasury checks across the portal, the Jira issue panel and Rovo. Keeping two reviewers from overwriting each other’s decisions was harder. We used conditional writes in Forge storage and tested competing updates offline. A Forge test tool that could pause a write and replay that timing on a development installation would help us test this on a live site.

## Which AI tools have you leveraged

Claude Code coordinated the work, recorded the live demo and handled submission steps. OpenAI Codex helped write and review the code and copy, deployed the app, seeded demo data and edited the video. Cursor assisted with development. Grok Bot filled in the Devpost form. We used macOS text-to-speech for narration.

## Installation link

{{INSTALL_LINK}}

## Video demo link

{{YOUTUBE_LINK}}
