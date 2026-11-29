import type { Guide, GuideCluster } from "./types";
import type { ClusterInfo } from "./clusters";
import { CLUSTERS, MIN_TOPIC_GUIDES } from "./clusters";
import { guide as whatIsACryptoCasino } from "./what-is-a-crypto-casino";
import { guide as provablyFairCasino } from "./provably-fair-casino";
import { guide as pvpGambling } from "./pvp-gambling";
import { guide as pvpCasinoGames } from "./pvp-casino-games";
import { guide as peerToPeerGambling } from "./peer-to-peer-gambling";
import { guide as headToHeadBetting } from "./head-to-head-betting";
import { guide as coinFlipForMoney } from "./coin-flip-for-money";
import { guide as onlineCoinFlipGame } from "./online-coin-flip-game";
import { guide as skillBasedGambling } from "./skill-based-gambling";
import { guide as betWithFriendsOnline } from "./bet-with-friends-online";
import { guide as rockPaperScissorsForMoney } from "./rock-paper-scissors-for-money";
import { guide as duelArenaGambling } from "./duel-arena-gambling";
import { guide as osrsGambling } from "./osrs-gambling";
import { guide as stakeAlternatives } from "./stake-alternatives";
import { guide as roobetAlternatives } from "./roobet-alternatives";
import { guide as cryptoVsTraditional } from "./crypto-casino-vs-traditional-casino";
import { guide as cryptoCasinoReddit } from "./crypto-casino-reddit-advice";
import { guide as cryptoCasinoUsa } from "./crypto-casino-usa";
import { guide as cryptoCasinoUk } from "./crypto-casino-uk";
import { guide as cryptoCasinoCanada } from "./crypto-casino-canada";
import { guide as cryptoCasinoAustralia } from "./crypto-casino-australia";
import { guide as cryptoBettingApp } from "./crypto-betting-app";
import { guide as gamblingLossDeduction } from "./gambling-loss-deduction";
import { guide as reportGamblingWinnings } from "./report-gambling-winnings";
import { guide as gamblingTaxCanada } from "./gambling-winnings-tax-canada";
import { guide as gamblingTaxAustralia } from "./gambling-tax-australia";
import { guide as isCryptoGamblingLegal } from "./is-crypto-gambling-legal";
import { guide as cs2CaseBattle } from "./cs2-case-battle";
import { guide as sellSkinsForCrypto } from "./sell-skins-for-crypto";
import { guide as skinCashoutGuide } from "./skin-cashout-guide";
import { guide as cs2TradingSites } from "./cs2-trading-sites";
import { guide as fortniteGambling } from "./fortnite-gambling";
import { guide as robloxGambling } from "./roblox-gambling";
import { guide as lootBoxesAndGambling } from "./loot-boxes-and-gambling";
import { guide as steamWalletToCash } from "./steam-wallet-to-cash";
import { guide as bridgeToBase } from "./bridge-to-base";
import { guide as baseNetworkFees } from "./base-network-fees";
import { guide as coinbaseWalletToBase } from "./coinbase-wallet-to-base";
import { guide as stuckCryptoTransaction } from "./stuck-crypto-transaction";
import { guide as revokeTokenApprovals } from "./revoke-token-approvals";
import { guide as walletSecurityChecklist } from "./wallet-security-checklist";
import { guide as bestCryptoWallet } from "./best-crypto-wallet-for-gambling";
import { guide as cryptoCasinoPaymentMethods } from "./crypto-casino-payment-methods";
import { guide as nonceAndCursor } from "./nonce-and-cursor-provably-fair";
import { guide as seedRotation } from "./seed-rotation-provably-fair";
import { guide as chainlinkVrf } from "./chainlink-vrf-gambling";
import { guide as smartContractCasino } from "./smart-contract-casino";
import { guide as decentralizedCasino } from "./decentralized-casino-explained";
import { guide as verifyACasinoBet } from "./verify-a-casino-bet";
import { guide as sha256Explained } from "./sha256-explained";
import { guide as casinoFairnessAudits } from "./casino-fairness-audits";
import { guide as responsibleGamblingTools } from "./responsible-gambling-tools";
import { guide as gamblingBlockerApps } from "./gambling-blocker-apps";
import { guide as gamblingCoolingOff } from "./gambling-cooling-off-period";
import { guide as underageGamblingRisks } from "./underage-gambling-risks";
import { guide as cryptoJackpot } from "./crypto-jackpot";
import { guide as usdcCasino } from "./usdc-casino";
import { guide as gamblingBudget } from "./gambling-budget";
import { guide as csgoCoinflip } from "./csgo-coinflip";
import { guide as cs2Roulette } from "./cs2-roulette";
import { guide as hmacSha256 } from "./hmac-sha256-provably-fair";
import { guide as pfCalculator } from "./provably-fair-calculator";
import { guide as csgoJackpot } from "./csgo-jackpot";
import { guide as metamaskCasino } from "./metamask-casino";
import { guide as isMetamaskSafe } from "./is-metamask-safe";
import { guide as buyUsdc } from "./how-to-buy-usdc";
import { guide as addBase } from "./add-base-network-metamask";
import { guide as seeds } from "./server-seed-client-seed";
import { guide as pfRoulette } from "./provably-fair-roulette";
import { guide as coinOdds } from "./coin-flip-odds";
import { guide as withdrawals } from "./crypto-casino-withdrawals";
import { guide as csgoHistory } from "./csgo-gambling-history";
import { guide as commitReveal } from "./commit-reveal-scheme";
import { guide as web3Casino } from "./web3-casino";
import { guide as usdcVsUsdt } from "./usdc-vs-usdt-gambling";
import { guide as houseEdge } from "./house-edge";
import { guide as rigged } from "./are-online-casinos-rigged";
import { guide as terminology } from "./casino-terminology";
import { guide as rouletteColors } from "./roulette-colors";
import { guide as cryptoRoulette } from "./crypto-roulette";
import { guide as rngVsPf } from "./rng-vs-provably-fair";
import { guide as skinGambling } from "./skin-gambling-vs-crypto";
import { guide as martingale } from "./martingale-strategy";
import { guide as gamblersFallacy } from "./gamblers-fallacy";
import { guide as caseOpening } from "./csgo-case-opening";
import { guide as stopGambling } from "./how-to-stop-gambling";
import { guide as crash } from "./crash-gambling";
import { guide as crashGameStrategy } from "./crash-game-strategy";
import { guide as plinkoStrategy } from "./plinko-strategy";
import { guide as minesGameStrategy } from "./mines-game-strategy";
import { guide as hiLoStrategy } from "./hi-lo-strategy";
import { guide as towerGameStrategy } from "./tower-game-strategy";
import { guide as bestCasinoGameOdds } from "./best-casino-game-odds";
import { guide as howToCalculateHouseEdge } from "./how-to-calculate-house-edge";
import { guide as doubleOrNothingStrategy } from "./double-or-nothing-strategy";
import { guide as crashVsPlinko } from "./crash-vs-plinko";
import { guide as winRoulette } from "./how-to-win-at-roulette";
import { guide as seedPhrase } from "./seed-phrase";
import { guide as baseNetwork } from "./base-network";
import { guide as selfExclusion } from "./gambling-self-exclusion";
import { guide as bestCrypto } from "./best-crypto-gambling-sites";
import { guide as bestCsgo } from "./best-csgo-gambling-sites";
import { guide as coinflipSites } from "./csgo-coinflip-sites";
import { guide as caseBattles } from "./csgo-case-battle-sites";
import { guide as pfGames } from "./provably-fair-games";
import { guide as bitcoinCasino } from "./bitcoin-casino";
import { guide as ethereumGambling } from "./ethereum-gambling";
import { guide as stablecoinPayments } from "./stablecoin-payments-gambling";
import { guide as baseVsEthereum } from "./base-vs-ethereum";
import { guide as gasFees } from "./gas-fees-explained";
import { guide as cryptoBridge } from "./crypto-bridge";
import { guide as phantomWallet } from "./phantom-wallet-gambling";
import { guide as coinbaseWallet } from "./coinbase-wallet-casino";
import { guide as walletConnect } from "./walletconnect-casino";
import { guide as trustWallet } from "./trust-wallet-casino";
import { guide as coinbaseToMetamask } from "./coinbase-to-metamask-transfer";
import { guide as buyCryptoCard } from "./buy-crypto-with-card";
import { guide as howToSwap } from "./how-to-swap-tokens";
import { guide as instantWithdrawal } from "./instant-withdrawal-casino";
import { guide as noKyc } from "./no-kyc-casino";
import { guide as anonymousCasino } from "./anonymous-casino";
import { guide as plinko } from "./plinko-gambling";
import { guide as cryptoSlots } from "./crypto-slots";
import { guide as cryptoDice } from "./crypto-dice-game";
import { guide as mines } from "./mines-game-casino";
import { guide as limbo } from "./limbo-game-strategy";
import { guide as rouletteOdds } from "./roulette-odds-chart";
import { guide as diceRoll } from "./dice-roll-probability";
import { guide as slotOdds } from "./slot-machine-odds";
import { guide as progressiveJackpot } from "./progressive-jackpot-odds";
import { guide as rtpExplained } from "./rtp-explained";
import { guide as rngHow } from "./how-random-number-generators-work";
import { guide as kelly } from "./kelly-criterion";
import { guide as oddsConverter } from "./odds-converter";
import { guide as impliedProb } from "./implied-probability";
import { guide as expectedValue } from "./expected-value-gambling";
import { guide as variance } from "./variance-in-gambling";
import { guide as paroli } from "./paroli-system";
import { guide as dalembert } from "./dalembert-strategy";
import { guide as fibonacci } from "./fibonacci-betting-system";
import { guide as whatIsStablecoin } from "./what-is-a-stablecoin";
import { guide as whatIsUsdc } from "./what-is-usdc";
import { guide as cryptoPoker } from "./crypto-poker";
import { guide as coldVsHot } from "./cold-wallet-vs-hot-wallet";
import { guide as selfCustody } from "./self-custody-wallet";
import { guide as curacaoLicense } from "./curacao-gambling-license";
import { guide as proofOfReserves } from "./proof-of-reserves";
import { guide as cs2KnifePrices } from "./cs2-knife-prices";
import { guide as tf2 } from "./tf2-gambling";
import { guide as nftGambling } from "./nft-gambling";
import { guide as steamFees } from "./steam-market-fees";
import { guide as telegramBot } from "./telegram-casino-bot";
import { guide as cryptoLicense } from "./crypto-casino-license";
import { guide as cs2Inventory } from "./cs2-inventory-value";
import { guide as cs2CaseOdds } from "./cs2-case-odds";
import { guide as martingaleCalc } from "./martingale-calculator";
import { guide as cs2Float } from "./cs2-float-checker";
import { guide as steamHold } from "./steam-trade-hold";
import { guide as steamBan } from "./steam-trade-ban";
import { guide as rustSkinPrices } from "./rust-skin-prices";
import { guide as cs2Agents } from "./cs2-agents";
import { guide as mostExpensive } from "./most-expensive-cs2-skins";
import { guide as cs2Charms } from "./cs2-charms";
import { guide as ledgerVsTrezor } from "./ledger-vs-trezor";
import { guide as stickerCrafts } from "./cs2-sticker-crafts";
import { guide as armoryPass } from "./cs2-armory-pass";
import { guide as blueGem } from "./case-hardened-blue-gem";
import { guide as usdcApy } from "./usdc-apy";
import { guide as cs2Operation } from "./cs2-operation";
import { guide as dopplerPhases } from "./cs2-doppler-phases";
import { guide as plinkoOdds } from "./plinko-odds";
import { guide as rtpCalculator } from "./rtp-calculator";
import { guide as bankrollCalculator } from "./bankroll-calculator";
import { guide as gamblingOddsCalculator } from "./gambling-odds-calculator";
import { guide as crashCashoutCalculator } from "./crash-cashout-calculator";
import { guide as wageringRequirementCalculator } from "./wagering-requirement-calculator";
import { guide as stablecoinCasino } from "./stablecoin-casino";
import { guide as kickStreamers } from "./kick-gambling-streamers";
import { guide as twitchSlotsBan } from "./twitch-slots-ban";
import { guide as rustGambling } from "./rust-gambling";
import { guide as cs2SkinPrices } from "./cs2-skin-prices";
import { guide as playToEarn } from "./play-to-earn-games";
import { guide as gamefi } from "./gamefi";
import { guide as discordBot } from "./discord-gambling-bot";
import { guide as cryptoTaxes } from "./crypto-gambling-taxes";
import { guide as fakeCasino } from "./fake-casino-sites";
import { guide as cs2TradeUp } from "./cs2-trade-up-calculator";
import { guide as csgoTradeUp } from "./csgo-trade-up-contract";
import { guide as onlineCasinoGames } from "./online-casino-games";
import { guide as diceDuel } from "./dice-duel-game";
import { guide as doubleOrNothing } from "./double-or-nothing-game";
import { guide as whereToBuySkins } from "./where-to-buy-cs2-skins";
import { guide as howToSellSkins } from "./how-to-sell-cs2-skins";
import { guide as freeCs2Skins } from "./free-cs2-skins";
import { guide as csfloatVsSkinport } from "./csfloat-vs-skinport";
import { guide as souvenirSkins } from "./cs2-souvenir-skins";
import { guide as cheapestCovert } from "./cheapest-covert-skins-cs2";
import { guide as weeklyDrops } from "./cs2-weekly-drops";
import { guide as skinInvesting } from "./cs2-skin-investing";
import { guide as skinChanger } from "./skin-changer-ban-risk";
import { guide as depositFees } from "./crypto-casino-deposit-fees";
import { guide as lightningGambling } from "./lightning-network-gambling";
import { guide as bonusCodes } from "./crypto-casino-bonus-codes";
import { guide as howCasinosMakeMoney } from "./how-crypto-casinos-make-money";
import { guide as freeSlots } from "./free-slots";
import { guide as slotsRealMoney } from "./online-slots-real-money";
import { guide as howToPlaySlots } from "./how-to-play-slots";
import { guide as howToWinSlots } from "./how-to-win-at-slots";
import { guide as howSlotsWork } from "./how-do-slot-machines-work";
import { guide as slotVolatility } from "./slot-volatility";
import { guide as slotPaylines } from "./slot-paylines-explained";
import { guide as bonusBuySlots } from "./bonus-buy-slots";
import { guide as howToPlayPoker } from "./how-to-play-poker";
import { guide as texasHoldemRules } from "./texas-holdem-rules";
import { guide as pokerHands } from "./poker-hand-rankings";
import { guide as howToWinPoker } from "./how-to-win-at-poker";
import { guide as pokerBeginners } from "./poker-for-beginners";
import { guide as pokerTips } from "./poker-tips";
import { guide as holdemStrategy } from "./texas-holdem-strategy";
import { guide as pokerPotOdds } from "./poker-pot-odds";
import { guide as gtoPoker } from "./gto-poker-strategy";
import { guide as pokerBankroll } from "./poker-bankroll-management";
import { guide as gamblingAddiction } from "./gambling-addiction";
import { guide as gamblingHotline } from "./gambling-hotline";
import { guide as addictionSigns } from "./gambling-addiction-signs";
import { guide as whatIsAddiction } from "./what-is-gambling-addiction";
import { guide as addictionTreatment } from "./gambling-addiction-treatment";
import { guide as whyAddictive } from "./why-is-gambling-addictive";
import { guide as helpSomeone } from "./help-someone-gambling-addiction";
import { guide as casinoRealMoney } from "./online-casino-real-money";
import { guide as freeCasinoGames } from "./free-casino-games";
import { guide as bonusesExplained } from "./casino-bonuses-explained";
import { guide as cashbackBonus } from "./cashback-casino-bonus";
import { guide as vipPrograms } from "./vip-casino-programs";
import { guide as rakeback } from "./rakeback-explained";
import { guide as casinoTournaments } from "./casino-tournaments";
import { guide as gamblingAge } from "./gambling-age-us";
import { guide as onlineGambling } from "./online-gambling";
import { guide as cryptoBettingSites } from "./crypto-betting-sites";
import { guide as freeSpins } from "./free-spins-no-deposit";
import { guide as seoAviatorGameGuide } from "./aviator-game-guide";
import { guide as seoAreOnlineCasinosSafe } from "./are-online-casinos-safe";
import { guide as seoBestPayoutOnlineCasinos } from "./best-payout-online-casinos";
import { guide as seoCryptoCasinoGames } from "./crypto-casino-games";
import { guide as seoCryptoCasinoMinimumDeposit } from "./crypto-casino-minimum-deposit";
import { guide as seoHowDoOnlineCasinosMakeMoney } from "./how-do-online-casinos-make-money";
import { guide as seoNewCryptoCasinos } from "./new-crypto-casinos";
import { guide as seoVpnCasino } from "./vpn-casino";
import { guide as seoIsOnlineCasinoLegal } from "./is-online-casino-legal";
import { guide as seoOnlineCasinoLegalFlorida } from "./online-casino-legal-florida";
import { guide as seoOnlineCasinoLegalMaryland } from "./online-casino-legal-maryland";
import { guide as seoOnlineCasinoLegalOhio } from "./online-casino-legal-ohio";
import { guide as seoConnectLedgerToMetamask } from "./connect-ledger-to-metamask";
import { guide as seoDoesMetamaskReportToIrs } from "./does-metamask-report-to-irs";
import { guide as seoDoesMetamaskSupportBitcoin } from "./does-metamask-support-bitcoin";
import { guide as seoDoesMetamaskSupportSolana } from "./does-metamask-support-solana";
import { guide as seoDoesMetamaskSupportXrp } from "./does-metamask-support-xrp";
import { guide as seoExportMetamaskPrivateKey } from "./export-metamask-private-key";
import { guide as seoHowToAddLitecoinToMetamask } from "./how-to-add-litecoin-to-metamask";
import { guide as seoHowToDeleteMetamaskAccount } from "./how-to-delete-metamask-account";
import { guide as seoHowToInstallMetamask } from "./how-to-install-metamask";
import { guide as seoHowToUseMetamask } from "./how-to-use-metamask";
import { guide as seoHowToWithdrawFromMetamask } from "./how-to-withdraw-from-metamask";
import { guide as seoMetamaskLoginHelp } from "./metamask-login-help";
import { guide as seoMetamaskScams } from "./metamask-scams";
import { guide as seoMetamaskSwapFees } from "./metamask-swap-fees";
import { guide as seoWhatIsMetamask } from "./what-is-metamask";
import { guide as seoBlockchainConfirmations } from "./blockchain-confirmations";
import { guide as seoSentCryptoToWrongNetwork } from "./sent-crypto-to-wrong-network";
import { guide as seoAmlGambling } from "./aml-gambling";
import { guide as seoAnjouanGamingLicense } from "./anjouan-gaming-license";
import { guide as seoCasinoWithdrawalPending } from "./casino-withdrawal-pending";
import { guide as seoEcograCertification } from "./ecogra-certification";
import { guide as seoKahnawakeGamingLicense } from "./kahnawake-gaming-license";
import { guide as seoSmartContractAudit } from "./smart-contract-audit";
import { guide as seoErc20VsTrc20 } from "./erc20-vs-trc20";
import { guide as seoHowToCreateACryptoWallet } from "./how-to-create-a-crypto-wallet";
import { guide as seoHowToSendCrypto } from "./how-to-send-crypto";
import { guide as seoWhatIsACryptoWalletAddress } from "./what-is-a-crypto-wallet-address";
import { guide as seoWhatIsAHardwareWallet } from "./what-is-a-hardware-wallet";

