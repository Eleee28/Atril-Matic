// For the browser console
pub mod config;
pub mod note_track;
pub mod pitch_detector;
pub mod utils;

use config::AudioConfig;
use log::{debug, error, warn};
use serde::Deserialize;
use wasm_bindgen::prelude::*;

use crate::{
    note_track::{NoteTrack, NoteWindow},
    pitch_detector::PitchDetector,
    utils::SheetNote,
};

#[derive(Deserialize)]
struct InputSheetNote {
    note: String,
    start: u32,
    end: u32,
}

#[wasm_bindgen(start)]
pub fn start() {
    console_error_panic_hook::set_once();

    #[cfg(feature = "debug-logs")]
    console_log::init_with_level(log::Level::Debug).expect("failed to initialize logger");

    //#[cfg(not(feature = "debug-logs"))]
    //console_log::init_with_level(log::Level::Warn)
    //	.expect("failed to initialize logger");
}

#[wasm_bindgen]
pub struct AudioProcessor {
    pitch_detector: PitchDetector,
    note_track: NoteTrack,
    last_note: Option<crate::utils::Note>,
    last_magnitude: f64,
    stable_note: Option<crate::utils::Note>,
    stable_count: u8,
    candidate_note: Option<crate::utils::Note>,
    candidate_count: u8,
}

// Public WASM API
#[wasm_bindgen]
impl AudioProcessor {
    #[wasm_bindgen(constructor)]
    pub fn new(sample_rate: f64, fft_size: usize) -> AudioProcessor {
        let config = AudioConfig {
            sample_rate,
            fft_size,
            window_size: fft_size,
            ..AudioConfig::default()
        };

        Self::from_config(config).expect("Invalid default AudioProcessor configuration")
    }

    pub fn new_with_config(config_json: &str) -> Result<AudioProcessor, JsValue> {
        let config: AudioConfig = serde_json::from_str(config_json).map_err(|error| {
            JsValue::from_str(&format!("Invalid configuration JSON: {}", error))
        })?;

        // Initialize AudioProcessor
        Self::from_config(config).map_err(|error| JsValue::from_str(&error))
    }

    pub fn add_track(&mut self, track: Vec<SheetNote>) {
        self.note_track.add_track(&track);
        self.last_note = None;
        self.last_magnitude = 0.0;
        self.stable_note = None;
        self.stable_count = 0;
        self.candidate_note = None;
        self.candidate_count = 0;
    }

    pub fn add_track_json(&mut self, notes_json: &str) -> Result<(), String> {
        // debug!("Received JSON: {}", notes_json)); // DEBUG

        let input_notes: Vec<InputSheetNote> =
            serde_json::from_str(notes_json).map_err(|error| error.to_string())?;

        let track: Result<Vec<SheetNote>, String> = input_notes
            .into_iter()
            .map(|input_note| {
                let note = parse_note_name(&input_note.note)?;

                Ok(SheetNote {
                    note,
                    start_time_ms: input_note.start,
                    end_time_ms: input_note.end,
                })
            })
            .collect();

        debug!("Received {} notes", track.clone()?.len()); // DEBUG

        for note in &track.clone()? {
            // DEBUG
            debug!(
                "{:?} octave={} start={} end={}",
                note.note.note_value, note.note.octave, note.start_time_ms, note.end_time_ms
            );
        }

        self.note_track.add_track(&track?);
        self.last_note = None;
        self.last_magnitude = 0.0;
        self.stable_note = None;
        self.stable_count = 0;
        self.candidate_note = None;
        self.candidate_count = 0;
        Ok(())
    }

    pub fn cursor_location_from_mic_input(&mut self, data: &[u8]) -> Option<u32> {
        debug!("Samples received: {}", data.len()); // DEBUG

        let detected = self.pitch_detector.detect_pitch_details(data);

        match detected.note.note_value {
            Some(note_value) => {
                debug!("Detected note: {:?}{}", note_value, detected.note.octave);

                let detected_note = detected.note;

                // Debounce/stabilize note to ignore brief harmonic/outlier frames.
                if self.candidate_note.as_ref() == Some(&detected_note) {
                    self.candidate_count = self.candidate_count.saturating_add(1);
                } else {
                    self.candidate_note = Some(detected_note);
                    self.candidate_count = 1;
                }

                // Ignore brief octave-jump outliers (common harmonic errors like B4->B5).
                if let Some(stable) = &self.stable_note {
                    if *stable != detected_note && is_octave_jump(stable, &detected_note) {
                        if self.candidate_count < 3 {
                            // Don't poison tracking/query state with harmonic blip.
                            return self.note_track.last_cursor_timestamp();
                        }
                    }
                }

                let is_new_onset = match &self.last_note {
                    Some(prev) => *prev != detected_note,
                    None => false,
                };

                if is_new_onset {
                    // Pitch changed: allow tracker to move past current window.
                    self.note_track.reset_break_flag();
                }

                self.last_note = Some(detected_note);
                self.last_magnitude = detected.magnitude;
                self.stable_note = Some(detected_note);
                self.stable_count = self.stable_count.saturating_add(1);

                let note_window = NoteWindow { notes: vec![detected_note] };
                self.note_track.push_query_slice(note_window);

                let position = self.note_track.match_position();
                match position {
                    Some(timestamp) => {
                        debug!("Matched cursor timestamp: {}", timestamp);
                    }
                    None => {
                        warn!("No cursor match found");
                    }
                }

                position
            }
            None => {
                warn!("No note detected");
                self.note_track.reset_break_flag();
                self.last_note = None;
                self.last_magnitude = 0.0;
                self.stable_note = None;
                self.stable_count = 0;
                self.candidate_note = None;
                self.candidate_count = 0;
                None
            }
        }
    }

