# EIP-712 Hardware Wallet Hash Verification Reference

Safe v1.3.0 and v1.4.1 multisig wallets sign EIP-712 structured messages rather than raw Ethereum transactions:

- `domainSeparator = keccak256(abi.encode(DOMAIN_SEPARATOR_TYPEHASH, chainId, safeAddress))`
  where `DOMAIN_SEPARATOR_TYPEHASH = 0x47e79534a245952e8b16893a336b85a3d9ea9fa8c573f3d803afb92a79469218`.
- `messageHash = keccak256(abi.encode(SAFE_TX_TYPEHASH, to, value, keccak256(data), operation, safeTxGas, baseGas, gasPrice, gasToken, refundReceiver, nonce))`
  where `SAFE_TX_TYPEHASH = 0xbb8310d486368db6bd6f849402fdd73ad53d316b5a4b2644ad6efe0f941286d8`.
- `safeTxHash = keccak256(0x1901 || domainSeparator || messageHash)`.

## How Signers Compare Hashes on Hardware Wallets

- **Ledger (Nano S Plus / Nano X / Stax / Flex):** Displays `Domain hash` (`domainSeparator`) and `Message hash` (`messageHash`) on the physical secure-element screen during EIP-712 signing. Both must match the values computed by Safe Sign-off inside Jira Service Management.
- **Trezor (Model T / Safe 3 / Safe 5) & Keystone:** Displays EIP-712 `verifyingContract`, `chainId`, `to`, `value`, `operation` (`0` vs `1`), `nonce`, and `data`. Confirm `operation` is `0` unless calling an allowlisted `MultiSendCallOnly` contract, and verify `safeTxHash` matches the JSM ticket.
- **If ANY byte differs** between the JSM ticket's deterministic hashes and the hardware wallet screen, **abort signing immediately** and escalate as potential front-end or gateway tampering.