import { guide as gapCryptoCasinoNewZealand } from "./crypto-casino-new-zealand";
import { guide as gapCryptoCasinoIreland } from "./crypto-casino-ireland";
import { guide as gapCryptoCasinoNetherlands } from "./crypto-casino-netherlands";
import { guide as gapCryptoCasinoSouthAfrica } from "./crypto-casino-south-africa";
import { guide as gapCryptoCasinoIndia } from "./crypto-casino-india";
import { guide as gapStakeOriginalsGames } from "./stake-originals-games";
import { guide as gapMinecraftGambling } from "./minecraft-gambling";
import { guide as gapMysteryBoxSite } from "./mystery-box-site";
import { guide as gapValveGamblingLawsuit } from "./valve-gambling-lawsuit";
import { guide as gapDepositMatchBonus } from "./deposit-match-bonus";
import { guide as gapCasinoReferralBonus } from "./casino-referral-bonus";
import { guide as gapReloadBonusCasino } from "./reload-bonus-casino";
import { guide as gapCryptoCasinoAffiliateProgram } from "./crypto-casino-affiliate-program";
import { guide as gapMaltaGamingAuthorityLicense } from "./malta-gaming-authority-license";
import { guide as gapGamblingTaxUk } from "./gambling-tax-uk";
import { guide as gapGaslessTransactions } from "./gasless-transactions";
import { guide as gapAccountAbstractionWallet } from "./account-abstraction-wallet";
import { guide as gapTonWallet } from "./ton-wallet";
import { guide as gapPennySlotsOnline } from "./penny-slots-online";
import { guide as gapHighLimitSlots } from "./high-limit-slots";
import { guide as gapHeadsUpPokerStrategy } from "./heads-up-poker-strategy";

