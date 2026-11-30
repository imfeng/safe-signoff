# Demo Video Script — Safe Sign-off (`<= 4:30`)

> **Target Length:** `4:15` (Codegeist hard limit is `< 5:00` on YouTube)
> **Resolution:** `1920x1080` (1080p, 60fps, browser zoom at `110%` so hex hashes and risk badges are crisp)
> **Pre-Recording Setup:**
> 1. Open Tab 1: **Jira Settings -> Apps -> Safe Sign-off — Treasury Policy** (pre-loaded with `$100,000` USD limit, `25 ETH` native limit, `2` required sign-offs, SafeDAO Treasury allowlisted).
> 2. Open Tab 2: **JSM Customer Portal -> Create "Treasury transaction approval"** request form.
> 3. Open Tab 3: **JSM Agent View** queue showing seeded tickets (or ready to open newly created tickets) with **Rovo Chat** docked on the right.

---

## Shot-by-Shot Script

### Scene 1 — The $1.5B Problem & Why JSM Needs Out-of-Band Treasury Sign-off (`0:00 – 0:40`)

- **Visual (`0:00 – 0:20`):** Title slide / split graphic showing *"How Multisigs Fail: Compromised Wallet Front End -> Blind Signers -> $1.5B Lost (Feb 2025)"* vs. *"Safe Sign-off: Independent Change-Control in Jira Service Management + Rovo"*.
- **Visual (`0:20 – 0:40`):** Cut to **JSM Agent Queue** showing `"Treasury transaction approval"` tickets with the **Treasury Risk Level** custom field (`LOW`, `HIGH`, `CRITICAL`).
- **Voiceover:**
  > "Crypto foundations and fintechs use Safe multisig wallets so no single person can move corporate funds. Yet in February 2025, attackers compromised the Safe web front end and tricked Bybit signers into approving a disguised `delegatecall` that stole roughly $1.5 billion—without a single bug in the smart contract. When every signer looks at the same compromised wallet UI, multisig security fails.
  >
  > **Safe Sign-off** brings independent, out-of-band treasury change-control into **Jira Service Management** and **Atlassian Rovo**—combining 100% deterministic offline calldata decoding and EIP-712 hardware-wallet hash calculation with AI-assisted policy review."

---

### Scene 2 — Treasury Policy Configuration in Jira Admin (`0:40 – 1:10`)

- **Visual (`0:40 – 1:10`):** Switch to Tab 1 (**Safe Sign-off — Treasury Policy** `jira:adminPage`). Highlight the policy fields: Max USD Transfer (`$100,000`), Max Native Value (`25 ETH`), Required JSM Sign-offs (`2`), Strict Allowlist toggle, and Allowlisted Safes & Counterparties stored in Forge KVS.
- **Voiceover:**
  > "First, finance and security admins define their treasury guardrails inside Jira Admin—stored securely in Forge Key-Value Storage with zero external databases. Here we enforce a $100,000 per-transaction cap, two mandatory JSM sign-offs, and an explicit allowlist of Safe treasuries and approved token contracts."

---

### Scene 3 — Submitting a Routine Payout vs. Catching the Bybit-Style `delegatecall` Attack (`1:10 – 2:20`)

- **Visual (`1:10 – 1:40`):** Switch to Tab 2 (**JSM Customer Portal -> Treasury transaction approval**).
  1. In the **Safe Sign-off** portal property panel, select preset **`1. Clean Routine Payout — 85,000 USDC to Allowlisted Payroll Vault (PASS)`** and click **Load Preset**.
  2. Point out the instant pre-submission preview: `LOW` (`PASS`) risk badge, decoded `ERC20.transfer(to, 85,000 USDC)`, and computed `SafeTxHash` (`0x926a73e3...`).
- **Visual (`1:40 – 2:20`):**
  1. Now switch the dropdown to **`2. Malicious DelegateCall — Feb 2025 Bybit Cold-Wallet Hijack Pattern (BLOCK)`** and click **Load Preset**.
  2. Zoom in on the instant `CRITICAL` (`BLOCK`) warning banner: `UNTRUSTED_DELEGATECALL` and `DELEGATECALL_SELECTOR_SPOOFING` (`operation = 1` to an unknown contract spoofing ERC-20 `transfer(address,uint256)` selector `0xa9059cbb`)!
  3. Enter Summary `"Urgent Cold Wallet Rebalance — Q4 Custody"` and submit the JSM request. Show the **JSM Portal Request Detail** panel (`jiraServiceManagement:portalRequestDetail`) displaying the locked `SafeTxHash` (`0xa847b2a1...`) and `CRITICAL` badge to the requester.
