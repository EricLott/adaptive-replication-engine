import assert from "node:assert/strict";
import { mkdtemp, readdir, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { runComparison } from "./engine.mjs";

const cli = process.env.ARE_CLI;

test("only an integer endpoint in the supported range can start a test", async () => {
  for (const endpoint of [44, 50, -1, 46.5, "49", undefined, null, {}, [47], true, NaN, Infinity])
    await assert.rejects(runComparison({ cli, endpoint }), RangeError);
  await assert.rejects(runComparison({ cli: "are", endpoint: 49 }), /absolute path/);
  await assert.rejects(
    runComparison({ cli: resolve("missing"), endpoint: 49, signal: AbortSignal.abort() }),
    { name: "AbortError" },
  );
});

test(
  "real CLI comparisons keep records isolated and remove jobs on success, failure and cancellation",
  {
    skip: !cli && "Set ARE_CLI to the absolute path to the 0.1.1 release executable.",
  },
  async (t) => {
    // Limit changes to this test process. An empty scratch root lets us detect leaked jobs.
    const root = await mkdtemp(join(tmpdir(), "are-test-"));
    const variable = process.platform === "win32" ? "TEMP" : "TMPDIR";
    const prior = process.env[variable];
    process.env[variable] = root;
    t.after(async () => {
      if (prior === undefined) delete process.env[variable];
      else process.env[variable] = prior;
      await rmdir(root);
    });
    await assert.rejects(runComparison({ cli: join(root, "absent"), endpoint: 49 }));
    assert.deepEqual(await readdir(root), []);
    await assert.rejects(runComparison({ cli, endpoint: 49, signal: AbortSignal.timeout(150) }), {
      name: "TimeoutError",
    });
    assert.deepEqual(await readdir(root), []);

    const studies = new Set();
    for (const [endpoint, mean, delta, countries, years] of [
      [46, "-0.0222", "0", 7, 71],
      [47, "0.3014", "0.3236", 8, 96],
      [49, "0.3014", "0.3236", 8, 96],
    ]) {
      const { baseline, changed, reports } = await runComparison({ cli, endpoint });
      studies.add(baseline.studyId);
      assert.equal(baseline.readings[0].raw, "-0.0222");
      assert.equal(changed.readings[0].raw, mean);
      assert.equal(changed.readings[0].rawDelta, delta);
      assert.equal(changed.values.countries, countries);
      assert.equal(changed.values.country_years, years);
      assert.equal(changed.variation.value, String(endpoint));
      assert.equal(changed.readings[0].matched, undefined);
      assert.deepEqual(JSON.parse(reports.json).attempts, [baseline, changed]);
      for (const body of Object.values(reports)) {
        for (const id of [baseline.id, changed.id, changed.changedFileSha256, changed.baselineSha256])
          assert.ok(body.includes(id));
        assert.ok(!body.includes(root));
      }
      assert.deepEqual(await readdir(root), []);
    }
    assert.equal(studies.size, 3);
  },
);