import { guide as seoVavadaReview } from "./vavada-review";

import { guide as seoPokerSolver } from "./poker-solver";

import { guide as seoDanielNegreanu } from "./daniel-negreanu";
import { guide as seoWsopMainEvent } from "./wsop-main-event";
import { guide as seoHustlerCasinoLive } from "./hustler-casino-live";

import { guide as seoBetfuryReview } from "./betfury-review";

import { guide as seoStakePoker } from "./stake-poker";

import { guide as seoHotHandFallacy } from "./hot-hand-fallacy";
import { guide as seoRouletteCalculator } from "./roulette-calculator";

import { guide as seoCsgoTradeBot } from "./csgo-trade-bot";

import { guide as ngLawOfLargeNumbersGambling } from "./law-of-large-numbers-gambling";
import { guide as ngMontyHallProblem } from "./monty-hall-problem";
import { guide as ngRegressionToTheMeanGambling } from "./regression-to-the-mean-gambling";
import { guide as ngStPetersburgParadox } from "./st-petersburg-paradox";
import { guide as ngRiskOfRuin } from "./risk-of-ruin";
import { guide as ngLabouchereSystem } from "./labouchere-system";
import { guide as ngFlatBetting } from "./flat-betting";
import { guide as ngSunkCostFallacyGambling } from "./sunk-cost-fallacy-gambling";
import { guide as ngLossAversionGambling } from "./loss-aversion-gambling";
import { guide as ngIllusionOfControl } from "./illusion-of-control";
import { guide as ngSkinnerBoxSlotMachines } from "./skinner-box-slot-machines";
import { guide as ngGamblingStatistics } from "./gambling-statistics";
import { guide as ngPokerMath } from "./poker-math";
import { guide as ngPokerSlang } from "./poker-slang";
import { guide as ngFrenchRoulette } from "./french-roulette";
import { guide as ngWhatIsTether } from "./what-is-tether";
import { guide as ngHowToBuyUsdt } from "./how-to-buy-usdt";
import { guide as ngHowToBuySolana } from "./how-to-buy-solana";
import { guide as ngCashAppBitcoin } from "./cash-app-bitcoin";
import { guide as ngBuyCryptoWithPaypal } from "./buy-crypto-with-paypal";
import { guide as ngBitcoinFees } from "./bitcoin-fees";
import { guide as ngExodusWallet } from "./exodus-wallet";
import { guide as ngMultisigWallet } from "./multisig-wallet";
import { guide as ngCryptoDebitCard } from "./crypto-debit-card";
import { guide as ngBitcoinFaucet } from "./bitcoin-faucet";
import { guide as ngZeroKnowledgeProofGambling } from "./zero-knowledge-proof-gambling";
import { guide as ngMinesPredictor } from "./mines-predictor";
import { guide as ngLooseSlots } from "./loose-slots";
import { guide as ngHoldPercentageCasino } from "./hold-percentage-casino";
import { guide as ngSlotMachineMyths } from "./slot-machine-myths";
import { guide as ngRiggedPokerSites } from "./rigged-poker-sites";
import { guide as ngCollusionInPoker } from "./collusion-in-poker";
import { guide as ngChipDumping } from "./chip-dumping";
import { guide as ngBestCryptoForGambling } from "./best-crypto-for-gambling";
import { guide as ngRainbowWalletReview } from "./rainbow-wallet-review";
import { guide as ngMetamaskVsTrustWallet } from "./metamask-vs-trust-wallet";
import { guide as ngKellyCriterionCalculator } from "./kelly-criterion-calculator";
import { guide as ngTf2Trading } from "./tf2-trading";
import { guide as ngClusterPaysSlots } from "./cluster-pays-slots";
import { guide as ngScatterSymbols } from "./scatter-symbols";
import { guide as ngBestSlotMachinesToPlay } from "./best-slot-machines-to-play";
import { guide as ngCasinoGameProviders } from "./casino-game-providers";
import { guide as ngDegenGambling } from "./degen-gambling";
import { guide as ngCasinoAccountVerification } from "./casino-account-verification";
import { guide as ngArbitrageBetting } from "./arbitrage-betting";
import { guide as ngBetTracker } from "./bet-tracker";
import { guide as ngGamblingTaxCalculator } from "./gambling-tax-calculator";
import { guide as ngHedgeBetting } from "./hedge-betting";
import { guide as ngHowToPlayRoulette } from "./how-to-play-roulette";
import { guide as ngIsGamblingLegalInCalifornia } from "./is-gambling-legal-in-california";
import { guide as ngIsGamblingLegalInGeorgia } from "./is-gambling-legal-in-georgia";
import { guide as ngIsGamblingLegalInTennessee } from "./is-gambling-legal-in-tennessee";
import { guide as ngIsGamblingLegalInTexas } from "./is-gambling-legal-in-texas";
import { guide as ngLotteryCalculator } from "./lottery-calculator";
import { guide as ngOmahaPokerRules } from "./omaha-poker-rules";
import { guide as ngOnlineCasinoLegalNewYork } from "./online-casino-legal-new-york";
import { guide as ngOnlineGamblingLegalNorthCarolina } from "./online-gambling-legal-north-carolina";
import { guide as ngPokerPositions } from "./poker-positions";
import { guide as ngRouletteSimulator } from "./roulette-simulator";
import { guide as ngRouletteTableLayout } from "./roulette-table-layout";
import { guide as ngBluffingInPoker } from "./bluffing-in-poker";
import { guide as ngGamblingDebt } from "./gambling-debt";
import { guide as ngPokerTells } from "./poker-tells";
import { guide as ngSevenCardStud } from "./seven-card-stud";
import { guide as ngSlotBattles } from "./slot-battles";
import { guide as ngCodWagers } from "./cod-wagers";
import { guide as ngPlayChessForMoney } from "./play-chess-for-money";
import { guide as ngEightBallPoolForMoney } from "./8-ball-pool-for-money";
import { guide as pool8BallPoolHub } from "./8-ball-pool-hub";
import { guide as poolPoolBetting } from "./pool-betting";
import { guide as poolCrypto8BallPool } from "./crypto-8-ball-pool";
import { guide as poolPoolGamesForMoney } from "./pool-games-for-money";

