// Runs the built program in LiteSVM, a Solana runtime on your own machine.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  AccountRole, appendTransactionMessageInstruction, createTransactionMessage, generateKeyPairSigner, lamports, pipe,
  setTransactionMessageFeePayerSigner, signTransactionMessageWithSigners,
} from "@solana/kit";
import { FailedTransactionMetadata, LiteSVM } from "litesvm";

const SYSTEM = { address: "11111111111111111111111111111111", role: AccountRole.READONLY };
const [NOT_SIGNED, NOT_OWNER, TOO_EARLY, TOO_MUCH] = [10, 11, 12, 13];
const IN_USE = 0;
const OPENS = 2_000_000_000n;

const svm = new LiteSVM();
const [program, payer, owner, thief, jar] = await Promise.all([1, 2, 3, 4, 5].map(() => generateKeyPairSigner()));
svm.addProgramFromFile(program.address, "target/deploy/jar.so");
for (const who of [payer, owner, thief]) svm.airdrop(who.address, lamports(10_000_000_000n));

const signs = (who) => ({ address: who.address, role: AccountRole.WRITABLE_SIGNER, signer: who });
const plain = (who) => ({ address: who.address, role: AccountRole.WRITABLE });

/** Calls the program. Returns "ok", or the error code. 0 can be an error: Solana uses it for "already in use". */
async function call(tag, accounts, number) {
  const data = new Uint8Array(9);
  data[0] = tag;
  new DataView(data.buffer).setBigUint64(1, number, true);
  svm.expireBlockhash();
  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(payer, m),
    (m) => svm.setTransactionMessageLifetimeUsingLatestBlockhash(m),
    (m) => appendTransactionMessageInstruction({ programAddress: program.address, accounts, data }, m),
  );
  const result = svm.sendTransaction(await signTransactionMessageWithSigners(message));
  return result instanceof FailedTransactionMetadata ? result.err().err().code : "ok";
}
const open = (who = owner) => call(0, [signs(who), signs(jar), SYSTEM], OPENS);
const put = (amount) => call(1, [signs(owner), plain(jar), SYSTEM], amount);
const take = (amount, who = signs(owner)) => call(2, [who, plain(jar)], amount);

function setTime(time) {
  const clock = svm.getClock();
  clock.unixTimestamp = time;
  svm.setClock(clock);
}

setTime(OPENS - 1n);
assert.equal(await open(), "ok");
const rent = svm.getBalance(jar.address);

test("stays shut until its day", async () => {
  assert.equal(await put(5_000n), "ok");
  setTime(OPENS - 1n);
  assert.equal(await take(1n), TOO_EARLY);
  setTime(OPENS);
  assert.equal(await take(2_000n), "ok");
  assert.equal(svm.getBalance(jar.address), rent + 3_000n);
});

test("refuses thieves", async () => {
  setTime(OPENS);
  assert.equal(await take(1n, signs(thief)), NOT_OWNER);
  assert.equal(await take(1n, plain(owner)), NOT_SIGNED);
  assert.equal(await take(3_001n), TOO_MUCH);
  assert.equal(await open(thief), IN_USE);
  assert.equal(svm.getBalance(jar.address), rent + 3_000n);
  assert.equal(await take(3_000n), "ok", "it still belongs to its owner");
});
