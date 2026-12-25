import { createEffect, createSignal, on, onCleanup } from 'solid-js';
import { IMatch } from '../../../common';
import { getVisibleMatches } from '../App';
import { t } from './locale';
import { getServerTime } from './serverTime';
import { getItem, setItem } from './storage';

/**
 * Tells admins that a match needs attention while TMT is open in the browser: toast, title and icon
 * of the tab, and a sound. TMT is often used via plain HTTP, where browsers don't allow push messages
 * and desktop notifications.
 */

export const needsAttention = (match: IMatch) => match.isLive && match.needsAttentionSince !== null;

/** All matches the user has access to, no matter which page or filter is open. */
export const getMatchesNeedingAttention = () =>
	(getVisibleMatches() ?? []).map((m) => m.data).filter(needsAttention);

interface AttentionAlert {
	matchId: string;
	since: number;
}

const [alerts, setAlerts] = createSignal<AttentionAlert[]>([]);
/** Alerts which are still relevant and were not closed. */
export { alerts };

export const closeAlert = (alert: AttentionAlert) => {
	setAlerts((existing) => existing.filter((a) => a !== alert));
};

const pageLoadedAt = Date.now();

/** Compares with the server's clock. It is known as soon as there are matches. */
const wasSetAfterPageLoad = (since: number) =>
	since > pageLoadedAt + (getServerTime() - Date.now());

// ---------- sound ----------

interface Tone {
	/** For noise: everything above is damped. Unit: Hz */
	frequency: number;
	/** The frequency glides to this one until the end of the tone. Unit: Hz */
	endFrequency?: number;
	/** Unit: s */
	start: number;
	/** Unit: s */
	duration: number;
	type: OscillatorType | 'noise';
	volume: number;
	/** How long it takes until the volume is reached. Unit: s */
	attack?: number;
	/** How long it takes to get silent at the end, not used if it fades anyway. Unit: s */
	release?: number;
	/** Gets quieter from the beginning (like a bell) instead of staying at the same volume. */
	fades: boolean;
}

/** Short tones directly one after the other, like in old computer games. */
const sequence = (
	frequencies: number[],
	toneDuration: number,
	options: Pick<Tone, 'type' | 'volume' | 'fades'>
) =>
	frequencies.map((frequency, index): Tone => ({
		frequency,
		start: index * toneDuration,
		duration: toneDuration,
		...options,
	}));

/** Several tones at the same time, blown like a horn. */
const horn = (
	frequencies: number[],
	options: Pick<Tone, 'start' | 'duration' | 'volume' | 'attack' | 'release'>
) =>
	frequencies.map((frequency): Tone => ({
		frequency,
		type: 'sawtooth',
		fades: false,
		...options,
	}));

