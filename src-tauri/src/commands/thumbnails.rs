use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use rusqlite::params;
use sha2::{Digest, Sha256};
use tauri::{ipc::Response, Manager};

use crate::{db::DbState, parser::find_bundled_bin};

// Serialize extraction so a screen of notes cannot spawn a decoder per card.
static EXTRACTOR: Mutex<()> = Mutex::new(());
const MAX_JPEG_BYTES: u64 = 2 * 1024 * 1024;

/// Only imported note videos can be read; callers cannot supply arbitrary paths.
/// Remote sources deliberately retain the cover, as upstream does.
#[tauri::command]
pub async fn get_note_frame(
    app: tauri::AppHandle,
    state: tauri::State<'_, DbState>,
    note_id: i64,
    seconds: f64,
) -> Result<Response, String> {
    validate_seconds(seconds)?;
    let path: String = {
        let conn = state.conn.lock().map_err(|e| e.to_string())?;
        conn.query_row(
            "SELECT COALESCE(NULLIF(n.video_path, ''), l.video_path, '')
             FROM notes n LEFT JOIN lessons l ON l.id = n.lesson_id
             WHERE n.id = ?1",
            params![note_id],
            |row| row.get(0),
        )
        .map_err(|e| format!("Cannot resolve note video: {e}"))?
    };
    if path.is_empty() || path.starts_with("gdrive:") || path.starts_with("srv:") {
        return Err("Frame previews are available for local videos only".into());
    }
    let cache = app
        .path()
        .app_cache_dir()
        .map_err(|e| e.to_string())?
        .join("note-frames");
    tauri::async_runtime::spawn_blocking(move || extract_frame(Path::new(&path), seconds, &cache))
        .await
        .map_err(|e| e.to_string())?
        .map(Response::new)
}

fn validate_seconds(seconds: f64) -> Result<(), String> {
    if !seconds.is_finite() || seconds < 0.0 || seconds > 604800.0 {
        return Err("Invalid frame timestamp".into());
    }
    Ok(())
}

fn read_jpeg(path: &Path) -> Result<Vec<u8>, String> {
    let size = std::fs::metadata(path).map_err(|e| e.to_string())?.len();
    if size == 0 || size > MAX_JPEG_BYTES {
        return Err("Invalid thumbnail size".into());
    }
    let bytes = std::fs::read(path).map_err(|e| e.to_string())?;
    if !bytes.starts_with(&[0xff, 0xd8, 0xff]) {
        return Err("Frame extraction produced no JPEG".into());
    }
    Ok(bytes)
}

fn extract_frame(path: &Path, seconds: f64, cache: &Path) -> Result<Vec<u8>, String> {
    validate_seconds(seconds)?;
    let metadata = std::fs::metadata(path).map_err(|e| format!("Video unavailable: {e}"))?;
    if !metadata.is_file() {
        return Err("Video is not a file".into());
    }
    // Invalidate when the source changes, and keep the actual requested time,
    // not just a keyframe or a rounded second.
    let identity = format!(
        "v1|{}|{}|{:?}|{seconds:.6}",
        path.to_string_lossy(),
        metadata.len(),
        metadata.modified().ok(),
    );
    let key = format!("{:x}", Sha256::digest(identity.as_bytes()));
    let output = cache.join(format!("{key}.jpg"));
    if let Ok(bytes) = read_jpeg(&output) {
        return Ok(bytes);
    }
    let _guard = EXTRACTOR.lock().map_err(|e| e.to_string())?;
    if let Ok(bytes) = read_jpeg(&output) {
        return Ok(bytes);
    }
    std::fs::create_dir_all(cache).map_err(|e| e.to_string())?;
    let temporary = cache.join(format!("{key}.{}.tmp", std::process::id()));
    let result = render_frame(path, seconds, &temporary).and_then(|()| read_jpeg(&temporary));
    if result.is_ok() {
        let _ = std::fs::rename(&temporary, &output);
    }
    let _ = std::fs::remove_file(&temporary);
    result
}

