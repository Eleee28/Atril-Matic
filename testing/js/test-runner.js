import { executeTest } from "./wasm-adapter.js";

const DEFAULT_TOLERANCE_MS = 50;

export const TestStatus = Object.freeze({
	PENDING: "pending",
	RUNNING: "running",
	PASS: "pass",
	FAIL: "fail",
	ERROR: "error",
});

export async function runTest(test, config, onUpdate = () => {}) {
	const result = {
		id: test.id,
		name: test.name,
		type: test.type,
		status: TestStatus.RUNNING,
		durationMs: 0,
		expected: test.expected, 
		actual: null,
		error: null,
	};

	onUpdate({ ...result });

	const startTime = performance.now();

	try {
		const actual = await executeTest(test, config);

		result.actual = actual;
		result.status = compareResults(test, actual) ? TestStatus.PASS : TestStatus.FAIL;
	} catch (error) {
		result.status = TestStatus.ERROR;
		result.error = error.message;
	}

	result.durationMs = performance.now() - startTime;

	onUpdate({ ...result });

	return result;
}

export async function runAllTests(tests, config, onUpdate = () => {}) {
	const results = [];

	for (const test of tests) {
		const result = await runTest(test, config, onUpdate);
		results.push(result);
	}

	return results;
}

function compareResults(test, actual) {
	switch (test.type) {
		case "pitch-detection":
			return (
				actual.total === test.input.frequencies.length && 
				actual.failed === 0
			);

			// If we want al least 95% of the windows of each frequency to be recognized correctly
			return (
				actual.total === test.input.frequencies.length &&
				actual.results.every(
					result =>
						result.passed && 
						result.accuracy >= (test.expected.minAccuracy ?? 0.95)
				)
			);

		case "audio-recognition":
			return getAudioNoteRows(actual, test.expected).every(row => row.passed);
			// return compareNotes(actual.notes, test.expected.notes, test.expected.toleranceMs ?? DEFAULT_TOLERANCE_MS);
		
		case "score-tracking":
			return compareCursor(actual, test.expected);
		
		default:
			return false;
	}
}

// function compareNotes(actual, expected, toleranceMs) {
// 	if (!Array.isArray(actual) || !Array.isArray(expected))
// 		return false;

// 	if (actual.length !== expected.length)
// 		return false;

// 	return expected.every((note, index) => {
// 		const detected = actual[index];

// 		return (
// 			detected.note === note.note &&
// 			Math.abs(detected.start - note.start) <= toleranceMs &&
// 			Math.abs(detected.end - note.end) <= toleranceMs
// 		);
// 	});
// }

export function getAudioNoteRows(actual, expected) {
	const detectedNotes = Array.isArray(actual?.notes) ? actual.notes : [];
	const expectedNotes = Array.isArray(expected?.notes) ? expected.notes : [];
	const toleranceMs = expected?.toleranceMs ?? DEFAULT_TOLERANCE_MS;

	const length = Math.max(detectedNotes.length, expectedNotes.length);

	return Array.from({ length }, (_, index) => {
		const expectedNote = expectedNotes[index] ?? null;
		const detectedNote = detectedNotes[index] ?? null;
		const both = expectedNote !== null && detectedNote !== null;

		const startDiff = both ? detectedNote.start - expectedNote.start : null;
		const endDiff = both ? detectedNote.end - expectedNote.end : null;

		return {
			expected: expectedNote,
			detected: detectedNote,
			startDiff,
			endDiff,
			passed: both && detectedNote.note === expectedNote.note &&
					Math.abs(startDiff) <= toleranceMs &&
					Math.abs(endDiff) <= toleranceMs,
		};
	});
}

function compareCursor(actual, expected) {
	if (!Number.isFinite(actual.finalCursorTimestampMs))
		return false;

	const tolerance = expected.toleranceMs ?? 0;

	return Math.abs(
		actual.finalCursorTimestampMs - expected.finalCursorTimestampMs
	) <= tolerance;
}