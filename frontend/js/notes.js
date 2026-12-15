import { AUDIO_FFT_SIZE } from "./audio_config.js";
import { time } from "./script.js";
import { buildNotesArray, getMsPerWholeNote } from "./score-notes.js";

export async function initNotes(sheet) {
	// Keep the conversion used to build the backend track so the returned
	// cursor timestamps (in ms) can be mapped back to OSMD's musical time.
	time.msPerWholeNote = getMsPerWholeNote(time.tempoBpm);

	const notes = buildNotesArray(sheet, time.tempoBpm);

	const audioContext = new AudioContext();
	const sampleRate = audioContext.sampleRate;

	await sendNotes(notes, sampleRate, AUDIO_FFT_SIZE);
}

async function sendNotes(notes, sampleRate, fftSize) {
	const response = await fetch("http://localhost:3000/api/notes", {
		method: "POST",
		headers: {
			"Content-Type": "application/json"
		},
		body: JSON.stringify({
			notes,
			sampleRate,
			fftSize
		})
	});

	if (!response.ok)
		throw new Error(`Notes request failed: ${response.status}`);

	const result = await response.json();
	console.log(result);
}
