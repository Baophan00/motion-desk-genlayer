# MotionDesk

A governance motion starts as prose. Prose is where the usual failures live: a motion that asks for two things at once, a target that is not an address, a value that is not a number, a summary that promises more than the action does. MotionDesk does not execute the prose and does not trust it. It reads the prose once, by consensus, parses the reading into a closed set of fields, and lets the voters decide on the parsed action rather than on the paragraph.

## How a motion runs

```
submit_motion   the author writes the body in prose, fixes the vote window and the timelock
structure       one consensus round reads the prose into PAY | CALL | TEXT
delegate        an address hands its vote to another; an empty string takes it back
vote            yes | no | abstain, recorded under the resolved identity; a revote overwrites
tally           after the window closes: at least 3 identities and yes > no
execute         after the timelock expires, once, by anyone
```

A motion is `draft` until it is structured, `voting` while the window is open, then `passed` or `failed` at the tally, and `executed` after the timelock. A reading the desk refuses leaves the motion in `needs_revision` with a reason the author can read and fix.

## The interesting part

**The model is asked for an action, not for permission.** One consensus round reads the body and returns `action_type`, `target`, `value`, `params`, `summary`. The parser accepts only `PAY`, `CALL` or `TEXT`; a target that is empty or `0x` plus exactly 40 hex characters; a value that is a whole number of zero or more; params that are an object of strings serialised under 2,000 characters; and a summary under 280 characters. Nothing else survives. The model cannot set the window, the quorum, the delegations or the timelock, and it cannot make a motion pass.

**A refused reading is a result, not a crash.** When the validators return broken JSON, an unknown action type, a bad target or an ambiguous reading, the contract stores `needs_revision` and a reason, and returns. The transaction does not revert: the author has to see why the motion was refused, and `revise` sends it back to `draft` for another round.

**Ambiguity fails closed.** The comparative principle requires both answers to agree on the action type, the target, the value and the params; the wording of the summary is free. If either answer flags `ambiguous`, the resolved answer is ambiguous, and an ambiguous reading is refused rather than guessed at.

**Votes are counted by resolved identity.** `delegate(to)` records that an address votes as another. `vote` resolves the sender through the delegation chain — at most five hops, and a cycle or a longer chain falls back to the address that actually sent the transaction — and records the choice under that identity. Two addresses that resolve to the same identity are one vote, and a revote overwrites the choice and recounts the tallies.

**The tally is integer arithmetic.** Turnout is the number of choices stored, quorum is 3, and a motion passes only when turnout reaches the quorum and yes is strictly greater than no. Abstentions count toward turnout and toward nothing else.

**Passing is not executing.** `tally` writes `passed`; `execute` refuses until the timelock has expired, writes `executed` with a timestamp, and refuses a second call. The window and the timelock are fixed at submission, in seconds, each between 1 second and 30 days.

**Nothing here moves funds.** The contract settles what the motion says and when it may be acted on. A treasury keeps the keys and does the paying; `PAY` is a decision, not a transfer.

## API

| Function | Kind | Who may call | What it does |
| --- | --- | --- | --- |
| `submit_motion(body, vote_window, timelock)` | write | anyone | Writes a `draft` motion. Body 1–4,000 characters; windows 1 second to 30 days. Ids count from 1. |
| `revise(motion_id, body)` | write | the author | Replaces the body of a `draft` or `needs_revision` motion and clears the reason. |
| `structure(motion_id)` | write | anyone | One consensus round over the body. Fills the action and opens the vote, or stores `needs_revision` and a reason. |
| `delegate(to)` | write | anyone | Points the sender's vote at `to`, or at nobody when `to` is empty. |
| `vote(motion_id, choice)` | write | anyone, while the window is open | Records `yes`, `no` or `abstain` under the resolved identity and recounts. |
| `tally(motion_id)` | write | anyone, after the window | Refuses before the window closes; writes `passed` or `failed`. |
| `execute(motion_id)` | write | anyone | Refuses unless the motion is `passed` and the timelock has expired; writes `executed` once. |
| `get_motion(motion_id)` | view | anyone | The whole motion: body, parsed action, status, reason, windows, counters. |
| `get_vote(motion_id, who)` | view | anyone | The raw choice stored under that address, empty if it never voted. |
| `identity_of(who)` | view | anyone | The address `who` votes as, after following the delegation chain. |
| `resolve(who)` | view | anyone | The same chain walk, exposed on its own. |
| `list_motions(offset, limit)` | view | anyone | Newest first, pageable. |
| `stats()` | view | anyone | `{motions, voting, passed, failed, executed, votes}`. |

## Layout

