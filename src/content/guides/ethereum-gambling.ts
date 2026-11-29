import type { Guide } from "./types";

export const guide: Guide = {
  slug: "ethereum-gambling",
  cluster: "Crypto payments",
  keyword: "ethereum gambling",
  secondary: ["eth casino", "ethereum casino", "eth gambling", "ethereum gas fees"],
  title: "Ethereum Gambling: Deposit ETH Without High Gas Fees",
  description:
    "Ethereum gambling explained: why mainnet gas can cost dollars per deposit, how Base cuts that to cents, a $20 worked example and how to avoid the wrong chain.",
  h1: "Ethereum gambling: ETH deposits, gas and layer-2 networks",
  answer:
    "Ethereum gambling means funding a casino with ETH or with tokens that live on Ethereum-style networks. On Ethereum mainnet, every send pays a gas fee that can dwarf a small bet. Layer-2 networks such as Base use ETH for gas too, but typically cost cents instead of many dollars. Confirmations are faster on those rollups. PVPspinArena accepts ETH and USDC on Base, not ETH on Ethereum mainnet. Sending mainnet ETH to a Base deposit address is a wrong-network transfer and will not credit.",
  facts: [
    "Ethereum mainnet gas is paid in ETH and can cost several dollars for a simple transfer when the chain is busy.",
    "Base, Arbitrum, Optimism and other layer 2s also use ETH for gas, usually at a much lower dollar price.",
    "A 0x address looks the same on mainnet and on Base; the chain you select in the wallet is what matters.",
    "PVPspinArena accepts ETH and USDC on Base, not Ethereum mainnet ETH. On-chain Bitcoin is a separate deposit.",
    "PVPspinArena has no daily withdrawal limit; once a day\'s withdrawals pass $250, the payout is reviewed before it is sent.",
  ],
  howTo: true,
  sections: [
    {
      id: "what-is",
      title: "What ethereum gambling means",
      body: "Ethereum gambling covers three different ways of paying. All three use 0x addresses and all three charge gas in ETH.\n\n- **Mainnet ETH casinos** ask you to send ETH on Ethereum (chain ID 1).\n- **Token casinos on mainnet** ask for USDC, USDT or another ERC-20 on Ethereum.\n- **Layer-2 casinos** ask for ETH or tokens on Base, Arbitrum, Optimism or another rollup.\n\nThe wallet screen looks the same in all three cases, so the network you have selected is the thing to check before every send. Gambling is for adults 18 or over, and the price of the bet itself does not change with the network: cheap gas does not make a bet safer.\n\nPVPspinArena runs Jackpot, Coinflip, Roulette, P2P Slott, six-max poker, 8-ball pool and the PvPStrike shooter on one dollar balance. It takes **ETH on Base** and **USDC on Base**, and on-chain Bitcoin as a separate route. It does not take SOL, LTC, DOGE or USDT, and it does not take ETH on Ethereum mainnet. The rest of the cluster is under [crypto payments](/guides/topics/crypto-payments).",
    },
    {
      id: "mainnet",
      title: "ETH deposits on Ethereum mainnet",
      body: "On mainnet, you send ETH from a wallet to the casino's 0x address while the wallet network is set to Ethereum. Validators include the transaction in a block. A site may wait for a handful of mainnet confirmations — often a minute or two in clock time, longer if it is conservative.\n\n### Why this path is expensive for small bets\n\nGas is the fee for computation and storage on Ethereum. A simple ETH transfer is one of the cheaper mainnet actions, and it can still be $2, $8 or more when many people are using the chain. An ERC-20 token transfer costs more gas than a plain ETH send. If you planned a $15 session, a $7 fee to arrive and another fee to leave can be the largest cost you pay.\n\n### When mainnet still makes sense\n\nLarge transfers, settlement that must live on L1, or a casino that truly only watches chain ID 1. For everyday stakes, a layer 2 is usually the cheaper choice. Compare the two in [Base vs Ethereum](/guides/base-vs-ethereum).",
    },
    {
      id: "gas",
      title: "Gas fees on Ethereum, in practice",
      body: 'Gas has two parts people mix up.\n\n- **Gas used**: how much work the transaction did. An ETH send uses 21,000 gas. Token transfers use more.\n- **Gas price**: how much you pay per unit, in gwei, which rises with demand.\n\nYou pay **gas used × gas price** in ETH. The dollar cost is that ETH amount times the ETH price. Nobody at the casino "sets your gas" when you deposit from your own wallet. You (or the wallet\'s estimator) set it. The casino pays gas when it sends a withdrawal.\n\n[Gas fees explained](/guides/gas-fees-explained) is the plain-language version. The gambling-specific point is simple: if the fee is a large fraction of the deposit, you picked the wrong network or the wrong moment.\n\nEIP-1559 also burns a base fee and pays a tip to validators. You do not need the mechanism to make a good decision. You need a fee preview in the wallet before you hit confirm.\n\n### Reading a wallet fee preview\n\nMost wallets show a dollar estimate and a wait time (slow, market, fast). For a casino deposit, market is usually enough on Base. On mainnet, "fast" during a busy NFT launch is how a $20 plan becomes a $12 arrival. If the estimate is more than about 10% of the deposit, change network or wait. You can also lower the max fee on advanced settings, but if you set it below the current base fee the transaction will sit pending. A pending transaction is not credited, and cancelling it on mainnet can cost a second gas payment, which is one more reason to keep small sessions on Base.',
    },
    {
      id: "l2",
      title: "Layer-2 networks like Base",
      body: "A layer 2 processes transactions off Ethereum's crowded main chain and posts data back to Ethereum. You still use an 0x wallet. You still pay gas in ETH. The ETH has to be **on that layer 2**.\n\n### Base in one paragraph\n\nBase is an optimistic rollup incubated by Coinbase. Chain ID 8453. Blocks are about two seconds. Circle issues native USDC on Base. PVPspinArena settles here. See the [Base network](/guides/base-network) guide for architecture.\n\n### Other L2s\n\nArbitrum, Optimism, zkSync and others exist. A deposit of ETH on Arbitrum is **not** a deposit of ETH on Base. Same address format, different ledger. Exchanges list these as separate withdrawal networks. Pick the one the casino named.\n\n### ETH on Base versus USDC on Base\n\nBoth are accepted on PVPspinArena. USDC credits one-for-one into a dollar ledger. ETH is converted to a dollar amount at the moment of credit, then no longer tracks ETH. You still need a little ETH on Base in the wallet to pay gas for the USDC send.",
    },
    {
      id: "howto-deposit",
      title: "How to deposit ETH on Base, step by step",
      body: "This is the path that matches PVPspinArena.\n\n1. **Install or open an EVM wallet** such as MetaMask. Add Base (chain ID 8453) if it is not already listed.\n2. **Get ETH on Base**, not on Ethereum mainnet. Withdraw ETH from an exchange choosing the Base network, or move ETH through a reputable bridge if you understand the extra risk.\n3. **Optional: get USDC on Base** if you prefer a stable chip. Many people deposit USDC and keep only a few dollars of ETH for gas.\n4. **Open your PVPspinArena profile**, connect the wallet and sign the verification message. The signature cannot move funds.\n5. **Copy the deposit address** from the [wallet](/how-it-works#wallet) page. Confirm the page says Base.\n6. **Send ETH on Base** (or USDC on Base) from that same verified address. In the wallet, the network selector must say Base before you confirm.\n7. **Wait for the site's confirmations** and dual-provider check. A typical credit is a minute or two after the Base transaction is safe.\n8. **Play only after the balance updates.** Open [Coinflip](/coinflip) or another listed game when the credit notice is on screen.\n\nIf the wallet is still on Ethereum mainnet, stop. Changing the destination address is not enough. Change the network.\n\n### Checks after you press confirm\n\n- The wallet activity tab should say Base, not Ethereum.\n- A Base explorer should show the hash within a few seconds.\n- The token should be ETH or native USDC, not a random ERC-20 you swapped by mistake.\n- The amount leaving the wallet should match the amount you typed. A second popup for a token approval is not required for a plain deposit on this site. If you see an unlimited approval, you are not on the deposit flow — cancel.\n\nKeep a written note of the hash until the credit notice appears. If you switch browser tabs and lose the wallet popup result, the explorer is the source of truth, not your memory of the dollar amount.",
    },
    {
      id: "example",
      title: "Worked example: $20 of play, mainnet versus Base",
      body: 'ETH is $3,200 in this example. You want $20 of play plus room for fees.\n\n### Expensive path (mainnet ETH to a mainnet casino)\n\nYou send 0.008 ETH ($25.60) on Ethereum. Gas is 21,000 × 25 gwei = 0.000525 ETH ($1.68). The casino credits 0.008 ETH. If ETH dips 3% before you play, the dollar chip is already lighter. A later withdrawal pays mainnet gas again from the casino\'s side and may take a larger minimum.\n\n### Intended path (PVPspinArena)\n\nYou withdraw 22 USDC and 0.004 ETH on **Base** from an exchange. Withdrawal fees: $1.00 on USDC, $0.50 on ETH. You receive 21 USDC and about 0.0038 ETH.\n\nYou deposit 20 USDC on Base. Gas: 0.000004 ETH ($0.01). The site credits $20.00. Leftover ETH stays in the wallet for a later cashout send if you move leftover USDC elsewhere.\n\n| Path | Fee to move ~$20 | Clock | Price risk after credit |\n| --- | --- | --- | --- |\n| ETH on Ethereum mainnet | Often $1–$15+ | Minutes | ETH still moves if balance stays in ETH |\n| ETH on Base, then converted | Cents | About a minute | Dollar amount fixed at credit |\n| USDC on Base | Cents | About a minute | Dollar chip |\n\nMainnet is often the expensive path because the gas is large relative to a small stake, not because Ethereum is "broken."',
    },
    {
      id: "wrong-network",
      title: "Risks of sending on the wrong network",
      body: 'The 0x address that holds your ETH on mainnet is the same string as your Base address. Funds do not follow the address across chains. They sit on the chain you broadcast to.\n\n### Failures that look successful\n\n- Exchange withdrawal set to **Ethereum**; casino watches **Base**. Explorer on etherscan.io shows success. BaseScan shows nothing.\n- Wallet network set to **Ethereum**; you paste the Base deposit address. You paid mainnet gas to a key that may or may not be controlled on L1.\n- You bridge to **Arbitrum** and then send to a **Base** casino address.\n\nRecovery is a support process with no promise. Do not send a second transaction to "push" the first.\n\nRead the [USDC casino](/guides/usdc-casino) deposit rules: verified sender, Base only, two providers. The same discipline applies to ETH on Base.\n\n### How to talk to support without making it worse\n\nSend the Base transaction hash, the sending address, the amount, and the UTC time. Do not send a seed phrase, a screenshot of a mainnet explorer without saying it is mainnet, or a second transfer "to get attention." If the first send was on chain ID 1, say so immediately. Honesty about the network is faster than hoping the site will notice ETH on the wrong ledger.\n\nIf you used a bridge and the claim on Base never happened, that is a bridge-support problem until the tokens sit in your Base wallet. The casino cannot credit a balance it has not received.',
    },
    {
      id: "pvp",
      title: "ETH on PVPspinArena after it credits",
      body: 'Once ETH or USDC credits, your balance is in dollars and works in every game on the site. Each game shows its fee before you join. Withdrawals have a $20 minimum and no daily limit; once a day\'s withdrawals pass $250, the payout is reviewed before it is sent. USDC or ETH goes back on Base to the wallet you linked.\n\n### After the session\n\nIf you withdraw ETH on Base, the dollar amount you requested is sent as ETH at send time. If you withdraw USDC, you get USDC. Either way you are back in a wallet, not in a casino ledger. Move leftover funds off the gaming wallet if you do not plan to play again soon.\n\nIf you still hold mainnet ETH you never meant to gamble with, leave it there. Do not "clean it up" by bridging a tiny leftover that costs more in gas than it is worth.\n\nMainnet is a reasonable choice for sites that watch chain ID 1. This site does not, so here mainnet is both the wrong network and the expensive one. Use Base, keep a little ETH for gas, and prefer USDC if you want the session to stay a dollar session.\n\n### A note on speed and chasing\n\nLayer-2 confirmations are fast enough that you can deposit, lose, and deposit again in a few minutes. That speed is convenient, and it is also a risk for the budget. Decide the refill rule before the first bet: for example, one deposit per day, or no deposit after a loss limit.',
    },
  ],
  faqs: [
    {
      q: "Does PVPspinArena accept ETH on Ethereum mainnet?",
      a: "No. Send ETH or USDC on Base only. Mainnet ETH to the deposit address will not credit through the automatic system.",
    },
    {
      q: "Why is ethereum gambling on mainnet expensive for small bets?",
      a: "Gas is paid in ETH at mainnet prices. A transfer can cost several dollars, which is a large tax on a $10 or $20 deposit.",
    },
    {
      q: "Do I pay gas in USDC on Base?",
      a: "No. Base gas is paid in ETH. Keep a small ETH balance on Base even if you deposit USDC.",
    },
    {
      q: "How long does an ETH deposit on Base take?",
      a: "The chain confirms in seconds. The site still waits for its confirmation policy and two data providers, usually about a minute or two after a healthy transfer.",
    },
    {
      q: "If I deposit ETH, does my balance keep moving with the ETH price?",
      a: "Not after credit. PVPspinArena converts ETH to a dollar amount when it credits, then keeps the ledger in dollar cents.",
    },
    {
      q: "Is there a withdrawal limit?",
      a: "There is no daily limit. The minimum is $20, and once a day\'s withdrawals pass $250 the payout is reviewed before it is sent. USDC and ETH payouts go out on Base, not mainnet, to the wallet you linked.",
    },
  ],
  sources: [
    { label: "Ethereum.org — Gas and fees", url: "https://ethereum.org/en/developers/docs/gas/" },
    { label: "Ethereum.org — Layer 2", url: "https://ethereum.org/en/layer-2/" },
    { label: "Base documentation", url: "https://docs.base.org/" },
    { label: "Etherscan gas tracker", url: "https://etherscan.io/gastracker" },
  ],
  related: ["usdc-casino", "gas-fees-explained", "crypto-bridge", "bitcoin-casino"],
  updated: "2026-11-29",
};
