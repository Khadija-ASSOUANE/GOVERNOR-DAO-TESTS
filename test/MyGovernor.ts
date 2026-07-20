import { expect } from "chai";
import { ethers } from "hardhat";
import { anyValue } from "@nomicfoundation/hardhat-chai-matchers/withArgs";

describe("MyGovernor", function () {

  enum ProposalState {
    Pending = 0,
    Active = 1,
    Canceled = 2,
    Defeated = 3,
    Succeeded = 4,
    Queued = 5,
    Expired = 6,
    Executed = 7
  }

  // ─── deploy helper ───────────────────────────────────────
  async function deploy() {
    const [owner, voter1, voter2, voter3, carol, proposer] = await ethers.getSigners();

    // 1. Deploy GovernanceToken
    const GovernanceToken = await ethers.getContractFactory("GovernanceToken");
    const token = await GovernanceToken.deploy(1000000n);

    // 2. Deploy MyGovernor — pass token address
    const MyGovernor = await ethers.getContractFactory("MyGovernor");
    const governor = await MyGovernor.deploy(await token.getAddress());

    // 3. Distribute tokens to voters
    await token.transfer(voter1.address, 100000n * 10n ** 18n);
    await token.transfer(voter2.address, 200000n * 10n ** 18n);
    await token.transfer(voter3.address, 50000n * 10n ** 18n);

    // 4. Voters delegate to themselves
    await token.connect(voter1).delegate(voter1.address);
    await token.connect(voter2).delegate(voter2.address);
    await token.connect(voter3).delegate(voter3.address);

    return { token, governor, owner, voter1, voter2, voter3, carol, proposer };
  }

  // ─── helper: mine blocks ─────────────────────────────────
  async function mineBlocks(n: number) {
    for (let i = 0; i < n; i++) {
      await ethers.provider.send("evm_mine");
    }
  }

  // ─── setup proposal helper ─────────────────────────────
  async function setupProposal(governor: any, proposer: any, token: any) {
    const targets = [await token.getAddress()];
    const values = [0];
    const calldatas = [
      token.interface.encodeFunctionData("transfer", [
        proposer.address,
        100n * 10n ** 18n,
      ]),
    ];
    const description = "Proposal #1: transfer tokens";

    const tx = await governor.connect(proposer).propose(
      targets, values, calldatas, description
    );

    const receipt = await tx.wait();
    const event = receipt?.logs
      .map((log: any) => {
        try { return governor.interface.parseLog(log); }
        catch { return null; }
      })
      .find((e: any) => e?.name === "ProposalCreated");

    return {
      proposalId: event?.args?.proposalId,
      targets,
      values,
      calldatas,
      description
    };
  }

  // ─────────────────────────────────────────────────────────
  // 1. DEPLOYMENT & CONFIGURATION
  // ─────────────────────────────────────────────────────────
  describe("Deployment & Configuration", function () {

    it("TC-01: governor name = MyGovernor", async function () {
      const { governor } = await deploy();
      expect(await governor.name()).to.equal("MyGovernor");
    });

    it("TC-02: votingDelay = 1 block", async function () {
      const { governor } = await deploy();
      expect(await governor.votingDelay()).to.equal(1n);
    });

    it("TC-03: votingPeriod = 50 blocks", async function () {
      const { governor } = await deploy();
      expect(await governor.votingPeriod()).to.equal(50n);
    });

    it("TC-04: proposalThreshold = 0", async function () {
      const { governor } = await deploy();
      expect(await governor.proposalThreshold()).to.equal(0n);
    });

    it("TC-05: quorum = 4% of total supply", async function () {
      const { governor, token } = await deploy();

      await mineBlocks(1);
      const blockNumber = (await ethers.provider.getBlockNumber()) - 1;

      // use past supply at same block quorum uses
      const pastSupply = await token.getPastTotalSupply(blockNumber);
      const expectedQuorum = pastSupply * 4n / 100n;

      expect(await governor.quorum(blockNumber)).to.equal(expectedQuorum);
    });

    it("TC-06: governor connected to correct token address", async function () {
      const { governor, token } = await deploy();
      expect(await governor.token()).to.equal(await token.getAddress());
    });

  });


  // ─────────────────────────────────────────────────────────
  // 2. PROPOSAL CREATION
  // ─────────────────────────────────────────────────────────
  describe("Proposal Creation", function () {

    // ─── helper: create a simple proposal ─────────────────
    async function createProposal(governor: any, proposer: any, token: any, description: string) {
      // array of contract addresses to call
      const targets = [await token.getAddress()];
      // array of ETH amounts
      const values = [0];
      // array of encoded function calls
      const calldatas = [token.interface.encodeFunctionData("transfer", [proposer.address, 100n * 10n ** 18n,]),];
      // 2. submit proposal to Governor
      const tx = await governor.connect(proposer).propose(targets, values, calldatas, description);

      const receipt = await tx.wait();
      const event = receipt?.logs
        .map((log: any) => {
          try {
            return governor.interface.parseLog(log);
          } catch {
            return null;
          }
        })
        .find((e: any) => e?.name === "ProposalCreated");

      return {
        proposalId: event?.args?.proposalId,
        targets,
        values,
        calldatas,
        description,
      };
    }

    // Happy path
    it("TC-07: propose() creates proposal successfully", async function () {
      const { governor, token, proposer } = await deploy();

      const { proposalId } = await createProposal(
        governor,
        proposer,
        token,
        "Proposal #1: transfer tokens"
      );

      expect(proposalId).to.not.be.undefined;
    });

    it("TC-08: state = Pending immediately after proposal", async function () {
      const { governor, token, proposer } = await deploy();

      const { proposalId } = await createProposal(
        governor,
        proposer,
        token,
        "Proposal #1: transfer tokens"
      );

      // 0 = Pending
      expect(await governor.state(proposalId)).to.equal(0);
    });

    it("TC-09: proposalId extracted correctly from event", async function () {
      const { governor, token, proposer } = await deploy();

      const targets = [await token.getAddress()];
      const values = [0];
      const calldatas = [
        token.interface.encodeFunctionData("transfer", [
          proposer.address,
          100n * 10n ** 18n,
        ]),
      ];
      const description = "Proposal #1: transfer tokens";

      // calculate expected proposalId
      const expectedId = await governor.hashProposal(
        targets,
        values,
        calldatas,
        ethers.id(description)
      );

      const { proposalId } = await createProposal(
        governor,
        proposer,
        token,
        description
      );

      expect(proposalId).to.equal(expectedId);
    });

    it("TC-10: ProposalCreated event emitted correctly", async function () {
      const { governor, token, proposer } = await deploy();

      const targets = [await token.getAddress()];
      const values = [0];
      const calldatas = [
        token.interface.encodeFunctionData("transfer", [
          proposer.address,
          100n * 10n ** 18n,
        ]),
      ];
      const description = "Proposal #1: transfer tokens";

      await expect(
        governor.connect(proposer).propose(
          targets,
          values,
          calldatas,
          description
        )
      ).to.emit(governor, "ProposalCreated")
        .withArgs(
          anyValue,          // proposalId
          proposer.address,  // proposer
          targets,           // targets
          values,            // values
          anyValue,          // signatures
          calldatas,         // calldatas
          anyValue,          // voteStart
          anyValue,          // voteEnd
          description        // description
        );
    });

    // Revert cases
    it("TC-11: duplicate proposal - GovernorUnexpectedProposalState", async function () {
      const { governor, token, proposer } = await deploy();

      const targets = [await token.getAddress()];
      const values = [0];
      const calldatas = [
        token.interface.encodeFunctionData("transfer", [
          proposer.address,
          100n * 10n ** 18n,
        ]),
      ];
      const description = "Proposal #1: transfer tokens";

      // first proposal
      await governor.connect(proposer).propose(
        targets, values, calldatas, description
      );

      // duplicate proposal — same content
      await expect(
        governor.connect(proposer).propose(
          targets, values, calldatas, description
        )
      ).to.be.revertedWithCustomError(
        governor,
        "GovernorUnexpectedProposalState"
      );
    });

    it("TC-12: mismatched array lengths - GovernorInvalidProposalLength", async function () {
      const { governor, token, proposer } = await deploy();

      const targets = [await token.getAddress()];
      const values = [0, 0];     // length 2, mismatches targets length 1
      const calldatas = [
        token.interface.encodeFunctionData("transfer", [
          proposer.address,
          100n * 10n ** 18n,
        ]),
      ];

      await expect(
        governor.connect(proposer).propose(
          targets, values, calldatas, "Proposal #1"
        )
      ).to.be.revertedWithCustomError(
        governor,
        "GovernorInvalidProposalLength"
      );
    });

    it("TC-13: empty targets array - GovernorInvalidProposalLength", async function () {
      const { governor, proposer } = await deploy();

      await expect(
        governor.connect(proposer).propose(
          [],   // ← empty targets
          [],
          [],
          "Proposal #1"
        )
      ).to.be.revertedWithCustomError(
        governor,
        "GovernorInvalidProposalLength"
      );
    });

    it("TC-14: bob proposes with #proposer=alice suffix - GovernorRestrictedProposer", async function () {
      const { governor, token, proposer, voter1 } = await deploy();

      const targets = [await token.getAddress()];
      const values = [0];
      const calldatas = [
        token.interface.encodeFunctionData("transfer", [
          proposer.address,
          100n * 10n ** 18n,
        ]),
      ];

      // description restricts to voter1 but proposer submits it
      const description = `Proposal #1 #proposer=${voter1.address}`;

      await expect(
        governor.connect(proposer).propose(
          targets, values, calldatas, description
        )
      ).to.be.revertedWithCustomError(
        governor,
        "GovernorRestrictedProposer"
      );
    });

    // Edge cases
    it("TC-15: propose with 0 tokens - succeeds (threshold = 0)", async function () {
      const { governor, token, proposer } = await deploy();

      // proposer has 0 tokens but threshold = 0 - should succeed
      expect(await token.balanceOf(proposer.address)).to.equal(0n);

      const { proposalId } = await createProposal(
        governor,
        proposer,
        token,
        "Proposal #1: transfer tokens"
      );

      expect(proposalId).to.not.be.undefined;
    });

    it("TC-16: alice proposes with #proposer=alice suffix - succeeds", async function () {
      const { governor, token, voter1 } = await deploy();

      const targets = [await token.getAddress()];
      const values = [0];
      const calldatas = [
        token.interface.encodeFunctionData("transfer", [
          voter1.address,
          100n * 10n ** 18n,
        ]),
      ];

      // description restricts to voter1 AND voter1 submits it - valid
      const description = `Proposal #1 #proposer=${voter1.address}`;

      await expect(
        governor.connect(voter1).propose(
          targets, values, calldatas, description
        )
      ).to.emit(governor, "ProposalCreated");
    });

  });

  // ─────────────────────────────────────────────────────────
  // 3. PROPOSAL STATES
  // ─────────────────────────────────────────────────────────
  describe("Proposal States", function () {

    // ─── helper: create and return proposal ───────────────
    async function setupProposal(governor: any, proposer: any, token: any) {
      const targets = [await token.getAddress()];
      const values = [0];
      const calldatas = [token.interface.encodeFunctionData("transfer", [proposer.address, 100n * 10n ** 18n,]),];
      const description = "Proposal #1: transfer tokens";
      const tx = await governor.connect(proposer).propose(targets, values, calldatas, description);
      const receipt = await tx.wait();
      const event = receipt?.logs
        .map((log: any) => {
          try { return governor.interface.parseLog(log); }
          catch { return null; }
        })
        .find((e: any) => e?.name === "ProposalCreated");

      return {
        proposalId: event?.args?.proposalId,
        targets,
        values,
        calldatas,
        description
      };
    }

    // TC-17: Pending
    it("TC-17: state = Pending immediately after proposal", async function () {
      const { governor, token, proposer } = await deploy();

      const { proposalId } = await setupProposal(governor, proposer, token);

      expect(await governor.state(proposalId))
        .to.equal(ProposalState.Pending);
    });

    // TC-18: Active
    it("TC-18: state = Active after votingDelay passes", async function () {
      const { governor, token, proposer } = await deploy();

      const { proposalId } = await setupProposal(governor, proposer, token);

      // mine votingDelay + 1 blocks to ensure Active state
      await mineBlocks(2);

      expect(await governor.state(proposalId))
        .to.equal(ProposalState.Active);
    });

    // TC-19: Defeated — quorum not reached
    it("TC-19: state = Defeated if quorum not reached", async function () {
      const { governor, token, proposer } = await deploy();

      const { proposalId } = await setupProposal(governor, proposer, token);

      await mineBlocks(2);

      // don't cast any votes - nobody votes - quorum not reached
      // skip votingPeriod
      await mineBlocks(50);

      expect(await governor.state(proposalId))
        .to.equal(ProposalState.Defeated);
    });

    // TC-20: Defeated — majority Against
    it("TC-20: state = Defeated if majority Against", async function () {
      const { governor, token, proposer, voter1, voter2 } = await deploy();

      const { proposalId } = await setupProposal(governor, proposer, token);

      // skip votingDelay
      await mineBlocks(1);

      // voter1 votes For (100,000 tokens)
      await governor.connect(voter1).castVote(proposalId, 1);

      // voter2 votes Against (200,000 tokens) -> majority Against
      await governor.connect(voter2).castVote(proposalId, 0);

      // skip votingPeriod
      await mineBlocks(50);

      expect(await governor.state(proposalId))
        .to.equal(ProposalState.Defeated);
    });

    // TC-21: Succeeded
    it("TC-21: state = Succeeded if quorum + majority For", async function () {
      const { governor, token, proposer, voter1, voter2 } = await deploy();

      // transfer enough tokens to owner for quorum
      const { proposalId } = await setupProposal(governor, proposer, token);

      // skip votingDelay
      await mineBlocks(1);

      // voter1 votes For (100,000 tokens)
      await governor.connect(voter1).castVote(proposalId, 1);

      // voter2 votes For (200,000 tokens)
      // total For = 300,000 > 4% of 1,000,000 = 40,000 -> quorum reached
      await governor.connect(voter2).castVote(proposalId, 1);

      // skip votingPeriod
      await mineBlocks(50);

      expect(await governor.state(proposalId))
        .to.equal(ProposalState.Succeeded);
    });

    // TC-22: Executed
    it("TC-22: state = Executed after execute()", async function () {
      const { governor, token, owner, proposer, voter1, voter2 } =
        await deploy();

      // mint tokens to governor so it can execute the transfer
      await token.mint(await governor.getAddress(), 200n * 10n ** 18n);

      const { proposalId, targets, values, calldatas, description } =
        await setupProposal(governor, proposer, token);

      await mineBlocks(2);

      // verify quorum needed
      const snapshotBlock = await governor.proposalSnapshot(proposalId);
      const quorumNeeded = await governor.quorum(snapshotBlock);

      await governor.connect(voter1).castVote(proposalId, 1);
      await governor.connect(voter2).castVote(proposalId, 1);

      await mineBlocks(50);

      // verify quorum reached
      const { forVotes } = await governor.proposalVotes(proposalId);
      expect(forVotes).to.be.gte(quorumNeeded);

      // verify Succeeded
      expect(await governor.state(proposalId))
        .to.equal(ProposalState.Succeeded);

      // execute
      await governor.execute(
        targets,
        values,
        calldatas,
        ethers.id(description)
      );

      expect(await governor.state(proposalId))
        .to.equal(ProposalState.Executed);
    });

    // TC-23: Nonexistent proposal
    it("TC-23: non-existent proposalId -> GovernorNonexistentProposal", async function () {
      const { governor } = await deploy();

      const fakeProposalId = 123456789n;

      await expect(governor.state(fakeProposalId))
        .to.be.revertedWithCustomError(
          governor,
          "GovernorNonexistentProposal"
        );
    });

  });


  // ─────────────────────────────────────────────────────────
  // 4. VOTING
  // ─────────────────────────────────────────────────────────
  describe("Voting", function () {

    // ─── helper: setup active proposal ────────────────────
    async function setupActiveProposal(
      governor: any,
      proposer: any,
      token: any
    ) {
      const { proposalId, targets, values, calldatas, description } =
        await setupProposal(governor, proposer, token);

      // skip votingDelay - Active
      await mineBlocks(2);

      return { proposalId, targets, values, calldatas, description };
    }

    // Happy path
    it("TC-24: castVote For during Active - recorded correctly", async function () {
      const { governor, token, proposer, voter1 } = await deploy();

      const { proposalId } = await setupActiveProposal(
        governor, proposer, token
      );

      await governor.connect(voter1).castVote(proposalId, 1);

      const { forVotes } = await governor.proposalVotes(proposalId);
      expect(forVotes).to.equal(100000n * 10n ** 18n);
    });


    it("TC-25: castVote Against during Active -> recorded correctly", async function () {
      const { governor, token, proposer, voter1 } = await deploy();

      const { proposalId } = await setupActiveProposal(
        governor, proposer, token
      );

      await governor.connect(voter1).castVote(proposalId, 0);

      const { againstVotes } = await governor.proposalVotes(proposalId);
      expect(againstVotes).to.equal(100000n * 10n ** 18n);
    });

    it("TC-26: castVote Abstain during Active -> recorded correctly", async function () {
      const { governor, token, proposer, voter1 } = await deploy();

      const { proposalId } = await setupActiveProposal(
        governor, proposer, token
      );

      await governor.connect(voter1).castVote(proposalId, 2);

      const { abstainVotes } = await governor.proposalVotes(proposalId);
      expect(abstainVotes).to.equal(100000n * 10n ** 18n);
    });

    it("TC-27: vote weight = voting power at snapshot block", async function () {
      const { governor, token, proposer, voter1 } = await deploy();

      const { proposalId } = await setupProposal(
        governor, proposer, token
      );

      // get snapshot block
      const snapshotBlock = await governor.proposalSnapshot(proposalId);

      await mineBlocks(2);

      // voter1 voting power at snapshot
      const expectedWeight = await token.getPastVotes(
        voter1.address,
        snapshotBlock
      );
      console.log(`Expected weight at snapshot: ${expectedWeight}`);
      // skip votingDelay
      await mineBlocks(2);

      // mint more tokens AFTER snapshot — should not affect vote weight
      await token.mint(voter1.address, 999999n * 10n ** 18n);

      await governor.connect(voter1).castVote(proposalId, 1);

      const { forVotes } = await governor.proposalVotes(proposalId);
      console.log(`Actual forVotes recorded: ${forVotes}`);

      // forVotes should equal snapshot weight, not current balance
      expect(forVotes).to.equal(expectedWeight);
    });

    // Revert cases
    it("TC-28: vote during Pending -> GovernorUnexpectedProposalState", async function () {
      const { governor, token, proposer, voter1 } = await deploy();

      const { proposalId } = await setupProposal(
        governor, proposer, token
      );

      // don't mine blocks — still Pending
      expect(await governor.state(proposalId))
        .to.equal(ProposalState.Pending);

      await expect(
        governor.connect(voter1).castVote(proposalId, 1)
      ).to.be.revertedWithCustomError(
        governor,
        "GovernorUnexpectedProposalState"
      );
    });

    it("TC-29: vote after deadline -> GovernorUnexpectedProposalState", async function () {
      const { governor, token, proposer, voter1 } = await deploy();

      const { proposalId } = await setupActiveProposal(
        governor, proposer, token
      );

      // skip entire votingPeriod
      await mineBlocks(50);

      // voting period is now over
      await expect(
        governor.connect(voter1).castVote(proposalId, 1)
      ).to.be.revertedWithCustomError(
        governor,
        "GovernorUnexpectedProposalState"
      );
    });

    it("TC-30: vote twice -> GovernorAlreadyCastVote", async function () {
      const { governor, token, proposer, voter1 } = await deploy();

      const { proposalId } = await setupActiveProposal(
        governor, proposer, token
      );

      // first vote — succeeds
      await governor.connect(voter1).castVote(proposalId, 1);

      // second vote — reverts
      await expect(
        governor.connect(voter1).castVote(proposalId, 0)
      ).to.be.revertedWithCustomError(
        governor,
        "GovernorAlreadyCastVote"
      );
    });

    // Edge cases
    it("TC-31: vote with 0 voting power -> weight = 0", async function () {
      const { governor, token, proposer } = await deploy();

      const { proposalId } = await setupActiveProposal(
        governor, proposer, token
      );

      // proposer has 0 delegated votes
      await governor.connect(proposer).castVote(proposalId, 1);

      const { forVotes } = await governor.proposalVotes(proposalId);
      expect(forVotes).to.equal(0n);
    });

    it("TC-32: hasVoted() = true after casting vote", async function () {
      const { governor, token, proposer, voter1 } = await deploy();

      const { proposalId } = await setupActiveProposal(
        governor, proposer, token
      );

      // before voting
      expect(await governor.hasVoted(proposalId, voter1.address))
        .to.equal(false);

      await governor.connect(voter1).castVote(proposalId, 1);

      // after voting
      expect(await governor.hasVoted(proposalId, voter1.address))
        .to.equal(true);
    });

  });

  // ─────────────────────────────────────────────────────────
  // 5. QUORUM
  // ─────────────────────────────────────────────────────────
  describe("Quorum", function () {

    // ─── helper: get quorum needed for a proposal ─────────
    async function getQuorumNeeded(governor: any, proposalId: any) {
      const snapshotBlock = await governor.proposalSnapshot(proposalId);
      return governor.quorum(snapshotBlock);
    }

    // Happy path
    it("TC-33: exactly at quorum - quorum reached - Succeeded", async function () {
      const { governor, token, proposer, voter1 } = await deploy();

      // voter1 has 100,000 tokens = 10% of supply
      // quorum = 4% = 40,000 tokens
      // 100,000 >= 40,000 -> quorum reached

      const { proposalId } = await setupProposal(governor, proposer, token);
      await mineBlocks(2);

      const quorumNeeded = await getQuorumNeeded(governor, proposalId);
      console.log("Quorum needed:", quorumNeeded.toString());
      console.log("voter1 votes:", (100000n * 10n ** 18n).toString());

      // voter1 votes For — exactly above quorum
      await governor.connect(voter1).castVote(proposalId, 1);

      await mineBlocks(50);

      const { forVotes } = await governor.proposalVotes(proposalId);
      expect(forVotes).to.be.gte(quorumNeeded);
      expect(await governor.state(proposalId))
        .to.equal(ProposalState.Succeeded);
    });

    it("TC-34: one vote above quorum -> quorum reached -> Succeeded", async function () {
      const { governor, token, proposer, voter1, voter2 } = await deploy();

      const { proposalId } = await setupProposal(governor, proposer, token);
      await mineBlocks(2);

      const quorumNeeded = await getQuorumNeeded(governor, proposalId);

      // voter1 + voter2 vote For -> well above quorum
      await governor.connect(voter1).castVote(proposalId, 1);
      await governor.connect(voter2).castVote(proposalId, 1);

      await mineBlocks(50);

      const { forVotes } = await governor.proposalVotes(proposalId);
      expect(forVotes).to.be.gte(quorumNeeded);
      expect(await governor.state(proposalId))
        .to.equal(ProposalState.Succeeded);
    });

    // Revert cases
    it("TC-35: one vote below quorum -> quorum not reached -> Defeated", async function () {
      const { governor, token, owner, proposer } = await deploy();

      // transfer almost all tokens away so owner has very few
      const ownerBalance = await token.balanceOf(owner.address);
      await token.transfer(proposer.address, ownerBalance - 1n);

      // delegate owner's remaining 1 token
      await token.delegate(owner.address);

      const { proposalId } = await setupProposal(governor, proposer, token);
      await mineBlocks(2);

      const quorumNeeded = await getQuorumNeeded(governor, proposalId);

      // owner votes For with only 1 token — far below quorum
      await governor.connect(owner).castVote(proposalId, 1);

      await mineBlocks(50);

      const { forVotes } = await governor.proposalVotes(proposalId);
      console.log("Quorum needed:", quorumNeeded.toString());
      console.log("For votes:", forVotes.toString());

      expect(forVotes).to.be.lt(quorumNeeded);
      expect(await governor.state(proposalId))
        .to.equal(ProposalState.Defeated);
    });

    // Edge cases
    it("TC-36: only Against votes -> quorum not reached -> Defeated", async function () {
      const { governor, token, proposer, voter1, voter2 } = await deploy();

      const { proposalId } = await setupProposal(governor, proposer, token);
      await mineBlocks(2);

      const quorumNeeded = await getQuorumNeeded(governor, proposalId);

      // both vote Against — Against does NOT count toward quorum
      await governor.connect(voter1).castVote(proposalId, 0);
      await governor.connect(voter2).castVote(proposalId, 0);

      await mineBlocks(50);

      const { forVotes, againstVotes } = await governor.proposalVotes(proposalId);
      console.log("Quorum needed:", quorumNeeded.toString());
      console.log("Against votes:", againstVotes.toString());
      console.log("For votes:", forVotes.toString());

      // Against votes don't count -> forVotes = 0 -> quorum not reached
      expect(forVotes).to.equal(0n);
      expect(await governor.state(proposalId))
        .to.equal(ProposalState.Defeated);
    });

    it("TC-37: only Abstain votes -> quorum not reached -> Defeated", async function () {
      const { governor, token, proposer, voter1, voter2 } = await deploy();

      const { proposalId } = await setupProposal(governor, proposer, token);
      await mineBlocks(2);

      const quorumNeeded = await getQuorumNeeded(governor, proposalId);

      // both abstain — Abstain does NOT count toward quorum
      await governor.connect(voter1).castVote(proposalId, 2);
      await governor.connect(voter2).castVote(proposalId, 2);

      await mineBlocks(50);

      const { forVotes, abstainVotes } = await governor.proposalVotes(proposalId);
      console.log("Quorum needed:", quorumNeeded.toString());
      console.log("Abstain votes:", abstainVotes.toString());
      console.log("For votes:", forVotes.toString());

      // Abstain votes don't count -> forVotes = 0 -> quorum not reached
      expect(forVotes).to.equal(0n);
      expect(await governor.state(proposalId))
        .to.equal(ProposalState.Defeated);
    });

    it("TC-38: For + Against -> quorum reached by For alone -> Defeated", async function () {
      const { governor, token, proposer, voter1, voter2 } = await deploy();

      const { proposalId } = await setupProposal(governor, proposer, token);
      await mineBlocks(2);

      const quorumNeeded = await getQuorumNeeded(governor, proposalId);

      // voter1 votes For  (100,000) -> quorum reached ✅
      await governor.connect(voter1).castVote(proposalId, 1);

      // voter2 votes Against (200,000) -> majority Against ❌
      await governor.connect(voter2).castVote(proposalId, 0);

      await mineBlocks(50);

      const { forVotes, againstVotes } = await governor.proposalVotes(proposalId);
      console.log("Quorum needed:", quorumNeeded.toString());
      console.log("For votes:", forVotes.toString());
      console.log("Against votes:", againstVotes.toString());

      // quorum reached by For votes alone ✅
      expect(forVotes).to.be.gte(quorumNeeded);

      // but majority is Against -> Defeated
      expect(againstVotes).to.be.gt(forVotes);
      expect(await governor.state(proposalId))
        .to.equal(ProposalState.Defeated);
    });


    // ─────────────────────────────────────────────────────────
    // 6. EXECUTION
    // ─────────────────────────────────────────────────────────
    describe("Execution", function () {

      // ─── helper: setup succeeded proposal ─────────────────
      async function setupSucceededProposal(
        governor: any,
        token: any,
        proposer: any,
        voter1: any,
        voter2: any
      ) {
        // mint tokens to governor for execution
        await token.mint(await governor.getAddress(), 200n * 10n ** 18n);

        const proposal = await setupProposal(governor, proposer, token);

        // skip votingDelay
        await mineBlocks(2);

        // vote For with enough tokens for quorum
        await governor.connect(voter1).castVote(proposal.proposalId, 1);
        await governor.connect(voter2).castVote(proposal.proposalId, 1);

        // skip votingPeriod
        await mineBlocks(50);

        return proposal;
      }

      // Happy path
      it("TC-39: execute Succeeded proposal - state = Executed", async function () {
        const { governor, token, proposer, voter1, voter2 } = await deploy();

        const { proposalId, targets, values, calldatas, description } =
          await setupSucceededProposal(governor, token, proposer, voter1, voter2);

        expect(await governor.state(proposalId))
          .to.equal(ProposalState.Succeeded);

        await governor.execute(
          targets, values, calldatas, ethers.id(description)
        );

        expect(await governor.state(proposalId))
          .to.equal(ProposalState.Executed);
      });

      it("TC-40: proposal action executed correctly", async function () {
        const { governor, token, proposer, voter1, voter2 } = await deploy();

        const { proposalId, targets, values, calldatas, description } =
          await setupSucceededProposal(governor, token, proposer, voter1, voter2);

        const proposerBalanceBefore = await token.balanceOf(proposer.address);

        await governor.execute(
          targets, values, calldatas, ethers.id(description)
        );

        // verify 100 tokens transferred to proposer
        expect(await token.balanceOf(proposer.address))
          .to.equal(proposerBalanceBefore + 100n * 10n ** 18n);
      });

      // Revert cases
      it("TC-41: execute Defeated proposal -> GovernorUnexpectedProposalState", async function () {
        const { governor, token, proposer } = await deploy();

        const { proposalId, targets, values, calldatas, description } =
          await setupProposal(governor, proposer, token);

        // skip votingDelay + votingPeriod without voting -> Defeated
        await mineBlocks(52);

        expect(await governor.state(proposalId))
          .to.equal(ProposalState.Defeated);

        await expect(
          governor.execute(targets, values, calldatas, ethers.id(description))
        ).to.be.revertedWithCustomError(
          governor, "GovernorUnexpectedProposalState"
        );
      });

      it("TC-42: execute Pending proposal -> GovernorUnexpectedProposalState", async function () {
        const { governor, token, proposer } = await deploy();

        const { proposalId, targets, values, calldatas, description } =
          await setupProposal(governor, proposer, token);

        expect(await governor.state(proposalId))
          .to.equal(ProposalState.Pending);

        await expect(
          governor.execute(targets, values, calldatas, ethers.id(description))
        ).to.be.revertedWithCustomError(
          governor, "GovernorUnexpectedProposalState"
        );
      });

      it("TC-43: execute Active proposal -> GovernorUnexpectedProposalState", async function () {
        const { governor, token, proposer } = await deploy();

        const { proposalId, targets, values, calldatas, description } =
          await setupProposal(governor, proposer, token);

        await mineBlocks(2);

        expect(await governor.state(proposalId))
          .to.equal(ProposalState.Active);

        await expect(
          governor.execute(targets, values, calldatas, ethers.id(description))
        ).to.be.revertedWithCustomError(
          governor, "GovernorUnexpectedProposalState"
        );
      });

      it("TC-44: execute already executed proposal -> GovernorUnexpectedProposalState", async function () {
        const { governor, token, proposer, voter1, voter2 } = await deploy();

        const { proposalId, targets, values, calldatas, description } =
          await setupSucceededProposal(governor, token, proposer, voter1, voter2);

        // first execution -> succeeds
        await governor.execute(
          targets, values, calldatas, ethers.id(description)
        );

        // second execution -> reverts
        await expect(
          governor.execute(targets, values, calldatas, ethers.id(description))
        ).to.be.revertedWithCustomError(
          governor, "GovernorUnexpectedProposalState"
        );
      });

    });

    // ─────────────────────────────────────────────────────────
    // 7. CANCELLATION
    // ─────────────────────────────────────────────────────────
    describe("Cancellation", function () {

      // Happy path
      it("TC-45: proposer cancels during Pending -> state = Canceled", async function () {
        const { governor, token, proposer } = await deploy();

        const { proposalId, targets, values, calldatas, description } =
          await setupProposal(governor, proposer, token);

        expect(await governor.state(proposalId))
          .to.equal(ProposalState.Pending);

        await governor.connect(proposer).cancel(
          targets, values, calldatas, ethers.id(description)
        );

        expect(await governor.state(proposalId))
          .to.equal(ProposalState.Canceled);
      });

      it("TC-48: ProposalCanceled event emitted on cancel", async function () {
        const { governor, token, proposer } = await deploy();

        const { proposalId, targets, values, calldatas, description } =
          await setupProposal(governor, proposer, token);

        await expect(
          governor.connect(proposer).cancel(
            targets, values, calldatas, ethers.id(description)
          )
        ).to.emit(governor, "ProposalCanceled")
          .withArgs(proposalId);
      });

      // Revert cases
      it("TC-46: non-proposer cancels -> GovernorUnableToCancel", async function () {
        const { governor, token, proposer, voter1 } = await deploy();

        const { proposalId, targets, values, calldatas, description } =
          await setupProposal(governor, proposer, token);

        await expect(
          governor.connect(voter1).cancel(
            targets, values, calldatas, ethers.id(description)
          )
        ).to.be.revertedWithCustomError(
          governor, "GovernorUnableToCancel"
        );
      });

      it("TC-47: cancel Active proposal -> GovernorUnableToCancel", async function () {
        const { governor, token, proposer } = await deploy();

        const { proposalId, targets, values, calldatas, description } =
          await setupProposal(governor, proposer, token);

        // skip votingDelay -> Active
        await mineBlocks(2);

        expect(await governor.state(proposalId))
          .to.equal(ProposalState.Active);

        await expect(
          governor.connect(proposer).cancel(
            targets, values, calldatas, ethers.id(description)
          )
        ).to.be.revertedWithCustomError(
          governor, "GovernorUnableToCancel"
        );
      });

    });

  });


  // ─────────────────────────────────────────────────────────
  // 8. EDGE CASES
  // ─────────────────────────────────────────────────────────
  describe("Edge Cases", function () {

    it("TC-49: tokens bought after snapshot -> no extra votes", async function () {
      const { governor, token, proposer, voter1 } = await deploy();

      const { proposalId } = await setupProposal(governor, proposer, token);

      // get snapshot block
      const snapshotBlock = await governor.proposalSnapshot(proposalId);

      // skip votingDelay
      await mineBlocks(2);

      // mint MORE tokens AFTER snapshot
      await token.mint(voter1.address, 999999n * 10n ** 18n);

      // vote — weight should be based on snapshot, not current balance
      await governor.connect(voter1).castVote(proposalId, 1);

      const { forVotes } = await governor.proposalVotes(proposalId);
      const snapshotWeight = await token.getPastVotes(voter1.address, snapshotBlock);

      // forVotes should equal snapshot weight, not inflated current balance
      expect(forVotes).to.equal(snapshotWeight);
    });

    it("TC-50: delegate after proposal -> no effect on this proposal", async function () {

      const { governor, token, proposer, voter1, carol } = await deploy();

      const { proposalId } = await setupProposal(governor, proposer, token);

      // skip votingDelay
      await mineBlocks(2);

      // carol delegates to voter1 AFTER snapshot -> should have no effect
      await token.transfer(carol.address, 500000n * 10n ** 18n);
      await token.connect(carol).delegate(voter1.address);

      const snapshotBlock = await governor.proposalSnapshot(proposalId);
      const snapshotWeight = await token.getPastVotes(voter1.address, snapshotBlock);

      await governor.connect(voter1).castVote(proposalId, 1);

      const { forVotes } = await governor.proposalVotes(proposalId);

      // forVotes = snapshot weight only, carol's delegation doesn't count
      expect(forVotes).to.equal(snapshotWeight);
    });

    it("TC-51: propose with 0 tokens -> succeeds (threshold=0)", async function () {
      const { governor, token, proposer } = await deploy();

      // proposer has 0 tokens
      expect(await token.balanceOf(proposer.address)).to.equal(0n);

      const { proposalId } = await setupProposal(governor, proposer, token);

      expect(proposalId).to.not.be.undefined;
      expect(await governor.state(proposalId))
        .to.equal(ProposalState.Pending);
    });

    it("TC-52: vote with 0 voting power -> records 0 weight", async function () {
      const { governor, token, proposer } = await deploy();

      const { proposalId } = await setupProposal(governor, proposer, token);

      await mineBlocks(2);

      // proposer has 0 delegated votes
      await governor.connect(proposer).castVote(proposalId, 1);

      const { forVotes } = await governor.proposalVotes(proposalId);
      expect(forVotes).to.equal(0n);
    });

    it("TC-53: last block of voting period -> vote still valid", async function () {
      const { governor, token, proposer, voter1 } = await deploy();

      const { proposalId } = await setupProposal(governor, proposer, token);

      // skip votingDelay (1 block) -> Active
      await mineBlocks(2);

      // get exact deadline
      const deadline = await governor.proposalDeadline(proposalId);
      const currentBlock = await ethers.provider.getBlockNumber();

      // mine blocks until ONE block before deadline
      const blocksToMine = Number(deadline) - currentBlock - 1;
      if (blocksToMine > 0) await mineBlocks(blocksToMine);

      // verify still Active
      expect(await governor.state(proposalId))
        .to.equal(ProposalState.Active);

      // vote on last valid block -> should succeed
      await governor.connect(voter1).castVote(proposalId, 1);

      const { forVotes } = await governor.proposalVotes(proposalId);
      expect(forVotes).to.equal(100000n * 10n ** 18n);
    });


    // ─────────────────────────────────────────────────────────
    // 9. EVENTS
    // ─────────────────────────────────────────────────────────
    describe("Events", function () {

      it("TC-54: ProposalCreated event emitted on propose()", async function () {
        const { governor, token, proposer } = await deploy();

        const targets = [await token.getAddress()];
        const values = [0];
        const calldatas = [
          token.interface.encodeFunctionData("transfer", [
            proposer.address,
            100n * 10n ** 18n,
          ]),
        ];
        const description = "Proposal #1: transfer tokens";

        await expect(
          governor.connect(proposer).propose(
            targets, values, calldatas, description
          )
        ).to.emit(governor, "ProposalCreated");
      });

      it("TC-55: VoteCast event emitted on castVote()", async function () {
        const { governor, token, proposer, voter1 } = await deploy();

        const { proposalId } = await setupProposal(governor, proposer, token);
        await mineBlocks(2);

        await expect(
          governor.connect(voter1).castVote(proposalId, 1)
        ).to.emit(governor, "VoteCast")
          .withArgs(
            voter1.address,
            proposalId,
            1,
            100000n * 10n ** 18n,
            ""
          );
      });

      it("TC-56: ProposalExecuted event emitted on execute()", async function () {
        const { governor, token, proposer, voter1, voter2 } = await deploy();

        await token.mint(await governor.getAddress(), 200n * 10n ** 18n);

        const { proposalId, targets, values, calldatas, description } =
          await setupProposal(governor, proposer, token);

        await mineBlocks(2);

        await governor.connect(voter1).castVote(proposalId, 1);
        await governor.connect(voter2).castVote(proposalId, 1);

        await mineBlocks(50);

        await expect(
          governor.execute(targets, values, calldatas, ethers.id(description))
        ).to.emit(governor, "ProposalExecuted")
          .withArgs(proposalId);
      });

      it("TC-57: ProposalCanceled event emitted on cancel()", async function () {
        const { governor, token, proposer } = await deploy();

        const { proposalId, targets, values, calldatas, description } =
          await setupProposal(governor, proposer, token);

        await expect(
          governor.connect(proposer).cancel(
            targets, values, calldatas, ethers.id(description)
          )
        ).to.emit(governor, "ProposalCanceled")
          .withArgs(proposalId);
      });

    });

  });

});