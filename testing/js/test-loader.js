const TESTS_BASE_URL = new URL("../tests/", import.meta.url);

const SUPPORTED_TEST_TYPES = new Set([
	"pitch-detection",
	"audio-recognition",
	"score-tracking",
]);

export function validateTest(test) {
	if (!test || typeof test !== "object" || Array.isArray(test))
		throw new Error("Test must be a JSON object.");

	if (typeof test.id !== "string" || !test.id.trim())
		throw new Error("Test must have a valid id.");

	if (typeof test.name !== "string" || !test.name.trim())
		throw new Error("Test must have a valid name.");

	if (!SUPPORTED_TEST_TYPES.has(test.type))
		throw new Error(`Unsupported test type: ${test.type}.`);

	if (!test.input || typeof test.input !== "object")
		throw new Error("Test must define an input.");

	if (!test.expected || typeof test.expected !== "object")
		throw new Error("Test must define expected results.");

	if (test.type === "pitch-detection") {
		const frequencies = test.input.frequencies;
		const notes = test.expected.notes;

		if (test.input.type !== "sine")
			throw new Error("Pitch detection input must be a sine wave.");

		if (!Array.isArray(frequencies) || frequencies.length === 0)
			throw new Error("Frequencies must be a non-empty array.");

		if (!Array.isArray(notes) || notes.length !== frequencies.length)
			throw new Error("Expencted notes must have the same length as frequencies.");

		if (frequencies.some(f => !Number.isFinite(f) || f <= 0))
			throw new Error("All frequencies must be positive numbers.");

		if (notes.some(note => typeof note !== "string" || !note.trim()))
			throw new Error("All expected notes must be valid strings.");

		if (!Number.isFinite(test.input.durationMs) ||
			test.input.durationMs <= 0)
			throw new Error("Invalid duration.");
	}

	if (test.type === "audio-recognition") {
		const notes = test.expected.notes;

		if (test.input.type !== "audio")
			throw new Error("Audio recognition input type must be audio.");

		if (!Array.isArray(notes) || notes.length === 0)
			throw new Error("Expected notes must be a non-empty array.");

		if (notes.some(item => 
			typeof item?.note !== "string" || !item.note.trim() ||
			!Number.isFinite(item.start) || !Number.isFinite(item.end) ||
			item.start < 0 || item.end <= item.start
		))
			throw new Error("Each expected note must have a note name and a valid start and end in ms.");
	}

	if (test.type === "score-tracking") {
		if (typeof test.input.audioFile !== "string") 
			throw new Error("Score tracking tests must define an audioFile.");

		if (test.input.type !== "audio") 
			throw new Error("Score tracking input type must be audio.");

		if (typeof test.input.scoreFile !== "string") 
			throw new Error("Score tracking tests must define an scoreFile.");

		const positions = test.expected.positions;
		if (!Array.isArray(positions) || positions.length === 0 || 
				positions.some(position => !Number.isFinite(position) || position < 0))
			throw new Error("Expected positions must be a non-empty array of cursor timestamps in ms.");

		const audioTimes = test.expected.audioTimes;
		if (audioTimes !== undefined) {
			if (!Array.isArray(audioTimes) || audioTimes.length !== positions.length)
				throw new Error("Expected audioTimes must have the same length as positions.");

			if (audioTimes.some((time, index) =>
				!Number.isFinite(time) || time < 0 || (index > 0 && time < audioTimes[index - 1])
			))
				throw new Error("Expected audioTimes must be non-negative and in increasing order.");
		}

		const maxDelayMs = test.expected.maxDelayMs;
		if (maxDelayMs !== undefined && (!Number.isFinite(maxDelayMs) || maxDelayMs <= 0))
			throw new Error("Expected maxDelayMs must be a positive number.");
	}

	return test;
}

export async function loadTest(url) {
	const response = await fetch(url);

	if (!response.ok)
		throw new Error(`Failed to load test: ${response.status} ${response.statusText}`);

	const test = validateTest(await response.json());

	const baseUrl = new URL(url, window.location.href);

	if (test.input.audioFile)
		test.input.audioFile = new URL(test.input.audioFile, baseUrl).href;

	if (test.input.scoreFile)
		test.input.scoreFile = new URL(test.input.scoreFile, baseUrl).href;

	return test;
}

export async function loadPredefinedTests() {
	const manifestUrl = new URL("manifest.json", TESTS_BASE_URL);

	const response = await fetch(manifestUrl);

	if (!response.ok)
		throw new Error("Failed to load tests manifest.");

	const manifest = await response.json();

	if (!Array.isArray(manifest.tests))
		throw new Error("Invalid tests manifest.");

	const tests = await Promise.all(
		manifest.tests.map((filename) => {
			const url = new URL(filename, TESTS_BASE_URL);
			return loadTest(url);
		})
	);

	return tests;
}