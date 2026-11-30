# Safe Sign-off

A second view of a treasury payment, inside the Jira Service Management request where a reviewer decides whether to sign.

## The decision

Who releases the money? ENS DAO’s working-group rules give a concrete example. A lead steward initiates disbursements. With a secretary in office, the three elected stewards and the secretary hold the keys, and three of the four must sign a payout. A Safe owner’s signature covers the transaction parameters, including the target, value, data and operation. [ENS DAO working-group rules §§8.7 and 10.3–4](https://docs.ens.domains/dao/wg/rules/) · [Safe transaction and threshold](https://docs.safe.global/advanced/smart-account-concepts)

What if several reviewers see the same misleading proposal? Safe’s February 2025 statement reported that a compromised developer machine led to a disguised transaction being proposed to Bybit. The FBI put the theft at approximately $1.5 billion. These are incident facts. Our demo uses a fictional payroll request to show what a second review surface can reveal before anyone signs. [Safe Foundation statement](https://safefoundation.org/blog/safe-ecosystem-foundation-statement) · [FBI advisory](https://www.ic3.gov/PSA/2025/PSA250226)

In our example, payroll operations requests 85,000 USDC. A treasury reviewer checks the recipient and operation in Jira, then compares the transaction hash independently. A second reviewer can see exactly which proposal the first reviewed. The Jira decision records the internal review. The Safe owners control execution.

## Try the two decisions

1. On a Jira Service Management customer request, select the clean payroll example. The preview shows the decoded recipient, amount, policy verdict and Safe transaction hash. Submit the request and compare the hash in the agent’s checklist.
2. Start a second request and choose the malicious delegatecall example. The bytes resemble a transfer, but the operation would run another contract’s code in the treasury wallet’s own context. Read the BLOCK verdict and the flagged target.
3. Open **Safe Sign-off Reviewer** and ask, “Why should I stop this payment? Post the evidence to this ticket.” Compare the hash in the Jira comment with the checklist, then record a rejection. On a clean request, a reviewer can record a personal attestation after independently comparing the hardware display.

## How it works on Forge

The Specialized Industries entry serves treasury operations and multisig reviewers. A JSM portal panel accepts the proposal, a Jira issue panel presents decoded calls, and the policy admin page configures the treasury’s thresholds and allowlists. Forge storage holds policy, ticket analysis and reviewer decisions. The TypeScript core computes ABI calls and EIP-712 hashes from transaction fields. Raw JSON works offline. Pasting a Safe service link enables a lookup and keeps the expected hash from the link for comparison.

For the **Best Agents** bonus, the Forge manifest declares a named Rovo agent. Its tools decode a transaction, evaluate a ticket and post the structured review. Human reviewers supply the decision. Jira records their account, the transaction hash and their stated hardware comparison. Signing and fund movement happen outside this app. [Forge Rovo agent module](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-agent/)

## Evidence and next step

In a local integration test, two reviewers attested to the same sample payment at the same time. Both decisions survived, the hash chain verified and the two-person Jira quorum was met. A separate test replaced the proposal mid-review and confirmed that the older approval was refused. These are repeatable results against mocked Forge storage. [Integration tests](tests/forge-integration.test.ts)

**Proposed pilot measure.** Give treasury reviewers matched routine and disguised requests using their usual workflow and then Safe Sign-off, alternating which workflow each reviewer tries first. Count a correct review only when both the disposition and exact transaction hash match the answer key. Report correct reviews divided by all assigned requests, unsafe approvals of disguised requests, and median time to a correct review in each workflow. The pilot has yet to run. Installation and recording status are tracked in STATUS.md.
