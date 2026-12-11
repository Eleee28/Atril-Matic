import { getNoteResults, computeMetrics, getPitchRows } from "./metrics.js";
import { getAudioNoteRows, getCursorRows, TestStatus } from "./test-runner.js";
import { getResults } from "./results.js";
import { getConfig } from "./config.js";

export const EXPORT_SCHEMA_VERSION = 1;

export function exportResults() {
	const data = buildExport({
		results: getResults(),
		config: getConfig(),
		label: document.getElementById("export-label").value,
	});

	if (data.results.length === 0) {
		document.getElementById("export-label").value = "";
		alert("Run at least one test before exporting.");
		return;
	}
	downloadJson(data);
	document.getElementById("export-label").value = "";
}

function buildExport({ results, config, label }) {
	return {
		schemaVersion: EXPORT_SCHEMA_VERSION,
		exportedAt: new Date().toISOString(),
		label: label?.trim() || null,
		config,
		results: results.filter(isFinished).map(buildResultEntry),
	};
}

function downloadJson(data) {
	const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
	const url = URL.createObjectURL(blob);

	const link = document.createElement("a");
	link.href = url;
	link.download = `atril-results-${data.exportedAt.replace(/:[:.]/g, "-")}.json`; // regex: https://regex101.com/r/M32bCK/1

	document.body.appendChild(link);
	link.click();
	link.remove();

	URL.revokeObjectURL(url);
}

function isFinished(result) {
	return result.status !== TestStatus.PENDING && result.status !== TestStatus.RUNNING;
}

function buildResultEntry(result) {
	return {
		id: result.id,
		name: result.name,
		type: result.type,
		status: result.status,
		durationMs: round(result.durationMs),
		error: result.error,
		config: result.config,
		summary: buildSummary(result),
		tables: buildTables(result),
	};
}

function buildSummary(result) {
	if (result.actual === null)
		return null;

	switch (result.type) {
		case "pitch-detection": {
			const notes = getNoteResults(result);

			return {
				notesCorrect: notes.filter(item => item.passed).length,
				notesTotal: notes.length,
				...roundValues(computeMetrics(notes) ?? {}),
			};
		}

		case "audio-recognition": {
			const rows = getAudioNoteRows(result.actual, result.expected);

			return {
				notesCorrect: rows.filter(row => row.passed).length,
				notesTotal: result.expected.notes.length,
				notesDetected: result.actual.notes.length,
				meanAbsStartDiffMs: meanAbs(rows.map(row => row.startDiff)),
				meanAbsEndDiffMs: meanAbs(rows.map(row => row.endDiff)),
			};
		}

		case "score-tracking": {
			const rows = getCursorRows(result.actual, result.expected);
			const delays = rows.map(row => row.delayMs).filter(Number.isFinite);

			return {
				positionsCorrect: rows.filter(row => row.passed).length,
				positionsTotal: result.expected.positions.length,
				positionsDetected: result.actual.cursor.length,
				meanDelayMs: delays.length > 0 ? round(delays.reduce((a, b) => a + b, 0) / delays.length) : null,
				maxDelayMs: delays.length > 0 ? Math.max(...delays) : null,
			};
		}

		default:
			return null;
	}
}

function buildTables(result) {
	if (result.actual === null)
		return null;

	switch (result.type) {
		case "pitch-detection":
			return { notes: getPitchRows(result) };
		
		case "audio-recognition":
			return { notes: getAudioNoteRows(result.actual, result.expected) };

		case "score-tracking":
			return {
				cursor: getCursorRows(result.actual, result.expected),
				scoreNotes: result.actual.scoreNotes,
			};

		default:
			return null;
	}
}

function meanAbs(values) {
	const finite = values.filter(Number.isFinite).map(Math.abs);

	if (finite.length === 0)
		return null;

	return round(finite.reduce((a, b) => a + b, 0) / finite.length);
}

function roundValues(object) {
	return Object.fromEntries(
		Object.entries(object).map(([key, value]) => [key, Number.isFinite(value) ? round(value, 4) : value])
	);
}

function round(value, decimals = 1) {
	const factor = 10 ** decimals;
	return Math.round(value * factor) / factor;
}