const SOUNDS = {
	chime: [
		{ frequency: 660, start: 0, duration: 0.2, type: 'sine', volume: 0.3, fades: false },
		{ frequency: 880, start: 0.2, duration: 0.35, type: 'sine', volume: 0.3, fades: false },
	],
	ping: [{ frequency: 1320, start: 0, duration: 0.5, type: 'sine', volume: 0.4, fades: true }],
	// the overtones of a bell are not multiples of its base frequency
	bell: [
		{ frequency: 520, start: 0, duration: 2, type: 'sine', volume: 0.3, fades: true },
		{ frequency: 1435, start: 0, duration: 1.2, type: 'sine', volume: 0.15, fades: true },
		{ frequency: 2808, start: 0, duration: 0.6, type: 'sine', volume: 0.08, fades: true },
	],
	// for noisy surroundings
	alarm: [0, 0.4, 0.8].flatMap((start): Tone[] => [
		{ frequency: 960, start, duration: 0.2, type: 'square', volume: 0.25, fades: false },
		{
			frequency: 720,
			start: start + 0.2,
			duration: 0.2,
			type: 'square',
			volume: 0.25,
			fades: false,
		},
	]),
	coin: [
		{ frequency: 1760, start: 0, duration: 0.06, type: 'square', volume: 0.15, fades: false },
		{
			frequency: 1397,
			start: 0.06,
			duration: 0.06,
			type: 'square',
			volume: 0.15,
			fades: false,
		},
		{ frequency: 2093, start: 0.12, duration: 0.45, type: 'square', volume: 0.15, fades: true },
	],
	powerUp: sequence([392, 523, 659, 784, 1047, 1319, 1568], 0.075, {
		type: 'square',
		volume: 0.15,
		fades: false,
	}),
	laser: [0, 0.22, 0.44].map((start): Tone => ({
		frequency: 2200,
		endFrequency: 180,
		start,
		duration: 0.2,
		type: 'sawtooth',
		volume: 0.2,
		fades: true,
	})),
	terminal: [0, 0.14, 0.28, 0.56].map((start): Tone => ({
		frequency: 1000,
		start,
		duration: start === 0.56 ? 0.25 : 0.08,
		type: 'square',
		volume: 0.15,
		fades: false,
	})),
	// falling code: quick blips which get lower, above a deep hum
	matrix: [
		...sequence(
			[2637, 1760, 2349, 1397, 2093, 1175, 1760, 1047, 1397, 880, 1175, 698, 880, 587],
			0.07,
			{ type: 'triangle', volume: 0.25, fades: true }
		),
		{
			frequency: 220,
			endFrequency: 55,
			start: 0,
			duration: 1.3,
			type: 'sawtooth',
			volume: 0.12,
			fades: true,
		},
	],
	// two syllables of a silly voice, the second one goes up
	messenger: [
		{ frequency: 290, endFrequency: 350, start: 0, duration: 0.16 },
		{ frequency: 440, endFrequency: 620, start: 0.24, duration: 0.3 },
	].flatMap((syllable): Tone[] => [
		{ ...syllable, type: 'triangle', volume: 0.4, attack: 0.03, release: 0.08, fades: false },
		{
			...syllable,
			frequency: syllable.frequency * 3,
			endFrequency: syllable.endFrequency * 2,
			type: 'sine',
			volume: 0.12,
			attack: 0.03,
			release: 0.08,
			fades: false,
		},
	]),
	// screeching tires, the impact and broken glass
	carCrash: [
		...[1180, 1330].map((frequency): Tone => ({
			frequency,
			endFrequency: frequency * 0.8,
			start: 0,
			duration: 0.7,
			type: 'sawtooth',
			volume: 0.07,
			attack: 0.1,
			fades: false,
		})),
		{
			frequency: 6000,
			endFrequency: 200,
			start: 0.7,
			duration: 1.1,
			type: 'noise',
			volume: 0.6,
			fades: true,
		},
		{
			frequency: 130,
			endFrequency: 40,
			start: 0.7,
			duration: 0.4,
			type: 'sine',
			volume: 0.3,
			fades: true,
		},
		...[3100, 4300, 3700, 5200, 4600].map((frequency, index): Tone => ({
			frequency,
			start: 0.85 + index * 0.11,
			duration: 0.3,
			type: 'triangle',
			volume: 0.08,
			fades: true,
		})),
	],
	carHorn: [
		...horn([415, 520], { start: 0, duration: 0.2, volume: 0.18 }),
		...horn([415, 520], { start: 0.3, duration: 0.7, volume: 0.18 }),
	],
	trainHorn: [
		...horn([294, 370, 440, 587], {
			start: 0,
			duration: 0.5,
			volume: 0.11,
			attack: 0.06,
			release: 0.1,
		}),
		...horn([294, 370, 440, 587], {
			start: 0.65,
			duration: 1.4,
			volume: 0.11,
			attack: 0.06,
			release: 0.3,
		}),
	],
	// slightly different frequencies let it throb
	shipHorn: horn([82, 83, 123, 164], {
		start: 0,
		duration: 2.8,
		volume: 0.17,
		attack: 0.25,
		release: 0.6,
	}),
} satisfies Record<string, Tone[]>;

type AlertSound = keyof typeof SOUNDS | 'off';

/** The labels are English texts, translated when shown. */
export const alertSoundOptions: { value: AlertSound; label: string }[] = [
	{ value: 'off', label: 'Off' },
	{ value: 'chime', label: 'Chime' },
	{ value: 'ping', label: 'Ping' },
	{ value: 'bell', label: 'Bell' },
	{ value: 'alarm', label: 'Alarm' },
	{ value: 'coin', label: 'Coin' },
	{ value: 'powerUp', label: 'Power-Up' },
	{ value: 'laser', label: 'Laser' },
	{ value: 'terminal', label: 'Terminal' },
	{ value: 'matrix', label: 'Matrix' },
	{ value: 'messenger', label: 'Messenger' },
	{ value: 'carHorn', label: 'Car horn' },
	{ value: 'carCrash', label: 'Car crash' },
	{ value: 'trainHorn', label: 'Train horn' },
	{ value: 'shipHorn', label: 'Ship horn' },
];

