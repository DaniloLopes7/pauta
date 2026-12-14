use base64::{Engine, engine::general_purpose::STANDARD};
use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use image::{DynamicImage, GrayImage, Luma, Rgb, RgbImage};
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::io::Cursor;
use std::path::Path;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct LousaConfig {
    pub aviso_pct: f64,
    pub recusa_pct: f64,
    pub min_blob_pct: f64,
    pub kernel_px: f64,
    pub ref_width: u32,
    pub rectified_width: u32,
    pub preview_width: u32,
    pub send_max_side: u32,
    pub jpeg_quality: u8,
    pub blur_min: f64,
    pub dark_ratio: f64,
    pub color_delta: f64,
    pub permitir_aceitar: bool,
    pub retry_seconds: Vec<u64>,
}

impl Default for LousaConfig {
    fn default() -> Self {
        Self {
            aviso_pct: 1.5,
            recusa_pct: 5.0,
            min_blob_pct: 0.2,
            kernel_px: 45.0,
            ref_width: 2800,
            rectified_width: 2800,
            preview_width: 1200,
            send_max_side: 1800,
            jpeg_quality: 88,
            blur_min: 45.0,
            dark_ratio: 0.55,
            color_delta: 0.30,
            permitir_aceitar: true,
            retry_seconds: vec![60, 300, 900, 1800, 3600],
        }
    }
}

#[derive(Clone, Debug)]
pub struct PhotoMeta {
    pub orientation: u32,
    pub taken_at: Option<String>,
}

pub struct Detection {
    pub corners: [[f64; 2]; 4],
    pub confidence: f64,
}

pub struct Analysis {
    pub estado: &'static str,
    pub motivos: Vec<String>,
    pub cobertura: f64,
    pub preview_jpeg: Vec<u8>,
    pub mask_jpeg: Vec<u8>,
}

struct Line {
    theta: usize,
    rho: i32,
    votes: u32,
}

fn normalize_datetime(raw: &str) -> Option<String> {
    let clean = raw.trim().trim_matches('"').trim();
    if clean.is_empty() || clean.starts_with("0000") {
        return None;
    }
    let normalized = clean.replace(' ', "T");
    let candidate = normalized.get(0..19).unwrap_or(&normalized).to_string();
    if candidate.len() >= 10 {
        Some(candidate)
    } else {
        None
    }
}

pub fn read_meta(path: &Path) -> PhotoMeta {
    let mut meta = PhotoMeta {
        orientation: 1,
        taken_at: None,
    };
    let Ok(file) = std::fs::File::open(path) else {
        return meta;
    };
    let mut reader = std::io::BufReader::new(file);
    let Ok(exif) = exif::Reader::new().read_from_container(&mut reader) else {
        return meta;
    };
    if let Some(field) = exif.get_field(exif::Tag::Orientation, exif::In::PRIMARY) {
        if let Some(value) = field.value.get_uint(0) {
            if (1..=8).contains(&value) {
                meta.orientation = value;
            }
        }
    }
    let taken = exif
        .get_field(exif::Tag::DateTimeOriginal, exif::In::PRIMARY)
        .or_else(|| exif.get_field(exif::Tag::DateTime, exif::In::PRIMARY))
        .map(|field| field.display_value().to_string())
        .and_then(|value| normalize_datetime(&value));
    meta.taken_at = taken;
    meta
}

pub fn load_photo(path: &Path) -> Result<(DynamicImage, PhotoMeta), String> {
    let meta = read_meta(path);
    let image = image::open(path).map_err(|error| format!("abrir imagem: {error}"))?;
    Ok((apply_orientation(image, meta.orientation), meta))
}

pub fn apply_orientation(image: DynamicImage, orientation: u32) -> DynamicImage {
    let buffer = image.into_rgba8();
    let rotated = match orientation {
        2 => image::imageops::flip_horizontal(&buffer),
        3 => image::imageops::rotate180(&buffer),
        4 => image::imageops::flip_vertical(&buffer),
        5 => image::imageops::flip_horizontal(&image::imageops::rotate90(&buffer)),
        6 => image::imageops::rotate90(&buffer),
        7 => image::imageops::flip_horizontal(&image::imageops::rotate270(&buffer)),
        8 => image::imageops::rotate270(&buffer),
        _ => buffer,
    };
    DynamicImage::ImageRgba8(rotated)
}

