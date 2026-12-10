import { buildNotesArray } from "/js/score-notes.js";

let osmd = null;

function getOsmd() {
	if (!osmd)
		osmd = new opensheetmusicdisplay.OpenSheetMusicDisplay(
				document.getElementById("score-loader"),
				{ autoResize: false }
		);

	return osmd;
}

export async function loadScoreNotes(url, tempoBpm) {
	const response = await fetch(url);
	if (!response.ok)
		throw new Error(`Failed to load score file ${url}: ${response.status} ${response.statusText}`);

	const instance = getOsmd();
	await instance.load(await response.text());

	const notes = buildNotesArray(instance.sheet, tempoBpm);
	if (notes.length === 0)
		throw new Error(`Score file ${url} has no notes.`);

	return notes;
}