import { guide as poolIs8BallPoolRigged } from "./is-8-ball-pool-rigged";
import { guide as poolPoolHustling } from "./pool-hustling";
import { guide as poolSkillGamesForMoneyPool } from "./skill-games-for-money-pool";
import { guide as pool8BallPoolFreeCoins } from "./8-ball-pool-free-coins";
import { guide as pool8BallPoolUnblocked } from "./8-ball-pool-unblocked";
import { guide as pool8BallPoolRules } from "./8-ball-pool-rules";
import { guide as poolPoolScratchRules } from "./pool-scratch-rules";
import { guide as pool9BallRules } from "./9-ball-rules";
import { guide as pool10BallPool } from "./10-ball-pool";
import { guide as poolStraightPool } from "./straight-pool";
import { guide as poolCutthroatPool } from "./cutthroat-pool";
import { guide as poolOnePocketPool } from "./one-pocket-pool";
import { guide as poolBankPool } from "./bank-pool";
import { guide as poolKillerPool } from "./killer-pool";
import { guide as poolPoolVsSnooker } from "./pool-vs-snooker";
import { guide as poolHowToWin8BallPool } from "./how-to-win-8-ball-pool";
import { guide as pool8BallPoolBreak } from "./8-ball-pool-break";
import { guide as pool8BallPoolAim } from "./8-ball-pool-aim";
import { guide as poolPoolShots } from "./pool-shots";
import { guide as poolPoolTerminology } from "./pool-terminology";
import { guide as poolFargoRate } from "./fargo-rate";
import { guide as poolBestPoolCue } from "./best-pool-cue";
import { guide as poolPoolTableSize } from "./pool-table-size";
import { guide as poolPoolTournaments } from "./pool-tournaments";
import { guide as poolUsOpenPool } from "./us-open-pool";
import { guide as poolMosconiCup } from "./mosconi-cup";
import { guide as poolApaPoolLeague } from "./apa-pool-league";
import { guide as pool8BallPool1v1 } from "./8-ball-pool-1v1";
import { guide as pool8BallPoolCasino } from "./8-ball-pool-casino";
import { guide as poolBestPoolGames } from "./best-pool-games";