    pub fn detect_pitch_details(&mut self, samples: &[u8]) -> Result<String, JsValue> {
        let detected = self.pitch_detector.detect_pitch_details(samples);

        let note = detected
            .note
            .note_value
            .map(|value| format!("{}{}", value.name(), detected.note.octave));

        let result = serde_json::json!({
            "note": note,
            "frequency": detected.frequency,
            "magnitude": detected.magnitude,
        });

        serde_json::to_string(&result).map_err(|error| JsValue::from_str(&error.to_string()))
    }
}

// Internal Rust Implementation
impl AudioProcessor {
    fn from_config(config: AudioConfig) -> Result<Self, String> {
        config.validate()?; // Validate config

        // Initialize PitchDetector
        let pitch_detector = PitchDetector::new(config.clone());

        // Initialize NoteTrack
        let note_track = NoteTrack::new(config.clone());

        Ok(Self {
            pitch_detector,
            note_track,
            last_note: None,
            last_magnitude: 0.0,
            stable_note: None,
            stable_count: 0,
            candidate_note: None,
            candidate_count: 0,
        })
    }
}

fn is_octave_jump(a: &crate::utils::Note, b: &crate::utils::Note) -> bool {
    match (a.note_value, b.note_value) {
        (Some(va), Some(vb)) => {
            let same_pitch_class = core::mem::discriminant(&va) == core::mem::discriminant(&vb);
            same_pitch_class && (a.octave - b.octave).abs() >= 1
        }
        _ => false,
    }
}

fn parse_note_name(note_name: &str) -> Result<crate::utils::Note, String> {
    if note_name.len() < 2 {
        error!("Invalid note name: {}", note_name);
        return Err("Invalid note name".to_string());
    }

    let octave_start = note_name
        .find(|character: char| character.is_ascii_digit() || character == '-')
        .ok_or_else(|| "Note octave is missing".to_string())?;

    let (note_part, octave_part) = note_name.split_at(octave_start);

    let note_value = match note_part {
        "B#" | "C" => crate::utils::NoteValue::C,
        "B##" | "C#" | "Db" => crate::utils::NoteValue::CSharp,
        "C##" | "D" | "Ebb" => crate::utils::NoteValue::D,
        "D#" | "Eb" => crate::utils::NoteValue::DSharp,
        "D##" | "E" | "Fbb" => crate::utils::NoteValue::E,
        "E#" | "F" | "Gbb" => crate::utils::NoteValue::F,
        "E##" | "F#" | "Gb" => crate::utils::NoteValue::FSharp,
        "F##" | "G" | "Abb" => crate::utils::NoteValue::G,
        "G#" | "Ab" => crate::utils::NoteValue::GSharp,
        "G##" | "A" | "Bbb" => crate::utils::NoteValue::A,
        "A#" | "Bb" | "Cbb" => crate::utils::NoteValue::ASharp,
        "A##" | "B" | "Cb" => crate::utils::NoteValue::B,
        _ => {
            error!("Invalid note value: {}", note_part);
            return Err(format!("Invalid note value: {}", note_part));
        }
    };

    let octave = octave_part
        .parse::<i32>()
        .map_err(|_| "Invalid note octave".to_string())?;

    Ok(crate::utils::Note {
        note_value: Some(note_value),
        octave,
    })
}

#[cfg(not(target_arch = "wasm32"))]
pub fn init_logger() {
    let _ = env_logger::builder().is_test(cfg!(test)).try_init();
}

#[cfg(target_arch = "wasm32")]
pub fn init_logger() {
    let _ = console_log::init_with_level(log::Level::Debug);
}