fn render_frame(path: &Path, seconds: f64, output: &PathBuf) -> Result<(), String> {
    let ffmpeg = find_bundled_bin("ffmpeg").unwrap_or_else(|| PathBuf::from("ffmpeg"));
    // Input -ss with accurate seeking decodes/discards from the preceding
    // keyframe to the requested moment. No video file is rewritten.
    let mut child = Command::new(ffmpeg)
        .args([
            "-nostdin",
            "-v",
            "error",
            "-y",
            "-threads",
            "1",
            "-ss",
            &format!("{seconds:.6}"),
            "-i",
        ])
        .arg(path)
        .args([
            "-map",
            "0:v:0",
            "-frames:v",
            "1",
            "-an",
            "-sn",
            "-vf",
            "scale=480:270:force_original_aspect_ratio=decrease",
            "-threads",
            "1",
            "-c:v",
            "mjpeg",
            "-q:v",
            "3",
            "-f",
            "image2",
        ])
        .arg(output)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("Cannot start frame extractor: {e}"))?;
    let start = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                return if status.success() {
                    Ok(())
                } else {
                    Err("Could not decode this video frame".into())
                }
            }
            Ok(None) if start.elapsed() < Duration::from_secs(15) => {
                std::thread::sleep(Duration::from_millis(25));
            }
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("Frame extraction timed out or failed".into());
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_invalid_timestamps() {
        for seconds in [-1.0, f64::NAN, f64::INFINITY, 604801.0] {
            assert!(validate_seconds(seconds).is_err());
        }
        assert!(validate_seconds(0.0).is_ok());
        assert!(validate_seconds(534.0).is_ok());
    }

    #[test]
    #[ignore = "requires FFmpeg; run explicitly with staged sidecars"]
    fn extracts_the_requested_frame_and_reuses_cache() {
        let ffmpeg = find_bundled_bin("ffmpeg").unwrap_or_else(|| PathBuf::from("ffmpeg"));
        let dir = std::env::temp_dir().join(format!("ckourse-frame-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let video = dir.join("two-colors.mkv");
        // A long GOP spanning the color transition catches accidental
        // keyframe-only extraction: 1.5s must be blue, not the initial red.
        let generated = Command::new(&ffmpeg)
            .args([
                "-nostdin",
                "-v",
                "error",
                "-y",
                "-f",
                "lavfi",
                "-i",
                "color=c=red:s=64x64:r=10:d=1",
                "-f",
                "lavfi",
                "-i",
                "color=c=blue:s=64x64:r=10:d=1",
                "-filter_complex",
                "[0:v][1:v]concat=n=2:v=1:a=0",
                "-c:v",
                "mpeg4",
                "-g",
                "100",
                "-sc_threshold",
                "0",
            ])
            .arg(&video)
            .output()
            .unwrap();
        assert!(
            generated.status.success(),
            "{}",
            String::from_utf8_lossy(&generated.stderr)
        );
        let cache = dir.join("cache");
        let red = extract_frame(&video, 0.5, &cache).unwrap();
        let blue = extract_frame(&video, 1.5, &cache).unwrap();
        assert_ne!(red, blue);
        assert_eq!(blue, extract_frame(&video, 1.5, &cache).unwrap());
        assert_eq!(std::fs::read_dir(&cache).unwrap().count(), 2);
        let jpg = dir.join("blue.jpg");
        std::fs::write(&jpg, &blue).unwrap();
        let pixel = Command::new(&ffmpeg)
            .args(["-v", "error", "-i"])
            .arg(&jpg)
            .args([
                "-vf",
                "scale=1:1",
                "-frames:v",
                "1",
                "-pix_fmt",
                "rgb24",
                "-f",
                "rawvideo",
                "pipe:1",
            ])
            .output()
            .unwrap();
        assert!(pixel.status.success());
        assert!(
            pixel.stdout[2] > 200 && pixel.stdout[0] < 30,
            "{:?}",
            pixel.stdout
        );
        std::fs::remove_dir_all(dir).unwrap();
    }
}
