# AI Web3 Safe Sign-off

**Three AIs check what you're really signing. You decide.** Would you approve a transfer of 0 tokens? It could hand over your company’s wallet. **Bybit lost about [$1.5 billion in 2025](https://www.ic3.gov/PSA/2025/PSA250226)** after a [disguised transaction proposal](https://safefoundation.org/blog/safe-ecosystem-foundation-statement). AI Web3 Safe Sign-off gives finance teams a clear check in Jira before anyone signs: the transaction’s real effect in plain words, three more opinions from DeepSeek, Claude and GPT, and an audit trail that ties every decision to one exact transaction.

 Built for **Codegeist 2026**:
- **Grand Prize Category:** Apps for Specialized Industries (*Finance, Institutional Custody & Digital Asset Treasury Operations*)
- **Bonus Prize:** Best Agents — Rovo / Assignable Agents (`rovo:agent`, `rovo:skill`, `rovo:mcp`, and reusable `action` modules)

---

## Demo and video

[Video walkthrough script](VIDEO.md)

- [How it works](docs/gallery/01-how-it-works.png)
- [AI in action](docs/gallery/02-ai-in-action.png)
- [Key screen](docs/gallery/03-key-screen.png)

## Why Safe Sign-off Exists (Who & Why)

Crypto foundations, fintechs, market makers, and Web3 enterprises rely on **Safe (formerly Gnosis Safe)** multisig wallets to custody corporate treasuries. Yet even a 3-of-5 or 4-of-6 multisig fails catastrophically if every signer trusts the same web front end when reviewing a transaction.

