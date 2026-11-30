# STATUS — Safe Sign-off (Codegeist 2026 Entry B)

## 1. What Is Completed & Verified Locally

Everything inside `/Users/abner.huang/projects/codegeist-2026/safe-signoff/` has been implemented, tested, linted offline, bundle-verified, and committed cleanly to local `main` (no remote push):

- **Deterministic Offline Core (`src/core/`, `ethers` v6, zero external RPC, zero LLM math):**
  - EIP-712 `safeTxHash`, `domainSeparator`, `messageHash`, and `typedData` calculation supporting both **Safe v1.3.0 / v1.4.1** (`chainId` domain) and **legacy Safe v1.1.1 / v1.2.0** (no-`chainId` domain).
  - Deterministic ABI decoder covering **ERC-20** (`transfer`, `transferFrom`, `approve`, `increaseAllowance`, `decreaseAllowance`), **Uniswap Permit2**, **Safe governance/security** (`addOwnerWithThreshold`, `removeOwner`, `swapOwner`, `changeThreshold`, `enableModule`, `disableModule`, `setGuard`, `setFallbackHandler`, `changeMasterCopy`), **EIP-1967 / Transparent / UUPS proxy upgrades** (`upgradeTo`, `upgradeToAndCall`), and recursive binary **`MultiSend` / `MultiSendCallOnly` (`0x8d80ff0a`)** unpacking.
  - Treasury policy & exploit risk engine catching `UNTRUSTED_DELEGATECALL`, `DELEGATECALL_SELECTOR_SPOOFING` (the exact Feb 2025 Bybit attack pattern), `APPROVE_UNLIMITED`, `OWNER_OR_THRESHOLD_CHANGE`, `SINGLE_SIGNER_THRESHOLD`, `MODULE_CHANGE`, `GUARD_OR_FALLBACK_CHANGE`, `PROXY_IMPLEMENTATION_UPGRADE`, `MULTISEND_DELEGATECALL_CAPABLE`, `VALUE_ABOVE_POLICY_LIMIT` (including aggregated MultiSend batch outflows), `ADDRESS_NOT_IN_ALLOWLIST`, `UNKNOWN_TARGET`, and `NONCE_GAP`.
  - Tamper-evident **Keccak-256 hash-chained approval log** binding every JSM signer approval/rejection to the exact `safeTxHash` and `policySnapshotHash`.
- **Atlassian Forge App (`manifest.yml`, `src/backend/`, `src/frontend/`, `skills/`):**
  - **JSM Modules:** `jiraServiceManagement:portalRequestCreatePropertyPanel` + `jiraServiceManagement:portalRequestDetail`.
  - **Jira Modules:** `jira:issuePanel` (*Safe Sign-off — Approval Checklist*), `jira:customField` (*Treasury Risk Level*), `jira:adminPage` (*Safe Sign-off — Treasury Policy*).
  - **Rovo Modules (Bonus Prize):** `rovo:agent` (*Safe Sign-off Reviewer*), `rovo:skill` (`safe-treasury-review-playbook` with `SKILL.md` + hardware-wallet reference doc), `rovo:mcp` (`safe-signoff-mcp-tools`), and 3 reusable `action` modules (`decode-safe-transaction`, `evaluate-treasury-ticket`, `post-treasury-review`).
  - **Allowlisted Egress:** Optional Safe Transaction/Queue Service lookup strictly pinned to `https://api.safe.global` in `manifest.yml`.
- **Automated Verification Results:**
  - `npm test` -> **4 test files passed, 17/17 tests passed** (includes real Ethereum Mainnet SafeDAO Treasury & ENS Endowment executed transactions reproducing on-chain `safeTxHash` bit-for-bit offline, Feb 2025 Bybit `delegatecall` vector, MultiSend split-evasion, and mocked Forge KVS / Jira API / Rovo action / UI Kit resolver lifecycle).
  - `npm run typecheck` -> **0 TypeScript errors** (`strict: true`).
  - `npm run lint:offline` -> **PASS** (`@forge/manifest` schema validator + all 16 `@forge/lint` static/Rovo/scope rules with **0 errors, 0 warnings** + `esbuild` compilation producing a **262.5 KB** backend bundle and 5 clean UI Kit frontend bundles).
  - `npm run seed:demo -- --dry-run` -> **PASS** (generates 5 realistic pre-decoded treasury tickets offline).