pub fn resize_max(image: &DynamicImage, max_side: u32) -> RgbImage {
    let rgb = image.to_rgb8();
    let (width, height) = rgb.dimensions();
    let longest = width.max(height);
    if longest <= max_side || longest == 0 {
        return rgb;
    }
    let scale = max_side as f64 / longest as f64;
    let target_w = ((width as f64 * scale).round() as u32).max(1);
    let target_h = ((height as f64 * scale).round() as u32).max(1);
    image::imageops::resize(&rgb, target_w, target_h, FilterType::Lanczos3)
}

fn sobel(gray: &GrayImage) -> Vec<f32> {
    let (width, height) = gray.dimensions();
    let mut magnitude = vec![0f32; (width * height) as usize];
    if width < 3 || height < 3 {
        return magnitude;
    }
    let at = |x: i32, y: i32| -> f32 {
        let x = x.clamp(0, width as i32 - 1) as u32;
        let y = y.clamp(0, height as i32 - 1) as u32;
        gray.get_pixel(x, y)[0] as f32
    };
    for y in 1..height as i32 - 1 {
        for x in 1..width as i32 - 1 {
            let gx = -at(x - 1, y - 1) - 2.0 * at(x - 1, y) - at(x - 1, y + 1)
                + at(x + 1, y - 1)
                + 2.0 * at(x + 1, y)
                + at(x + 1, y + 1);
            let gy = -at(x - 1, y - 1) - 2.0 * at(x, y - 1) - at(x + 1, y - 1)
                + at(x - 1, y + 1)
                + 2.0 * at(x, y + 1)
                + at(x + 1, y + 1);
            magnitude[(y as u32 * width + x as u32) as usize] = (gx * gx + gy * gy).sqrt();
        }
    }
    magnitude
}

fn hough(magnitude: &[f32], width: u32, height: u32, threshold: f32) -> Vec<Line> {
    let diagonal = ((width * width + height * height) as f64).sqrt().ceil() as i32;
    let rho_count = (2 * diagonal + 1) as usize;
    let mut accum = vec![0u32; 180 * rho_count];
    let (sin, cos): (Vec<f64>, Vec<f64>) = (0..180)
        .map(|theta| {
            let rad = (theta as f64).to_radians();
            (rad.sin(), rad.cos())
        })
        .unzip();
    for y in 0..height {
        for x in 0..width {
            if magnitude[(y * width + x) as usize] < threshold {
                continue;
            }
            for theta in 0..180 {
                let rho = (x as f64 * cos[theta] + y as f64 * sin[theta]).round() as i32;
                let index = theta * rho_count + (rho + diagonal) as usize;
                accum[index] += 1;
            }
        }
    }
    let mut cells: Vec<(u32, usize, i32)> = Vec::new();
    for theta in 0..180 {
        for rho in 0..rho_count {
            let votes = accum[theta * rho_count + rho];
            if votes > 12 {
                cells.push((votes, theta, rho as i32 - diagonal));
            }
        }
    }
    cells.sort_by(|left, right| right.0.cmp(&left.0));
    let mut kept: Vec<Line> = Vec::new();
    for (votes, theta, rho) in cells {
        if kept.len() >= 24 {
            break;
        }
        let close = kept.iter().any(|line| {
            let dtheta = (line.theta as i32 - theta as i32).abs();
            let dtheta = dtheta.min(180 - dtheta);
            let drho = (line.rho - rho).abs();
            dtheta <= 8 && drho <= 22
        });
        if !close {
            kept.push(Line { theta, rho, votes });
        }
    }
    kept
}

fn intersect(horizontal: &Line, vertical: &Line) -> (f64, f64) {
    let a = (horizontal.theta as f64).to_radians();
    let b = (vertical.theta as f64).to_radians();
    let det = a.cos() * b.sin() - a.sin() * b.cos();
    if det.abs() < 1e-6 {
        return (f64::NAN, f64::NAN);
    }
    let x = (horizontal.rho as f64 * b.sin() - a.sin() * vertical.rho as f64) / det;
    let y = (a.cos() * vertical.rho as f64 - horizontal.rho as f64 * b.cos()) / det;
    (x, y)
}

