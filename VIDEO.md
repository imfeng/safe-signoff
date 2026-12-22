# Safe Sign-off recording script

Target length 3 minutes. Record the installed app in a demo project with JSM and Rovo. Use test proposals and accounts. The final edit needs a publicly visible YouTube link. [Codegeist submission rules](https://codegeist2026.devpost.com/rules)

- [Treasury request form](https://one-atlas-k5l2o.atlassian.net/servicedesk/customer/portal/12/create/307)
- [Clean seeded request in Jira](https://one-atlas-k5l2o.atlassian.net/browse/TREAS-1) · [Customer view](https://one-atlas-k5l2o.atlassian.net/servicedesk/customer/portal/12/TREAS-1)
- [Blocked seeded request in Jira](https://one-atlas-k5l2o.atlassian.net/browse/TREAS-2) · [Customer view](https://one-atlas-k5l2o.atlassian.net/servicedesk/customer/portal/12/TREAS-2)
- [Safe Sign-off policy settings](https://one-atlas-k5l2o.atlassian.net/jira/settings/apps/f03ca23f-64c1-47dd-9aaa-ee2b4b95238b/4a6f85b9-d476-41e8-9027-7bb00147c647)

| Time | Record on screen | Voiceover |
|---|---|---|
| 0:00–0:20 | Open the treasury portal with the clean payroll preset selected. Zoom in on amount, recipient and verdict. | “Who signs a treasury payout? ENS working-group rules, for example, require three of four keyholders when a secretary serves. In our fictional payroll case, finance requests 85,000 USDC. Each reviewer needs to know exactly what they are being asked to sign.” |
| 0:20–0:55 | Submit the clean request. In the Jira issue panel compare the full Safe transaction hash with the portal preview. | “The same request carries the payment through to review. Here are the recipient, decoded operation and exact hash to compare on the signing device.” |
| 0:55–1:35 | Start another request. Select the malicious delegatecall preset. Show the changed hash, BLOCK verdict and target. Submit and open the issue. | “In its Bybit investigation, Safe reported a disguised transaction. Here is our fictional second proposal. It looks like a token transfer at first glance. The operation asks the wallet to run someone else’s code in its own context. That changes the decision.” |
| 1:35–2:20 | Open Safe Sign-off Reviewer. Ask “Why should treasury reject this request? Post the review to this issue.” Show the action confirmation if prompted, then the actual comment after refresh. | “Rovo explains the finding. The Forge action supplies the decoded operation and the hash. A second reviewer can reopen the ticket and compare that evidence.” |
| 2:20–2:50 | Show disabled approval, enter a reason, click Reject Transaction, then open Audit Trail. | “The reviewer can reject this proposal. Their Jira identity, reason and decision stay linked to this hash. The wallet has never been asked to move funds.” |
| 2:50–3:00 | Show the matching hash in the rejection and comment. Caption: “Pilot measure: correct decision + exact hash / requests reviewed.” | “In a treasury pilot we would count correct decisions tied to the exact hash, and time each review. This ticket shows what we would score.” |

Before recording, rehearse the portal-to-ticket handoff as a customer and the Rovo action as a reviewer. Enter the rejection note before clicking the decision button. Leave the hardware-comparison checkbox clear unless a reviewer actually compares a device. Show the resulting comment after it appears. Keep any missing live step open in STATUS.md.

Source cards for the opening and incident scenes: [ENS DAO rules §§8 and 10](https://docs.ens.domains/dao/wg/rules/) · [Safe Foundation’s February 2025 statement](https://safefoundation.org/blog/safe-ecosystem-foundation-statement). Show the pilot measure as a proposal.
