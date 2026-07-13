import { spawn } from "node:child_process";
import { accessSync, constants, existsSync, statSync } from "node:fs";
import {
	delimiter,
	dirname,
	extname,
	isAbsolute,
	join,
} from "node:path";
import { fileURLToPath } from "node:url";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export const NOTIFICATION_SOUND_PATH = join(
	dirname(fileURLToPath(import.meta.url)),
	"../assets/notification.wav",
);

export interface PlayerCommand {
	name: string;
	command: string;
	args: string[];
	env?: NodeJS.ProcessEnv;
}

export type PlaybackResult =
	| { ok: true; player: string }
	| { ok: false; reason: string };

interface PlaybackOptions {
	platform?: NodeJS.Platform;
	env?: NodeJS.ProcessEnv;
	soundPath?: string;
	fileExists?: (path: string) => boolean;
	findExecutable?: (command: string) => string | undefined;
	spawnProcess?: typeof spawn;
}

function isRunnableFile(path: string, platform: NodeJS.Platform): boolean {
	try {
		accessSync(path, platform === "win32" ? constants.F_OK : constants.X_OK);
		return statSync(path).isFile();
	} catch {
		return false;
	}
}

/** Resolve an executable without invoking a shell. */
export function findExecutable(
	command: string,
	env: NodeJS.ProcessEnv = process.env,
	platform: NodeJS.Platform = process.platform,
): string | undefined {
	if (isAbsolute(command)) {
		return isRunnableFile(command, platform) ? command : undefined;
	}

	const pathValue = env.PATH ?? env.Path ?? env.path ?? "";
	const pathExtensions =
		platform === "win32" && extname(command) === ""
			? (env.PATHEXT ?? env.PathExt ?? ".COM;.EXE;.BAT;.CMD")
					.split(";")
					.filter(Boolean)
					.map((extension) =>
						extension.startsWith(".") ? extension : `.${extension}`,
					)
			: [""];

	for (const rawDirectory of pathValue.split(delimiter)) {
		const directory = rawDirectory.replace(/^"|"$/g, "") || process.cwd();
		for (const extension of pathExtensions) {
			const candidate = join(directory, `${command}${extension}`);
			if (isRunnableFile(candidate, platform)) return candidate;
		}
	}

	return undefined;
}

/** Return audio-player commands in preference order for the current OS. */
export function getPlayerCommands(
	platform: NodeJS.Platform,
	soundPath: string,
): PlayerCommand[] {
	if (platform === "win32") {
		const script = [
			"$player = New-Object System.Media.SoundPlayer",
			"$player.SoundLocation = $env:PI_NOTIFICATION_SOUND_PATH",
			"$player.Load()",
			"$player.PlaySync()",
		].join("; ");
		const args = [
			"-NoLogo",
			"-NoProfile",
			"-NonInteractive",
			"-Command",
			script,
		];
		const env = { PI_NOTIFICATION_SOUND_PATH: soundPath };
		return [
			{ name: "Windows PowerShell", command: "powershell.exe", args, env },
			{ name: "PowerShell", command: "pwsh.exe", args, env },
		];
	}

	const portablePlayers: PlayerCommand[] = [
		{ name: "PulseAudio", command: "paplay", args: [soundPath] },
		{ name: "PipeWire", command: "pw-play", args: [soundPath] },
		{ name: "ALSA", command: "aplay", args: ["-q", soundPath] },
		{
			name: "libcanberra",
			command: "canberra-gtk-play",
			args: ["--file", soundPath],
		},
		{
			name: "Termux",
			command: "termux-media-player",
			args: ["play", soundPath],
		},
		{
			name: "FFplay",
			command: "ffplay",
			args: ["-nodisp", "-autoexit", "-loglevel", "quiet", soundPath],
		},
		{
			name: "mpv",
			command: "mpv",
			args: ["--no-video", "--really-quiet", soundPath],
		},
		{ name: "SoX", command: "play", args: ["-q", soundPath] },
	];

	if (platform === "darwin") {
		return [
			{
				name: "afplay",
				command: "/usr/bin/afplay",
				args: [soundPath],
			},
			...portablePlayers,
		];
	}

	return portablePlayers;
}

/** Start the bundled sound in a detached native player. */
export function playNotification(options: PlaybackOptions = {}): PlaybackResult {
	const platform = options.platform ?? process.platform;
	const env = options.env ?? process.env;
	const soundPath = options.soundPath ?? NOTIFICATION_SOUND_PATH;
	const fileExists = options.fileExists ?? existsSync;
	const resolveExecutable =
		options.findExecutable ??
		((command: string) => findExecutable(command, env, platform));
	const spawnProcess = options.spawnProcess ?? spawn;

	if (!fileExists(soundPath)) {
		return { ok: false, reason: `Bundled sound is missing: ${soundPath}` };
	}

	let lastError: string | undefined;
	for (const player of getPlayerCommands(platform, soundPath)) {
		const executable = resolveExecutable(player.command);
		if (!executable) continue;

		try {
			const child = spawnProcess(executable, player.args, {
				detached: true,
				env: { ...env, ...player.env },
				stdio: "ignore",
				windowsHide: true,
			});
			// A detached player must never crash or keep pi alive.
			child.once("error", () => {});
			child.unref();
			return { ok: true, player: player.name };
		} catch (error) {
			lastError = error instanceof Error ? error.message : String(error);
		}
	}

	if (lastError) {
		return { ok: false, reason: `Could not start an audio player: ${lastError}` };
	}
	return {
		ok: false,
		reason: "No supported audio player was found. See the extension README for supported players.",
	};
}

type PlayNotification = () => PlaybackResult;

export function createNotificationSoundExtension(
	play: PlayNotification = playNotification,
) {
	return function notificationSoundExtension(pi: ExtensionAPI): void {
		let warnedAboutPlayback = false;

		pi.on("agent_settled", (_event, ctx) => {
			const result = play();
			if (!result.ok && !warnedAboutPlayback && ctx.hasUI) {
				warnedAboutPlayback = true;
				ctx.ui.notify(`Completion sound failed: ${result.reason}`, "warning");
			}
		});

		pi.registerCommand("notification-sound", {
			description: "Play the agent completion sound now",
			handler: async (args, ctx) => {
				const argument = args.trim().toLowerCase();
				if (argument && argument !== "test") {
					ctx.ui.notify("Usage: /notification-sound [test]", "warning");
					return;
				}

				const result = play();
				if (result.ok) {
					ctx.ui.notify(`Playing completion sound with ${result.player}.`, "info");
				} else {
					ctx.ui.notify(`Completion sound failed: ${result.reason}`, "error");
				}
			},
		});
	};
}

export default createNotificationSoundExtension();