In **February 2025**, attackers compromised a Safe{Wallet} developer workstation and injected malicious JavaScript into `app.safe.global` targeting Bybit's cold wallet, deceiving signers into approving an `operation = 1` (`delegatecall`) transaction that upgraded the wallet's implementation contract and drained approximately **$1.5B USD** in assets ([FBI PSA I-022625-PSA](https://www.ic3.gov/PSA/2025/PSA250226), [Safe Ecosystem Foundation Statement](https://safefoundation.org/blog/safe-ecosystem-foundation-statement), [NCC Group Technical Analysis](https://www.nccgroup.com/research/in-depth-technical-analysis-of-the-bybit-hack/)).

**Who uses Safe Sign-off:**
- **Treasury Operations & Finance Requesters** submitting routine vendor payouts, DeFi liquidity deployments, or governance changes through the JSM Customer Portal.
- **Security Reviewers, CFOs, and Multisig Signers** working inside Jira Service Management who need an **independent, out-of-band verification plane** separated from wallet front ends—complete with deterministic ABI decoding, independent EIP-712 `SafeTxHash` / `Domain Hash` / `Message Hash` computation for hardware wallet comparison, automated policy checks, and a tamper-evident audit trail.
- **Rovo Agents across the organization** invoking Safe Sign-off's deterministic decoder actions, treasury review skill, and MCP toolset during incident response or change-advisory board (CAB) triage.

---

## Architecture & Deterministic-vs-AI Boundary

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│                     Jira Service Management & Jira Cloud                     │
│                                                                              │
│  ┌──────────────────────────┐  ┌──────────────────────────┐  ┌────────────┐  │
│  │ JSM Portal Create Panel  │  │ JSM Portal Detail Panel  │  │ Risk Field │  │
│  │ (Treasury Tx Request)    │  │ (Hash & Sign-off Status) │  │ (CRITICAL… │  │
│  └────────────┬─────────────┘  └────────────▲─────────────┘  └─────▲──────┘  │
│               │                             │                      │         │
│               ▼                             │                      │         │
│  ┌──────────────────────────────────────────┴──────────────────────┴──────┐  │
│  │ Jira / JSM Agent View: "Safe Sign-off — Approval Checklist" Panel      │  │
│  │  • Decoded Calls & Nested MultiSend Operations                         │  │
│  │  • EIP-712 SafeTxHash + Domain Hash + Message Hash (Hardware Match)    │  │
│  │  • Deterministic Risk Flags & Policy Violations                        │  │
│  │  • Reviewer-Reported Hardware Checks (Keccak-256 Hash-Chained Audit)  │  │
│  └──────────────────────────────────▲─────────────────────────────────────┘  │
└─────────────────────────────────────┼────────────────────────────────────────┘
                                      │ @forge/bridge (UI Kit Resolvers)
┌─────────────────────────────────────┼────────────────────────────────────────┐
│               Atlassian Forge Runtime (nodejs22.x Sandbox)                   │
│                                                                              │
│  ┌────────────────────────────────────────────────────────────────────────┐  │
│  │ PURE DETERMINISTIC CORE (src/core/* — ethers v6, ZERO LLM, ZERO RPC)   │  │
│  │  1. Parser: Raw JSON, EIP-712 TypedData, or Safe Service URL           │  │
│  │  2. Decoder: ERC-20, Permit2, Safe Owner/Threshold/Module/Guard/       │  │
│  │     Fallback/MasterCopy, EIP-1967/UUPS Proxy Upgrades, MultiSend       │  │
│  │  3. EIP-712 Hasher: Safe v1.3.0 / v1.4.1 (+ legacy v1.1.1 / v1.2.0)    │  │
│  │  4. Policy & Risk Engine: DelegateCall, Selector Spoofing, Unlimited   │  │
│  │     Approvals, Governance Mutations, Allowlist, USD/Native Caps,       │  │
│  │     MultiSend Split-Evasion Aggregation, Nonce Gap Detection           │  │
│  └───────────────▲────────────────────────────────────▲───────────────────┘  │
│                  │                                    │                      │
│  ┌───────────────┴──────────────┐    ┌────────────────┴───────────────────┐  │
│  │ Forge KVS (@forge/kvs)       │    │ Rovo Layer (LLM Explanations ONLY) │  │
│  │  • Treasury Policy Config    │    │  • rovo:agent "Safe Sign-off       │  │
│  │  • Per-Issue Decoded Record  │    │    Reviewer"                       │  │
│  │  • Hash-Chained Sign-off Log │    │  • rovo:skill Playbook + Refs      │  │
│  └──────────────────────────────┘    │  • 3 Reusable `action` Modules     │  │
│                                      │  • rovo:mcp Tool Exposure          │  │
│  ┌──────────────────────────────┐    └────────────────────────────────────┘  │
│  │ Optional Allowlisted Egress  │                                            │
│  │  • https://api.safe.global for transaction lookups                       │
│  │  • https://openrouter.ai for the requested 3-AI cross-check              │
│  └──────────────────────────────┘                                            │
└──────────────────────────────────────────────────────────────────────────────┘
```

### Strict Architectural Principle: Deterministic Math First, LLM Synthesis Second
LLMs must **never** compute EIP-712 hashes, decode ABI hex bytes, or guess whether a `uint256` exceeds `MAX_UINT256 / 2`. In Safe Sign-off:
1. **100% of ABI decoding, MultiSend binary unpacking, EIP-712 hashing, policy checks, and audit-chain hashing** execute deterministically in TypeScript (`src/core/`) using `ethers` v6 with **zero external RPC calls**.
2. **Rovo (`Safe Sign-off Reviewer`)** invokes our deterministic Forge `action` handlers (`decode-safe-transaction`, `evaluate-treasury-ticket`, `post-treasury-review`), translates the structured output into plain-English executive briefings for finance/CAB stakeholders, updates the Jira custom risk field, and posts structured change-control review comments.

---

## Forge Modules Implemented & Official Documentation Cited

Every module in [`manifest.yml`](./manifest.yml) was built directly against current Atlassian Forge documentation:

| Capability | Forge Module Key | Official Forge Documentation Followed |
|---|---|---|
| Rovo Agent (*Safe Sign-off Reviewer*) | `rovo:agent` | [Rovo Agent module](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-agent/) |
| Reusable Rovo Actions (x3) | `action` | [Action module (`rovo:action`)](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-action/) |
| Reusable Rovo Skill Playbook | `rovo:skill` | [Rovo Skill module](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-skill/) |
| Rovo MCP Tool Exposure | `rovo:mcp` | [Rovo MCP module](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-mcp/) |
| Rovo Modules Overview | — | [Rovo modules reference](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-index/) |
| JSM Portal Request Form Input | `jiraServiceManagement:portalRequestCreatePropertyPanel` | [JSM Portal Request Create Property Panel](https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-service-management-portal-request-create-property-panel/) |
| JSM Portal Request Status View | `jiraServiceManagement:portalRequestDetail` | [JSM Portal Request Detail](https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-service-management-portal-request-detail/) |
| JSM Modules Overview | — | [Jira Service Management modules](https://developer.atlassian.com/platform/forge/manifest-reference/modules/index-jsm/) |
| Agent Approval Checklist Panel | `jira:issuePanel` | [Jira Issue Panel](https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-issue-panel/) |
| Ticket Risk Level Field | `jira:customField` | [Jira Custom Field](https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-custom-field/) |
| Treasury Policy Admin UI | `jira:adminPage` | [Jira Admin Page](https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-admin-page/) |
| Permissions & Allowlisted Egress | `permissions`, `remotes` | [Forge Permissions & Remotes](https://developer.atlassian.com/platform/forge/manifest-reference/permissions/) |
| Forge Node.js 22 Runtime | `app.runtime` (`nodejs22.x`) | [Forge Runtime Reference](https://developer.atlassian.com/platform/forge/runtime-reference/) |
| Forge Key-Value Storage | `@forge/kvs` (`storage:app`) | [Forge Storage API](https://developer.atlassian.com/platform/forge/create-confluence-macro-with-storage-api/) & [UI Kit latest](https://developer.atlassian.com/platform/forge/ui-kit/upgrade-to-ui-kit-latest/) |
| Sharing Installation Link | Distribution | [Distribute your apps](https://developer.atlassian.com/platform/forge/distribute-your-apps/#start-sharing-your-app) |

---

## 3-AI cross-check

In the Jira issue checklist, select **Continue to AI check**, then **Run 3-AI cross-check**. DeepSeek, Claude Fable and GPT Astra independently assess the proposed transaction. The checklist compares their answers with the treasury policy verdict and displays any disagreements or missing answers. **View audit report** shows the full hash, model findings and human approval count. Select **Add report to ticket** to post the report as a Jira comment.

Sends decoded transaction data to three AI providers through OpenRouter. No names or comments are sent. Jira issue text, email addresses and signer identities stay in Jira. The request contains decoded calls, amounts, addresses, chain and nonce, relevant policy rules, finding codes and hashes. The app caches completed responses by transaction hash, policy version, evidence and model, and limits each installation to 30 uncached requests per model per UTC day.

AI cross-check. This does not guarantee safety. Check the hashes on your hardware wallet. The existing policy verdict and signer attestation govern approvals.

Configure an encrypted Forge `OPENROUTER_API_KEY` in the target environment and redeploy to activate the cross-check.

### Built for company controls

Finance teams can trace decisions in Jira, but the app can’t stop anyone from signing outside Jira.

| Control or guidance | How Safe Sign-off helps |
| --- | --- |
| [NIST SP 800-53 AC-3(2) Dual Authorization](https://csf.tools/reference/nist-sp-800-53/r5/ac/ac-3/ac-3-2/) — “Dual authorization mechanisms require the approval of two authorized individuals to execute.” | The checklist counts one approval per Jira account. An admin sets the target, which defaults to two distinct accounts. |
| ISO/IEC 27001:2022 Annex A [5.3 Segregation of duties](https://www.isms.online/iso-27001/annex-a-2022/5-3-segregation-of-duties-2022/) and [8.32 Change management](https://www.isms.online/iso-27001/annex-a-2022/8-32-change-management-2022/) | Each approval covers one transaction and stops counting when its hash changes. Requesters can still approve their own requests. |
| [SEAL (Security Alliance) multisig guidance](https://frameworks.securityalliance.org/multisig-for-protocols/registration-and-documentation) — “Verify every transaction before signing.” “Retention: 3 years minimum.” | Reviewers can inspect the decoded transaction and compare its fingerprint on their hardware wallet. A tamper-evident audit trail records who decided and any reason they gave. Your team sets and enforces its own retention policy. |

The app supports these controls. It is not a certification, and your auditor decides what counts.

## Local Development, Node Version & Forge CLI Notes

### 1. Node.js Version (`22.23.4`) & Avoiding Foundry `forge` Collisions
- Atlassian `@forge/cli@16.0.0` requires **Node.js `22.23.4+` or `24.22.1+`**. This repository includes [`.nvmrc`](./.nvmrc) pinned to `22.23.4`.
- On blockchain developer machines, `forge` on the global `$PATH` is frequently **Foundry's Solidity tool**, not Atlassian Forge.
- `@forge/cli` is installed locally in `devDependencies`, and [`scripts/run-forge.sh`](./scripts/run-forge.sh) automatically prepends `~/.nvm/versions/node/v22.23.4/bin` (if installed via `nvm`), sources `../.forge-env` (if present), and invokes `./node_modules/.bin/forge` directly without mutating your global Node setup.

### 2. Install, Test & Run Offline Checks (Zero Credentials Required)

```bash
# Activate Node 22.23.4 (if using nvm)
nvm use

# Install dependencies
npm install

# Run full unit + mocked Forge integration suite (24 tests across 4 files, 100% offline)
npm test

# Run strict TypeScript check
npm run typecheck

# Run offline Forge manifest schema validation + all 16 @forge/lint rules + esbuild bundle check
npm run lint:offline
```

---

## Judge Install & End-to-End Test Guide

[Live demo and deployment status](STATUS.md)

### Option A: One-Click Install Link (Fastest for Judges)
1. Open the Forge installation link provided with the submission. The app owner generates it from **Developer Console → Distribution → Distribution controls → Edit → Sharing** after a production deployment.
2. Select a **Jira Cloud site with Jira Service Management and Rovo enabled** and click **Install**.

### Option B: Deploy & Install from Source
1. Create an Atlassian API Token at `https://id.atlassian.com/manage-profile/security/api-tokens`.
2. Export credentials (or store them in `../.forge-env`, outside git):
   ```bash
   export FORGE_EMAIL="you@domain.com"
   export FORGE_API_TOKEN="your-atlassian-api-token"
   ```
3. To deploy your own copy, register it once in your Developer Space, which replaces the app ID in your local manifest. Then lint, deploy, and install with the project’s Forge CLI:
   ```bash
   export FORGE_DISABLE_ANALYTICS=1
   npx forge register "Safe Sign-off"
   npx forge lint
   npx forge deploy -e production
   npx forge install -e production --product Jira --site your-site.atlassian.net --non-interactive --confirm-scopes
   ```

### Seeding Realistic Demo Tickets (`npm run seed:demo`)
We provide [`scripts/seed-demo-tickets.ts`](./scripts/seed-demo-tickets.ts) to create 5 realistic treasury tickets (clean 85,000 USDC routine payout, Feb 2025 Bybit-style `delegatecall` hijack, unlimited USDC approval + nonce gap, MultiSend split ETH outflows + threshold reduction, and MultiSend guard-disable + proxy upgrade):

```bash
# Preview the 5 pre-decoded tickets & risk reports completely offline:
npm run seed:demo -- --dry-run

# Live-seed tickets into your Jira / JSM project:
ATLASSIAN_SITE_URL="https://your-site.atlassian.net" \
JSM_PROJECT_KEY="TREAS" \
JSM_SERVICE_DESK_ID="your-service-desk-id" \
JSM_REQUEST_TYPE_ID="your-treasury-request-type-id" \
FORGE_EMAIL="you@domain.com" \
FORGE_API_TOKEN="your-atlassian-api-token" \
npm run seed:demo
```

Supply both JSM IDs to make the seed work items customer requests visible from the portal. Use a dedicated demo project and run the seeder once per fresh project. If a seed run is interrupted, check which work items were created before attempting recovery.

Ticket decisions are saved in a versioned Forge custom entity. Each write checks the revision read by the reviewer. If another signer wins the write, the app rechecks the active transaction and chains the decision to the latest history. If the outcome is ambiguous, refresh the audit trail before retrying. Existing KVS tickets migrate on their first successful write. [Forge conditional transactions](https://developer.atlassian.com/platform/forge/storage-reference/entities-transactions/)

### Step-by-Step Feature Walkthrough in Jira Service Management & Rovo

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

## Offline Test Fixtures & Verifiable Public Provenance

All unit tests in [`tests/`](./tests/) run **100% offline** without any external RPC or API calls. Real transaction vectors in [`tests/fixtures/real-mainnet-safe-txs.json`](./tests/fixtures/real-mainnet-safe-txs.json) come from verifiable public sources:

1. **SafeDAO Treasury (`0x0DA0C3e52C977Ed3cBc641fF02DD271c3ED55aFe`, Ethereum Mainnet, Safe v1.3.0+):**
   - **Nonce `94`:** `multiSend(bytes)` (`0x8d80ff0a`) batching `approve` + `transfer` calls to `MultiSendCallOnly v1.3.0` (`0x40A2aCCbd92BCA938b02010E17A5b8929b49130D`), on-chain `safeTxHash`: `0x9c7b6cfeb84e9045017c81227700cc9c441c1343d363a2a1dfba011b08e090c1`.
   - **Nonce `93`:** `multiSend(bytes)` (`0x8d80ff0a`) governance/treasury batch, on-chain `safeTxHash`: `0x7ba139463504bb86d9423a0d17415b42a9d22ad2891da51e7521d7eb33979f96`.
   - *Source:* Retrieved from `https://api.safe.global/tx-service/eth/api/v2/safes/0x0DA0C3e52C977Ed3cBc641fF02DD271c3ED55aFe/multisig-transactions/?executed=true&limit=2`.
2. **ENS Endowment Safe (`0x4F2083f5fBede34C2714aFfb3105539775f7FE64`, Ethereum Mainnet, Safe v1.3.0+):**
   - **Nonce `121`:** Executed `MultiSendCallOnly` treasury rebalancing batch, on-chain `safeTxHash`: `0x30c8442a7462d478bd716c08190e0470b5c7179ef67550a8ad0e11c3312801f2`.
   - *Source:* Retrieved from `https://api.safe.global/tx-service/eth/api/v2/safes/0x4F2083f5fBede34C2714aFfb3105539775f7FE64/multisig-transactions/?executed=true&limit=1`.
3. **Feb 21, 2025 Bybit Cold Wallet Attack Vector (`0x1Db92e2EeBC8E0c075a02BeA49a2935BcD2dFCF4`, Safe v1.1.1 legacy EIP-712 domain):**
   - Reconstructs the exact malicious `operation = 1` (`delegatecall`) transaction to `0x96221423681A6d52E184D440a8eFCEbB105C7242` with spoofed `transfer(address,uint256)` selector `0xa9059cbb` documented in [NCC Group's Technical Analysis of the Bybit Hack](https://www.nccgroup.com/research/in-depth-technical-analysis-of-the-bybit-hack/).

---

## License

[MIT License](LICENSE) © 2026 Abner Huang.
