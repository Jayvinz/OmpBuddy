import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { RpcClient } from "@oh-my-pi/pi-coding-agent/modes/rpc/rpc-client";
import { removeWithRetries } from "@oh-my-pi/pi-utils";

const command = [process.execPath, path.join(import.meta.dir, "fixtures", "jobs-rpc-agent.ts")];

describe("RPC background jobs", () => {
	let client: RpcClient;
	let directory: string;

	beforeEach(async () => {
		directory = await fs.mkdtemp(path.join(os.tmpdir(), "omp-rpc-jobs-"));
		client = new RpcClient({
			command,
			cwd: directory,
			env: { PI_CODING_AGENT_DIR: directory, PI_NO_TITLE: "1" },
		});
		await client.start();
	});

	afterEach(async () => {
		await client.stop();
		await removeWithRetries(directory);
	});

	test("lists a running job and cancels it by id", async () => {
		const jobs = await client.getJobs();
		expect(jobs).toHaveLength(1);
		expect(jobs[0]).toMatchObject({ label: "sleep 30", intent: "启动服务（单端口 4826）" });
		expect(typeof jobs[0]?.startTime).toBe("number");

		const id = jobs[0]!.id;
		expect(await client.cancelJob(id)).toBe(true);
		expect(await client.getJobs()).toEqual([]);
		expect(await client.cancelJob(id)).toBe(false);
		await expect(client.cancelJob("")).rejects.toThrow("`jobId` must be a non-empty string.");
	}, 30_000);
});
