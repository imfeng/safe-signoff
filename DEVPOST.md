# Devpost Submission Draft — Safe Sign-off

> **Submission Target:** Codegeist 2026
> - **Grand Prize Category:** Apps for Specialized Industries (*Finance — Institutional Crypto Treasury & Multisig Change Management*)
> - **Bonus Prize:** Best Agents — Rovo / Assignable Agents

---

## Project Title
**Safe Sign-off**

## Tagline (Elevator Pitch)
Deterministic EIP-712 calldata decoding, hardware-wallet hash verification, and Rovo-assisted treasury change-control for Safe multisig transactions inside Jira Service Management.

---

## Inspiration & Motivation: Lessons from the February 2025 Bybit / Safe{Wallet} Incident

Institutional crypto treasuries, fintech custodians, and Web3 foundations rely on **Safe** multisig smart contracts so that no single person can move corporate funds. Yet on **February 21, 2025**, the industry learned the hard way that **on-chain multisig security collapses when every signer relies on the same compromised web interface**.

According to verified primary and forensic disclosures:
- **FBI Public Service Announcement (`I-022625-PSA`, Feb 26, 2025):** Confirmed that threat actors affiliated with North Korea ("TraderTraitor") stole **approximately $1.5 billion USD** in virtual assets from Bybit on or about February 21, 2025 ([FBI IC3 PSA250226](https://www.ic3.gov/PSA/2025/PSA250226)).
- **Safe Ecosystem Foundation Official Statement (Feb 28, 2025):** Reported that forensic review of the targeted Lazarus Group attack found **no vulnerabilities in the Safe smart contracts**, concluding instead that the attack *"was achieved through a compromised Safe{Wallet} developer machine resulting in the proposal of a disguised malicious transaction"* ([Safe Ecosystem Foundation Statement](https://safefoundation.org/blog/safe-ecosystem-foundation-statement)).
- **Bybit Official Press Statement (Feb 26, 2025):** Reported that forensic investigations by Sygnia Labs and Verichains found no compromise of Bybit's own infrastructure, determining that attackers accessed Safe{Wallet} infrastructure to *"totally deceive signers into approving a malicious transaction"* ([Bybit Press Statement](https://www.bybit.com/en/press/post/bybit-confirms-security-integrity-amid-safe-wallet-incident-no-compromise-infrastructure-blt9986889e919da8d2)).
- **Sygnia & NCC Group Technical Analyses (Mar 2025):** Documented how malicious JavaScript injected into the AWS S3 bucket serving `app.safe.global` targeted Bybit's cold wallet (`0x1Db92e2EeBC8E0c075a02BeA49a2935BcD2dFCF4`), showing signers a benign transfer UI while quietly substituting `operation = 1` (`delegatecall`) to an unverified contract (`0x96221423681A6d52E184D440a8eFCEbB105C7242`) using a spoofed ERC-20 `transfer(address,uint256)` selector (`0xa9059cbb`) to overwrite storage slot 0 (`masterCopy`) ([Sygnia Investigation](https://www.sygnia.co/blog/sygnia-investigation-bybit-hack/), [NCC Group Technical Analysis](https://www.nccgroup.com/research/in-depth-technical-analysis-of-the-bybit-hack/)).

In traditional enterprise engineering and finance, production deployments and wire transfers go through **out-of-band change-control** in **Jira Service Management (JSM)** before anyone touches production credentials. **Safe Sign-off** closes that exact gap for institutional crypto treasuries: it turns JSM into an independent, offline-capable verification plane where transactions are decoded deterministically, EIP-712 hashes are independently recomputed for hardware-wallet screen comparison, policy guardrails run automatically, and **Rovo** translates technical calldata risks for finance and security approvers.

---

## What It Does

1. **JSM "Treasury Transaction Approval" Request Intake:**
   - Requesters paste a raw Safe transaction JSON, an EIP-712 typed-data payload, or a Safe Transaction/Queue Service URL directly inside the JSM Customer Portal (`jiraServiceManagement:portalRequestCreatePropertyPanel`), with instant pre-submission hash & risk preview.
2. **100% Deterministic Offline Decoder & EIP-712 Hasher (Zero LLM Math, Zero RPC):**
   - Pure TypeScript + `ethers` v6 functions decode ERC-20 (`transfer`, `transferFrom`, `approve`, `increaseAllowance`), Uniswap `Permit2`, Safe governance mutations (`addOwnerWithThreshold`, `removeOwner`, `swapOwner`, `changeThreshold`, `enableModule`, `disableModule`, `setGuard`, `setFallbackHandler`, `changeMasterCopy`), EIP-1967 / Transparent / UUPS proxy upgrades (`upgradeTo`, `upgradeToAndCall`), and recursively unpack binary `MultiSend` / `MultiSendCallOnly` (`0x8d80ff0a`) batches.
   - Independently computes the EIP-712 **`SafeTxHash`**, **`Domain Separator`**, and **`Message Hash`** for Safe v1.3.0 / v1.4.1 (and legacy v1.1.1 / v1.2.0) so signers can match byte-for-byte what their Ledger, Trezor, or Keystone hardware wallet displays.
3. **Automated Treasury Policy & Exploit Risk Engine:**
   - Flags `UNTRUSTED_DELEGATECALL` and `DELEGATECALL_SELECTOR_SPOOFING` (`operation = 1` to non-trusted contracts, including selector-spoofing patterns like the Feb 2025 Bybit exploit), `APPROVE_UNLIMITED`, `OWNER_OR_THRESHOLD_CHANGE`, `SINGLE_SIGNER_THRESHOLD`, `MODULE_CHANGE`, `GUARD_OR_FALLBACK_CHANGE`, `PROXY_IMPLEMENTATION_UPGRADE`, `MULTISEND_DELEGATECALL_CAPABLE`, `VALUE_ABOVE_POLICY_LIMIT` (including aggregated outflows across a `MultiSend` batch so split transfers cannot evade per-tx caps), `ADDRESS_NOT_IN_ALLOWLIST`, `UNKNOWN_TARGET`, and `NONCE_GAP`.
4. **Rovo Agent ("Safe Sign-off Reviewer") + Reusable Skill, Actions & MCP:**
   - Invokes deterministic actions to decode transactions, evaluate ticket policy compliance stored in Forge KVS, explain complex ABI/storage risks in plain English for CFOs and CAB reviewers, set the Jira **Treasury Risk Level** custom field, and post a structured verification comment to the JSM ticket.
5. **Hardware-Attested Approval Checklist & Hash-Chained Audit Trail:**
   - Inside the JSM Agent View (`jira:issuePanel`), approvers review every decoded call, verify the EIP-712 hashes on their physical hardware wallet, and sign off on the exact `SafeTxHash`. Every approval or rejection is chained with Keccak-256 (`previousEntryHash -> entryHash`) in Forge storage for compliance audits.

---

## How We Built It

- **Platform & Runtime:** Built natively on **Atlassian Forge (`nodejs22.x`)** using **UI Kit (`@forge/react` v11)**, **`@forge/bridge`**, **`@forge/resolver`**, **`@forge/kvs`**, and **`@forge/api`**.
- **Deterministic Cryptography & ABI Layer (`src/core/`):** Built with **`ethers` v6** as a pure, side-effect-free TypeScript library (`decoder.ts`, `eip712.ts`, `abis.ts`, `parser.ts`, `riskEngine.ts`). Core decoding and EIP-712 hashing make **zero external network or RPC calls**.
- **Strict Network Isolation:** Optional fetching of queued transactions by URL is restricted via Forge `permissions.external.fetch.backend` and `remotes` to a single pinned HTTPS origin: `https://api.safe.global`.
- **Verification & Testing:** Tested with **Vitest** against real executed Ethereum Mainnet transactions from the **SafeDAO Treasury** (`0x0DA0C3e52C977Ed3cBc641fF02DD271c3ED55aFe`) and **ENS Endowment** (`0x4F2083f5fBede34C2714aFfb3105539775f7FE64`) — reproducing on-chain `safeTxHash` values bit-for-bit offline — plus the exact February 2025 Bybit `delegatecall` exploit vector and mocked Atlassian Forge storage/API workflows.

---

## How It Meets the Main Technology Requirement

Safe Sign-off is a native **Atlassian Forge** application running across **Jira Service Management**, **Jira Cloud**, and **Atlassian Rovo**:
- **Jira Service Management Modules:** Implements `jiraServiceManagement:portalRequestCreatePropertyPanel` (structured transaction & URL intake on the `"Treasury transaction approval"` portal form) and `jiraServiceManagement:portalRequestDetail` (live `SafeTxHash`, risk badge, and sign-off progress for requesters).
- **Jira Agent & Admin Modules:** Implements `jira:issuePanel` (*Safe Sign-off — Approval Checklist* with decoded calls, hardware hash verification, and Keccak-256 audit log), `jira:customField` (*Treasury Risk Level* for JQL queues and JSM SLAs), and `jira:adminPage` (*Safe Sign-off — Treasury Policy* for managing allowlists, USD/ETH limits, and approval thresholds in `@forge/kvs`).
- **Forge Security & Data Residency Model:** Stores all treasury policies, decoded records, and hash-chained approvals inside Atlassian-hosted Forge KVS (`storage:app`) with zero external database dependencies and a single allowlisted egress (`https://api.safe.global`) used solely when a user explicitly resolves a Safe Transaction Service URL.

---

## Category & Bonus Prize Fit

### Grand Prize Category: Apps for Specialized Industries (Finance)
Institutional digital-asset custody and corporate crypto treasury management face acute operational risk: transactions are irreversible, compliance auditors require separation of duties (`SOC 2` / `ISO 27001` change-control), and wallet UIs are high-value supply-chain targets. Safe Sign-off embeds cryptographic change-control directly into the enterprise ITSM workflow financial and security teams already run in Jira Service Management.

### Bonus Prize: Best Agents — Rovo / Assignable Agents
Safe Sign-off implements the full modular Rovo extensibility stack in `manifest.yml`:
1. **`rovo:agent` (`Safe Sign-off Reviewer`):** An assignable treasury change-control specialist equipped with domain instructions and starter prompts for JSM ticket triage, hardware-wallet checklist generation, and policy enforcement.
2. **Three Reusable `action` Modules:**
   - `decode-safe-transaction` (`readOnly: true`) — stateless deterministic calldata & EIP-712 decoder invokable by any Rovo agent.
   - `evaluate-treasury-ticket` (`readOnly: false`) — persists decoded results & evaluates organization policy from Forge KVS.
   - `post-treasury-review` (`readOnly: false`) — updates the Jira custom risk field and posts a structured review comment (`write:jira-work`).
3. **`rovo:skill` (`safe-treasury-review-playbook`):** Bundles a reusable `SKILL.md` workflow and hardware-verification reference guide (`references/eip712-hardware-verification.md`) linking our actions together.
4. **`rovo:mcp` (`safe-signoff-mcp-tools`):** Exposes our deterministic treasury actions as MCP tools across the Rovo ecosystem.

Crucially, Safe Sign-off demonstrates **responsible agent engineering for finance**: the LLM never guesses hex decoding or hashes; it orchestrates deterministic cryptographic tools and explains verified facts to human decision-makers.

---

## Challenges We Ran Into

1. **Catching Real-World Selector Spoofing & Split-Batch Evasion:** In the February 2025 Bybit exploit, the attacker intentionally gave their malicious implementation contract the ERC-20 `transfer(address,uint256)` selector (`0xa9059cbb`) so naive ABI decoders would display `"ERC-20 transfer"` while `operation = 1` (`delegatecall`) actually ran attacker code inside the Safe's storage context! Our decoder and risk engine inspect `(operation, target, innerSelector)` together and aggregate outflows across nested `MultiSend` sub-transactions so split payouts cannot bypass per-transaction USD/ETH policy caps.
2. **Supporting Both Modern (v1.3/v1.4) and Legacy (v1.1/v1.2) EIP-712 Domains:** Older institutional cold wallets (including Bybit's Safe v1.1.1 deployment) omit `chainId` from the EIP-712 `DomainSeparator`, whereas Safe v1.3.0+ includes `chainId`. Supporting both deterministically ensures signers always get the exact hash shown on their hardware device.
3. **Keeping the Forge Rovo Action Bundle Lean & Fast:** Forge enforces bundle size and execution limits on Rovo Action handlers. Using tree-shaken `ethers` v6 primitives keeps our entire compiled backend bundle at **262.5 KB** (under 6% of the 5 MB Rovo Action limit) with sub-20ms cold decode latency.

---

## Accomplishments That We're Proud Of

- **Bit-for-bit reproduction of live Mainnet Safe hashes completely offline** — verified in automated tests against real executed transactions from the SafeDAO Treasury and ENS Endowment without touching an RPC node.
- **Instant detection of the exact February 2025 Bybit `delegatecall` attack vector**, flagging `UNTRUSTED_DELEGATECALL`, `DELEGATECALL_SELECTOR_SPOOFING`, and `UNKNOWN_TARGET` at `CRITICAL` severity while surfacing the exact `SafeTxHash` mismatch.
- **Clean, modular Rovo architecture** combining `rovo:agent`, `rovo:skill`, `rovo:mcp`, and standalone `action` modules with a tamper-evident Keccak-256 approval chain in JSM.

---

## What's Next for Safe Sign-off

- **JSM Workflow Transition Validator (`jira:workflowValidator`):** Block JSM issues from transitioning to *Approved / Ready to Execute* unless `validApprovalsCount >= requiredApprovals` on the current `SafeTxHash` and zero unacknowledged `CRITICAL` flags remain.
- **Cryptographic Signature Attachment:** Allow signers to paste their off-chain EIP-712 ECDSA signature (`r, s, v`) into the JSM ticket and verify `ecrecover(safeTxHash, signature)` against the Safe's allowlisted owner addresses offline.
- **Multi-Chain Custom ABI Registry:** Let enterprise teams upload internal treasury vault or vesting contract ABIs into Forge storage so proprietary protocol calls decode alongside standard ERC-20 and Safe methods.
