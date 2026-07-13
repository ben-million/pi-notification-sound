import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
	NOTIFICATION_SOUND_PATH,
	createNotificationSoundExtension,
	getPlayerCommands,
	playNotification,
} from "../extensions/index.ts";

test("bundles the expected Tap sound as a 48 kHz, mono, 16-bit WAV", () => {
	const wav = readFileSync(NOTIFICATION_SOUND_PATH);
	assert.equal(wav.subarray(0, 4).toString("ascii"), "RIFF");
	assert.equal(wav.subarray(8, 12).toString("ascii"), "WAVE");
	assert.equal(wav.readUInt16LE(22), 1);
	assert.equal(wav.readUInt32LE(24), 48_000);
	assert.equal(wav.readUInt16LE(34), 16);
	assert.equal(wav.length, 19_244);
	assert.equal(
		createHash("sha256").update(wav).digest("hex"),
		"bb5136b571b898da98db22ec50f927916a1f957a2dc093ce2252639993eb4591",
	);
});

test("prefers the native player on macOS", () => {
	const [player] = getPlayerCommands("darwin", "/tmp/notification.wav");
	assert.deepEqual(player, {
		name: "afplay",
		command: "/usr/bin/afplay",
		args: ["/tmp/notification.wav"],
	});
});

test("uses a shell-free PowerShell command on Windows", () => {
	const [player] = getPlayerCommands("win32", "C:\\notification.wav");
	assert.equal(player.command, "powershell.exe");
	assert.equal(player.env.PI_NOTIFICATION_SOUND_PATH, "C:\\notification.wav");
	assert.ok(player.args.includes("-NonInteractive"));
});

test("spawns playback detached and without inherited stdio", () => {
	let invocation;
	const child = {
		once() {
			return this;
		},
		unref() {},
	};

	const result = playNotification({
		platform: "darwin",
		findExecutable: (command) =>
			command === "/usr/bin/afplay" ? command : undefined,
		spawnProcess(command, args, options) {
			invocation = { command, args, options };
			return child;
		},
	});

	assert.deepEqual(result, { ok: true, player: "afplay" });
	assert.equal(invocation.command, "/usr/bin/afplay");
	assert.deepEqual(invocation.args, [NOTIFICATION_SOUND_PATH]);
	assert.equal(invocation.options.detached, true);
	assert.equal(invocation.options.stdio, "ignore");
});

test("plays on agent_settled and exposes a test command", async () => {
	const handlers = new Map();
	const commands = new Map();
	const notifications = [];
	let playCount = 0;

	const extension = createNotificationSoundExtension(() => {
		playCount += 1;
		return { ok: true, player: "test-player" };
	});
	extension({
		on(name, handler) {
			handlers.set(name, handler);
		},
		registerCommand(name, command) {
			commands.set(name, command);
		},
	});

	const ctx = {
		hasUI: true,
		ui: {
			notify(message, level) {
				notifications.push({ message, level });
			},
		},
	};

	await handlers.get("agent_settled")({}, ctx);
	assert.equal(playCount, 1);

	await commands.get("notification-sound").handler("test", ctx);
	assert.equal(playCount, 2);
	assert.deepEqual(notifications.at(-1), {
		message: "Playing completion sound with test-player.",
		level: "info",
	});
});

test("warns only once when automatic playback is unavailable", async () => {
	const handlers = new Map();
	const notifications = [];
	const extension = createNotificationSoundExtension(() => ({
		ok: false,
		reason: "No player",
	}));

	extension({
		on(name, handler) {
			handlers.set(name, handler);
		},
		registerCommand() {},
	});
	const ctx = {
		hasUI: true,
		ui: {
			notify(message, level) {
				notifications.push({ message, level });
			},
		},
	};

	await handlers.get("agent_settled")({}, ctx);
	await handlers.get("agent_settled")({}, ctx);
	assert.deepEqual(notifications, [
		{ message: "Completion sound failed: No player", level: "warning" },
	]);
});
