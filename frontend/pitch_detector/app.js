import init, { AudioProcessor } from '../wasm/audio_processor.js';

        let detector = null;
        let audioContext = null;
        let analyser = null;
        let isListening = false;
        let animationId = null;

        // Constants
        const FFT_SIZE = 2048;

        async function setup() {
            await init();

            audioContext = new (window.AudioContext || window.webkitAudioContext)();
            detector = new AudioProcessor(audioContext.sampleRate, FFT_SIZE);
            analyser = audioContext.createAnalyser();
            analyser.fftSize = FFT_SIZE;
            analyser.smoothingTimeConstant = 0;

            try {
                const stream = await navigator.mediaDevices.getUserMedia({
                    audio: {
                        echoCancellation: false,
                        noiseSuppression: false,
                        autoGainControl: false
                    }
                });
                const source = audioContext.createMediaStreamSource(stream);
                source.connect(analyser);

                // Keep the analyser in the rendering graph without playing the mic
                // back through the speakers.
                const silentGain = audioContext.createGain();
                silentGain.gain.value = 0;
                analyser.connect(silentGain);
                silentGain.connect(audioContext.destination);

                return true;
            } catch (err) {
                console.error('Error accessing microphone:', err);
                await audioContext.close().catch(() => {});
                audioContext = null;
                analyser = null;
                detector = null;
                return false;
            }
        }

        function detectPitch() {
            if (!isListening || !analyser || !detector) return;

            try {
                const dataArray = new Uint8Array(analyser.fftSize);
                analyser.getByteTimeDomainData(dataArray);

                const result = JSON.parse(detector.detect_pitch_details(dataArray));

                if (result && result.note) {
                    document.getElementById('note').textContent = result.note;
                    document.getElementById('frequency').textContent = `${result.frequency.toFixed(1)} Hz`;
                    document.getElementById('confidence').textContent = `Magnitude: ${result.magnitude.toFixed(1)}`;
                } else {
                    document.getElementById('note').textContent = '🎤';
                    document.getElementById('frequency').textContent = 'Listening...';
                    document.getElementById('confidence').textContent = 'Magnitude: 0';
                }
            } catch (err) {
                console.error('Pitch detection error:', err);
            }

            if (isListening) {
                animationId = requestAnimationFrame(detectPitch);
            }
        }

        async function toggleListening() {
            const btn = document.getElementById('toggleBtn');
            const status = document.getElementById('status');

            if (!isListening) {
                // Start listening
                if (!audioContext) {
                    const success = await setup();
                    if (!success) {
                        status.textContent = '❌ Failed to access microphone';
                        return;
                    }
                }

                if (audioContext.state === 'suspended') {
                    await audioContext.resume();
                }

                isListening = true;
                btn.textContent = 'Stop Listening';
                status.textContent = '🔴 Listening...';
                detectPitch();
            } else {
                // Stop listening
                isListening = false;
                btn.textContent = 'Start Listening';
                status.textContent = '⏸️ Stopped';

                if (animationId) {
                    cancelAnimationFrame(animationId);
                    animationId = null;
                }

                document.getElementById('note').textContent = '-';
                document.getElementById('frequency').textContent = '0 Hz';
                document.getElementById('confidence').textContent = 'Magnitude: 0';
            }
        }

        document.getElementById('toggleBtn').addEventListener('click', toggleListening);
