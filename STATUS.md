# STATUS — Safe Sign-off (Codegeist 2026 Entry B)

## Live deployment · 2026-12-23 Asia/Taipei

- Registered in the Change Radar Developer Space as `ari:cloud:ecosystem::app/f03ca23f-64c1-47dd-9aaa-ee2b4b95238b`. [Developer Console](https://developer.atlassian.com/console/myapps/f03ca23f-64c1-47dd-9aaa-ee2b4b95238b/overview)
- Forge 3.2.0 is deployed to production and 3.3.0 to development, both from commit d20432c. The Jira installation on the shared demo site is the development version and is up to date. [Forge installation status](https://developer.atlassian.com/console/myapps/f03ca23f-64c1-47dd-9aaa-ee2b4b95238b/monitoring/installations)
- Jira Service Management is active. Safe Sign-off Treasury Demo (`TREAS`) is service desk 12. Its request type, **Treasury transaction approval**, is 307. Jira and JSM REST verified all five customer requests and their fixture descriptions. [Demo queue](https://one-atlas-k5l2o.atlassian.net/jira/servicedesk/projects/TREAS/queues)
- Online Forge lint reported zero errors and one warning. Atlassian will require `app.rovo` for skill and MCP modules starting January 5, 2027. Both deployments succeeded with the current manifest. TypeScript emit is enabled for Forge's webpack loader. `npm run typecheck` still checks without emitting.
- The signed-in panel and Rovo review smoke checks are pending. The initial development log query returned no invocation lines.

### Recording links

- [Treasury transaction approval form](https://one-atlas-k5l2o.atlassian.net/servicedesk/customer/portal/12/create/307)
- [TREAS-1 · Clean payroll, PASS](https://one-atlas-k5l2o.atlassian.net/browse/TREAS-1) · [Customer detail](https://one-atlas-k5l2o.atlassian.net/servicedesk/customer/portal/12/TREAS-1)
- [TREAS-2 · Delegatecall fixture, BLOCK](https://one-atlas-k5l2o.atlassian.net/browse/TREAS-2) · [Customer detail](https://one-atlas-k5l2o.atlassian.net/servicedesk/customer/portal/12/TREAS-2)
- [TREAS-3 · Unlimited allowance, ESCALATE](https://one-atlas-k5l2o.atlassian.net/browse/TREAS-3)
- [TREAS-4 · Split outflow, BLOCK](https://one-atlas-k5l2o.atlassian.net/browse/TREAS-4)
- [TREAS-5 · Guard removal and proxy upgrade, BLOCK](https://one-atlas-k5l2o.atlassian.net/browse/TREAS-5)
- [Safe Sign-off Treasury Policy](https://one-atlas-k5l2o.atlassian.net/jira/settings/apps/f03ca23f-64c1-47dd-9aaa-ee2b4b95238b/4a6f85b9-d476-41e8-9027-7bb00147c647)

In Jira, open **Safe Sign-off Checklist** on the issue. To verify the Rovo scene, open **Chat → Agents**, search for **Safe Sign-off Reviewer**, and check for the review comment after running the action on the demo ticket. If the request type is missing from portal navigation, use **TREAS → Space settings → Channels & self service → Portal → Portal groups → General → Add request form → Treasury transaction approval**. [Rovo agent steps](https://support.atlassian.com/rovo/docs/browse-agents/) · [Portal groups](https://support.atlassian.com/jira-service-management-cloud/docs/organize-request-types-into-portal-groups/)

### Judge installation link

The production build is ready for the app owner to share. Open [Distribution](https://developer.atlassian.com/console/myapps/f03ca23f-64c1-47dd-9aaa-ee2b4b95238b/manage/distribution), choose **Distribution controls → Edit → Sharing**, complete the required app details, select **Jira** as the installation app, and save. Copy the displayed **Installation link**. Judges need a Jira site with Jira Service Management and Rovo. [Atlassian distribution steps](https://developer.atlassian.com/platform/forge/distribute-your-apps/#start-sharing-your-app)

## Local implementation and checks

Everything inside `/Users/abner.huang/projects/codegeist-2026/safe-signoff/` has been implemented, tested, linted offline, bundle-verified, and committed cleanly to local `main` (no remote push):

- **Deterministic Offline Core (`src/core/`, `ethers` v6, zero external RPC, zero LLM math):**
  - EIP-712 `safeTxHash`, `domainSeparator`, `messageHash`, and `typedData` calculation supporting both **Safe v1.3.0 / v1.4.1** (`chainId` domain) and **legacy Safe v1.1.1 / v1.2.0** (no-`chainId` domain).
  - Deterministic ABI decoder covering **ERC-20** (`transfer`, `transferFrom`, `approve`, `increaseAllowance`, `decreaseAllowance`), **Uniswap Permit2**, **Safe governance/security** (`addOwnerWithThreshold`, `removeOwner`, `swapOwner`, `changeThreshold`, `enableModule`, `disableModule`, `setGuard`, `setFallbackHandler`, `changeMasterCopy`), **EIP-1967 / Transparent / UUPS proxy upgrades** (`upgradeTo`, `upgradeToAndCall`), and recursive binary **`MultiSend` / `MultiSendCallOnly` (`0x8d80ff0a`)** unpacking.
  - Treasury policy & exploit risk engine catching `UNTRUSTED_DELEGATECALL`, `DELEGATECALL_SELECTOR_SPOOFING` (the exact Feb 2025 Bybit attack pattern), `APPROVE_UNLIMITED`, `OWNER_OR_THRESHOLD_CHANGE`, `SINGLE_SIGNER_THRESHOLD`, `MODULE_CHANGE`, `GUARD_OR_FALLBACK_CHANGE`, `PROXY_IMPLEMENTATION_UPGRADE`, `MULTISEND_DELEGATECALL_CAPABLE`, `VALUE_ABOVE_POLICY_LIMIT` (including aggregated MultiSend batch outflows), `ADDRESS_NOT_IN_ALLOWLIST`, `UNKNOWN_TARGET`, and `NONCE_GAP`.
  - Tamper-evident **Keccak-256 hash-chained approval log** binding every JSM signer approval/rejection to the exact `safeTxHash` and reviewer decision.
- **Atlassian Forge App (`manifest.yml`, `src/backend/`, `src/frontend/`, `skills/`):**
  - **JSM Modules:** `jiraServiceManagement:portalRequestCreatePropertyPanel` + `jiraServiceManagement:portalRequestDetail`.
  - **Jira Modules:** `jira:issuePanel` (*Safe Sign-off — Approval Checklist*), `jira:customField` (*Treasury Risk Level*), `jira:adminPage` (*Safe Sign-off — Treasury Policy*).
  - **Rovo Modules (Bonus Prize):** `rovo:agent` (*Safe Sign-off Reviewer*), `rovo:skill` (`safe-treasury-review-playbook` with `SKILL.md` + hardware-wallet reference doc), `rovo:mcp` (`safe-signoff-mcp-tools`), and 3 reusable `action` modules (`decode-safe-transaction`, `evaluate-treasury-ticket`, `post-treasury-review`).
  - **Allowlisted Egress:** Optional Safe Transaction/Queue Service lookup strictly pinned to `https://api.safe.global` in `manifest.yml`.
- **Automated Verification Results:**
  - `npm test` -> **4 test files passed, 24/24 tests passed** (includes real Ethereum Mainnet SafeDAO Treasury & ENS Endowment executed transactions reproducing on-chain `safeTxHash` bit-for-bit offline, Feb 2025 Bybit `delegatecall` vector, MultiSend split-evasion, and mocked Forge KVS / Jira API / Rovo action / UI Kit resolver lifecycle).
  - `npm run typecheck` -> **0 TypeScript errors** (`strict: true`).
  - `npm run lint:offline` -> **PASS** (`@forge/manifest` schema validator + all 16 `@forge/lint` static/Rovo/scope rules with **0 errors, 0 warnings** + `esbuild` compilation producing a backend bundle and 5 clean UI Kit frontend bundles).
  - `npm run seed:demo -- --dry-run` -> **PASS** (generates 5 realistic pre-decoded treasury tickets offline).
- **Submission Documentation:**
  - `README.md` (architecture, cited Forge doc URLs, Node `22.23.4` / `run-forge.sh` setup, judge install & test steps, fixture provenance).
  - `DEVPOST.md` (judge walkthrough with the FBI advisory; technology requirement section; Specialized Industries + Best Agents write-ups).
  - `VIDEO.md` (`3:00` shot-by-shot script `<= 4:30` limit).