import { guide as pool8BallPoolDiscord } from "./8-ball-pool-discord";
import { guide as pool8BallPoolRank } from "./8-ball-pool-rank";
import { guide as ngEscrowBetting } from "./escrow-betting";
import { guide as ngP2pBettingApp } from "./p2p-betting-app";
import { guide as ngGamesThatPayRealMoney } from "./games-that-pay-real-money";
import { guide as ngSkillzReview } from "./skillz-review";
import { guide as ngWagerApp } from "./wager-app";

import { guide as ngPlayersLoungeReview } from "./players-lounge-review";
import { guide as ngCheckmateGamingReview } from "./checkmate-gaming-review";
import { guide as ngGamersaloonReview } from "./gamersaloon-review";
import { guide as ngChallengermodeReview } from "./challengermode-review";
import { guide as ngBingoCashReview } from "./bingo-cash-review";
import { guide as ngSolitaireClashReview } from "./solitaire-clash-review";
import { guide as ngPapayaGamesReview } from "./papaya-games-review";
import { guide as ngAviaGamesReview } from "./avia-games-review";
import { guide as ngSolitaireForMoney } from "./solitaire-for-money";
import { guide as ngSpadesForMoney } from "./spades-for-money";
import { guide as ngBackgammonForMoney } from "./backgammon-for-money";
import { guide as ngGinRummyForMoney } from "./gin-rummy-for-money";
import { guide as ngTriviaForMoney } from "./trivia-for-money";
import { guide as ngAcrPokerReview } from "./acr-poker-review";
import { guide as ngRealMoneyPokerApps } from "./real-money-poker-apps";
import { guide as ngPokerStaking } from "./poker-staking";
import { guide as ngSitAndGoPoker } from "./sit-and-go-poker";
import { guide as ngSpinAndGo } from "./spin-and-go";
import { guide as ngCashGamePoker } from "./cash-game-poker";

import { guide as lostCs2CasePrices } from "./cs2-case-prices";
import { guide as lostCs2CaseSimulator } from "./cs2-case-simulator";

import { guide as lostMegawaysSlots } from "./megaways-slots";
import { guide as lostOnlineCasinoDelaware } from "./online-casino-delaware";
import { guide as lostOnlineGamblingLegalSouthCarolina } from "./online-gambling-legal-south-carolina";
import { guide as lostPaOnlineCasino } from "./pa-online-casino";

import { guide as lostOnlineGamblingLegalKentucky } from "./online-gambling-legal-kentucky";