- **Voiceover:**
  > "In the JSM Customer Portal, a requester pastes a Safe transaction payload—or an `api.safe.global` queue URL—directly into our request form. A routine 85,000 USDC payroll transfer decodes deterministically in milliseconds with zero RPC calls and shows `LOW` risk.
  >
  > Now watch what happens when we load a disguised transaction modeled on the February 2025 Bybit exploit. Even though the calldata starts with `0xa9059cbb`—the exact 4-byte selector for ERC-20 `transfer`—Safe Sign-off never lets an LLM guess what hex bytes mean. Our `ethers` v6 engine immediately catches `operation = 1` (`delegatecall`) targeting an untrusted contract, flags `CRITICAL` risk right on the portal form, and locks the independent EIP-712 `SafeTxHash` onto the ticket."

---

### Scene 4 — Rovo Agent "Safe Sign-off Reviewer" & Reusable Actions (`2:20 – 3:25`)

- **Visual (`2:20 – 2:55`):** Open the newly created JSM ticket in **Agent View** and open **Rovo Chat** on the right. Select **Safe Sign-off Reviewer** (`rovo:agent`) and send prompt:
  > *"Evaluate this treasury ticket against policy, explain the risk in plain English for our CFO, and post the formal review to the ticket."*
- **Visual (`2:55 – 3:25`):**
  1. Show Rovo invoking the Forge actions `evaluate-treasury-ticket` and `post-treasury-review`.
  2. Refresh/scroll the ticket to show:
     - The **Treasury Risk Level** custom field automatically set to **`CRITICAL`**.
     - A structured review comment posted on the JSM ticket containing the exact `SafeTxHash`, `Domain Hash`, `Message Hash`, policy violations, and recommended rejection action.
  3. Briefly highlight `manifest.yml` / Rovo Actions menu showing `decode-safe-transaction`, `safe-treasury-review-playbook` (`rovo:skill`), and `safe-signoff-mcp-tools` (`rovo:mcp`) available to any other agent on the site.
- **Voiceover:**
  > "Next, our assignable Rovo Agent—**Safe Sign-off Reviewer**—steps in. Instead of hallucinating cryptography, the agent invokes our deterministic Forge actions: `evaluate-treasury-ticket` and `post-treasury-review`.
  >
  > Within seconds, it translates why a `delegatecall` with a spoofed `transfer` selector can overwrite Safe storage slot zero into clear, non-technical language for a CFO, sets the Jira **Treasury Risk Level** custom field to `CRITICAL` for JSM SLA routing, and posts a permanent audit comment. And because we ship standalone Rovo `action`, `rovo:skill`, and `rovo:mcp` modules, any custom Rovo agent across the company can invoke our decoder."

---

### Scene 5 — Hardware-Wallet Hash Comparison & Tamper-Evident Sign-off Trail (`3:25 – 4:15`)

- **Visual (`3:25 – 3:55`):**
  1. On the malicious ticket's **Safe Sign-off — Approval Checklist** panel (`jira:issuePanel`), click **Reject Transaction** with note `"DelegateCall storage hijack detected; rejected by Treasury Security"`. Show the `REJECTED` audit entry with its Keccak-256 `entryHash`.
  2. Switch to a seeded **MultiSend / Routine Payout** ticket (`SafeDAO Treasury` fixture), expand the unpacked nested `MultiSend` sub-calls, highlight the **SafeTxHash**, **Domain Hash**, and **Message Hash** callout box, check *"I confirmed the SafeTxHash on my hardware wallet screen"*, and click **Approve Hash**.
- **Visual (`3:55 – 4:15`):** Zoom in on the **Tamper-Evident Sign-off Audit Trail** table showing the signer's account, the bound `SafeTxHash`, and the chained Keccak-256 `entryHash`. End on closing summary card (*Safe Sign-off — Deterministic Security + Rovo Intelligence on Atlassian Forge*).
- **Voiceover:**
  > "Finally, in the JSM Approval Checklist panel, our security reviewer rejects the malicious transaction—recording a tamper-evident entry. On a legitimate SafeDAO `MultiSend` payout, signers unpack every nested call, compare the independently computed EIP-712 `SafeTxHash`, `Domain Hash`, and `Message Hash` directly against their Ledger or Trezor hardware screen, and record their hardware-attested sign-off—linked together in a Keccak-256 hash chain inside Forge storage.
  >
  > Deterministic cryptography where accuracy is non-negotiable; Rovo AI where human clarity matters. That's **Safe Sign-off** for Jira Service Management."
