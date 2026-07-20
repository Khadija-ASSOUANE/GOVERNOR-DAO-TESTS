# Governor DAO Smart Contract Testing

A comprehensive test suite for an OpenZeppelin-based DAO governance system, built with Hardhat, TypeScript, and Chai. 119 tests covering the complete governance lifecycle — from token deployment and voting power delegation to proposal creation, voting, quorum validation, and execution.

---

## 🏗️ Project Overview

This project implements and tests a full on-chain governance system consisting of two contracts:

- **GovernanceToken** — An ERC-20 token with voting power tracking, delegation, gasless approvals (ERC20Permit), and owner-controlled minting
- **MyGovernor** — A Governor contract that manages the complete proposal lifecycle including creation, voting, quorum validation, and execution

---

## 🛠️ Tech Stack

| Tool | Purpose |
|---|---|
| Solidity ^0.8.24 | Smart contract language |
| Hardhat v2 | Development and testing framework |
| Ethers.js v6 | Blockchain interaction |
| TypeScript | Type-safe test code |
| Chai | Assertion library |
| OpenZeppelin Contracts v5 | Audited base contracts |

---

## 📦 OpenZeppelin Contracts Used

### GovernanceToken
| Contract | Purpose |
|---|---|
| `ERC20` | Standard token functionality |
| `ERC20Permit` | Gasless approvals via signatures (EIP-2612) |
| `ERC20Votes` | Voting power tracking + checkpoints |
| `Ownable` | Owner-controlled minting |

### MyGovernor
| Contract | Purpose |
|---|---|
| `Governor` | Core proposal lifecycle |
| `GovernorSettings` | Configurable timing parameters |
| `GovernorCountingSimple` | For/Against/Abstain vote counting |
| `GovernorVotes` | Token-based voting power |
| `GovernorVotesQuorumFraction` | Quorum as % of total supply |

---

## ⚙️ Governance Configuration

```
Voting Delay      → 1 block  (wait after proposal before voting opens)
Voting Period     → 50 blocks (voting stays open for 50 blocks)
Proposal Threshold → 0 tokens (anyone can create a proposal)
Quorum            → 4% of total token supply must vote FOR
```

---

## 📋 Test Coverage — 119 Tests

### GovernanceToken.ts — 62 Tests

| Block | Tests | What's Covered |
|---|---|---|
| Deployment — Initial State | 9 | Name, symbol, decimals, supply, owner, Transfer event, edge cases |
| mint() | 10 | Owner minting, supply increase, voting power sync, access control, zero address, overflow |
| _update() integration | 9 | Balance updates, supply integrity, voting power movement, Transfer event, reverts |
| Delegation | 12 | Before/after delegation, self-delegation, third-party delegation, re-delegation, events, edge cases |
| getPastVotes() — Snapshot | 7 | Historical voting power, snapshot isolation, future block revert |
| nonces() | 5 | Initial state, readability, increment after permit, replay rejection, independence |
| Ownership | 10 | Owner verification, transfer, new owner minting, old owner rejection, renounce |

### MyGovernor.ts — 57 Tests

| Block | Tests | What's Covered |
|---|---|---|
| Deployment & Configuration | 6 | Governor name, timing params, quorum, token address |
| Proposal Creation | 10 | Happy path, proposalId, event, duplicates, array validation, frontrunning protection |
| Proposal States | 7 | All state transitions: Pending → Active → Defeated/Succeeded → Executed |
| Voting | 9 | For/Against/Abstain, snapshot weight, double vote, wrong state reverts |
| Quorum | 6 | At quorum, above quorum, below quorum, Against/Abstain don't count toward quorum |
| Execution | 6 | Execute succeeded, action correctness, wrong state reverts, double execution |
| Cancellation | 4 | Proposer cancel, non-proposer revert, Active cancel revert, event |
| Edge Cases | 5 | Post-snapshot tokens, late delegation, zero-token proposer, zero-power vote, last voting block |
| Events | 4 | ProposalCreated, VoteCast, ProposalExecuted, ProposalCanceled |

---

## 🔄 Governance Lifecycle

```
deploy()
    │
    ▼
delegate()          ← must happen BEFORE proposal snapshot
    │
    ▼
propose()           ← snapshot taken at this block
    │
    ▼
state = Pending
    │
    mineBlocks(2)   ← skip votingDelay (1 block)
    ▼
state = Active      ← voting open
    │
    castVote()      ← For(1) / Against(0) / Abstain(2)
    │
    mineBlocks(50)  ← skip votingPeriod (50 blocks)
    ▼
state = Defeated    ← quorum not reached OR majority Against
    OR
state = Succeeded   ← quorum reached AND majority For
    │
    ▼
execute()           ← anyone can call, runs proposal action
    │
    ▼
state = Executed
```

---

## 🔐 Key Security Concepts Tested

### Snapshot-Based Voting
```
Voting power locked at proposal creation block
Buying tokens AFTER snapshot has NO effect on vote weight
Prevents last-minute token purchases to swing votes
```

### Quorum Enforcement
```
Only FOR votes count toward quorum
AGAINST and ABSTAIN votes do NOT contribute to quorum
Two independent checks: quorumReached AND voteSucceeded
```

### Frontrunning Protection
```
Proposals can include "#proposer=0xAddress" in description
Only the specified address can submit that exact proposal
Prevents others from stealing and submitting your proposal
```

