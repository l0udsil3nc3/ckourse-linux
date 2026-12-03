use crate::db::{self, DbState};
use crate::subtitle;
use rusqlite::Connection;

#[tauri::command]
pub fn toggle_lesson_completed(
    state: tauri::State<'_, DbState>,
    lesson_id: i64,
) -> Result<bool, String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    db::toggle_lesson_completed(&conn, lesson_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_last_watched(
    state: tauri::State<'_, DbState>,
    course_id: i64,
    lesson_id: i64,
) -> Result<(), String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    db::set_last_watched(&conn, course_id, lesson_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_resume_target(
    state: tauri::State<'_, DbState>,
) -> Result<Option<db::ResumeTarget>, String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    db::get_resume_target(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_recent_lessons(
    state: tauri::State<'_, DbState>,
    limit: usize,
) -> Result<Vec<db::RecentLesson>, String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    recent_lessons_by_course(&conn, limit).map_err(|e| e.to_string())
}

fn recent_lessons_by_course(
    conn: &Connection,
    limit: usize,
) -> rusqlite::Result<Vec<db::RecentLesson>> {
    let mut stmt = conn.prepare(
        "WITH ranked AS (
             SELECT l.id, s.course_id, l.title, l.last_position, l.duration, l.last_watched_at,
                    ROW_NUMBER() OVER (
                        PARTITION BY s.course_id
                        ORDER BY l.last_watched_at DESC, l.is_last_watched DESC, l.id DESC
                    ) AS course_rank
             FROM lessons l
             JOIN sections s ON s.id = l.section_id
             WHERE l.last_watched_at IS NOT NULL
         )
         SELECT r.id, r.course_id, c.title, r.title, c.accent_color,
                r.last_position, r.duration, r.last_watched_at
         FROM ranked r
         JOIN courses c ON c.id = r.course_id
         WHERE r.course_rank = 1
         ORDER BY r.last_watched_at DESC, r.id DESC
         LIMIT ?1",
    )?;
    let rows = stmt.query_map([limit.clamp(1, 10) as i64], |row| {
        Ok(db::RecentLesson {
            lesson_id: row.get(0)?,
            course_id: row.get(1)?,
            course_title: row.get(2)?,
            lesson_title: row.get(3)?,
            accent_color: row.get(4)?,
            last_position: row.get(5)?,
            duration: row.get(6)?,
            last_watched_at: row.get(7)?,
        })
    })?;
    rows.collect()
}

#[tauri::command]
pub fn save_lesson_position(
    state: tauri::State<'_, DbState>,
    lesson_id: i64,
    position: f64,
) -> Result<(), String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    db::save_lesson_position(&conn, lesson_id, position).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_lesson_duration(
    state: tauri::State<'_, DbState>,
    lesson_id: i64,
    duration: i64,
) -> Result<(), String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    db::update_lesson_duration(&conn, lesson_id, duration).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_lesson_subtitles(
    state: tauri::State<'_, DbState>,
    lesson_id: i64,
) -> Result<Vec<db::Subtitle>, String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    db::get_lesson_subtitles(&conn, lesson_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_subtitle_vtt(path: String) -> Result<String, String> {
    if let Some(file_id) = path.strip_prefix("gdrive:") {
        let bytes = crate::google::fetch_file_bytes(file_id.to_string(), 64 * 1024 * 1024).await?;
        subtitle::convert_bytes_to_vtt(&bytes)
    } else if path.starts_with(crate::remote::URI_PREFIX) {
        let bytes = crate::remote::read_uri(&path).await?;
        subtitle::convert_bytes_to_vtt(&bytes)
    } else {
        subtitle::read_as_vtt(&path)
    }
}

#[tauri::command]
pub fn get_all_favorites(
    state: tauri::State<'_, DbState>,
) -> Result<Vec<db::FavoriteLesson>, String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    db::get_all_favorites(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn toggle_favorite(state: tauri::State<'_, DbState>, lesson_id: i64) -> Result<bool, String> {
    let conn = state.conn.lock().map_err(|e| e.to_string())?;
    db::toggle_favorite(&conn, lesson_id).map_err(|e| e.to_string())
}