const SOUND_KEY = 'alertSound';
const DEFAULT_SOUND: AlertSound = 'off';

const readAlertSound = () => {
	const stored = getItem(SOUND_KEY);
	return alertSoundOptions.find(({ value }) => value === stored)?.value ?? DEFAULT_SOUND;
};

const [currentAlertSound, setCurrentAlertSound] = createSignal(readAlertSound());
export { currentAlertSound };

const isSoundEnabled = () => currentAlertSound() !== 'off';

/** Browsers block sounds until the first click or key press after the page was loaded. */
const [isContextBlocked, setIsContextBlocked] = createSignal(false);
export const isSoundBlocked = () => isSoundEnabled() && isContextBlocked();

let audioContext: AudioContext | undefined;

const getAudioContext = () => {
	if (!audioContext) {
		const context = new AudioContext();
		const update = () => setIsContextBlocked(context.state !== 'running');
		context.addEventListener('statechange', update);
		// if sounds are allowed it still takes a moment until it is running
		setTimeout(update, 1000);
		audioContext = context;
	}
	return audioContext;
};

const createNoise = (context: AudioContext) => {
	const buffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
	const samples = buffer.getChannelData(0);
	samples.forEach((_, index) => {
		samples[index] = Math.random() * 2 - 1;
	});
	const source = context.createBufferSource();
	source.buffer = buffer;
	source.loop = true;
	return source;
};

const playTone = (context: AudioContext, output: AudioNode, tone: Tone, startOfSound: number) => {
	const start = startOfSound + tone.start;
	const end = start + tone.duration;
	const setFrequency = (param: AudioParam) => {
		param.setValueAtTime(tone.frequency, start);
		if (tone.endFrequency !== undefined) {
			param.exponentialRampToValueAtTime(tone.endFrequency, end);
		}
	};

	const gain = context.createGain();
	// always starts and ends silently, otherwise it clicks
	gain.gain.setValueAtTime(0, start);
	gain.gain.linearRampToValueAtTime(tone.volume, start + (tone.attack ?? 0.01));
	if (tone.fades) {
		gain.gain.exponentialRampToValueAtTime(0.001, end);
	} else {
		gain.gain.setValueAtTime(tone.volume, end - (tone.release ?? 0.04));
		gain.gain.linearRampToValueAtTime(0, end);
	}
	gain.connect(output);

	let source: AudioScheduledSourceNode;
	if (tone.type === 'noise') {
		const filter = context.createBiquadFilter();
		filter.type = 'lowpass';
		setFrequency(filter.frequency);
		filter.connect(gain);
		source = createNoise(context);
		source.connect(filter);
	} else {
		const oscillator = context.createOscillator();
		oscillator.type = tone.type;
		setFrequency(oscillator.frequency);
		oscillator.connect(gain);
		source = oscillator;
	}
	source.start(start);
	source.stop(end);
};

/** Stops the sound which is still playing, e.g. when trying one after the other. */
let stopPlaying: (() => void) | undefined;

const play = (context: AudioContext) => {
	stopPlaying?.();
	const sound = currentAlertSound();
	if (sound === 'off') {
		return;
	}
	const output = context.createGain();
	output.connect(context.destination);
	stopPlaying = () => output.disconnect();
	const start = context.currentTime + 0.05;
	SOUNDS[sound].forEach((tone) => {
		playTone(context, output, tone, start);
	});
};

/** Must be called by a click or key press, which also unblocks the sound. */
export const playSound = () => {
	const context = getAudioContext();
	context
		.resume()
		.then(() => play(context))
		.catch((err: unknown) => console.warn(`Cannot play the alert sound: ${String(err)}`));
};

/** Also plays it, so the user hears what was selected. */
export const setAlertSound = (sound: AlertSound) => {
	setCurrentAlertSound(sound);
	setItem(SOUND_KEY, sound);
	if (sound === 'off') {
		stopPlaying?.();
	} else {
		playSound();
	}
};

const startSound = () => {
	if (isSoundEnabled()) {
		getAudioContext();
	}
	const unblock = () => {
		if (isSoundEnabled() && getAudioContext().state !== 'running') {
			getAudioContext()
				.resume()
				.catch((err: unknown) => console.warn(`Sound is blocked: ${String(err)}`));
		}
	};
	const events = ['click', 'keydown'];
	events.forEach((event) => document.addEventListener(event, unblock, true));
	onCleanup(() => events.forEach((event) => document.removeEventListener(event, unblock, true)));
};