fn area(quad: &[(f64, f64); 4]) -> f64 {
    let mut sum = 0.0;
    for index in 0..4 {
        let (x1, y1) = quad[index];
        let (x2, y2) = quad[(index + 1) % 4];
        sum += x1 * y2 - x2 * y1;
    }
    (sum / 2.0).abs()
}

fn inset_corners() -> [[f64; 2]; 4] {
    let margin = 0.035;
    [
        [margin, margin],
        [1.0 - margin, margin],
        [1.0 - margin, 1.0 - margin],
        [margin, 1.0 - margin],
    ]
}

pub fn detect_corners(image: &DynamicImage) -> Detection {
    let work = resize_max(image, 640);
    let (width, height) = work.dimensions();
    let gray = DynamicImage::ImageRgb8(work.clone()).to_luma8();
    let magnitude = sobel(&gray);
    let nonzero: Vec<f32> = magnitude
        .iter()
        .copied()
        .filter(|value| *value > 1.0)
        .collect();
    let mean = nonzero.iter().sum::<f32>() / nonzero.len().max(1) as f32;
    let var = nonzero
        .iter()
        .map(|value| (value - mean) * (value - mean))
        .sum::<f32>()
        / nonzero.len().max(1) as f32;
    let threshold = (mean + var.sqrt()).max(28.0);
    let lines = hough(&magnitude, width, height, threshold);

    let mut horizontals: Vec<&Line> = lines
        .iter()
        .filter(|line| {
            let theta = line.theta as i32;
            (theta - 90).abs() <= 28 || (theta - 90).abs() >= 152
        })
        .collect();
    let mut verticals: Vec<&Line> = lines
        .iter()
        .filter(|line| {
            let theta = line.theta as i32;
            theta <= 28 || theta >= 152
        })
        .collect();
    horizontals.sort_by(|left, right| right.votes.cmp(&left.votes));
    verticals.sort_by(|left, right| right.votes.cmp(&left.votes));

    fn pick_pair<'a>(candidates: &[&'a Line], min_gap: f64) -> Option<(&'a Line, &'a Line)> {
        for (index, first) in candidates.iter().enumerate() {
            for second in candidates.iter().skip(index + 1) {
                if (first.rho - second.rho).abs() as f64 >= min_gap {
                    return Some((first, second));
                }
            }
        }
        None
    }

    let Some((top, bottom)) = pick_pair(&horizontals, height as f64 * 0.18) else {
        return Detection {
            corners: inset_corners(),
            confidence: 0.0,
        };
    };
    let Some((left, right)) = pick_pair(&verticals, width as f64 * 0.18) else {
        return Detection {
            corners: inset_corners(),
            confidence: 0.0,
        };
    };

    let mut points = Vec::with_capacity(4);
    for horizontal in [top, bottom] {
        for vertical in [left, right] {
            let (x, y) = intersect(horizontal, vertical);
            if !x.is_finite() || !y.is_finite() {
                return Detection {
                    corners: inset_corners(),
                    confidence: 0.0,
                };
            }
            points.push((x, y));
        }
    }
    points.sort_by(|left, right| {
        left.1
            .partial_cmp(&right.1)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    let (mut top_points, mut bottom_points) = (points[0..2].to_vec(), points[2..4].to_vec());
    top_points.sort_by(|left, right| {
        left.0
            .partial_cmp(&right.0)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    bottom_points.sort_by(|left, right| {
        left.0
            .partial_cmp(&right.0)
            .unwrap_or(std::cmp::Ordering::Equal)
    });
    let quad = [
        top_points[0],
        top_points[1],
        bottom_points[1],
        bottom_points[0],
    ];

    let margin_x = width as f64 * 0.12;
    let margin_y = height as f64 * 0.12;
    let inside = quad.iter().all(|(x, y)| {
        *x >= -margin_x
            && *y >= -margin_y
            && *x <= width as f64 + margin_x
            && *y <= height as f64 + margin_y
    });
    let ratio = area(&quad) / (width as f64 * height as f64);
    let top_len = ((quad[1].0 - quad[0].0).powi(2) + (quad[1].1 - quad[0].1).powi(2)).sqrt();
    let bottom_len = ((quad[2].0 - quad[3].0).powi(2) + (quad[2].1 - quad[3].1).powi(2)).sqrt();
    let left_len = ((quad[3].0 - quad[0].0).powi(2) + (quad[3].1 - quad[0].1).powi(2)).sqrt();
    let right_len = ((quad[2].0 - quad[1].0).powi(2) + (quad[2].1 - quad[1].1).powi(2)).sqrt();

    let valid = inside
        && ratio > 0.25
        && top_len > width as f64 * 0.35
        && bottom_len > width as f64 * 0.35
        && left_len > height as f64 * 0.25
        && right_len > height as f64 * 0.25;
    if !valid {
        return Detection {
            corners: inset_corners(),
            confidence: 0.0,
        };
    }

    let votes = (top.votes + bottom.votes + left.votes + right.votes) as f64;
    let reference = 4.0 * width.max(height) as f64 * 0.35;
    let confidence = (votes / reference).clamp(0.0, 1.0) * (ratio / 0.6).min(1.0);
    Detection {
        corners: [
            [quad[0].0 / width as f64, quad[0].1 / height as f64],
            [quad[1].0 / width as f64, quad[1].1 / height as f64],
            [quad[2].0 / width as f64, quad[2].1 / height as f64],
            [quad[3].0 / width as f64, quad[3].1 / height as f64],
        ],
        confidence,
    }
}

fn sample_bilinear(source: &RgbImage, x: f32, y: f32) -> Rgb<u8> {
    let (width, height) = source.dimensions();
    let x = x.clamp(0.0, width as f32 - 1.001);
    let y = y.clamp(0.0, height as f32 - 1.001);
    let x0 = x.floor() as u32;
    let y0 = y.floor() as u32;
    let x1 = (x0 + 1).min(width - 1);
    let y1 = (y0 + 1).min(height - 1);
    let fx = x - x0 as f32;
    let fy = y - y0 as f32;
    let p00 = source.get_pixel(x0, y0);
    let p10 = source.get_pixel(x1, y0);
    let p01 = source.get_pixel(x0, y1);
    let p11 = source.get_pixel(x1, y1);
    let mut out = [0u8; 3];
    for channel in 0..3 {
        let top = p00[channel] as f32 * (1.0 - fx) + p10[channel] as f32 * fx;
        let bottom = p01[channel] as f32 * (1.0 - fx) + p11[channel] as f32 * fx;
        out[channel] = (top * (1.0 - fy) + bottom * fy).clamp(0.0, 255.0) as u8;
    }
    Rgb(out)
}

pub fn rectify(image: &DynamicImage, corners: &[[f64; 2]; 4], width: u32) -> RgbImage {
    let source = image.to_rgb8();
    let (src_w, src_h) = source.dimensions();
    let mut points = [(0f64, 0f64); 4];
    for (index, corner) in corners.iter().enumerate() {
        points[index] = (
            corner[0].clamp(0.0, 1.0) * src_w as f64,
            corner[1].clamp(0.0, 1.0) * src_h as f64,
        );
    }
    let distance =
        |a: (f64, f64), b: (f64, f64)| ((a.0 - b.0).powi(2) + (a.1 - b.1).powi(2)).sqrt();
    let top = distance(points[0], points[1]);
    let bottom = distance(points[3], points[2]);
    let left = distance(points[0], points[3]);
    let right = distance(points[1], points[2]);
    let avg_w = ((top + bottom) / 2.0).max(1.0);
    let avg_h = ((left + right) / 2.0).max(1.0);
    let out_w = width.max(64);
    let out_h = ((out_w as f64 * avg_h / avg_w).round() as u32).clamp(out_w / 4, out_w * 2);
    let (x0, y0) = points[0];
    let (x1, y1) = points[1];
    let (x2, y2) = points[2];
    let (x3, y3) = points[3];
    let dx1 = x1 - x2;
    let dx2 = x3 - x2;
    let dx3 = x0 - x1 + x2 - x3;
    let dy1 = y1 - y2;
    let dy2 = y3 - y2;
    let dy3 = y0 - y1 + y2 - y3;
    let (a, b, c, d, e, f, g, h) = if dx3.abs() < 1e-9 && dy3.abs() < 1e-9 {
        (x1 - x0, x3 - x0, x0, y1 - y0, y3 - y0, y0, 0.0, 0.0)
    } else {
        let den = dx1 * dy2 - dx2 * dy1;
        if den.abs() < 1e-9 {
            (x1 - x0, x3 - x0, x0, y1 - y0, y3 - y0, y0, 0.0, 0.0)
        } else {
            let g = (dx3 * dy2 - dx2 * dy3) / den;
            let h = (dx1 * dy3 - dx3 * dy1) / den;
            (
                x1 - x0 + g * x1,
                x3 - x0 + h * x3,
                x0,
                y1 - y0 + g * y1,
                y3 - y0 + h * y3,
                y0,
                g,
                h,
            )
        }
    };
    let mut out = RgbImage::new(out_w, out_h);
    for y in 0..out_h {
        let v = y as f64 / out_h as f64;
        for x in 0..out_w {
            let u = x as f64 / out_w as f64;
            let denom = g * u + h * v + 1.0;
            let sx = (a * u + b * v + c) / denom;
            let sy = (d * u + e * v + f) / denom;
            out.put_pixel(x, y, sample_bilinear(&source, sx as f32, sy as f32));
        }
    }
    out
}

fn histogram(values: &[u8]) -> [u32; 256] {
    let mut hist = [0u32; 256];
    for value in values {
        hist[*value as usize] += 1;
    }
    hist
}

fn percentile_from_hist(hist: &[u32; 256], total: u32, fraction: f64) -> u8 {
    if total == 0 {
        return 0;
    }
    let target = (total as f64 * fraction.clamp(0.0, 1.0)).round() as u32;
    let mut running = 0u32;
    for (value, count) in hist.iter().enumerate() {
        running += *count;
        if running >= target {
            return value as u8;
        }
    }
    255
}

fn morphology_pass(source: &GrayImage, radius: u32, erode: bool, vertical: bool) -> GrayImage {
    let (width, height) = source.dimensions();
    let mut out = GrayImage::new(width, height);
    let radius = radius as i32;
    if vertical {
        for x in 0..width {
            for y in 0..height {
                let mut best = if erode { 255u8 } else { 0u8 };
                for delta in -radius..=radius {
                    let yy = (y as i32 + delta).clamp(0, height as i32 - 1) as u32;
                    let value = source.get_pixel(x, yy)[0];
                    if erode {
                        if value < best {
                            best = value;
                        }
                    } else if value > best {
                        best = value;
                    }
                }
                out.put_pixel(x, y, Luma([best]));
            }
        }
    } else {
        for y in 0..height {
            for x in 0..width {
                let mut best = if erode { 255u8 } else { 0u8 };
                for delta in -radius..=radius {
                    let xx = (x as i32 + delta).clamp(0, width as i32 - 1) as u32;
                    let value = source.get_pixel(xx, y)[0];
                    if erode {
                        if value < best {
                            best = value;
                        }
                    } else if value > best {
                        best = value;
                    }
                }
                out.put_pixel(x, y, Luma([best]));
            }
        }
    }
    out
}

fn morphology(source: &GrayImage, radius: u32, erode: bool) -> GrayImage {
    if radius == 0 {
        return source.clone();
    }
    let horizontal = morphology_pass(source, radius, erode, false);
    morphology_pass(&horizontal, radius, erode, true)
}

fn open_mask(mask: &GrayImage, radius: u32) -> GrayImage {
    let eroded = morphology(mask, radius, true);
    morphology(&eroded, radius, false)
}

struct Blob {
    area: u32,
    x0: u32,
    y0: u32,
    x1: u32,
    y1: u32,
}

fn components(mask: &GrayImage) -> Vec<Blob> {
    let (width, height) = mask.dimensions();
    let mut visited = vec![false; (width * height) as usize];
    let mut blobs = Vec::new();
    let mut queue: VecDeque<(u32, u32)> = VecDeque::new();
    for y in 0..height {
        for x in 0..width {
            let index = (y * width + x) as usize;
            if visited[index] || mask.get_pixel(x, y)[0] == 0 {
                continue;
            }
            visited[index] = true;
            queue.push_back((x, y));
            let mut area = 0u32;
            let (mut x0, mut y0, mut x1, mut y1) = (x, y, x, y);
            while let Some((cx, cy)) = queue.pop_front() {
                area += 1;
                x0 = x0.min(cx);
                y0 = y0.min(cy);
                x1 = x1.max(cx);
                y1 = y1.max(cy);
                for dy in -1i32..=1 {
                    for dx in -1i32..=1 {
                        let nx = cx as i32 + dx;
                        let ny = cy as i32 + dy;
                        if nx < 0 || ny < 0 || nx >= width as i32 || ny >= height as i32 {
                            continue;
                        }
                        let ni = (ny as u32 * width + nx as u32) as usize;
                        if visited[ni] || mask.get_pixel(nx as u32, ny as u32)[0] == 0 {
                            continue;
                        }
                        visited[ni] = true;
                        queue.push_back((nx as u32, ny as u32));
                    }
                }
            }
            blobs.push(Blob {
                area,
                x0,
                y0,
                x1,
                y1,
            });
        }
    }
    blobs
}

fn blur_score(gray: &GrayImage) -> f64 {
    let (width, height) = gray.dimensions();
    if width < 3 || height < 3 {
        return 0.0;
    }
    let mut values: Vec<f64> = Vec::new();
    for y in 1..height - 1 {
        for x in 1..width - 1 {
            let center = gray.get_pixel(x, y)[0] as f64;
            let neighbors = gray.get_pixel(x - 1, y)[0] as f64
                + gray.get_pixel(x + 1, y)[0] as f64
                + gray.get_pixel(x, y - 1)[0] as f64
                + gray.get_pixel(x, y + 1)[0] as f64;
            values.push((neighbors - 4.0 * center).abs());
        }
    }
    let mean = values.iter().sum::<f64>() / values.len().max(1) as f64;
    values
        .iter()
        .map(|value| (value - mean).powi(2))
        .sum::<f64>()
        / values.len().max(1) as f64
}

pub fn analyze(rectified: &RgbImage, config: &LousaConfig) -> Result<Analysis, String> {
    let work = resize_max(&DynamicImage::ImageRgb8(rectified.clone()), 800);
    let (width, height) = work.dimensions();
    let total = (width * height).max(1);
    let mut v_values = Vec::with_capacity(total as usize);
    let mut s_values = Vec::with_capacity(total as usize);
    let mut mask = GrayImage::new(width, height);
    for y in 0..height {
        for x in 0..width {
            let pixel = work.get_pixel(x, y);
            let r = pixel[0];
            let g = pixel[1];
            let b = pixel[2];
            let max = r.max(g).max(b);
            let min = r.min(g).min(b);
            let v = (max as f64 / 255.0).clamp(0.0, 1.0);
            let s = if max == 0 {
                0.0
            } else {
                (max - min) as f64 / max as f64
            };
            v_values.push((v * 255.0) as u8);
            s_values.push((s * 255.0) as u8);
        }
    }
    let v_hist = histogram(&v_values);
    let s_hist = histogram(&s_values);
    let v_ref = percentile_from_hist(&v_hist, total, 0.80) as f64 / 255.0;
    let s_ref = percentile_from_hist(&s_hist, total, 0.50) as f64 / 255.0;
    let dark_limit = (v_ref * config.dark_ratio).max(0.05);
    let color_limit = (s_ref + config.color_delta).min(0.95);
    let mut mean_v = 0.0;
    let mut clipped = 0u32;
    for y in 0..height {
        for x in 0..width {
            let pixel = work.get_pixel(x, y);
            let r = pixel[0];
            let g = pixel[1];
            let b = pixel[2];
            let max = r.max(g).max(b);
            let min = r.min(g).min(b);
            let v = max as f64 / 255.0;
            let s = if max == 0 {
                0.0
            } else {
                (max - min) as f64 / max as f64
            };
            mean_v += v;
            if v > 0.985 {
                clipped += 1;
            }
            let dark = v < dark_limit;
            let colored = s > color_limit && v > 0.12;
            mask.put_pixel(x, y, Luma([if dark || colored { 255 } else { 0 }]));
        }
    }
    mean_v /= total as f64;
    let clipped_ratio = clipped as f64 / total as f64;

    let radius = ((config.kernel_px * width as f64 / config.ref_width as f64) / 2.0)
        .round()
        .max(2.0) as u32;
    let opened = open_mask(&mask, radius);
    let blobs = components(&opened);
    let min_area = (total as f64 * config.min_blob_pct / 100.0).round() as u32;
    let mut covered = 0u32;
    let mut kept_mask = GrayImage::new(width, height);
    for blob in blobs {
        if blob.area < min_area {
            continue;
        }
        let blob_height = blob.y1.saturating_sub(blob.y0);
        if blob.y0 < (height as f64 * 0.03) as u32 && blob_height > height / 3 {
            continue;
        }
        covered += blob.area;
        for y in blob.y0..=blob.y1 {
            for x in blob.x0..=blob.x1 {
                kept_mask.put_pixel(x, y, Luma([255]));
            }
        }
    }
    let cobertura = (covered as f64 / total as f64) * 100.0;

    let gray = DynamicImage::ImageRgb8(work.clone()).to_luma8();
    let blur = blur_score(&gray);

    let mut motivos: Vec<String> = Vec::new();
    let estado;
    if cobertura >= config.recusa_pct {
        estado = "recusada";
        motivos.push(format!(
            "Tem alguém na frente da lousa, cobrindo cerca de {:.0}% do conteúdo. Tire outra foto quando ela estiver livre.",
            cobertura
        ));
    } else if cobertura >= config.aviso_pct {
        estado = "aviso";
        motivos.push(format!(
            "Pequena área obstruída (cerca de {:.0}%). A escrita pode estar encoberta nesse ponto.",
            cobertura
        ));
    } else if mean_v < 0.07 {
        estado = "recusada";
        motivos.push("A foto está muito escura. Tente de novo com mais luz.".to_string());
    } else if clipped_ratio > 0.5 {
        estado = "recusada";
        motivos.push("A foto tem muito reflexo. Tente de outro ângulo.".to_string());
    } else if blur < config.blur_min * 0.35 {
        estado = "recusada";
        motivos.push("A foto está desfocada. Segure o celular firme e tente de novo.".to_string());
    } else if blur < config.blur_min {
        estado = "aviso";
        motivos.push("A foto está um pouco desfocada.".to_string());
    } else {
        estado = "aceita";
        motivos.push("Lousa livre.".to_string());
    }

    let preview = resize_max(
        &DynamicImage::ImageRgb8(rectified.clone()),
        config.preview_width,
    );
    let preview_jpeg = encode_jpeg(&preview, 80)?;
    let mut overlay = preview.clone();
    let (pw, ph) = overlay.dimensions();
    let mask_small = image::imageops::resize(&kept_mask, pw, ph, FilterType::Nearest);
    for y in 0..ph {
        for x in 0..pw {
            let mask_value = mask_small.get_pixel(x, y)[0];
            if mask_value > 0 {
                let pixel = overlay.get_pixel(x, y);
                let r = (pixel[0] as f32 * 0.45 + 230.0 * 0.55) as u8;
                let g = (pixel[1] as f32 * 0.35) as u8;
                let b = (pixel[2] as f32 * 0.35) as u8;
                overlay.put_pixel(x, y, Rgb([r, g, b]));
            }
        }
    }
    let mask_jpeg = encode_jpeg(&overlay, 80)?;

    Ok(Analysis {
        estado,
        motivos,
        cobertura,
        preview_jpeg,
        mask_jpeg,
    })
}

fn levels_channel(image: &mut RgbImage, low: u8, high: u8) {
    if high as i32 - (low as i32) < 30 {
        return;
    }
    let scale = 255.0 / (high as f32 - low as f32);
    for pixel in image.pixels_mut() {
        for channel in 0..3 {
            let value = pixel[channel] as f32;
            let mapped = ((value - low as f32) * scale).clamp(0.0, 255.0);
            pixel[channel] = ((value * 0.5 + mapped * 0.5).clamp(0.0, 255.0)) as u8;
        }
    }
}

pub fn clean(rectified: &RgbImage, config: &LousaConfig) -> RgbImage {
    let (width, height) = rectified.dimensions();
    let bg_width = 360u32.min(width.max(1));
    let bg_height = ((height as f64 * bg_width as f64 / width as f64).round() as u32).max(1);
    let small = image::imageops::resize(rectified, bg_width, bg_height, FilterType::Triangle);
    let mut background = RgbImage::new(width, height);
    let mut channels: Vec<GrayImage> = Vec::with_capacity(3);
    for channel in 0..3 {
        let mut gray = GrayImage::new(bg_width, bg_height);
        for y in 0..bg_height {
            for x in 0..bg_width {
                gray.put_pixel(x, y, Luma([small.get_pixel(x, y)[channel]]));
            }
        }
        let closed = morphology(&morphology(&gray, 9, false), 9, true);
        let closed = image::imageops::blur(&closed, 6.0);
        channels.push(image::imageops::resize(
            &closed,
            width,
            height,
            FilterType::Triangle,
        ));
    }
    for y in 0..height {
        for x in 0..width {
            let source = rectified.get_pixel(x, y);
            let mut out = [0u8; 3];
            for channel in 0..3 {
                let base = channels[channel].get_pixel(x, y)[0] as f32;
                let value = source[channel] as f32 / base.max(14.0) * 215.0;
                out[channel] = value.clamp(0.0, 255.0) as u8;
            }
            background.put_pixel(x, y, Rgb(out));
        }
    }
    let sample = resize_max(&DynamicImage::ImageRgb8(background.clone()), 700);
    let luma = DynamicImage::ImageRgb8(sample).to_luma8();
    let values: Vec<u8> = luma.pixels().map(|pixel| pixel[0]).collect();
    let hist = histogram(&values);
    let total = values.len() as u32;
    let low = percentile_from_hist(&hist, total, 0.02);
    let high = percentile_from_hist(&hist, total, 0.985);
    levels_channel(&mut background, low, high);
    let _ = config;
    background
}

pub fn encode_jpeg(image: &RgbImage, quality: u8) -> Result<Vec<u8>, String> {
    let mut cursor = Cursor::new(Vec::new());
    let encoder = JpegEncoder::new_with_quality(&mut cursor, quality.clamp(1, 100));
    DynamicImage::ImageRgb8(image.clone())
        .write_with_encoder(encoder)
        .map_err(|error| format!("codificar imagem: {error}"))?;
    Ok(cursor.into_inner())
}

pub fn data_url(jpeg: &[u8]) -> String {
    format!("data:image/jpeg;base64,{}", STANDARD.encode(jpeg))
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{Rgb, RgbImage};

    fn board(width: u32, height: u32) -> RgbImage {
        let mut image = RgbImage::from_pixel(width, height, Rgb([238, 238, 232]));
        for y in 60..height - 60 {
            image.put_pixel(80, y, Rgb([30, 30, 30]));
        }
        for x in 80..width - 80 {
            image.put_pixel(x, 120, Rgb([30, 30, 30]));
        }
        image
    }

    #[test]
    fn clean_board_is_accepted() {
        let config = LousaConfig::default();
        let image = board(600, 420);
        let analysis = analyze(&image, &config).unwrap();
        assert_eq!(analysis.estado, "aceita", "{:?}", analysis.motivos);
    }

    #[test]
    fn big_obstruction_is_refused() {
        let config = LousaConfig::default();
        let mut image = board(600, 420);
        for y in 120..320 {
            for x in 220..380 {
                image.put_pixel(x, y, Rgb([25, 20, 18]));
            }
        }
        let analysis = analyze(&image, &config).unwrap();
        assert_eq!(analysis.estado, "recusada", "{:?}", analysis.motivos);
    }

    #[test]
    fn full_frame_corners_keep_edges() {
        let source = DynamicImage::ImageRgb8(board(200, 140));
        let corners = [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]];
        let out = rectify(&source, &corners, 200);
        let pixel = out.get_pixel(0, 0);
        assert!(pixel[0] > 200);
    }

    #[test]
    fn orientation_rotates() {
        let source = DynamicImage::ImageRgb8(board(120, 80));
        let rotated = apply_orientation(source, 6);
        assert_eq!(rotated.width(), 80);
        assert_eq!(rotated.height(), 120);
    }
}
