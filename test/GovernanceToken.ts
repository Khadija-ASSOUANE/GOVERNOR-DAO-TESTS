import { expect } from "chai";
import { ethers } from "hardhat";

describe("GovernanceToken", function () {

  // __________ deploy helper______________________________

  async function deploy() {
    const [owner, alice, bob, carol] = await ethers.getSigners();
    const GovernanceToken = await ethers.getContractFactory("GovernanceToken");
    const token = await GovernanceToken.deploy(1000000n); // 1,000,000 initial supply
    return { token, owner, alice, bob, carol };
  };

  // _____________________________________________________
  // 1. Deployment — Initial State
  //_______________________________________________________

  describe("Constructor", function () {

    it("TC-01: name() returns GovernanceToken ", async function () {
      const { token } = await deploy();
      expect(await token.name()).to.equal("GovernanceToken");
    });

    it("TC-02: symbol() returns GTK ", async function () {
      const { token } = await deploy();
      expect(await token.symbol()).to.equal("GTK");
    });

    it("TC-03: decimals() returns 18 ", async function () {
      const { token } = await deploy();
      expect(await token.decimals()).to.equal(18);
    });

    it("TC-04: deployer balance is initial supply *10 n **18n ", async function () {
      const { token } = await deploy();
      expect(await token.balanceOf(await token.owner())).to.equal(1000000n * 10n ** 18n);
    });

    it("TC-05: Total supply is initial supply *10n **18n ", async function () {
      const { token } = await deploy();
      expect(await token.totalSupply()).to.equal(1000000n * 10n ** 18n);
    });

    it("TC-06: owner() = deployer address ", async function () {
      const { token, owner } = await deploy();
      expect(await token.owner()).to.equal(owner.address);
    });

    //____________________________________________________________
    //____________________________________________________________

    it("TC-07: Transfer event emitted with from=zero, to=deployer (mint event) ", async function () {
      const [owner] = await ethers.getSigners();
      const GovernanceToken = await ethers.getContractFactory("GovernanceToken");
      const expected = 1000000n * 10n ** 18n;

      // deploy once and check the event in the deployment transaction
      const token = await GovernanceToken.deploy(1000000n);
      const deployTx = token.deploymentTransaction();

      await expect(deployTx)
        .to.emit(token, "Transfer")
        .withArgs(ethers.ZeroAddress, owner.address, expected);
    });

    // Edge cases
    it("TC-08: deploy with initialSupply = 0 -> deployer balance = 0", async function () {
      const [owner] = await ethers.getSigners();
      const GovernanceToken = await ethers.getContractFactory("GovernanceToken");
      const token = await GovernanceToken.deploy(0n);

      expect(await token.balanceOf(owner.address)).to.equal(0n);
      expect(await token.totalSupply()).to.equal(0n);
    });

    it("TC-09: deploy with initialSupply = 1 -> deployer balance = 10^18", async function () {
      const [owner] = await ethers.getSigners();
      const GovernanceToken = await ethers.getContractFactory("GovernanceToken");
      const token = await GovernanceToken.deploy(1n);

      expect(await token.balanceOf(owner.address)).to.equal(1n * 10n ** 18n);
      expect(await token.totalSupply()).to.equal(1n * 10n ** 18n);
    });

  });

  // ─────────────────────────────────────────────────────────
  // 2. MINT()
  // ─────────────────────────────────────────────────────────

  describe("Mint", function () {

    // Happy path
    it("TC-10: owner mints to alice -> alice balance increases", async function () {
      const { token, alice } = await deploy();
      const amount = 500n * 10n ** 18n;

      await token.mint(alice.address, amount);

      expect(await token.balanceOf(alice.address)).to.equal(amount);
    });

    it("TC-11: owner mints to alice -> totalSupply increases", async function () {
      const { token, alice } = await deploy();
      const amount = 500n * 10n ** 18n;
      const supplyBefore = await token.totalSupply();

      await token.mint(alice.address, amount);

      expect(await token.totalSupply()).to.equal(supplyBefore + amount);
    });

    it("TC-12: owner mints to themselves -> own balance increases", async function () {
      const { token, owner } = await deploy();
      const amount = 500n * 10n ** 18n;
      const balanceBefore = await token.balanceOf(owner.address);

      await token.mint(owner.address, amount);

      expect(await token.balanceOf(owner.address)).to.equal(balanceBefore + amount);
    });

    it("TC-13: owner mints to alice (delegated) -> getVotes() increases by minted amount", async function () {
      const { token, alice } = await deploy();
      const firstMint = 300n * 10n ** 18n;
      const secondMint = 500n * 10n ** 18n;

      // alice delegates first to activate voting power
      await token.connect(alice).delegate(alice.address);

      // first mint
      await token.mint(alice.address, firstMint);
      const votesBefore = await token.getVotes(alice.address);

      // second mint — verify votes increased by exactly secondMint
      await token.mint(alice.address, secondMint);
      const votesAfter = await token.getVotes(alice.address);

      expect(votesAfter).to.equal(votesBefore + secondMint);
    });

    it("TC-14: Transfer event emitted from zero address on mint", async function () {
      const { token, alice } = await deploy();
      const amount = 500n * 10n ** 18n;

      await expect(token.mint(alice.address, amount))
        .to.emit(token, "Transfer")
        .withArgs(ethers.ZeroAddress, alice.address, amount);
    });

    // Revert cases
    it("TC-15: non-owner tries to mint -> OwnableUnauthorizedAccount", async function () {
      const { token, alice, bob } = await deploy();

      await expect(token.connect(alice).mint(bob.address, 100n))
        .to.be.revertedWithCustomError(token, "OwnableUnauthorizedAccount")
        .withArgs(alice.address);
    });

    it("TC-16: mint to zero address -> ERC20InvalidReceiver", async function () {
      const { token } = await deploy();

      await expect(token.mint(ethers.ZeroAddress, 100n))
        .to.be.revertedWithCustomError(token, "ERC20InvalidReceiver");
    });

    it("TC-17: mint beyond uint208.max -> reverts", async function () {
      const { token, alice } = await deploy();

      await expect(token.mint(alice.address, ethers.MaxUint256))
        .to.be.reverted;
    });

    // Edge cases
    it("TC-18: mint amount = 1 (minimum) -> works correctly", async function () {
      const { token, alice } = await deploy();

      await token.mint(alice.address, 1n);

      expect(await token.balanceOf(alice.address)).to.equal(1n);
    });

    it("TC-19: multiple mints accumulate correctly", async function () {
      const { token, alice } = await deploy();
      const amount = 100n * 10n ** 18n;

      await token.mint(alice.address, amount);
      await token.mint(alice.address, amount);
      await token.mint(alice.address, amount);

      expect(await token.balanceOf(alice.address)).to.equal(amount * 3n);
    });
  });

  // ─────────────────────────────────────────────────────────
  // 3. _UPDATE() INTEGRATION — tested via transfer()
  // ─────────────────────────────────────────────────────────
  describe("_update() integration", function () {

    // Happy path
    it("TC-20: transfer updates sender balance correctly", async function () {
      const { token, owner, alice } = await deploy();
      const amount = 100n * 10n ** 18n;
      const ownerBefore = await token.balanceOf(owner.address);

      await token.transfer(alice.address, amount);

      expect(await token.balanceOf(owner.address))
        .to.equal(ownerBefore - amount);
    });

    it("TC-21: transfer updates receiver balance correctly", async function () {
      const { token, alice } = await deploy();
      const amount = 100n * 10n ** 18n;
      const aliceBefore = await token.balanceOf(alice.address);

      await token.transfer(alice.address, amount);

      expect(await token.balanceOf(alice.address))
        .to.equal(aliceBefore + amount);
    });

    it("TC-22: transfer does NOT change totalSupply", async function () {
      const { token, alice } = await deploy();
      const supplyBefore = await token.totalSupply();

      await token.transfer(alice.address, 100n * 10n ** 18n);

      expect(await token.totalSupply()).to.equal(supplyBefore);
    });

    it("TC-23: transfer moves voting power if both parties delegated", async function () {
      const { token, owner, alice } = await deploy();
      const amount = 100n * 10n ** 18n;

      // both must delegate first
      await token.delegate(owner.address);
      await token.connect(alice).delegate(alice.address);

      const ownerVotesBefore = await token.getVotes(owner.address);
      const aliceVotesBefore = await token.getVotes(alice.address);

      await token.transfer(alice.address, amount);

      expect(await token.getVotes(owner.address))
        .to.equal(ownerVotesBefore - amount);
      expect(await token.getVotes(alice.address))
        .to.equal(aliceVotesBefore + amount);
    });

    it("TC-24: voting power unchanged if neither party delegated", async function () {
      const { token, owner, alice } = await deploy();
      const amount = 100n * 10n ** 18n;

      // no delegation — no voting power activated
      const ownerVotesBefore = await token.getVotes(owner.address);
      const aliceVotesBefore = await token.getVotes(alice.address);

      await token.transfer(alice.address, amount);

      expect(await token.getVotes(owner.address)).to.equal(ownerVotesBefore);
      expect(await token.getVotes(alice.address)).to.equal(aliceVotesBefore);
    });

    it("TC-25: Transfer event emitted correctly on transfer", async function () {
      const { token, owner, alice } = await deploy();
      const amount = 100n * 10n ** 18n;

      await expect(token.transfer(alice.address, amount))
        .to.emit(token, "Transfer")
        .withArgs(owner.address, alice.address, amount);
    });

    // Revert cases
    it("TC-26: transfer more than balance -> ERC20InsufficientBalance", async function () {
      const { token, alice, bob } = await deploy();

      // alice has 0 tokens
      await expect(token.connect(alice).transfer(bob.address, 100n * 10n ** 18n))
        .to.be.revertedWithCustomError(token, "ERC20InsufficientBalance")
        .withArgs(
          alice.address,    // sender
          0n,               // actual balance
          100n * 10n ** 18n // amount attempted
        );
    });

    it("TC-27: transfer to zero address -> ERC20InvalidReceiver", async function () {
      const { token } = await deploy();

      await expect(token.transfer(ethers.ZeroAddress, 100n * 10n ** 18n))
        .to.be.revertedWithCustomError(token, "ERC20InvalidReceiver");
    });

    // Edge cases
    it("TC-28: transfer full balance -> sender balance = 0", async function () {
      const { token, owner, alice } = await deploy();
      const fullBalance = await token.balanceOf(owner.address);

      await token.transfer(alice.address, fullBalance);

      expect(await token.balanceOf(owner.address)).to.equal(0n);
      expect(await token.balanceOf(alice.address)).to.equal(fullBalance);
    });

    it("TC-29: transfer 1 wei -> works correctly", async function () {
      const { token, alice } = await deploy();

      await token.transfer(alice.address, 1n);

      expect(await token.balanceOf(alice.address)).to.equal(1n);
    });

    it("TC-30: self transfer -> balance unchanged", async function () {
      const { token, owner } = await deploy();
      const balanceBefore = await token.balanceOf(owner.address);

      await token.transfer(owner.address, 100n * 10n ** 18n);

      expect(await token.balanceOf(owner.address)).to.equal(balanceBefore);
    });

  });

  // ─────────────────────────────────────────────────────────
  // 4. DELEGATION
  // ─────────────────────────────────────────────────────────
  describe("Delegation", function () {

    // Before delegation
    it("TC-29: getVotes(alice) = 0 before delegation even with tokens", async function () {
      const { token, alice } = await deploy();

      await token.transfer(alice.address, 100n * 10n ** 18n);

      expect(await token.getVotes(alice.address)).to.equal(0n);
    });

    it("TC-30: delegates(alice) = address(0) before delegation", async function () {
      const { token, alice } = await deploy();

      expect(await token.delegates(alice.address)).to.equal(ethers.ZeroAddress);
    });

    // Self delegation
    it("TC-31: alice delegates to self -> getVotes = alice balance", async function () {
      const { token, alice } = await deploy();
      const amount = 100n * 10n ** 18n;

      await token.transfer(alice.address, amount);
      await token.connect(alice).delegate(alice.address);

      expect(await token.getVotes(alice.address)).to.equal(amount);
    });

    it("TC-32: delegates(alice) = alice after self delegation", async function () {
      const { token, alice } = await deploy();

      await token.connect(alice).delegate(alice.address);

      expect(await token.delegates(alice.address)).to.equal(alice.address);
    });

    // Delegate to others
    it("TC-33: alice delegates to bob -> bob getVotes increases by alice balance", async function () {
      const { token, alice, bob } = await deploy();
      const amount = 100n * 10n ** 18n;
      const bobVotesBefore = await token.getVotes(bob.address);

      await token.transfer(alice.address, amount);
      await token.connect(alice).delegate(bob.address);

      expect(await token.getVotes(bob.address)).to.equal(bobVotesBefore + amount);
    });

    it("TC-34: alice delegates to bob -> alice getVotes = 0", async function () {
      const { token, alice, bob } = await deploy();

      await token.transfer(alice.address, 100n * 10n ** 18n);
      await token.connect(alice).delegate(bob.address);

      expect(await token.getVotes(alice.address)).to.equal(0n);
    });

    // Re-delegation
    it("TC-35: alice re-delegates from bob to carol -> bob loses, carol gains", async function () {
      const { token, alice, bob, carol } = await deploy();
      const amount = 100n * 10n ** 18n;

      await token.transfer(alice.address, amount);
      await token.connect(alice).delegate(bob.address);

      const bobVotesAfterFirst = await token.getVotes(bob.address);

      await token.connect(alice).delegate(carol.address);

      expect(await token.getVotes(bob.address)).to.equal(0n);
      expect(await token.getVotes(carol.address)).to.equal(bobVotesAfterFirst);
    });

    // Events
    it("TC-36: DelegateChanged event emitted on delegation", async function () {
      const { token, alice, bob } = await deploy();

      await expect(token.connect(alice).delegate(bob.address))
        .to.emit(token, "DelegateChanged")
        .withArgs(alice.address, ethers.ZeroAddress, bob.address);
    });

    it("TC-37: DelegateVotesChanged event emitted when delegating with balance", async function () {
      const { token, alice, bob } = await deploy();
      const amount = 100n * 10n ** 18n;

      await token.transfer(alice.address, amount);

      await expect(token.connect(alice).delegate(bob.address))
        .to.emit(token, "DelegateVotesChanged")
        .withArgs(bob.address, 0n, amount);
    });

    // Edge cases
    it("TC-38: delegate before receiving tokens -> getVotes still 0", async function () {
      const { token, alice } = await deploy();

      await token.connect(alice).delegate(alice.address);

      expect(await token.getVotes(alice.address)).to.equal(0n);
    });

    it("TC-39: transfer after delegating -> voting power moves automatically", async function () {
      const { token, owner, alice } = await deploy();
      const amount = 100n * 10n ** 18n;

      await token.delegate(owner.address);
      await token.connect(alice).delegate(alice.address);

      const ownerVotesBefore = await token.getVotes(owner.address);

      await token.transfer(alice.address, amount);

      expect(await token.getVotes(owner.address)).to.equal(ownerVotesBefore - amount);
      expect(await token.getVotes(alice.address)).to.equal(amount);
    });

    it("TC-40: delegate with 0 balance -> getVotes = 0", async function () {
      const { token, alice } = await deploy();

      await token.connect(alice).delegate(alice.address);

      expect(await token.getVotes(alice.address)).to.equal(0n);
    });

  });

  // ─────────────────────────────────────────────────────────
  // 5. GETPASTVOTES() — SNAPSHOT BEHAVIOR
  // ─────────────────────────────────────────────────────────
  describe("getPastVotes() — Snapshot Behavior", function () {

    // Happy path
    it("TC-41: getPastVotes returns correct value at past block", async function () {
      const { token, alice } = await deploy();
      const amount = 100n * 10n ** 18n;

      // setup — transfer and delegate
      await token.transfer(alice.address, amount);
      await token.connect(alice).delegate(alice.address);

      // mine a block to finalize the checkpoint
      await ethers.provider.send("evm_mine");
      const snapshotBlock = (await ethers.provider.getBlockNumber()) - 1;

      // mint more tokens AFTER snapshot
      await token.mint(alice.address, 999n * 10n ** 18n);

      // getPastVotes should reflect balance AT snapshot, not current
      expect(await token.getPastVotes(alice.address, snapshotBlock))
        .to.equal(amount);
    });

    it("TC-42: getPastVotes returns 0 if no delegation at that block", async function () {
      const { token, alice } = await deploy();

      // transfer tokens but never delegate
      await token.transfer(alice.address, 100n * 10n ** 18n);
      await ethers.provider.send("evm_mine");

      const snapshotBlock = (await ethers.provider.getBlockNumber()) - 1;

      // no delegation -> voting power = 0 at snapshot
      expect(await token.getPastVotes(alice.address, snapshotBlock))
        .to.equal(0n);
    });

    it("TC-43: tokens bought after snapshot do not affect getPastVotes", async function () {
      const { token, alice } = await deploy();
      const amount = 100n * 10n ** 18n;

      await token.transfer(alice.address, amount);
      await token.connect(alice).delegate(alice.address);
      await ethers.provider.send("evm_mine");

      const snapshotBlock = (await ethers.provider.getBlockNumber()) - 1;

      // buy more tokens after snapshot
      await token.mint(alice.address, 999n * 10n ** 18n);

      // snapshot voting power unchanged
      expect(await token.getPastVotes(alice.address, snapshotBlock))
        .to.equal(amount);
    });

    // Revert cases
    it("TC-44: getPastVotes on future block -> ERC5805FutureLookup", async function () {
      const { token, alice } = await deploy();
      const futureBlock = (await ethers.provider.getBlockNumber()) + 9999;

      await expect(token.getPastVotes(alice.address, futureBlock))
        .to.be.revertedWithCustomError(token, "ERC5805FutureLookup");
    });

    it("TC-45: getPastVotes on current block -> ERC5805FutureLookup", async function () {
      const { token, alice } = await deploy();
      const currentBlock = await ethers.provider.getBlockNumber();

      await expect(token.getPastVotes(alice.address, currentBlock))
        .to.be.revertedWithCustomError(token, "ERC5805FutureLookup");
    });

    // Edge cases
    it("TC-46: getPastVotes at block before delegation -> returns 0", async function () {
      const { token, alice } = await deploy();

      // mine a block BEFORE delegating
      await ethers.provider.send("evm_mine");
      const blockBeforeDelegation = (await ethers.provider.getBlockNumber()) - 1;

      // delegate AFTER the snapshot block
      await token.transfer(alice.address, 100n * 10n ** 18n);
      await token.connect(alice).delegate(alice.address);

      // voting power at block before delegation = 0
      expect(await token.getPastVotes(alice.address, blockBeforeDelegation))
        .to.equal(0n);
    });

    it("TC-47: multiple balance changes -> each checkpoint recorded correctly", async function () {
      const { token, alice } = await deploy();

      await token.connect(alice).delegate(alice.address);

      // first balance change
      await token.transfer(alice.address, 100n * 10n ** 18n);
      await ethers.provider.send("evm_mine");
      const block1 = (await ethers.provider.getBlockNumber()) - 1;

      // second balance change
      await token.mint(alice.address, 200n * 10n ** 18n);
      await ethers.provider.send("evm_mine");
      const block2 = (await ethers.provider.getBlockNumber()) - 1;

      // each checkpoint reflects the correct balance at that block
      expect(await token.getPastVotes(alice.address, block1))
        .to.equal(100n * 10n ** 18n);
      expect(await token.getPastVotes(alice.address, block2))
        .to.equal(300n * 10n ** 18n);
    });

  });

  // ─────────────────────────────────────────────────────────
  // 6. NONCES()
  // ─────────────────────────────────────────────────────────
  describe("nonces()", function () {

    // Happy path
    it("TC-48: nonces(alice) = 0 initially", async function () {
      const { token, alice } = await deploy();

      expect(await token.nonces(alice.address)).to.equal(0n);
    });

    it("TC-49: nonces readable by anyone", async function () {
      const { token, alice, bob } = await deploy();

      // bob reads alice's nonce
      expect(await token.connect(bob).nonces(alice.address)).to.equal(0n);
    });

    // Behavioral
    it("TC-50: nonce increments after permit() signature use", async function () {
      const { token, alice, bob } = await deploy();

      const nonceBefore = await token.nonces(alice.address);

      // build permit signature
      const deadline = Math.floor(Date.now() / 1000) + 3600; // 1 hour from now
      const amount = 100n * 10n ** 18n;

      // get domain for EIP712 signing
      const domain = {
        name: "GovernanceToken",
        version: "1",
        chainId: (await ethers.provider.getNetwork()).chainId,
        verifyingContract: await token.getAddress(),
      };

      const types = {
        Permit: [
          { name: "owner", type: "address" },
          { name: "spender", type: "address" },
          { name: "value", type: "uint256" },
          { name: "nonce", type: "uint256" },
          { name: "deadline", type: "uint256" },
        ],
      };

      const values = {
        owner: alice.address,
        spender: bob.address,
        value: amount,
        nonce: nonceBefore,
        deadline: deadline,
      };

      // alice signs off-chain
      const signature = await alice.signTypedData(domain, types, values);
      const { v, r, s } = ethers.Signature.from(signature);

      // submit permit — uses alice's nonce
      await token.permit(alice.address, bob.address, amount, deadline, v, r, s);

      // nonce should have incremented
      expect(await token.nonces(alice.address)).to.equal(nonceBefore + 1n);
    });

    it("TC-51: old signature rejected after nonce increment", async function () {
      const { token, alice, bob } = await deploy();

      const nonceBefore = await token.nonces(alice.address);
      const deadline = Math.floor(Date.now() / 1000) + 3600;
      const amount = 100n * 10n ** 18n;

      const domain = {
        name: "GovernanceToken",
        version: "1",
        chainId: (await ethers.provider.getNetwork()).chainId,
        verifyingContract: await token.getAddress(),
      };

      const types = {
        Permit: [
          { name: "owner", type: "address" },
          { name: "spender", type: "address" },
          { name: "value", type: "uint256" },
          { name: "nonce", type: "uint256" },
          { name: "deadline", type: "uint256" },
        ],
      };

      const values = {
        owner: alice.address,
        spender: bob.address,
        value: amount,
        nonce: nonceBefore,
        deadline: deadline,
      };

      // alice signs off-chain
      const signature = await alice.signTypedData(domain, types, values);
      const { v, r, s } = ethers.Signature.from(signature);

      // first submission -> works ✅
      await token.permit(alice.address, bob.address, amount, deadline, v, r, s);

      // second submission with SAME signature -> reverts ❌
      await expect(
        token.permit(alice.address, bob.address, amount, deadline, v, r, s)
      ).to.be.revertedWithCustomError(token, "ERC2612InvalidSigner");
    });

    // Edge cases
    it("TC-52: nonces are independent per address", async function () {
      const { token, alice, bob } = await deploy();

      // alice's nonce and bob's nonce are separate
      expect(await token.nonces(alice.address)).to.equal(0n);
      expect(await token.nonces(bob.address)).to.equal(0n);

      // use alice's nonce via permit
      const deadline = Math.floor(Date.now() / 1000) + 3600;
      const amount = 100n * 10n ** 18n;
      const domain = {
        name: "GovernanceToken",
        version: "1",
        chainId: (await ethers.provider.getNetwork()).chainId,
        verifyingContract: await token.getAddress(),
      };
      const types = {
        Permit: [
          { name: "owner", type: "address" },
          { name: "spender", type: "address" },
          { name: "value", type: "uint256" },
          { name: "nonce", type: "uint256" },
          { name: "deadline", type: "uint256" },
        ],
      };
      const values = {
        owner: alice.address,
        spender: bob.address,
        value: amount,
        nonce: 0n,
        deadline: deadline,
      };
      const signature = await alice.signTypedData(domain, types, values);
      const { v, r, s } = ethers.Signature.from(signature);
      await token.permit(alice.address, bob.address, amount, deadline, v, r, s);

      // alice's nonce incremented, bob's unchanged
      expect(await token.nonces(alice.address)).to.equal(1n);
      expect(await token.nonces(bob.address)).to.equal(0n);
    });

  });

  // ─────────────────────────────────────────────────────────
  // 7. OWNERSHIP
  // ─────────────────────────────────────────────────────────
  describe("Ownership", function () {

    // Happy path
    it("TC-53: owner() = deployer after deployment", async function () {
      const { token, owner } = await deploy();

      expect(await token.owner()).to.equal(owner.address);
    });

    it("TC-54: transferOwnership(alice) -> owner() = alice", async function () {
      const { token, alice } = await deploy();

      await token.transferOwnership(alice.address);

      expect(await token.owner()).to.equal(alice.address);
    });

    it("TC-55: new owner can mint after ownership transfer", async function () {
      const { token, alice, bob } = await deploy();
      const amount = 100n * 10n ** 18n;

      await token.transferOwnership(alice.address);
      await token.connect(alice).mint(bob.address, amount);

      expect(await token.balanceOf(bob.address)).to.equal(amount);
    });

    it("TC-56: OwnershipTransferred event emitted on transfer", async function () {
      const { token, owner, alice } = await deploy();

      await expect(token.transferOwnership(alice.address))
        .to.emit(token, "OwnershipTransferred")
        .withArgs(owner.address, alice.address);
    });

    // Revert cases
    it("TC-57: old owner cannot mint after ownership transfer", async function () {
      const { token, owner, alice } = await deploy();

      await token.transferOwnership(alice.address);

      await expect(token.connect(owner).mint(owner.address, 100n))
        .to.be.revertedWithCustomError(token, "OwnableUnauthorizedAccount")
        .withArgs(owner.address);
    });

    it("TC-58: non-owner cannot transferOwnership -> OwnableUnauthorizedAccount", async function () {
      const { token, alice, bob } = await deploy();

      await expect(token.connect(alice).transferOwnership(bob.address))
        .to.be.revertedWithCustomError(token, "OwnableUnauthorizedAccount")
        .withArgs(alice.address);
    });

    it("TC-59: transferOwnership to zero address -> OwnableInvalidOwner", async function () {
      const { token } = await deploy();

      await expect(token.transferOwnership(ethers.ZeroAddress))
        .to.be.revertedWithCustomError(token, "OwnableInvalidOwner")
        .withArgs(ethers.ZeroAddress);
    });

    it("TC-60: non-owner cannot renounceOwnership -> OwnableUnauthorizedAccount", async function () {
      const { token, alice } = await deploy();

      await expect(token.connect(alice).renounceOwnership())
        .to.be.revertedWithCustomError(token, "OwnableUnauthorizedAccount")
        .withArgs(alice.address);
    });

    // Edge cases
    it("TC-61: renounceOwnership -> owner() = address(0)", async function () {
      const { token } = await deploy();

      await token.renounceOwnership();

      expect(await token.owner()).to.equal(ethers.ZeroAddress);
    });

    it("TC-62: after renounce nobody can mint -> OwnableUnauthorizedAccount", async function () {
      const { token, owner, alice } = await deploy();

      await token.renounceOwnership();

      // even the original owner cannot mint anymore
      await expect(token.connect(owner).mint(alice.address, 100n))
        .to.be.revertedWithCustomError(token, "OwnableUnauthorizedAccount")
        .withArgs(owner.address);
    });

  });


});