// ---------- title and icon of the tab ----------

const BLINK_INTERVAL_MS = 1000;

const startTitle = () => {
	const originalTitle = document.title;
	/** Whether the text is shown instead of the normal title. */
	const [isTextShown, setIsTextShown] = createSignal(false);
	let interval: ReturnType<typeof setInterval> | undefined;

	const stopBlinking = () => {
		clearInterval(interval);
		interval = undefined;
		setIsTextShown(false);
	};
	const blink = () => {
		if (document.hidden && !interval) {
			setIsTextShown(true);
			interval = setInterval(() => setIsTextShown((shown) => !shown), BLINK_INTERVAL_MS);
		}
	};
	const onVisibilityChange = () => {
		if (!document.hidden) {
			stopBlinking();
		}
	};
	document.addEventListener('visibilitychange', onVisibilityChange);

	createEffect(() => {
		const count = getMatchesNeedingAttention().length;
		if (count === 0) {
			stopBlinking();
			document.title = originalTitle;
			return;
		}
		const text = isTextShown() ? t('Match needs attention') : originalTitle;
		document.title = `(${count}) ${text}`;
	});

	onCleanup(() => {
		document.removeEventListener('visibilitychange', onVisibilityChange);
		stopBlinking();
		document.title = originalTitle;
	});

	return blink;
};

const ICON_SIZE = 32;

const drawIconWithDot = async (url: string) => {
	const image = new Image();
	image.src = url;
	await image.decode();
	const canvas = document.createElement('canvas');
	canvas.width = ICON_SIZE;
	canvas.height = ICON_SIZE;
	const context = canvas.getContext('2d');
	if (!context) {
		throw new Error('Canvas is not available');
	}
	context.drawImage(image, 0, 0, ICON_SIZE, ICON_SIZE);
	const radius = 9;
	context.beginPath();
	context.arc(ICON_SIZE - radius - 1, radius + 1, radius, 0, 2 * Math.PI);
	context.fillStyle = '#ef4444';
	context.fill();
	context.lineWidth = 2;
	context.strokeStyle = '#ffffff';
	context.stroke();
	return canvas.toDataURL('image/png');
};

const startIcon = () => {
	const links = [...document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]')].map(
		(link) => ({ link, href: link.href, type: link.type })
	);
	const source = links.find(({ link }) => link.sizes.contains('32x32'));
	if (!source) {
		return;
	}
	const hasDot = () => getMatchesNeedingAttention().length > 0;
	const restore = () => {
		links.forEach(({ link, href, type }) => {
			link.href = href;
			link.type = type;
		});
	};
	let iconWithDot: Promise<string> | undefined;

	createEffect(
		on(hasDot, (show) => {
			if (!show) {
				restore();
				return;
			}
			iconWithDot ??= drawIconWithDot(source.href);
			iconWithDot
				.then((url) => {
					// might have changed while the icon was loaded
					if (hasDot()) {
						links.forEach(({ link }) => {
							link.type = 'image/png';
							link.href = url;
						});
					}
				})
				.catch((err: unknown) =>
					console.warn(`Cannot change the icon of the tab: ${String(err)}`)
				);
		})
	);
	onCleanup(restore);
};

// ---------- start ----------

/** Must be called once by the app. */
export const startAttentionAlerts = () => {
	startSound();
	startIcon();
	const blinkTitle = startTitle();

	/** Every alert is only shown once, also if the matches are loaded again (e.g. after a reconnect). */
	const known = new Set<string>();

	createEffect(() => {
		const current = getMatchesNeedingAttention().flatMap((match): AttentionAlert[] =>
			match.needsAttentionSince === null
				? []
				: [{ matchId: match.id, since: match.needsAttentionSince }]
		);
		const added = current.filter(({ matchId, since }) => {
			const key = `${matchId} ${since}`;
			if (known.has(key)) {
				return false;
			}
			known.add(key);
			return wasSetAfterPageLoad(since);
		});
		setAlerts((existing) => [
			...existing.filter((a) =>
				current.some((c) => c.matchId === a.matchId && c.since === a.since)
			),
			...added,
		]);
		if (added.length > 0) {
			blinkTitle();
			// not when blocked: it would be played with the first click, which is confusing
			if (isSoundEnabled() && audioContext?.state === 'running') {
				play(audioContext);
			}
		}
	});
};
