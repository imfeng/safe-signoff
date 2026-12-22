## Project name

AI Web3 Safe Sign-off

## Elevator pitch

Jira, Rovo and 3 AIs help protect company funds. See what a crypto transaction really does before anyone signs, with the risks explained on the ticket. You decide.

## About the project

**Three AIs check what you're really signing. You decide.**

Would you approve a transfer of 0 tokens? It could hand over your company’s wallet. **Bybit lost about [$1.5 billion in 2025](https://www.ic3.gov/PSA/2025/PSA250226)** after a [disguised transaction proposal](https://safefoundation.org/blog/safe-ecosystem-foundation-statement). AI Web3 Safe Sign-off gives finance teams a clear check in Jira before anyone signs:

- **See the real effect.** Finance reviewers read what the transaction would do, in plain words.
- **Get three more opinions.** DeepSeek, Claude and GPT each review it. The checklist flags any answer that disagrees with your policy.
- **Show who approved what.** Every decision is tied to one exact transaction and kept in an audit trail.

### Inspiration

Shared wallets need several people to sign, yet every signer can be shown the same misleading screen. We wanted reviewers to see what the wallet would really do.

Three attacks involving shared wallets caused **about $1.8 billion in reported losses**.

- Bybit lost about $1.5 billion in 2025, as described above.
- WazirX lost [nearly $235 million in 2024](https://www.halborn.com/blog/post/explained-the-wazirx-hack-july-2024). WazirX reported a mismatch between the screen and the transaction.
- The October 2024 attack on Radiant Capital cost [an estimated $53 million](https://www.halborn.com/blog/post/explained-the-radiant-capital-hack-october-2024). Signers saw different instructions from those sent to their devices.

Safe reported [2.73 million active accounts in June 2026 and $39.35 billion in transfers in Q2 2026](https://safefoundation.org/reports/q2-2026). Those figures describe the wallet network.

### What it does

Both demo transactions look like transfers. Safe Sign-off decodes the wallet instructions on each Jira ticket.

- “Pay the team: 85,000 USDC” proposes a payment to an approved account. It passes the policy check with **0 / 2 approvals recorded**.
- “Approve a transfer of 0 tokens” uses `DELEGATECALL`, which would let an untrusted program act as the wallet. It could change who controls the wallet. The checklist blocks approval.

The summaries at the top of both demo tickets are sample text we wrote with AI. The app’s own explanation appears in its checklist.

The app links each decision to the transaction’s digital fingerprint (`safeTxHash`). **Old approvals stop counting when the hash changes.** Earlier decisions stay in the audit trail. Wallet owners sign outside Jira. The app never signs or moves funds.

### Three AIs check. People decide.

DeepSeek V4 Pro, Claude Fable 5.2 and GPT Astra 6.3 each see the decoded instructions, treasury rules and individual findings. They don’t see the policy verdict or one another’s answers.

In our live runs, all three returned PASS for payroll and BLOCK for zero. The checklist flags missing answers and disagreements with policy. You can read each explanation or add the combined report to the ticket. **AI can’t change the policy verdict or approve a request.** All three models can be wrong.

### Built for company controls

Finance teams can trace decisions in Jira, but the app can’t stop anyone from signing outside Jira.

| Control or guidance | How Safe Sign-off helps |
| --- | --- |
| [NIST SP 800-53 AC-3(2) Dual Authorization](https://csf.tools/reference/nist-sp-800-53/r5/ac/ac-3/ac-3-2/) — “Dual authorization mechanisms require the approval of two authorized individuals to execute.” | The checklist counts one approval per Jira account. An admin sets the target, which defaults to two distinct accounts. |
| ISO/IEC 27001:2022 Annex A [5.3 Segregation of duties](https://www.isms.online/iso-27001/annex-a-2022/5-3-segregation-of-duties-2022/) and [8.32 Change management](https://www.isms.online/iso-27001/annex-a-2022/8-32-change-management-2022/) | Each approval covers one transaction and stops counting when its hash changes. Requesters can still approve their own requests. |
| [SEAL (Security Alliance) multisig guidance](https://frameworks.securityalliance.org/multisig-for-protocols/registration-and-documentation) — “Verify every transaction before signing.” “Retention: 3 years minimum.” | Reviewers can inspect the decoded transaction and compare its fingerprint on their hardware wallet. A tamper-evident audit trail records who decided and any reason they gave. Your team sets and enforces its own retention policy. |

The app supports these controls. It is not a certification, and your auditor decides what counts.

### How we built it

The Jira Service Management portal, checklist and Rovo tools share TypeScript code that uses ethers to decode Safe transactions and calculate hashes. Reviewers can paste transaction JSON or load an example.

The optional cross-check sends decoded transaction data, including wallet addresses, to three providers through OpenRouter. It leaves out reviewer names, emails and Jira comments. Forge compares the answers with the policy verdict and can reuse cached answers.

### Challenges

What if a colleague replaces the proposal while you’re approving it? We check the hash again when saving. If it changed, we refuse the approval.

### Accomplishments

**All 32 offline tests passed.** In a simulated Forge storage test, the app saved both approvals when two reviewers acted at once. It refused an approval when a replacement arrived first.

### What we learned

A green check can look like permission to sign. We show the approval count beside “3. Decide”. Reviewers must confirm they compared the hashes on their hardware wallet before approving. The app records that statement. It can’t see the device.

### Best Agents - Rovo/Assignable agents

Ask Safe Sign-off Reviewer, “Why flag a transfer of zero?” Rovo can explain the policy check and post a review with the full `safeTxHash` on the ticket. Its tools can’t approve or sign. We include a `rovo:skill` playbook and expose two read-only tools through `rovo:mcp`.

### What's next

We want to test whether reviewers notice a changed proposal on a familiar ticket. We’d check both the decision and the transaction hash against an answer key.

### About the maker

**imfeng** is a DeFi smart-contract developer with 6+ years of experience and multiple Web3 hackathon awards.

## Built with

Atlassian Forge, Jira Service Management, Jira Cloud, Rovo, Forge UI Kit, Forge KVS, OpenRouter, TypeScript, React, Node.js, ethers, EIP-712, Safe, Vitest

## Try it out

https://github.com/imfeng/safe-signoff

## What date did you start this project?

2026-12-01

## New or Existing before October 27, 2026

New

## Testing instructions for the judges

1. As site admin, install the app on a Jira Cloud test site with Jira Service Management. Keep the default policy. Use samples only. No wallet or funds are needed. Leave the hardware-wallet box unchecked.

2. Use an agent account that can create, edit and comment on tickets. Open a service project’s portal form. Under AI Web3 Safe Sign-off, find “Optional: Load Example Treasury Request”.

3. Choose example 1 for payroll. Copy the preview’s safeTxHash, complete the form and submit. Repeat with example 2 for the zero transfer. Without portal access, create two Jira tickets with blank descriptions.

4. On each ticket, open AI Web3 Safe Sign-off Checklist from the issue buttons or ••• menu. Grant access if prompted. If nothing is attached, open Attach transaction and click Load Scenario for the corresponding example.

5. In Checklist, start at “1. See”. Payroll shows “Policy check passed”. The zero transfer shows “Approval blocked” and “Untrusted delegate call”. Look for “0 / 2 approvals recorded” beside “3. Decide”.

6. On each ticket, select Continue to AI check to open “2. Check”. Click Run 3-AI cross-check. If the check is unavailable or no model answers, skip to step 9.

7. Wait for the answers. Our runs took about 6 to 15 seconds and showed “3 / 3 AI PASS” for payroll and “3 / 3 AI BLOCK” for zero. Wording can vary.

8. On the zero transfer, select View details on a model’s card, then Close. Select View audit report, then Show checks. Click Add report to ticket to post a comment.

9. On the zero transfer, click Review request to open “3. Decide”. You can also open that step directly without AI. Compare the full safeTxHash with the portal preview if available.

10. Expand Technical details. Open “EIP-712 details” for the domain and message hashes, “Call breakdown” for DELEGATECALL and “Policy and risk flags” for the four warnings.

11. Under Technical details, select Ask Safe Sign-off Reviewer (Rovo AI). Send the prompt if needed and confirm posting if asked. Without Rovo, use Post Structured Review Comment. Check that the comment’s safeTxHash matches the ticket.

12. Confirm Approve & Bind to Hash is disabled. Enter “Untrusted delegate call” in Decision note (optional) and select Reject Transaction. In Audit trail (1), look for REJECTED and MATCHES ACTIVE TX.

13. Return to Checklist. Under “3. Decide”, expand Technical details and select Refresh Policy & State. Open Attach transaction. Under Option B, change Transaction Nonce from 17 to 18 and select Decode & Attach Structured Transaction.

14. Reopen Audit trail (1). The original rejection now says STALE TX HASH.

## App ID

f03ca23f-64c1-47dd-9aaa-ee2b4b95238b

## Explain how your project meets the main technology requirement

AI Web3 Safe Sign-off runs on Atlassian Forge. Jira Service Management portal modules preview and display proposals. A Jira issue panel records decisions. Admins set policy in Jira. Forge KVS stores the rules and a versioned custom entity stores each ticket’s history.

The rovo:agent module registers Safe Sign-off Reviewer. Its three actions decode transactions, evaluate tickets and post reviews. Forge resolvers support the optional OpenRouter cross-check and transaction lookup from api.safe.global.

## Category

Apps for Specialized Industries

## Please explain why you chose the above track

Finance teams sharing a crypto wallet need to know exactly which payment they approved. The checklist shows what the proposal would do and ties each decision to that version.

## Bonus

Best Agents - Rovo/Assignable agents

## Experience building with Forge

Forge let us share the same checks across Jira, the portal and Rovo. We used conditional writes to keep reviewers from overwriting each other’s decisions. A way to pause and replay competing writes on a Forge test site would help us reproduce the timing we tested offline.

## Which AI tools have you leveraged

Claude Code coordinated the work, made the gallery images and background music, recorded the live demo and handled submission steps. OpenAI Codex helped write and review the code and copy, deployed the app, seeded demo data and edited the video. Cursor assisted with development. Grok Bot filled in the Devpost form. We used ElevenLabs text-to-speech for narration.
