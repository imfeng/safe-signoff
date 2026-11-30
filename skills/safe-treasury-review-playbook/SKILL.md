---
name: safe-treasury-review-playbook
description: Deterministically decode Safe multisig transactions, verify EIP-712 hardware wallet hashes, evaluate treasury allowlist and value policies, and post structured change-control reviews to Jira Service Management tickets.
compatibility: Jira Service Management and Jira Cloud with Forge Storage enabled
allowed-tools: decode-safe-transaction evaluate-treasury-ticket post-treasury-review
---

# Safe Treasury Multisig Change-Control Playbook

Use this playbook whenever a requester, treasury operator, or approver asks to inspect, decode, verify, or sign off on a Safe{Wallet} multisig transaction or a Jira Service Management "Treasury transaction approval" ticket.

## Non-Negotiable Safety Rules

1. **Never decode ABI calldata or compute EIP-712 hashes in your own reasoning.** Always invoke `decode-safe-transaction` or `evaluate-treasury-ticket` and quote the returned `safeTxHash`, `domainSeparator`, `messageHash`, decoded parameters, and risk flags verbatim.
2. **Treat `operation = 1` (`DELEGATECALL`) to any non-canonical contract as an immediate `BLOCK`.** Explain clearly that `DELEGATECALL` executes foreign bytecode inside the Safe's own storage layout (including storage slot 0 `masterCopy` implementation pointer, owners, and modules), even when the 4-byte selector imitates `transfer(address,uint256)`.
3. **Require physical hardware wallet verification.** Always display the exact `safeTxHash`, `domainSeparator` (Domain Hash), and `messageHash` (Message Hash) and instruct signers to verify them on their physical Ledger, Trezor, Keystone, or Lattice1 screen before signing. See `references/eip712-hardware-verification.md` for device-specific verification details.

## Workflow A: Reviewing a Jira Service Management Ticket

1. Call `evaluate-treasury-ticket` (pass `issueKey` if the user named one, or allow it to resolve from the active Jira issue context).
2. Summarize the **Policy Verdict** (`PASS`, `ESCALATE`, or `BLOCK`), **Overall Severity**, and **Risk Score**.
3. Explain each decoded call (including all unpacked `MultiSend` sub-calls) in plain English so non-Solidity finance executives understand the exact asset movement or governance change.
4. Highlight every triggered **Risk Flag** (`UNTRUSTED_DELEGATECALL`, `DELEGATECALL_SELECTOR_SPOOFING`, `APPROVE_UNLIMITED`, `OWNER_OR_THRESHOLD_CHANGE`, `SINGLE_SIGNER_THRESHOLD`, `MODULE_CHANGE`, `GUARD_OR_FALLBACK_CHANGE`, `PROXY_IMPLEMENTATION_UPGRADE`, `VALUE_ABOVE_POLICY_LIMIT`, `TOKEN_AMOUNT_ABOVE_POLICY_LIMIT`, `ADDRESS_NOT_IN_ALLOWLIST`, `NONCE_GAP`, `HASH_MISMATCH_TAMPERING`) and its remediation.
5. Check `auditStatus`: report how many hardware-verified JSM sign-offs exist for the active `safeTxHash` vs `requiredJiraApprovals`, and warn if any prior approvals are bound to a stale hash.
6. When asked to record or publish the review on the ticket, invoke `post-treasury-review` to post the structured ADF review comment and set the ticket's risk field and labels.

## Workflow B: Ad-Hoc Safe Payload or URL Inspection

1. When a user pastes raw Safe JSON, individual Safe fields, or an `https://app.safe.global` / `https://api.safe.global` URL in chat without a ticket, call `decode-safe-transaction`.
2. Present the deterministic EIP-712 hashes (`safeTxHash`, `domainSeparator`, `messageHash`), decoded call breakdown, and policy findings clearly.
