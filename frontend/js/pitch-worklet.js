class PitchCaptureProcessor extends AudioWorkletProcessor {
	constructor(options) {
		super();
		const opts = (options && options.processorOptions) || {};
		this.frameSize = opts.frameSize || 2048;
		this.hopSize = opts.hopSize || 512;
		this.buffer = new Float32Array(this.frameSize);
		this.bufferIndex = 0;
		this.filled = 0;
		this.active = true;

		this.port.onmessage = (event) => {
			if (event.data && event.data.type === "set-active") {
				this.active = !!event.data.active;
			}
		};
	}

	process(inputs) {
		const input = inputs[0];
		if (!input || input.length === 0)
			return true;

		const channel = input[0];
		if (!channel)
			return true;

		if (!this.active)
			return true;

		let offset = 0;
		while (offset < channel.length) {
			const toCopy = Math.min(channel.length - offset, this.frameSize - this.bufferIndex);
			this.buffer.set(channel.subarray(offset, offset + toCopy), this.bufferIndex);
			this.bufferIndex += toCopy;
			this.filled += toCopy;
			offset += toCopy;

			if (this.bufferIndex >= this.frameSize) {
				const frame = new Uint8Array(this.frameSize);
				for (let i = 0; i < this.frameSize; i++) {
					const sample = Math.max(-1, Math.min(1, this.buffer[i]));
					frame[i] = Math.round((sample + 1) * 127.5);
				}
				this.port.postMessage({ type: "frame", samples: frame }, [frame.buffer]);

				// Advance by hop: keep overlap (frameSize - hopSize) samples
				const keep = Math.max(0, this.frameSize - this.hopSize);
				if (keep > 0)
					this.buffer.copyWithin(0, this.frameSize - keep, this.frameSize);
				this.bufferIndex = keep;
				this.filled = keep;
			}
		}

		return true;
	}
}

registerProcessor("pitch-capture-processor", PitchCaptureProcessor);
