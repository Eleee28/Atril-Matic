import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

const { AudioProcessor } = require("../../../wasm-node/audio_processor.js");

const DEFAULT_CONFIG = {
	sampleRate: 48000,
	fftSize: 2048,
	windowSize: 2048,
	hopSize: 512,
	windowFunction: "hann",
	pitchAlgorithm: {
		type: "fft-peak-with-harmonics",
		magnitudeThreshold: 10,
		maxHarmonicDivisor: 4,
		subharmonicThreshold: 0.25
	},
	minFrequency: 60,
	maxFrequency: 2000,
	queryCapacity: 50,
	acceptThreshold: 1.5,
	trackThreshold: 0.9,
	slack: 2,
	recoverAfter: 2
};

class FftService {
	constructor() {
		this.AudioProcessor = AudioProcessor;
		this.audioProcessor = null;
	}

	initialize({ notes, sampleRate, fftSize }) {
		const config = {
			...DEFAULT_CONFIG,
			sampleRate,
			fftSize,
			windowSize: fftSize
		};

		this.audioProcessor = this.AudioProcessor.new_with_config(JSON.stringify(config));

		this.setNotes(notes);
	}

	setNotes(notes) {
		this.audioProcessor.add_track_json(JSON.stringify(notes));
	}

	processAudio(samples) {
		if (this.audioProcessor === null) {
			console.log("No track set - call POST /api/notes before /listened-audio");
			return {
				cursors: [],
				note: null,
				frequency: 0,
				magnitude: 0
			};
		}

		const audioData = Uint8Array.from(samples);

		const cursorTimestamp = this.audioProcessor.cursor_location_from_mic_input(audioData);
		const detection = JSON.parse(this.audioProcessor.detect_pitch_details(audioData));
		console.log("cursorTimestamp fft service: ", cursorTimestamp);

		const cursors = cursorTimestamp === undefined || cursorTimestamp === null
			? []
			: [
				{
					timestampMs: cursorTimestamp,
					confidence: 1
				}
			];

		return {
			cursors,
			note: detection.note ?? null,
			frequency: detection.frequency ?? 0,
			magnitude: detection.magnitude ?? 0
		};
	}
}

export const fftService = new FftService();