### Reentrancy Protection
```
execute() marks proposal as executed BEFORE running actions
Prevents double execution via malicious callback contracts
```

---

## 🚀 Getting Started

### Prerequisites
```bash
node >= 18
npm >= 8
```

### Install dependencies
```bash
npm install
```

### Compile contracts
```bash
npx hardhat compile
```

### Run all tests
```bash
npx hardhat test
```

### Run specific test file
```bash
npx hardhat test test/GovernanceToken.ts
npx hardhat test test/MyGovernor.ts
```

### Run specific test
```bash
npx hardhat test test/MyGovernor.ts --grep "TC-27"
```

### Run with gas report
```bash
REPORT_GAS=true npx hardhat test
```

---

## 📁 Project Structure

```
governor-dao-tests/
├── contracts/
│   ├── GovernanceToken.sol    ← ERC20 + ERC20Votes + ERC20Permit + Ownable
│   └── MyGovernor.sol         ← Governor + 4 extension modules
├── test/
│   ├── GovernanceToken.ts     ← 62 tests across 7 blocks
│   └── MyGovernor.ts          ← 57 tests across 9 blocks
├── hardhat.config.ts          ← evmVersion: cancun (required for OZ v5)
└── package.json
```

---

## 📄 Contract Details

### GovernanceToken.sol
```solidity
contract GovernanceToken is ERC20, ERC20Permit, ERC20Votes, Ownable {
    constructor(uint256 initialSupply)
        ERC20("GovernanceToken", "GTK")
        ERC20Permit("GovernanceToken")
        Ownable(msg.sender)
    {
        _mint(msg.sender, initialSupply * 10 ** decimals());
    }

    function mint(address to, uint256 amount) public onlyOwner {
        _mint(to, amount);
    }
}
```

### MyGovernor.sol
```solidity
contract MyGovernor is
    Governor,
    GovernorSettings,
    GovernorCountingSimple,
    GovernorVotes,
    GovernorVotesQuorumFraction
{
    constructor(IVotes token)
        Governor("MyGovernor")
        GovernorSettings(1, 50, 0)     // delay, period, threshold
        GovernorVotes(token)
        GovernorVotesQuorumFraction(4) // 4% quorum
    {}
}
```

---

## 🧪 Testing Patterns Used

### Deploy Helper
```typescript
async function deploy() {
  const [owner, voter1, voter2, voter3, proposer, carol] =
    await ethers.getSigners();
  const token = await GovernanceToken.deploy(1000000n);
  const governor = await MyGovernor.deploy(await token.getAddress());
  // distribute tokens + delegate voting power
  return { token, governor, owner, voter1, voter2, voter3, proposer, carol };
}
```

### Block Advancement
```typescript
async function mineBlocks(n: number) {
  for (let i = 0; i < n; i++) {
    await ethers.provider.send("evm_mine");
  }
}
```

### Snapshot Testing
```typescript
// mine block to make snapshot queryable
await ethers.provider.send("evm_mine");
const snapshotBlock = (await ethers.provider.getBlockNumber()) - 1;
const pastVotes = await token.getPastVotes(alice.address, snapshotBlock);
```

### Custom Error Assertions
```typescript
await expect(token.connect(alice).mint(bob.address, 100n))
  .to.be.revertedWithCustomError(token, "OwnableUnauthorizedAccount")
  .withArgs(alice.address);
```

### Event Assertions
```typescript
await expect(token.transfer(alice.address, amount))
  .to.emit(token, "Transfer")
  .withArgs(owner.address, alice.address, amount);
```

---

## ✅ Sample Test Results

```
GovernanceToken
  Deployment — Initial State
    ✔ TC-01: name() returns GovernanceToken
    ✔ TC-02: symbol() returns GTK
    ✔ TC-03: decimals() returns 18
    ✔ TC-04: deployer receives full initial supply
    ✔ TC-05: totalSupply equals initial supply
    ✔ TC-06: deployer is set as owner
    ✔ TC-07: Transfer event emitted from zero address on deployment
    ✔ TC-08: deploy with initialSupply = 0
    ✔ TC-09: deploy with initialSupply = 1
  ...

MyGovernor
  Deployment & Configuration
    ✔ TC-01: governor name = MyGovernor
    ✔ TC-02: votingDelay = 1 block
    ✔ TC-03: votingPeriod = 50 blocks
    ✔ TC-04: proposalThreshold = 0
    ✔ TC-05: quorum = 4% of total supply
    ✔ TC-06: governor connected to correct token address
  ...

119 passing
```

---

## 📚 Key Concepts Demonstrated

```
✅ ERC-20 token standard with governance extensions
✅ Voting power delegation and checkpoint tracking
✅ Snapshot-based voting (manipulation-proof)
✅ Full proposal lifecycle testing
✅ Quorum calculation and enforcement
✅ Frontrunning protection (#proposer suffix)
✅ Reentrancy protection in execute()
✅ Gasless operations (ERC20Permit, nonces)
✅ EIP-712 structured data signing
✅ Bitmap state validation
✅ Multi-contract integration testing
✅ Time manipulation with evm_mine
✅ Boundary value analysis
✅ OpenZeppelin v5 custom error patterns
```

---

## 📝 About

This project was built as part of a hands-on blockchain QA learning path — reading every OpenZeppelin contract line by line before writing tests against them. The goal was to understand not just HOW to test, but WHY each test case exists and what production bug it prevents.