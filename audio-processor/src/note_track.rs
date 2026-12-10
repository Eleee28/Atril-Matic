use std::collections::{HashSet, VecDeque};

use log::debug;

use crate::utils::{Note, SheetNote};
use crate::config::AudioConfig;
#[derive(Clone)]
pub struct NoteWindow {
    pub notes: Vec<Note>,
}
pub struct NoteTimeStamp {
    pub start_time_ms: u32,
    pub end_time_ms: u32,
}

pub struct NoteTrack {
    notes_track: Vec<SheetNote>,
    processed_track: Vec<(NoteWindow, NoteTimeStamp)>,
    query: VecDeque<NoteWindow>, // rolling query window
    last_position: Option<usize>,
	recover_from: Option<usize>, // last known position
    query_head: usize, // first query slice not yet consumed by tracking
    frozen_count: u32, // consecutive tracking rejections
    break_in_between_notes: bool,

	config: AudioConfig,
}
impl NoteTrack {
    pub fn new(config: AudioConfig) -> Self {
        NoteTrack {
            notes_track: Vec::new(),
            processed_track: Vec::new(),
            query: VecDeque::new(),
            last_position: None,
			recover_from: None,
            query_head: 0,
            frozen_count: 0,
            break_in_between_notes: false,
			config,
        }
    }
    pub fn reset_break_flag(&mut self) {
        self.break_in_between_notes = true;
    }
    pub fn add_track(&mut self, track: &[SheetNote]) {
        //i assume the track is ordered by start time and is not empty
        self.notes_track.extend(track.iter().copied());
        self.query.clear();
        self.query_head = 0;
        self.frozen_count = 0;
        self.last_position = None;
		self.recover_from = None;
        self.break_in_between_notes = false;
        let mut windows = Vec::<(NoteWindow, NoteTimeStamp)>::new();
        let mut break_points = HashSet::new();
        for note in track {
            break_points.insert(note.start_time_ms);
            break_points.insert(note.end_time_ms);
        }
        let mut breakpoint_vec = break_points.iter().cloned().collect::<Vec<u32>>();
        breakpoint_vec.sort();
        if breakpoint_vec.is_empty() {
            self.processed_track.clear();
            return;
        }
        let mut prev_break_point = breakpoint_vec[0];
        for break_point in breakpoint_vec.iter().skip(1) {
            let to_push = (
                NoteWindow {
                    notes: track
                        .iter()
                        .filter(|sheet_note| {
                            sheet_note.start_time_ms <= prev_break_point
                                && sheet_note.end_time_ms >= *break_point
                        })
                        .map(|sheet_note| sheet_note.note.clone())
                        .collect(),
                },
                NoteTimeStamp {
                    start_time_ms: prev_break_point,
                    end_time_ms: *break_point,
                },
            );

            prev_break_point = *break_point;
            if !to_push.0.notes.is_empty() {
                windows.push(to_push);
            }
        }
        self.processed_track = windows
    }
    pub fn processed_track(&self) -> &[(NoteWindow, NoteTimeStamp)] {
        &self.processed_track
    }
    pub fn push_query_slice(&mut self, notes: NoteWindow) {
        if self.query.len() == self.config.query_capacity {
            self.query.pop_front();
            self.query_head = self.query_head.saturating_sub(1);
        }
        self.query.push_back(notes);
    }
    fn dtw(&self,
        query: &VecDeque<NoteWindow>,
        reference: &[(NoteWindow, NoteTimeStamp)],
		prefer: Option<usize>,
    ) -> Option<usize> {
        let (n, m) = (query.len(), reference.len());
        if n == 0 || m == 0 {
            return None;
        }

        let mut d = vec![vec![f64::INFINITY; m + 1]; n + 1];
        for j in 0..=m {
            d[0][j] = 0.0;
        } // free start

        for i in 1..=n {
            for j in 1..=m {
                let c = crate::utils::dtw_cost(&query[i - 1].notes, &reference[j - 1].0.notes);
                d[i][j] = c + d[i - 1][j - 1].min(d[i - 1][j]).min(d[i][j - 1]);
            }
        }

		// Keep the position before reseting to avoid always going to the beginning
		let distance = |j: usize| prefer.map_or(0, |p| (j - 1).abs_diff(p));
        let (mut best_j, mut best_cost) = (1usize, d[n][1] / n as f64);
        for j in 2..=m {
            let avg = d[n][j] / n as f64; // open-end
			let tie = (avg - best_cost).abs() < 1e-9;
            if avg < best_cost - 1e-9 || (tie && distance(j) < distance(best_j)) {
                best_cost = avg;
                best_j = j;
            }
        }
        debug!(
            "Best accept: {} best j: {}",
            best_cost.to_string(),
            best_j.to_string()
        ); // DEBUG
        (best_cost <= self.config.accept_threshold).then_some(best_j - 1)
    }
    pub fn match_position(&mut self) -> Option<u32> {
        if self.processed_track.is_empty() {
            return None;
        }

        let position = match self.last_position {
            None => {
                let calc_pos = Self::dtw(self, &self.query, &self.processed_track, self.recover_from)?;
                self.query_head = self.query.len();
				// When last_position is None we also need to set this, otherwise,
				// if the flag was true from an earlier silence, the next call skips
				// the hold check and jumps one window forward even if the same note is still sounding
				self.break_in_between_notes = false;
				self.frozen_count = 0;
                calc_pos
            }
            Some(position) => {
                let tail: Vec<NoteWindow> =
                    self.query.iter().skip(self.query_head).cloned().collect();
                if tail.is_empty() {
                    return None;
                }
                let len = self.processed_track.len();
                let mut offset_index = 0usize;

                for tail_window in tail {
                    if position + offset_index >= len {
                        break;
                    }

                    // Hold while the player is still sounding a note that belongs
                    // to the window the cursor is already on.
                    if !self.break_in_between_notes
                        && window_matches(
                            &self.processed_track[position + offset_index].0.notes,
                            &tail_window.notes,
                        )
                    {
                        self.query_head = self.query.len();
                        self.frozen_count = 0;
                        self.break_in_between_notes = false;
                        return Some(
                            self.processed_track[position + offset_index]
                                .1
                                .start_time_ms,
                        );
                    }

                    // The player moved on: walk forward to the next window that
                    // actually contains the note. A pending break means the note
                    // was re-struck after a rest, so the current window does not
                    // count as a match.
                    let search_from =
                        position + offset_index + usize::from(self.break_in_between_notes);
                    let found = (search_from..len).find(|&i| {
                        window_matches(&self.processed_track[i].0.notes, &tail_window.notes)
                    });

                    match found {
                        Some(target) => {
                            offset_index = target - position;
                            self.break_in_between_notes = false;
                            self.frozen_count = 0;
                        }
                        None => {
							// Consume the slice that didn't match (otherwise it will be first for every call)
							// even when the correct note follows, each call failed on the same stale note (that was not consumed)
							self.query_head = self.query.len();
                            // The note is not ahead of the cursor: freeze here and
                            // only re-readjust from scratch once the player has
                            // been rejected too many times in a row.
                            self.frozen_count += 1;
                            if self.frozen_count > self.config.recover_after {
								self.recover_from = self.last_position;
                                self.last_position = None;
                            }
                            return None;
                        }
                    }
                }

                self.query_head = self.query.len();
                if position + offset_index >= len {
                    return Some(self.processed_track[position].1.end_time_ms);
                }
                position + offset_index
            }
        };
        self.last_position = Some(position);
        Some(self.processed_track[position].1.start_time_ms)
    }
}

/// True when every note the player is currently sounding belongs to the
/// reference window. A single played note matches a chord window when it is one
/// of that window's notes, so chord windows are reachable from single-note
/// input.
fn window_matches(reference: &[Note], played: &[Note]) -> bool {
    !played.is_empty() && played.iter().all(|p| reference.contains(p))
}