- **Submission Documentation:**
  - `README.md` (architecture, cited Forge doc URLs, Node `22.23.4` / `run-forge.sh` setup, judge install & test steps, fixture provenance).
  - `DEVPOST.md` (complete draft with verified Feb 2025 Bybit citations: FBI PSA `I-022625-PSA`, Safe Ecosystem Foundation statement, Bybit statement, Sygnia, NCC Group; technology requirement section; Specialized Industries + Best Agents write-ups).
  - `VIDEO.md` (`4:15` shot-by-shot script `<= 4:30` limit).

---

## 2. Blocked on User (Requires Atlassian Cloud Credentials & Manual Portal Actions)

Because `FORGE_EMAIL` and `FORGE_API_TOKEN` are not present on this machine, live `forge register`, `forge lint` (remote GraphQL metadata step), `forge deploy`, `forge install`, and live JSM ticket seeding require your Atlassian developer credentials.

### Step 1: Configure Local Forge Credentials (Outside Git)
Create `/Users/abner.huang/projects/codegeist-2026/.forge-env` (already ignored by `.gitignore` and automatically sourced by `./scripts/run-forge.sh`):

```bash
cat <<'EOF' > ~/projects/codegeist-2026/.forge-env
export FORGE_EMAIL="your-atlassian-email@example.com"
export FORGE_API_TOKEN="your-atlassian-api-token"
export ATLASSIAN_SITE_URL="https://your-site.atlassian.net"
export JSM_PROJECT_KEY="TREAS"
EOF
chmod 600 ~/projects/codegeist-2026/.forge-env
```

*(Generate an API token at `https://id.atlassian.com/manage-profile/security/api-tokens` and sign up for a free Jira + JSM + Rovo Cloud developer site at `http://go.atlassian.com/cloud-dev` if you do not have one yet.)*

### Step 2: Register, Online-Lint, Deploy, and Install on Your Jira + JSM Cloud Site

```bash
cd ~/projects/codegeist-2026/safe-signoff

# 1. Register a real Atlassian Forge App ARI into manifest.yml
./scripts/run-forge.sh register "Safe Sign-off"

# 2. Run online Forge lint (now authenticated)
./scripts/run-forge.sh lint

# 3. Deploy to production environment (required for Devpost judge sharing links)
./scripts/run-forge.sh deploy -e production

# 4. Install onto your Jira / Jira Service Management Cloud site
./scripts/run-forge.sh install -e production --product jira --site your-site.atlassian.net --non-interactive
```

### Step 3: Add Request Type & Seed Demo Tickets
1. In your JSM project (**Project settings -> Request types**), add a request type named **`Treasury transaction approval`** so requesters can test the portal property panel interactively.
2. Seed the 5 demo treasury tickets into your JSM project:
   ```bash
   source ~/projects/codegeist-2026/.forge-env
   export PATH="$HOME/.nvm/versions/node/v22.23.4/bin:$PATH"
   npm run seed:demo
   ```

### Step 4: Generate Judge Testing Link, Record Video & Submit on Devpost
1. **Generate Judge App Installation Link:**
   - Open `https://developer.atlassian.com/console/myapps/`, select **Safe Sign-off -> Distribute -> Edit**, choose the `production` environment, enable sharing, and copy the installation link (`https://developer.atlassian.com/platform/forge/distribute-your-apps/#start-sharing-your-app`).
2. **Push Repository (if making public or sharing repo access):**
   - Commit the updated `app.id` in `manifest.yml` after running `register` (`git commit -am "chore: set registered Forge app ARI"`), create a GitHub repo, and push `main`.
3. **Record `< 5:00` Demo Video:**
   - Follow [`VIDEO.md`](./VIDEO.md) (`~4:15` runtime) on your installed JSM + Rovo site and upload to YouTube (Public or Unlisted).
4. **Submit on Devpost:**
   - Paste [`DEVPOST.md`](./DEVPOST.md) into the Codegeist 2026 submission form, select **Apps for Specialized Industries** + bonus **Best Agents — Rovo / Assignable agents**, and include the Forge judge installation link + YouTube demo URL.
