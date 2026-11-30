# Safe Sign-off

A second view of a treasury payment, inside the Jira Service Management request where a reviewer decides whether to sign.

## The decision

A payroll operator asks for an 85,000 USDC payout. The treasury reviewer needs to answer two questions before opening a wallet. Who will receive the money? What exact transaction am I being asked to sign? An invoice and a screenshot alone cannot answer the second question.

The FBI reported approximately $1.5 billion stolen from Bybit in February 2025. That incident motivated our choice of a disguised transaction as a demo case. The example illustrates a review decision a treasury team can make today. [FBI public advisory](https://www.ic3.gov/PSA/2025/PSA250226)

## Try the two decisions

1. On a Jira Service Management customer request, select the clean payroll example. The preview shows the decoded recipient, amount, policy verdict and Safe transaction hash. Submit the request and compare the hash in the agent’s checklist.
2. Start a second request and choose the malicious delegatecall example. The bytes resemble a transfer, but the operation would run another contract’s code in the treasury wallet’s own context. Read the BLOCK verdict and the flagged target.
3. Open **Safe Sign-off Reviewer** and ask, “Why should I stop this payment? Post the evidence to this ticket.” Compare the hash in the Jira comment with the checklist, then record a rejection. On a clean request, a reviewer can record a personal attestation after independently comparing the hardware display.

## How it works on Forge

The Specialized Industries entry serves treasury operations and multisig reviewers. A JSM portal panel accepts the proposal, a Jira issue panel presents decoded calls, and the policy admin page configures the treasury’s thresholds and allowlists. Forge storage holds policy, ticket analysis and reviewer decisions. The TypeScript core computes ABI calls and EIP-712 hashes from transaction fields. Raw JSON works offline. Pasting a Safe service link enables a lookup and keeps the expected hash from the link for comparison.

For the **Best Agents** bonus, the Forge manifest declares a named Rovo agent. Its tools decode a transaction, evaluate a ticket and post the structured review. Human reviewers supply the decision. Jira records their account, the transaction hash and their stated hardware comparison. Signing and fund movement happen outside this app. [Forge Rovo agent module](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-agent/)

## Evidence and next step

Offline tests compare computed hashes against saved SafeDAO and ENS transaction records and exercise permission checks, blocked approvals and ticket comments with mocked Forge APIs. Our next validation is to give treasury reviewers the two cases in a fresh Jira site and measure whether they identify the affected account and choose the appropriate action. Installation and recording status are tracked in STATUS.md.
