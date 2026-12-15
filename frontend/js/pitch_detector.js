import { AUDIO_FFT_SIZE, AUDIO_HOP_SIZE } from "./audio_config.js";
import { followTimestampMs } from "./cursor.js";

let audioContext = null;
let workletNode = null;
let mediaStream = null;
let sourceNode = null;
let isListening = false;
let frameQueue = [];
let processing = false;

async function setupAudioContext() {
	audioContext = new (window.AudioContext || window.webkitAudioContext)();

	try {
		mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
	} catch (err) {
		console.error("Error accessing microphone:", err);
		return false;
	}

	sourceNode = audioContext.createMediaStreamSource(mediaStream);

	try {
		await audioContext.audioWorklet.addModule("./js/pitch-worklet.js");
		workletNode = new AudioWorkletNode(audioContext, "pitch-capture-processor", {
			processorOptions: {
				frameSize: AUDIO_FFT_SIZE,
				hopSize: AUDIO_HOP_SIZE
			}
		});
		workletNode.port.onmessage = (event) => {
			const data = event.data;
			if (!data || data.type !== "frame")
				return;
			enqueueFrame(new Uint8Array(data.samples));
		};
		sourceNode.connect(workletNode);
		// Keep the node alive without audible mic feedback.
		const silentGain = audioContext.createGain();
		silentGain.gain.value = 0;
		workletNode.connect(silentGain);
		silentGain.connect(audioContext.destination);
	} catch (err) {
		console.error("AudioWorklet unavailable, falling back to ScriptProcessor:", err);
		setupScriptProcessorFallback();
	}

	return true;
}

function setupScriptProcessorFallback() {
	const processor = audioContext.createScriptProcessor(AUDIO_FFT_SIZE, 1, 1);
	const buffer = new Float32Array(AUDIO_FFT_SIZE);
	let bufferIndex = 0;

	processor.onaudioprocess = (event) => {
		if (!isListening)
			return;
		const channel = event.inputBuffer.getChannelData(0);
		let offset = 0;
		while (offset < channel.length) {
			const toCopy = Math.min(channel.length - offset, AUDIO_FFT_SIZE - bufferIndex);
			buffer.set(channel.subarray(offset, offset + toCopy), bufferIndex);
			bufferIndex += toCopy;
			offset += toCopy;

			if (bufferIndex >= AUDIO_FFT_SIZE) {
				const frame = new Uint8Array(AUDIO_FFT_SIZE);
				for (let i = 0; i < AUDIO_FFT_SIZE; i++) {
					const sample = Math.max(-1, Math.min(1, buffer[i]));
					frame[i] = Math.round((sample + 1) * 127.5);
				}
				enqueueFrame(frame);

				const keep = Math.max(0, AUDIO_FFT_SIZE - AUDIO_HOP_SIZE);
				if (keep > 0)
					buffer.copyWithin(0, AUDIO_FFT_SIZE - keep, AUDIO_FFT_SIZE);
				bufferIndex = keep;
			}
		}
	};

	sourceNode.connect(processor);
	processor.connect(audioContext.destination); // required for ScriptProcessor to run
	workletNode = processor;
}

function enqueueFrame(samples) {
	if (!isListening)
		return;
	// Drop oldest frames if we fall behind to keep latency bounded
	const MAX_QUEUE = 6;
	if (frameQueue.length >= MAX_QUEUE)
		frameQueue.shift();
	frameQueue.push(samples);
	processQueue();
}

async function processQueue() {
	if (processing)
		return;
	processing = true;
	try {
		while (isListening && frameQueue.length > 0) {
			const frame = frameQueue.shift();
			await detectPitch(frame);
		}
	} finally {
		processing = false;
	}
}

async function detectPitch(dataArray) {
	if (!isListening)
		return;

	try {
		const result = await sendAudioSamples(dataArray);

		// Move the sheet cursor to the position matched by the backend
		const cursors = result?.cursors ?? [];
		if (cursors.length > 0 && Number.isFinite(cursors[0].timestampMs)) {
			followTimestampMs(cursors[0].timestampMs);
		}

		// Update UI
		const note = result?.note && result.note !== "None" ? result.note : "-";
		const frequency = Number.isFinite(result?.frequency) ? result.frequency.toFixed(1) : "0.0";
		const magnitude = Number.isFinite(result?.magnitude) ? result.magnitude.toFixed(2) : "0.00";

		document.getElementById("pitch-note").textContent = note;
		document.getElementById("pitch-freq").textContent = `${frequency} Hz`;
		document.getElementById("pitch-magnitude").textContent = magnitude;
	} catch (err) {
		console.error("Error sending audio: ", err);
	}
}

async function toggleListening() {
	const btn = document.getElementById("pitchBtn");
	const status = document.getElementById("pitch-status");

	if (!isListening) {
		// Start listening
		if (!audioContext) {
			const success = await setupAudioContext();
			if (!success) {
				status.textContent = "❌ Failed to access microphone";
				return;
			}
		}

		if (audioContext.state === "suspended") {
			await audioContext.resume();
		}

		frameQueue = [];
		isListening = true;
		if (workletNode && workletNode.port && workletNode.port.postMessage) {
			try { workletNode.port.postMessage({ type: "set-active", active: true }); } catch (_) {}
		}
		btn.textContent = "Stop Listening";
		status.textContent = "🔴 Listening...";
	} else {
		// Stop listening
		isListening = false;
		frameQueue = [];
		if (workletNode && workletNode.port && workletNode.port.postMessage) {
			try { workletNode.port.postMessage({ type: "set-active", active: false }); } catch (_) {}
		}
		btn.textContent = "Start Listening";
		status.textContent = "⏸️ Stopped";

		document.getElementById("pitch-note").textContent = "-";
		document.getElementById("pitch-freq").textContent = "0.0 Hz";
		document.getElementById("pitch-magnitude").textContent = "0.00";
	}
}

async function sendAudioSamples(samples) {
	const response = await fetch("http://localhost:3000/api/listened-audio", {
		method: "POST",
		headers: {
			"Content-Type": "application/json"
		},
		body: JSON.stringify({
			samples: Array.from(samples)
		})
	});

	if (!response.ok)
		throw new Error(`Audio request failed: ${response.status}`);

	const result = await response.json();
	return result;
}

document.getElementById("pitchBtn").addEventListener("click", toggleListening);