import { guide as lostSwagbucksGames } from "./swagbucks-games";

import { guide as lostTf2Keys } from "./tf2-keys";

export type { Guide } from "./types";

/** Published guides. Add each new guide here once it passes scripts/check-guides.ts. */
import { guide as w227TripleDraw } from "./2-7-triple-draw";

import { guide as w2BigOPoker } from "./big-o-poker";

import { guide as w2DiamondsCasinoGame } from "./diamonds-casino-game";

import { guide as w2GamblersAnonymous } from "./gamblers-anonymous";
import { guide as w2GamblingLegalHawaii } from "./gambling-legal-hawaii";

import { guide as w2HoldAndWinSlots } from "./hold-and-win-slots";
import { guide as w2HowToHostAPokerNight } from "./how-to-host-a-poker-night";
import { guide as w2InboxdollarsGames } from "./inboxdollars-games";

import { guide as w2OnlineGamblingLegalColorado } from "./online-gambling-legal-colorado";
import { guide as w2OnlineGamblingLegalIllinois } from "./online-gambling-legal-illinois";
import { guide as w2OnlineGamblingLegalMissouri } from "./online-gambling-legal-missouri";
import { guide as w2OnlineGamblingLegalNevada } from "./online-gambling-legal-nevada";
import { guide as w2OnlineGamblingLegalVirginia } from "./online-gambling-legal-virginia";
import { guide as w2OnlineGamblingLegalWisconsin } from "./online-gambling-legal-wisconsin";
import { guide as w2OpenFaceChinesePoker } from "./open-face-chinese-poker";
import { guide as w2PokerChipSet } from "./poker-chip-set";
import { guide as w2PokerEquityCalculator } from "./poker-equity-calculator";

import { guide as w2RazzPoker } from "./razz-poker";
import { guide as w2ShortDeckPoker } from "./short-deck-poker";

import { guide as w2SlowPlayPoker } from "./slow-play-poker";

import { guide as w2StraddlePoker } from "./straddle-poker";

import { guide as w3JamesBondRouletteStrategy } from "./james-bond-roulette-strategy";
import { guide as w3Natural8Review } from "./natural8-review";
import { guide as w3BadugiPoker } from "./badugi-poker";
import { guide as w3FiveCardDraw } from "./five-card-draw";
import { guide as w3PineapplePoker } from "./pineapple-poker";
import { guide as w3HorsePoker } from "./horse-poker";
import { guide as w3CBetPoker } from "./c-bet-poker";
import { guide as w3CheckRaisePoker } from "./check-raise-poker";
import { guide as w3DonkBetPoker } from "./donk-bet-poker";
import { guide as w3ThreeBetPoker } from "./three-bet-poker";
import { guide as w3IcmPoker } from "./icm-poker";
import { guide as w3FreerollPoker } from "./freeroll-poker";
import { guide as w3PokerHud } from "./poker-hud";
import { guide as w3RabbitHuntingPoker } from "./rabbit-hunting-poker";
import { guide as w3BadBeatJackpot } from "./bad-beat-jackpot";
import { guide as w3BitcasinoIoReview } from "./bitcasino-io-review";

import { guide as w3OnlineGamblingLegalUtah } from "./online-gambling-legal-utah";
import { guide as w3W2gForm } from "./w2g-form";