```
contracts/motion_desk.py          the contract
tests/direct/test_motion_desk.py  33 direct-mode tests in 7 classes
tests/direct/test_method_signature.py  regression: every contract method takes self first
scripts/deploy_studionet.js       deploy with genlayer-js and the fee profile
scripts/guard_check.js            live regression for delegated ballot ownership
scripts/e2e_studionet.js          one motion end to end: structure, vote, tally, execute
```

## Live

- Contract (Studio Network): `0xFaE70b1d4E4ab26f17a18b2Cd5B0FC80a9D684EB`
- Explorer: https://explorer-studio.genlayer.com/address/0xFaE70b1d4E4ab26f17a18b2Cd5B0FC80a9D684EB
- Deploy tx: `0x090a69fda9c762b6847e372f8a68a687528bda2b21389998d6ab30cd3654baf8`

## One motion on the previous deployment

The run below was captured on the earlier deployment `0x2fA53470b3C61Cf8B0707e081457cF5112d2f2DE`. The corrected deployment changes voting and delegation only; the motion path below is unchanged.

The body is prose, and it is the only thing the model sees:

> Pay 250 credits to the gardener at 0x1234567890AbCdEf1234567890aBcDeF12345678 for the spring work on the common garden: soil, seeds and the two benches.

The vote window is 300 seconds and the timelock 120 seconds, so the whole run is real time: the script sleeps through both waits.

| what | transaction |
| --- | --- |
| deploy `0x2fA53470b3C61Cf8B0707e081457cF5112d2f2DE` | `0xf471b002da836f66123c4085c28146e32ecdc5d5ac18220c7ca3565e86c4e232` |
| `submit_motion` — prose, window 300s, timelock 120s | `0xc256ae650058efc4827f36e56d362ef25942cb911b3f26a42bb5427c7a1e9559` |
| `structure` — one consensus round, PAY 250 to the gardener | `0x854dca413a39e9314b8c3ff187135361e044202302723c3a22d98cecc43a949c` |
| `tally` before the window — refused | `0xdefab63956981e86ca6efbc8cb357887129257b6e5fa42021b85c8b7de92ce39` |
| `vote` yes — voter a | `0x1bdcde24a1a224d1dc6a4be9c717328a5cda5c92fb63e4af69848936fbc3702f` |
| `vote` yes — voter b | `0x3f294e78580031f07e01c850bae0544c7ab2b32a4e8a5438ef5cc43bcce40d59` |
| `vote` yes — voter c | `0x625a0ae9151d22dceac02a30a52d3414f778cbe86a628635a2e70b9b01ee7873` |
| `tally` after the window — passed, 3 of 3 yes | `0x1bd4911377e1406c3318f468bceb0b5b0dc6344cd8276c55bbbbb472679ea1c0` |
| `execute` before the timelock — refused | `0x9900b8d7697128645eb946c3910614396bbd3b0502307fadd882313c5a62d3eb` |
| `vote` after the window — refused | `0x88f7fb219ef612da5ef05952431618d950ce73d8fc414ba42fc5701f5c4cb1e5` |
| `execute` after the timelock — executed | `0x13cd75a7d614858a3d1173068a98bc6b1250f13756214be214308b9eb2695bad` |
| `execute` a second time — refused | `0x6fda0bb315f213e4130377a995c4ef83d2b87fefec974e3d8684bba1583e23c8` |

The parsed action, as written by the contract:

```
action_type  PAY
target       0x1234567890AbCdEf1234567890aBcDeF12345678
value        250
summary      Pay 250 credits to the gardener for spring work on the common garden, including soil, seeds and two benches.
```

## Tests

```
env -u PYTHONPATH -u VIRTUAL_ENV -u PYTHONHOME uv run --python 3.13 \
  --with pytest --with genlayer-test pytest tests/direct -q
```

34 direct-mode tests. The bodies and the model are mocked; the contract is not, and time is moved with `direct_vm.warp()`. They cover the draft and its bounds, the reading into a PAY and a CALL action, an unknown action type, broken JSON, an ambiguous reading that fails closed, a bad target, a negative value and an over-long summary, revising a refused motion and the author-only rule, structuring twice, the three choices and their counters, a revote that flips them, a vote after the window, a vote outside the voting phase, a delegate's sole ballot, a delegator that cannot overwrite the delegate, a delegation change that clears the sender's old ballot, address-case normalization, a cycle and an over-long chain, tallying below the quorum, a yes majority, yes level with no, tallying early and twice, executing before the timelock, executing once after it, a failed motion that cannot be executed, and the views, plus an AST regression test that rejects any contract method without `self` first.