import { FPS_GUIDES } from "./fps-guides";
import { FPS_WAVE2_GUIDES } from "./fps-wave2";
import { BATTLE_ROYALE_GUIDES } from "./battle-royale-guides";
export const GUIDES: Guide[] = [
  ...BATTLE_ROYALE_GUIDES,
  ...FPS_GUIDES,
  ...FPS_WAVE2_GUIDES,
  whatIsACryptoCasino,
  provablyFairCasino,
  pvpGambling,
  pvpCasinoGames,
  peerToPeerGambling,
  headToHeadBetting,
  coinFlipForMoney,
  onlineCoinFlipGame,
  skillBasedGambling,
  betWithFriendsOnline,
  rockPaperScissorsForMoney,
  duelArenaGambling,
  osrsGambling,
  stakeAlternatives,
  roobetAlternatives,
  cryptoVsTraditional,
  cryptoCasinoReddit,
  cryptoCasinoUsa,
  cryptoCasinoUk,
  cryptoCasinoCanada,
  cryptoCasinoAustralia,
  cryptoBettingApp,
  gamblingLossDeduction,
  reportGamblingWinnings,
  gamblingTaxCanada,
  gamblingTaxAustralia,
  isCryptoGamblingLegal,
  cs2CaseBattle,
  sellSkinsForCrypto,
  skinCashoutGuide,
  cs2TradingSites,
  fortniteGambling,
  robloxGambling,
  lootBoxesAndGambling,
  steamWalletToCash,
  bridgeToBase,
  baseNetworkFees,
  coinbaseWalletToBase,
  stuckCryptoTransaction,
  revokeTokenApprovals,
  walletSecurityChecklist,
  bestCryptoWallet,
  cryptoCasinoPaymentMethods,
  nonceAndCursor,
  seedRotation,
  chainlinkVrf,
  smartContractCasino,
  decentralizedCasino,
  verifyACasinoBet,
  sha256Explained,
  casinoFairnessAudits,
  responsibleGamblingTools,
  gamblingBlockerApps,
  gamblingCoolingOff,
  underageGamblingRisks,
  cryptoJackpot,
  usdcCasino,
  gamblingBudget,
  csgoCoinflip,
  cs2Roulette,
  hmacSha256,
  pfCalculator,
  csgoJackpot,
  metamaskCasino,
  isMetamaskSafe,
  buyUsdc,
  addBase,
  seeds,
  pfRoulette,
  coinOdds,
  withdrawals,
  csgoHistory,
  commitReveal,
  web3Casino,
  usdcVsUsdt,
  houseEdge,
  rigged,
  terminology,
  rouletteColors,
  cryptoRoulette,
  rngVsPf,
  skinGambling,
  martingale,
  gamblersFallacy,
  caseOpening,
  stopGambling,
  crash,
  crashGameStrategy,
  plinkoStrategy,
  minesGameStrategy,
  hiLoStrategy,
  towerGameStrategy,
  bestCasinoGameOdds,
  howToCalculateHouseEdge,
  doubleOrNothingStrategy,
  crashVsPlinko,
  winRoulette,
  seedPhrase,
  baseNetwork,
  selfExclusion,
  bestCrypto,
  bestCsgo,
  coinflipSites,
  caseBattles,
  pfGames,
  bitcoinCasino,
  ethereumGambling,
  stablecoinPayments,
  baseVsEthereum,
  gasFees,
  cryptoBridge,
  phantomWallet,
  coinbaseWallet,
  walletConnect,
  trustWallet,
  coinbaseToMetamask,
  buyCryptoCard,
  howToSwap,
  instantWithdrawal,
  noKyc,
  anonymousCasino,
  plinko,
  cryptoSlots,
  cryptoDice,
  mines,
  limbo,
  rouletteOdds,
  diceRoll,
  slotOdds,
  progressiveJackpot,
  rtpExplained,
  rngHow,
  kelly,
  oddsConverter,
  impliedProb,
  expectedValue,
  variance,
  paroli,
  dalembert,
  fibonacci,
  whatIsStablecoin,
  whatIsUsdc,
  cryptoPoker,
  coldVsHot,
  selfCustody,
  curacaoLicense,
  proofOfReserves,
  cs2KnifePrices,
  tf2,
  nftGambling,
  steamFees,
  telegramBot,
  cryptoLicense,
  cs2Inventory,
  cs2CaseOdds,
  martingaleCalc,
  cs2Float,
  steamHold,
  steamBan,
  rustSkinPrices,
  cs2Agents,
  mostExpensive,
  cs2Charms,
  ledgerVsTrezor,
  stickerCrafts,
  armoryPass,
  blueGem,
  usdcApy,
  cs2Operation,
  dopplerPhases,
  plinkoOdds,
  rtpCalculator,
  bankrollCalculator,
  gamblingOddsCalculator,
  crashCashoutCalculator,
  wageringRequirementCalculator,
  stablecoinCasino,
  kickStreamers,
  twitchSlotsBan,
  rustGambling,
  cs2SkinPrices,
  playToEarn,
  gamefi,
  discordBot,
  cryptoTaxes,
  fakeCasino,
  cs2TradeUp,
  csgoTradeUp,
  onlineCasinoGames,
  diceDuel,
  doubleOrNothing,
  whereToBuySkins,
  howToSellSkins,
  freeCs2Skins,
  csfloatVsSkinport,
  souvenirSkins,
  cheapestCovert,
  weeklyDrops,
  skinInvesting,
  skinChanger,
  depositFees,
  lightningGambling,
  bonusCodes,
  howCasinosMakeMoney,
  freeSlots,
  slotsRealMoney,
  howToPlaySlots,
  howToWinSlots,
  howSlotsWork,
  slotVolatility,
  slotPaylines,
  bonusBuySlots,
  howToPlayPoker,
  texasHoldemRules,
  pokerHands,
  howToWinPoker,
  pokerBeginners,
  pokerTips,
  holdemStrategy,
  pokerPotOdds,
  gtoPoker,
  pokerBankroll,
  gamblingAddiction,
  gamblingHotline,
  addictionSigns,
  whatIsAddiction,
  addictionTreatment,
  whyAddictive,
  helpSomeone,
  casinoRealMoney,
  freeCasinoGames,
  bonusesExplained,
  cashbackBonus,
  vipPrograms,
  rakeback,
  casinoTournaments,
  gamblingAge,
  onlineGambling,
  cryptoBettingSites,
  freeSpins,
  seoAviatorGameGuide,
  seoAreOnlineCasinosSafe,
  seoBestPayoutOnlineCasinos,
  seoCryptoCasinoGames,
  seoCryptoCasinoMinimumDeposit,
  seoHowDoOnlineCasinosMakeMoney,
  seoNewCryptoCasinos,
  seoVpnCasino,
  seoIsOnlineCasinoLegal,
  seoOnlineCasinoLegalFlorida,
  seoOnlineCasinoLegalMaryland,
  seoOnlineCasinoLegalOhio,
  seoConnectLedgerToMetamask,
  seoDoesMetamaskReportToIrs,
  seoDoesMetamaskSupportBitcoin,
  seoDoesMetamaskSupportSolana,
  seoDoesMetamaskSupportXrp,
  seoExportMetamaskPrivateKey,
  seoHowToAddLitecoinToMetamask,
  seoHowToDeleteMetamaskAccount,
  seoHowToInstallMetamask,
  seoHowToUseMetamask,
  seoHowToWithdrawFromMetamask,
  seoMetamaskLoginHelp,
  seoMetamaskScams,
  seoMetamaskSwapFees,
  seoWhatIsMetamask,
  seoBlockchainConfirmations,
  seoSentCryptoToWrongNetwork,
  seoAmlGambling,
  seoAnjouanGamingLicense,
  seoCasinoWithdrawalPending,
  seoEcograCertification,
  seoKahnawakeGamingLicense,
  seoSmartContractAudit,
  seoErc20VsTrc20,
  seoHowToCreateACryptoWallet,
  seoHowToSendCrypto,
  seoWhatIsACryptoWalletAddress,
  seoWhatIsAHardwareWallet,
  gapCryptoCasinoNewZealand,
  gapCryptoCasinoIreland,
  gapCryptoCasinoNetherlands,
  gapCryptoCasinoSouthAfrica,
  gapCryptoCasinoIndia,
  gapStakeOriginalsGames,
  gapMinecraftGambling,
  gapMysteryBoxSite,
  gapValveGamblingLawsuit,
  gapDepositMatchBonus,
  gapCasinoReferralBonus,
  gapReloadBonusCasino,
  gapCryptoCasinoAffiliateProgram,
  gapMaltaGamingAuthorityLicense,
  gapGamblingTaxUk,
  gapGaslessTransactions,
  gapAccountAbstractionWallet,
  gapTonWallet,
  gapPennySlotsOnline,
  gapHighLimitSlots,
  gapHeadsUpPokerStrategy,

  seoVavadaReview,
  seoPokerSolver,
  seoDanielNegreanu,
  seoWsopMainEvent,
  seoHustlerCasinoLive,
  seoBetfuryReview,

  seoStakePoker,

  seoHotHandFallacy,
  seoRouletteCalculator,

  seoCsgoTradeBot,

  ngLawOfLargeNumbersGambling,
  ngMontyHallProblem,
  ngRegressionToTheMeanGambling,
  ngStPetersburgParadox,
  ngRiskOfRuin,
  ngLabouchereSystem,
  ngFlatBetting,
  ngSunkCostFallacyGambling,
  ngLossAversionGambling,
  ngIllusionOfControl,
  ngSkinnerBoxSlotMachines,
  ngGamblingStatistics,
  ngPokerMath,
  ngPokerSlang,
  ngFrenchRoulette,
  ngWhatIsTether,
  ngHowToBuyUsdt,
  ngHowToBuySolana,
  ngCashAppBitcoin,
  ngBuyCryptoWithPaypal,
  ngBitcoinFees,
  ngExodusWallet,
  ngMultisigWallet,
  ngCryptoDebitCard,
  ngBitcoinFaucet,
  ngZeroKnowledgeProofGambling,
  ngMinesPredictor,
  ngLooseSlots,
  ngHoldPercentageCasino,
  ngSlotMachineMyths,
  ngClusterPaysSlots,
  ngScatterSymbols,
  ngBestSlotMachinesToPlay,
  ngRiggedPokerSites,
  ngCollusionInPoker,
  ngChipDumping,
  ngCasinoGameProviders,
  ngBestCryptoForGambling,
  ngRainbowWalletReview,
  ngMetamaskVsTrustWallet,
  ngKellyCriterionCalculator,
  ngTf2Trading,
  ngDegenGambling,
  ngCasinoAccountVerification,
  ngArbitrageBetting,
  ngBetTracker,
  ngGamblingTaxCalculator,
  ngHedgeBetting,
  ngHowToPlayRoulette,
  ngIsGamblingLegalInCalifornia,
  ngIsGamblingLegalInGeorgia,
  ngIsGamblingLegalInTennessee,
  ngIsGamblingLegalInTexas,
  ngLotteryCalculator,
  ngOmahaPokerRules,
  ngOnlineCasinoLegalNewYork,
  ngOnlineGamblingLegalNorthCarolina,
  ngPokerPositions,
  ngRouletteSimulator,
  ngRouletteTableLayout,
  ngBluffingInPoker,
  ngGamblingDebt,
  ngPokerTells,
  ngSevenCardStud,
  ngSlotBattles,
  ngCodWagers,
  ngPlayChessForMoney,
  ngEightBallPoolForMoney,
  pool8BallPoolHub,
  poolPoolBetting,
  poolCrypto8BallPool,
  poolPoolGamesForMoney,

  poolIs8BallPoolRigged,
  poolPoolHustling,
  poolSkillGamesForMoneyPool,
  pool8BallPoolFreeCoins,
  pool8BallPoolUnblocked,
  pool8BallPoolRules,
  poolPoolScratchRules,
  pool9BallRules,
  pool10BallPool,
  poolStraightPool,
  poolCutthroatPool,
  poolOnePocketPool,
  poolBankPool,
  poolKillerPool,
  poolPoolVsSnooker,
  poolHowToWin8BallPool,
  pool8BallPoolBreak,
  pool8BallPoolAim,
  poolPoolShots,
  poolPoolTerminology,
  poolFargoRate,
  poolBestPoolCue,
  poolPoolTableSize,
  poolPoolTournaments,
  poolUsOpenPool,
  poolMosconiCup,
  poolApaPoolLeague,
  pool8BallPool1v1,
  pool8BallPoolCasino,
  poolBestPoolGames,

  pool8BallPoolDiscord,
  pool8BallPoolRank,
  ngEscrowBetting,
  ngP2pBettingApp,
  ngGamesThatPayRealMoney,
  ngSkillzReview,
  ngWagerApp,
  ngPlayersLoungeReview,
  ngCheckmateGamingReview,
  ngGamersaloonReview,
  ngChallengermodeReview,
  ngBingoCashReview,
  ngSolitaireClashReview,
  ngPapayaGamesReview,
  ngAviaGamesReview,
  ngSolitaireForMoney,
  ngSpadesForMoney,
  ngBackgammonForMoney,
  ngGinRummyForMoney,
  ngTriviaForMoney,
  ngAcrPokerReview,
  ngRealMoneyPokerApps,
  ngPokerStaking,
  ngSitAndGoPoker,
  ngSpinAndGo,
  ngCashGamePoker,

  lostCs2CasePrices,
  lostCs2CaseSimulator,

  lostMegawaysSlots,
  lostOnlineCasinoDelaware,
  lostOnlineGamblingLegalSouthCarolina,
  lostPaOnlineCasino,

  lostOnlineGamblingLegalKentucky,

  lostSwagbucksGames,

  lostTf2Keys,
  w227TripleDraw,

  w2BigOPoker,

  w2DiamondsCasinoGame,

  w2GamblersAnonymous,
  w2GamblingLegalHawaii,

  w2HoldAndWinSlots,
  w2HowToHostAPokerNight,
  w2InboxdollarsGames,

  w2OnlineGamblingLegalColorado,
  w2OnlineGamblingLegalIllinois,
  w2OnlineGamblingLegalMissouri,
  w2OnlineGamblingLegalNevada,
  w2OnlineGamblingLegalVirginia,
  w2OnlineGamblingLegalWisconsin,
  w2OpenFaceChinesePoker,
  w2PokerChipSet,
  w2PokerEquityCalculator,
  w2RazzPoker,
  w2ShortDeckPoker,

  w2SlowPlayPoker,

  w2StraddlePoker,
  w3JamesBondRouletteStrategy,
  w3Natural8Review,
  w3BadugiPoker,
  w3FiveCardDraw,
  w3PineapplePoker,
  w3HorsePoker,
  w3CBetPoker,
  w3CheckRaisePoker,
  w3DonkBetPoker,
  w3ThreeBetPoker,
  w3IcmPoker,
  w3FreerollPoker,
  w3PokerHud,
  w3RabbitHuntingPoker,
  w3BadBeatJackpot,
  w3BitcasinoIoReview,

  w3OnlineGamblingLegalUtah,
  w3W2gForm,
];
export {
  CLUSTERS,
  CLUSTER_GROUPS,
  MIN_TOPIC_GUIDES,
  clusterInfo,
  familyOf,
  groupOf,
} from "./clusters";

export function guidesInCluster(name: GuideCluster): Guide[] {
  return GUIDES.filter((g) => g.cluster === name).sort(
    (a, b) => Number(!!b.pillar) - Number(!!a.pillar),
  );
}
export function publishedTopics(): ClusterInfo[] {
  return CLUSTERS.filter((c) => guidesInCluster(c.name).length >= MIN_TOPIC_GUIDES);
}
export function getTopic(slug: string): ClusterInfo | undefined {
  return publishedTopics().find((c) => c.slug === slug);
}

const bySlug = new Map(GUIDES.map((g) => [g.slug, g]));
export function getGuide(slug: string): Guide | undefined {
  return bySlug.get(slug);
}

export { guideText, wordCount } from "./text";
